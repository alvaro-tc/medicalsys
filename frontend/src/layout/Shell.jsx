import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth.jsx';
import { api } from '../lib/api.js';
import { navItems, GROUP_ORDER } from '../routes.js';
import { Icon, Badge, Button } from '../components/ui.jsx';

const initials = n => n.split(' ').filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();
const SESSION_MS = 30 * 60 * 1000, WARN_MS = 2 * 60 * 1000;

// [Principio: Menor asombro]
// El sistema hace lo que el usuario espera: el menú se arma con los permisos de su rol, así que solo muestra lo que
// realmente puede usar y nunca ofrece una opción que luego le dé error. Si aun así entra por la dirección a una página
// sin permiso, ve "Sin permiso" con una explicación clara. Los errores del servidor también están en español y dicen
// la causa (p. ej. qué permisos no se pueden combinar), sin exponer detalles internos.
export function useVisibleNav() {
  const { can, me } = useAuth();
  // ownOrg: opción de la organización propia; el personal de plataforma no pertenece a ninguna
  return navItems.filter(n => (!n.perm || can(n.perm)) && (!n.ownOrg || me.org_id));
}

export default function Shell() {
  const { me, logout, setTheme } = useAuth();
  const items = useVisibleNav();
  const [open, setOpen] = useState(false);
  const [palette, setPalette] = useState(false);
  const loc = useLocation();
  useEffect(() => setOpen(false), [loc.pathname]);

  // atajos: Ctrl/Cmd+K y "/"
  useEffect(() => {
    const fn = e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette(true); }
      else if (e.key === '/' && !e.target.closest('input,textarea,select,[contenteditable]')) { e.preventDefault(); setPalette(true); }
    };
    window.addEventListener('keydown', fn); return () => window.removeEventListener('keydown', fn);
  }, []);

  const groups = {};
  for (const n of items) (groups[n.group || ''] ??= []).push(n);
  const ordered = Object.keys(groups).sort((a, b) => (GROUP_ORDER.indexOf(a) + 99) % 99 - (GROUP_ORDER.indexOf(b) + 99) % 99);

  return (
    <div className={`shell ${open ? 'nav-open' : ''}`}>
      <nav className="sidebar" aria-label="Menú principal">
        <div className="brand"><span className="brand-mark"><Icon name="plus" /></span>MedicalSys</div>
        <div className="org-chip"><Icon name="building" /><span>{me.org_name}</span></div>
        {ordered.map(g => <div key={g}>
          {g && <div className="nav-group">{g}</div>}
          {groups[g].map(n => <NavLink key={n.path} to={n.path} end className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            <Icon name={n.icon} /><span>{n.label}</span></NavLink>)}
        </div>)}
      </nav>
      <div className="main">
        <header className="topbar">
          <Button variant="ghost" className="menu-btn" icon="menu" aria-label="Abrir menú" onClick={() => setOpen(o => !o)} />
          <button className="search-trigger" onClick={() => setPalette(true)}><Icon name="search" /><span>Buscar pacientes, prestaciones…</span><kbd>Ctrl K</kbd></button>
          <span className="spacer" />
          <Button variant="ghost" icon={me.theme === 'dark' ? 'sun' : 'moon'} aria-label="Cambiar tema" onClick={() => setTheme(me.theme === 'dark' ? 'light' : 'dark')} />
          <NavLink to="/account" className="btn btn-ghost"><span className="avatar" aria-hidden="true">{initials(me.full_name)}</span><span className="small user-name">{me.full_name}</span></NavLink>
          <Button variant="ghost" icon="logout" aria-label="Cerrar sesión" onClick={logout} />
        </header>
        <main className="content"><div className="page" key={loc.pathname}><Outlet /></div></main>
      </div>
      <div className="scrim" onClick={() => setOpen(false)} />
      {palette && <Palette onClose={() => setPalette(false)} />}
      <SessionWatch />
    </div>
  );
}

// RF-04: aviso de sesión por vencer y cierre por inactividad
function SessionWatch() {
  const { logout } = useAuth();
  const [warn, setWarn] = useState(false);
  useEffect(() => {
    let w, x;
    const reset = () => {
      clearTimeout(w); clearTimeout(x); setWarn(false);
      w = setTimeout(() => setWarn(true), SESSION_MS - WARN_MS);
      x = setTimeout(() => logout('Tu sesión venció por inactividad. Vuelve a ingresar.'), SESSION_MS);
    };
    reset();
    window.addEventListener('api-activity', reset);
    return () => { clearTimeout(w); clearTimeout(x); window.removeEventListener('api-activity', reset); };
  }, [logout]);
  if (!warn) return null;
  return <div className="alert alert-warn session-warn" role="alertdialog"><Icon name="clock" />
    <div>Tu sesión vencerá en 2 minutos por inactividad.</div>
    <Button size="sm" variant="primary" onClick={() => api.post('/api/me/ping')}>Seguir conectado</Button></div>;
}

// RF-07: buscador manejable con teclado
function Palette({ onClose }) {
  const navigate = useNavigate();
  const nav = useVisibleNav();
  const [q, setQ] = useState('');
  const [items, setItems] = useState([]);
  const [sel, setSel] = useState(0);
  const input = useRef(null);
  useEffect(() => input.current?.focus(), []);
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setItems([]); return; }
    const t = setTimeout(async () => {
      const goTo = nav.filter(n => n.label.toLowerCase().includes(term.toLowerCase())).slice(0, 4)
        .map(n => ({ type: 'Ir a', label: n.label, sub: n.group || 'Inicio', href: n.path }));
      const found = await api.get('/api/search?q=' + encodeURIComponent(term)).catch(() => []);
      setItems([...goTo, ...found]); setSel(0);
    }, 180);
    return () => clearTimeout(t);
  }, [q]); // eslint-disable-line
  const open = it => { if (it) { onClose(); navigate(it.href); } };
  const key = e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel(s => Math.min(items.length - 1, s + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSel(s => Math.max(0, s - 1)); }
    else if (e.key === 'Enter') open(items[sel]);
    else if (e.key === 'Escape') onClose();
  };
  const tone = { Paciente: 'ok', 'Prestación': 'warn' };
  return (
    <div className="palette" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="palette-box" role="dialog" aria-label="Buscar">
        <input ref={input} type="search" value={q} onChange={e => setQ(e.target.value)} onKeyDown={key} role="combobox" aria-expanded="true" aria-controls="palList"
          placeholder="Buscar paciente, documento, prestación o sección…" aria-label="Buscar" />
        <ul className="palette-list" id="palList" role="listbox">
          {items.length ? items.map((it, i) => (
            <li key={i} role="option" aria-selected={i === sel} onMouseEnter={() => setSel(i)} onClick={() => open(it)}>
              <Badge tone={tone[it.type]}>{it.type}</Badge><span><b>{it.label}</b><br /><span className="muted small">{it.sub}</span></span>
            </li>)) : <li className="muted">{q.trim().length < 2 ? 'Escribe al menos 2 letras' : 'Sin resultados'}</li>}
        </ul>
        <div className="muted small" style={{ padding: '6px 14px', borderTop: '1px solid var(--border)' }}>↑↓ navegar · Enter abrir · Esc cerrar</div>
      </div>
    </div>
  );
}
