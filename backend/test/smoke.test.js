import { test } from 'node:test';
import assert from 'node:assert/strict';
const { buildApp } = await import('../src/app.js');
const app = await buildApp({ logger: false });

async function login(username, password = 'Medical2026!') {
  const r = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `${username}@medicalsys.bo`, password } });
  assert.equal(r.statusCode, 200, r.body);
  const sid = r.cookies.find(c => c.name === 'sid').value;
  return (method, url, payload) => app.inject({ method, url, payload, cookies: { sid } });
}

test('login, me y permisos', async () => {
  const bad = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'admin@medicalsys.bo', password: 'x' } });
  assert.equal(bad.statusCode, 401);
  const a = await login('admin');
  const me = (await a('GET', '/api/me')).json();
  assert.ok(me.perms.includes('org.manage'));
  assert.equal((await app.inject({ url: '/api/me' })).statusCode, 401);
});

test('contraseña temporal obliga a cambiarla', async () => {
  const n = await login('nuevo');
  assert.equal((await n('GET', '/api/search?q=ma')).statusCode, 403);
  assert.equal((await n('POST', '/api/auth/password', { current: 'Medical2026!', password: 'Nueva#Clave1234' })).statusCode, 200);
  assert.equal((await n('GET', '/api/search?q=ma')).statusCode, 200);
});

test('encuentro firmado es inmutable (trigger)', async () => {
  const { prisma } = await import('../src/db.js');
  const { id } = await prisma.encounters.create({ data: { org_id: 1, patient_id: 1, professional_id: 1, status: 'firmado' } });
  await assert.rejects(prisma.encounters.update({ where: { id }, data: { note: 'x' } }), /firmado/);
  await assert.rejects(prisma.vitals.create({ data: { encounter_id: id, heart_rate: 80 } }), /cerrado/);
});
