import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from './api.js';

const AuthCtx = createContext(null);

export function AuthProvider({ children }) {
  const [me, setMe] = useState(undefined); // undefined = cargando · null = sin sesión
  const [expiredMsg, setExpiredMsg] = useState(null);
  const navigate = useNavigate();
  const expiredUser = useRef(null);   // quién estaba en la página cuando venció la sesión

  const refresh = useCallback(async () => {
    try {
      const u = await api.get('/api/me');
      localStorage.theme = u.theme; document.documentElement.dataset.theme = u.theme;
      setMe(u);
      return u;
    } catch { setMe(null); }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    const fn = () => { setMe(m => { if (m) { expiredUser.current = m.id; setExpiredMsg('Tu sesión venció. Vuelve a ingresar.'); } return null; }); };
    window.addEventListener('session-expired', fn);
    window.addEventListener('plan-inactive', refresh);   // la suscripción venció o se canceló durante la sesión
    return () => { window.removeEventListener('session-expired', fn); window.removeEventListener('plan-inactive', refresh); };
  }, [refresh]);

  // Doble factor: sin código responde { mfa: 'setup' | 'required' } y no abre sesión
  const login = async (email, password, code) => {
    const r = await api.post('/api/auth/login', { email, password, code });
    if (!r.mfa) {
      setExpiredMsg(null);
      const u = await refresh();
      // Se entra siempre por Inicio: la dirección que quedó abierta puede ser de otra persona u otro rol ("Sin permiso").
      // Solo si venció la sesión y vuelve a ingresar la misma persona, sigue donde estaba.
      if (u?.id !== expiredUser.current) navigate('/', { replace: true });
      expiredUser.current = null;
    }
    return r;
  };
  // Cerrar sesión vuelve a Inicio; si fue por inactividad (msg), la misma persona podrá seguir donde estaba al reingresar
  const logout = async (msg) => {
    await api.post('/api/auth/logout').catch(() => {});
    const expired = typeof msg === 'string';
    setExpiredMsg(expired ? msg : null);
    setMe(m => { expiredUser.current = expired ? m?.id ?? null : null; return null; });
    if (!expired) navigate('/', { replace: true });
  };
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
