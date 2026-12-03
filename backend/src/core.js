// Núcleo: sesión, permisos, bitácora y helpers. Los módulos solo importan de aquí y de db.js.
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { all, get, db, prisma } from './db.js';

export { z };
export const SESSION_MS = 30 * 60 * 1000; // inactividad máxima (RF-04)

export class HttpError extends Error { constructor(statusCode, msg) { super(msg); this.statusCode = statusCode; } }
export const fail = (status, msg) => { throw new HttpError(status, msg); };

// ───────── Usuario / permisos ─────────
// Asignación vigente hoy (fecha en parámetro para no depender de funciones del motor)
const ACTIVE = () => `ur.revoked_at IS NULL AND ur.valid_from <= '${today()}' AND (ur.valid_to IS NULL OR ur.valid_to >= '${today()}')`;
export async function loadUser(id) {
  const u = await get(`SELECT u.id,u.org_id,u.username,u.full_name,u.email,u.phone,u.theme,u.must_change_pw,u.patient_id,u.active,u.locked,
    o.trade_name org_name, o.timezone, o.active org_active FROM users u JOIN organizations o ON o.id=u.org_id WHERE u.id=?`, id);
  if (!u) return null;
  const roles = await all(`SELECT r.id,r.code,r.name,r.global,ur.phi_level FROM user_roles ur JOIN roles r ON r.id=ur.role_id
    WHERE ur.user_id=? AND ${ACTIVE()}`, id);
  u.roles = roles.map(r => ({ id: r.id, code: r.code, name: r.name }));
  u.global = roles.some(r => r.global);                     // ve todas las organizaciones
  u.phi = Math.max(0, ...roles.map(r => r.phi_level));     // 0 ninguno · 1 básico · 2 clínico · 3 sensible
  u.perms = (await all(`SELECT DISTINCT rp.perm_code p FROM user_roles ur JOIN role_permissions rp ON rp.role_id=ur.role_id
    WHERE ur.user_id=? AND ${ACTIVE()}`, id)).map(r => r.p);
  return u;
}
export const can = (user, perm) => !!user && (Array.isArray(perm) ? perm.some(p => user.perms.includes(p)) : user.perms.includes(perm));

// preHandler de Fastify: { preHandler: guard('patients.read') } o guard(['a','b']) (cualquiera)
export const guard = perm => async req => {
  if (!can(req.user, perm)) {
    await audit(req, { area: 'acceso', action: `${req.method} ${req.routeOptions.url}`, result: 'denied', detail: `requiere ${perm}` });
    fail(403, 'No tiene permiso para esta acción');
  }
};
// Exige nivel de información protegida (phi) mínimo
export const needPhi = async (req, level) => { if ((req.user?.phi ?? 0) < level) { await audit(req, { area: 'acceso', action: 'phi', result: 'denied', detail: `phi ${level}` }); fail(403, 'Su nivel de acceso a información protegida no lo permite'); } };

// ───────── Bitácora encadenada por hash ─────────
const sha = s => createHash('sha256').update(s).digest('hex');
export const auditFields = r => [r.ts, r.user_id, r.username, r.org_id, r.patient_id, r.area, r.action, r.result, r.severity, r.detail, r.ip].map(v => v ?? '').join('|');
export const auditHash = (prev, r) => sha(prev + '|' + auditFields(r));

// audit(req, { area, action, result?, severity?, detail?, patient_id? })  — req puede ser null (sistema)
// Usa el cliente global (no la transacción en curso) y un candado de PostgreSQL para que la cadena no se bifurque con escrituras concurrentes.
export async function audit(req, e) {
  const u = req?.user;
  const r = { ts: new Date().toISOString(), user_id: u?.id ?? null, username: u?.username ?? e.username ?? null,
    org_id: u?.org_id ?? e.org_id ?? null, patient_id: e.patient_id ?? null, area: e.area, action: e.action,
    result: e.result ?? 'ok', severity: e.severity ?? (e.result === 'denied' ? 'warning' : e.result === 'error' ? 'critical' : 'info'),
    detail: e.detail && typeof e.detail === 'object' ? JSON.stringify(e.detail) : e.detail ?? null, ip: req?.ip ?? null };
  await prisma.$transaction(async t => {
    await t.$executeRawUnsafe('SELECT pg_advisory_xact_lock(59)');
    const prev = (await t.audit_log.findFirst({ orderBy: { id: 'desc' }, select: { hash: true } }))?.hash ?? 'GENESIS';
    await t.audit_log.create({ data: { ...r, prev_hash: prev, hash: auditHash(prev, r) } });
  });
}

// ───────── Sesiones ─────────
export async function createSession(userId) {
  const token = randomBytes(32).toString('hex');
  await db().sessions.create({ data: { token, user_id: userId, expires_at: BigInt(Date.now() + SESSION_MS) } });
  return token;
}
export async function sessionUser(token) {
  if (!token) return null;
  const s = await prisma.sessions.findUnique({ where: { token } });
  if (!s || s.expires_at < Date.now()) { if (s) await prisma.sessions.delete({ where: { token } }); return null; }
  await prisma.sessions.update({ where: { token }, data: { expires_at: BigInt(Date.now() + SESSION_MS) } }); // ventana deslizante
  const u = await loadUser(s.user_id);
  if (!u || !u.active || u.locked || !u.org_active) return null;
  u.session_expires = Date.now() + SESSION_MS;
  return u;
}

// ───────── Helpers para módulos ─────────
// Filtro por organización: usuarios globales ven todo. `WHERE ${orgScope(req,'p')}` → "p.org_id = 3" | "1=1"
export const orgScope = (req, alias = '') => req.user.global ? '1=1' : `${alias ? alias + '.' : ''}org_id = ${Number(req.user.org_id)}`;
// Id de ruta/consulta como entero de PostgreSQL; cualquier otra cosa → 0 (no existe, termina en 404)
export const idOf = v => { const n = Number(v); return Number.isInteger(n) && n > 0 && n < 2 ** 31 ? n : 0; };
// Verifica que un registro pertenezca a la organización del usuario (o 404)
export async function owned(req, table, id) {
  const row = await db()[table].findUnique({ where: { id: idOf(id) } });
  if (!row || (!req.user.global && row.org_id !== undefined && row.org_id !== req.user.org_id)) fail(404, 'No encontrado');
  return row;
}
// Validación con zod: const data = parse(Schema, req.body)
export function parse(schema, data) {
  const r = schema.safeParse(data ?? {});
  if (!r.success) fail(400, r.error.issues.map(i => `${i.path.join('.') || 'dato'}: ${i.message}`).join('; '));
  return r.data;
}
// tipos zod frecuentes
export const zx = {
  id: z.coerce.number().int().positive().max(2 ** 31 - 1),
  bool: z.preprocess(v => v === true || v === 1 || v === '1' || v === 'true' || v === 'on', z.boolean()),
  str: (min = 1) => z.string().trim().min(min, 'requerido'),
  opt: z.string().trim().nullish().transform(v => v || null),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'fecha AAAA-MM-DD'),
  datetime: z.string().regex(/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/, 'fecha y hora').transform(s => s.replace('T', ' ').slice(0, 16)),
  time: z.string().regex(/^\d{2}:\d{2}$/, 'hora HH:MM'),
};
export const pageOf = q => { const size = Math.min(200, Math.max(1, Math.trunc(q.size) || 25)); return { size, offset: (Math.max(1, Math.trunc(q.page) || 1) - 1) * size }; };
export const today = () => new Date().toISOString().slice(0, 10);
