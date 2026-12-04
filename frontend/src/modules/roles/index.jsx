// Seguridad: roles, matriz de permisos y comparación (RF-17..RF-20)
import { useEffect, useMemo, useState } from 'react';
import { Link, useBlocker, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../lib/auth.jsx';
import { api, download } from '../../lib/api.js';
import { fmt, formData } from '../../lib/format.js';
import { useApi, Async, Table, useConfirm, Field, Check, Select, Badge, Alert, Button, Card, PageHeader, attempt } from '../../components/ui.jsx';

const STATUS_TONE = { vigente: 'ok', programado: 'warn', vencido: 'muted' };
const STATUS_LABEL = { vigente: 'Vigente', programado: 'Programado', vencido: 'Vencido' };
const byArea = perms => perms.reduce((m, p) => ((m[p.area] ??= []).push(p), m), {});

function SecNav() {
  const { can } = useAuth();
  return <div className="row">
    <Link className="btn" to="/roles/matrix"><span>Matriz</span></Link>
    <Link className="btn" to="/roles/compare"><span>Comparar</span></Link>
    {can('roles.manage') && <Link className="btn btn-primary" to="/roles/new"><span>Nuevo rol</span></Link>}
  </div>;
}

function RolesList() {
  const q = useApi('/api/roles');
  return <>
    <PageHeader title="Roles" subtitle="Permisos y asignaciones vigentes"><SecNav /></PageHeader>
    <Async q={q}>{rows => <Table rows={rows} onRow={r => `/roles/${r.id}`} cols={[
      { label: 'N.º', key: 'n', className: 'mono' },
      { label: 'Rol', render: r => <><b>{r.name}</b><div className="muted small">{r.code}</div></> },
      { label: 'Control de acceso', render: r => <Badge>{r.model}</Badge> },
      { label: 'Permisos', key: 'perms', className: 'mono' },
      { label: 'Personas vigentes', key: 'users', className: 'mono' },
      { label: 'Tipo', render: r => r.system ? <Badge>Sistema</Badge> : <Badge tone="ok">Personalizado</Badge> },
      { label: 'Gestión', render: r => r.editable ? <span className="small">Editable</span> : <span className="muted small">Solo lectura</span> },
    ]} />}</Async>
  </>;
}

// Lista de casillas de roles asignables
function RolePicker({ name, roles, selected, disabledFn, disabled }) {
  return <div className="grid grid-3" style={{ gap: 6 }}>
    {roles.map(r => <Check key={r.id} name={`${name}[]`} value={r.id} label={r.name}
      defaultChecked={selected.includes(r.id)} disabled={disabled || disabledFn?.(r)} />)}
  </div>;
}

function RoleDetail() {
  const { id } = useParams();
  const isNew = id === 'new';
  const { me, can } = useAuth();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const role = useApi(isNew ? null : `/api/roles/${id}`, [id]);
  const all = useApi('/api/roles');
  const perms = useApi('/api/permissions');
  const [busy, setBusy] = useState(false);
  if (!isNew && (role.error || !role.data)) return <Async q={role}>{() => null}</Async>;
  if (!all.data || !perms.data) return <Async q={all.data ? perms : all}>{() => null}</Async>;
  const r = isNew ? { code: '', name: '', description: '', global: 0, system: 0, editable: true, permissions: [], assignable: [], users: [], uses: 0 } : role.data;
  const editable = can('roles.manage') && r.editable;
  const others = all.data.filter(x => x.id !== r.id);

  const save = async e => {
    e.preventDefault();
    const form = e.currentTarget;
    if (!form.checkValidity()) return form.reportValidity();
    const d = formData(form);
    const body = { code: d.code ?? r.code, name: d.name, description: d.description, global: d.global ?? !!r.global,
      assignable: (d.assignable || []).map(Number), permissions: d.permissions || [] };
    setBusy(true);
    const res = await attempt(isNew ? api.post('/api/roles', body) : api.put(`/api/roles/${r.id}`, body), isNew ? 'Rol creado' : 'Rol actualizado');
    setBusy(false);
    if (!res) return;
    all.reload();
    if (isNew) navigate(`/roles/${res.id}`); else role.reload();
  };
  const remove = async () => {
    if (!await confirm({ title: 'Eliminar rol', message: `¿Eliminar el rol "${r.name}"? Esta acción no se puede deshacer.`, danger: true, submitLabel: 'Eliminar' })) return;
    if (await attempt(api.del(`/api/roles/${r.id}`), 'Rol eliminado')) navigate('/roles');
  };
  const grouped = byArea(perms.data);

  return <>
    <PageHeader title={isNew ? 'Nuevo rol' : r.name} subtitle={<><Link to="/roles">Roles</Link>{!isNew && <> · {r.code}</>}</>}>
      {!isNew && r.system ? <Badge>Rol del sistema</Badge> : null}
      {!isNew && editable && !r.system && r.uses === 0 && <Button variant="danger" icon="trash" onClick={remove}>Eliminar</Button>}
    </PageHeader>
    {!editable && !isNew && <div style={{ marginBottom: 16 }}><Alert tone="info">{can('roles.manage') ? 'Tus roles no gestionan este rol (o es uno de tus propios roles): solo puedes consultarlo.' : 'Consulta de solo lectura.'}</Alert></div>}
    {!isNew && editable && !r.system && r.uses > 0 && <div style={{ marginBottom: 16 }}><Alert tone="info">El rol tiene {r.uses} asignaciones registradas (incluidas las vencidas): no se puede eliminar.</Alert></div>}
    <form key={r.id ?? 'new'} onSubmit={save} noValidate className="stack">
      <Card title="Definición" icon="shield">
        <div className="form-grid">
          <Field label="Código" name="code" required defaultValue={r.code} pattern="[a-z][a-z0-9_]{1,39}" disabled={!editable || !!r.system} hint="minúsculas, números y _" />
          <Field label="Nombre" name="name" required defaultValue={r.name} disabled={!editable} />
          <div className="field" style={{ justifyContent: 'flex-end' }}>
            <Check name="global" label="Global: ve todas las organizaciones" defaultChecked={!!r.global} disabled={!editable || !me.global} />
          </div>
          <Field label="Descripción" full><textarea name="description" defaultValue={r.description || ''} disabled={!editable} /></Field>
        </div>
      </Card>
      {editable && <Card title="Permisos por módulo" icon="key">
        <p className="muted small">Marca a qué módulos y funciones accede este rol. Algunas combinaciones no se permiten (por ejemplo, administrar accesos junto con auditoría o historia clínica).</p>
        <div className="grid grid-3" style={{ gap: 14 }}>{Object.entries(grouped).map(([area, ps]) => <fieldset key={area} style={{ margin: 0 }}>
          <legend>{area}</legend>
          <div className="stack" style={{ gap: 4 }}>{ps.map(p => <Check key={p.code} name="permissions[]" value={p.code} label={<span title={p.code}>{p.label} <span className="muted small">· {p.detail}</span></span>} defaultChecked={r.permissions.includes(p.code)} />)}</div>
        </fieldset>)}</div>
      </Card>}
      <Card title="Roles que puede asignar" icon="users">
        <p className="muted small">Quien tenga este rol podrá asignar y gestionar los roles marcados. Solo puedes delegar roles que tú gestionas.</p>
        <RolePicker name="assignable" roles={others} selected={r.assignable} disabled={!editable} disabledFn={x => !x.editable} />
      </Card>
      {editable && <div className="form-actions" style={{ marginTop: 0 }}>
        <Link className="btn" to="/roles">Cancelar</Link>
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Guardando…' : isNew ? 'Crear rol' : 'Guardar cambios'}</button>
      </div>}
    </form>
    {!isNew && <div className="grid grid-2" style={{ marginTop: 16 }}>
      {!editable ? <Card title={`Permisos (${r.permissions.length})`} icon="key" actions={<Link className="btn btn-sm" to="/roles/matrix">Ver en la matriz</Link>}>
        {Object.entries(grouped).map(([area, ps]) => {
          const has = ps.filter(p => r.permissions.includes(p.code));
          return has.length ? <div key={area} style={{ marginBottom: 8 }}><b className="small">{area}</b>
            <ul style={{ margin: '2px 0 0', paddingLeft: 18 }}>{has.map(p => <li key={p.code} className="small">{p.label}</li>)}</ul></div> : null;
        })}
        {!r.permissions.length && <p className="muted">Sin permisos</p>}
      </Card> : null}
      <Card title="Personas con este rol" icon="users">
        <Table rows={r.users} empty="Nadie tiene este rol en tu alcance" onRow={a => can('users.read') ? `/users/${a.user_id}` : null} cols={[
          { label: 'Persona', render: a => <><b>{a.full_name}</b><div className="muted small">{a.email}</div></> },
          { label: 'Estado', render: a => <Badge tone={STATUS_TONE[a.status]}>{STATUS_LABEL[a.status]}</Badge> },
          { label: 'Vigencia', render: a => `${fmt.date(a.valid_from)} → ${a.valid_to ? fmt.date(a.valid_to) : 'indefinido'}` },
        ]} />
      </Card>
    </div>}
  </>;
}

// ───────── Matriz (RF-18) ─────────
// Aviso de cambios sin guardar: bloquea navegación interna (useBlocker) y cierre/recarga (beforeunload).
function useUnsavedGuard(dirty) {
  const confirm = useConfirm();
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    confirm({ title: 'Cambios sin guardar', message: 'Hay cambios en la matriz que no se guardaron. Si sales ahora se perderán.', danger: true, submitLabel: 'Salir sin guardar' })
      .then(ok => ok ? blocker.proceed() : blocker.reset());
  }, [blocker, confirm]);
  useEffect(() => {
    if (!dirty) return;
    const onUnload = e => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, [dirty]);
}

