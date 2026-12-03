// Historia clínica: expediente (RF-34), encuentro (RF-35..40) y receta imprimible (RF-37)
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, qs } from '../../lib/api.js';
import { fmt } from '../../lib/format.js';
import { useAuth } from '../../lib/auth.jsx';
import { Alert, Async, Badge, Button, Card, Check, Empty, Field, Icon, Modal, PageHeader, Select, Table, Tabs, attempt, toast, useApi, useConfirm } from '../../components/ui.jsx';
import { AllergyPanel, EncBadge, LATERALITY, PRIORITY, PriorityBadge, ROUTES, StudyBadge, StudyDetail, bmi, patientName } from './shared.jsx';

const sexLabel = { F: 'Femenino', M: 'Masculino', X: 'Otro' };
const patientLine = p => [`${p.doc_type || 'CI'} ${p.doc_number}`, p.birth_date && fmt.age(p.birth_date), sexLabel[p.sex]].filter(Boolean).join(' · ');

// ───────── Expediente ─────────
function RecordPage() {
  const { id } = useParams();
  const { can } = useAuth();
  const q = useApi(`/api/records/${id}`, [id]);
  const [study, setStudy] = useState(null);
  return <Async q={q}>{r => {
    const p = r.patient, editable = !r.readonly;
    return <>
      <PageHeader title={`Historia clínica · ${patientName(p)}`} subtitle={patientLine(p)}>
        <Link className="btn" to={`/patients/${p.id}`}><Icon name="user" />Ficha del paciente</Link>
        {editable && can('clinical.write') && <Link className="btn btn-primary" to={`/encounters/new?patient=${p.id}`}><Icon name="plus" />Nuevo encuentro</Link>}
      </PageHeader>
      {r.readonly && <div style={{ marginBottom: 16 }}><Alert tone="info">Paciente de otra organización con acceso compartido vigente: solo lectura.</Alert></div>}
      {!r.record && <div style={{ marginBottom: 16 }}><Alert tone="warn">
        <div className="row"><span style={{ flex: 1 }}>El expediente de este paciente aún no fue abierto.</span>
          {editable && can(['clinical.write', 'clinical.allergies']) &&
            <Button size="sm" variant="primary" onClick={async () => { if (await attempt(api.post(`/api/records/${p.id}`), 'Expediente abierto')) q.reload(); }}>Abrir expediente</Button>}</div>
      </Alert></div>}
      <div className="enc-layout">
        <div className="stack">
          {r.record && <p className="muted small" style={{ margin: 0 }}>Expediente abierto el {fmt.date(r.record.opened_at)}{r.record.opened_by_name && ` por ${r.record.opened_by_name}`}</p>}
          <Card>
            <Tabs tabs={[
              { id: 'enc', label: `Encuentros (${r.encounters.length})`, content: <Table rows={r.encounters} onRow={e => `/encounters/${e.id}`} empty="Sin encuentros registrados"
                cols={[{ label: 'Fecha', render: e => fmt.dt(e.started_at) }, { label: 'Motivo', key: 'reason' },
                  { label: 'Diagnóstico principal', render: e => e.primary_dx || <span className="muted">—</span> },
                  { label: 'Profesional', key: 'professional_name' }, { label: 'Estado', render: e => <EncBadge s={e.status} /> }]} /> },
              { id: 'st', label: `Estudios (${r.studies.length})`, content: <Table rows={r.studies} empty="Sin órdenes de estudio"
                cols={[{ label: 'Solicitado', render: o => fmt.date(o.requested_at) }, { label: 'Estudio', key: 'study' },
                  { label: 'Prioridad', render: o => <PriorityBadge p={o.priority} /> }, { label: 'Estado', render: o => <StudyBadge s={o.status} /> },
                  { label: 'Resultado', render: o => o.result_text ? <span className="small">{o.result_text.slice(0, 80)}{o.result_text.length > 80 && '…'}</span> : <span className="muted">—</span> },
                  { label: '', className: 'actions', render: o => <Button size="sm" variant="ghost" icon="eye" aria-label={`Ver orden ${o.study}`} onClick={() => setStudy(o.id)} /> }]} /> },
              { id: 'rx', label: `Recetas (${r.prescriptions.length})`, content: r.prescriptions.length ? <div className="stack">
                {r.prescriptions.map(rx => <RxCard key={rx.id} rx={rx} encounterId={rx.encounter_id} showMeta />)}</div> : <Empty>Sin recetas</Empty> },
            ]} />
          </Card>
        </div>
        <aside className="enc-aside">
          <AllergyPanel patientId={p.id} allergies={r.allergies} antecedents={r.antecedents} chronic={r.chronic} editable={editable} onChange={q.reload} />
        </aside>
      </div>
      <StudyDetail id={study} onClose={() => setStudy(null)} onChange={q.reload} />
    </>;
  }}</Async>;
}

