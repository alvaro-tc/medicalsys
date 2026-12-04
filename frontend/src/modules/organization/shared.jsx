import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../../lib/auth.jsx';
import { qs } from '../../lib/api.js';
import { useEffect } from 'react';
import { Progress, Badge, Select, Field, useApi } from '../../components/ui.jsx';

const num = n => Number(n || 0).toLocaleString('es-BO');
export const pctOf = (used, max) => (max ? Math.round((used / max) * 100) : 0);

// Una fila de consumo: etiqueta, cifras y barra (naranja ≥75 %, rojo ≥90 % lo resuelve Progress)
export function UsageRow({ u, compact }) {
  const pct = pctOf(u.used, u.max);
  const unit = u.unit ? ` ${u.unit}` : '';
  const tone = pct >= 90 ? 'var(--danger)' : pct >= 75 ? 'var(--warning)' : 'var(--text-2)';
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: compact ? 110 : undefined }} aria-label={`${u.label}: ${num(u.used)} de ${num(u.max)}${unit}`}>
      <div className="row small" style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
        {!compact && <span>{u.label}</span>}
        <span className="mono">{num(u.used)} / {num(u.max)}{unit}</span>
        <b className="mono" style={{ color: tone, fontSize: '.8rem' }}>{pct}%</b>
      </div>
      <Progress value={u.used} max={u.max} />
    </div>
  );
}

export const tzOptions = list => (list || ['America/La_Paz']).map(t => [t, t.replace(/_/g, ' ')]);

// Estado de la suscripción: vigente · vencida · cancelada
const SUB = { vigente: ['ok', 'Vigente'], vencida: ['danger', 'Vencida'], cancelada: ['danger', 'Cancelada'] };
export const SubBadge = ({ s }) => { const [t, l] = SUB[s.status] || ['muted', s.status]; return <Badge tone={t}>{l}</Badge>; };
export const untilText = s => s.until ? `hasta ${s.until.split('-').reverse().join('/')}` : 'sin vencimiento';

// Organización sobre la que se trabaja: la propia, o la elegida (?org_id) por el administrador de plataforma
export function useOrgParam() {
  const { me } = useAuth();
  const [params, setParams] = useSearchParams();
  const id = me.org_id ? '' : params.get('org_id') || '';
  const orgs = useApi(me.org_id ? null : '/api/platform/orgs');
  const pick = v => setParams(p => { const n = new URLSearchParams(p); if (v) n.set('org_id', v); else n.delete('org_id'); return n; }, { replace: true });
  const first = orgs.data?.[0]?.org.id;
  useEffect(() => { if (!me.org_id && !id && first) pick(String(first)); }, [first, id]); // eslint-disable-line -- abre la primera en vez de una página vacía
  const picker = !me.org_id && <div style={{ marginBottom: 16, maxWidth: 360 }}><Field label="Organización">
    <Select value={id} onChange={e => pick(e.target.value)} options={(orgs.data || []).map(o => [String(o.org.id), o.org.trade_name])} /></Field></div>;
  return { id, q: qs({ org_id: id }), ready: !!me.org_id || !!id, picker };
}
