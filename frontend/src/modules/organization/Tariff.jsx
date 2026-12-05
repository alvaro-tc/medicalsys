// RF-12 catálogo de prestaciones de la organización (precios de consultas, estudios…). Búsqueda sincronizada con ?q= (enlaces del buscador global).
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, qs } from '../../lib/api.js';
import { fmt } from '../../lib/format.js';
import { useAuth } from '../../lib/auth.jsx';
import { useApi, Async, Table, Modal, Field, Check, Select, Badge, Button, PageHeader, attempt, toast } from '../../components/ui.jsx';
import { useOrgParam } from './shared.jsx';

const TYPES = [['consulta', 'Consulta'], ['procedimiento', 'Procedimiento'], ['estudio', 'Estudio'], ['otro', 'Otro']];
const typeLabel = Object.fromEntries(TYPES);

export function Tariff() {
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') || '', type = params.get('type') || '', active = params.get('active') ?? '';
  const [text, setText] = useState(q);
  useEffect(() => setText(q), [q]);
  // aplica la búsqueda a la URL con una pequeña espera mientras se escribe
  useEffect(() => {
    if (text === q) return;
    const t = setTimeout(() => setParam('q', text.trim()), 250);
    return () => clearTimeout(t);
  }, [text]); // eslint-disable-line
  const setParam = (k, v) => setParams(p => { const n = new URLSearchParams(p); if (v) n.set(k, v); else n.delete(k); return n; }, { replace: true });

  const org = useOrgParam();
  const list = useApi(org.ready ? `/api/services${qs({ q, type, active, org_id: org.id })}` : null);
  const specs = useApi('/api/specialties');
  const [edit, setEdit] = useState(null);
  const manage = can('agenda.config');

  const toggle = async s => {
    if (await attempt(api.patch(`/api/services/${s.id}`, { active: !s.active }), s.active ? 'Prestación marcada como no vigente' : 'Prestación vigente')) list.reload();
  };
  const submit = async d => {
    if (edit.id) await api.put(`/api/services/${edit.id}`, d); else await api.post('/api/services', { ...d, ...(org.id ? { org_id: org.id } : {}) });
    toast(edit.id ? 'Prestación actualizada' : 'Prestación registrada');
    list.reload();
  };

  const cols = [
    { label: 'Código', key: 'code', className: 'mono' },
    { label: 'Prestación', render: s => <b>{s.name}</b> },
    { label: 'Tipo', render: s => typeLabel[s.type] || s.type },
    { label: 'Especialidad', render: s => s.specialty || <span className="muted">—</span> },
    { label: 'Duración', render: s => `${s.duration_min} min`, className: 'mono' },
    { label: 'Precio', render: s => <span className="mono" style={{ display: 'block', textAlign: 'right' }}>{fmt.bob(s.price_bob)}</span> },
    { label: 'Consentimiento', render: s => s.requires_consent ? <Badge tone="warn">Requiere</Badge> : <span className="muted">No</span> },
    { label: 'Vigente', render: s => s.active ? <Badge tone="ok">Vigente</Badge> : <Badge tone="muted">No vigente</Badge> },
  ];
  if (manage) cols.push({ label: 'Acciones', className: 'actions', render: s => <div className="row" style={{ justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
    <Button size="sm" variant="ghost" icon="edit" aria-label={`Editar ${s.code}`} onClick={() => setEdit(s)} />
    <Button size="sm" onClick={() => toggle(s)}>{s.active ? 'Retirar' : 'Reactivar'}</Button>
  </div> });

  const specialtyNames = (specs.data || []).map(s => s.name ?? s);

  return <>
    <PageHeader title="Prestaciones" subtitle="Consultas, estudios y procedimientos: duración y precios en bolivianos">
      {manage && org.ready && <Button variant="primary" icon="plus" onClick={() => setEdit({})}>Nueva prestación</Button>}
    </PageHeader>
    {org.picker}
    <form className="row" role="search" style={{ marginBottom: 12, alignItems: 'flex-end' }} onSubmit={e => { e.preventDefault(); setParam('q', text.trim()); }}>
      <Field label="Buscar">
        <input type="search" value={text} onChange={e => setText(e.target.value)} placeholder="Código, nombre o especialidad" style={{ minWidth: 260 }} />
      </Field>
      <Field label="Tipo">
        <Select value={type} onChange={e => setParam('type', e.target.value)} placeholder="Todos" options={TYPES} />
      </Field>
      <Field label="Vigencia">
        <Select value={active} onChange={e => setParam('active', e.target.value)} placeholder="Todas" options={[['1', 'Vigentes'], ['0', 'No vigentes']]} />
      </Field>
      {(q || type || active) && <Button variant="ghost" onClick={() => { setText(''); setParams(org.q, { replace: true }); }}>Limpiar filtros</Button>}
      <span style={{ flex: 1 }} />
      {list.data && <span className="muted small" aria-live="polite">{list.data.length} prestaciones</span>}
    </form>
    {org.ready && <Async q={list}>{rows => <Table cols={cols} rows={rows} empty={q ? `Sin resultados para "${q}"` : 'No hay prestaciones registradas'} />}</Async>}

    <Modal open={!!edit} wide title={edit?.id ? `Editar prestación ${edit.code}` : 'Nueva prestación'} onClose={() => setEdit(null)} onSubmit={submit}>
      {edit && <div className="form-grid">
        <Field label="Código" name="code" required maxLength={20} defaultValue={edit.code || ''} autoFocus style={{ textTransform: 'uppercase' }} hint="Único en la organización, p. ej. CON-001" />
        <Field label="Nombre" name="name" required defaultValue={edit.name || ''} />
        <Field label="Tipo"><Select name="type" required defaultValue={edit.type || 'consulta'} options={TYPES} /></Field>
        <Field label="Especialidad">
          <input name="specialty" list="org-specialties" defaultValue={edit.specialty || ''} />
          <datalist id="org-specialties">{specialtyNames.map(n => <option key={n} value={n} />)}</datalist>
        </Field>
        <Field label="Duración (minutos)" name="duration_min" type="number" min={1} max={600} step={1} required defaultValue={edit.duration_min ?? 30} />
        <Field label="Precio (Bs)" name="price_bob" type="number" min={0} step="0.01" required defaultValue={edit.price_bob ?? ''} inputMode="decimal" />
        <div className="full row" style={{ gap: 24 }}>
          <Check label="Requiere consentimiento informado" name="requires_consent" defaultChecked={!!edit.requires_consent} />
          <Check label="Vigente" name="active" defaultChecked={edit.id ? !!edit.active : true} />
        </div>
      </div>}
    </Modal>
  </>;
}