function RxCard({ rx, encounterId, showMeta }) {
  return <div className="card" style={{ boxShadow: 'none' }}>
    <div className="row" style={{ marginBottom: 8 }}>
      <Icon name="pill" /><b style={{ flex: 1 }}>Receta #{rx.id}{showMeta && <span className="muted small" style={{ fontWeight: 400 }}> · {fmt.date(rx.created_at)} · {rx.professional_name}</span>}</b>
      <Link className="btn btn-sm" to={`/encounters/${encounterId}/rx/${rx.id}`}><Icon name="file" />Imprimible</Link>
    </div>
    <Table rows={rx.items} cols={[{ label: 'Medicamento', key: 'medication' }, { label: 'Dosis', key: 'dose' }, { label: 'Vía', key: 'route' },
      { label: 'Frecuencia', render: i => i.frequency || '—' }, { label: 'Duración', render: i => i.duration || '—' }]} />
    {rx.notes && <p className="small" style={{ margin: '8px 0 0' }}><b>Indicaciones:</b> {rx.notes}</p>}
  </div>;
}

// ───────── Nuevo encuentro ─────────
function NewEncounter() {
  const [sp] = useSearchParams();
  const navigate = useNavigate();
  const [pid, setPid] = useState(sp.get('patient') || '');
  const appointment = sp.get('appointment');
  const [search, setSearch] = useState('');
  const found = useApi(!pid && search.trim().length >= 2 ? `/api/patients${qs({ q: search.trim() })}` : null, [search]);
  const rec = useApi(pid ? `/api/records/${pid}` : null, [pid]);
  const [busy, setBusy] = useState(false);
  const submit = async e => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    const r = await attempt(api.post('/api/encounters', { patient_id: Number(pid), appointment_id: appointment ? Number(appointment) : null, reason: f.get('reason'), note: f.get('note') || null }));
    setBusy(false);
    if (r) { if (r.existing) toast('La cita ya tenía un encuentro abierto'); navigate(`/encounters/${r.id}`, { replace: true }); }
  };
  return <>
    <PageHeader title="Nuevo encuentro clínico" subtitle={appointment ? `Desde la cita #${appointment}` : 'Atención del paciente'} />
    {!pid && <Card title="Paciente" icon="users">
      <Field label="Buscar paciente por nombre o documento"><input value={search} onChange={e => setSearch(e.target.value)} autoFocus placeholder="Mínimo 2 caracteres" /></Field>
      {found.data && (found.data.length ? <ul className="icd-results">{(found.data.rows || found.data).map(p =>
        <li key={p.id}><button type="button" onClick={() => setPid(String(p.id))}><b>{patientName(p)}</b><span className="muted">CI {p.doc_number}</span></button></li>)}</ul>
        : <Empty>Sin coincidencias</Empty>)}
    </Card>}
    {pid && <Async q={rec}>{r => <div className="enc-layout">
      <form className="card stack" onSubmit={submit}>
        <div className="row"><Icon name="user" /><b style={{ flex: 1 }}>{patientName(r.patient)}</b><span className="muted small">{patientLine(r.patient)}</span>
          {!sp.get('patient') && <Button size="sm" variant="ghost" onClick={() => setPid('')}>Cambiar</Button>}</div>
        <Field label="Motivo de consulta" name="reason" required autoFocus />
        <Field label="Nota clínica" hint="Puede completarla después, antes de firmar"><textarea name="note" rows={8} /></Field>
        <div className="form-actions"><Button onClick={() => navigate(-1)}>Cancelar</Button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Abriendo…' : 'Abrir encuentro'}</button></div>
      </form>
      <aside className="enc-aside"><AllergyPanel patientId={r.patient.id} allergies={r.allergies} antecedents={r.antecedents} chronic={r.chronic} editable={false} /></aside>
    </div>}</Async>}
  </>;
}

