import { test } from 'node:test';
import assert from 'node:assert/strict';
const { buildApp } = await import('../src/app.js');
const { prisma, get, all, ts, DAY, PERMISSIONS, permConflict } = await import('../src/db.js');
const { login: loginAs, loginRaw } = await import('./helpers.js');
const app = await buildApp({ logger: false });

const login = (who, password) => loginAs(app, who, password);
const uids = Object.fromEntries((await all('SELECT username, id FROM users')).map(r => [r.username, r.id]));
const rids = Object.fromEntries((await all('SELECT code, id FROM roles')).map(r => [r.code, r.id]));
const uid = u => uids[u];
const rid = c => rids[c];
const lastAudit = () => get('SELECT * FROM audit_log ORDER BY id DESC LIMIT 1');
// Edición unificada de una persona: sus datos actuales + el rol indicado
async function setRole(s, user, role) {
  const u = await get('SELECT full_name, email FROM users WHERE id=?', uid(user));
  return s('PUT', `/api/users/${uid(user)}`, { full_name: u.full_name, email: u.email, role });
}

test('acceso por correo electrónico (el nombre de usuario ya no sirve)', async () => {
  const byUser = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username: 'jose.yujra', password: 'Medical2026!' } });
  assert.equal(byUser.statusCode, 400);
  const upper = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'jose.yujra@medicalsys.bo', password: 'Medical2026!' } });
  assert.equal(upper.statusCode, 200, upper.body);
  const bad = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'nadie@medicalsys.bo', password: 'x' } });
  assert.equal(bad.statusCode, 401);
  assert.equal((await lastAudit()).result, 'denied');
  assert.equal((await lastAudit()).username, 'nadie@medicalsys.bo');
});

test('ningún rol semilla tiene acceso a todo ni combina funciones segregadas', async () => {
  const total = Object.keys(PERMISSIONS).length;
  for (const r of (await all('SELECT id, code FROM roles'))) {
    const perms = (await all('SELECT perm_code p FROM role_permissions WHERE role_id=?', r.id)).map(x => x.p);
    assert.ok(perms.length < total / 2, `${r.code} tiene ${perms.length} de ${total} permisos`);
    assert.equal(permConflict(perms), null, r.code);
  }
  assert.ok(permConflict(['users.manage', 'audit.read']));
  assert.ok(permConflict(['roles.manage', 'clinical.read']));
});

test('cada rol solo entra a los módulos de sus permisos', async () => {
  const probes = [
    ['users.read', '/api/users'], ['patients.read', '/api/patients'], ['audit.read', '/api/audit'],
    ['clinical.read', '/api/encounters'], ['studies.read', '/api/studies'], ['platform.orgs', '/api/platform/orgs'],
    ['org.plan', '/api/plan?org_id=1'], ['portal.access', '/api/portal/access'],
    ['roles.manage', '/api/roles/matrix'], ['roles.manage', '/api/roles'], ['roles.manage', '/api/permissions'], ['roles.manage', '/api/roles/1'],
    [['org.manage', 'org.plan'], '/api/org?org_id=1'],
  ];
  const users = { 'alvaro.torrez': 'platform_admin', 'camila.rodas': 'security_officer', 'jose.yujra': 'org_admin', 'ines.salazar': 'auditor_internal',
    'pablo.aguilar': 'auditor_external', 'franco.parra': 'doctor', 'carmen.flores': 'nurse', 'hugo.rivera': 'lab', 'juan.claros': 'reception',
    'diego.cespedes': 'intern', 'maria.quispe': 'patient' };
  for (const [user, code] of Object.entries(users)) {
    const perms = (await all('SELECT perm_code p FROM role_permissions WHERE role_id=?', rid(code))).map(x => x.p);
    const s = await login(user);
    const me = (await s('GET', '/api/me')).json();
    assert.deepEqual([...me.perms].sort(), [...perms].sort(), user);
    assert.equal(me.level, undefined);
    for (const [perm, url] of probes) {
      const allowed = [perm].flat().some(p => perms.includes(p));
      const r = await s('GET', url);
      assert.equal(r.statusCode, allowed ? 200 : 403, `${user} ${url} → ${r.statusCode}`);
    }
  }
  const denied = (await get(`SELECT COUNT(*) n FROM audit_log WHERE area='acceso' AND result='denied'`)).n;
  assert.ok(denied > 40, 'cada acceso denegado queda en la bitácora');
});

