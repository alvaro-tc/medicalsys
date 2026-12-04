import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from './api.js';

const AuthCtx = createContext(null);

export function AuthProvider({ children }) {
  const [me, setMe] = useState(undefined); // undefined = cargando · null = sin sesión
  const [expiredMsg, setExpiredMsg] = useState(null);

  const refresh = useCallback(async () => {
    try {
      const u = await api.get('/api/me');
      localStorage.theme = u.theme; document.documentElement.dataset.theme = u.theme;
      setMe(u);
    } catch { setMe(null); }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    const fn = () => { setMe(m => { if (m) setExpiredMsg('Tu sesión venció. Vuelve a ingresar.'); return null; }); };
    window.addEventListener('session-expired', fn);
    window.addEventListener('plan-inactive', refresh);   // la suscripción venció o se canceló durante la sesión
    return () => { window.removeEventListener('session-expired', fn); window.removeEventListener('plan-inactive', refresh); };
  }, [refresh]);

  // Doble factor: sin código responde { mfa: 'setup' | 'required' } y no abre sesión
  const login = async (email, password, code) => {
    const r = await api.post('/api/auth/login', { email, password, code });
    if (!r.mfa) { setExpiredMsg(null); await refresh(); }
    return r;
  };
  const logout = async (msg) => { await api.post('/api/auth/logout').catch(() => {}); setExpiredMsg(typeof msg === 'string' ? msg : null); setMe(null); };
  const setTheme = async theme => {
    localStorage.theme = theme; document.documentElement.dataset.theme = theme;
    setMe(m => ({ ...m, theme }));
    await api.put('/api/me/theme', { theme }).catch(() => {});
  };
  const can = useCallback(perm => !!me && (Array.isArray(perm) ? perm.some(p => me.perms.includes(p)) : me.perms.includes(perm)), [me]);
  const hasRole = useCallback(code => !!me?.roles.some(r => r.code === code), [me]);

  return <AuthCtx.Provider value={{ me, refresh, login, logout, setTheme, can, hasRole, expiredMsg, setExpiredMsg }}>{children}</AuthCtx.Provider>;
}

// const { me, can, hasRole, refresh, logout, setTheme } = useAuth();
export const useAuth = () => useContext(AuthCtx);

// <Can perm="patients.write">…</Can>
export function Can({ perm, children, fallback = null }) {
  const { can } = useAuth();
  return can(perm) ? children : fallback;
}
