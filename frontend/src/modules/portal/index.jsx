// Portal del paciente (RF-25): ver, confirmar o revocar accesos pedidos por otros centros.
import { api } from '../../lib/api.js';
import { fmt } from '../../lib/format.js';
import { Alert, Async, Button, Card, PageHeader, Table, attempt, useApi, useConfirm } from '../../components/ui.jsx';
import { AccessBadge } from '../patients/index.jsx';

function Portal() {
  const q = useApi('/api/portal/access');
  const confirm = useConfirm();

  const act = async (a, kind) => {
    const ok = kind === 'confirm'
      ? await confirm({ title: 'Autorizar acceso', submitLabel: 'Autorizar',
          message: `${a.requesting_org} podrá ver su ficha registrada en ${a.patient_org} durante 30 días. Puede revocarlo cuando quiera.` })
      : await confirm({ title: a.status === 'pending' ? 'Rechazar solicitud' : 'Revocar acceso', danger: true,
          submitLabel: a.status === 'pending' ? 'Rechazar' : 'Revocar',
          message: `${a.requesting_org} ${a.status === 'pending' ? 'no podrá' : 'dejará de poder'} ver su ficha de ${a.patient_org}.` });
    if (!ok) return;
    const msg = kind === 'confirm' ? 'Acceso autorizado' : a.status === 'pending' ? 'Solicitud rechazada' : 'Acceso revocado';
    if (await attempt(api.post(`/api/portal/access/${a.id}/${kind}`), msg)) q.reload();
  };

  return <Async q={q}>{d => {
    const pending = d.items.filter(i => i.status === 'pending');
    return <>
      <PageHeader title="Mis accesos" subtitle={`${d.patient.name} · ${d.patient.doc_type} ${d.patient.doc_number}`} />
      <div className="stack">
        {pending.length > 0 && <Alert tone="warn">
          Tiene {pending.length === 1 ? 'una solicitud pendiente' : `${pending.length} solicitudes pendientes`}. Puede autorizar aquí o dictar el código al centro que lo solicita.
        </Alert>}
        <Card title="Centros que solicitaron ver mis datos" icon="shield">
          <Table rows={d.items} empty="Ningún centro ha solicitado acceso a sus datos"
            cols={[
              { label: 'Centro solicitante', render: r => <>{r.requesting_org}<div className="muted small">{r.requested_by_name}</div></> },
              { label: 'Mis datos en', key: 'patient_org' },
              { label: 'Motivo', render: r => r.reason || '—' },
              { label: 'Solicitado', render: r => fmt.dt(r.created_at) },
              { label: 'Estado', render: r => <AccessBadge status={r.status} /> },
              { label: 'Código', render: r => r.code ? <b className="mono">{r.code}</b> : '—' },
              { label: 'Vence', render: r => ['pending', 'active'].includes(r.status) ? fmt.dt(r.expires_at) : '—' },
              { label: '', className: 'actions', render: r => <div className="row" style={{ justifyContent: 'flex-end' }}>
                {r.status === 'pending' && <Button size="sm" variant="primary" icon="check" onClick={() => act(r, 'confirm')}>Autorizar</Button>}
                {r.status === 'pending' && <Button size="sm" variant="danger" onClick={() => act(r, 'revoke')}>Rechazar</Button>}
                {r.status === 'active' && <Button size="sm" variant="danger" onClick={() => act(r, 'revoke')}>Revocar</Button>}
              </div> },
            ]} />
        </Card>
      </div>
    </>;
  }}</Async>;
}

export const routes = [{ path: '/portal', element: <Portal />, perm: 'portal.access' }];
export const nav = [{ group: 'Mi portal', label: 'Mis accesos', path: '/portal', icon: 'shield', perm: 'portal.access', order: 90 }];
