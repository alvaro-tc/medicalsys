// Portal del paciente (RF-25): el paciente confirma o revoca el acceso de otros centros a sus datos.
import { randomInt } from 'node:crypto';
import { all, db, ts, DAY, isFresh } from '../db.js';
import { guard, audit, fail } from '../core.js';

const PENDING_HOURS = 24;     // vigencia del código
const ACTIVE_DAYS = 30;       // vigencia del acceso confirmado

const newCode = () => String(randomInt(0, 1_000_000)).padStart(6, '0');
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

export default async function (app) {
  if (isFresh) {
    // Demo: Centro Médico Norte pidió acceso a la paciente 1 (Clínica San Gabriel)
    const norte = await db().users.findUnique({ where: { username: 'marco.herrera' } });
    if (norte) await createRequest({ id: norte.id, org_id: 2 }, 1, 'Continuidad de atención: consulta en Santa Cruz');
  }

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