// ───────── Encuentro ─────────
function EncounterPage() {
  const { id } = useParams();
  const q = useApi(`/api/encounters/${id}`, [id]);
  return <Async q={q}>{e => <Encounter e={e} reload={q.reload} />}</Async>;
}

function Encounter({ e, reload }) {
  const { can } = useAuth();
  const confirm = useConfirm();
  const [modal, setModal] = useState(null);
  const [study, setStudy] = useState(null);
  const open = e.status === 'abierto' && !e.readonly;
  const signed = e.status === 'firmado';
  const act = async (promise, msg) => { if (await attempt(promise, msg)) reload(); };

  const sign = async () => {
    if (!await confirm({ title: 'Firmar encuentro', message: 'Una vez firmado, el encuentro no podrá editarse. Solo podrá agregar addendums o anularlo con motivo.', submitLabel: 'Firmar' })) return;
    act(api.post(`/api/encounters/${e.id}/sign`), 'Encuentro firmado');
  };
  const voidIt = async () => {
    const reason = await confirm({ title: 'Anular encuentro', message: 'El encuentro quedará anulado y no podrá modificarse.', reason: 'Motivo de anulación', danger: true, submitLabel: 'Anular' });
    if (reason) act(api.post(`/api/encounters/${e.id}/void`, { reason }), 'Encuentro anulado');
  };
  const removeDx = async d => {
    if (await confirm({ title: 'Quitar diagnóstico', message: `¿Quitar ${d.icd10_code} · ${d.description}?`, danger: true, submitLabel: 'Quitar' }))
      act(api.del(`/api/diagnoses/${d.id}`), 'Diagnóstico quitado');
  };

  return <>
    <PageHeader title={`Encuentro · ${patientName(e.patient)}`} subtitle={`${patientLine(e.patient)} · ${fmt.dt(e.started_at)} · ${e.professional_name}`}>
      <EncBadge s={e.status} />
      <Link className="btn" to={`/patients/${e.patient_id}/record`}><Icon name="file" />Historia clínica</Link>
      {open && e.is_author && can('clinical.sign') && <Button variant="primary" icon="lock" onClick={sign}>Firmar</Button>}
      {e.status !== 'anulado' && !e.readonly && e.is_author && can('clinical.sign') && <Button variant="danger" icon="ban" onClick={voidIt}>Anular</Button>}
    </PageHeader>

    <div className="enc-layout">
      <div className="stack">
        {e.readonly && <Alert tone="info">Paciente de otra organización con acceso compartido: solo lectura.</Alert>}
        {signed && <div className="card locked-note row" role="status">
          <Icon name="lock" /><div style={{ flex: 1 }}><b>Firmado</b> por {e.signed_by_name} el {fmt.dt(e.signed_at)}.
            <div className="muted small">El encuentro es inmutable. Para completar información agregue un addendum al final.</div></div></div>}
        {e.status === 'anulado' && <Alert tone="danger"><b>Encuentro anulado</b> el {fmt.dt(e.voided_at)} por {e.voided_by_name}. Motivo: {e.void_reason}</Alert>}
        {e.status === 'abierto' && !e.is_author && !e.readonly && <Alert tone="warn">Encuentro abierto por {e.professional_name}. Solo el profesional autor puede firmarlo.</Alert>}

        <NoteCard e={e} editable={open && can('clinical.write')} reload={reload} />

        <Card title="Signos vitales" icon="activity" actions={open && can('clinical.vitals') && <Button size="sm" icon="plus" onClick={() => setModal('vitals')}>Registrar</Button>}>
          <Table rows={e.vitals} empty="Sin signos vitales registrados" cols={[
            { label: 'Hora', render: v => fmt.dt(v.recorded_at) },
            { label: 'PA (mmHg)', render: v => v.bp_sys ? `${v.bp_sys}/${v.bp_dia}` : '—' },
            { label: 'FC', render: v => v.heart_rate ?? '—' }, { label: 'FR', render: v => v.resp_rate ?? '—' },
            { label: 'T° (°C)', render: v => v.temp_c ?? '—' }, { label: 'SpO2 (%)', render: v => v.spo2 ?? '—' },
            { label: 'Peso (kg)', render: v => v.weight_kg ?? '—' }, { label: 'Talla (cm)', render: v => v.height_cm ?? '—' },
            { label: 'IMC', render: v => bmi(v.weight_kg, v.height_cm) ?? '—' },
            { label: 'Registró', render: v => <span className="small muted">{v.recorded_by_name}</span> }]} />
        </Card>

        <Card title="Diagnósticos (CIE-10)" icon="stethoscope" actions={open && can('clinical.write') && <Button size="sm" icon="plus" onClick={() => setModal('dx')}>Agregar</Button>}>
          <Table rows={e.diagnoses} empty="Sin diagnósticos" cols={[
            { label: 'Código', render: d => <b className="mono">{d.icd10_code}</b> }, { label: 'Descripción', key: 'description' },
            { label: 'Tipo', render: d => <span className="row">{d.is_primary ? <Badge tone="ok">Principal</Badge> : <Badge>Secundario</Badge>}{!!d.is_chronic && <Badge tone="warn">Crónico</Badge>}</span> },
            { label: 'Lateralidad', render: d => LATERALITY[d.laterality] },
            ...(open && can('clinical.write') ? [{ label: '', className: 'actions', render: d => <Button size="sm" variant="ghost" icon="trash" aria-label={`Quitar ${d.icd10_code}`} onClick={() => removeDx(d)} /> }] : [])]} />
        </Card>

        <Card title="Recetas" icon="pill" actions={open && can('clinical.prescribe') && <Button size="sm" icon="plus" onClick={() => setModal('rx')}>Nueva receta</Button>}>
          {e.prescriptions.length ? <div className="stack">{e.prescriptions.map(rx => <RxCard key={rx.id} rx={rx} encounterId={e.id} />)}</div> : <Empty>Sin recetas</Empty>}
        </Card>

        <Card title="Órdenes de estudio" icon="flask" actions={open && can('studies.order') && <Button size="sm" icon="plus" onClick={() => setModal('order')}>Solicitar estudio</Button>}>
          <Table rows={e.orders} empty="Sin órdenes de estudio" cols={[
            { label: 'Estudio', key: 'study' }, { label: 'Prioridad', render: o => <PriorityBadge p={o.priority} /> },
            { label: 'Estado', render: o => <StudyBadge s={o.status} /> }, { label: 'Solicitado', render: o => fmt.dt(o.requested_at) },
            ...(can('studies.read') ? [{ label: '', className: 'actions', render: o => <Button size="sm" variant="ghost" icon="eye" aria-label={`Ver orden ${o.study}`} onClick={() => setStudy(o.id)} /> }] : [])]} />
        </Card>

        {(signed || e.addendums.length > 0) && <Card title="Addendums" icon="edit">
          {e.addendums.length ? <ul className="timeline">{e.addendums.map(a => <li key={a.id}>
            <div className="muted small">{fmt.dt(a.created_at)} · {a.created_by_name}</div><p className="pre">{a.text}</p></li>)}</ul>
            : <p className="muted small">Sin addendums.</p>}
          {signed && !e.readonly && can('clinical.sign') && <AddendumForm id={e.id} reload={reload} />}
        </Card>}
      </div>
      <aside className="enc-aside">
        <AllergyPanel patientId={e.patient_id} allergies={e.allergies} antecedents={e.antecedents} editable={!e.readonly} onChange={reload} />
      </aside>
    </div>

    <VitalsModal open={modal === 'vitals'} id={e.id} onClose={() => setModal(null)} onDone={reload} />
    <DxModal open={modal === 'dx'} e={e} onClose={() => setModal(null)} onDone={reload} />
    <RxModal open={modal === 'rx'} id={e.id} onClose={() => setModal(null)} onDone={reload} />
    <Modal open={modal === 'order'} title="Solicitar estudio" onClose={() => setModal(null)}
      onSubmit={async d => { await api.post('/api/studies', { ...d, patient_id: e.patient_id, encounter_id: e.id }); toast('Estudio solicitado'); reload(); }}>
      <div className="form-grid">
        <Field label="Estudio" name="study" required autoFocus full placeholder="Ej.: Hemograma completo" />
        <Field label="Prioridad"><Select name="priority" defaultValue="rutina" options={Object.entries(PRIORITY).map(([v, [, l]]) => [v, l])} /></Field>
      </div>
    </Modal>
    <StudyDetail id={study} onClose={() => setStudy(null)} onChange={reload} />
  </>;
}

