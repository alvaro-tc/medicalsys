import { test } from 'node:test';
import assert from 'node:assert/strict';
const { buildApp } = await import('../src/app.js');
const { get, prisma } = await import('../src/db.js');
const { login: loginAs, loginRaw } = await import('./helpers.js');
const app = await buildApp({ logger: false });

const login = (who, password) => loginAs(app, who, password);

test('una sola casa matriz: transferencia y no se desactiva', async () => {
  const a = await login('alvaro.torrez');   // organización y sucursales: admin. de plataforma (matriz)
  const r = await a('POST', '/api/branches', { name: 'Sucursal Norte', is_main: true, org_id: 1 });
  assert.equal(r.statusCode, 200, r.body);
  const id = r.json().id;
  const mains = (await a('GET', '/api/branches?org_id=1')).json().filter(b => b.is_main);
  assert.equal(mains.length, 1);
  assert.equal(mains[0].id, id);
  assert.equal((await a('PATCH', `/api/branches/${id}`, { active: false })).statusCode, 400);
  assert.equal((await a('PUT', `/api/branches/${id}`, { name: 'Sucursal Norte', is_main: false })).statusCode, 400);
  // otra org no ve ni toca sucursales ajenas
  const n = await login('elsa.montano');
  assert.ok((await n('GET', '/api/branches')).json().every(b => b.org_id === 2));
  assert.equal((await n('PATCH', `/api/branches/${id}`, { active: true })).statusCode, 403);
});

test('permisos 403', async () => {
  const m = await login('franco.parra');
  assert.equal((await m('PUT', '/api/org', { legal_name: 'x', trade_name: 'x', timezone: 'America/La_Paz' })).statusCode, 403);
  assert.equal((await m('POST', '/api/services', { code: 'X', name: 'x', type: 'consulta', duration_min: 10, price_bob: 1 })).statusCode, 403);
  assert.equal((await m('GET', '/api/platform/orgs')).statusCode, 403);
  assert.equal((await m('GET', '/api/services?active=1')).statusCode, 200);
  const a = await login('jose.yujra');
  assert.equal((await a('GET', '/api/platform/orgs')).statusCode, 403);
  assert.equal((await a('PUT', '/api/org', { legal_name: 'x', trade_name: 'x', timezone: 'America/La_Paz' })).statusCode, 403);
  assert.equal((await a('GET', '/api/plan')).statusCode, 200);   // ve su suscripción
});

test('prestaciones: alta, búsqueda y código duplicado (admin. de la organización)', async () => {
  const a = await login('jose.yujra');
  const s = { code: 'eco-01', name: 'Ecografía abdominal', type: 'estudio', specialty: 'Medicina general', duration_min: 30, price_bob: 280, requires_consent: false };
  assert.equal((await a('POST', '/api/services', s)).statusCode, 200);
  assert.equal((await a('POST', '/api/services', s)).statusCode, 409);
  const found = (await a('GET', '/api/services?q=ECO-01')).json();
  assert.equal(found.length, 1);
  assert.equal(found[0].code, 'ECO-01');
});

