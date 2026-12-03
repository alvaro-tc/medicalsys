// Seguridad: cuentas del personal (RF-14, RF-15, RF-16, RF-17, RF-20)
import { useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { useAuth } from '../../lib/auth.jsx';
import { api, qs } from '../../lib/api.js';
import { fmt, todayISO } from '../../lib/format.js';
import { useApi, Async, Table, Modal, useConfirm, Tabs, Field, Select, Badge, Alert, Button, Card, PageHeader, attempt, toast } from '../../components/ui.jsx';

export const PHI = [[0, '0 · Ninguno'], [1, '1 · Básico'], [2, '2 · Clínico'], [3, '3 · Sensible']];
export const STATUS_TONE = { vigente: 'ok', programado: 'warn', vencido: 'muted' };
const STATUS_LABEL = { vigente: 'Vigente', programado: 'Programado', vencido: 'Vencido' };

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

// Edición de datos de la cuenta (nombre, correo de acceso, documento, teléfono)
function EditUser({ u, onClose, onSaved }) {
  return <Modal open={!!u} title={`Editar cuenta${u ? ' · ' + u.full_name : ''}`} onClose={onClose}
    onSubmit={async d => { await api.put(`/api/users/${u.id}`, d); toast('Cuenta actualizada'); onSaved(); }}>
    {u && <div className="form-grid"><UserFields u={u} /></div>}
  </Modal>;
}

function NewUser({ open, onClose, onCreated }) {
  const roles = useApi(open ? '/api/roles/assignable' : null);
  return <Modal open={open} title="Nueva cuenta del personal" wide submitLabel="Crear cuenta" onClose={onClose} onSubmit={async d => {
    const r = await api.post('/api/users', { full_name: d.full_name, email: d.email, doc_number: d.doc_number, phone: d.phone, role: roleBody(d) });
    onCreated(r, d);
  }}>
    <div className="form-grid">
      <UserFields />
    </div>
    <fieldset style={{ marginTop: 16 }}><legend>Rol inicial</legend>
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
      { label: 'Roles vigentes', render: r => r.roles || <span className="muted">Sin roles</span> },
      { label: 'Estado', render: r => <AccountStatus u={r} /> },
      ...(can('users.manage') ? [{ label: '', className: 'actions', render: r => r.manageable &&
        <Button size="sm" variant="ghost" icon="edit" aria-label={`Editar ${r.full_name}`} onClick={e => { e.stopPropagation(); setEditing(r); }} /> }] : []),
    ]} />}</Async>
    <EditUser u={editing} onClose={() => setEditing(null)} onSaved={q.reload} />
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

