// RF-13 plan, suscripción y consumo · Administración de plataforma (organizaciones, suscripciones y planes)
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { fmt } from '../../lib/format.js';
import { useApi, Async, Table, Modal, useConfirm, Tabs, Field, Select, Badge, Alert, Button, Card, PageHeader, attempt, toast } from '../../components/ui.jsx';
import { UsageRow, pctOf, tzOptions, SubBadge, untilText } from './shared.jsx';

const num = n => Number(n || 0).toLocaleString('es-BO');
const today = () => new Date().toISOString().slice(0, 10);

export function Plan() {
  const q = useApi('/api/plan');
  return <>
    <PageHeader title="Suscripción y consumo" subtitle="Plan contratado, vigencia de la suscripción y uso de cada límite." />
    <Async q={q}>{d => {
      const high = d.usage.filter(u => pctOf(u.used, u.max) >= 75);
      return <div className="stack">
        {high.length > 0 && <Alert tone={high.some(u => pctOf(u.used, u.max) >= 90) ? 'danger' : 'warn'}>
          Consumo alto en: {high.map(u => u.label.toLowerCase()).join(', ')}. Contacte al administrador de la plataforma si necesita ampliar su plan.
        </Alert>}
        {!d.subscription.active && <Alert tone="danger">La suscripción está {d.subscription.status}: el personal de la organización no puede usar el sistema. Contacte con el administrador de la plataforma para renovarla.</Alert>}
        <div className="grid grid-2" style={{ alignItems: 'start' }}>
          <Card title={`Plan ${d.plan.name}`} icon="briefcase" actions={<SubBadge s={d.subscription} />}>
            <dl className="kv">
              <dt>Organización</dt><dd>{d.org.trade_name}</dd>
              <dt>Suscripción</dt><dd><SubBadge s={d.subscription} /> <span className="muted small">{untilText(d.subscription)}</span></dd>
              <dt>Usuarios</dt><dd className="mono">{num(d.plan.max_users)}</dd>
              <dt>Sucursales</dt><dd className="mono">{num(d.plan.max_branches)}</dd>
              <dt>Almacenamiento</dt><dd className="mono">{num(d.plan.max_storage_mb)} MB</dd>
            </dl>
          </Card>
          <Card title="Consumo actual" icon="chart">
            <div className="stack">{d.usage.map(u => <UsageRow key={u.key} u={u} />)}</div>
          </Card>
        </div>
      </div>;
    }}</Async>
  </>;
}

const usageOf = (o, key) => o.usage.find(u => u.key === key);

