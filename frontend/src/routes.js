// Registro automático de módulos: cada src/modules/<nombre>/index.jsx exporta
//   export const routes = [{ path: '/patients/:id', element: <PatientDetail/>, perm: 'patients.read' | [..] | undefined }]
//   export const nav    = [{ group: 'Clínica', label: 'Pacientes', path: '/patients', icon: 'users', perm: 'patients.read', order: 20, quick: true }]
// path relativo a la raíz ('/' es el inicio). perm vacío = cualquier usuario autenticado.
const mods = import.meta.glob('./modules/*/index.jsx', { eager: true });

export const routes = Object.values(mods).flatMap(m => m.routes || []);
export const navItems = Object.values(mods).flatMap(m => m.nav || []).sort((a, b) => (a.order ?? 50) - (b.order ?? 50));
export const GROUP_ORDER = ['', 'Clínica', 'Agenda', 'Organización', 'Seguridad', 'Plataforma', 'Mi portal'];