function UserRoles({ u, reload }) {
  const { can } = useAuth();
  const confirm = useConfirm();
  const [assigning, setAssigning] = useState(false);
  const [editA, setEditA] = useState(null);
  const roles = useApi(assigning ? '/api/roles/assignable' : null);
  const canAssign = can('roles.assign') && u.manageable;
  const revoke = async a => {
    if (!await confirm({ title: 'Revocar rol', message: `¿Revocar el rol "${a.name}" de ${u.full_name}? Perderá sus permisos de inmediato.`, danger: true, submitLabel: 'Revocar' })) return;
    if (await attempt(api.post(`/api/users/${u.id}/roles/${a.id}/revoke`), 'Rol revocado')) reload();
  };
  return <Card title="Roles asignados" icon="shield" actions={canAssign && <Button variant="primary" size="sm" icon="plus" onClick={() => setAssigning(true)}>Asignar rol</Button>}>
    {!u.manageable && can('roles.assign') && <div style={{ marginBottom: 12 }}><Alert tone="info">{u.self ? 'No puedes gestionar tus propios roles.' : 'Esta persona tiene un rol que tus roles no gestionan: no puedes cambiar sus roles.'}</Alert></div>}
    <Table rows={u.roles} empty="Sin roles asignados" cols={[
      { label: 'Rol', render: a => <Link to={`/roles/${a.role_id}`}>{a.name}</Link> },
      { label: 'Estado', render: a => <><Badge tone={STATUS_TONE[a.status]}>{STATUS_LABEL[a.status]}</Badge>{a.revoked_at && <div className="muted small">Revocado {fmt.date(a.revoked_at)}</div>}</> },
      { label: 'Vigencia', render: a => `${fmt.date(a.valid_from)} → ${a.valid_to ? fmt.date(a.valid_to) : 'indefinido'}` },
      { label: 'Info. protegida', render: a => PHI[a.phi_level]?.[1] },
      { label: 'Asignado por', render: a => a.assigned_by_name || 'Sistema' },
      { label: '', className: 'actions', render: a => canAssign && !a.revoked_at && a.status !== 'vencido' && <div className="row" style={{ justifyContent: 'flex-end' }}>
        <Button size="sm" icon="edit" onClick={() => setEditA(a)}>Editar</Button>
        <Button size="sm" variant="danger" onClick={() => revoke(a)}>Revocar</Button></div> },
    ]} />
    <Modal open={assigning} title={`Asignar rol a ${u.full_name}`} submitLabel="Asignar" onClose={() => setAssigning(false)}
      onSubmit={async d => { await api.post(`/api/users/${u.id}/roles`, roleBody(d)); toast('Rol asignado'); reload(); }}>
      <p className="muted small">Solo aparecen los roles que tus roles pueden asignar. Se valida la incompatibilidad con los roles vigentes o programados.</p>
      <div className="form-grid">{roles.data ? <RoleFields roles={roles.data} /> : <span className="muted">Cargando…</span>}</div>
    </Modal>
    <Modal open={!!editA} title={`Editar rol "${editA?.name}" de ${u.full_name}`} onClose={() => setEditA(null)}
      onSubmit={async d => { await api.put(`/api/users/${u.id}/roles/${editA.id}`, { phi_level: Number(d.phi_level), valid_from: d.valid_from, valid_to: d.valid_to }); toast('Asignación actualizada'); reload(); }}>
      {editA && <div className="form-grid">
        <Field label="Información protegida"><Select name="phi_level" defaultValue={editA.phi_level} options={PHI} /></Field>
        <Field label="Vigente desde" type="date" name="valid_from" defaultValue={editA.valid_from} disabled={editA.status !== 'programado'}
          hint={editA.status !== 'programado' ? 'Ya empezó: no se puede cambiar' : undefined} />
        <Field label="Vigente hasta" type="date" name="valid_to" defaultValue={editA.valid_to || ''} min={todayISO()} hint="Vacío = indefinido" />
      </div>}
    </Modal>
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
        {u.self ? 'Esta es tu cuenta: la gestionan otras personas. Para tu nombre y teléfono usa Mi cuenta.' : 'Esta persona tiene un rol que tus roles no gestionan (segregación de funciones): solo puedes consultarla.'}</Alert></div>}
      <Tabs tabs={[
        { id: 'data', label: 'Datos', content: <Card title="Datos de la cuenta" icon="user"><dl className="kv">
          <dt>Código de usuario</dt><dd><code>{u.code}</code></dd>
          <dt>Nombre</dt><dd>{u.full_name}</dd>
          <dt>Correo (acceso)</dt><dd>{u.email}</dd>
          <dt>Documento</dt><dd>{u.doc_number || '—'}</dd>
          <dt>Teléfono</dt><dd>{u.phone || '—'}</dd>
          <dt>Organización</dt><dd>{u.org_name}</dd>
          <dt>Estado</dt><dd><AccountStatus u={u} /></dd>
          <dt>Intentos fallidos</dt><dd>{u.failed_attempts} de 3</dd>
          <dt>Último cambio de contraseña</dt><dd>{fmt.dt(u.password_changed_at)}</dd>
          <dt>Alta</dt><dd>{fmt.dt(u.created_at)}</dd>
        </dl></Card> },
        { id: 'roles', label: `Roles (${u.roles.filter(r => r.status !== 'vencido').length})`, content: <UserRoles u={u} reload={q.reload} /> },
      ]} />
      <EditUser u={edit ? u : null} onClose={() => setEdit(false)} onSaved={q.reload} />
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
