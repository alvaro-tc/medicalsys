// RF-59..62: bitácora con filtros, resumen del periodo, detalle, verificación de integridad y exportación CSV.
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../lib/auth.jsx';
import { api, qs, download } from '../../lib/api.js';
import { fmt } from '../../lib/format.js';
import { useApi, Async, Table, Modal, Badge, Alert, Button, Card, PageHeader, Field, Select, Empty, Icon, toast } from '../../components/ui.jsx';

const FILTERS = ['from', 'to', 'user', 'patient', 'area', 'action', 'result', 'q'];
const RESULT = { ok: ['ok', 'Correcto'], denied: ['warn', 'Denegado'], error: ['danger', 'Error'] };
const SEVERITY = { info: ['muted', 'Info'], warning: ['warn', 'Advertencia'], critical: ['danger', 'Crítico'] };
const tag = (map, v) => { const [tone, label] = map[v] || ['muted', v]; return <Badge tone={tone}>{label}</Badge>; };

function prettyDetail(d) {
  if (!d) return '—';
  try { return JSON.stringify(JSON.parse(d), null, 2); } catch { return d; }
}

function AuditLog() {
  const { can } = useAuth();
  const navigate = useNavigate();
  const [sp, setSp] = useSearchParams();
  const filters = Object.fromEntries(FILTERS.map(k => [k, sp.get(k) || '']));
  const page = Number(sp.get('page')) || 1;
  const ev = sp.get('ev');
  const fq = qs(filters);
  const list = useApi(`/api/audit${qs({ ...filters, page, size: 25 })}`);
  const sum = useApi(`/api/audit/summary${fq}`);
  const [verify, setVerify] = useState(null);
  const [busy, setBusy] = useState(false);

  const apply = e => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    setSp(Object.fromEntries(Object.entries(f).filter(([, v]) => String(v).trim() !== '')));
  };
  const goPage = n => { const p = new URLSearchParams(sp); p.set('page', n); p.delete('ev'); setSp(p); };
  const withEv = id => { const p = new URLSearchParams(sp); p.set('ev', id); return `/audit?${p}`; };
  const closeEv = () => { const p = new URLSearchParams(sp); p.delete('ev'); navigate(`/audit${p.toString() ? '?' + p : ''}`, { replace: true }); };

  const runVerify = async () => {
    setBusy(true);
    try { setVerify(await api.post('/api/audit/verify')); }
    catch (e) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  };
  const exportCsv = () => { download(`/api/audit/export.csv${fq}`); toast('Exportación iniciada; quedará registrada en la bitácora'); setTimeout(list.reload, 1500); };

  const cols = [
    { label: 'Fecha', render: r => <span className="mono">{fmt.dt(r.ts)}</span> },
    { label: 'Usuario', render: r => r.username ? <span>{r.username}<br /><span className="muted small">{r.user_name || ''}</span></span> : <span className="muted">sistema</span> },
    { label: 'Área', key: 'area' },
    { label: 'Acción', render: r => <span style={{ wordBreak: 'break-word' }}>{r.action}</span> },
    { label: 'Paciente', render: r => r.patient_id ? (r.patient_name || `#${r.patient_id}`) : '—' },
    { label: 'Resultado', render: r => tag(RESULT, r.result) },
    { label: 'Severidad', render: r => tag(SEVERITY, r.severity) },
    { label: '', render: r => <Button size="sm" variant="ghost" icon="eye" aria-label={`Ver detalle del evento ${r.id}`} onClick={() => navigate(withEv(r.id))} /> },
  ];

  return <>
    <PageHeader title="Auditoría" subtitle="Bitácora de accesos y acciones, encadenada por hash">
      {can('audit.verify') && <Button icon="shield" onClick={runVerify} loading={busy}>{busy ? 'Verificando…' : 'Verificar integridad'}</Button>}
      {can('audit.export') && <Button variant="primary" icon="download" onClick={exportCsv}>Exportar CSV</Button>}
    </PageHeader>

    {verify && <div style={{ marginBottom: 16 }}>
      {verify.ok
        ? <Alert tone="info">Bitácora íntegra: se verificaron {verify.checked} eventos y la cadena de hashes no presenta alteraciones.</Alert>
        : <Alert tone="danger">La cadena está rota en el evento #{verify.broken_at} ({verify.reason}). Se verificaron {verify.checked} eventos correctos antes de ese punto.</Alert>}
    </div>}

    <Card title="Filtros" icon="search" style={{ marginBottom: 16 }}>
      <form className="form-grid" onSubmit={apply} key={sp.toString()}>
        <Field label="Desde" name="from" type="date" defaultValue={filters.from} />
        <Field label="Hasta" name="to" type="date" defaultValue={filters.to} />
        <Field label="Persona (usuario o nombre)" name="user" defaultValue={filters.user} />
        <Field label="Paciente (nombre, documento o ID)" name="patient" defaultValue={filters.patient} />
        <Field label="Área"><Select name="area" defaultValue={filters.area} placeholder="Todas" options={(sum.data?.areas || (filters.area ? [filters.area] : [])).map(a => [a, a])} /></Field>
        <Field label="Acción" name="action" defaultValue={filters.action} />
        <Field label="Resultado"><Select name="result" defaultValue={filters.result} placeholder="Todos" options={Object.entries(RESULT).map(([v, [, l]]) => [v, l])} /></Field>
        <Field label="Texto libre" name="q" type="search" defaultValue={filters.q} hint="Busca en detalle, acción y usuario" />
        <div className="form-actions full row">
          <Button onClick={() => setSp({})}>Limpiar</Button>
          <button type="submit" className="btn btn-primary"><Icon name="search" />Aplicar filtros</button>
        </div>
      </form>
    </Card>

    <Async q={sum}>{s => <div className="grid grid-4" style={{ marginBottom: 16 }}>
      <Card><div className="stat"><span className="muted small">Eventos en el periodo</span><b>{s.total}</b></div></Card>
      <Card><div className="stat"><span className="muted small">Eventos críticos</span><b style={{ color: s.critical ? 'var(--danger)' : undefined }}>{s.critical}</b></div></Card>
      <Card><div className="stat"><span className="muted small">Accesos denegados</span><b style={{ color: s.denied ? 'var(--accent)' : undefined }}>{s.denied}</b></div></Card>
      <Card><div className="stat"><span className="muted small">Errores</span><b style={{ color: s.errors ? 'var(--danger)' : undefined }}>{s.errors}</b></div></Card>
      <Card title="Usuarios más activos" icon="users" style={{ gridColumn: '1 / -1' }}>
        {s.top_users.length ? <div className="row">{s.top_users.map(u =>
          <button key={`${u.user_id}-${u.username}`} type="button" className="btn btn-sm" title={u.full_name || ''}
            onClick={() => { const p = new URLSearchParams(sp); p.set('user', u.username); p.delete('page'); setSp(p); }}>
            {u.username} <Badge tone="ok">{u.n}</Badge></button>)}</div> : <Empty>Sin actividad en el periodo</Empty>}
      </Card>
    </div>}</Async>

    <Async q={list}>{d => {
      const pages = Math.max(1, Math.ceil(d.total / d.size));
      return <>
        <Table cols={cols} rows={d.rows} onRow={r => withEv(r.id)} empty="No hay eventos con esos filtros" />
        <div className="row" style={{ marginTop: 12, justifyContent: 'flex-end' }}>
          <span className="muted small">{d.total} eventos · página {d.page} de {pages}</span>
          <Button size="sm" icon="left" aria-label="Página anterior" disabled={d.page <= 1} onClick={() => goPage(d.page - 1)} />
          <Button size="sm" icon="chevron" aria-label="Página siguiente" disabled={d.page >= pages} onClick={() => goPage(d.page + 1)} />
        </div>
      </>;
    }}</Async>

    {ev && <EventDetail id={ev} onClose={closeEv} />}
  </>;
}

