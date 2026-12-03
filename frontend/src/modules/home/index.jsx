// RF-08: inicio con saludo, accesos rápidos y paneles según permisos.
import { Link } from 'react-router-dom';
import { useAuth } from '../../lib/auth.jsx';
import { fmt } from '../../lib/format.js';
import { useVisibleNav } from '../../layout/Shell.jsx';
import { useApi, Async, Badge, Card, Empty, Icon, Progress } from '../../components/ui.jsx';
import { HeroArt } from '../../components/Art.jsx';

const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches'; };
const APPT = { agendada: 'muted', confirmada: 'ok', en_espera: 'warn', en_atencion: 'warn', atendida: 'ok', no_asistio: 'danger' };
const label = s => s.replace(/_/g, ' ');

const More = ({ to, children }) => <Link to={to} className="btn btn-sm btn-ghost">{children}<Icon name="chevron" /></Link>;
const ListRows = ({ items, render }) => <ul className="stack" style={{ listStyle: 'none', margin: 0, padding: 0, gap: 8 }}>
  {items.map(it => <li key={it.id} className="row" style={{ justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: 8 }}>{render(it)}</li>)}
</ul>;

function Panels({ panels: p }) {
  const cards = [];
  if (p.unsigned) cards.push(<Card key="unsigned" title="Encuentros sin firmar" icon="edit" actions={p.unsigned.count > 0 && <Badge tone="warn">{p.unsigned.count} pendientes</Badge>}>
    {p.unsigned.items.length ? <ListRows items={p.unsigned.items} render={e => <>
      <Link to={`/encounters/${e.id}`}><b>{e.patient_name}</b><br /><span className="muted small">{e.reason || 'Sin motivo'} · {fmt.dt(e.started_at)}</span></Link>
      <Badge tone="warn">Abierto</Badge></>} /> : <Empty>No tienes encuentros pendientes de firma</Empty>}
  </Card>);

  if (p.studies) cards.push(<Card key="studies" title="Resultados disponibles" icon="flask" actions={<More to="/studies">Ver estudios</More>}>
    <p className="muted small" style={{ marginTop: 0 }}>Estudios informados en los últimos 7 días: <b>{p.studies.count}</b></p>
    {p.studies.items.length ? <ListRows items={p.studies.items} render={s => <>
      <Link to="/studies"><b>{s.study}</b><br /><span className="muted small">{s.patient_name} · {fmt.dt(s.result_at)}</span></Link>
      {s.priority !== 'rutina' ? <Badge tone="warn">{s.priority}</Badge> : <Badge tone="ok">Informado</Badge>}</>} /> : <Empty>Sin resultados nuevos</Empty>}
  </Card>);

  if (p.today) cards.push(<Card key="today" title={p.today.own ? 'Mis citas de hoy' : 'Citas de hoy'} icon="calendar" actions={<More to="/agenda">Agenda</More>}>
    {p.today.items.length ? <ListRows items={p.today.items} render={a => <>
      <span><b className="mono">{fmt.time(a.start_at)}</b> {a.patient_name}<br /><span className="muted small">{a.service_name}{p.today.own ? '' : ' · ' + a.professional_name}{a.modality === 'virtual' ? ' · virtual' : ''}</span></span>
      <Badge tone={APPT[a.status]}>{label(a.status)}</Badge></>} /> : <Empty>No hay citas para hoy</Empty>}
  </Card>);

  if (p.plan) cards.push(<Card key="plan" title={`Consumo del plan ${p.plan.name}`} icon="chart" actions={<More to="/organization/plan">Detalle</More>}>
    <div className="stack">{p.plan.items.map(it => { const pct = it.max ? it.used / it.max : 0; return <div key={it.key}>
      <div className="row" style={{ justifyContent: 'space-between' }}><span className="small">{it.label}</span>
        <span className="small mono">{it.used} / {it.max}{pct >= 0.9 && <> <Badge tone="warn">Cerca del límite</Badge></>}</span></div>
      <Progress value={it.used} max={it.max} />
    </div>; })}</div>
  </Card>);

  if (p.staff) cards.push(<Card key="staff" title="Cuentas del personal" icon="users" actions={<More to="/users">Usuarios</More>}>
    <div className="grid grid-2" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
      <div className="stat"><span className="muted small">Activas</span><b>{p.staff.active}</b></div>
      <div className="stat"><span className="muted small">Bloqueadas</span><b style={{ color: p.staff.locked ? 'var(--accent)' : undefined }}>{p.staff.locked}</b></div>
      <div className="stat"><span className="muted small">Con contraseña temporal</span><b style={{ color: p.staff.temp_password ? 'var(--accent)' : undefined }}>{p.staff.temp_password}</b></div>
      <div className="stat"><span className="muted small">Dadas de baja</span><b>{p.staff.inactive}</b></div>
    </div>
  </Card>);

  if (p.portal) cards.push(<Card key="portal" title="Accesos a mis datos" icon="key" actions={<More to="/portal">Mi portal</More>}>
    {p.portal.pending.length
      ? <><p className="small" style={{ marginTop: 0 }}><Badge tone="warn">{p.portal.pending.length} por confirmar</Badge> Centros que solicitaron acceso a tu información:</p>
        <ListRows items={p.portal.pending} render={a => <>
          <span><b>{a.org_name}</b><br /><span className="muted small">{a.reason || 'Sin motivo'} · {fmt.dt(a.created_at)}</span></span>
          <Link to="/portal" className="btn btn-sm btn-accent">Revisar</Link></>} /></>
      : <Empty>No tienes solicitudes pendientes</Empty>}
    <p className="muted small" style={{ marginBottom: 0 }}>Accesos activos: {p.portal.active}</p>
  </Card>);

  if (!cards.length) return <Card><Empty>Por ahora no hay paneles para tu rol. Usa el menú para ir a tus secciones.</Empty></Card>;
  return <div className="grid grid-2">{cards}</div>;
}

function Home() {
  const { me } = useAuth();
  const quick = useVisibleNav().filter(n => n.quick && n.path !== '/');
  const q = useApi('/api/home');
  const today = new Date().toLocaleDateString('es-BO', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return <>
    <section className="hero"><div>
      <p className="small" style={{ margin: '0 0 6px', textTransform: 'capitalize' }}>{today} · {me.org_name}</p>
      <h1>{greeting()}, {me.full_name}</h1>
      <div className="row" style={{ marginTop: 12 }}>{me.roles.map(r => <Badge key={r.id} tone="ok">{r.name}</Badge>)}</div>
    </div><HeroArt /></section>

    {quick.length > 0 && <Card title="Accesos rápidos" icon="list" style={{ marginBottom: 18 }}>
      <div className="quick-grid">{quick.map(n => <Link key={n.path} to={n.path} className="quick"><span className="ic"><Icon name={n.icon} /></span>{n.label}</Link>)}</div>
    </Card>}

    <Async q={q}>{d => <Panels panels={d.panels} />}</Async>
  </>;
}

export const routes = [{ path: '/', element: <Home /> }];
export const nav = [{ group: '', label: 'Inicio', path: '/', icon: 'home', order: 0 }];
