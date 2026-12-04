// Seguridad: roles, matriz de permisos, comparación (RF-17..RF-20). Helpers de RF-17 exportados para users.js.
// Jerarquía sin niveles: una persona gestiona solo los roles que sus propios roles pueden asignar (role_assignable),
// nunca los suyos. Cada persona tiene un solo rol a la vez; la segregación se planifica en el rol (PERM_CONFLICTS, ver db.js).
import { all, db, tx, permConflict, PERMISSIONS, PERM_ORDER, ROLE_ORDER, ROLE_MODEL } from '../db.js';
import { guard, audit, fail, parse, z, zx, today } from '../core.js';

const AREA = 'seguridad';
// Asignaciones que aún cuentan (vigentes o programadas)
// (fragmentos SQL con la fecha de hoy, generada en el servidor)
export const LIVE = () => `ur.revoked_at IS NULL AND (ur.valid_to IS NULL OR ur.valid_to >= '${today()}')`;
export const STATUS_SQL = () => `CASE WHEN ur.revoked_at IS NOT NULL OR (ur.valid_to IS NOT NULL AND ur.valid_to < '${today()}') THEN 'vencido'
  WHEN ur.valid_from > '${today()}' THEN 'programado' ELSE 'vigente' END`;

// Ids de roles que el operador puede asignar y gestionar (excluye sus propios roles)
export async function assignableIds(req) {
  const own = req.user.roles.map(r => Number(r.id));
  if (!own.length) return new Set();
  const rows = await db().role_assignable.findMany({ where: { role_id: { in: own } }, select: { assignable_role_id: true }, distinct: ['assignable_role_id'] });
  return new Set(rows.map(r => r.assignable_role_id).filter(id => !own.includes(id)));
}
export async function assignableRoles(req) {
  return inMatrixOrder(await db().roles.findMany({ where: { id: { in: [...await assignableIds(req)] } } }));
}

// Roles vigentes o programados de una persona que el operador NO gestiona
export async function foreignRoles(req, userId, ids) {
  ids ??= await assignableIds(req);
  return (await all(`SELECT DISTINCT r.id, r.name FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=? AND ${LIVE()}`, userId))
    .filter(r => !ids.has(r.id));
}
export const canManageUser = async (req, userId, ids) => userId !== req.user.id && !(await foreignRoles(req, userId, ids)).length;

// RF-17: ¿puede el operador gestionar a este usuario? (lanza 403 y deja bitácora)
export async function assertManageUser(req, target, action) {
  const deny = async msg => { await audit(req, { area: AREA, org_id: target.org_id, action, result: 'denied', severity: 'warning', detail: { user_id: target.id, motivo: msg } }); fail(403, msg); };
  if (target.id === req.user.id) await deny('No puede gestionar su propia cuenta ni sus propios roles');
  const f = await foreignRoles(req, target.id);
  if (f.length) await deny(`Esta persona tiene un rol que usted no gestiona ("${f[0].name}")`);
}

export async function assertAssignRole(req, target, roleId, action) {
  const role = await db().roles.findUnique({ where: { id: roleId } });
  if (!role) fail(404, 'Rol no encontrado');
  if (!(await assignableIds(req)).has(role.id)) {
    const msg = `Sus roles no le permiten asignar el rol "${role.name}"`;
    await audit(req, { area: AREA, org_id: target.org_id, action, result: 'denied', severity: 'critical', detail: { user_id: target.id, role_id: roleId, motivo: msg } });
    fail(403, msg);
  }
  return role;
}

const rolePerms = async roleId => (await db().role_permissions.findMany({ where: { role_id: roleId } })).map(r => r.perm_code);

async function assertEditRole(req, role, action, ids) {
  ids ??= await assignableIds(req);
  if (!ids.has(role.id)) {
    await audit(req, { area: AREA, action, result: 'denied', severity: 'critical', detail: { role_id: role.id, motivo: 'rol no gestionado' } });
    fail(403, 'No gestiona este rol: solo puede editar roles que sus roles pueden asignar');
  }
}

// Reemplaza los permisos de un rol validando segregación dentro del rol. Dentro de tx.
const VALID = async () => new Set((await db().permissions.findMany({ select: { code: true } })).map(p => p.code));
// [Principio: Segregación de funciones] [Principio: Menor asombro]
// El servidor rechaza un rol que mezcle permisos incompatibles, con un mensaje que explica el conflicto.
async function applyPerms(role, perms, valid) {
  valid ??= await VALID();
  const next = new Set(perms);
  for (const p of next) if (!valid.has(p)) fail(400, `Permiso inválido: ${p}`);
  const pc = permConflict([...next]);
  if (pc) fail(400, `Rol "${role.name}": ${pc}`);
  const prev = new Set(await rolePerms(role.id));
  const added = [...next].filter(p => !prev.has(p)), removed = [...prev].filter(p => !next.has(p));
  if (!added.length && !removed.length) return null;
  await db().role_permissions.deleteMany({ where: { role_id: role.id, perm_code: { in: removed } } });
  await db().role_permissions.createMany({ data: added.map(perm_code => ({ role_id: role.id, perm_code })) });
  return { role: role.code, added, removed };
}

