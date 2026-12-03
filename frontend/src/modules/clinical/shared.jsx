// Piezas compartidas por historia clínica y estudios
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { fmt } from '../../lib/format.js';
import { useAuth } from '../../lib/auth.jsx';
import { Alert, Async, Badge, Button, Field, Icon, Modal, Select, useApi } from '../../components/ui.jsx';
import './clinical.css';

export const ENC_STATUS = { abierto: ['warn', 'Abierto'], firmado: ['ok', 'Firmado'], anulado: ['muted', 'Anulado'] };
export const EncBadge = ({ s }) => <Badge tone={ENC_STATUS[s]?.[0]}>{ENC_STATUS[s]?.[1] || s}</Badge>;

export const STUDY_FLOW = ['solicitada', 'agendada', 'muestra_tomada', 'en_proceso', 'informada'];
export const STUDY_LABEL = { solicitada: 'Solicitada', agendada: 'Agendada', muestra_tomada: 'Muestra tomada', en_proceso: 'En proceso', informada: 'Informada' };
export const StudyBadge = ({ s }) => <Badge tone={s === 'informada' ? 'ok' : 'warn'}>{STUDY_LABEL[s] || s}</Badge>;
export const PRIORITY = { rutina: ['muted', 'Rutina'], urgente: ['warn', 'Urgente'], inmediata: ['danger', 'Inmediata'] };
export const PriorityBadge = ({ p }) => <Badge tone={PRIORITY[p]?.[0]}>{PRIORITY[p]?.[1] || p}</Badge>;

export const SEVERITY = { severa: 'Severa', moderada: 'Moderada', leve: 'Leve' };
export const ANTECEDENT_KIND = { personal: 'Personal', familiar: 'Familiar', quirurgico: 'Quirúrgico', farmacologico: 'Farmacológico', otro: 'Otro' };
export const LATERALITY = { no_aplica: 'No aplica', izquierda: 'Izquierda', derecha: 'Derecha', bilateral: 'Bilateral' };
export const ROUTES = ['oral', 'IV', 'IM', 'SC', 'tópica', 'inhalada', 'otra'];

export const patientName = p => p ? `${p.first_name} ${p.last_name}` : '';
export const bmi = (w, h) => (w && h ? (w / ((h / 100) ** 2)).toFixed(1) : null);

// Alergias y antecedentes del paciente, siempre visibles durante la atención (RF-40)
export function AllergyPanel({ patientId, allergies, antecedents, chronic, editable, onChange }) {
  const { can } = useAuth();
  const [modal, setModal] = useState(null);
  const canEdit = editable && can('clinical.allergies');
  const severe = allergies.filter(a => a.severity === 'severa');
  const other = allergies.filter(a => a.severity !== 'severa');
  return <div className="stack" aria-label="Alergias y antecedentes">
    <section className="card stack" style={{ gap: 8 }}>
      <div className="card-title" style={{ marginBottom: 0 }}><Icon name="alert" /><h2 style={{ flex: 1 }}>Alergias</h2>
        {canEdit && <Button size="sm" icon="plus" onClick={() => setModal('allergy')}>Agregar</Button>}</div>
      {!allergies.length && <p className="muted small" style={{ margin: 0 }}>Sin alergias conocidas registradas</p>}
      {severe.map(a => <Alert key={a.id} tone="danger"><b>{a.substance}</b> · {SEVERITY[a.severity]}{a.reaction && <div className="small">{a.reaction}</div>}</Alert>)}
      {other.map(a => <Alert key={a.id} tone="warn"><b>{a.substance}</b> · {SEVERITY[a.severity]}{a.reaction && <div className="small">{a.reaction}</div>}</Alert>)}
    </section>
    <section className="card stack" style={{ gap: 8 }}>
      <div className="card-title" style={{ marginBottom: 0 }}><Icon name="file" /><h2 style={{ flex: 1 }}>Antecedentes</h2>
        {canEdit && <Button size="sm" icon="plus" onClick={() => setModal('antecedent')}>Agregar</Button>}</div>
      {!antecedents.length && <p className="muted small" style={{ margin: 0 }}>Sin antecedentes registrados</p>}
      <ul className="clin-list">{antecedents.map(a => <li key={a.id}><Badge>{ANTECEDENT_KIND[a.kind]}</Badge> {a.description}</li>)}</ul>
      {chronic?.length > 0 && <>
        <h3 className="small muted">Diagnósticos crónicos</h3>
        <ul className="clin-list">{chronic.map(c => <li key={c.code}><b className="mono">{c.code}</b> {c.description}</li>)}</ul>
      </>}
    </section>
    <Modal open={modal === 'allergy'} title="Registrar alergia" onClose={() => setModal(null)}
      onSubmit={async d => { await api.post(`/api/records/${patientId}/allergies`, d); onChange?.(); }}>
      <div className="form-grid">
        <Field label="Sustancia / alérgeno" name="substance" required autoFocus />
        <Field label="Severidad"><Select name="severity" defaultValue="moderada" options={Object.entries(SEVERITY)} /></Field>
        <Field label="Reacción" name="reaction" full />
      </div>
    </Modal>
    <Modal open={modal === 'antecedent'} title="Registrar antecedente" onClose={() => setModal(null)}
      onSubmit={async d => { await api.post(`/api/records/${patientId}/antecedents`, d); onChange?.(); }}>
      <div className="form-grid">
        <Field label="Tipo"><Select name="kind" defaultValue="personal" options={Object.entries(ANTECEDENT_KIND)} /></Field>
        <Field label="Descripción" full><textarea name="description" required /></Field>
      </div>
    </Modal>
  </div>;
}

