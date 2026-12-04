// RF-10 datos de la organización · RF-11 sucursales
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { formData } from '../../lib/format.js';
import { useAuth } from '../../lib/auth.jsx';
import { useApi, Async, Table, Modal, useConfirm, Field, Check, Select, Badge, Alert, Button, Card, PageHeader, attempt, toast } from '../../components/ui.jsx';
import { UsageRow, tzOptions, useOrgParam, SubBadge, untilText } from './shared.jsx';

export function OrgData() {
  const { can, refresh } = useAuth();
  const org = useOrgParam();
  const q = useApi(org.ready ? `/api/org${org.q}` : null);
  const tz = useApi('/api/timezones');
  const plan = useApi(org.ready && can('org.plan') ? `/api/plan${org.q}` : null);
  const [busy, setBusy] = useState(false);

  const save = async e => {
    e.preventDefault();
    const form = e.currentTarget;
    if (!form.checkValidity()) { form.reportValidity(); return; }
    setBusy(true);
    if (await attempt(api.put(`/api/org${org.q}`, formData(form)), 'Datos de la organización guardados')) { q.reload(); refresh(); }
    setBusy(false);
  };

  return <>
    <PageHeader title="Organización" subtitle="Datos legales y preferencias generales" />
    {org.picker}
    {org.ready && <Async q={q}>{o => (
      <div className="grid grid-2" style={{ alignItems: 'start' }}>
        <Card title="Datos de la organización" icon="building">
          <form onSubmit={save} noValidate key={o.id + o.legal_name + o.timezone}>
            <div className="form-grid">
              <Field label="Razón social" name="legal_name" required defaultValue={o.legal_name} full autoComplete="organization" />
              <Field label="Nombre comercial" name="trade_name" required defaultValue={o.trade_name} hint="Se muestra en el menú y en los documentos" />
              <Field label="Correo de contacto" name="email" type="email" defaultValue={o.email || ''} autoComplete="email" />
              <Field label="Zona horaria" full hint="Define la hora de la agenda, recordatorios y bitácora">
                <Select name="timezone" required defaultValue={o.timezone} options={tzOptions(tz.data?.includes(o.timezone) ? tz.data : [o.timezone, ...(tz.data || [])])} />
              </Field>
            </div>
            <div className="form-actions">
              <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Guardando…' : 'Guardar cambios'}</button>
            </div>
          </form>
        </Card>
        <div className="stack">
          <Card title="Resumen" icon="list">
            <dl className="kv">
              <dt>Plan</dt><dd><Badge tone="ok">{o.plan_name}</Badge></dd>
              {plan.data && <><dt>Suscripción</dt><dd><SubBadge s={plan.data.subscription} /> <span className="muted small">{untilText(plan.data.subscription)}</span></dd></>}
            </dl>
            <div className="row" style={{ marginTop: 12 }}>
              <Link className="btn btn-sm" to={`/organization/branches${org.q}`}>Sucursales</Link>
              {can('org.tariff') && <Link className="btn btn-sm" to={`/organization/tariff${org.q}`}>Tarifario</Link>}
            </div>
          </Card>
          {plan.data && <Card title="Consumo del plan" icon="chart">
            <div className="stack">{plan.data.usage.slice(0, 3).map(u => <UsageRow key={u.key} u={u} />)}</div>
          </Card>}
        </div>
      </div>
    )}</Async>}
  </>;
}

export function Branches() {
  const { can } = useAuth();
  const org = useOrgParam();
  const q = useApi(org.ready ? `/api/branches${org.q}` : null);
  const plan = useApi(org.ready && can('org.plan') ? `/api/plan${org.q}` : null);
  const [edit, setEdit] = useState(null); // null cerrado · {} nueva · fila
  const confirm = useConfirm();
  const manage = can('org.manage');
  const limit = plan.data?.usage.find(u => u.key === 'branches');
  const atLimit = limit && limit.used >= limit.max;
  const reload = () => { q.reload(); plan.reload(); };

  const toggle = async b => {
    if (b.active && !await confirm({ title: 'Desactivar sucursal', message: `"${b.name}" dejará de estar disponible para agendar y asignar recursos. ¿Continuar?`, submitLabel: 'Desactivar', danger: true })) return;
    if (await attempt(api.patch(`/api/branches/${b.id}`, { active: !b.active }), b.active ? 'Sucursal desactivada' : 'Sucursal activada')) reload();
  };
  const submit = async d => {
    const body = { ...d, is_main: !!d.is_main, ...(org.id ? { org_id: org.id } : {}) };
    if (edit.id) await api.put(`/api/branches/${edit.id}`, body); else await api.post('/api/branches', body);
    toast(edit.id ? 'Sucursal actualizada' : 'Sucursal registrada');
    reload();
  };

  const cols = [
    { label: 'Sucursal', render: b => <div><b>{b.name}</b> {b.is_main ? <Badge tone="ok">Casa matriz</Badge> : null}</div> },
    { label: 'Dirección', render: b => b.address || <span className="muted">—</span> },
    { label: 'Teléfono', render: b => b.phone || <span className="muted">—</span>, className: 'mono' },
    { label: 'Estado', render: b => b.active ? <Badge tone="ok">Activa</Badge> : <Badge tone="muted">Inactiva</Badge> },
  ];
  if (manage) cols.push({ label: 'Acciones', className: 'actions', render: b => <div className="row" style={{ justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
    <Button size="sm" variant="ghost" icon="edit" aria-label={`Editar ${b.name}`} onClick={() => setEdit(b)} />
    <Button size="sm" onClick={() => toggle(b)} disabled={!!b.is_main || (!b.active && atLimit)}
      title={b.is_main ? 'La casa matriz no se puede desactivar' : !b.active && atLimit ? 'Límite de sucursales del plan alcanzado' : undefined}>
      {b.active ? 'Desactivar' : 'Activar'}</Button>
  </div> });

  return <>
    <PageHeader title="Sucursales" subtitle="Sedes de atención de la organización. Solo una puede ser casa matriz.">
      {manage && org.ready && <Button variant="primary" icon="plus" onClick={() => setEdit({})} disabled={atLimit} title={atLimit ? 'Límite de sucursales del plan alcanzado' : undefined}>Nueva sucursal</Button>}
    </PageHeader>
    {org.picker}
    {limit && <div className="card" style={{ marginBottom: 16, padding: '12px 16px' }}><UsageRow u={limit} /></div>}
    {atLimit && manage && <div style={{ marginBottom: 16 }}><Alert tone="warn">Alcanzó el límite de sucursales activas de su plan. Desactive una sucursal o solicite un cambio de plan.</Alert></div>}
    {org.ready && <Async q={q}>{rows => <Table cols={cols} rows={rows} empty="No hay sucursales registradas" />}</Async>}

    <Modal open={!!edit} title={edit?.id ? 'Editar sucursal' : 'Nueva sucursal'} onClose={() => setEdit(null)} onSubmit={submit}>
      {edit && <div className="form-grid">
        <Field label="Nombre" name="name" required defaultValue={edit.name || ''} full autoFocus />
        <Field label="Dirección" name="address" defaultValue={edit.address || ''} full />
        <Field label="Teléfono" name="phone" type="tel" defaultValue={edit.phone || ''} />
        <div className="full">
          {edit.is_main
            ? <><input type="hidden" name="is_main" value="1" /><Alert tone="info">Esta es la casa matriz. Para cambiarla, edite otra sucursal y márquela como casa matriz.</Alert></>
            : <Check label="Designar como casa matriz (la actual dejará de serlo)" name="is_main" />}
        </div>
      </div>}
    </Modal>
  </>;
}
