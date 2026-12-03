// RF-59..62: bitácora (consulta, resumen, detalle, verificación de integridad y exportación CSV)
import { all, get, db } from '../db.js';
import { guard, audit, fail, orgScope, owned, pageOf, auditHash } from '../core.js';

const RESULTS = ['ok', 'denied', 'error'];
const SEVERITIES = ['info', 'warning', 'critical'];
const FROM = `audit_log a LEFT JOIN users u ON u.id = a.user_id LEFT JOIN patients p ON p.id = a.patient_id
  LEFT JOIN organizations o ON o.id = a.org_id`;
const COLS = `a.*, u.full_name user_name, o.trade_name org_name, p.first_name || ' ' || p.last_name patient_name`;

const nextDay = d => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + 1); return x.toISOString().slice(0, 10); };
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '');

// Filtros comunes (lista, resumen y exportación). Devuelve { where, params, filters }
function filtersOf(req) {
  const q = req.query || {}, w = [orgScope(req, 'a')], p = [], f = {};
  const str = k => String(q[k] ?? '').trim();
  if (isDate(str('from'))) { w.push('a.ts >= ?'); p.push(f.from = str('from')); }
  if (isDate(str('to'))) { f.to = str('to'); w.push('a.ts < ?'); p.push(nextDay(f.to)); }
  if (str('user')) { f.user = str('user'); w.push('(a.username ILIKE ? OR u.full_name ILIKE ?)'); p.push(`%${f.user}%`, `%${f.user}%`); }
  if (Number.isInteger(Number(q.user_id)) && Number(q.user_id) > 0 && q.user_id < 2 ** 31) { f.user_id = Number(q.user_id); w.push('a.user_id = ?'); p.push(f.user_id); }
  if (str('patient')) {
    f.patient = str('patient');
    w.push(`(a.patient_id = ? OR p.first_name || ' ' || p.last_name ILIKE ? OR p.doc_number ILIKE ?)`);
    p.push(Number.isInteger(Number(f.patient)) && Math.abs(f.patient) < 2 ** 31 ? Number(f.patient) : -1, `%${f.patient}%`, `%${f.patient}%`);
  }
  if (Number.isInteger(Number(q.patient_id)) && Number(q.patient_id) > 0 && q.patient_id < 2 ** 31) { f.patient_id = Number(q.patient_id); w.push('a.patient_id = ?'); p.push(f.patient_id); }
  if (str('area')) { f.area = str('area'); w.push('a.area = ?'); p.push(f.area); }
  if (str('action')) { f.action = str('action'); w.push('a.action ILIKE ?'); p.push(`%${f.action}%`); }
  if (RESULTS.includes(str('result'))) { f.result = str('result'); w.push('a.result = ?'); p.push(f.result); }
  if (SEVERITIES.includes(str('severity'))) { f.severity = str('severity'); w.push('a.severity = ?'); p.push(f.severity); }
  if (str('q')) { f.q = str('q'); w.push('(a.detail ILIKE ? OR a.action ILIKE ? OR a.username ILIKE ?)'); p.push(`%${f.q}%`, `%${f.q}%`, `%${f.q}%`); }
  return { where: w.join(' AND '), params: p, filters: f };
}

// [OWASP A03] Inyección CSV: todo entre comillas, comillas duplicadas y neutraliza fórmulas de hoja de cálculo
const cell = v => {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
};