// Pasos del flujo de un estudio
export function StudySteps({ status }) {
  const cur = STUDY_FLOW.indexOf(status);
  return <ol className="study-steps" aria-label="Estado del estudio">
    {STUDY_FLOW.map((s, i) => <li key={s} className={i < cur ? 'done' : i === cur ? 'current' : ''} aria-current={i === cur ? 'step' : undefined}>{STUDY_LABEL[s]}</li>)}
  </ol>;
}

// Detalle de una orden con timeline y avance de estado (RF-41)
export function StudyDetail({ id, onClose, onChange }) {
  const { can } = useAuth();
  const q = useApi(id ? `/api/studies/${id}` : null, [id]);
  const o = q.data;
  const canAdvance = o && o.next_status && can('studies.results');
  return <Modal open={!!id} wide title={o ? `Orden #${o.id} · ${o.study}` : 'Orden de estudio'} onClose={onClose}
    submitLabel={canAdvance ? `Marcar como ${STUDY_LABEL[o.next_status].toLowerCase()}` : undefined}
    onSubmit={canAdvance ? async d => { await api.post(`/api/studies/${id}/advance`, { status: o.next_status, result_text: d.result_text }); onChange?.(); } : undefined}>
    <Async q={q}>{o => <div className="stack">
      <dl className="kv">
        <dt>Paciente</dt><dd>{o.patient_name}</dd>
        <dt>Estudio</dt><dd>{o.study}</dd>
        <dt>Prioridad</dt><dd><PriorityBadge p={o.priority} /></dd>
        <dt>Estado</dt><dd><StudyBadge s={o.status} /></dd>
        <dt>Solicitado</dt><dd>{fmt.dt(o.requested_at)} · {o.requested_by_name || '—'}</dd>
      </dl>
      <StudySteps status={o.status} />
      {o.result_text && <div className="card" style={{ boxShadow: 'none' }}>
        <h3>Resultado</h3>
        <p style={{ whiteSpace: 'pre-wrap' }}>{o.result_text}</p>
        <p className="muted small" style={{ margin: 0 }}>Informado {fmt.dt(o.result_at)}{o.result_by_name && ` por ${o.result_by_name}`}</p>
      </div>}
      <div>
        <h3 style={{ marginBottom: 8 }}>Seguimiento</h3>
        <ul className="timeline">{o.events.map(ev => <li key={ev.id}><b>{STUDY_LABEL[ev.status] || ev.status}</b>
          <div className="muted small">{fmt.dt(ev.ts)}{ev.user_name && ` · ${ev.user_name}`}</div></li>)}</ul>
      </div>
      {canAdvance && o.next_status === 'informada' &&
        <Field label="Resultado del estudio" hint="Obligatorio para informar"><textarea name="result_text" required /></Field>}
      {canAdvance && o.next_status !== 'informada' &&
        <p className="muted small" style={{ margin: 0 }}>Siguiente paso: <b>{STUDY_LABEL[o.next_status]}</b>. Los estados solo avanzan en orden.</p>}
    </div>}</Async>
  </Modal>;
}
