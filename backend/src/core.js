// Núcleo: sesión, permisos, bitácora y helpers. Los módulos solo importan de aquí y de db.js.
//
// [Principio: Economía del mecanismo]
// La seguridad no se reescribe en cada módulo: vive en unas pocas funciones de este archivo y todos las reutilizan.
//   - guard(perm)      → única forma de autorizar una ruta: exige el permiso exacto o responde 403 y lo registra.
//   - audit(req, e)    → única forma de escribir en la bitácora.
//   - orgScope / owned → única forma de aislar los datos de cada organización.
// Así la regla es idéntica en todo el sistema y basta revisarla en un solo lugar.
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { all, get, db, prisma } from './db.js';

export { z };
export const SESSION_MS = 30 * 60 * 1000; // inactividad máxima (RF-04)

export class HttpError extends Error { constructor(statusCode, msg) { super(msg); this.statusCode = statusCode; } }
export const fail = (status, msg) => { throw new HttpError(status, msg); };

// ───────── Usuario / permisos ─────────
// Asignación vigente hoy (fecha en parámetro para no depender de funciones del motor)
const ACTIVE = () => `ur.revoked_at IS NULL AND ur.valid_from <= '${today()}' AND (ur.valid_to IS NULL OR ur.valid_to >= '${today()}')`;
export async function loadUser(id) {
  const u = await get(`SELECT u.id,u.org_id,u.username,u.full_name,u.email,u.phone,u.theme,u.must_change_pw,u.patient_id,u.active,u.locked,
    COALESCE(o.trade_name, 'Plataforma') org_name, o.timezone, COALESCE(o.active, 1) org_active, o.plan_until
    FROM users u LEFT JOIN organizations o ON o.id=u.org_id WHERE u.id=?`, id);   // sin organización: personal de plataforma
  if (!u) return null;
  // Suscripción vigente: el personal de plataforma no depende de ninguna; el resto, de la de su organización
  u.plan_active = !u.org_id || (u.org_active === 1 && (!u.plan_until || u.plan_until >= today()));
  const roles = await all(`SELECT r.id,r.code,r.name,r.global,ur.phi_level FROM user_roles ur JOIN roles r ON r.id=ur.role_id
    WHERE ur.user_id=? AND ${ACTIVE()}`, id);
  u.roles = roles.map(r => ({ id: r.id, code: r.code, name: r.name }));
  u.global = roles.some(r => r.global);                     // ve todas las organizaciones
  u.phi = Math.max(0, ...roles.map(r => r.phi_level));     // 0 ninguno · 1 básico · 2 clínico · 3 sensible
  u.perms = (await all(`SELECT DISTINCT rp.perm_code p FROM user_roles ur JOIN role_permissions rp ON rp.role_id=ur.role_id
    WHERE ur.user_id=? AND ${ACTIVE()}`, id)).map(r => r.p);
  return u;
}
// [Seguridad SaaS] Sin suscripción vigente nadie de la organización usa el sistema (ver preHandler en app.js).
export const PLAN_MSG = 'Su organización ya no tiene un plan activo. Contacte con el administrador de su organización.';
export const can = (user, perm) => !!user && (Array.isArray(perm) ? perm.some(p => user.perms.includes(p)) : user.perms.includes(perm));

// preHandler de Fastify: { preHandler: guard('patients.read') } o guard(['a','b']) (cualquiera)
// [Principio: Mínimo privilegio] [Principio: Economía del mecanismo] [OWASP A01]
// Única función de autorización: cada ruta declara el permiso exacto que necesita y, sin él, responde 403 y lo registra.
export const guard = perm => async req => {
  if (!can(req.user, perm)) {
    await audit(req, { area: 'acceso', action: `${req.method} ${req.routeOptions.url}`, result: 'denied', detail: `requiere ${perm}` });
    fail(403, 'No tiene permiso para esta acción');
  }
};
// Exige nivel de información protegida (phi) mínimo
// [Principio: Mínimo privilegio] Además del permiso, limita cuánta información clínica ve cada asignación.
export const needPhi = async (req, level) => { if ((req.user?.phi ?? 0) < level) { await audit(req, { area: 'acceso', action: 'phi', result: 'denied', detail: `phi ${level}` }); fail(403, 'Su nivel de acceso a información protegida no lo permite'); } };

