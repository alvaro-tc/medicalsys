import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, Route, RouterProvider, Routes } from 'react-router-dom';
import './fonts.css';
import './index.css';
import { AuthProvider, useAuth } from './lib/auth.jsx';
import { routes } from './routes.js';
import Shell from './layout/Shell.jsx';
import { Login, ChangePassword, PlanInactive } from './layout/Auth.jsx';
import { ConfirmProvider, Forbidden, Loading, ToastHost } from './components/ui.jsx';

// Ruta protegida por permiso → página "sin permiso" (RF-06)
function Guard({ perm, children }) {
  const { can } = useAuth();
  return !perm || can(perm) ? children : <Forbidden />;
}

function App() {
  const { me } = useAuth();
  if (me === undefined) return <Loading />;
  if (!me) return <Login />;
  if (!me.plan_active) return <PlanInactive />;
  if (me.must_change_pw) return <ChangePassword forced />;
  return (
    <Routes>
      <Route element={<Shell />}>
        {routes.map(r => <Route key={r.path} path={r.path} element={<Guard perm={r.perm}>{r.element}</Guard>} />)}
        <Route path="*" element={<div className="card empty"><h2>Página no encontrada</h2><p><a href="/">Volver al inicio</a></p></div>} />
      </Route>
    </Routes>
  );
}

// Data router (habilita useBlocker para avisos de cambios sin guardar)
const router = createBrowserRouter([{
  path: '*',
  element: <AuthProvider><ConfirmProvider><App /><ToastHost /></ConfirmProvider></AuthProvider>,
}]);

createRoot(document.getElementById('root')).render(<StrictMode><RouterProvider router={router} /></StrictMode>);
