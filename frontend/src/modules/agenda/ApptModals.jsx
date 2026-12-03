// Modales de cita: agendar (RF-27), detalle con estado (RF-28), reprogramación (RF-29) e historial.
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Empty, Field, Loading, Modal, Select, attempt, toast, useApi, useConfirm } from '../../components/ui.jsx';
import { api, qs } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { fmt } from '../../lib/format.js';
import { CHANNELS, MODALITIES, STATUS, StatusBadge } from './common.jsx';

// Selector de franjas disponibles
function SlotPicker({ professional_id, date, service_id, branch_id, exclude_id, value, onChange }) {
  const url = professional_id && date ? `/api/agenda/slots${qs({ professional_id, date, service_id, branch_id, exclude_id })}` : null;
  const q = useApi(url);
  if (!url) return <p className="muted small">Elija profesional y fecha para ver las franjas.</p>;
  if (q.loading) return <Loading />;
  if (q.error) return <Alert tone="danger">{q.error.message}</Alert>;
  if (!q.data.length) return <Empty>Sin franjas disponibles ese día (fuera de horario, ausencia o cupos llenos).</Empty>;
  return <div className="ag-slots" role="group" aria-label="Franjas disponibles">
    {q.data.map(s => <button type="button" key={s.start_at} className="ag-slot" aria-pressed={value === s.start_at} onClick={() => onChange(s.start_at)}>
      {s.time}{s.capacity > 1 && <small>{s.capacity - s.used} de {s.capacity} cupos</small>}
    </button>)}
  </div>;
}

// Búsqueda de paciente con GET /api/patients?q=
function PatientPicker({ value, onChange }) {
  const [q, setQ] = useState('');
  const [list, setList] = useState([]);
  useEffect(() => {
    if (q.trim().length < 2) { setList([]); return; }
    const t = setTimeout(() => api.get(`/api/patients${qs({ q })}`).then(r => setList(Array.isArray(r) ? r : r.rows || []), e => toast(e.message, 'error')), 250);
    return () => clearTimeout(t);
  }, [q]);
  if (value) return <div className="ag-chosen"><b>{value.name}</b><span className="muted small">{value.doc ? `CI ${value.doc}` : ''}{value.phone ? ` · ${value.phone}` : ''}</span>
    <Button size="sm" onClick={() => onChange(null)}>Cambiar</Button></div>;
  return <div>
    <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Nombre o documento" aria-label="Buscar paciente" autoFocus />
    {list.length > 0 && <ul className="ag-pick">{list.slice(0, 8).map(p => <li key={p.id}><button type="button"
      onClick={() => onChange({ id: p.id, name: `${p.first_name} ${p.last_name}`, doc: p.doc_number, phone: p.phone })}>
      <b>{p.first_name} {p.last_name}</b> <span className="muted small">CI {p.doc_number}{p.phone ? ` · ${p.phone}` : ''}</span></button></li>)}</ul>}
    {q.trim().length >= 2 && !list.length && <p className="muted small">Sin coincidencias.</p>}
  </div>;
}