// Copia de "Matriz de Roles.xlsx": la matriz que ve el OSI debe tener la misma estructura y las mismas marcas.
test('la matriz de la aplicación coincide con Matriz de Roles.xlsx', async () => {
  const AREAS = ['Plataforma', 'Organización', 'Identidad', 'Pacientes', 'Agenda', 'Historia clínica', 'Estudios', 'Profesionales', 'Auditoría', 'Portal'];
  const EXCEL = [   // n, rol, modelo, columnas marcadas
    [1, 'Admin. de plataforma', 'MAC', ['Alta de organizaciones', 'Organización y sucursales', 'Tarifario', 'Suscripción y planes', 'Adm. de Usuarios: Consulta']],
    [2, 'OSI', 'MAC', ['Adm. de Usuarios: Consulta', 'Adm. de Usuarios: Altas y bajas', 'Adm. de Usuarios: Cambio perfil', 'Adm. de Usuarios: Roles y matriz']],
    [3, 'Auditor interno', 'MAC', ['Registro de auditoría', 'Verificación de integridad', 'Exportación de auditoría']],
    [4, 'Auditor externo', 'DAC', ['Registro de auditoría']],
    [5, 'Admin. de organización', 'MAC', ['Suscripción y planes', 'Adm. de Usuarios: Consulta', 'Adm. de Usuarios: Altas y bajas',
      'Adm. de Usuarios: Cambio perfil', 'Ficha del paciente', 'Registro de pacientes', 'Citas de la organización', 'Citas', 'Disponibilidad y bloqueos',
      'Reservas y recursos', 'Consulta de profesionales', 'Registro de profesionales']],
    [6, 'Médico', 'MAC', ['Ficha del paciente', 'Registro de pacientes', 'Citas propias', 'Expediente clínico', 'Registro de encuentros', 'Firma y addendum',
      'Signos vitales', 'Alergias y antecedentes', 'Recetas', 'Solicitud de estudios', 'Órdenes de estudio', 'Consulta de profesionales']],
    [7, 'Pasante de medicina', 'DAC', ['Ficha del paciente', 'Expediente clínico', 'Signos vitales', 'Alergias y antecedentes']],
    [8, 'Enfermería', 'MAC', ['Ficha del paciente', 'Registro de pacientes', 'Citas de la organización', 'Citas', 'Expediente clínico', 'Signos vitales',
      'Órdenes de estudio', 'Resultados', 'Consulta de profesionales']],
    [9, 'Laboratorio', 'MAC', ['Ficha del paciente', 'Órdenes de estudio', 'Resultados']],
    [10, 'Recepción', 'MAC', ['Ficha del paciente', 'Registro de pacientes', 'Citas de la organización', 'Citas', 'Reservas y recursos', 'Consulta de profesionales']],
    [11, 'Paciente', 'DAC', ['Accesos a mis datos']],
  ];
  const sec = await login('camila.rodas');
  const m = (await sec('GET', '/api/roles/matrix')).json();
  assert.equal(m.permissions.length, 30);
  assert.deepEqual([...new Set(m.permissions.map(p => p.area))], AREAS);
  assert.deepEqual(m.roles.map(r => [r.n, r.name, r.model]), EXCEL.map(([n, name, model]) => [n, name, model]));
  const label = Object.fromEntries(m.permissions.map(p => [p.code, p.label]));
  for (const [i, [, name, , cols]] of EXCEL.entries())
    assert.deepEqual(m.grants[m.roles[i].id].map(c => label[c]).sort(), [...cols].sort(), name);
  assert.equal(new Set(m.roles.map(r => r.name)).size, m.roles.length, 'sin roles repetidos');
  const xls = await sec('GET', '/api/roles/matrix.xls');
  assert.equal(xls.statusCode, 200);
  assert.ok(xls.body.includes('MATRIZ DE ROLES - MEDICALSYS') && xls.body.includes('IDENTIDAD') && xls.body.includes('Accesos a mis datos'));
});

