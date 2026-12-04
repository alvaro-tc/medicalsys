// Organización y plataforma: RF-10, RF-11, RF-12, RF-13 y administración de organizaciones/planes.
import { OrgData, Branches } from './OrgPages.jsx';
import { Tariff } from './Tariff.jsx';
import { Plan, Platform } from './PlanPages.jsx';

export const routes = [
  { path: '/organization', element: <OrgData />, perm: 'org.manage' },
  { path: '/organization/branches', element: <Branches />, perm: 'org.manage' },
  { path: '/organization/tariff', element: <Tariff />, perm: ['org.tariff', 'agenda.write', 'clinical.write'] },
  { path: '/organization/plan', element: <Plan />, perm: 'org.plan' },
  { path: '/platform', element: <Platform />, perm: 'platform.orgs' },
];

export const nav = [
  { group: 'Organización', label: 'Datos generales', path: '/organization', icon: 'building', perm: 'org.manage', order: 60 },
  { group: 'Organización', label: 'Sucursales', path: '/organization/branches', icon: 'home', perm: 'org.manage', order: 61 },
  { group: 'Organización', label: 'Tarifario', path: '/organization/tariff', icon: 'list', perm: 'org.tariff', order: 62, quick: true },
  { group: 'Organización', label: 'Suscripción y consumo', path: '/organization/plan', icon: 'chart', perm: 'org.plan', order: 63, ownOrg: true },
  { group: 'Plataforma', label: 'Organizaciones y planes', path: '/platform', icon: 'briefcase', perm: 'platform.orgs', order: 90 },
];