// RF-27: agendar cita. preset = { patient_id?, professional_id?, branch_id?, date?, start_at? }
export function NewAppointment({ meta, preset, onClose, onSaved }) {
  const [patient, setPatient] = useState(null);
  const own = meta.own_only;
  const [f, setF] = useState(() => ({
    branch_id: preset.branch_id || meta.branches.find(b => b.is_main)?.id || meta.branches[0]?.id || '',
    professional_id: preset.professional_id || (own ? meta.professionals[0]?.id : '') || '',
    service_id: meta.services[0]?.id || '', date: preset.date || meta.today, start_at: preset.start_at || '',
    resource_id: '', modality: 'presencial', channel: 'recepcion',
  }));
  const set = (k, v) => setF(x => ({ ...x, [k]: v, ...(['branch_id', 'professional_id', 'service_id', 'date'].includes(k) ? { start_at: '' } : {}) }));
  useEffect(() => { if (preset.start_at) setF(x => ({ ...x, start_at: preset.start_at })); }, []); // eslint-disable-line
  useEffect(() => {
    if (!preset.patient_id) return;
    api.get(`/api/patients/${preset.patient_id}`).then(r => { const p = r.patient || r; setPatient({ id: p.id, name: `${p.first_name} ${p.last_name}`, doc: p.doc_number, phone: p.phone }); },
      () => setPatient({ id: Number(preset.patient_id), name: `Paciente #${preset.patient_id}` }));
  }, [preset.patient_id]);
  const profs = meta.professionals.filter(p => p.active && (!f.branch_id || !p.branch_ids.length || p.branch_ids.includes(Number(f.branch_id))));
  const resources = meta.resources.filter(r => r.active && r.branch_id === Number(f.branch_id));
  const service = meta.services.find(s => s.id === Number(f.service_id));

  const submit = async () => {
    if (!patient) { toast('Seleccione el paciente', 'error'); return false; }
    if (!f.start_at) { toast('Seleccione una franja horaria', 'error'); return false; }
    const r = await attempt(api.post('/api/appointments', { ...f, patient_id: patient.id, resource_id: f.resource_id || null }), 'Cita agendada');
    if (!r) return false;
    onSaved?.(r.id, f.date);
  };

  return <Modal open wide title="Agendar cita" submitLabel="Agendar" onClose={onClose} onSubmit={submit}>
    <div className="form-grid">
      <div className="full field"><span>Paciente</span><PatientPicker value={patient} onChange={setPatient} /></div>
      <Field label="Sucursal"><Select value={f.branch_id} onChange={e => set('branch_id', e.target.value)} options={meta.branches.filter(b => b.active)} required /></Field>
      <Field label="Profesional"><Select value={f.professional_id} onChange={e => set('professional_id', e.target.value)} placeholder="Seleccione…"
        options={profs.map(p => ({ id: p.id, name: p.full_name }))} required /></Field>
      <Field label="Prestación" hint={service ? `Duración ${service.duration_min} min` : undefined}>
        <Select value={f.service_id} onChange={e => set('service_id', e.target.value)} options={meta.services.map(s => ({ id: s.id, name: `${s.code} · ${s.name}` }))} required /></Field>
      <Field label="Fecha"><input type="date" value={f.date} min={meta.today} onChange={e => set('date', e.target.value)} required /></Field>
      <div className="full field"><span>Franja horaria</span>
        <SlotPicker professional_id={f.professional_id} date={f.date} service_id={f.service_id} branch_id={f.branch_id} value={f.start_at} onChange={v => setF(x => ({ ...x, start_at: v }))} />
      </div>
      <Field label="Recurso (opcional)" hint={resources.find(r => r.id === Number(f.resource_id))?.requires_sterilization ? `Requiere ${resources.find(r => r.id === Number(f.resource_id)).sterilization_min} min de esterilización entre usos` : undefined}>
        <Select value={f.resource_id} onChange={e => setF(x => ({ ...x, resource_id: e.target.value }))} placeholder="Sin recurso" options={resources.map(r => ({ id: r.id, name: `${r.name} (${r.kind})` }))} /></Field>
      <Field label="Modalidad"><Select value={f.modality} onChange={e => setF(x => ({ ...x, modality: e.target.value }))} options={MODALITIES} /></Field>
      <Field label="Canal"><Select value={f.channel} onChange={e => setF(x => ({ ...x, channel: e.target.value }))} options={CHANNELS} /></Field>
    </div>
  </Modal>;
}

// RF-29: reprogramar
function Reschedule({ a, meta, onDone, onCancel }) {
  const [date, setDate] = useState(a.start_at.slice(0, 10));
  const [prof, setProf] = useState(a.professional_id);
  const [start, setStart] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const profs = meta.professionals.filter(p => p.active && (!p.branch_ids.length || p.branch_ids.includes(a.branch_id)));
  const save = async () => {
    if (!start) { toast('Seleccione la nueva franja', 'error'); return; }
    setBusy(true);
    const r = await attempt(api.post(`/api/appointments/${a.id}/reschedule`, { start_at: start, professional_id: Number(prof), reason: reason || null }), 'Cita reprogramada');
    setBusy(false);
    if (r) onDone(start.slice(0, 10));
  };
  return <fieldset className="stack">
    <legend>Reprogramar</legend>
    <div className="form-grid">
      <Field label="Nueva fecha"><input type="date" value={date} min={meta.today} onChange={e => { setDate(e.target.value); setStart(''); }} /></Field>
      <Field label="Profesional"><Select value={prof} onChange={e => { setProf(e.target.value); setStart(''); }} options={profs.map(p => ({ id: p.id, name: p.full_name }))} /></Field>
    </div>
    <div className="field"><span>Franja (duración {(new Date(a.end_at.replace(' ', 'T')) - new Date(a.start_at.replace(' ', 'T'))) / 60000} min)</span>
      <SlotPicker professional_id={prof} date={date} service_id={a.service_id} branch_id={a.branch_id} exclude_id={a.id} value={start} onChange={setStart} /></div>
    <Field label="Motivo (opcional)"><input value={reason} onChange={e => setReason(e.target.value)} /></Field>
    <div className="row" style={{ justifyContent: 'flex-end' }}>
      <Button onClick={onCancel}>Cancelar</Button>
      <Button variant="primary" icon="calendar" loading={busy} onClick={save}>Guardar reprogramación</Button>
    </div>
  </fieldset>;
}

const ACTION_LABEL = { agendada: 'Volver a agendada', confirmada: 'Confirmar', en_espera: 'En espera', en_atencion: 'Pasar a atención', atendida: 'Marcar atendida', cancelada: 'Cancelar cita', no_asistio: 'No asistió' };
const HIST = { creada: 'Creada', estado: 'Cambio de estado', reprogramada: 'Reprogramada' };
const histVal = v => STATUS[v]?.[0] || v;