function Matrix() {
  const { can } = useAuth();
  const q = useApi('/api/roles/matrix');
  const [grants, setGrants] = useState(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (q.data) setGrants(Object.fromEntries(Object.entries(q.data.grants).map(([k, v]) => [k, new Set(v)]))); }, [q.data]);
  const changed = useMemo(() => {
    if (!q.data || !grants) return [];
    return q.data.roles.filter(r => { const a = new Set(q.data.grants[r.id]), b = grants[r.id]; return a.size !== b.size || [...b].some(p => !a.has(p)); }).map(r => r.id);
  }, [q.data, grants]);
  const dirty = changed.length > 0;
  useUnsavedGuard(dirty);
  const manage = can('roles.manage');

  const toggle = (rid, code) => setGrants(g => { const s = new Set(g[rid]); s.has(code) ? s.delete(code) : s.add(code); return { ...g, [rid]: s }; });
  const save = async () => {
    setSaving(true);
    const body = { grants: Object.fromEntries(changed.map(id => [id, [...grants[id]]])) };
    const ok = await attempt(api.put('/api/roles/matrix', body), 'Matriz guardada');
    setSaving(false);
    if (ok) q.reload();
  };
  const discard = () => setGrants(Object.fromEntries(Object.entries(q.data.grants).map(([k, v]) => [k, new Set(v)])));

  return <>
    <PageHeader title="Matriz de roles" subtitle="Roles numerados y permisos agrupados por sistema/recurso, como en la matriz de roles">
      <Link className="btn" to="/roles">Roles</Link>
      <Button icon="download" onClick={() => download('/api/roles/matrix.xls')}>Descargar Excel</Button>
      {manage && <Button variant="primary" icon="check" disabled={!dirty} loading={saving} onClick={save}>Guardar cambios</Button>}
    </PageHeader>
    {dirty && <div style={{ marginBottom: 16, position: 'sticky', top: 60, zIndex: 4 }}><Alert tone="warn">
      <div className="row"><span>Tienes cambios sin guardar en {changed.length} {changed.length === 1 ? 'rol' : 'roles'}.</span>
        <Button size="sm" onClick={discard}>Descartar</Button><Button size="sm" variant="primary" onClick={save} loading={saving}>Guardar</Button></div>
    </Alert></div>}
    <Async q={q}>{data => grants && <MatrixTable data={data} grants={grants} changed={changed} manage={manage} toggle={toggle} />}</Async>
    {manage && <p className="muted small" style={{ marginTop: 8 }}>Las filas deshabilitadas son tus propios roles o roles que tus roles no gestionan.</p>}
  </>;
}

