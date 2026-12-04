// Pacientes (RF-21..23): búsqueda, registro y ficha.
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../lib/auth.jsx';
import { api, qs } from '../../lib/api.js';
import { fmt } from '../../lib/format.js';
import {
  Alert, Async, Badge, Button, Card, Field, Modal, PageHeader, Select, Table, useApi,
} from '../../components/ui.jsx';

const DOC_TYPES = [['CI', 'Cédula de identidad'], ['PAS', 'Pasaporte'], ['CE', 'Carné de extranjero'], ['OTRO', 'Otro']];
const SEX = [['F', 'Femenino'], ['M', 'Masculino'], ['X', 'Otro / no indica']];
const SEX_LABEL = Object.fromEntries(SEX);
const fullName = p => `${p.first_name} ${p.last_name}`;

export const ACCESS_STATUS = {
  pending: ['warn', 'Pendiente'], active: ['ok', 'Activo'], revoked: ['muted', 'Revocado'],
  rejected: ['danger', 'Rechazado'], expired: ['muted', 'Vencido'],
};
export const AccessBadge = ({ status }) => { const [t, l] = ACCESS_STATUS[status] || ['muted', status]; return <Badge tone={t}>{l}</Badge>; };

// ───────── Formulario de registro / edición (RF-21, RF-22) ─────────
function PatientForm({ open, patient, onClose, onSaved }) {
  const [dup, setDup] = useState(null);
  const check = async form => {
    const doc_number = form.elements.doc_number.value.trim();
    if (!doc_number) { setDup(null); return; }
    const r = await api.get('/api/patients/check' + qs({ doc_type: form.elements.doc_type.value, doc_number, exclude: patient?.id })).catch(() => null);
    setDup(r?.exists ? r.patient : null);
  };
  const close = () => { setDup(null); onClose(); };
  const p = patient || {};
  return (
    <Modal open={open} wide title={patient ? 'Editar paciente' : 'Registrar paciente'} submitLabel={patient ? 'Guardar cambios' : 'Registrar'}
      onClose={close}
      onSubmit={async d => {
        const r = patient ? await api.put(`/api/patients/${patient.id}`, d) : await api.post('/api/patients', d);
        setDup(null);
        onSaved(r.id);
      }}>
      <div className="stack">
        {dup && <Alert tone="warn">
          Ya existe un paciente con este documento: <Link to={`/patients/${dup.id}`} onClick={close}>{dup.name}</Link>. Revise antes de registrar uno nuevo.
        </Alert>}
        <fieldset>
          <legend>Datos personales</legend>
          <div className="form-grid">
            <Field label="Tipo de documento">
              <Select name="doc_type" options={DOC_TYPES} defaultValue={p.doc_type || 'CI'} onChange={e => check(e.target.form)} />
            </Field>
            <Field label="Número de documento" name="doc_number" required defaultValue={p.doc_number} autoFocus
              onBlur={e => check(e.target.form)} aria-invalid={dup ? true : undefined} />
            <Field label="Nombres" name="first_name" required defaultValue={p.first_name} />
            <Field label="Apellidos" name="last_name" required defaultValue={p.last_name} />
            <Field label="Fecha de nacimiento" name="birth_date" type="date" defaultValue={p.birth_date || ''} />
            <Field label="Sexo"><Select name="sex" options={SEX} placeholder="—" defaultValue={p.sex || ''} /></Field>
          </div>
        </fieldset>
        <fieldset>
          <legend>Contacto</legend>
          <div className="form-grid">
            <Field label="Teléfono" name="phone" type="tel" placeholder="+591…" defaultValue={p.phone} />
            <Field label="Correo electrónico" name="email" type="email" defaultValue={p.email} />
            <Field label="Dirección" name="address" full defaultValue={p.address} />
          </div>
        </fieldset>
        <fieldset>
          <legend>Contacto de emergencia</legend>
          <div className="form-grid">
            <Field label="Nombre" name="emergency_name" defaultValue={p.emergency_name} />
            <Field label="Teléfono" name="emergency_phone" type="tel" defaultValue={p.emergency_phone} />
            <Field label="Parentesco" name="emergency_relation" defaultValue={p.emergency_relation} />
          </div>
        </fieldset>
      </div>
    </Modal>
  );
}