// RF-28/29: detalle de la cita
export function AppointmentDetail({ id, meta, onClose, onChanged }) {
  const { can } = useAuth();
  const confirm = useConfirm();
  const q = useApi(`/api/appointments/${id}`);
  const [resched, setResched] = useState(false);
  const a = q.data;
  const write = can('agenda.write') && (!meta.own_only || meta.own_professional_ids.includes(a?.professional_id));

  const change = async status => {
    let reason = null;
    if (['cancelada', 'no_asistio'].includes(status)) {
      reason = await confirm({ title: status === 'cancelada' ? 'Cancelar cita' : 'Registrar inasistencia', danger: true, reason: 'Motivo (obligatorio)',
        message: `${a.patient_name} · ${fmt.dt(a.start_at)}`, submitLabel: ACTION_LABEL[status] });
      if (!reason) return;
    }
    if (await attempt(api.patch(`/api/appointments/${id}/status`, { status, reason }), `Estado: ${STATUS[status][0]}`)) { q.reload(); onChanged?.(); }
  };
  const actions = useMemo(() => (a?.transitions || []).slice().sort((x, y) => ['cancelada', 'no_asistio'].includes(x) - ['cancelada', 'no_asistio'].includes(y)), [a]);

  return <Modal open wide title={a ? `Cita · ${a.patient_name}` : 'Cita'} onClose={onClose}>
    {q.error ? <Alert tone="danger">{q.error.message}</Alert> : !a ? <Loading /> : <div className="stack">
      <div className="row"><StatusBadge status={a.status} />{a.status_reason && <span className="muted small">Motivo: {a.status_reason}</span>}
        <span style={{ flex: 1 }} />
        {can('clinical.write') && ['en_atencion', 'atendida'].includes(a.status) &&
          <Link className="btn btn-primary" to={`/encounters/new?patient=${a.patient_id}&appointment=${a.id}`} onClick={onClose}>Abrir encuentro</Link>}
      </div>
      <dl className="kv">
        <dt>Paciente</dt><dd><Link to={`/patients/${a.patient_id}`} onClick={onClose}>{a.patient_name}</Link> <span className="muted small">CI {a.patient_doc}{a.patient_phone ? ` · ${a.patient_phone}` : ''}</span></dd>
        <dt>Fecha y hora</dt><dd><b>{fmt.dt(a.start_at)}</b> – {fmt.time(a.end_at)}</dd>
        <dt>Profesional</dt><dd>{a.professional_name}</dd>
        <dt>Prestación</dt><dd>{a.service_code} · {a.service_name}</dd>
        <dt>Sucursal</dt><dd>{a.branch_name}</dd>
        <dt>Recurso</dt><dd>{a.resource_name || '—'}</dd>
        <dt>Modalidad / canal</dt><dd>{MODALITIES.find(m => m[0] === a.modality)?.[1]} · {CHANNELS.find(c => c[0] === a.channel)?.[1]}</dd>
      </dl>
      {write && !resched && (actions.length > 0 || ['agendada', 'confirmada', 'en_espera'].includes(a.status)) && <div className="row">
        {actions.map(s => <Button key={s} size="sm" variant={['cancelada', 'no_asistio'].includes(s) ? 'danger' : s === 'confirmada' || s === 'en_atencion' || s === 'atendida' ? 'primary' : undefined}
          onClick={() => change(s)}>{ACTION_LABEL[s]}</Button>)}
        {['agendada', 'confirmada', 'en_espera'].includes(a.status) && <Button size="sm" icon="calendar" onClick={() => setResched(true)}>Reprogramar</Button>}
      </div>}
      {resched && <Reschedule a={a} meta={meta} onCancel={() => setResched(false)} onDone={d => { setResched(false); q.reload(); onChanged?.(d); }} />}
      <div><h3 style={{ marginBottom: 8 }}>Historial</h3>
        <ul className="timeline">{a.history.map(h => <li key={h.id}>
          <b>{HIST[h.action] || h.action}</b>{' '}
          {h.action === 'creada' ? <span>{h.to_value?.slice(0, 16) && fmt.dt(h.to_value.slice(0, 16))}</span>
            : h.action === 'estado' ? <span>{histVal(h.from_value)} → {histVal(h.to_value)}</span>
              : <span>{h.from_value?.length >= 16 ? fmt.dt(h.from_value.slice(0, 16)) + h.from_value.slice(16) : h.from_value} → {h.to_value?.length >= 16 ? fmt.dt(h.to_value.slice(0, 16)) + h.to_value.slice(16) : h.to_value}</span>}
          {h.reason && <span className="muted"> · {h.reason}</span>}
          <div className="muted small">{fmt.dt(h.ts)} · {h.user_name || 'Sistema'}</div>
        </li>)}</ul>
      </div>
    </div>}
  </Modal>;
}