function NoteCard({ e, editable, reload }) {
  const [busy, setBusy] = useState(false);
  if (!editable) return <Card title="Motivo y nota clínica" icon="file">
    <dl className="kv"><dt>Motivo</dt><dd>{e.reason || '—'}</dd><dt>Nota</dt><dd><p className="pre">{e.note || '—'}</p></dd></dl>
  </Card>;
  const save = async ev => {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget);
    setBusy(true);
    if (await attempt(api.put(`/api/encounters/${e.id}`, { reason: f.get('reason'), note: f.get('note') || null }), 'Nota guardada')) reload();
    setBusy(false);
  };
  return <form className="card stack" onSubmit={save}>
    <div className="card-title" style={{ marginBottom: 0 }}><Icon name="file" /><h2>Motivo y nota clínica</h2></div>
    <Field label="Motivo de consulta" name="reason" required defaultValue={e.reason || ''} />
    <Field label="Nota clínica" hint="Requerida para firmar"><textarea name="note" rows={8} defaultValue={e.note || ''} /></Field>
    <div className="row" style={{ justifyContent: 'flex-end' }}><button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Guardando…' : 'Guardar nota'}</button></div>
  </form>;
}

function VitalsModal({ open, id, onClose, onDone }) {
  const [wh, setWh] = useState({});
  const upd = ev => setWh(x => ({ ...x, [ev.target.name]: Number(ev.target.value) || null }));
  const num = (label, name, step = '1', extra = {}) => <Field label={label} name={name} type="number" step={step} min="0" inputMode="decimal" {...extra} />;
  const imc = bmi(wh.weight_kg, wh.height_cm);
  return <Modal open={open} title="Registrar signos vitales" wide onClose={() => { setWh({}); onClose(); }}
    onSubmit={async d => { await api.post(`/api/encounters/${id}/vitals`, d); toast('Signos vitales registrados'); setWh({}); onDone(); }}>
    <div className="form-grid">
      {num('PA sistólica (mmHg)', 'bp_sys')}{num('PA diastólica (mmHg)', 'bp_dia')}
      {num('Frecuencia cardiaca (lpm)', 'heart_rate')}{num('Frecuencia respiratoria (rpm)', 'resp_rate')}
      {num('Temperatura (°C)', 'temp_c', '0.1')}{num('SpO2 (%)', 'spo2', '1', { max: 100 })}
      {num('Peso (kg)', 'weight_kg', '0.1', { onChange: upd })}{num('Talla (cm)', 'height_cm', '0.1', { onChange: upd })}
      <div className="field">IMC (calculado)<div className="stat"><b>{imc ?? '—'}</b><span className="muted small">{imc ? imcLabel(imc) : 'Ingrese peso y talla'}</span></div></div>
    </div>
  </Modal>;
}
const imcLabel = v => v < 18.5 ? 'Bajo peso' : v < 25 ? 'Normal' : v < 30 ? 'Sobrepeso' : 'Obesidad';