function EventDetail({ id, onClose }) {
  const q = useApi(`/api/audit/${id}`);
  return <Modal open title={`Evento #${id}`} onClose={onClose} wide>
    <Async q={q}>{e => <dl className="kv">
      <dt>Fecha y hora</dt><dd>{fmt.dt(e.ts)} <span className="muted small mono">({e.ts})</span></dd>
      <dt>Usuario</dt><dd>{e.username ? `${e.username}${e.user_name ? ' · ' + e.user_name : ''}` : 'sistema'}{e.user_id ? <span className="muted small"> (ID {e.user_id})</span> : null}</dd>
      <dt>Organización</dt><dd>{e.org_name || '—'}{e.org_id ? <span className="muted small"> (ID {e.org_id})</span> : null}</dd>
      <dt>Paciente</dt><dd>{e.patient_id ? `${e.patient_name || ''} (ID ${e.patient_id})` : '—'}</dd>
      <dt>Área</dt><dd>{e.area}</dd>
      <dt>Acción</dt><dd style={{ wordBreak: 'break-word' }}>{e.action}</dd>
      <dt>Resultado</dt><dd>{tag(RESULT, e.result)}</dd>
      <dt>Severidad</dt><dd>{tag(SEVERITY, e.severity)}</dd>
      <dt>IP</dt><dd className="mono">{e.ip || '—'}</dd>
      <dt>Detalle</dt><dd><pre style={{ margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: '.85rem' }}>{prettyDetail(e.detail)}</pre></dd>
      <dt>Hash anterior</dt><dd className="mono small" style={{ wordBreak: 'break-all' }}>{e.prev_hash}</dd>
      <dt>Hash</dt><dd className="mono small" style={{ wordBreak: 'break-all' }}>{e.hash}</dd>
    </dl>}</Async>
  </Modal>;
}

export const routes = [{ path: '/audit', element: <AuditLog />, perm: 'audit.read' }];
export const nav = [{ group: 'Seguridad', label: 'Auditoría', path: '/audit', icon: 'activity', perm: 'audit.read', order: 90, quick: true }];
