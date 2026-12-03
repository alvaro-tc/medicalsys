// RF-26: agenda por día (columnas por profesional) o por semana
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Alert, Async, Button, Empty, Field, Loading, PageHeader, Select, useApi } from '../../components/ui.jsx';
import { qs } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { addDays, fmt } from '../../lib/format.js';
import { ABS_KINDS, STATUS, StatusBadge, activeOn, hhmm, longDate, mins, mondayOf, shortDay } from './common.jsx';
import { AppointmentDetail, NewAppointment } from './ApptModals.jsx';

const PX = 1.5; // píxeles por minuto
const kindLabel = k => ABS_KINDS.find(x => x[0] === k)?.[1] || k;

export function AgendaPage() {
  const meta = useApi('/api/agenda/meta');
  return <Async q={meta}>{m => <Calendar meta={m} />}</Async>;
}

function Calendar({ meta }) {
  const { can } = useAuth();
  const [sp, setSp] = useSearchParams();
  const date = sp.get('date') || meta.today, view = sp.get('view') === 'week' ? 'week' : 'day';
  const branch = sp.get('branch') || '', prof = sp.get('prof') || '';
  const setParam = patch => setSp(p => { const n = new URLSearchParams(p); for (const [k, v] of Object.entries(patch)) v ? n.set(k, v) : n.delete(k); return n; }, { replace: true });

  const [detail, setDetail] = useState(null);
  const [create, setCreate] = useState(null);
  // ?new=1&patient=ID abre el modal con el paciente precargado
  useEffect(() => {
    if (sp.get('new') === '1') { setCreate({ patient_id: sp.get('patient') || null, date }); setParam({ new: null, patient: null }); }
  }, []); // eslint-disable-line

  const from = view === 'week' ? mondayOf(date) : date, to = view === 'week' ? addDays(from, 6) : date;
  const appts = useApi(`/api/appointments${qs({ from, to, branch_id: branch, professional_id: prof })}`);
  const scheds = useApi('/api/schedules');
  const abs = useApi(`/api/absences${qs({ from, to })}`);
  const reload = d => { if (d && d !== date) setParam({ date: d }); else appts.reload(); };

  const step = view === 'week' ? 7 : 1;
  const counts = useMemo(() => {
    const c = {}; for (const a of appts.data || []) c[a.status] = (c[a.status] || 0) + 1; return c;
  }, [appts.data]);

  return <>
    <PageHeader title="Agenda" subtitle={meta.own_only ? 'Mis citas' : 'Citas de todos los profesionales'}>
      {can('agenda.write') && <Button variant="primary" icon="plus" onClick={() => setCreate({ date: date < meta.today ? meta.today : date, professional_id: prof || undefined, branch_id: branch || undefined })}>Agendar cita</Button>}
    </PageHeader>
    <div className="ag-toolbar">
      <div className="ag-nav">
        <Button icon="left" aria-label={view === 'week' ? 'Semana anterior' : 'Día anterior'} onClick={() => setParam({ date: addDays(date, -step) })} />
        <Button onClick={() => setParam({ date: meta.today })}>Hoy</Button>
        <Button icon="chevron" aria-label={view === 'week' ? 'Semana siguiente' : 'Día siguiente'} onClick={() => setParam({ date: addDays(date, step) })} />
      </div>
      <Field label="Fecha"><input type="date" value={date} onChange={e => e.target.value && setParam({ date: e.target.value })} /></Field>
      <div className="field"><span>Vista</span><div className="ag-seg" role="group" aria-label="Vista">
        <button type="button" aria-pressed={view === 'day'} onClick={() => setParam({ view: null })}>Día</button>
        <button type="button" aria-pressed={view === 'week'} onClick={() => setParam({ view: 'week' })}>Semana</button>
      </div></div>
      <Field label="Sucursal"><Select value={branch} onChange={e => setParam({ branch: e.target.value })} placeholder="Todas" options={meta.branches} /></Field>
      {!meta.own_only && <Field label="Profesional"><Select value={prof} onChange={e => setParam({ prof: e.target.value })} placeholder="Todos"
        options={meta.professionals.map(p => ({ id: p.id, name: p.full_name }))} /></Field>}
    </div>
    <div className="row" style={{ marginBottom: 10 }}>
      <span className="ag-title">{view === 'week' ? `Semana del ${fmt.date(from)} al ${fmt.date(to)}` : longDate(date)}</span>
      <span style={{ flex: 1 }} />
      <div className="ag-legend" aria-label="Resumen por estado">
        {Object.keys(STATUS).filter(s => counts[s]).map(s => <span key={s} className="row" style={{ gap: 4 }}><StatusBadge status={s} /><b className="mono small">{counts[s]}</b></span>)}
      </div>
    </div>
    {appts.error ? <Alert tone="danger">{appts.error.message}</Alert> : appts.loading && !appts.data ? <Loading /> :
      view === 'day'
        ? <DayView meta={meta} date={date} branch={branch} prof={prof} appts={appts.data || []} scheds={scheds.data || []} abs={abs.data || []}
          onOpen={setDetail} onBook={can('agenda.write') ? p => setCreate(p) : null} />
        : <WeekView meta={meta} from={from} appts={appts.data || []} abs={abs.data || []} prof={prof} onOpen={setDetail} onDay={d => setParam({ date: d, view: null })} />}
    {create && <NewAppointment meta={meta} preset={create} onClose={() => setCreate(null)} onSaved={(id, d) => reload(d)} />}
    {detail && <AppointmentDetail id={detail} meta={meta} onClose={() => setDetail(null)} onChanged={reload} />}
  </>;
}