function DxModal({ open, e, onClose, onDone }) {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(null);
  const res = useApi(open ? `/api/icd10${qs({ q: q.trim() })}` : null, [q, open]);
  const hasPrimary = e.diagnoses.some(d => d.is_primary);
  const close = () => { setQ(''); setSel(null); onClose(); };
  return <Modal open={open} title="Agregar diagnóstico CIE-10" wide onClose={close} submitLabel="Agregar"
    onSubmit={async d => {
      if (!sel) { toast('Seleccione un código CIE-10', 'error'); return false; }
      await api.post(`/api/encounters/${e.id}/diagnoses`, { ...d, icd10_code: sel.code });
      toast('Diagnóstico agregado'); setQ(''); setSel(null); onDone();
    }}>
    <div className="stack">
      <Field label="Buscar por código o descripción"><input value={q} onChange={ev => setQ(ev.target.value)} autoFocus placeholder="Ej.: I10, gastritis" /></Field>
      <ul className="icd-results" aria-label="Resultados CIE-10">
        {(res.data || []).map(c => <li key={c.code}><button type="button" aria-pressed={sel?.code === c.code} onClick={() => setSel(c)}>
          <b className="mono" style={{ minWidth: 56 }}>{c.code}</b><span>{c.description}</span></button></li>)}
        {res.data?.length === 0 && <li className="empty">Sin coincidencias</li>}
      </ul>
      {sel && <Alert tone="info">Seleccionado: <b>{sel.code}</b> · {sel.description}</Alert>}
      <div className="form-grid">
        <Check name="is_primary" label="Diagnóstico principal" defaultChecked={!hasPrimary} disabled={hasPrimary} />
        <Check name="is_chronic" label="Crónico" />
        <Field label="Lateralidad"><Select name="laterality" defaultValue="no_aplica" options={Object.entries(LATERALITY)} /></Field>
      </div>
      {hasPrimary && <p className="muted small" style={{ margin: 0 }}>Este encuentro ya tiene un diagnóstico principal; el nuevo será secundario.</p>}
    </div>
  </Modal>;
}

