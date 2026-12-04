// RF-08: paneles del inicio según permisos. Solo devuelve los paneles que el usuario puede ver.
import { all, get, db, ts, DAY } from '../db.js';
import { can, orgScope } from '../core.js';

// Fecha local de la organización (AAAA-MM-DD)
const localDate = tz => { try { return new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'America/La_Paz' }).format(new Date()); } catch { return new Date().toISOString().slice(0, 10); } };
const PNAME = `p.first_name || ' ' || p.last_name`;

export default async function (app) {
  app.get('/api/home', async req => {
    const u = req.user, panels = {};
    const prof = await db().professionals.findUnique({ where: { user_id: u.id }, select: { id: true } });
    const org = u.global ? {} : { org_id: u.org_id };
    const day = localDate(u.timezone), month = day.slice(0, 7);

    if (can(u, 'clinical.sign')) {
      const items = prof ? await all(`SELECT e.id, e.started_at, e.reason, e.patient_id, ${PNAME} patient_name FROM encounters e
        JOIN patients p ON p.id = e.patient_id WHERE e.status = 'abierto' AND e.professional_id = ? AND ${orgScope(req, 'e')}
        ORDER BY e.started_at LIMIT 8`, prof.id) : [];
      const count = prof ? await db().encounters.count({ where: { ...org, status: 'abierto', professional_id: prof.id } }) : 0;
      panels.unsigned = { count, items };
    }

    if (can(u, 'studies.read')) {
      const recent = `s.status = 'informada' AND COALESCE(s.result_at, s.requested_at) >= ? AND ${orgScope(req, 's')}`, since = ts(-7 * DAY);
      panels.studies = {
        count: (await get(`SELECT COUNT(*) n FROM study_orders s WHERE ${recent}`, since)).n,
        items: await all(`SELECT s.id, s.study, s.priority, s.result_at, s.patient_id, ${PNAME} patient_name FROM study_orders s
          JOIN patients p ON p.id = s.patient_id WHERE ${recent} ORDER BY COALESCE(s.result_at, s.requested_at) DESC LIMIT 8`, since),
      };
    }

    if (can(u, 'org.plan') && u.org_id) {   // plan propio; el personal de plataforma los ve todos en /platform
      const o = await db().organizations.findUnique({ where: { id: u.org_id }, include: { plan: true } });
      const active = { where: { org_id: u.org_id, active: 1 } };
      if (o) panels.plan = {
        name: o.plan.name, until: o.plan_until, active: u.plan_active,
        items: [
          { key: 'users', label: 'Usuarios activos', used: await db().users.count(active), max: o.plan.max_users },
          { key: 'branches', label: 'Sucursales activas', used: await db().branches.count(active), max: o.plan.max_branches },
          { key: 'storage', label: 'Almacenamiento (MB)', used: o.storage_used_mb, max: o.plan.max_storage_mb },
        ],
      };
    }

    if (can(u, 'users.read')) {
      const staff = where => db().users.count({ where: { ...org, patient_id: null, ...where } });
      panels.staff = { active: await staff({ active: 1, locked: 0 }), locked: await staff({ active: 1, locked: 1 }),
        temp_password: await staff({ active: 1, must_change_pw: 1 }), inactive: await staff({ active: 0 }) };
    }

    const allAgenda = can(u, 'agenda.read_all');
    if (allAgenda || (can(u, 'agenda.read_own') && prof)) {
      const own = allAgenda ? '' : `AND a.professional_id = ${Number(prof.id)}`;
      panels.today = {
        own: !allAgenda,
        items: await all(`SELECT a.id, a.start_at, a.end_at, a.status, a.modality, a.patient_id, ${PNAME} patient_name, su.full_name professional_name, sv.name service_name
          FROM appointments a JOIN patients p ON p.id = a.patient_id JOIN professionals pr ON pr.id = a.professional_id JOIN users su ON su.id = pr.user_id
          JOIN services sv ON sv.id = a.service_id
          WHERE substr(a.start_at, 1, 10) = ? AND a.status <> 'cancelada' AND ${orgScope(req, 'a')} ${own} ORDER BY a.start_at LIMIT 50`, day),
      };
    }

    if (can(u, 'portal.access') && u.patient_id) {
      panels.portal = {
        pending: await all(`SELECT pa.id, pa.reason, pa.created_at, o.trade_name org_name FROM patient_access pa JOIN organizations o ON o.id = pa.requesting_org_id
          WHERE pa.status = 'pending' AND pa.patient_id = ? ORDER BY pa.created_at DESC`, u.patient_id),
        active: await db().patient_access.count({ where: { status: 'active', patient_id: u.patient_id } }),
      };
    }

    return { date: day, panels };
  });
}