function ApptCard({ a, style, onOpen, compact }) {
  return <button type="button" className={`ag-appt st-${a.status}`} style={style} onClick={() => onOpen(a.id)}
    title={`${fmt.time(a.start_at)}–${fmt.time(a.end_at)} · ${a.patient_name} · ${a.service_name} · ${STATUS[a.status][0]}`}>
    <b>{fmt.time(a.start_at)} {a.patient_name}</b>
    {(!style || parseFloat(style.height) >= 40) && <span className="ag-meta">{compact ? a.professional_name : a.service_name}{a.resource_name ? ` · ${a.resource_name}` : ''}</span>}
    {(!style || parseFloat(style.height) >= 48) && <StatusBadge status={a.status} />}
  </button>;
}

const absFor = (abs, profId) => abs.filter(x => !x.resource_id && (!x.professional_id || x.professional_id === profId));

function DayView({ meta, date, branch, prof, appts, scheds, abs, onOpen, onBook }) {
  const daySch = scheds.filter(s => activeOn(s, date) && (!branch || s.branch_id === Number(branch)));
  const ids = new Set([...daySch.map(s => s.professional_id), ...appts.map(a => a.professional_id)]);
  const cols = meta.professionals.filter(p => ids.has(p.id) && (!prof || p.id === Number(prof)));
  if (!cols.length) return <div className="table-wrap"><Empty>Ningún profesional atiende este día con los filtros elegidos.</Empty></div>;

  const times = [...daySch.filter(s => ids.has(s.professional_id)).flatMap(s => [mins(s.start_time), mins(s.end_time)]),
    ...appts.flatMap(a => [mins(a.start_at.slice(11)), mins(a.end_at.slice(11))])];
  const start = Math.floor(Math.min(480, ...times) / 60) * 60, end = Math.ceil(Math.max(1080, ...times) / 60) * 60;
  const H = (end - start) * PX, y = m => (m - start) * PX;
  const now = new Date(), nowMin = now.getHours() * 60 + now.getMinutes();
  const lines = { backgroundImage: `repeating-linear-gradient(to bottom, var(--border) 0 1px, transparent 1px ${30 * PX}px)` };
  const clip = (s, e) => [Math.max(start, s.slice(0, 10) < date ? 0 : mins(s.slice(11))), Math.min(end, e.slice(0, 10) > date ? 1440 : mins(e.slice(11)))];

  return <div className="ag-scroll">
    <div className="ag-day" style={{ gridTemplateColumns: `56px repeat(${cols.length}, minmax(190px, 1fr))` }}>
      <div className="ag-head ag-corner" aria-hidden="true" />
      {cols.map(p => {
        const n = appts.filter(a => a.professional_id === p.id && !['cancelada', 'no_asistio'].includes(a.status)).length;
        return <div key={p.id} className="ag-head">{p.full_name}<small>{n} cita{n === 1 ? '' : 's'}</small></div>;
      })}
      <div className="ag-times" style={{ height: H }}>
        {Array.from({ length: (end - start) / 30 + 1 }, (_, i) => start + i * 30).map(m =>
          <span key={m} style={{ top: Math.max(8, Math.min(H - 8, y(m))), fontWeight: m % 60 ? 400 : 700 }}>{hhmm(m)}</span>)}
      </div>
      {cols.map(p => {
        const list = appts.filter(a => a.professional_id === p.id).sort((a, b) => a.start_at.localeCompare(b.start_at));
        const lanes = [], lane = {};
        for (const a of list) { let i = lanes.findIndex(e => e <= a.start_at); if (i < 0) { i = lanes.length; lanes.push(''); } lanes[i] = a.end_at; lane[a.id] = i; }
        const nl = Math.max(1, lanes.length);
        return <div key={p.id} className="ag-col" style={{ height: H }}>
          {daySch.filter(s => s.professional_id === p.id).map(s => {
            const top = y(mins(s.start_time)), h = (mins(s.end_time) - mins(s.start_time)) * PX;
            return <div key={s.id} className={`ag-work${onBook ? ' can-book' : ''}`} style={{ top, height: h }}
              title={onBook ? `${s.start_time}–${s.end_time} · ${s.branch_name} · clic para agendar` : `${s.start_time}–${s.end_time} · ${s.branch_name}`}
              onClick={onBook ? e => {
                const m = mins(s.start_time) + Math.floor(e.nativeEvent.offsetY / PX / s.slot_minutes) * s.slot_minutes;
                onBook({ professional_id: p.id, branch_id: s.branch_id, date, start_at: `${date} ${hhmm(m)}` });
              } : undefined} />;
          })}
          <div className="ag-lines" style={lines} />
          {absFor(abs, p.id).map(x => { const [s, e] = clip(x.start_at, x.end_at); return e > s &&
            <div key={x.id} className="ag-off" style={{ top: y(s), height: (e - s) * PX }}>{kindLabel(x.kind)}{x.note ? ` · ${x.note}` : ''}</div>; })}
          {date === meta.today && nowMin >= start && nowMin <= end && <div className="ag-now" style={{ top: y(nowMin) }} aria-label="Hora actual" />}
          {list.map(a => {
            const s = mins(a.start_at.slice(11)), e = mins(a.end_at.slice(11));
            return <ApptCard key={a.id} a={a} onOpen={onOpen}
              style={{ top: y(s), height: Math.max(26, (e - s) * PX - 2), left: `${(lane[a.id] * 100) / nl}%`, width: `calc(${100 / nl}% - 6px)` }} />;
          })}
        </div>;
      })}
    </div>
  </div>;
}