test('RF-17: sin autogestión; solo se gestiona lo que los propios roles pueden asignar', async () => {
  const admin = await login('jose.yujra');
  assert.equal((await setRole(admin, 'jose.yujra', { role_id: rid('doctor') })).statusCode, 403);
  assert.equal((await admin('POST', `/api/users/${uid('jose.yujra')}/deactivate`)).statusCode, 403);
  // el auditor interno tiene un rol que el admin no gestiona; el OSI ni siquiera pertenece a su organización
  assert.equal((await admin('PUT', `/api/users/${uid('ines.salazar')}`, { full_name: 'X', email: 'x@x.bo' })).statusCode, 403);
  assert.equal((await admin('PUT', `/api/users/${uid('camila.rodas')}`, { full_name: 'X', email: 'x@x.bo' })).statusCode, 404);
  // roles que el admin no puede asignar
  assert.equal((await setRole(admin, 'franco.parra', { role_id: rid('org_admin') })).statusCode, 403);
  assert.equal((await setRole(admin, 'franco.parra', { role_id: rid('auditor_internal') })).statusCode, 403);
  const ok = await setRole(admin, 'diego.cespedes', { role_id: rid('lab'), phi_level: 1 });
  assert.equal(ok.statusCode, 200, ok.body);
  assert.ok((await all(`SELECT * FROM audit_log WHERE area='seguridad' AND result='denied'`)).length >= 4);
  // matriz: no se editan roles propios ni no gestionados
  const sec = await login('camila.rodas');
  assert.equal((await sec('PUT', '/api/roles/matrix', { grants: { [rid('platform_admin')]: [] } })).statusCode, 403);
  assert.equal((await sec('PUT', '/api/roles/matrix', { grants: { [rid('security_officer')]: [] } })).statusCode, 403);
});

test('segregación: la matriz no permite crear un "admin con acceso a todo"', async () => {
  const sec = await login('camila.rodas');
  const m = (await sec('GET', '/api/roles/matrix')).json();
  const orgAdmin = m.grants[rid('org_admin')];
  // admin de organización + auditoría → rechazado y sin cambios
  const r = await sec('PUT', '/api/roles/matrix', { grants: { [rid('org_admin')]: [...orgAdmin, 'audit.read'] } });
  assert.equal(r.statusCode, 400, r.body);
  assert.match(r.json().error, /Auditoría/);
  assert.equal((await get(`SELECT COUNT(*) n FROM role_permissions WHERE role_id=? AND perm_code='audit.read'`, rid('org_admin'))).n, 0);
  // dar clínica a recepción haría que nadie quede en conflicto (recepción no administra accesos) → permitido y revertido
  const rec = m.grants[rid('reception')];
  assert.equal((await sec('PUT', '/api/roles/matrix', { grants: { [rid('reception')]: [...rec, 'clinical.read'] } })).statusCode, 200);
  assert.equal((await lastAudit()).action, 'matriz_permisos');
  assert.equal((await sec('PUT', '/api/roles/matrix', { grants: { [rid('reception')]: rec } })).statusCode, 200);
});

test('una persona, un rol a la vez: al editarla se cambia su rol, no se suman', async () => {
  const sec = await login('camila.rodas');
  const id = uid('carmen.flores');
  const r = await setRole(sec, 'carmen.flores', { role_id: rid('lab'), phi_level: 1 });
  assert.equal(r.statusCode, 200, r.body);
  assert.equal((await lastAudit()).action, 'cambiar_rol');
  const live = await all('SELECT role_id FROM user_roles WHERE user_id=? AND revoked_at IS NULL', id);
  assert.deepEqual(live.map(x => x.role_id), [rid('lab')]);
  // el rol anterior queda en el historial como revocado
  assert.ok(await get('SELECT 1 x FROM user_roles WHERE user_id=? AND role_id=? AND revoked_at IS NOT NULL', id, rid('nurse')));
  const u = (await sec('GET', `/api/users/${id}`)).json();
  assert.equal(u.role.role_id, rid('lab'));
  // la base de datos tampoco admite un segundo rol sin revocar
  await assert.rejects(prisma.user_roles.create({ data: { user_id: id, role_id: rid('nurse') } }));
  // ya no existe el endpoint para sumar roles ni la tabla de roles incompatibles
  assert.equal((await sec('POST', `/api/users/${id}/roles`, { role_id: rid('nurse') })).statusCode, 404);
  assert.equal((await get(`SELECT to_regclass('role_conflicts')::text t`)).t, null);
  // vuelve a su rol original
  assert.equal((await setRole(sec, 'carmen.flores', { role_id: rid('nurse'), phi_level: 2 })).statusCode, 200);
});

