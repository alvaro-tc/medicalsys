// Bandeja de órdenes de estudio con filtros y seguimiento (RF-38, RF-41)
import { useSearchParams } from 'react-router-dom';
import { qs } from '../../lib/api.js';
import { fmt } from '../../lib/format.js';
import { Async, Card, Field, PageHeader, Select, Table, useApi } from '../../components/ui.jsx';
import { PRIORITY, PriorityBadge, STUDY_FLOW, STUDY_LABEL, StudyBadge, StudyDetail } from '../clinical/shared.jsx';

function Studies() {
  const [sp, setSp] = useSearchParams();
  const f = { status: sp.get('status') ?? 'pendientes', priority: sp.get('priority') || '', q: sp.get('q') || '' };
  const open = sp.get('id');
  const set = (k, v) => { const n = new URLSearchParams(sp); if (v === '' && k !== 'status') n.delete(k); else n.set(k, v); n.delete('id'); setSp(n, { replace: true }); };
  const q = useApi(`/api/studies${qs({ status: f.status, priority: f.priority, q: f.q })}`, [f.status, f.priority, f.q]);
  const link = id => { const n = new URLSearchParams(sp); n.set('id', id); return `/studies?${n}`; };
  const close = () => { const n = new URLSearchParams(sp); n.delete('id'); setSp(n, { replace: true }); };
  return <>
    <PageHeader title="Estudios" subtitle="Órdenes de estudio: solicitada → agendada → muestra tomada → en proceso → informada" />
    <Card style={{ marginBottom: 16 }}>
      <div className="form-grid">
        <Field label="Buscar (paciente, documento o estudio)"><input type="search" defaultValue={f.q} onChange={e => set('q', e.target.value)} /></Field>
        <Field label="Estado"><Select value={f.status} onChange={e => set('status', e.target.value)}
          options={[['', 'Todos'], ['pendientes', 'Pendientes (sin informar)'], ...STUDY_FLOW.map(s => [s, STUDY_LABEL[s]])]} /></Field>
        <Field label="Prioridad"><Select value={f.priority} onChange={e => set('priority', e.target.value)} placeholder="Todas"
          options={Object.entries(PRIORITY).map(([v, [, l]]) => [v, l])} /></Field>
      </div>
    </Card>
    <Async q={q}>{rows => <Table rows={rows} onRow={o => link(o.id)} empty="No hay órdenes con estos filtros" cols={[
      { label: 'Solicitado', render: o => fmt.dt(o.requested_at) },
      { label: 'Paciente', key: 'patient_name' },
      { label: 'Estudio', render: o => <b>{o.study}</b> },
      { label: 'Prioridad', render: o => <PriorityBadge p={o.priority} /> },
      { label: 'Estado', render: o => <StudyBadge s={o.status} /> },
      { label: 'Avance', render: o => <span className="muted small mono">{STUDY_FLOW.indexOf(o.status) + 1}/{STUDY_FLOW.length}</span> },
      { label: 'Solicitó', render: o => <span className="small">{o.requested_by_name}</span> },
    ]} />}</Async>
    <StudyDetail id={open} onClose={close} onChange={q.reload} />
  </>;
}

export const routes = [{ path: '/studies', element: <Studies />, perm: 'studies.read' }];
export const nav = [{ group: 'Clínica', label: 'Estudios', path: '/studies', icon: 'flask', perm: 'studies.read', order: 40 }];