let rowSeq = 1;
function RxModal({ open, id, onClose, onDone }) {
  const [rows, setRows] = useState([rowSeq++]);
  const close = () => { setRows([rowSeq++]); onClose(); };
  return <Modal open={open} title="Nueva receta" wide onClose={close} submitLabel="Emitir receta"
    onSubmit={async d => {
      const items = d.medication.map((m, i) => ({ medication: m, dose: d.dose[i], route: d.route[i], frequency: d.frequency[i], duration: d.duration[i] }));
      await api.post(`/api/encounters/${id}/prescriptions`, { notes: d.notes, items });
      toast('Receta emitida'); setRows([rowSeq++]); onDone();
    }}>
    <div className="stack">
      {rows.map((k, i) => <fieldset key={k}><legend>Medicamento {i + 1}</legend><div className="rx-item">
        <Field label="Medicamento y concentración" name="medication[]" required autoFocus={i === rows.length - 1} />
        <Field label="Dosis" name="dose[]" required placeholder="1 comprimido" />
        <Field label="Vía"><Select name="route[]" defaultValue="oral" options={ROUTES.map(r => [r, r])} /></Field>
        <Field label="Frecuencia" name="frequency[]" placeholder="cada 8 horas" />
        <Field label="Duración" name="duration[]" placeholder="7 días" />
        <Button variant="ghost" icon="trash" aria-label={`Quitar medicamento ${i + 1}`} disabled={rows.length === 1} onClick={() => setRows(r => r.filter(x => x !== k))} />
      </div></fieldset>)}
      <div><Button size="sm" icon="plus" onClick={() => setRows(r => [...r, rowSeq++])}>Agregar medicamento</Button></div>
      <Field label="Indicaciones generales"><textarea name="notes" rows={3} /></Field>
    </div>
  </Modal>;
}

