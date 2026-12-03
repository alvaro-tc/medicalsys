// Acceso a datos: PostgreSQL con Prisma ORM. Esquema en prisma/schema.prisma, migraciones en prisma/migrations.
import { AsyncLocalStorage } from 'node:async_hooks';
import { scryptSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

export const DATABASE_URL = process.env.DATABASE_URL || 'postgresql://medicalsys:medicalsys@localhost:5433/medicalsys';
export const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: DATABASE_URL }) });

// Transacciones: dentro de tx(fn), db() devuelve el cliente transaccional, así los helpers no reciben el cliente por parámetro.
const als = new AsyncLocalStorage();
export const db = () => als.getStore() ?? prisma;
export const tx = fn => als.getStore() ? fn() : prisma.$transaction(t => als.run(t, fn), { timeout: 20000 });

// Consultas de reporte (joins, agregados): SQL parametrizado vía prisma.$queryRawUnsafe. `?` → $1..$n; BigInt → Number.
// [OWASP A03 Inyección]
// Todas las consultas son parametrizadas: el texto SQL lleva marcadores `?` y los valores del usuario viajan APARTE
// ($1, $2… en PostgreSQL). Así, aunque alguien escriba ' OR 1=1 -- en un buscador, la base lo trata como texto a buscar
// y nunca como parte de la instrucción. Las consultas simples usan Prisma, que también envía cada valor como parámetro.
// Complementos: toda entrada se valida con esquemas zod (parse en core.js) y la exportación CSV neutraliza fórmulas (audit.js).
const toPg = sql => { let i = 0; return sql.replace(/\?/g, () => `$${++i}`); };
const plain = r => { for (const k in r) if (typeof r[k] === 'bigint') r[k] = Number(r[k]); return r; };
export const all = async (sql, ...p) => (await db().$queryRawUnsafe(toPg(sql), ...p)).map(plain);
export const get = async (sql, ...p) => (await all(sql, ...p))[0];

// Fechas en texto UTC: 'YYYY-MM-DD HH:MM:SS'
export const DAY = 864e5;
export const ts = (offsetMs = 0) => new Date(Date.now() + offsetMs).toISOString().slice(0, 19).replace('T', ' ');

