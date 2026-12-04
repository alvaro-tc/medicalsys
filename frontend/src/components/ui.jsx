// Componentes base del sistema de diseño. Clases CSS en src/index.css.
import { useCallback, useEffect, useRef, useState, createContext, useContext } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Icon } from './Icon.jsx';
import { formData } from '../lib/format.js';
import { api } from '../lib/api.js';
export { Icon };

// ───────── Datos ─────────
// const { data, loading, error, reload, setData } = useApi('/api/x', [deps])   (url null = no cargar)
export function useApi(url, deps = []) {
  const [state, setState] = useState({ data: null, loading: !!url, error: null });
  const seq = useRef(0);
  const load = useCallback(async () => {
    if (!url) return;
    const n = ++seq.current;
    setState(s => ({ ...s, loading: true, error: null }));
    try {
      const data = await api.get(url);
      if (n === seq.current) setState({ data, loading: false, error: null, url });
    } catch (error) { if (n === seq.current) setState({ data: null, loading: false, error, url }); }
  }, [url]); // eslint-disable-line
  useEffect(() => { load(); }, [load, ...deps]); // eslint-disable-line
  // Si la URL cambió (p. ej. de null a una organización elegida), está cargando aunque el efecto aún no haya corrido:
  // evita entregar data = null a <Async> como si fuera la respuesta.
  return { ...state, loading: state.loading || (!!url && state.url !== url), reload: load, setData: data => setState(s => ({ ...s, data: typeof data === 'function' ? data(s.data) : data })) };
}

// Renderiza estados de carga/error de useApi: <Async q={q}>{data => ...}</Async>
export function Async({ q, children }) {
  if (q.error) return q.error.status === 403 ? <Forbidden /> : <Alert tone="danger">{q.error.message}</Alert>;
  if (q.loading && q.data == null) return <Loading />;
  return children(q.data);
}

// ───────── Toasts ─────────
const listeners = new Set();
export function toast(msg, type = 'ok') { listeners.forEach(fn => fn({ id: Math.random(), msg, type })); }
// ejecuta una promesa mostrando error como toast; devuelve resultado o null
export async function attempt(promise, okMsg) {
  try { const r = await promise; if (okMsg) toast(okMsg); return r ?? true; }
  catch (e) { toast(e.message, 'error'); return null; }
}
export function ToastHost() {
  const [items, setItems] = useState([]);
  useEffect(() => {
    const fn = t => { setItems(x => [...x, t]); setTimeout(() => setItems(x => x.filter(i => i !== t)), 4000); };
    listeners.add(fn); return () => listeners.delete(fn);
  }, []);
  return <div id="toasts" role="status" aria-live="polite">{items.map(t => <div key={t.id} className={`toast ${t.type === 'error' ? 'error' : ''}`}>{t.msg}</div>)}</div>;
}

// ───────── Básicos ─────────
const TONES = { ok: 'badge-ok', warn: 'badge-warn', danger: 'badge-danger', muted: 'badge-muted' };
export const Badge = ({ tone = 'muted', children }) => <span className={`badge ${TONES[tone] || TONES.muted}`}>{children}</span>;
export const Loading = () => <div className="skeleton" aria-busy="true" aria-label="Cargando…"><i /><i /><i /><i /></div>;
export const Empty = ({ children = 'Sin registros' }) => <div className="empty"><span className="empty-ic"><Icon name="box" /></span><div>{children}</div></div>;
export function Alert({ tone = 'info', icon, children }) {
  const ic = icon || { info: 'check', warn: 'alert', danger: 'alert' }[tone];
  return <div className={`alert alert-${tone}`} role={tone === 'danger' ? 'alert' : undefined}><Icon name={ic} /><div>{children}</div></div>;
}
export function Button({ variant, size, icon, children, loading, className = '', ...rest }) {
  const cls = ['btn', variant && `btn-${variant}`, size && `btn-${size}`, !children && 'btn-icon', className].filter(Boolean).join(' ');
  return <button type="button" className={cls} disabled={loading || rest.disabled} {...rest}>{icon && <Icon name={icon} />}{children}</button>;
}
export const Card = ({ title, icon, actions, children, className = '', ...rest }) => (
  <section className={`card ${className}`} {...rest}>
    {(title || actions) && <div className="card-title">{icon && <Icon name={icon} />}<h2 style={{ flex: 1 }}>{title}</h2>{actions}</div>}
    {children}
  </section>
);
export const PageHeader = ({ title, subtitle, children }) => (
  <div className="page-head"><div><h1>{title}</h1>{subtitle && <p className="muted small" style={{ margin: 0 }}>{subtitle}</p>}</div><span className="spacer" />{children}</div>
);
export function Progress({ value, max }) {
  const pct = max ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return <div className={`progress ${pct >= 90 ? 'danger' : pct >= 75 ? 'warn' : ''}`} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><i style={{ width: pct + '%' }} /></div>;
}
// <Field label="Nombre"><input name="x" /></Field>  — también: <Field label="x" name="x" required defaultValue=".." />
export function Field({ label, hint, full, children, ...input }) {
  return <label className={full ? 'full' : undefined}>{label}{children || <input {...input} />}{hint && <span className="muted small" style={{ fontWeight: 400 }}>{hint}</span>}</label>;
}
export const Check = ({ label, ...input }) => <label className="check"><input type="checkbox" {...input} />{label}</label>;
// <Select name="x" options={[{value,label}] | [[v,l]] | rows con id/name} placeholder="—" />
export function Select({ options = [], placeholder, ...rest }) {
  return <select {...rest}>{placeholder !== undefined && <option value="">{placeholder}</option>}
    {options.map(o => { const [v, l] = Array.isArray(o) ? o : [o.value ?? o.id, o.label ?? o.name]; return <option key={v} value={v}>{l}</option>; })}</select>;
}