// ───────── Bitácora encadenada por hash ─────────
const sha = s => createHash('sha256').update(s).digest('hex');
export const auditFields = r => [r.ts, r.user_id, r.username, r.org_id, r.patient_id, r.area, r.action, r.result, r.severity, r.detail, r.ip].map(v => v ?? '').join('|');
export const auditHash = (prev, r) => sha(prev + '|' + auditFields(r));

// audit(req, { area, action, result?, severity?, detail?, patient_id? })  — req puede ser null (sistema)
// Usa el cliente global (no la transacción en curso) y un candado de PostgreSQL para que la cadena no se bifurque con escrituras concurrentes.
// [OWASP A09 Fallas de registro y monitoreo]
// Todo evento de seguridad pasa por esta única función: inicios y cierres de sesión, intentos fallidos, bloqueos,
// accesos denegados (guard/needPhi), cambios de contraseña, altas, bajas, cambios de rol y errores internos.
// Cada registro guarda quién, cuándo, desde qué IP, sobre qué paciente, el resultado y su severidad.
// Además es a prueba de alteraciones: cada evento incluye el hash SHA-256 del anterior (ver verificación en audit.js),
// un candado de PostgreSQL evita que dos escrituras simultáneas bifurquen la cadena, y un trigger impide editar o borrar.
export async function audit(req, e) {
  const u = req?.user;
  const r = { ts: new Date().toISOString(), user_id: u?.id ?? null, username: u?.username ?? e.username ?? null,
    org_id: u?.org_id ?? e.org_id ?? null, patient_id: e.patient_id ?? null, area: e.area, action: e.action,
    result: e.result ?? 'ok', severity: e.severity ?? (e.result === 'denied' ? 'warning' : e.result === 'error' ? 'critical' : 'info'),
    detail: e.detail && typeof e.detail === 'object' ? JSON.stringify(e.detail) : e.detail ?? null, ip: req?.ip ?? null };
  await prisma.$transaction(async t => {
    await t.$executeRawUnsafe('SELECT pg_advisory_xact_lock(59)');
    const prev = (await t.audit_log.findFirst({ orderBy: { id: 'desc' }, select: { hash: true } }))?.hash ?? 'GENESIS';
    await t.audit_log.create({ data: { ...r, prev_hash: prev, hash: auditHash(prev, r) } });
  });
}

// ───────── Sesiones ─────────
// [Principio: Mecanismo menos común]
// Nada se comparte entre usuarios: no existen cuentas genéricas ("recepción", "admin") ni credenciales comunes.
// Al iniciar sesión, cada persona recibe su PROPIA sesión, identificada por un token aleatorio de 256 bits
// (randomBytes(32)) imposible de adivinar, guardado en la tabla sessions y ligado a su usuario.
// Si una sesión se ve comprometida, solo afecta a esa persona, y todo lo que hace queda a su nombre en la bitácora.
export async function createSession(userId) {
  const token = randomBytes(32).toString('hex');
  await db().sessions.create({ data: { token, user_id: userId, expires_at: BigInt(Date.now() + SESSION_MS) } });
  return token;
}
// [Principio: Mediación completa]
// Ningún acceso se da por bueno de antemano: en CADA petición se vuelve a comprobar todo desde la base de datos.
//   1. Que la sesión exista y no haya expirado (30 min de inactividad).
//   2. Que la cuenta siga activa y no esté bloqueada; la suscripción de su organización se revisa en app.js.
//   3. Su rol vigente hoy y sus permisos actuales (loadUser), no los que tenía al iniciar sesión.
// Por eso una baja, un bloqueo o un permiso retirado tienen efecto inmediato, sin esperar a que cierre sesión.
export async function sessionUser(token) {
  if (!token) return null;
  const s = await prisma.sessions.findUnique({ where: { token } });
  if (!s || s.expires_at < Date.now()) { if (s) await prisma.sessions.delete({ where: { token } }); return null; }
  await prisma.sessions.update({ where: { token }, data: { expires_at: BigInt(Date.now() + SESSION_MS) } }); // ventana deslizante
  const u = await loadUser(s.user_id);
  if (!u || !u.active || u.locked) return null;
  u.session_expires = Date.now() + SESSION_MS;
  return u;
}