export default async function (app) {
  // RF-59: bitácora paginada con filtros
  app.get('/api/audit', { preHandler: guard('audit.read') }, async req => {
    const { where, params } = filtersOf(req);
    const { size, offset } = pageOf(req.query);
    const total = (await get(`SELECT COUNT(*) n FROM ${FROM} WHERE ${where}`, ...params)).n;
    const rows = await all(`SELECT ${COLS} FROM ${FROM} WHERE ${where} ORDER BY a.id DESC LIMIT ? OFFSET ?`, ...params, size, offset);
    return { rows, total, page: Math.floor(offset / size) + 1, size };
  });

  // RF-60: resumen del periodo filtrado
  app.get('/api/audit/summary', { preHandler: guard('audit.read') }, async req => {
    const { where, params } = filtersOf(req);
    const c = await get(`SELECT COUNT(*) total,
      COUNT(*) FILTER (WHERE a.severity = 'critical') critical,
      COUNT(*) FILTER (WHERE a.result = 'denied') denied,
      COUNT(*) FILTER (WHERE a.result = 'error') errors
      FROM ${FROM} WHERE ${where}`, ...params);
    const top_users = await all(`SELECT a.user_id, COALESCE(a.username, '(sistema)') username, MAX(u.full_name) full_name, COUNT(*) n
      FROM ${FROM} WHERE ${where} GROUP BY a.user_id, a.username ORDER BY n DESC LIMIT 5`, ...params);
    const areas = (await db().audit_log.findMany({ where: req.user.global ? {} : { org_id: req.user.org_id }, distinct: ['area'], select: { area: true }, orderBy: { area: 'asc' } })).map(r => r.area);
    return { ...c, top_users, areas };
  });

  // [OWASP A08 Fallas de integridad de datos]
  // RF-61: verificación de la cadena completa. Cada evento de la bitácora guarda el hash del anterior (prev_hash) y su
  // propio hash calculado sobre su contenido. Se recorre la cadena desde el inicio recalculando cada hash: si alguien
  // modificó, borró o insertó un evento, el hash deja de coincidir y se informa en qué evento se rompió la cadena.
  // La propia verificación queda registrada (crítica si falla). Además, un trigger de la base impide editar o borrar eventos.
  app.route({ method: ['GET', 'POST'], url: '/api/audit/verify', preHandler: guard('audit.verify'), handler: async req => {
    let prev = 'GENESIS', checked = 0, broken_at = null, reason = null;
    // ponytail: recorre la bitácora completa en memoria; por lotes (cursor por id) si crece a millones de filas
    for (const r of await db().audit_log.findMany({ orderBy: { id: 'asc' } })) {
      if (r.prev_hash !== prev) { broken_at = r.id; reason = 'prev_hash no coincide con el evento anterior'; break; }
      if (auditHash(prev, r) !== r.hash) { broken_at = r.id; reason = 'el hash no corresponde al contenido'; break; }
      prev = r.hash; checked++;
    }
    const ok = broken_at == null;
    await audit(req, { area: 'auditoria', action: 'verificar', result: ok ? 'ok' : 'error', severity: ok ? 'info' : 'critical',
      detail: ok ? { checked } : { checked, broken_at, reason } });
    return ok ? { ok, checked } : { ok, checked, broken_at, reason };
  } });

  // RF-62: exportación CSV con los mismos filtros (queda registrada antes de responder)
  app.get('/api/audit/export.csv', { preHandler: guard('audit.export') }, async (req, reply) => {
    const { where, params, filters } = filtersOf(req);
    const rows = await all(`SELECT ${COLS} FROM ${FROM} WHERE ${where} ORDER BY a.id LIMIT 100000`, ...params);
    const head = ['id', 'fecha', 'usuario', 'nombre', 'organizacion', 'paciente_id', 'paciente', 'area', 'accion', 'resultado', 'severidad', 'detalle', 'ip', 'prev_hash', 'hash'];
    const lines = rows.map(r => [r.id, r.ts, r.username, r.user_name, r.org_name, r.patient_id, r.patient_name, r.area, r.action, r.result,
      r.severity, r.detail, r.ip, r.prev_hash, r.hash].map(cell).join(','));
    await audit(req, { area: 'auditoria', action: 'exportar', severity: 'warning', detail: { filtros: filters, cantidad: rows.length } });
    const name = `bitacora-${new Date().toISOString().slice(0, 10)}.csv`;
    return reply.header('Content-Type', 'text/csv; charset=utf-8').header('Content-Disposition', `attachment; filename="${name}"`)
      .send('﻿' + [head.map(cell).join(','), ...lines].join('\r\n') + '\r\n');
  });

  // RF-61: detalle de un evento
  app.get('/api/audit/:id', { preHandler: guard('audit.read') }, async req => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) fail(400, 'Identificador inválido');
    await owned(req, 'audit_log', id);
    return get(`SELECT ${COLS} FROM ${FROM} WHERE a.id = ?`, id);
  });
}