// ───────── Tabla ─────────
// <Table cols={[{label, key | render: row => node, className}]} rows={[]} onRow={row => '/ruta'} empty="..." />
export function Table({ cols, rows, onRow, empty, rowKey = r => r.id }) {
  const navigate = useNavigate();
  if (!rows?.length) return <div className="table-wrap"><Empty>{empty}</Empty></div>;
  return (
    <div className="table-wrap"><table>
      <thead><tr>{cols.map((c, i) => <th key={i} className={c.className}>{c.label}</th>)}</tr></thead>
      <tbody>{rows.map((r, idx) => {
        const href = onRow?.(r);
        const go = e => { if (href && !e.target.closest('a,button,input,select,label')) navigate(href); };
        return <tr key={rowKey(r) ?? idx} className={href ? 'clickable' : undefined} tabIndex={href ? 0 : undefined}
          onClick={go} onKeyDown={e => e.key === 'Enter' && go(e)}>
          {cols.map((c, i) => <td key={i} className={c.className}>{c.render ? c.render(r) : r[c.key]}</td>)}</tr>;
      })}</tbody>
    </table></div>
  );
}

// ───────── Tabs ─────────
// <Tabs tabs={[{id,label,content: <X/>}]} />
export function Tabs({ tabs, initial }) {
  const [active, setActive] = useState(initial || tabs[0]?.id);
  const cur = tabs.find(t => t.id === active) || tabs[0];
  return <div>
    <div className="tabs" role="tablist">{tabs.map(t => <button key={t.id} className="tab" role="tab" aria-selected={t.id === cur.id} onClick={() => setActive(t.id)}>{t.label}</button>)}</div>
    <div role="tabpanel">{cur?.content}</div>
  </div>;
}

// ───────── Modal (<dialog> nativo) ─────────
// <Modal open title onClose onSubmit={async (data, form) => true|false} submitLabel wide danger>{campos}</Modal>
// Con onSubmit el cuerpo es un <form>; data = formData(form). Devolver false mantiene abierto.
export function Modal({ open, title, onClose, onSubmit, submitLabel = 'Guardar', cancelLabel = 'Cancelar', wide, danger, children, footer }) {
  const ref = useRef(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { const d = ref.current; if (!d) return; if (open && !d.open) d.showModal(); if (!open && d.open) d.close(); }, [open]);
  if (!open) return null;
  const submit = async e => {
    e.preventDefault();
    const form = e.currentTarget;
    if (!form.checkValidity()) { form.reportValidity(); return; }
    setBusy(true);
    try { if (await onSubmit(formData(form), form) !== false) onClose(); }
    catch (err) { toast(err.message, 'error'); }
    finally { setBusy(false); }
  };
  return createPortal(
    <dialog ref={ref} className={wide ? 'wide' : undefined} onClose={onClose} onCancel={e => { e.preventDefault(); onClose(); }}>
      <form method="dialog" noValidate onSubmit={onSubmit ? submit : undefined}>
        <div className="dlg-head"><h2>{title}</h2><Button variant="ghost" icon="x" aria-label="Cerrar" onClick={onClose} /></div>
        <div className="dlg-body">{children}</div>
        <div className="dlg-foot">{footer ?? <>
          <Button onClick={onClose}>{onSubmit ? cancelLabel : 'Cerrar'}</Button>
          {onSubmit && <button type="submit" className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} disabled={busy}>{busy ? 'Guardando…' : submitLabel}</button>}
        </>}</div>
      </form>
    </dialog>, document.body);
}

// Confirmación sin window.confirm.  const confirm = useConfirm();  const reason = await confirm({ title, message, reason: 'Motivo', danger })
// Devuelve true / texto del motivo, o null si cancela.
const ConfirmCtx = createContext(null);
export function ConfirmProvider({ children }) {
  const [req, setReq] = useState(null);
  const ask = useCallback(opts => new Promise(resolve => setReq({ ...opts, resolve })), []);
  const close = v => { req?.resolve(v); setReq(null); };
  return <ConfirmCtx.Provider value={ask}>{children}
    <Modal open={!!req} title={req?.title || 'Confirmar'} danger={req?.danger} submitLabel={req?.submitLabel || 'Confirmar'}
      onClose={() => close(null)} onSubmit={d => { req.resolve(req.reason ? d.reason : true); setReq(null); return false; }}>
      {req?.message && <p>{req.message}</p>}
      {req?.reason && <Field label={req.reason}><textarea name="reason" required autoFocus /></Field>}
    </Modal>
  </ConfirmCtx.Provider>;
}
export const useConfirm = () => useContext(ConfirmCtx);

// ───────── Sin permiso (RF-06) ─────────
export function Forbidden() {
  return <div className="card" style={{ maxWidth: 560, margin: '40px auto', textAlign: 'center' }}>
    <div style={{ color: 'var(--accent)', marginBottom: 8 }}><Icon name="ban" size={48} /></div>
    <h1>Sin permiso</h1>
    <p className="muted">Tu rol no tiene acceso a esta sección. Si crees que es un error, contacta al administrador de tu organización.</p>
    <a className="btn btn-primary" href="/">Volver al inicio</a>
  </div>;
}