// Ver roles y matriz = "Adm. de Usuarios: Roles y matriz" (roles.manage). Consultar usuarios o cambiar el perfil de alguien no da acceso a esta sección.
const READ = ['roles.manage'];
const xml = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Orden de la "Matriz de Roles.xlsx": permisos y roles base según el catálogo de db.js; lo creado después va al final.
const rank = (order, key) => { const i = order.indexOf(key); return i < 0 ? order.length : i; };
const permissionList = async () => (await db().permissions.findMany()).map(p => ({ ...p, detail: PERMISSIONS[p.code]?.[2] ?? null }))
  .sort((a, b) => rank(PERM_ORDER, a.code) - rank(PERM_ORDER, b.code) || a.area.localeCompare(b.area) || a.code.localeCompare(b.code));
// Numeración y modelo de control de acceso como en la matriz (un rol creado desde la aplicación es RBAC)
const inMatrixOrder = roles => roles.sort((a, b) => rank(ROLE_ORDER, a.code) - rank(ROLE_ORDER, b.code) || a.name.localeCompare(b.name))
  .map((r, i) => ({ ...r, n: i + 1, model: ROLE_MODEL[r.code] ?? 'RBAC' }));
async function matrix(req) {
  const ids = await assignableIds(req);
  const roles = inMatrixOrder(await db().roles.findMany({ select: { id: true, code: true, name: true, global: true, system: true } }))
    .map(r => ({ ...r, editable: ids.has(r.id) }));
  const permissions = await permissionList();
  const grants = {};
  for (const r of roles) grants[r.id] = [];
  for (const g of await db().role_permissions.findMany()) grants[g.role_id]?.push(g.perm_code);
  return { roles, permissions, grants };
}

function roleIds(list) { return [...new Set((list || []).map(Number))].filter(Boolean); }

async function saveRelations(req, roleId, assignable) {
  if (assignable) {
    if (assignable.includes(roleId)) fail(400, 'Un rol no puede asignarse a sí mismo');
    const mine = await assignableIds(req);
    const rows = await db().roles.findMany({ where: { id: { in: assignable } }, select: { id: true, name: true } });
    if (rows.length !== assignable.length) fail(400, 'Rol asignable inválido');
    const bad = rows.find(r => !mine.has(r.id));
    if (bad) fail(403, `No puede delegar la asignación de "${bad.name}": usted no gestiona ese rol`);
    await db().role_assignable.deleteMany({ where: { role_id: roleId } });
    await db().role_assignable.createMany({ data: assignable.map(a => ({ role_id: roleId, assignable_role_id: a })) });
  }
}

const RoleBody = z.object({
  code: z.string().trim().regex(/^[a-z][a-z0-9_]{1,39}$/, 'minúsculas, números y _ (2-40)'),
  name: zx.str(),
  description: zx.opt,
  global: zx.bool.optional().default(false),
  assignable: z.array(zx.id).optional(),
  permissions: z.array(z.string()).optional(),
});