test('creación, modificación y eliminación de un rol nuevo', async () => {
  const sec = await login('camila.rodas');
  const perms = ['agenda.read_all', 'patients.read'];
  const c = await sec('POST', '/api/roles', { code: 'call_center', name: 'Call center', description: 'Agenda telefónica', permissions: perms });
  assert.equal(c.statusCode, 200, c.body);
  const id = c.json().id;
  assert.equal((await lastAudit()).action, 'crear_rol');
  let role = (await sec('GET', `/api/roles/${id}`)).json();
  assert.deepEqual(role.permissions.sort(), perms);
  assert.equal(role.editable, true, 'quien lo crea puede gestionarlo');
  // código duplicado y combinación prohibida
  assert.equal((await sec('POST', '/api/roles', { code: 'call_center', name: 'X' })).statusCode, 409);
  assert.equal((await sec('POST', '/api/roles', { code: 'super', name: 'Super', permissions: ['users.manage', 'audit.export'] })).statusCode, 400);
  assert.equal((await get(`SELECT COUNT(*) n FROM roles WHERE code='super'`)).n, 0);
  // no puede delegar roles que no gestiona
  assert.equal((await sec('PUT', `/api/roles/${id}`, { code: 'call_center', name: 'Call center', assignable: [rid('platform_admin')] })).statusCode, 403);
  // modificar nombre y permisos
  const u = await sec('PUT', `/api/roles/${id}`, { code: 'call_center', name: 'Centro de llamadas', permissions: [...perms, 'agenda.write'] });
  assert.equal(u.statusCode, 200, u.body);
  assert.equal((await lastAudit()).action, 'editar_rol');
  role = (await sec('GET', `/api/roles/${id}`)).json();
  assert.equal(role.name, 'Centro de llamadas');
  assert.ok(role.permissions.includes('agenda.write'));
  // asignarlo: la persona obtiene exactamente esos permisos
  const a = await setRole(sec, 'silvia.ramos', { role_id: id });
  assert.equal(a.statusCode, 200, a.body);
  // en uso: no se elimina
  assert.equal((await sec('DELETE', `/api/roles/${id}`)).statusCode, 409);
  // un rol nuevo sin uso sí se elimina; un rol del sistema no
  const tmp = (await sec('POST', '/api/roles', { code: 'temporal', name: 'Temporal' })).json().id;
  assert.equal((await sec('DELETE', `/api/roles/${tmp}`)).statusCode, 200);
  assert.equal((await lastAudit()).action, 'eliminar_rol');
  assert.equal((await sec('DELETE', `/api/roles/${rid('nurse')}`)).statusCode, 409);
  // el admin de organización no tiene roles.manage
  const admin = await login('jose.yujra');
  assert.equal((await admin('POST', '/api/roles', { code: 'otro', name: 'Otro' })).statusCode, 403);
});