test('consumo del plan y plataforma', async () => {
  const n = await login('elsa.montano');
  const u = (await n('GET', '/api/plan')).json();
  const by = Object.fromEntries(u.usage.map(x => [x.key, x]));
  assert.equal(u.plan.name, 'Básico');
  assert.equal(by.users.used, (await get('SELECT COUNT(*) n FROM users WHERE org_id=2 AND active=1')).n);
  assert.equal(by.branches.used, 1);
  assert.equal(by.storage.used, 410);
  assert.deepEqual(Object.keys(by), ['users', 'branches', 'storage']);

  const p = await login('alvaro.torrez');
  const orgs = (await p('GET', '/api/platform/orgs')).json();
  assert.ok(orgs.length >= 2);
  const r = await p('POST', '/api/platform/orgs', { legal_name: 'Clínica Test S.R.L.', trade_name: 'Clínica Test', email: 'a@b.bo', timezone: 'America/La_Paz', plan_id: 1, branch_name: 'Casa matriz' });
  assert.equal(r.statusCode, 200, r.body);
  const id = r.json().id;
  assert.equal((await get('SELECT COUNT(*) n FROM branches WHERE org_id=? AND is_main=1', id)).n, 1);
  // org 1 tiene más usuarios que el plan Básico
  assert.equal((await p('PUT', '/api/platform/orgs/1/plan', { plan_id: 1 })).statusCode, 409);
  assert.equal((await p('PUT', `/api/platform/orgs/${id}/plan`, { plan_id: 2 })).statusCode, 200);
  assert.equal((await p('PATCH', `/api/platform/orgs/${id}`, { active: false })).statusCode, 200);

  // El admin. de plataforma no pertenece a ningún centro médico
  const me = (await p('GET', '/api/me')).json();
  assert.equal(me.org_id, null);
  assert.equal(me.org_name, 'Plataforma');
  assert.equal((await p('GET', '/api/home')).statusCode, 200);
  assert.equal((await p('GET', '/api/plan')).statusCode, 400);
  assert.equal((await p('GET', '/api/plan?org_id=2')).statusCode, 200);
  const osi = await login('camila.rodas');
  assert.equal((await osi('GET', '/api/users?q=alvaro.torrez')).json()[0]?.org_name, 'Plataforma');
  // el OSI tampoco pertenece a ningún centro: elige la organización de cada cuenta nueva y la bitácora queda en esa organización
  assert.equal((await osi('GET', '/api/me')).json().org_id, null);
  assert.equal((await osi('GET', '/api/orgs')).json().length, (await get('SELECT COUNT(*) n FROM organizations')).n);
  const role = (await get("SELECT id FROM roles WHERE code='nurse'")).id;
  assert.equal((await osi('POST', '/api/users', { full_name: 'Sin Org', email: 'sinorg@x.bo', role: { role_id: role } })).statusCode, 400);
  const nu = await osi('POST', '/api/users', { org_id: 1, full_name: 'Enfermera Norte', email: 'enf.norte@x.bo', role: { role_id: role } });
  assert.equal(nu.statusCode, 200, nu.body);
  assert.equal((await get('SELECT org_id FROM users WHERE id=?', nu.json().id)).org_id, 1);
  assert.equal((await get("SELECT org_id FROM audit_log WHERE action='alta_usuario' ORDER BY id DESC LIMIT 1")).org_id, 1);

  // Tarifario de la plataforma: precio de cada plan (no las prestaciones de una organización)
  assert.equal((await p('POST', '/api/services', { org_id: 1, code: 'X-1', name: 'x', type: 'consulta', duration_min: 10, price_bob: 1 })).statusCode, 403);
  assert.equal((await p('PUT', '/api/platform/plans/1/price', { price_bob: 399.5 })).statusCode, 200);
  assert.equal((await p('GET', '/api/platform/plans')).json().find(x => x.id === 1).price_bob, 399.5);
  assert.equal((await p('PUT', '/api/platform/plans/1/price', { price_bob: -1 })).statusCode, 400);
  assert.equal((await n('PUT', '/api/platform/plans/1/price', { price_bob: 1 })).statusCode, 403);

  // Planes de suscripción
  const np = await p('POST', '/api/platform/plans', { name: 'Empresarial', max_users: 200, max_branches: 30, max_storage_mb: 51200 });
  assert.equal(np.statusCode, 200, np.body);
  assert.equal((await p('POST', '/api/platform/plans', { name: 'empresarial', max_users: 1, max_branches: 1, max_storage_mb: 1 })).statusCode, 409);
  // org 1 (plan Profesional) tiene más de 1 usuario: no se puede bajar el límite
  assert.equal((await p('PUT', '/api/platform/plans/2', { name: 'Profesional', max_users: 1, max_branches: 10, max_storage_mb: 10240 })).statusCode, 409);
  assert.equal((await p('PUT', '/api/platform/plans/2', { name: 'Profesional', max_users: 60, max_branches: 10, max_storage_mb: 10240 })).statusCode, 200);
  assert.equal((await n('POST', '/api/platform/plans', { name: 'X', max_users: 1, max_branches: 1, max_storage_mb: 1 })).statusCode, 403);
});

test('suscripción: el admin. de plataforma la cancela o la deja vencer y la organización queda sin acceso', async () => {
  const p = await login('alvaro.torrez');
  const PLAN = /no tiene un plan activo/;
  const sub = async s => (await s('GET', '/api/plan')).json().subscription;
  const admin = await login('elsa.montano');
  const staff = await login('marco.herrera');
  assert.deepEqual(await sub(admin), { status: 'vigente', active: true, until: '2027-12-31' });

  assert.equal((await p('PATCH', '/api/platform/orgs/2', { active: false })).statusCode, 200);
  // el personal no ingresa: mensaje claro en vez de "contraseña incorrecta"
  const r = await loginRaw(app, 'marco.herrera');
  assert.equal(r.statusCode, 403);
  assert.match(r.json().error, PLAN);
  assert.equal((await staff('GET', '/api/me')).statusCode, 401);   // sus sesiones se cerraron
  // el admin. de la organización ingresa solo para ver su suscripción cancelada
  const a = await login('elsa.montano');
  assert.equal((await a('GET', '/api/me')).json().plan_active, false);
  assert.equal((await sub(a)).status, 'cancelada');
  const denied = await a('GET', '/api/patients');
  assert.equal(denied.statusCode, 403);
  assert.match(denied.json().error, PLAN);
  // otra organización no se ve afectada
  assert.equal((await (await login('juan.claros'))('GET', '/api/patients')).statusCode, 200);

  // renovación: reactivar y fijar vigencia; una vigencia pasada se rechaza
  assert.equal((await p('PATCH', '/api/platform/orgs/2', { active: true })).statusCode, 200);
  assert.equal((await p('PUT', '/api/platform/orgs/2/plan', { plan_id: 1, plan_until: '2020-01-01' })).statusCode, 400);
  assert.equal((await p('PUT', '/api/platform/orgs/2/plan', { plan_id: 1, plan_until: '2030-06-30' })).statusCode, 200);
  assert.equal((await sub(a)).until, '2030-06-30');
  assert.equal((await a('GET', '/api/patients')).statusCode, 200);

  // vencida: la fecha de vigencia pasó → mismo bloqueo, sin que nadie la cancele
  await prisma.organizations.update({ where: { id: 2 }, data: { plan_until: '2020-01-01' } });
  assert.equal((await sub(a)).status, 'vencida');
  assert.equal((await a('GET', '/api/patients')).statusCode, 403);
  assert.equal((await loginRaw(app, 'marco.herrera')).statusCode, 403);
  await prisma.organizations.update({ where: { id: 2 }, data: { plan_until: '2027-12-31' } });
  // solo plataforma gestiona suscripciones
  assert.equal((await a('PATCH', '/api/platform/orgs/2', { active: false })).statusCode, 403);
});
