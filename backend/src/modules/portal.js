// Acceso a pacientes de otra organización (RF-24) y portal del paciente (RF-25).
import { randomInt } from 'node:crypto';
import { all, get, db, ts, DAY, isFresh } from '../db.js';
import { guard, audit, fail, parse, z, zx } from '../core.js';

const PENDING_HOURS = 24;     // vigencia del código
const ACTIVE_DAYS = 30;       // vigencia del acceso confirmado

const newCode = () => String(randomInt(0, 1_000_000)).padStart(6, '0');
// "María Quispe Mamani" → "M**** Q***** M*****"
export const maskName = s => String(s || '').split(/\s+/).filter(Boolean).map(w => w[0] + '*'.repeat(Math.max(2, w.length - 1))).join(' ');
// Estado efectivo: pendientes o activos vencidos se muestran como 'expired'
// (la hora actual se pasa como primer parámetro de la consulta)
const STATUS = `CASE WHEN a.status IN ('pending','active') AND a.expires_at <= ?::text THEN 'expired' ELSE a.status END`;

const ACCESS_COLS = `a.id, a.patient_id, a.requesting_org_id, a.reason, ${STATUS} status, a.expires_at, a.created_at, a.confirmed_at, a.revoked_at,
  ro.trade_name requesting_org, ru.full_name requested_by_name, po.trade_name patient_org, p.first_name||' '||p.last_name patient_name, p.doc_type, p.doc_number`;
const ACCESS_FROM = `patient_access a JOIN patients p ON p.id=a.patient_id JOIN organizations po ON po.id=p.org_id
  JOIN organizations ro ON ro.id=a.requesting_org_id JOIN users ru ON ru.id=a.requested_by`;

async function createRequest(user, patient_id, reason) {
  const code = newCode();
  await db().patient_access.updateMany({ where: { patient_id, requesting_org_id: user.org_id, status: 'pending' }, data: { status: 'expired' } });
  const { id } = await db().patient_access.create({ data: { patient_id, requesting_org_id: user.org_id, requested_by: user.id, reason, code,
    status: 'pending', expires_at: ts(PENDING_HOURS * 3600e3) } });
  return { id, code };
}
const expired = a => a.expires_at <= ts();
const activate = id => db().patient_access.update({ where: { id }, data: { status: 'active', confirmed_at: ts(), expires_at: ts(ACTIVE_DAYS * DAY) } });

const mineAsCenter = async req => {
  const id = Math.trunc(req.params.id);
  const a = id > 0 && id < 2 ** 31 ? await db().patient_access.findFirst({ where: { id, requesting_org_id: req.user.org_id } }) : null;
  return a || fail(404, 'Solicitud no encontrada');
};