test('edición de cuenta, correo y asignación de rol', async () => {
  const admin = await login('jose.yujra');
  const id = uid('franco.parra');
  const e = await admin('PUT', `/api/users/${id}`, { full_name: 'Franco Jhoel Parra Aguilar R.', email: 'franco.parra@medicalsys.bo', doc_number: '123', phone: '700' });
  assert.equal(e.statusCode, 200, e.body);
  assert.equal((await lastAudit()).action, 'editar_usuario');
  // el correo nuevo pasa a ser la credencial
  await login('franco.parra@medicalsys.bo');
  // correo duplicado
  assert.equal((await admin('PUT', `/api/users/${id}`, { full_name: 'X', email: 'silvia.ramos@medicalsys.bo' })).statusCode, 409);
  // editar vigencia e información protegida
  const a = (await get('SELECT id FROM user_roles WHERE user_id=? AND revoked_at IS NULL', id)).id;
  const r = await setRole(admin, 'franco.parra', { role_id: rid('doctor'), valid_to: '2099-12-31', phi_level: 2 });
  assert.equal(r.statusCode, 200, r.body);
  const row = (await get('SELECT valid_to, phi_level FROM user_roles WHERE id=?', a));
  assert.deepEqual({ ...row }, { valid_to: '2099-12-31', phi_level: 2 });
  assert.equal((await lastAudit()).action, 'editar_asignacion');
  // la lista marca quién es gestionable
  const list = (await admin('GET', '/api/users')).json();
  assert.equal(list.find(x => x.id === id).manageable, true);
  assert.equal(list.find(x => x.id === uid('ines.salazar')).manageable, false);
  assert.equal(list.find(x => x.id === uid('camila.rodas')), undefined);   // el OSI no pertenece a la organización
  assert.equal(list.find(x => x.id === uid('jose.yujra')).manageable, false);
  // datos propios
  const me = await login('diego.cespedes');
  assert.equal((await me('PUT', '/api/me', { full_name: 'Diego Pasante V.', phone: '777' })).statusCode, 200);
  assert.equal((await get('SELECT full_name FROM users WHERE id=?', uid('diego.cespedes'))).full_name, 'Diego Pasante V.');
});

test('RF-15: desbloqueo exige verificación de identidad', async () => {
  for (let i = 0; i < 3; i++) await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'juan.claros@medicalsys.bo', password: 'mala' } });
  assert.equal((await get('SELECT locked FROM users WHERE username=?', 'juan.claros')).locked, 1);
  const admin = await login('jose.yujra');
  const id = uid('juan.claros');
  const bad = await admin('POST', `/api/users/${id}/unlock`, { verification: 'otro@correo.bo' });
  assert.equal(bad.statusCode, 400);
  assert.ok((await get(`SELECT 1 x FROM audit_log WHERE action='desbloquear' AND result='denied'`)));
  assert.equal((await get('SELECT locked FROM users WHERE id=?', id)).locked, 1);
  const good = await admin('POST', `/api/users/${id}/unlock`, { verification: 'juan.claros@medicalsys.bo' });
  assert.equal(good.statusCode, 200, good.body);
  assert.equal((await get('SELECT locked FROM users WHERE id=?', id)).locked, 0);
});

test('RF-14: alta con correo y contraseña temporal, y baja', async () => {
  const admin = await login('jose.yujra');
  assert.equal((await admin('POST', '/api/users', { full_name: 'Sin correo', role: { role_id: rid('reception') } })).statusCode, 400);
  const r = await admin('POST', '/api/users', { full_name: 'Nueva Recepción', email: 'NR@x.bo', role: { role_id: rid('reception') } });
  assert.equal(r.statusCode, 200, r.body);
  const { id, temp_password } = r.json();
  assert.match(temp_password, /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/);
  assert.equal((await get('SELECT email FROM users WHERE id=?', id)).email, 'nr@x.bo');
  assert.equal((await get('SELECT must_change_pw FROM users WHERE id=?', id)).must_change_pw, 1);
  await login('nr@x.bo', temp_password);
  assert.equal((await admin('POST', `/api/users/${id}/deactivate`)).statusCode, 200);
  assert.equal((await get('SELECT COUNT(*) n FROM sessions WHERE user_id=?', id)).n, 0);
  assert.equal((await admin('GET', '/api/roles/matrix.xls')).statusCode, 403);   // sin "Roles y matriz"
  const osi = await login('camila.rodas');
  const x = await osi('GET', '/api/roles/matrix.xls');
  assert.equal(x.statusCode, 200);
  assert.match(x.body, /<Workbook/);
  assert.doesNotMatch(x.body, /nivel/i);
  const c = (await osi('GET', `/api/roles/compare?ids=${rid('doctor')},${rid('nurse')}`)).json();
  assert.ok(c.permissions.some(p => p.diff));
});

