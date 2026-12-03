// Profesionales: registro y ficha (RF-42, RF-43)
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, qs } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { Alert, Async, Badge, Button, Card, Check, Empty, Field, Icon, Loading, Modal, PageHeader, Select, Table, toast, useApi } from '../../components/ui.jsx';

const TYPES = { medico: 'Médico', enfermeria: 'Enfermería', laboratorio: 'Laboratorio', otro: 'Otro' };
const MODALITY = { presencial: 'Presencial', virtual: 'Virtual', mixta: 'Mixta' };
const WEEKDAYS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

function Professionals() {
  const { can } = useAuth();
  const navigate = useNavigate();
  const [f, setF] = useState({ q: '', active: true });
  const q = useApi(`/api/professionals${qs({ q: f.q, active: f.active ? 1 : '' })}`, [f.q, f.active]);
  const [modal, setModal] = useState(false);
  return <>
    <PageHeader title="Profesionales" subtitle="Personal de salud vinculado a cuentas de usuario">
      {can('professionals.manage') && <Button variant="primary" icon="plus" onClick={() => setModal(true)}>Registrar profesional</Button>}
    </PageHeader>
    <Card style={{ marginBottom: 16 }}>
      <div className="row">
        <Field label="Buscar por nombre o matrícula"><input type="search" value={f.q} onChange={e => setF(x => ({ ...x, q: e.target.value }))} /></Field>
        <Check label="Solo activos" checked={f.active} onChange={e => setF(x => ({ ...x, active: e.target.checked }))} />
      </div>
    </Card>
    <Async q={q}>{rows => <Table rows={rows} onRow={p => `/professionals/${p.id}`} empty="No hay profesionales" cols={[
      { label: 'Nombre', render: p => <b>{p.full_name}</b> },
      { label: 'Matrícula', key: 'license_number' },
      { label: 'Tipo', render: p => TYPES[p.type] || p.type },
      { label: 'Especialidades', render: p => p.specialties || <span className="muted">—</span> },
      { label: 'Centros', render: p => p.branches || <span className="muted">—</span> },
      { label: 'Modalidad', render: p => MODALITY[p.modality] },
      { label: 'Estado', render: p => p.active ? <Badge tone="ok">Activo</Badge> : <Badge>Inactivo</Badge> },
    ]} />}</Async>
    {modal && <ProfessionalModal onClose={() => setModal(false)} onDone={id => navigate(`/professionals/${id}`)} />}
  </>;
}

function ProfessionalModal({ initial, onClose, onDone }) {
  const specs = useApi('/api/specialties');
  const branches = useApi('/api/branches');
  const cands = useApi(initial ? null : '/api/professionals/candidates');
  const ready = specs.data && branches.data && (initial || cands.data);
  const has = (list, id) => !!list?.some(x => x.id === id);
  return <Modal open wide title={initial ? 'Editar profesional' : 'Registrar profesional'} onClose={onClose} submitLabel={initial ? 'Guardar' : 'Registrar'}
    onSubmit={async d => {
      if (!d.branch_ids.length) { toast('Seleccione al menos un centro donde trabaja', 'error'); return false; }
      if (initial) { await api.put(`/api/professionals/${initial.id}`, d); toast('Profesional actualizado'); onDone?.(initial.id); }
      else { const r = await api.post('/api/professionals', d); toast('Profesional registrado'); onDone?.(r.id); }
    }}>
    {!ready ? <Loading /> : <div className="stack">
      {!initial && (cands.data.length
        ? <Field label="Cuenta de usuario" hint="Usuarios de la organización sin ficha de profesional"><Select name="user_id" required placeholder="Seleccione…"
          options={cands.data.map(u => [u.id, `${u.full_name} (${u.email})`])} /></Field>
        : <Alert tone="warn">No hay cuentas de usuario disponibles. Cree primero la cuenta en Usuarios.</Alert>)}
      <div className="form-grid">
        <Field label="Matrícula profesional" name="license_number" required defaultValue={initial?.license_number} />
        <Field label="Tipo"><Select name="type" defaultValue={initial?.type || 'medico'} options={Object.entries(TYPES)} /></Field>
        <Field label="Modalidad de atención"><Select name="modality" defaultValue={initial?.modality || 'presencial'} options={Object.entries(MODALITY)} /></Field>
        {initial && <Check name="active" label="Activo" defaultChecked={!!initial.active} />}
      </div>
      <fieldset><legend>Especialidades</legend><div className="grid grid-3" style={{ gap: 6 }}>
        {specs.data.map(s => <Check key={s.id} name="specialty_ids[]" value={s.id} label={s.name} defaultChecked={has(initial?.specialty_list, s.id)} />)}
      </div></fieldset>
      <fieldset><legend>Centros donde trabaja</legend><div className="grid grid-3" style={{ gap: 6 }}>
        {branches.data.filter(b => b.active !== 0 || has(initial?.branch_list, b.id)).map(b =>
          <Check key={b.id} name="branch_ids[]" value={b.id} label={b.name} defaultChecked={has(initial?.branch_list, b.id)} />)}
      </div></fieldset>
    </div>}
  </Modal>;
}