// ───────── Lista / búsqueda (RF-21) ─────────
function PatientList() {
  const { can } = useAuth();
  const navigate = useNavigate();
  const [sp, setSp] = useSearchParams();
  const q = sp.get('q') || '', page = Number(sp.get('page')) || 1, size = 20;
  const [text, setText] = useState(q);
  const [creating, setCreating] = useState(sp.get('new') === '1');
  const list = useApi('/api/patients' + qs({ q, page, size }));
  const go = (nq, np = 1) => setSp(qs({ q: nq, page: np > 1 ? np : '' }).slice(1));

  return <>
    <PageHeader title="Pacientes" subtitle="Busque por nombre, apellido o número de documento">
      {can('patients.write') && <Button variant="primary" icon="plus" onClick={() => setCreating(true)}>Registrar paciente</Button>}
    </PageHeader>
    <form className="row" role="search" style={{ marginBottom: 16 }} onSubmit={e => { e.preventDefault(); go(text.trim()); }}>
      <label style={{ flex: 1, minWidth: 220 }}>Buscar
        <input type="search" value={text} placeholder="Ej.: Quispe o 4821733" onChange={e => setText(e.target.value)} />
      </label>
      <Button type="submit" variant="primary" icon="search" style={{ alignSelf: 'flex-end' }}>Buscar</Button>
      {q && <Button style={{ alignSelf: 'flex-end' }} onClick={() => { setText(''); go(''); }}>Limpiar</Button>}
    </form>
    <Async q={list}>{d => <>
      <Table rows={d.rows} onRow={r => `/patients/${r.id}`}
        empty={q ? `Sin resultados para "${q}"` : 'Aún no hay pacientes registrados'}
        cols={[
          { label: 'Paciente', render: r => <Link to={`/patients/${r.id}`}>{r.last_name}, {r.first_name}</Link> },
          { label: 'Documento', render: r => `${r.doc_type} ${r.doc_number}`, className: 'mono' },
          { label: 'Edad', render: r => fmt.age(r.birth_date) },
          { label: 'Sexo', render: r => SEX_LABEL[r.sex] || '—' },
          { label: 'Teléfono', render: r => r.phone || '—' },
        ]} />
      {d.total > size && <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
        <span className="muted small">{(page - 1) * size + 1}–{Math.min(page * size, d.total)} de {d.total}</span>
        <Button size="sm" icon="left" aria-label="Página anterior" disabled={page <= 1} onClick={() => go(q, page - 1)} />
        <Button size="sm" icon="chevron" aria-label="Página siguiente" disabled={page * size >= d.total} onClick={() => go(q, page + 1)} />
      </div>}
    </>}</Async>
    <PatientForm open={creating} onClose={() => setCreating(false)}
      onSaved={id => { setCreating(false); navigate(`/patients/${id}`); }} />
  </>;
}

// ───────── Ficha (RF-23) ─────────
const ENC_STATUS = { abierto: ['warn', 'Abierto'], firmado: ['ok', 'Firmado'], anulado: ['muted', 'Anulado'] };
const SEVERITY = { leve: 'muted', moderada: 'warn', severa: 'danger' };

