import { Progress } from '../../components/ui.jsx';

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
