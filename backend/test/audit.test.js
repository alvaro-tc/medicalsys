import { test } from 'node:test';
import assert from 'node:assert/strict';
const { buildApp } = await import('../src/app.js');
const { prisma, get } = await import('../src/db.js');
const app = await buildApp({ logger: false });

async function login(username, password = 'Medical2026!') {
  const r = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `${username}@medicalsys.bo`, password } });
  assert.equal(r.statusCode, 200, r.body);
  const sid = r.cookies.find(c => c.name === 'sid').value;
  return (method, url, payload) => app.inject({ method, url, payload, cookies: { sid } });
}

test('verificación ok tras varios eventos', async () => {
  await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'admin@medicalsys.bo', password: 'mal' } });
  const a = await login('auditor');
  await login('medico');
  const r = await a('POST', '/api/audit/verify');
  assert.equal(r.statusCode, 200, r.body);
  const v = r.json();
  assert.equal(v.ok, true);
  assert.ok(v.checked >= 3);
  const last = (await get('SELECT * FROM audit_log ORDER BY id DESC LIMIT 1'));
  assert.equal(last.action, 'verificar');
});

test('la bitácora no se puede manipular (trigger)', async () => {
  await assert.rejects(prisma.audit_log.update({ where: { id: 1 }, data: { detail: 'x' } }), /inmutable/);
  await assert.rejects(prisma.audit_log.delete({ where: { id: 1 } }), /inmutable/);
});

test('lista, resumen, detalle y filtros', async () => {
  const a = await login('auditor');
  const list = (await a('GET', '/api/audit?result=denied&size=5')).json();
  assert.ok(list.total >= 1);
  assert.ok(list.rows.every(r => r.result === 'denied'));
  const s = (await a('GET', '/api/audit/summary')).json();
  assert.ok(s.denied >= 1 && s.top_users.length >= 1 && s.areas.includes('auth'));
  const d = await a('GET', `/api/audit/${list.rows[0].id}`);
  assert.equal(d.statusCode, 200);
  assert.ok(d.json().hash && d.json().prev_hash);
});

test('exportación queda registrada; auditor externo no puede exportar', async () => {
  const a = await login('auditor');
  const r = await a('GET', '/api/audit/export.csv?area=auth');
  assert.equal(r.statusCode, 200);
  assert.match(r.headers['content-type'], /text\/csv/);
  assert.ok(r.body.startsWith('﻿"id"'));
  const last = (await get('SELECT * FROM audit_log ORDER BY id DESC LIMIT 1'));
  assert.equal(last.action, 'exportar');
  assert.match(last.detail, /"area":"auth"/);

  const ext = await login('auditorext');
  assert.equal((await ext('GET', '/api/audit')).statusCode, 200);
  assert.equal((await ext('GET', '/api/audit/export.csv')).statusCode, 403);
  assert.equal((await ext('POST', '/api/audit/verify')).statusCode, 403);
  assert.equal((await get('SELECT result FROM audit_log ORDER BY id DESC LIMIT 1')).result, 'denied');
});

test('inicio devuelve paneles según permisos', async () => {
  const adm = (await (await login('admin'))('GET', '/api/home')).json().panels;
  assert.ok(adm.plan && adm.staff && adm.today);
  assert.equal(adm.unsigned, undefined);
  const med = (await (await login('medico'))('GET', '/api/home')).json().panels;
  assert.ok(med.unsigned && med.studies && med.today?.own);
  assert.equal(med.plan, undefined);
  const pac = (await (await login('paciente'))('GET', '/api/home')).json().panels;
  assert.deepEqual(Object.keys(pac), ['portal']);
});