test('la bitácora queda íntegra tras todas las operaciones', async () => {
  const a = await login('ines.salazar');
  const v = (await a('POST', '/api/audit/verify')).json();
  assert.equal(v.ok, true, JSON.stringify(v));
  assert.ok(v.checked > 50);
  for (const action of ['crear_rol', 'editar_rol', 'eliminar_rol', 'matriz_permisos', 'editar_usuario', 'editar_asignacion', 'cambiar_rol', 'alta_usuario', 'baja_usuario', 'desbloquear', 'editar_mi_cuenta', 'login', 'bloqueo'])
    assert.ok((await get('SELECT 1 x FROM audit_log WHERE action=?', action)), `falta evento ${action}`);
  // el oficial de seguridad ya no audita (segregación)
  const sec = await login('camila.rodas');
  assert.equal((await sec('GET', '/api/audit')).statusCode, 403);
});

test('contraseñas: complejidad, historial de 5, vencimiento a 90 días y código USR', async () => {
  const nuevo = await login('lucas.molina');
  assert.equal((await nuevo('POST', '/api/auth/password', { current: 'Medical2026!', password: 'Corta1!' })).statusCode, 400);
  assert.equal((await nuevo('POST', '/api/auth/password', { current: 'Medical2026!', password: 'SinSimbolo2026' })).statusCode, 400);
  const ok = await nuevo('POST', '/api/auth/password', { current: 'Medical2026!', password: 'Clave#Nueva2026' });
  assert.equal(ok.statusCode, 200, ok.body);
  assert.equal((await nuevo('POST', '/api/auth/password', { current: 'Clave#Nueva2026', password: 'Once#Chars1' })).statusCode, 400);
  const repetida = await nuevo('POST', '/api/auth/password', { current: 'Clave#Nueva2026', password: 'Clave#Nueva2026' });
  assert.equal(repetida.statusCode, 400);
  assert.match(repetida.json().error, /últimas 5/);

  await prisma.users.update({ where: { username: 'carmen.flores' }, data: { password_changed_at: ts(-91 * DAY) } });
  const r = await loginRaw(app, 'carmen.flores');
  assert.equal(r.json().must_change_pw, true);

  assert.match((await get('SELECT code FROM users WHERE username=?', 'franco.parra')).code, /^USR-\d{5}$/);
});

test('doble factor TOTP obligatorio: enrolamiento con QR, código y bloqueo', async () => {
  const { totp } = await import('../src/core.js');
  // RFC 6238, apéndice B (SHA-1, secreto "12345678901234567890"): T=59 s → 94287082 → 6 dígitos 287082
  assert.equal(totp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 59000), '287082');
  const url = '/api/auth/login', email = 'silvia.ramos@medicalsys.bo', password = 'Medical2026!';
  // solo la contraseña no abre sesión: primero pide escanear el código QR
  const s1 = await app.inject({ method: 'POST', url, payload: { email, password } });
  assert.equal(s1.statusCode, 200);
  assert.equal(s1.json().mfa, 'setup');
  assert.match(s1.json().otpauth, /^otpauth:\/\/totp\/MedicalSys:.+secret=[A-Z2-7]{32}/);
  assert.ok(!s1.cookies.some(c => c.name === 'sid'));
  // código incorrecto cuenta como intento fallido
  const bad = await app.inject({ method: 'POST', url, payload: { email, password, code: totp(s1.json().secret, Date.now() - 600000) } });
  assert.equal(bad.statusCode, 401);
  assert.match(bad.json().error, /Código de verificación/);
  assert.equal((await get('SELECT failed_attempts FROM users WHERE email=?', email)).failed_attempts, 1);
  const ok = await app.inject({ method: 'POST', url, payload: { email, password, code: totp(s1.json().secret) } });
  assert.equal(ok.statusCode, 200, ok.body);
  assert.ok(ok.cookies.some(c => c.name === 'sid'));
  // ya enrolado: no vuelve a entregar el secreto
  const s2 = (await app.inject({ method: 'POST', url, payload: { email, password } })).json();
  assert.deepEqual(s2, { mfa: 'required' });
  assert.ok(await get(`SELECT 1 x FROM audit_log WHERE action='mfa_activado' AND username='silvia.ramos'`));
  // tres códigos erróneos bloquean la cuenta
  for (let i = 0; i < 3; i++) await app.inject({ method: 'POST', url, payload: { email, password, code: '000000' } });
  assert.equal((await get('SELECT locked FROM users WHERE email=?', email)).locked, 1);
});
