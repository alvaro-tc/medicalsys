// RF-30 horarios · RF-31 ausencias y bloqueos · RF-32 recursos físicos
import { useState } from 'react';
import { Async, Badge, Button, Card, Check, Field, Modal, PageHeader, Select, Table, Tabs, attempt, toast, useApi, useConfirm } from '../../components/ui.jsx';
import { api, qs } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { fmt } from '../../lib/format.js';
import { ABS_KINDS, WEEKDAYS } from './common.jsx';

const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
const validity = (s, today) => s.valid_to && s.valid_to < today ? <Badge tone="muted">Vencido</Badge>
  : s.valid_from > today ? <Badge tone="warn">Desde {fmt.date(s.valid_from)}</Badge> : <Badge tone="ok">Vigente</Badge>;

// ───────── Horarios ─────────
function ScheduleForm({ meta, row, onClose, onSaved }) {
  const save = async d => {
    const body = { ...d, weekday: row ? Number(d.weekday) : undefined };
    if (!row && !d.weekdays?.length) { toast('Seleccione al menos un día', 'error'); return false; }
    const r = await attempt(row ? api.put(`/api/schedules/${row.id}`, body) : api.post('/api/schedules', body), row ? 'Horario actualizado' : 'Horario creado');
    if (!r) return false;
    onSaved();
  };
  return <Modal open title={row ? 'Editar horario' : 'Nuevo horario de atención'} onClose={onClose} onSubmit={save}>
    <div className="form-grid">
      <Field label="Profesional"><Select name="professional_id" defaultValue={row?.professional_id} required placeholder="Seleccione…"
        options={meta.professionals.filter(p => p.active || p.id === row?.professional_id).map(p => ({ id: p.id, name: p.full_name }))} /></Field>
      <Field label="Sucursal"><Select name="branch_id" defaultValue={row?.branch_id ?? meta.branches.find(b => b.is_main)?.id} required options={meta.branches} /></Field>
      {row ? <Field label="Día"><Select name="weekday" defaultValue={row.weekday} options={DAY_ORDER.map(d => [d, WEEKDAYS[d]])} /></Field>
        : <fieldset className="full"><legend>Días</legend><div className="row">
          {DAY_ORDER.map(d => <Check key={d} name="weekdays[]" value={d} label={WEEKDAYS[d]} defaultChecked={d >= 1 && d <= 5} />)}</div></fieldset>}
      <Field label="Hora de inicio" name="start_time" type="time" required defaultValue={row?.start_time ?? '08:00'} />
      <Field label="Hora de fin" name="end_time" type="time" required defaultValue={row?.end_time ?? '12:00'} />
      <Field label="Duración de la cita (min)" name="slot_minutes" type="number" min="5" max="480" step="5" required defaultValue={row?.slot_minutes ?? 30} />
      <Field label="Cupos por franja" name="capacity" type="number" min="1" max="50" required defaultValue={row?.capacity ?? 1} />
      <Field label="Vigente desde" name="valid_from" type="date" required defaultValue={row?.valid_from ?? meta.today} />
      <Field label="Vigente hasta" hint="Vacío = indefinido" name="valid_to" type="date" defaultValue={row?.valid_to ?? ''} />
    </div>
  </Modal>;
}

function SchedulesTab({ meta }) {
  const [prof, setProf] = useState('');
  const q = useApi(`/api/schedules${qs({ professional_id: prof })}`);
  const [edit, setEdit] = useState(null);
  const confirm = useConfirm();
  const del = async s => {
    if (!await confirm({ title: 'Eliminar horario', danger: true, submitLabel: 'Eliminar', message: `${s.professional_name}: ${WEEKDAYS[s.weekday]} ${s.start_time}–${s.end_time}. Las citas ya agendadas no se modifican.` })) return;
    if (await attempt(api.del(`/api/schedules/${s.id}`), 'Horario eliminado')) q.reload();
  };
  return <div className="stack">
    <div className="row" style={{ alignItems: 'flex-end' }}>
      <Field label="Profesional"><Select value={prof} onChange={e => setProf(e.target.value)} placeholder="Todos" options={meta.professionals.map(p => ({ id: p.id, name: p.full_name }))} /></Field>
      <span style={{ flex: 1 }} />
      <Button variant="primary" icon="plus" onClick={() => setEdit({})}>Nuevo horario</Button>
    </div>
    <Async q={q}>{rows => <Table rows={rows} empty="Sin horarios configurados" cols={[
      { label: 'Profesional', key: 'professional_name' },
      { label: 'Sucursal', key: 'branch_name' },
      { label: 'Día', render: s => WEEKDAYS[s.weekday] },
      { label: 'Horario', render: s => <span className="mono">{s.start_time}–{s.end_time}</span> },
      { label: 'Duración', render: s => `${s.slot_minutes} min` },
      { label: 'Cupos', key: 'capacity', className: 'mono' },
      { label: 'Vigencia', render: s => <div className="row">{validity(s, meta.today)}<span className="muted small">{fmt.date(s.valid_from)} – {s.valid_to ? fmt.date(s.valid_to) : 'indefinido'}</span></div> },
      { label: '', className: 'actions', render: s => <>
        <Button variant="ghost" icon="edit" aria-label="Editar horario" onClick={() => setEdit(s)} />
        <Button variant="ghost" icon="trash" aria-label="Eliminar horario" onClick={() => del(s)} /></> },
    ]} />}</Async>
    {edit && <ScheduleForm meta={meta} row={edit.id ? edit : null} onClose={() => setEdit(null)} onSaved={q.reload} />}
  </div>;
}