function ProfessionalDetail() {
  const { id } = useParams();
  const { can } = useAuth();
  const q = useApi(`/api/professionals/${id}`, [id]);
  const [edit, setEdit] = useState(false);
  return <Async q={q}>{p => <>
    <PageHeader title={p.full_name} subtitle={`${TYPES[p.type] || p.type} · Matrícula ${p.license_number}`}>
      {p.active ? <Badge tone="ok">Activo</Badge> : <Badge>Inactivo</Badge>}
      <Link className="btn" to="/professionals"><Icon name="left" />Profesionales</Link>
      {can('professionals.manage') && <Button variant="primary" icon="edit" onClick={() => setEdit(true)}>Editar</Button>}
    </PageHeader>
    <div className="grid grid-2">
      <Card title="Datos" icon="user">
        <dl className="kv">
          <dt>Nombre</dt><dd>{p.full_name}</dd>
          <dt>Cuenta</dt><dd>{p.username}</dd>
          <dt>Correo</dt><dd>{p.email || '—'}</dd>
          <dt>Matrícula</dt><dd>{p.license_number}</dd>
          <dt>Tipo</dt><dd>{TYPES[p.type] || p.type}</dd>
          <dt>Modalidad</dt><dd>{MODALITY[p.modality]}</dd>
        </dl>
      </Card>
      <Card title="Especialidades" icon="stethoscope">
        {p.specialty_list.length ? <div className="row">{p.specialty_list.map(s => <Badge key={s.id} tone="ok">{s.name}</Badge>)}</div> : <Empty>Sin especialidades registradas</Empty>}
      </Card>
      <Card title="Centros donde trabaja" icon="building">
        {p.branch_list.length ? <ul className="clin-list">{p.branch_list.map(b => <li key={b.id}>
          <b>{b.name}</b> {!!b.is_main && <Badge>Casa matriz</Badge>}<div className="muted small">{[b.address, b.phone].filter(Boolean).join(' · ') || '—'}</div></li>)}</ul>
          : <Empty>Sin centros asignados</Empty>}
      </Card>
      <Card title="Actividad" icon="activity">
        <div className="grid grid-3">
          <div className="stat"><b>{p.stats.encounters}</b><span className="muted small">Encuentros</span></div>
          <div className="stat"><b>{p.stats.open_encounters}</b><span className="muted small">Sin firmar</span></div>
          <div className="stat"><b>{p.stats.upcoming_appointments}</b><span className="muted small">Citas próximas</span></div>
        </div>
      </Card>
      <Card title="Horarios de atención" icon="clock" style={{ gridColumn: "1 / -1" }}>
        <Table rows={p.schedules} rowKey={s => `${s.weekday}-${s.start_time}-${s.branch_name}`} empty="Sin horarios configurados" cols={[
          { label: 'Día', render: s => WEEKDAYS[s.weekday] }, { label: 'Horario', render: s => `${s.start_time} – ${s.end_time}` }, { label: 'Centro', key: 'branch_name' }]} />
      </Card>
    </div>
    {edit && <ProfessionalModal initial={p} onClose={() => setEdit(false)} onDone={() => q.reload()} />}
  </>}</Async>;
}

export const routes = [
  { path: '/professionals', element: <Professionals />, perm: 'professionals.read' },
  { path: '/professionals/:id', element: <ProfessionalDetail />, perm: 'professionals.read' },
];
export const nav = [{ group: 'Organización', label: 'Profesionales', path: '/professionals', icon: 'briefcase', perm: 'professionals.read', order: 60 }];