// Una fila por rol, una columna por permiso agrupadas por área (encabezado de dos niveles, rol fijo a la izquierda)
const STICK = { position: 'sticky', left: 0, zIndex: 2, background: 'var(--card)', boxShadow: '1px 0 0 var(--border)' };
const HEAD1 = 34;
function MatrixTable({ data, grants, changed, manage, toggle }) {
  const areas = Object.entries(byArea(data.permissions));
  const edge = { borderLeft: '1px solid var(--border)' };
  return <div className="table-wrap" style={{ maxHeight: '72vh' }}><table>
    <thead>
      <tr style={{ height: HEAD1 }}>
        <th rowSpan={2} style={{ ...STICK, zIndex: 4, minWidth: 220, verticalAlign: 'bottom' }}>Roles</th>
        {areas.map(([area, ps]) => <th key={area} colSpan={ps.length} style={{ ...edge, textAlign: 'center', height: HEAD1 }}>{area}</th>)}
        <th rowSpan={2} style={{ ...edge, verticalAlign: 'bottom', textAlign: 'center' }}>Control de acceso</th>
      </tr>
      <tr>{areas.flatMap(([, ps]) => ps.map((p, i) => <th key={p.code} title={`${p.detail ?? p.label} (${p.code})`}
        style={{ top: HEAD1, minWidth: 96, maxWidth: 120, whiteSpace: 'normal', textTransform: 'none', letterSpacing: 0, fontWeight: 600, fontSize: '.74rem', lineHeight: 1.25, verticalAlign: 'bottom', textAlign: 'center', ...(i === 0 ? edge : null) }}>
        {p.label}</th>))}</tr>
    </thead>
    <tbody>{data.roles.map(r => <tr key={r.id}>
      <th scope="row" style={{ ...STICK, top: 'auto', textTransform: 'none', letterSpacing: 0, fontSize: '.9rem', background: 'var(--card)' }}>
        <span className="muted mono" style={{ marginRight: 6 }}>{r.n}</span><Link to={`/roles/${r.id}`}>{r.name}</Link>
        <div className="row" style={{ gap: 4, marginTop: 2 }}>
          {changed.includes(r.id) && <Badge tone="warn">editado</Badge>}
        </div>
      </th>
      {areas.flatMap(([, ps]) => ps.map((p, i) => {
        const on = grants[r.id].has(p.code), orig = data.grants[r.id].includes(p.code);
        return <td key={p.code} style={{ textAlign: 'center', background: on !== orig ? 'var(--warning-soft)' : undefined, ...(i === 0 ? edge : null) }}>
          <input type="checkbox" checked={on} disabled={!manage || !r.editable} onChange={() => toggle(r.id, p.code)} aria-label={`${r.name}: ${p.label}`} />
        </td>;
      }))}
      <td style={{ ...edge, textAlign: 'center' }}><Badge>{r.model}</Badge></td>
    </tr>)}</tbody>
  </table></div>;
}