export default async function (app) {
  app.get('/api/permissions', { preHandler: guard(READ) }, async () => permissionList());

  app.get('/api/roles', { preHandler: guard(READ) }, async req => {
    const org = req.user.global ? '' : `AND u.org_id=${Number(req.user.org_id)}`, ids = await assignableIds(req), d = today();
    return inMatrixOrder(await all(`SELECT r.*, (SELECT COUNT(*) FROM role_permissions rp WHERE rp.role_id=r.id) perms,
      (SELECT COUNT(DISTINCT ur.user_id) FROM user_roles ur JOIN users u ON u.id=ur.user_id
        WHERE ur.role_id=r.id AND ur.revoked_at IS NULL AND ur.valid_from<=? AND (ur.valid_to IS NULL OR ur.valid_to>=?) ${org}) users,
      (SELECT COUNT(*) FROM user_roles ur WHERE ur.role_id=r.id) uses
      FROM roles r`, d, d)).map(r => ({ ...r, editable: ids.has(r.id) }));
  });

  app.get('/api/roles/assignable', { preHandler: guard(['roles.assign', 'users.manage']) }, async req => assignableRoles(req));

  // ───────── Matriz (RF-18) ─────────
  app.get('/api/roles/matrix', { preHandler: guard(READ) }, async req => matrix(req));

  app.put('/api/roles/matrix', { preHandler: guard('roles.manage') }, async req => {
    const { grants } = parse(z.object({ grants: z.record(z.string(), z.array(z.string())) }), req.body);
    const valid = await VALID(), ids = await assignableIds(req), changes = [];
    await tx(async () => {
      for (const [rid, perms] of Object.entries(grants)) {
        const role = await db().roles.findUnique({ where: { id: Number(rid) } });
        if (!role) fail(404, 'Rol no encontrado');
        await assertEditRole(req, role, 'matriz', ids);
        const c = await applyPerms(role, perms, valid);
        if (c) changes.push(c);
      }
    });
    if (changes.length) await audit(req, { area: AREA, action: 'matriz_permisos', severity: 'critical', detail: changes });
    return { ok: true, changed: changes.length };
  });

  // Excel con la misma estructura que "Matriz de Roles.xlsx": título, módulos, permisos, roles numerados y modelo de acceso
  app.get('/api/roles/matrix.xls', { preHandler: guard(READ) }, async (req, reply) => {
    const { roles, permissions, grants } = await matrix(req);
    const cell = (v, style, span, type = 'String') => `<Cell${style ? ` ss:StyleID="${style}"` : ''}${span > 1 ? ` ss:MergeAcross="${span - 1}"` : ''}><Data ss:Type="${type}">${xml(v)}</Data></Cell>`;
    const areas = [];
    for (const p of permissions) { const last = areas.at(-1); if (last?.area === p.area) last.n++; else areas.push({ area: p.area, n: 1 }); }
    const rows = [
      `<Row>${cell('', null)}${cell('MATRIZ DE ROLES - MEDICALSYS', 't', permissions.length + 2)}</Row>`,
      `<Row>${cell('', null)}${cell('SISTEMA/RECURSO', 'g')}${areas.map(a => cell(a.area.toUpperCase(), 'g', a.n)).join('')}${cell('', null)}</Row>`,
      `<Row ss:Height="190">${cell('', null)}${cell('ROLES', 'r')}${permissions.map(p => cell(p.label, 'v')).join('')}${cell('Control de acceso', 'v')}</Row>`,
      ...roles.map(r => `<Row>${cell(r.n, 'n', 1, 'Number')}${cell(r.name, 'b')}${permissions.map(p => cell(grants[r.id].includes(p.code) ? 'x' : '', 'c')).join('')}${cell(r.model, 'c')}</Row>`),
    ];
    const border = '<Borders><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/></Borders>';
    const doc = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
<Styles><Style ss:ID="t"><Font ss:Bold="1" ss:Size="14"/><Alignment ss:Horizontal="Center"/></Style>
<Style ss:ID="g"><Font ss:Bold="1"/><Alignment ss:Horizontal="Center"/><Interior ss:Color="#92D050" ss:Pattern="Solid"/>${border}</Style>
<Style ss:ID="v"><Alignment ss:Rotate="90" ss:Vertical="Bottom" ss:Horizontal="Center"/><Interior ss:Color="#FFC000" ss:Pattern="Solid"/>${border}</Style>
<Style ss:ID="r"><Font ss:Bold="1"/><Alignment ss:Horizontal="Center" ss:Vertical="Center"/>${border}</Style>
<Style ss:ID="n"><Alignment ss:Horizontal="Right"/></Style><Style ss:ID="b">${border}</Style><Style ss:ID="c"><Alignment ss:Horizontal="Center"/>${border}</Style></Styles>
<Worksheet ss:Name="Matriz de Roles"><Table><Column ss:Width="22"/><Column ss:Width="170"/>${permissions.map(p => `<Column ss:Width="${areas.find(a => a.area === p.area).n === 1 ? 80 : 26}"/>`).join('')}<Column ss:Width="40"/>
${rows.join('\n')}
</Table></Worksheet></Workbook>`;
    await audit(req, { area: AREA, action: 'exportar_matriz' });
    return reply.header('Content-Type', 'application/vnd.ms-excel; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="matriz-roles-${new Date().toISOString().slice(0, 10)}.xls"`).send(doc);
  });

  // ───────── Comparación (RF-20) ─────────
  app.get('/api/roles/compare', { preHandler: guard(READ) }, async req => {
    const ids = roleIds(String(req.query.ids || '').split(','));
    if (ids.length < 1 || ids.length > 3) fail(400, 'Seleccione entre 1 y 3 roles');
    const roles = await db().roles.findMany({ where: { id: { in: ids } }, select: { id: true, code: true, name: true, global: true } });
    if (roles.length !== ids.length) fail(404, 'Rol no encontrado');
    roles.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    const g = new Set((await db().role_permissions.findMany({ where: { role_id: { in: ids } } })).map(r => `${r.role_id}:${r.perm_code}`));
    const permissions = (await permissionList()).map(p => {
      const grants = roles.map(r => g.has(`${r.id}:${p.code}`));
      return { ...p, grants, diff: grants.some(x => x !== grants[0]) };
    });
    return { roles, permissions };
  });

  // ───────── CRUD de roles (RF-19) ─────────
  app.get('/api/roles/:id', { preHandler: guard(READ) }, async req => {
    const role = await db().roles.findUnique({ where: { id: Number(req.params.id) || 0 } });
    if (!role) fail(404, 'Rol no encontrado');
    role.editable = (await assignableIds(req)).has(role.id);
    role.permissions = await rolePerms(role.id);
    role.assignable = (await db().role_assignable.findMany({ where: { role_id: role.id } })).map(r => r.assignable_role_id);
    role.uses = await db().user_roles.count({ where: { role_id: role.id } });
    role.users = await all(`SELECT ur.id, ur.user_id, u.username, u.email, u.full_name, ur.valid_from, ur.valid_to, ur.phi_level, ${STATUS_SQL()} status
      FROM user_roles ur JOIN users u ON u.id=ur.user_id WHERE ur.role_id=? AND ${req.user.global ? '1=1' : `u.org_id=${Number(req.user.org_id)}`}
      ORDER BY status DESC, u.full_name`, role.id);
    return role;
  });

  app.post('/api/roles', { preHandler: guard('roles.manage') }, async req => {
    const d = parse(RoleBody, req.body);
    if (d.global && !req.user.global) fail(403, 'Solo un usuario global puede crear roles globales');
    const id = await tx(async () => {
      const { id } = await db().roles.create({ data: { code: d.code, name: d.name, description: d.description, global: d.global ? 1 : 0 } });
      // quien lo crea (vía sus roles con roles.manage) queda habilitado para asignarlo y gestionarlo
      const managers = await db().role_permissions.findMany({ where: { role_id: { in: req.user.roles.map(r => r.id) }, perm_code: 'roles.manage' } });
      await db().role_assignable.createMany({ data: managers.map(m => ({ role_id: m.role_id, assignable_role_id: id })) });
      await saveRelations(req, id, roleIds(d.assignable));
      // [Principio: Seguridad por defecto] Un rol nuevo nace sin permisos: solo recibe los que se indiquen.
      if (d.permissions) await applyPerms({ id, code: d.code, name: d.name }, d.permissions);
      return id;
    });
    await audit(req, { area: AREA, action: 'crear_rol', severity: 'critical', detail: { id, code: d.code, global: d.global, permisos: d.permissions, assignable: d.assignable } });
    return { id };
  });

  app.put('/api/roles/:id', { preHandler: guard('roles.manage') }, async req => {
    const role = await db().roles.findUnique({ where: { id: Number(req.params.id) || 0 } });
    if (!role) fail(404, 'Rol no encontrado');
    await assertEditRole(req, role, 'editar_rol');
    const d = parse(RoleBody, req.body);
    if (!!d.global !== !!role.global && !req.user.global) fail(403, 'Solo un usuario global puede cambiar el alcance global');
    if (role.system && d.code !== role.code) fail(400, 'No se puede cambiar el código de un rol del sistema');
    const perms = await tx(async () => {
      await db().roles.update({ where: { id: role.id }, data: { code: d.code, name: d.name, description: d.description, global: d.global ? 1 : 0 } });
      await saveRelations(req, role.id, d.assignable && roleIds(d.assignable));
      return d.permissions ? applyPerms({ ...role, name: d.name }, d.permissions) : null;
    });
    await audit(req, { area: AREA, action: 'editar_rol', severity: 'critical', detail: { id: role.id, antes: { code: role.code, name: role.name, description: role.description, global: role.global }, despues: { ...d, permissions: undefined }, permisos: perms } });
    return { ok: true };
  });

  app.delete('/api/roles/:id', { preHandler: guard('roles.manage') }, async req => {
    const role = await db().roles.findUnique({ where: { id: Number(req.params.id) || 0 } });
    if (!role) fail(404, 'Rol no encontrado');
    await assertEditRole(req, role, 'eliminar_rol');
    if (role.system) fail(409, 'Los roles del sistema no se eliminan');
    if (await db().user_roles.findFirst({ where: { role_id: role.id } })) fail(409, 'El rol tiene asignaciones registradas: no se puede eliminar');
    await db().roles.delete({ where: { id: role.id } });
    await audit(req, { area: AREA, action: 'eliminar_rol', severity: 'critical', detail: { id: role.id, code: role.code } });
    return { ok: true };
  });
}