// ───────── Doble factor de autenticación (TOTP, RFC 6238) ─────────
// [OWASP A07] Además de la contraseña, cada ingreso exige el código de 6 dígitos que genera la aplicación autenticadora
// (Google Authenticator, Microsoft Authenticator…) a partir de un secreto que el usuario escanea como código QR.
// HMAC-SHA1 sobre el número de intervalo de 30 s; se acepta el intervalo anterior y el siguiente por desfase de reloj.
// ponytail: el secreto se guarda en claro en la BD (debe poder leerse para verificar); cifrarlo con una clave del entorno si la BD se comparte.
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const newTotpSecret = () => Array.from(randomBytes(32), b => B32[b & 31]).join('');   // 160 bits
const b32 = s => Buffer.from(s.replace(/./g, c => B32.indexOf(c).toString(2).padStart(5, '0')).match(/.{8}/g).map(b => parseInt(b, 2)));
export function totp(secret, t = Date.now()) {
  const c = Buffer.alloc(8); c.writeBigUInt64BE(BigInt(Math.floor(t / 30000)));
  const h = createHmac('sha1', b32(secret)).update(c).digest();
  return String((h.readUInt32BE(h[19] & 15) & 0x7fffffff) % 1e6).padStart(6, '0');
}
export const checkTotp = (secret, code) => [-1, 0, 1].some(w => totp(secret, Date.now() + w * 30000) === code);
export const otpauthUri = (secret, email) => `otpauth://totp/MedicalSys:${encodeURIComponent(email)}?secret=${secret}&issuer=MedicalSys&digits=6&period=30`;

// ───────── Helpers para módulos ─────────
// [OWASP A01 Control de acceso roto]
// Cada organización ve solo sus datos. Dos defensas, usadas por todos los módulos:
//   - orgScope: todo listado agrega "org_id = <organización del usuario>" (los usuarios globales ven todo).
//   - owned:    toda lectura por id (/api/patients/:id, etc.) verifica que el registro sea de su organización.
// Si no lo es, responde 404 "No encontrado" en lugar de 403, para no confirmar siquiera que el registro existe.
// Sumado a guard(perm), ni cambiando el número en la dirección se accede a datos de otro centro.
export const orgScope = (req, alias = '') => req.user.global ? '1=1' : `${alias ? alias + '.' : ''}org_id = ${Number(req.user.org_id)}`;
// Id de ruta/consulta como entero de PostgreSQL; cualquier otra cosa → 0 (no existe, termina en 404)
export const idOf = v => { const n = Number(v); return Number.isInteger(n) && n > 0 && n < 2 ** 31 ? n : 0; };
// Verifica que un registro pertenezca a la organización del usuario (o 404)
export async function owned(req, table, id) {
  const row = await db()[table].findUnique({ where: { id: idOf(id) } });
  if (!row || (!req.user.global && row.org_id !== undefined && row.org_id !== req.user.org_id)) fail(404, 'No encontrado');
  return row;
}
// Validación con zod: const data = parse(Schema, req.body)
// [OWASP A03] Toda entrada se valida con un esquema zod antes de usarse.
export function parse(schema, data) {
  const r = schema.safeParse(data ?? {});
  if (!r.success) fail(400, r.error.issues.map(i => `${i.path.join('.') || 'dato'}: ${i.message}`).join('; '));
  return r.data;
}
// tipos zod frecuentes
export const zx = {
  id: z.coerce.number().int().positive().max(2 ** 31 - 1),
  bool: z.preprocess(v => v === true || v === 1 || v === '1' || v === 'true' || v === 'on', z.boolean()),
  str: (min = 1) => z.string().trim().min(min, 'requerido'),
  opt: z.string().trim().nullish().transform(v => v || null),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'fecha AAAA-MM-DD'),
  datetime: z.string().regex(/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/, 'fecha y hora').transform(s => s.replace('T', ' ').slice(0, 16)),
  time: z.string().regex(/^\d{2}:\d{2}$/, 'hora HH:MM'),
};
export const pageOf = q => { const size = Math.min(200, Math.max(1, Math.trunc(q.size) || 25)); return { size, offset: (Math.max(1, Math.trunc(q.page) || 1) - 1) * size }; };
export const today = () => new Date().toISOString().slice(0, 10);
