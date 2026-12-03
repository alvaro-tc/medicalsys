// RF-13 plan y consumo · Administración de plataforma (organizaciones y planes)
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { useApi, Async, Table, Modal, useConfirm, Tabs, Field, Select, Badge, Alert, Button, Card, PageHeader, attempt, toast } from '../../components/ui.jsx';
import { UsageRow, pctOf, tzOptions } from './shared.jsx';

const num = n => Number(n || 0).toLocaleString('es-BO');

export function Plan() {
  const q = useApi('/api/plan');
  return <>
    <PageHeader title="Plan y consumo" subtitle="Plan contratado y uso de cada límite." />
    <Async q={q}>{d => {
      const high = d.usage.filter(u => pctOf(u.used, u.max) >= 75);
      return <div className="stack">
        {high.length > 0 && <Alert tone={high.some(u => pctOf(u.used, u.max) >= 90) ? 'danger' : 'warn'}>
          Consumo alto en: {high.map(u => u.label.toLowerCase()).join(', ')}. Contacte al administrador de la plataforma si necesita ampliar su plan.
        </Alert>}
        <div className="grid grid-2" style={{ alignItems: 'start' }}>
          <Card title={`Plan ${d.plan.name}`} icon="briefcase" actions={<Badge tone="ok">Contratado</Badge>}>
            <dl className="kv">
              <dt>Organización</dt><dd>{d.org.trade_name}</dd>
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
    if (o.org.active && !await confirm({ title: 'Desactivar organización', danger: true, submitLabel: 'Desactivar',
      message: `Se cerrarán las sesiones abiertas de "${o.org.trade_name}" y la organización quedará suspendida. ¿Continuar?` })) return;
    if (await attempt(api.patch(`/api/platform/orgs/${o.org.id}`, { active: !o.org.active }), o.org.active ? 'Organización desactivada' : 'Organización activada')) q.reload();
  };
  const create = async d => { await api.post('/api/platform/orgs', d); toast('Organización creada con su casa matriz'); q.reload(); };
  const changePlan = async d => { await api.put(`/api/platform/orgs/${planFor.org.id}/plan`, d); toast('Plan actualizado'); q.reload(); };

  const cols = [
    { label: 'Organización', render: o => <div><b>{o.org.trade_name}</b><div className="muted small">{o.org.legal_name}</div></div> },
    { label: 'Plan', render: o => <Badge tone="ok">{o.plan.name}</Badge> },
    ...['users', 'branches', 'storage'].map(k => ({
      label: { users: 'Usuarios', branches: 'Sucursales', storage: 'Almac. (MB)' }[k],
      render: o => <UsageRow compact u={usageOf(o, k)} />,
    })),
    { label: 'Estado', render: o => o.org.active ? <Badge tone="ok">Activa</Badge> : <Badge tone="danger">Inactiva</Badge> },
    { label: 'Acciones', className: 'actions', render: o => <div className="row" style={{ justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
      <Button size="sm" onClick={() => setPlanFor(o)}>Cambiar plan</Button>
      <Button size="sm" variant={o.org.active ? 'danger' : undefined} onClick={() => toggle(o)}>{o.org.active ? 'Desactivar' : 'Activar'}</Button>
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

    <Modal open={!!planFor} title={`Cambiar plan · ${planFor?.org.trade_name || ''}`} onClose={() => setPlanFor(null)} onSubmit={changePlan}>
      {planFor && <div className="stack">
        <Field label="Plan"><Select name="plan_id" required defaultValue={planFor.plan.id} options={plans.map(p =>
          [p.id, `${p.name} · ${num(p.max_users)} usuarios · ${num(p.max_branches)} sucursales · ${num(p.max_storage_mb)} MB`])} /></Field>
        <p className="muted small">No se permite bajar a un plan cuyos límites de usuarios, sucursales o almacenamiento estén por debajo del consumo actual.</p>
        <div className="stack">{planFor.usage.map(u => <UsageRow key={u.key} u={u} />)}</div>
      </div>}
    </Modal>
  </>;
}

function Plans({ plans }) {
  const cols = [
    { label: 'Plan', render: p => <b>{p.name}</b> },
    { label: 'Usuarios', render: p => num(p.max_users), className: 'mono' },
    { label: 'Sucursales', render: p => num(p.max_branches), className: 'mono' },
    { label: 'Almacenamiento', render: p => `${num(p.max_storage_mb)} MB`, className: 'mono' },
    { label: 'Organizaciones', render: p => num(p.orgs), className: 'mono' },
  ];
  return <Table cols={cols} rows={plans} empty="No hay planes" />;
}

export function Platform() {
  const plans = useApi('/api/platform/plans');
  return <>
    <PageHeader title="Plataforma" subtitle="Organizaciones cliente, planes contratados y consumo" />
    <Async q={plans}>{p => <Tabs tabs={[
      { id: 'orgs', label: 'Organizaciones', content: <Orgs plans={p} /> },
      { id: 'plans', label: 'Planes', content: <Plans plans={p} /> },
    ]} />}</Async>
  </>;
}
