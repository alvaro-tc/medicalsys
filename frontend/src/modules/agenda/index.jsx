// Módulo Agenda: citas (RF-26..29, 33), horarios y bloqueos (RF-30, 31), recursos físicos (RF-32)
import './agenda.css';
import { AgendaPage } from './Calendar.jsx';
import { ResourcesPage, SchedulesPage } from './Config.jsx';

export const routes = [
  { path: '/agenda', element: <AgendaPage />, perm: ['agenda.read_all', 'agenda.read_own'] },
  { path: '/agenda/schedules', element: <SchedulesPage />, perm: 'agenda.config' },
  { path: '/agenda/resources', element: <ResourcesPage />, perm: 'resources.manage' },
];

export const nav = [
  { group: 'Agenda', label: 'Agenda', path: '/agenda', icon: 'calendar', perm: ['agenda.read_all', 'agenda.read_own'], order: 30, quick: true },
  { group: 'Agenda', label: 'Horarios y bloqueos', path: '/agenda/schedules', icon: 'clock', perm: 'agenda.config', order: 31 },
  { group: 'Agenda', label: 'Recursos físicos', path: '/agenda/resources', icon: 'box', perm: 'resources.manage', order: 32 },
];