function Orgs({ plans }) {
  const q = useApi('/api/platform/orgs');
  const tz = useApi('/api/timezones');
  const confirm = useConfirm();
  const [creating, setCreating] = useState(false);
  const [planFor, setPlanFor] = useState(null);

  const toggle = async o => {
    if (o.org.active && !await confirm({ title: 'Cancelar suscripción', danger: true, submitLabel: 'Cancelar suscripción',
      message: `Se cerrarán las sesiones abiertas de "${o.org.trade_name}" y nadie de la organización podrá usar el sistema; verán un aviso de plan inactivo. ¿Continuar?` })) return;
    if (await attempt(api.patch(`/api/platform/orgs/${o.org.id}`, { active: !o.org.active }), o.org.active ? 'Suscripción cancelada' : 'Suscripción reactivada')) q.reload();
  };
  const create = async d => { await api.post('/api/platform/orgs', d); toast('Organización creada con su casa matriz'); q.reload(); };
  const changePlan = async d => { await api.put(`/api/platform/orgs/${planFor.org.id}/plan`, d); toast('Suscripción actualizada'); q.reload(); };

  const cols = [
    { label: 'Organización', render: o => <div><b>{o.org.trade_name}</b><div className="muted small">{o.org.legal_name}</div></div> },
    { label: 'Plan', render: o => <Badge tone="ok">{o.plan.name}</Badge> },
    ...['users', 'branches', 'storage'].map(k => ({
      label: { users: 'Usuarios', branches: 'Sucursales', storage: 'Almac. (MB)' }[k],
      render: o => <UsageRow compact u={usageOf(o, k)} />,
    })),
    { label: 'Suscripción', render: o => <div><SubBadge s={o.subscription} /><div className="muted small">{untilText(o.subscription)}</div></div> },
    { label: 'Acciones', className: 'actions', render: o => <div className="row" style={{ justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
      <Link className="btn btn-sm btn-ghost" to={`/organization?org_id=${o.org.id}`}>Datos</Link>
      <Button size="sm" onClick={() => setPlanFor(o)}>Plan y vigencia</Button>
      <Button size="sm" variant={o.org.active ? 'danger' : undefined} onClick={() => toggle(o)}>{o.org.active ? 'Cancelar' : 'Reactivar'}</Button>
    </div> },
  ];

  return <>
    <div className="row" style={{ marginBottom: 12 }}>
      <span className="muted small">{q.data ? `${q.data.length} organizaciones` : ''}</span>
      <span style={{ flex: 1 }} />
      <Button variant="primary" icon="plus" onClick={() => setCreating(true)}>Nueva organización</Button>
    </div>
    <Async q={q}>{rows => <Table cols={cols} rows={rows} rowKey={o => o.org.id} empty="No hay organizaciones" />}</Async>

    <Modal open={creating} wide title="Nueva organización" submitLabel="Crear organización" onClose={() => setCreating(false)} onSubmit={create}>
      <div className="form-grid">
        <Field label="Razón social" name="legal_name" required autoFocus />
        <Field label="Nombre comercial" name="trade_name" required />
        <Field label="Correo de contacto" name="email" type="email" />
        <Field label="Zona horaria"><Select name="timezone" required defaultValue="America/La_Paz" options={tzOptions(tz.data)} /></Field>
        <Field label="Plan"><Select name="plan_id" required placeholder="Seleccione…" options={plans.map(p => [p.id, p.name])} /></Field>
        <Field label="Suscripción vigente hasta" name="plan_until" type="date" min={today()} hint="Vacío: un año desde hoy" />
      </div>
      <fieldset style={{ marginTop: 16 }}>
        <legend>Casa matriz</legend>
        <div className="form-grid">
          <Field label="Nombre de la sucursal" name="branch_name" required defaultValue="Casa matriz" />
          <Field label="Teléfono" name="branch_phone" type="tel" />
          <Field label="Dirección" name="branch_address" full />
        </div>
      </fieldset>
    </Modal>

    <Modal open={!!planFor} title={`Plan y vigencia · ${planFor?.org.trade_name || ''}`} onClose={() => setPlanFor(null)} onSubmit={changePlan}>
      {planFor && <div className="stack">
        <Field label="Plan"><Select name="plan_id" required defaultValue={planFor.plan.id} options={plans.map(p =>
          [p.id, `${p.name} · ${fmt.bob(p.price_bob)}/mes · ${num(p.max_users)} usuarios · ${num(p.max_branches)} sucursales · ${num(p.max_storage_mb)} MB`])} /></Field>
        <Field label="Suscripción vigente hasta" name="plan_until" type="date" min={today()} defaultValue={planFor.subscription.until && planFor.subscription.until >= today() ? planFor.subscription.until : ''}
          hint="Renovar: indique la nueva fecha de fin. Vacío: conserva la actual." />
        <p className="muted small">No se permite bajar a un plan cuyos límites de usuarios, sucursales o almacenamiento estén por debajo del consumo actual.</p>
        <div className="stack">{planFor.usage.map(u => <UsageRow key={u.key} u={u} />)}</div>
      </div>}
    </Modal>
  </>;
}

function Plans({ plans, reload }) {
  const [editing, setEditing] = useState(null);   // {} = nuevo
  const save = async d => {
    if (editing.id) await api.put(`/api/platform/plans/${editing.id}`, d); else await api.post('/api/platform/plans', d);
    toast(editing.id ? 'Plan actualizado' : 'Plan creado'); reload();
  };
  const cols = [
    { label: 'Plan', render: p => <b>{p.name}</b> },
    { label: 'Usuarios', render: p => num(p.max_users), className: 'mono' },
    { label: 'Sucursales', render: p => num(p.max_branches), className: 'mono' },
    { label: 'Almacenamiento', render: p => `${num(p.max_storage_mb)} MB`, className: 'mono' },
    { label: 'Precio mensual', render: p => fmt.bob(p.price_bob), className: 'mono' },
    { label: 'Organizaciones', render: p => num(p.orgs), className: 'mono' },
    { label: 'Acciones', className: 'actions', render: p => <Button size="sm" onClick={() => setEditing(p)}>Editar</Button> },
  ];
  return <>
    <div className="row" style={{ marginBottom: 12 }}>
      <span className="muted small">{plans.length} planes</span>
      <span style={{ flex: 1 }} />
      <Button variant="primary" icon="plus" onClick={() => setEditing({})}>Nuevo plan</Button>
    </div>
    <Table cols={cols} rows={plans} empty="No hay planes" />
    <Modal open={!!editing} title={editing?.id ? `Editar plan · ${editing.name}` : 'Nuevo plan'} onClose={() => setEditing(null)} onSubmit={save}>
      {editing && <div className="form-grid">
        <Field label="Nombre" name="name" required autoFocus defaultValue={editing.name} />
        <Field label="Usuarios" name="max_users" type="number" min="1" required defaultValue={editing.max_users} />
        <Field label="Sucursales" name="max_branches" type="number" min="1" required defaultValue={editing.max_branches} />
        <Field label="Almacenamiento (MB)" name="max_storage_mb" type="number" min="1" required defaultValue={editing.max_storage_mb} />
        <Field label="Precio mensual (Bs)" name="price_bob" type="number" min="0" step="0.01" required defaultValue={editing.price_bob ?? ''} inputMode="decimal" />
        <p className="muted small full">No se pueden bajar los límites por debajo del consumo de las organizaciones suscritas.</p>
      </div>}
    </Modal>
  </>;
}

export function Platform() {
  const plans = useApi('/api/platform/plans');
  return <>
    <PageHeader title="Plataforma" subtitle="Organizaciones cliente, suscripciones, planes y consumo" />
    <Async q={plans}>{p => <Tabs tabs={[
      { id: 'orgs', label: 'Organizaciones', content: <Orgs plans={p} /> },
      { id: 'plans', label: 'Planes', content: <Plans plans={p} reload={plans.reload} /> },
    ]} />}</Async>
  </>;
}

// Tarifario de la plataforma: precio mensual de cada plan de suscripción
export function PlanTariff() {
  const q = useApi('/api/platform/plans');
  const [editing, setEditing] = useState(null);
  const save = async d => { await api.put(`/api/platform/plans/${editing.id}/price`, d); toast('Precio actualizado'); q.reload(); };
  return <>
    <PageHeader title="Tarifario" subtitle="Precio mensual de cada plan de suscripción, en bolivianos" />
    <Async q={q}>{plans => <Table rows={plans} empty="No hay planes" cols={[
      { label: 'Plan', render: p => <b>{p.name}</b> },
      { label: 'Incluye', render: p => <span className="small">{num(p.max_users)} usuarios · {num(p.max_branches)} sucursales · {num(p.max_storage_mb)} MB</span> },
      { label: 'Organizaciones', render: p => num(p.orgs), className: 'mono' },
      { label: 'Precio mensual', render: p => <span className="mono" style={{ display: 'block', textAlign: 'right' }}>{fmt.bob(p.price_bob)}</span> },
      { label: 'Acciones', className: 'actions', render: p => <Button size="sm" icon="edit" onClick={() => setEditing(p)}>Cambiar precio</Button> },
    ]} />}</Async>
    <Modal open={!!editing} title={`Precio del plan · ${editing?.name || ''}`} onClose={() => setEditing(null)} onSubmit={save}>
      {editing && <Field label="Precio mensual (Bs)" name="price_bob" type="number" min="0" step="0.01" required autoFocus defaultValue={editing.price_bob} inputMode="decimal" />}
    </Modal>
  </>;
}