// Política de contraseñas: 12+ caracteres con mayúscula, minúscula, número y carácter especial.
// Toda contraseña que se guarda pasa por hashPassword, así que alta, reinicio y cambio la cumplen.
// [OWASP A07] Longitud mínima y complejidad de toda contraseña.
export const PW_RULE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{12,}$/;
export const PW_MSG = 'Mínimo 12 caracteres, con mayúscula, minúscula, número y carácter especial';
// [OWASP A02 Fallas criptográficas]
// Las contraseñas nunca se guardan en texto: se guarda "sal:hash" calculado con scrypt, un algoritmo deliberadamente
// costoso que frena los ataques de fuerza bruta. Cada usuario tiene su propia sal aleatoria de 16 bytes, así dos
// contraseñas iguales producen hashes distintos. La verificación compara en tiempo constante (timingSafeEqual)
// para no filtrar información por el tiempo de respuesta. La sesión viaja en una cookie HttpOnly, SameSite=Strict
// y Secure (app.js), siempre sobre HTTPS.
export function hashPassword(pw) {
  if (!PW_RULE.test(pw)) throw Object.assign(new Error(PW_MSG), { statusCode: 400 });
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(pw, salt, 32).toString('hex')}`;
}
export function checkPassword(pw, stored) {
  const [salt, hash] = stored.split(':');
  const a = Buffer.from(hash, 'hex'), b = scryptSync(pw, salt, 32);
  return a.length === b.length && timingSafeEqual(a, b);
}
export const userCode = id => `USR-${String(id).padStart(5, '0')}`;

// Catálogo de permisos: area.funcion → etiqueta. Fuente única de verdad.
export const PERMISSIONS = {
  'platform.orgs': ['Plataforma', 'Gestionar organizaciones y planes'],
  'org.manage': ['Organización', 'Editar organización y sucursales'],
  'org.tariff': ['Organización', 'Gestionar tarifario'],
  'org.plan': ['Organización', 'Ver plan y consumo'],
  'users.read': ['Usuarios', 'Ver cuentas del personal'],
  'users.manage': ['Usuarios', 'Alta, edición, baja y desbloqueo de cuentas'],
  'roles.assign': ['Usuarios', 'Asignar y revocar roles'],
  'roles.manage': ['Usuarios', 'Crear y editar roles y matriz'],
  'patients.read': ['Pacientes', 'Buscar y ver pacientes'],
  'patients.write': ['Pacientes', 'Registrar y editar pacientes'],
  'patients.cross': ['Pacientes', 'Acceso a pacientes de otro centro'],
  'agenda.read_all': ['Agenda', 'Ver todas las citas'],
  'agenda.read_own': ['Agenda', 'Ver citas propias'],
  'agenda.write': ['Agenda', 'Agendar, reprogramar y cambiar estado'],
  'agenda.config': ['Agenda', 'Horarios, ausencias y bloqueos'],
  'resources.manage': ['Agenda', 'Gestionar recursos físicos'],
  'clinical.read': ['Historia clínica', 'Consultar expediente'],
  'clinical.write': ['Historia clínica', 'Encuentros, diagnósticos y notas'],
  'clinical.sign': ['Historia clínica', 'Firmar, anular y addendum'],
  'clinical.vitals': ['Historia clínica', 'Registrar signos vitales'],
  'clinical.allergies': ['Historia clínica', 'Registrar alergias y antecedentes'],
  'clinical.prescribe': ['Historia clínica', 'Emitir recetas'],
  'studies.order': ['Estudios', 'Solicitar estudios'],
  'studies.read': ['Estudios', 'Ver órdenes de estudio'],
  'studies.results': ['Estudios', 'Actualizar estado y registrar resultados'],
  'professionals.read': ['Profesionales', 'Ver profesionales'],
  'professionals.manage': ['Profesionales', 'Registrar profesionales'],
  'audit.read': ['Auditoría', 'Consultar bitácora'],
  'audit.verify': ['Auditoría', 'Verificar integridad'],
  'audit.export': ['Auditoría', 'Exportar bitácora'],
  'portal.access': ['Portal paciente', 'Gestionar accesos a mis datos'],
};

// [Principio: Segregación de funciones]
// Quien administra los accesos no puede ser quien los audita, ni quien ve historias clínicas. Se impone en dos niveles:
//   1. Por rol: ningún rol puede tener a la vez permisos de dos grupos incompatibles de esta lista. permConflict lo
//      detecta y roles.js rechaza crear o editar ese rol con un mensaje que explica el conflicto.
//   2. Por persona: cada usuario tiene UN solo rol vigente (índice único en user_roles); al cambiarlo, el anterior se
//      revoca y queda en el historial. Así nadie puede sumar funciones acumulando roles.
// Resultado: no existe un "admin" con acceso a todo.
const ACCESS_ADMIN = ['users.manage', 'roles.manage', 'roles.assign'];
export const PERM_CONFLICTS = [
  ['Administración de accesos', ACCESS_ADMIN, 'Auditoría', ['audit.read', 'audit.verify', 'audit.export']],
  ['Administración de accesos', ACCESS_ADMIN, 'Historia clínica', ['clinical.read', 'clinical.write', 'clinical.sign', 'clinical.vitals', 'clinical.allergies', 'clinical.prescribe']],
  ['Plataforma', ['platform.orgs'], 'Datos de pacientes', ['patients.read', 'patients.write', 'clinical.read', 'studies.read']],
];
// Devuelve el primer conflicto de un conjunto de permisos, o null
export function permConflict(perms) {
  const has = new Set(perms);
  for (const [a, as, b, bs] of PERM_CONFLICTS) {
    const x = as.find(p => has.has(p)), y = bs.find(p => has.has(p));
    if (x && y) return `${a} (${x}) no se puede combinar con ${b} (${y})`;
  }
  return null;
}

// [Principio: Mínimo privilegio]
// Los permisos son pequeños (31 acciones concretas del catálogo PERMISSIONS) y cada rol recibe solo los que su trabajo
// exige. Ejemplo: Laboratorio tiene 3 (buscar pacientes, ver órdenes de estudio y registrar resultados); no puede abrir
// la historia clínica, agendar ni administrar usuarios. Cada ruta exige su permiso con guard() y, además, needPhi()
// limita el nivel de información clínica visible de cada asignación. Si una cuenta se compromete, el daño queda acotado.
const ROLES = [
  // code, nombre, global, permisos
  ['platform_admin', 'Admin. de plataforma', 1, ['platform.orgs', 'org.plan', 'users.read']],
  ['security_officer', 'OSI', 1, ['users.read', 'users.manage', 'roles.assign', 'roles.manage']],
  ['org_admin', 'Admin. de organización', 0, ['org.manage', 'org.tariff', 'org.plan', 'users.read', 'users.manage', 'roles.assign', 'patients.read', 'patients.write', 'agenda.read_all', 'agenda.write', 'agenda.config', 'resources.manage', 'professionals.read', 'professionals.manage']],
  ['auditor_internal', 'Auditor interno', 0, ['audit.read', 'audit.verify', 'audit.export']],
  ['auditor_external', 'Auditor externo', 0, ['audit.read']],
  ['doctor', 'Médico', 0, ['patients.read', 'patients.write', 'agenda.read_own', 'clinical.read', 'clinical.write', 'clinical.sign', 'clinical.vitals', 'clinical.allergies', 'clinical.prescribe', 'studies.order', 'studies.read', 'professionals.read']],
  ['nurse', 'Enfermería', 0, ['patients.read', 'patients.write', 'agenda.read_all', 'agenda.write', 'clinical.read', 'clinical.vitals', 'studies.read', 'studies.results', 'professionals.read']],
  ['lab', 'Laboratorio', 0, ['patients.read', 'studies.read', 'studies.results']],
  ['reception', 'Recepción', 0, ['patients.read', 'patients.write', 'patients.cross', 'agenda.read_all', 'agenda.write', 'resources.manage', 'professionals.read']],
  ['intern', 'Pasante de medicina', 0, ['patients.read', 'clinical.read', 'clinical.vitals', 'clinical.allergies']],
  ['patient', 'Paciente', 0, ['portal.access']],
  ['scheduler', 'Recepcionista', 0, ['patients.read', 'agenda.read_all', 'agenda.write', 'agenda.config', 'resources.manage', 'professionals.read']],
];
const ASSIGNABLE = { security_officer: ['org_admin', 'auditor_internal', 'auditor_external', 'doctor', 'nurse', 'lab', 'reception', 'intern', 'patient', 'scheduler'],
  org_admin: ['doctor', 'nurse', 'lab', 'reception', 'intern', 'patient', 'scheduler'] };

async function seed() {
  const q = db();
  await q.plans.createMany({ data: [
    { id: 1, name: 'Básico', max_users: 10, max_branches: 2, max_storage_mb: 1024 },
    { id: 2, name: 'Profesional', max_users: 50, max_branches: 10, max_storage_mb: 10240 }] });
  await q.organizations.createMany({ data: [
    { id: 1, legal_name: 'Clínica San Gabriel S.R.L.', trade_name: 'Clínica San Gabriel', email: 'contacto@sangabriel.bo', plan_id: 2, storage_used_mb: 2310 },
    { id: 2, legal_name: 'Centro Médico Norte S.A.', trade_name: 'Centro Médico Norte', email: 'info@cmnorte.bo', plan_id: 1, storage_used_mb: 410 }] });
  await q.branches.createMany({ data: [
    { org_id: 1, name: 'Casa matriz', address: 'Av. Arce 2100, La Paz', phone: '2-2441100', is_main: 1 },
    { org_id: 1, name: 'Sucursal Sur', address: 'Calle 21 de Calacoto', phone: '2-2779900' },
    { org_id: 2, name: 'Casa matriz', address: 'Av. Banzer 450, Santa Cruz', phone: '3-3420000', is_main: 1 }] });
  await q.permissions.createMany({ data: Object.entries(PERMISSIONS).map(([code, [area, label]]) => ({ code, area, label })) });
  await q.roles.createMany({ data: ROLES.map(([code, name, global], i) => ({ id: i + 1, code, name, global, system: 1 })) });
  await q.role_permissions.createMany({ data: ROLES.flatMap(([, , , perms], i) => perms.map(perm_code => ({ role_id: i + 1, perm_code }))) });
  const rid = Object.fromEntries(ROLES.map(([code], i) => [code, i + 1]));
  // quién puede asignar qué
  await q.role_assignable.createMany({ data: Object.entries(ASSIGNABLE).flatMap(([r, list]) => list.map(a => ({ role_id: rid[r], assignable_role_id: rid[a] }))) });

  const P = (id, org_id, doc_number, first_name, last_name, birth_date, sex, phone, email, address, emergency_name, emergency_phone, emergency_relation) =>
    ({ id, org_id, doc_number, first_name, last_name, birth_date, sex, phone, email, address, emergency_name, emergency_phone, emergency_relation });
  await q.patients.createMany({ data: [
    P(1, 1, '4821733', 'María', 'Quispe Mamani', '1985-03-12', 'F', '+59171234567', 'maria.q@mail.bo', 'Sopocachi, La Paz', 'Juan Quispe', '+59176543210', 'Esposo'),
    P(2, 1, '6120458', 'Carlos', 'Rojas Vargas', '1972-11-02', 'M', '+59172223344', null, 'Miraflores, La Paz', 'Ana Vargas', '+59170001122', 'Hermana'),
    P(3, 1, '7788123', 'Lucía', 'Fernández Choque', '1999-07-21', 'F', '+59173334455', null, 'El Alto', 'Rosa Choque', '+59171112233', 'Madre'),
    P(4, 2, '5544332', 'Jorge', 'Méndez Suárez', '1968-01-30', 'M', '+59175556677', null, 'Equipetrol, Santa Cruz', 'Elena Suárez', '+59177778899', 'Esposa'),
    P(5, 2, '4821733', 'María', 'Quispe Mamani', '1985-03-12', 'F', '+59171234567', null, 'Santa Cruz', null, null, null)] });

  const users = [
    // username, nombre, org, rol, patient_id
    ['plataforma', 'Ana Plataforma', 1, 'platform_admin'],
    ['osi', 'Raúl Seguridad', 1, 'security_officer'],
    ['auditor', 'Inés Auditora', 1, 'auditor_internal'],
    ['auditorext', 'Pablo Externo', 1, 'auditor_external'],
    ['admin', 'Laura Gutiérrez', 1, 'org_admin'],
    ['medico', 'Dr. Andrés Paredes', 1, 'doctor'],
    ['medica2', 'Dra. Silvia Ramos', 1, 'doctor'],
    ['pasante', 'Diego Pasante', 1, 'intern'],
    ['enfermeria', 'Carmen Flores', 1, 'nurse'],
    ['laboratorio', 'Hugo Laboratorio', 1, 'lab'],
    ['recepcion', 'Sofía Recepción', 1, 'reception'],
    ['norte', 'Marco Recepción Norte', 2, 'reception'],
    ['norteadmin', 'Elsa Admin Norte', 2, 'org_admin'],
    ['paciente', 'María Quispe Mamani', 1, 'patient', 1],
    ['nuevo', 'Usuario Nuevo', 1, 'reception', null, 1],   // contraseña temporal
  ];
  const pw = hashPassword('Medical2026!'), uid = {};
  for (const [u, full_name, org_id, role, pid, must] of users) {
    const { id } = await q.users.create({ data: { org_id, username: u, full_name, email: `${u}@medicalsys.bo`, password_hash: pw, password_changed_at: ts(),
      must_change_pw: must ?? 0, patient_id: pid ?? null, phone: pid ? '+59171234567' : null,
      roles: { create: { role_id: rid[role], phi_level: must ? 1 : role === 'doctor' ? 3 : role === 'patient' ? 0 : 2 } } } });
    await q.users.update({ where: { id }, data: { code: userCode(id) } });
    uid[u] = id;
  }

  await q.specialties.createMany({ data: ['Medicina general', 'Pediatría', 'Cardiología', 'Ginecología', 'Traumatología', 'Laboratorio clínico'].map(name => ({ name })) });
  const sv = (org_id, code, name, type, specialty, duration_min, price_bob, requires_consent = 0) => ({ org_id, code, name, type, specialty, duration_min, price_bob, requires_consent });
  await q.services.createMany({ data: [
    sv(1, 'CON-001', 'Consulta medicina general', 'consulta', 'Medicina general', 20, 150),
    sv(1, 'CON-002', 'Consulta cardiología', 'consulta', 'Cardiología', 30, 250),
    sv(1, 'PRO-010', 'Sutura menor', 'procedimiento', 'Medicina general', 30, 300, 1),
    sv(1, 'LAB-001', 'Hemograma completo', 'estudio', 'Laboratorio clínico', 15, 90),
    sv(2, 'CON-001', 'Consulta general', 'consulta', 'Medicina general', 20, 120)] });
  await q.icd10.createMany({ data: [['I10', 'Hipertensión esencial (primaria)'], ['E11.9', 'Diabetes mellitus tipo 2 sin complicaciones'],
    ['J06.9', 'Infección aguda de las vías respiratorias superiores'], ['K29.7', 'Gastritis, no especificada'], ['M54.5', 'Lumbago no especificado'],
    ['J45.9', 'Asma, no especificada'], ['N39.0', 'Infección de vías urinarias, sitio no especificado'], ['S52.5', 'Fractura de la epífisis inferior del radio'],
    ['R51', 'Cefalea'], ['A09', 'Diarrea y gastroenteritis de presunto origen infeccioso'], ['E78.5', 'Hiperlipidemia no especificada'], ['F41.1', 'Trastorno de ansiedad generalizada']]
    .map(([code, description]) => ({ code, description })) });
  await q.professionals.createMany({ data: [
    { id: 1, org_id: 1, user_id: uid.medico, license_number: 'MP-12345', type: 'medico', modality: 'mixta' },
    { id: 2, org_id: 1, user_id: uid.medica2, license_number: 'MP-23456', type: 'medico' },
    { id: 3, org_id: 1, user_id: uid.enfermeria, license_number: 'EN-3321', type: 'enfermeria' },
    { id: 4, org_id: 1, user_id: uid.laboratorio, license_number: 'LB-778', type: 'laboratorio' }] });
  await q.professional_specialties.createMany({ data: [[1, 1], [1, 3], [2, 1], [2, 2], [4, 6]].map(([professional_id, specialty_id]) => ({ professional_id, specialty_id })) });
  await q.professional_branches.createMany({ data: [[1, 1], [1, 2], [2, 1], [3, 1], [4, 1]].map(([professional_id, branch_id]) => ({ professional_id, branch_id })) });
  const res = (name, kind, requires_sterilization = 0, sterilization_min = 0) => ({ org_id: 1, branch_id: 1, name, kind, requires_sterilization, sterilization_min });
  await q.resources.createMany({ data: [res('Consultorio 1', 'consultorio'), res('Consultorio 2', 'consultorio'), res('Sala de procedimientos', 'consultorio', 1, 20), res('Electrocardiógrafo', 'equipo', 1, 10)] });
  // las semillas fijan ids: alinear las secuencias
  for (const t of ['plans', 'organizations', 'roles', 'patients', 'professionals'])
    await q.$executeRawUnsafe(`SELECT setval(pg_get_serial_sequence('${t}', 'id'), (SELECT MAX(id) FROM ${t}))`);
}

// Pruebas (DB_RESET=1): vaciar todas las tablas antes de sembrar
if (process.env.DB_RESET) {
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename <> '_prisma_migrations'`)).map(t => `"${t.tablename}"`);
  await prisma.$executeRawUnsafe(`TRUNCATE ${tables.join(',')} RESTART IDENTITY CASCADE`);
}
export const isFresh = (await prisma.plans.count()) === 0;
if (isFresh) await tx(seed);
else await tx(addMissingRoles);

// Bases ya sembradas: agrega los roles base que se sumaron después, sin tocar los existentes
async function addMissingRoles() {
  const q = db(), have = new Set((await q.roles.findMany({ select: { code: true } })).map(r => r.code));
  for (const [code, name, global, perms] of ROLES.filter(([code]) => !have.has(code))) {
    const { id } = await q.roles.create({ data: { code, name, global, system: 1, permissions: { create: perms.map(perm_code => ({ perm_code })) } } });
    const owners = await q.roles.findMany({ where: { code: { in: Object.keys(ASSIGNABLE).filter(r => ASSIGNABLE[r].includes(code)) } } });
    await q.role_assignable.createMany({ data: owners.map(o => ({ role_id: o.id, assignable_role_id: id })) });
  }
}