export default async function (app) {
  if (isFresh) {
    // Demo: Centro Médico Norte pidió acceso a la paciente 1 (Clínica San Gabriel)
    const norte = await db().users.findUnique({ where: { username: 'norte' } });
    if (norte) await createRequest({ id: norte.id, org_id: 2 }, 1, 'Continuidad de atención: consulta en Santa Cruz');
  }

  // ───────── Centro solicitante (patients.cross) ─────────
  // Buscar el documento en OTRAS organizaciones: solo nombre enmascarado y organización
  app.get('/api/access/lookup', { preHandler: guard('patients.cross') }, async req => {
    const d = parse(z.object({ doc_type: z.string().trim().default('CI'), doc_number: zx.str() }), req.query);
    const rows = await all(`SELECT p.id patient_id, p.first_name||' '||p.last_name name, o.trade_name org_name,
        (SELECT ${STATUS} FROM patient_access a WHERE a.patient_id=p.id AND a.requesting_org_id=? ORDER BY a.id DESC LIMIT 1) last_status
      FROM patients p JOIN organizations o ON o.id=p.org_id WHERE p.doc_type=? AND p.doc_number=? AND p.org_id<>?`,
      ts(), req.user.org_id, d.doc_type, d.doc_number, req.user.org_id);
    await audit(req, { area: 'accesos', action: 'buscar_otro_centro', detail: { doc_type: d.doc_type, encontrados: rows.length } });
    return rows.map(r => ({ patient_id: r.patient_id, masked_name: maskName(r.name), org_name: r.org_name, last_status: r.last_status }));
  });

  app.get('/api/access', { preHandler: guard('patients.cross') }, async req => {
    const rows = await all(`SELECT ${ACCESS_COLS} FROM ${ACCESS_FROM} WHERE a.requesting_org_id=? ORDER BY a.id DESC LIMIT 200`, ts(), req.user.org_id);
    return rows.map(r => ({ ...r, patient_name: r.status === 'active' ? r.patient_name : maskName(r.patient_name) }));
  });

  app.post('/api/access', { preHandler: guard('patients.cross') }, async req => {
    const d = parse(z.object({ patient_id: zx.id, reason: zx.str(3) }), req.body);
    const p = await db().patients.findUnique({ where: { id: d.patient_id }, select: { id: true, org_id: true, phone: true } });
    if (!p || p.org_id === req.user.org_id) fail(404, 'Paciente no encontrado en otro centro');
    if (!p.phone) fail(400, 'El paciente no tiene teléfono registrado en su centro; pídale que confirme desde su portal');
    if (await db().patient_access.findFirst({ where: { patient_id: p.id, requesting_org_id: req.user.org_id, status: 'active', expires_at: { gt: ts() } } }))
      fail(409, 'Ya tiene un acceso vigente a este paciente');
    const { id } = await createRequest(req.user, p.id, d.reason);
    await audit(req, { area: 'accesos', action: 'solicitar', patient_id: p.id, detail: { access_id: id } });
    return { id };
  });

  app.post('/api/access/:id/confirm', { preHandler: guard('patients.cross') }, async req => {
    const { code } = parse(z.object({ code: z.string().trim().regex(/^\d{6}$/, 'código de 6 dígitos') }), req.body);
    const a = await mineAsCenter(req);
    if (a.status !== 'pending' || expired(a)) fail(409, 'La solicitud ya no está pendiente o venció');
    if (a.code !== code) {
      await audit(req, { area: 'accesos', action: 'confirmar_codigo', result: 'denied', patient_id: a.patient_id, detail: { access_id: a.id } });
      fail(400, 'Código incorrecto');
    }
    await activate(a.id);
    await audit(req, { area: 'accesos', action: 'confirmar_codigo', patient_id: a.patient_id, detail: { access_id: a.id } });
    return { ok: true, patient_id: a.patient_id };
  });

  app.post('/api/access/:id/revoke', { preHandler: guard('patients.cross') }, async req => {
    const a = await mineAsCenter(req);
    if (!['pending', 'active'].includes(a.status)) fail(409, 'La solicitud ya no está vigente');
    await db().patient_access.update({ where: { id: a.id }, data: { status: 'revoked', revoked_at: ts(), revoked_by: req.user.id } });
    await audit(req, { area: 'accesos', action: 'revocar', patient_id: a.patient_id, detail: { access_id: a.id, por: 'centro' } });
    return { ok: true };
  });

  // ───────── Portal del paciente (portal.access) ─────────
  // Todas las fichas del paciente (mismo documento en cualquier organización)
  const myRecords = async req => {
    if (!req.user.patient_id) fail(403, 'Su cuenta no está vinculada a un paciente');
    const me = await db().patients.findUnique({ where: { id: req.user.patient_id }, select: { id: true, doc_type: true, doc_number: true, first_name: true, last_name: true } });
    if (!me) fail(404, 'Paciente no encontrado');
    const ids = (await db().patients.findMany({ where: { doc_type: me.doc_type, doc_number: me.doc_number }, select: { id: true } })).map(r => r.id);
    return { me, ids };
  };
  const mine = async (req, id) => {
    const { ids } = await myRecords(req);
    const a = await db().patient_access.findFirst({ where: { id: Math.trunc(id) || 0, patient_id: { in: ids } } });
    if (!a) fail(404, 'Solicitud no encontrada');
    return a;
  };

  app.get('/api/portal/access', { preHandler: guard('portal.access') }, async req => {
    const { me, ids } = await myRecords(req);
    const items = await all(`SELECT ${ACCESS_COLS}, CASE WHEN a.status='pending' THEN a.code END code FROM ${ACCESS_FROM} WHERE a.patient_id = ANY(?::int[]) ORDER BY a.id DESC`, ts(), ids);
    await audit(req, { area: 'portal', action: 'ver_accesos', patient_id: me.id });
    return { patient: { name: `${me.first_name} ${me.last_name}`, doc_type: me.doc_type, doc_number: me.doc_number }, items };
  });

  app.post('/api/portal/access/:id/confirm', { preHandler: guard('portal.access') }, async req => {
    const a = await mine(req, req.params.id);
    if (a.status !== 'pending' || expired(a)) fail(409, 'La solicitud ya no está pendiente o venció');
    await activate(a.id);
    await audit(req, { area: 'portal', action: 'confirmar_acceso', patient_id: a.patient_id, detail: { access_id: a.id } });
    return { ok: true };
  });

  app.post('/api/portal/access/:id/revoke', { preHandler: guard('portal.access') }, async req => {
    const a = await mine(req, req.params.id);
    if (!['pending', 'active'].includes(a.status)) fail(409, 'La solicitud ya no está vigente');
    const status = a.status === 'pending' ? 'rejected' : 'revoked';
    await db().patient_access.update({ where: { id: a.id }, data: { status, revoked_at: ts(), revoked_by: req.user.id } });
    await audit(req, { area: 'portal', action: status === 'rejected' ? 'rechazar_acceso' : 'revocar_acceso', patient_id: a.patient_id, severity: 'warning', detail: { access_id: a.id } });
    return { ok: true, status };
  });
}
