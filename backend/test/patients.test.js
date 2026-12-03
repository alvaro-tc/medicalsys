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

test('búsqueda paginada, registro y duplicado 409', async () => {
  const a = await login('recepcion');
  const page = (await a('GET', '/api/patients?q=quispe&page=1&size=10')).json();
  assert.equal(page.total, 1);
  assert.ok(Array.isArray((await a('GET', '/api/patients?q=48')).json()));
  const chk = (await a('GET', '/api/patients/check?doc_type=CI&doc_number=4821733')).json();
  assert.equal(chk.exists, true);
  assert.equal(chk.patient.id, 1);
  const base = { doc_type: 'CI', doc_number: '9990001', first_name: 'Ana', last_name: 'Prueba', sex: 'F', birth_date: '1990-01-01' };
  const ok = await a('POST', '/api/patients', base);
  assert.equal(ok.statusCode, 200, ok.body);
  const dup = await a('POST', '/api/patients', { ...base, first_name: 'Otra' });
  assert.equal(dup.statusCode, 409);
  // editar a un documento existente también da 409
  const ed = await a('PUT', `/api/patients/${ok.json().id}`, { ...base, doc_number: '6120458' });
  assert.equal(ed.statusCode, 409);
  // ficha: recepción no ve resumen clínico
  const f = (await a('GET', '/api/patients/1')).json();
  assert.equal(f.access, 'own');
  assert.equal(f.clinical, undefined);
  const m = (await (await login('medico'))('GET', '/api/patients/1')).json();
  assert.ok(m.clinical && Array.isArray(m.encounters));
});

test('acceso entre centros con código y revocación', async () => {
  const n = await login('norte');
  assert.equal((await n('GET', '/api/patients/2')).statusCode, 404);
  const found = (await n('GET', '/api/access/lookup?doc_type=CI&doc_number=6120458')).json();
  assert.equal(found.length, 1);
  assert.equal(found[0].org_name, 'Clínica San Gabriel');
  assert.ok(!found[0].masked_name.includes('Carlos'));
  const req = await n('POST', '/api/access', { patient_id: found[0].patient_id, reason: 'Interconsulta' });
  assert.equal(req.statusCode, 200, req.body);
  const { id } = req.json();
  // el paciente ve el código en su portal y lo dicta
  const { get } = await import('../src/db.js');
  const dev_code = (await get('SELECT code FROM patient_access WHERE id=?', id)).code;
  assert.match(dev_code, /^\d{6}$/);
  const wrong = dev_code === '000000' ? '111111' : '000000';
  assert.equal((await n('POST', `/api/access/${id}/confirm`, { code: wrong })).statusCode, 400);
  assert.equal((await n('GET', '/api/patients/2')).statusCode, 404);
  assert.equal((await n('POST', `/api/access/${id}/confirm`, { code: dev_code })).statusCode, 200);
  const f = (await n('GET', '/api/patients/2')).json();
  assert.equal(f.access, 'shared');
  assert.equal((await n('PUT', '/api/patients/2', { doc_number: '6120458', first_name: 'X', last_name: 'Y' })).statusCode, 403);
  assert.ok((await n('GET', '/api/access')).json().some(r => r.id === id && r.status === 'active'));
  assert.equal((await n('POST', `/api/access/${id}/revoke`)).statusCode, 200);
  assert.equal((await n('GET', '/api/patients/2')).statusCode, 404);
});

test('portal: el paciente confirma y revoca', async () => {
  const p = await login('paciente');
  const n = await login('norte');
  const list = (await p('GET', '/api/portal/access')).json();
  const seeded = list.items.find(i => i.requesting_org === 'Centro Médico Norte' && i.status === 'pending');
  assert.ok(seeded, 'seed pendiente');
  assert.equal((await n('GET', '/api/patients/1')).statusCode, 404);
  assert.equal((await p('POST', `/api/portal/access/${seeded.id}/confirm`)).statusCode, 200);
  assert.equal((await n('GET', '/api/patients/1')).statusCode, 200);
  assert.equal((await p('POST', `/api/portal/access/${seeded.id}/revoke`)).statusCode, 200);
  assert.equal((await n('GET', '/api/patients/1')).statusCode, 404);
  // el personal no puede usar el portal ni otro paciente ver sus accesos
  assert.equal((await n('GET', '/api/portal/access')).statusCode, 403);
  const { all } = await import('../src/db.js');
  assert.ok((await all(`SELECT 1 FROM audit_log WHERE area='portal' AND patient_id=1`)).length >= 2);
});
