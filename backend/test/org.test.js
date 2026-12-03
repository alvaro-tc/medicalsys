import { test } from 'node:test';
import assert from 'node:assert/strict';
const { buildApp } = await import('../src/app.js');
const { get } = await import('../src/db.js');
const app = await buildApp({ logger: false });

async function login(username, password = 'Medical2026!') {
  const r = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `${username}@medicalsys.bo`, password } });
  assert.equal(r.statusCode, 200, r.body);
  const sid = r.cookies.find(c => c.name === 'sid').value;
  return (method, url, payload) => app.inject({ method, url, payload, cookies: { sid } });
}

test('una sola casa matriz: transferencia y no se desactiva', async () => {
  const a = await login('admin');
  const r = await a('POST', '/api/branches', { name: 'Sucursal Norte', is_main: true });
  assert.equal(r.statusCode, 200, r.body);
  const id = r.json().id;
  const mains = (await a('GET', '/api/branches')).json().filter(b => b.is_main);
  assert.equal(mains.length, 1);
  assert.equal(mains[0].id, id);
  assert.equal((await a('PATCH', `/api/branches/${id}`, { active: false })).statusCode, 400);
  assert.equal((await a('PUT', `/api/branches/${id}`, { name: 'Sucursal Norte', is_main: false })).statusCode, 400);
  // otra org no ve ni toca sucursales ajenas
  const n = await login('norteadmin');
  assert.ok((await n('GET', '/api/branches')).json().every(b => b.org_id === 2));
  assert.equal((await n('PATCH', `/api/branches/${id}`, { active: true })).statusCode, 404);
});

test('permisos 403', async () => {
  const m = await login('medico');
  assert.equal((await m('PUT', '/api/org', { legal_name: 'x', trade_name: 'x', timezone: 'America/La_Paz' })).statusCode, 403);
  assert.equal((await m('POST', '/api/services', { code: 'X', name: 'x', type: 'consulta', duration_min: 10, price_bob: 1 })).statusCode, 403);
  assert.equal((await m('GET', '/api/platform/orgs')).statusCode, 403);
  assert.equal((await m('GET', '/api/services?active=1')).statusCode, 200);
  const a = await login('admin');
  assert.equal((await a('GET', '/api/platform/orgs')).statusCode, 403);
});

test('tarifario: alta, búsqueda y código duplicado', async () => {
  const a = await login('admin');
  const s = { code: 'eco-01', name: 'Ecografía abdominal', type: 'estudio', specialty: 'Medicina general', duration_min: 30, price_bob: 280, requires_consent: false };
  assert.equal((await a('POST', '/api/services', s)).statusCode, 200);
  assert.equal((await a('POST', '/api/services', s)).statusCode, 409);
  const found = (await a('GET', '/api/services?q=ECO-01')).json();
  assert.equal(found.length, 1);
  assert.equal(found[0].code, 'ECO-01');
});

test('consumo del plan y plataforma', async () => {
  const n = await login('norteadmin');
  const u = (await n('GET', '/api/plan')).json();
  const by = Object.fromEntries(u.usage.map(x => [x.key, x]));
  assert.equal(u.plan.name, 'Básico');
  assert.equal(by.users.used, (await get('SELECT COUNT(*) n FROM users WHERE org_id=2 AND active=1')).n);
  assert.equal(by.branches.used, 1);
  assert.equal(by.storage.used, 410);
  assert.deepEqual(Object.keys(by), ['users', 'branches', 'storage']);

  const p = await login('plataforma');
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
  assert.equal((await p('PATCH', '/api/platform/orgs/1', { active: false })).statusCode, 400);
});