function PatientDetail() {
  const { id } = useParams();
  const { can } = useAuth();
  const q = useApi(`/api/patients/${id}`, [id]);
  const [editing, setEditing] = useState(false);

  return <Async q={q}>{d => {
    const p = d.patient, own = d.access === 'own';
    return <>
      <PageHeader title={fullName(p)} subtitle={`${p.doc_type} ${p.doc_number} · ${fmt.age(p.birth_date)}${p.sex ? ' · ' + SEX_LABEL[p.sex] : ''}`}>
        {own && can('clinical.read') && <Link className="btn" to={`/patients/${p.id}/record`}>Expediente</Link>}
        {own && can('agenda.write') && <Link className="btn" to={`/agenda?new=1&patient=${p.id}`}>Agendar cita</Link>}
        {own && can('patients.write') && <Button variant="primary" icon="edit" onClick={() => setEditing(true)}>Editar</Button>}
      </PageHeader>
      <div className="stack">
        {!own && <Alert tone="warn" icon="lock">
          Paciente de <b>{p.org_name}</b>. Acceso de solo lectura autorizado por el paciente hasta el {fmt.dt(d.shared_until)}.
        </Alert>}
        <div className="grid grid-3">
          <Card title="Datos personales" icon="user">
            <dl className="kv">
              <dt>Documento</dt><dd>{p.doc_type} {p.doc_number}</dd>
              <dt>Nacimiento</dt><dd>{fmt.date(p.birth_date)}</dd>
              <dt>Sexo</dt><dd>{SEX_LABEL[p.sex] || '—'}</dd>
              <dt>Registrado</dt><dd>{fmt.date(p.created_at)}</dd>
            </dl>
          </Card>
          <Card title="Contacto" icon="home">
            <dl className="kv">
              <dt>Teléfono</dt><dd>{p.phone || '—'}</dd>
              <dt>Correo</dt><dd>{p.email || '—'}</dd>
              <dt>Dirección</dt><dd>{p.address || '—'}</dd>
            </dl>
          </Card>
          <Card title="Emergencia" icon="alert">
            <dl className="kv">
              <dt>Nombre</dt><dd>{p.emergency_name || '—'}</dd>
              <dt>Teléfono</dt><dd>{p.emergency_phone || '—'}</dd>
              <dt>Parentesco</dt><dd>{p.emergency_relation || '—'}</dd>
            </dl>
          </Card>
        </div>
        {d.clinical && <Card title="Resumen clínico" icon="heart">
          <div className="grid grid-3">
            <div>
              <h3 className="small muted">Alergias</h3>
              {d.clinical.allergies.length ? <ul className="stack" style={{ listStyle: 'none', padding: 0, gap: 6 }}>
                {d.clinical.allergies.map(a => <li key={a.id} className="row">
                  <Badge tone={SEVERITY[a.severity]}>{a.severity}</Badge><b>{a.substance}</b>{a.reaction && <span className="muted small">{a.reaction}</span>}
                </li>)}</ul> : <p className="muted">Sin alergias registradas</p>}
            </div>
            <div>
              <h3 className="small muted">Antecedentes</h3>
              {d.clinical.antecedents.length ? <ul style={{ paddingLeft: 18, margin: 0 }}>
                {d.clinical.antecedents.map(a => <li key={a.id}><span className="muted small">{a.kind}:</span> {a.description}</li>)}</ul>
                : <p className="muted">Sin antecedentes registrados</p>}
            </div>
            <div>
              <h3 className="small muted">Diagnósticos crónicos</h3>
              {d.clinical.chronic.length ? <ul style={{ paddingLeft: 18, margin: 0 }}>
                {d.clinical.chronic.map(c => <li key={c.code}><b className="mono">{c.code}</b> {c.description}</li>)}</ul>
                : <p className="muted">Sin diagnósticos crónicos</p>}
            </div>
          </div>
        </Card>}
        <div className="grid grid-2">
          {d.encounters && <Card title="Últimos encuentros" icon="stethoscope">
            <Table rows={d.encounters} onRow={own ? r => `/encounters/${r.id}` : undefined} empty="Sin encuentros"
              cols={[
                { label: 'Fecha', render: r => own ? <Link to={`/encounters/${r.id}`}>{fmt.dt(r.started_at)}</Link> : fmt.dt(r.started_at) },
                { label: 'Profesional', render: r => r.professional || '—' },
                { label: 'Motivo / diagnóstico', render: r => <>{r.reason || '—'}{r.diagnosis && <div className="muted small">{r.diagnosis}</div>}</> },
                { label: 'Estado', render: r => { const [t, l] = ENC_STATUS[r.status] || ['muted', r.status]; return <Badge tone={t}>{l}</Badge>; } },
              ]} />
          </Card>}
        </div>
      </div>
      {own && <PatientForm open={editing} patient={p} onClose={() => setEditing(false)}
        onSaved={() => { setEditing(false); q.reload(); }} />}
    </>;
  }}</Async>;
}

export const routes = [
  { path: '/patients', element: <PatientList />, perm: 'patients.read' },
  { path: '/patients/:id', element: <PatientDetail />, perm: 'patients.read' },
];
export const nav = [
  { group: 'Clínica', label: 'Pacientes', path: '/patients', icon: 'users', perm: 'patients.read', order: 20, quick: true },
];
