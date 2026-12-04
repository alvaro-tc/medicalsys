// Seguridad: cuentas del personal (RF-14, RF-15, RF-16, RF-17, RF-20)
import { useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { useAuth } from '../../lib/auth.jsx';
import { api, qs } from '../../lib/api.js';
import { fmt, todayISO } from '../../lib/format.js';
import { useApi, Async, Table, Modal, useConfirm, Tabs, Field, Select, Badge, Alert, Button, Card, PageHeader, Loading, attempt, toast } from '../../components/ui.jsx';

const PHI = [[0, '0 · Ninguno'], [1, '1 · Básico'], [2, '2 · Clínico'], [3, '3 · Sensible']];
const STATUS_TONE = { vigente: 'ok', programado: 'warn', vencido: 'muted' };
const STATUS_LABEL = { vigente: 'Vigente', programado: 'Programado', vencido: 'Vencido' };
const vigencia = a => `${fmt.date(a.valid_from)} → ${a.valid_to ? fmt.date(a.valid_to) : 'indefinido'}`;

// Rol actual: nombre + estado + vigencia + información protegida
function RoleSummary({ a }) {
  if (!a) return <span className="muted">Sin rol asignado</span>;
  return <span className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
    <b>{a.name}</b><Badge tone={STATUS_TONE[a.status]}>{STATUS_LABEL[a.status]}</Badge>
    <span className="muted small">{vigencia(a)} · Info. protegida {PHI[a.phi_level]?.[1]}</span>
  </span>;
}

export function AccountStatus({ u }) {
  if (!u.active) return <Badge tone="muted">Baja</Badge>;
  if (u.locked) return <Badge tone="danger">Bloqueada</Badge>;
  if (u.must_change_pw) return <Badge tone="warn">Contraseña temporal</Badge>;
  return <Badge tone="ok">Activa</Badge>;
}

// Muestra la contraseña temporal una sola vez
function TempPassword({ data, onClose }) {
  const copy = () => navigator.clipboard?.writeText(data.pw).then(() => toast('Copiada al portapapeles'), () => {});
  return <Modal open={!!data} title="Contraseña temporal" onClose={onClose}>
    {data && <div className="stack">
      <Alert tone="warn">Esta contraseña se muestra <b>una sola vez</b>. Entrégala a {data.name} por un canal seguro; deberá cambiarla al ingresar.</Alert>
      <div className="row">
        <code style={{ fontSize: '1.4rem', padding: '8px 14px', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', background: 'var(--sidebar)', letterSpacing: '.08em' }}>{data.pw}</code>
        <Button icon="file" onClick={copy}>Copiar</Button>
      </div>
    </div>}
  </Modal>;
}

function RoleFields({ roles, prefix = '' }) {
  return <>
    <Field label="Rol"><Select name={`${prefix}role_id`} required placeholder="Seleccione…" options={roles.map(r => [r.id, r.name])} /></Field>
    <Field label="Información protegida"><Select name={`${prefix}phi_level`} defaultValue="1" options={PHI} /></Field>
    <Field label="Vigente desde" type="date" name={`${prefix}valid_from`} defaultValue={todayISO()} required />
    <Field label="Vigente hasta" type="date" name={`${prefix}valid_to`} hint="Vacío = indefinido" />
  </>;
}

const roleBody = d => ({ role_id: Number(d.role_id), phi_level: Number(d.phi_level ?? 1), valid_from: d.valid_from, valid_to: d.valid_to });

function UserFields({ u = {} }) {
  return <>
    <Field label="Nombre completo" name="full_name" required defaultValue={u.full_name} />
    <Field label="Correo electrónico" type="email" name="email" required defaultValue={u.email || ''} hint="Con este correo ingresa al sistema" />
    <Field label="Número de documento" name="doc_number" defaultValue={u.doc_number || ''} hint="Se usa para verificar identidad" />
    <Field label="Teléfono" name="phone" defaultValue={u.phone || ''} />
  </>;
}

// Edición unificada: datos de la cuenta + su único rol (un solo PUT /api/users/:id)
function EditUser({ id, onClose, onSaved }) {
  const q = useApi(id ? `/api/users/${id}` : null, [id]);
  const u = q.data && String(q.data.id) === String(id) ? q.data : null;
  return <Modal open={!!id} wide title={`Editar cuenta${u ? ' · ' + u.full_name : ''}`} submitLabel="Guardar cambios" onClose={onClose}
    onSubmit={async d => {
      const body = { full_name: d.full_name, email: d.email, doc_number: d.doc_number, phone: d.phone };
      if (d.role_id) body.role = { role_id: Number(d.role_id), phi_level: Number(d.phi_level), valid_from: d.valid_from, valid_to: d.valid_to };
      await api.put(`/api/users/${id}`, body);
      toast('Cuenta actualizada'); onSaved();
    }}>
    {q.error ? <Alert tone="danger">{q.error.message}</Alert> : u ? <EditUserForm key={u.id} u={u} /> : <Loading />}
  </Modal>;
}

function EditUserForm({ u }) {
  const { can } = useAuth();
  const canAssign = can('roles.assign');
  const cur = u.role;
  const roles = useApi(canAssign ? '/api/roles/assignable' : null);
  const [roleId, setRoleId] = useState(cur ? String(cur.role_id) : '');
  const options = roles.data ? (cur && !roles.data.some(r => r.id === cur.role_id) ? [{ id: cur.role_id, name: cur.name }, ...roles.data] : roles.data) : [];
  const changed = !!roleId && roleId !== String(cur?.role_id ?? '');
  const fromEditable = changed || !cur || cur.status === 'programado';
  const next = options.find(r => String(r.id) === roleId);
  return <>
    <fieldset><legend>Datos de la cuenta</legend>
      <div className="form-grid"><UserFields u={u} /></div>
    </fieldset>
    <fieldset style={{ marginTop: 16 }}><legend>Rol</legend>
      <div className="stack">
        <div><span className="muted small">Rol actual</span><div><RoleSummary a={cur} /></div></div>
        {!canAssign ? <p className="muted small" style={{ margin: 0 }}>No tienes permiso para cambiar roles: solo se guardan los datos de la cuenta.</p>
          : !roles.data ? <span className="muted">Cargando roles…</span> : <>
          <div className="form-grid">
            <Field label="Rol"><Select name="role_id" value={roleId} onChange={e => setRoleId(e.target.value)} placeholder={cur ? undefined : 'Seleccione…'} options={options} /></Field>
            <Field label="Información protegida"><Select name="phi_level" defaultValue={cur?.phi_level ?? 1} options={PHI} /></Field>
            <Field key={changed ? 'nuevo' : 'actual'} label="Vigente desde" type="date" name="valid_from" required={fromEditable && !!roleId}
              defaultValue={changed || !cur ? todayISO() : cur.valid_from} disabled={!fromEditable}
              hint={fromEditable ? undefined : 'Ya empezó: solo cambia si eliges otro rol'} />
            <Field label="Vigente hasta" type="date" name="valid_to" defaultValue={changed ? '' : cur?.valid_to || ''} min={todayISO()} hint="Vacío = indefinido" />
          </div>
          {changed && cur && <Alert tone="warn">Cambiará el rol de {u.full_name}: «{cur.name}» se revocará y quedará en el historial; desde la fecha «Vigente desde» solo tendrá «{next?.name}».</Alert>}
        </>}
      </div>
    </fieldset>
  </>;
}

function NewUser({ open, onClose, onCreated }) {
  const { me } = useAuth();
  const roles = useApi(open ? '/api/roles/assignable' : null);
  const orgs = useApi(open && !me.org_id ? '/api/orgs' : null);   // el OSI no pertenece a ninguna organización: elige la de la cuenta
  return <Modal open={open} title="Nueva cuenta del personal" wide submitLabel="Crear cuenta" onClose={onClose} onSubmit={async d => {
    const r = await api.post('/api/users', { ...(d.org_id ? { org_id: Number(d.org_id) } : {}), full_name: d.full_name, email: d.email, doc_number: d.doc_number, phone: d.phone, role: roleBody(d) });
    onCreated(r, d);
  }}>
    <div className="form-grid">
      {!me.org_id && <Field label="Organización"><Select name="org_id" required placeholder="Seleccione…" options={(orgs.data || []).map(o => [o.id, o.trade_name])} /></Field>}
      <UserFields />
    </div>
    <fieldset style={{ marginTop: 16 }}><legend>Rol</legend>
      <div className="form-grid">{roles.data ? <RoleFields roles={roles.data} /> : <span className="muted">Cargando roles…</span>}</div>
    </fieldset>
    <p className="muted small" style={{ marginTop: 12 }}>Se generará una contraseña temporal que deberá cambiarse en el primer ingreso.</p>
  </Modal>;
}

function UsersList() {
  const { can, me } = useAuth();
  const navigate = useNavigate();
  const [f, setF] = useState({ q: '', status: '' });
  const q = useApi('/api/users' + qs(f));
  const [creating, setCreating] = useState(false);
  const [pw, setPw] = useState(null);
  const [editing, setEditing] = useState(null);
  return <>
    <PageHeader title="Usuarios" subtitle="Cuentas del personal, estado de acceso y roles">
      {can('users.manage') && <Button variant="primary" icon="plus" onClick={() => setCreating(true)}>Nueva cuenta</Button>}
    </PageHeader>
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="form-grid">
        <Field label="Buscar" type="search" placeholder="Nombre, usuario, correo o documento" value={f.q} onChange={e => setF({ ...f, q: e.target.value })} />
        <Field label="Estado"><Select value={f.status} onChange={e => setF({ ...f, status: e.target.value })}
          options={[['', 'Todos'], ['active', 'Activos'], ['locked', 'Bloqueados'], ['inactive', 'Dados de baja']]} /></Field>
      </div>
    </div>
    <Async q={q}>{rows => <Table rows={rows} onRow={r => `/users/${r.id}`} empty="No hay cuentas que coincidan" cols={[
      { label: 'Código', key: 'code', render: r => <code>{r.code}</code> },
      { label: 'Nombre', key: 'full_name', render: r => <b>{r.full_name}</b> },
      { label: 'Correo', key: 'email' },
      ...(me.global ? [{ label: 'Organización', key: 'org_name' }] : []),
      { label: 'Rol', render: r => r.roles || <span className="muted">Sin rol</span> },
      { label: 'Estado', render: r => <AccountStatus u={r} /> },
      ...(can('users.manage') ? [{ label: '', className: 'actions', render: r => r.manageable &&
        <Button size="sm" variant="ghost" icon="edit" aria-label={`Editar ${r.full_name}`} onClick={e => { e.stopPropagation(); setEditing(r.id); }} /> }] : []),
    ]} />}</Async>
    <EditUser id={editing} onClose={() => setEditing(null)} onSaved={q.reload} />
    <NewUser open={creating} onClose={() => setCreating(false)} onCreated={(r, d) => { setPw({ pw: r.temp_password, name: d.full_name, id: r.id }); q.reload(); }} />
    <TempPassword data={pw} onClose={() => { const id = pw?.id; setPw(null); if (id) navigate(`/users/${id}`); }} />
  </>;
}

function VerifyModal({ action, user, onClose, onDone }) {
  const title = action === 'unlock' ? 'Desbloquear cuenta' : 'Reiniciar acceso';
  return <Modal open={!!action} title={title} submitLabel={action === 'unlock' ? 'Desbloquear' : 'Reiniciar acceso'} danger={action === 'reset'} onClose={onClose}
    onSubmit={async d => { const r = await api.post(`/api/users/${user.id}/${action}`, { verification: d.verification }); onDone(r); }}>
    <div className="stack">
      <Alert tone="warn">Verifica la identidad de {user.full_name} antes de continuar. Pídele su número de documento o el correo registrado y escríbelo tal como lo indique.</Alert>
      {action === 'reset' && <p className="muted small">Se generará una contraseña temporal nueva, se cerrarán sus sesiones y deberá cambiarla al ingresar.</p>}
      <Field label="Número de documento o correo registrado" name="verification" required autoComplete="off" autoFocus />
    </div>
  </Modal>;
}

// Historial de asignaciones (solo lectura); el rol se cambia desde «Editar»
function RoleHistory({ u }) {
  const { can } = useAuth();
  return <Card title="Historial de roles" icon="shield">
    <p className="muted small" style={{ marginTop: 0 }}>Cada persona tiene un único rol. Para cambiarlo usa <b>Editar</b>; el rol anterior queda registrado aquí.</p>
    {!u.manageable && can('roles.assign') && <div style={{ marginBottom: 12 }}><Alert tone="info">{u.self ? 'No puedes cambiar tu propio rol.' : 'Esta persona tiene un rol que tus roles no gestionan: no puedes cambiar su rol.'}</Alert></div>}
    <Table rows={u.roles} empty="Sin roles asignados" cols={[
      { label: 'Rol', render: a => can('roles.manage') ? <Link to={`/roles/${a.role_id}`}>{a.name}</Link> : a.name },
      { label: 'Estado', render: a => <><Badge tone={STATUS_TONE[a.status]}>{STATUS_LABEL[a.status]}</Badge>{a.revoked_at && <div className="muted small">Revocado {fmt.date(a.revoked_at)}{a.revoked_by_name ? ` por ${a.revoked_by_name}` : ''}</div>}</> },
      { label: 'Vigencia', render: vigencia },
      { label: 'Info. protegida', render: a => PHI[a.phi_level]?.[1] },
      { label: 'Asignado por', render: a => a.assigned_by_name || 'Sistema' },
    ]} />
  </Card>;
}

function UserDetail() {
  const { id } = useParams();
  const { can } = useAuth();
  const confirm = useConfirm();
  const q = useApi(`/api/users/${id}`, [id]);
  const [edit, setEdit] = useState(false);
  const [verify, setVerify] = useState(null);
  const [pw, setPw] = useState(null);
  return <Async q={q}>{u => {
    const manage = can('users.manage') && u.manageable;
    const toggle = async () => {
      const off = !!u.active;
      if (!await confirm({ title: off ? 'Dar de baja' : 'Reactivar cuenta', danger: off, submitLabel: off ? 'Dar de baja' : 'Reactivar',
        message: off ? `${u.full_name} no podrá ingresar y se cerrarán sus sesiones abiertas.` : `${u.full_name} podrá volver a ingresar con su contraseña actual.` })) return;
      if (await attempt(api.post(`/api/users/${u.id}/${off ? 'deactivate' : 'reactivate'}`), off ? 'Cuenta dada de baja' : 'Cuenta reactivada')) q.reload();
    };
    return <>
      <PageHeader title={u.full_name} subtitle={<><Link to="/users">Usuarios</Link> · {u.email} · {u.org_name}</>}>
        <AccountStatus u={u} />
        {manage && <>
          <Button icon="edit" onClick={() => setEdit(true)}>Editar</Button>
          {u.locked ? <Button variant="primary" icon="unlock" onClick={() => setVerify('unlock')}>Desbloquear</Button> : null}
          {u.active ? <Button icon="key" onClick={() => setVerify('reset')}>Reiniciar acceso</Button> : null}
          <Button variant={u.active ? 'danger' : 'primary'} icon={u.active ? 'ban' : 'refresh'} onClick={toggle}>{u.active ? 'Dar de baja' : 'Reactivar'}</Button>
        </>}
      </PageHeader>
      {!u.manageable && can('users.manage') && <div style={{ marginBottom: 16 }}><Alert tone="info">
        {u.self ? 'Esta es tu cuenta: la gestionan otras personas. Para tu nombre y teléfono usa Mi cuenta.' : 'Esta persona tiene un rol que tu rol no gestiona (segregación de funciones): solo puedes consultarla.'}</Alert></div>}
      <Tabs tabs={[
        { id: 'data', label: 'Datos', content: <Card title="Datos de la cuenta" icon="user"><dl className="kv">
          <dt>Código de usuario</dt><dd><code>{u.code}</code></dd>
          <dt>Nombre</dt><dd>{u.full_name}</dd>
          <dt>Correo (acceso)</dt><dd>{u.email}</dd>
          <dt>Documento</dt><dd>{u.doc_number || '—'}</dd>
          <dt>Teléfono</dt><dd>{u.phone || '—'}</dd>
          <dt>Organización</dt><dd>{u.org_name}</dd>
          <dt>Rol</dt><dd><RoleSummary a={u.role} /></dd>
          <dt>Estado</dt><dd><AccountStatus u={u} /></dd>
          <dt>Intentos fallidos</dt><dd>{u.failed_attempts} de 3</dd>
          <dt>Último cambio de contraseña</dt><dd>{fmt.dt(u.password_changed_at)}</dd>
          <dt>Alta</dt><dd>{fmt.dt(u.created_at)}</dd>
        </dl></Card> },
        { id: 'roles', label: `Historial de roles (${u.roles.length})`, content: <RoleHistory u={u} /> },
      ]} />
      <EditUser id={edit ? u.id : null} onClose={() => setEdit(false)} onSaved={q.reload} />
      <VerifyModal action={verify} user={u} onClose={() => setVerify(null)} onDone={r => {
        if (r.temp_password) setPw({ pw: r.temp_password, name: u.full_name }); else toast('Cuenta desbloqueada');
        q.reload();
      }} />
      <TempPassword data={pw} onClose={() => setPw(null)} />
    </>;
  }}</Async>;
}

export const routes = [
  { path: '/users', element: <UsersList />, perm: 'users.read' },
  { path: '/users/:id', element: <UserDetail />, perm: 'users.read' },
];
export const nav = [
  { group: 'Seguridad', label: 'Usuarios', path: '/users', icon: 'users', perm: 'users.read', order: 60 },
];
