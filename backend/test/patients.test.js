import { test } from 'node:test';
import assert from 'node:assert/strict';
const { buildApp } = await import('../src/app.js');
const { login: loginAs, loginRaw } = await import('./helpers.js');
const app = await buildApp({ logger: false });

const login = (who, password) => loginAs(app, who, password);

test('búsqueda paginada, registro y duplicado 409', async () => {
  const a = await login('juan.claros');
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
  const m = (await (await login('franco.parra'))('GET', '/api/patients/1')).json();
  assert.ok(m.clinical && Array.isArray(m.encounters));
});

test('sin "Acceso otro centro (OTP)" en la matriz: el centro no puede pedir acceso', async () => {
  const n = await login('marco.herrera');
  assert.equal((await n('GET', '/api/patients/2')).statusCode, 404);
  assert.equal((await n('GET', '/api/access')).statusCode, 404);
});

test('portal: el paciente confirma y revoca', async () => {
  const p = await login('maria.quispe');
  const n = await login('marco.herrera');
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