function WeekView({ meta, from, appts, abs, prof, onOpen, onDay }) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  return <div className="ag-scroll">
    <div className="ag-week">
      {days.map(d => <div key={d} className={`ag-head${d === meta.today ? ' is-today' : ''}`} role="button" tabIndex={0}
        onClick={() => onDay(d)} onKeyDown={e => e.key === 'Enter' && onDay(d)} aria-label={`Ver día ${longDate(d)}`}>
        {shortDay(d)}<small>{appts.filter(a => a.start_at.startsWith(d) && !['cancelada', 'no_asistio'].includes(a.status)).length} citas</small>
      </div>)}
      {days.map(d => {
        const list = appts.filter(a => a.start_at.startsWith(d));
        const off = abs.filter(x => !x.resource_id && x.start_at.slice(0, 10) <= d && x.end_at.slice(0, 10) >= d && (!x.professional_id || !prof || x.professional_id === Number(prof))
          && (!x.professional_id || meta.professionals.some(p => p.id === x.professional_id)));
        return <div key={d} className="ag-wcol">
          {off.map(x => <div key={x.id} className="ag-off">{kindLabel(x.kind)}{x.professional_name ? ` · ${x.professional_name}` : ' · Toda la organización'}</div>)}
          {list.map(a => <ApptCard key={a.id} a={a} onOpen={onOpen} compact />)}
          {!list.length && !off.length && <span className="muted small" style={{ textAlign: 'center', paddingTop: 12 }}>Sin citas</span>}
        </div>;
      })}
    </div>
  </div>;
}