// ───────── Ausencias y bloqueos ─────────
function AbsenceForm({ meta, row, onClose, onSaved }) {
  const [scope, setScope] = useState(row ? (row.professional_id ? 'profesional' : row.resource_id ? 'recurso' : 'organizacion') : 'profesional');
  const save = async d => {
    const r = await attempt(row ? api.put(`/api/absences/${row.id}`, { ...d, scope }) : api.post('/api/absences', { ...d, scope }), row ? 'Bloqueo actualizado' : 'Bloqueo registrado');
    if (!r) return false;
    if (r.affected) toast(`Atención: hay ${r.affected} cita(s) activas en ese período. Reprográmelas desde la agenda.`, 'error');
    onSaved();
  };
  const dt = v => v ? v.replace(' ', 'T') : '';
  return <Modal open title={row ? 'Editar ausencia o bloqueo' : 'Nueva ausencia o bloqueo'} onClose={onClose} onSubmit={save}>
    <div className="form-grid">
      <Field label="Aplica a"><Select value={scope} onChange={e => setScope(e.target.value)}
        options={[['profesional', 'Un profesional'], ['recurso', 'Un recurso'], ['organizacion', 'Toda la organización']]} /></Field>
      {scope === 'profesional' && <Field label="Profesional"><Select name="professional_id" required defaultValue={row?.professional_id} placeholder="Seleccione…"
        options={meta.professionals.map(p => ({ id: p.id, name: p.full_name }))} /></Field>}
      {scope === 'recurso' && <Field label="Recurso"><Select name="resource_id" required defaultValue={row?.resource_id} placeholder="Seleccione…"
        options={meta.resources.map(r => ({ id: r.id, name: r.name }))} /></Field>}
      <Field label="Tipo"><Select name="kind" defaultValue={row?.kind ?? (scope === 'recurso' ? 'mantenimiento' : 'vacaciones')} options={ABS_KINDS} /></Field>
      <Field label="Desde" name="start_at" type="datetime-local" required defaultValue={dt(row?.start_at) || `${meta.today}T00:00`} />
      <Field label="Hasta" name="end_at" type="datetime-local" required defaultValue={dt(row?.end_at) || `${meta.today}T23:59`} />
      <Field full label="Nota" name="note" defaultValue={row?.note ?? ''} />
    </div>
  </Modal>;
}

function AbsencesTab({ meta }) {
  const q = useApi('/api/absences');
  const [edit, setEdit] = useState(null);
  const confirm = useConfirm();
  const del = async x => {
    if (!await confirm({ title: 'Eliminar bloqueo', danger: true, submitLabel: 'Eliminar', message: `${ABS_KINDS.find(k => k[0] === x.kind)?.[1]} del ${fmt.dt(x.start_at)} al ${fmt.dt(x.end_at)}` })) return;
    if (await attempt(api.del(`/api/absences/${x.id}`), 'Bloqueo eliminado')) q.reload();
  };
  const now = meta.now;
  return <div className="stack">
    <div className="row"><span className="muted small" style={{ flex: 1 }}>Durante una ausencia o bloqueo no se ofrecen franjas ni se pueden agendar citas.</span>
      <Button variant="primary" icon="plus" onClick={() => setEdit({})}>Nueva ausencia o bloqueo</Button></div>
    <Async q={q}>{rows => <Table rows={rows} empty="Sin ausencias ni bloqueos" cols={[
      { label: 'Tipo', render: x => ABS_KINDS.find(k => k[0] === x.kind)?.[1] },
      { label: 'Aplica a', render: x => x.professional_name || (x.resource_name ? `Recurso: ${x.resource_name}` : <b>Toda la organización</b>) },
      { label: 'Desde', render: x => fmt.dt(x.start_at) },
      { label: 'Hasta', render: x => fmt.dt(x.end_at) },
      { label: 'Estado', render: x => x.end_at < now ? <Badge>Finalizado</Badge> : x.start_at <= now ? <Badge tone="warn">En curso</Badge> : <Badge tone="ok">Programado</Badge> },
      { label: 'Nota', render: x => x.note || '—' },
      { label: '', className: 'actions', render: x => <>
        <Button variant="ghost" icon="edit" aria-label="Editar bloqueo" onClick={() => setEdit(x)} />
        <Button variant="ghost" icon="trash" aria-label="Eliminar bloqueo" onClick={() => del(x)} /></> },
    ]} />}</Async>
    {edit && <AbsenceForm meta={meta} row={edit.id ? edit : null} onClose={() => setEdit(null)} onSaved={q.reload} />}
  </div>;
}