function AddendumForm({ id, reload }) {
  const [busy, setBusy] = useState(false);
  const submit = async ev => {
    ev.preventDefault();
    const form = ev.currentTarget, text = new FormData(form).get('text');
    setBusy(true);
    if (await attempt(api.post(`/api/encounters/${id}/addendums`, { text }), 'Addendum agregado')) { form.reset(); reload(); }
    setBusy(false);
  };
  return <form className="stack" onSubmit={submit} style={{ marginTop: 12 }}>
    <Field label="Nuevo addendum"><textarea name="text" required rows={3} /></Field>
    <div className="row" style={{ justifyContent: 'flex-end' }}><button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Guardando…' : 'Agregar addendum'}</button></div>
  </form>;
}

// ───────── Receta imprimible ─────────
function RxPrint() {
  const { id, rxId } = useParams();
  const { me } = useAuth();
  const navigate = useNavigate();
  const q = useApi(`/api/encounters/${id}`, [id]);
  return <Async q={q}>{e => {
    const rx = e.prescriptions.find(r => String(r.id) === rxId);
    if (!rx) return <Alert tone="danger">Receta no encontrada</Alert>;
    return <>
      <div className="row no-print" style={{ marginBottom: 16 }}>
        <Button icon="left" onClick={() => navigate(`/encounters/${e.id}`)}>Volver al encuentro</Button>
        <span style={{ flex: 1 }} />
        <Button variant="primary" icon="file" onClick={() => window.print()}>Imprimir</Button>
      </div>
      <article className="card rx-doc">
        <header>
          <div><h1>{me.org_name}</h1><div className="muted small">Receta médica #{rx.id}</div></div>
          <div style={{ textAlign: 'right' }}><b>{e.professional_name}</b><div className="small">Matrícula {e.license_number}</div><div className="small">{fmt.date(rx.created_at)}</div></div>
        </header>
        <dl className="kv" style={{ marginBottom: 14 }}>
          <dt>Paciente</dt><dd><b>{patientName(e.patient)}</b></dd>
          <dt>Documento</dt><dd>{e.patient.doc_type} {e.patient.doc_number}</dd>
          {e.patient.birth_date && <><dt>Edad</dt><dd>{fmt.age(e.patient.birth_date)}</dd></>}
          <dt>Alergias</dt><dd>{e.allergies.length ? e.allergies.map(a => `${a.substance} (${a.severity})`).join(', ') : 'No refiere'}</dd>
          {e.diagnoses.length > 0 && <><dt>Diagnóstico</dt><dd>{e.diagnoses.map(d => `${d.icd10_code} ${d.description}`).join('; ')}</dd></>}
        </dl>
        <h2 style={{ marginBottom: 8 }}>Rp/</h2>
        <ol>{rx.items.map(i => <li key={i.id}><b>{i.medication}</b><div>{[i.dose, `vía ${i.route}`, i.frequency, i.duration && `durante ${i.duration}`].filter(Boolean).join(' · ')}</div></li>)}</ol>
        {rx.notes && <p><b>Indicaciones:</b> {rx.notes}</p>}
        <div className="rx-sign"><div>{e.professional_name}<div className="small muted">Mat. {e.license_number}</div></div></div>
      </article>
    </>;
  }}</Async>;
}

export const routes = [
  { path: '/patients/:id/record', element: <RecordPage />, perm: 'clinical.read' },
  { path: '/encounters/new', element: <NewEncounter />, perm: 'clinical.write' },
  { path: '/encounters/:id', element: <EncounterPage />, perm: 'clinical.read' },
  { path: '/encounters/:id/rx/:rxId', element: <RxPrint />, perm: 'clinical.read' },
];