// ───────── Comparación (RF-20) ─────────
function Compare() {
  const [sp, setSp] = useSearchParams();
  const ids = (sp.get('ids') || '').split(',').filter(Boolean);
  const roles = useApi('/api/roles');
  const cmp = useApi(ids.length ? `/api/roles/compare?ids=${ids.join(',')}` : null, [ids.join(',')]);
  const [onlyDiff, setOnlyDiff] = useState(false);
  const setAt = (i, v) => { const n = [...ids]; n[i] = v; setSp({ ids: [...new Set(n.filter(Boolean))].join(',') }); };
  const slots = [0, 1, 2];
  return <>
    <PageHeader title="Comparar roles" subtitle="Hasta 3 roles lado a lado; las filas con diferencias se marcan"><Link className="btn" to="/roles">Roles</Link></PageHeader>
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="form-grid">
        {slots.map(i => <Field key={i} label={`Rol ${i + 1}`}><Select value={ids[i] || ''} onChange={e => setAt(i, e.target.value)} placeholder="—"
          options={(roles.data || []).filter(r => !ids.includes(String(r.id)) || ids[i] === String(r.id)).map(r => [r.id, r.name])} disabled={i > ids.length} /></Field>)}
        <div className="field" style={{ justifyContent: 'flex-end' }}><Check label="Solo diferencias" checked={onlyDiff} onChange={e => setOnlyDiff(e.target.checked)} /></div>
      </div>
    </div>
    {!ids.length ? <div className="card empty">Selecciona al menos un rol para comparar</div> : <Async q={cmp}>{d => {
      const rows = d.permissions.filter(p => !onlyDiff || p.diff);
      const diffs = d.permissions.filter(p => p.diff).length;
      return <>
        <p className="muted small">{diffs} {diffs === 1 ? 'permiso difiere' : 'permisos difieren'} entre los roles seleccionados.</p>
        <div className="table-wrap"><table>
          <thead><tr><th>Área / función</th>{d.roles.map(r => <th key={r.id} style={{ textAlign: 'center' }}>{r.name}</th>)}</tr></thead>
          <tbody>{Object.entries(byArea(rows)).map(([area, ps]) => [
            <tr key={area}><td colSpan={d.roles.length + 1} style={{ background: 'var(--muted-soft)', fontWeight: 700 }}>{area}</td></tr>,
            ...ps.map(p => <tr key={p.code} style={p.diff ? { background: 'var(--warning-soft)' } : undefined}>
              <td>{p.label}{p.diff && <> <Badge tone="warn">diferencia</Badge></>}<div className="muted small">{p.detail}</div></td>
              {p.grants.map((g, i) => <td key={i} style={{ textAlign: 'center' }}>{g ? <Badge tone="ok">Sí</Badge> : <span className="muted">—</span>}</td>)}
            </tr>),
          ])}</tbody>
        </table></div>
        {!rows.length && <div className="card empty">Sin diferencias</div>}
      </>;
    }}</Async>}
  </>;
}

// Ver roles y matriz = "Adm. de Usuarios: Roles y matriz" (roles.manage). Consultar usuarios o cambiar el perfil de alguien no da acceso a esta sección.
const READ = ['roles.manage'];
export const routes = [
  { path: '/roles', element: <RolesList />, perm: READ },
  { path: '/roles/matrix', element: <Matrix />, perm: READ },
  { path: '/roles/compare', element: <Compare />, perm: READ },
  { path: '/roles/:id', element: <RoleDetail />, perm: READ },
];
export const nav = [
  { group: 'Seguridad', label: 'Roles', path: '/roles', icon: 'shield', perm: READ, order: 61 },
  { group: 'Seguridad', label: 'Matriz de roles', path: '/roles/matrix', icon: 'list', perm: READ, order: 62 },
];