export function SchedulesPage() {
  const meta = useApi('/api/agenda/meta');
  return <>
    <PageHeader title="Horarios y bloqueos" subtitle="Horarios de atención por profesional, ausencias, feriados y mantenimiento" />
    <Async q={meta}>{m => <Card><Tabs tabs={[
      { id: 'h', label: 'Horarios de atención', content: <SchedulesTab meta={m} /> },
      { id: 'a', label: 'Ausencias y bloqueos', content: <AbsencesTab meta={m} /> },
    ]} /></Card>}</Async>
  </>;
}

// ───────── Recursos físicos ─────────
function ResourceForm({ meta, row, onClose, onSaved }) {
  const [ster, setSter] = useState(!!row?.requires_sterilization);
  const save = async d => {
    const r = await attempt(row ? api.put(`/api/resources/${row.id}`, d) : api.post('/api/resources', d), row ? 'Recurso actualizado' : 'Recurso creado');
    if (!r) return false;
    onSaved();
  };
  return <Modal open title={row ? 'Editar recurso' : 'Nuevo recurso'} onClose={onClose} onSubmit={save}>
    <div className="form-grid">
      <Field full label="Nombre" name="name" required defaultValue={row?.name ?? ''} />
      <Field label="Tipo"><Select name="kind" defaultValue={row?.kind ?? 'consultorio'} options={[['consultorio', 'Consultorio'], ['equipo', 'Equipo']]} /></Field>
      <Field label="Sucursal"><Select name="branch_id" defaultValue={row?.branch_id ?? meta.branches.find(b => b.is_main)?.id} required options={meta.branches} /></Field>
      <div className="full"><Check name="requires_sterilization" label="Requiere esterilización entre usos" checked={ster} onChange={e => setSter(e.target.checked)} /></div>
      {ster && <Field label="Minutos de esterilización" name="sterilization_min" type="number" min="1" max="600" required defaultValue={row?.sterilization_min || 15} />}
    </div>
  </Modal>;
}

export function ResourcesPage() {
  const meta = useApi('/api/agenda/meta');
  const q = useApi('/api/resources');
  const [edit, setEdit] = useState(null);
  const { can } = useAuth();
  const toggle = async r => { if (await attempt(api.patch(`/api/resources/${r.id}/active`, { active: !r.active }), r.active ? 'Recurso desactivado' : 'Recurso activado')) q.reload(); };
  return <>
    <PageHeader title="Recursos físicos" subtitle="Consultorios y equipos que se reservan con las citas">
      {can('resources.manage') && <Button variant="primary" icon="plus" onClick={() => setEdit({})} disabled={!meta.data}>Nuevo recurso</Button>}
    </PageHeader>
    <Async q={q}>{rows => <Table rows={rows} empty="Sin recursos registrados" cols={[
      { label: 'Nombre', render: r => <b>{r.name}</b> },
      { label: 'Tipo', render: r => r.kind === 'equipo' ? 'Equipo' : 'Consultorio' },
      { label: 'Sucursal', key: 'branch_name' },
      { label: 'Esterilización', render: r => r.requires_sterilization ? <Badge tone="warn">{r.sterilization_min} min entre usos</Badge> : <span className="muted">No requiere</span> },
      { label: 'Estado', render: r => r.active ? <Badge tone="ok">Activo</Badge> : <Badge>Inactivo</Badge> },
      { label: '', className: 'actions', render: r => <>
        <Button variant="ghost" icon="edit" aria-label={`Editar ${r.name}`} onClick={() => setEdit(r)} disabled={!meta.data} />
        <Button size="sm" variant={r.active ? 'danger' : undefined} onClick={() => toggle(r)}>{r.active ? 'Desactivar' : 'Activar'}</Button></> },
    ]} />}</Async>
    {edit && meta.data && <ResourceForm meta={meta.data} row={edit.id ? edit : null} onClose={() => setEdit(null)} onSaved={() => { q.reload(); meta.reload(); }} />}
  </>;
}
