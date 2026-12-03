import { Badge } from '../../components/ui.jsx';
import { addDays } from '../../lib/format.js';

export const STATUS = {
  agendada: ['Agendada', 'warn'], confirmada: ['Confirmada', 'ok'], en_espera: ['En espera', 'warn'], en_atencion: ['En atención', 'ok'],
  atendida: ['Atendida', 'ok'], cancelada: ['Cancelada', 'muted'], no_asistio: ['No asistió', 'danger'],
};
export const StatusBadge = ({ status }) => <Badge tone={STATUS[status]?.[1]}>{STATUS[status]?.[0] || status}</Badge>;

export const WEEKDAYS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
export const ABS_KINDS = [['vacaciones', 'Vacaciones'], ['feriado', 'Feriado'], ['mantenimiento', 'Mantenimiento'], ['licencia', 'Licencia'], ['otro', 'Otro']];
export const CHANNELS = [['recepcion', 'Recepción'], ['telefono', 'Teléfono'], ['web', 'Web']];
export const MODALITIES = [['presencial', 'Presencial'], ['virtual', 'Virtual']];

export const weekdayOf = iso => new Date(iso + 'T00:00').getDay();
export const mondayOf = iso => addDays(iso, -((weekdayOf(iso) + 6) % 7));
export const mins = t => +t.slice(0, 2) * 60 + +t.slice(3, 5);
export const hhmm = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
export const longDate = iso => new Date(iso + 'T00:00').toLocaleDateString('es-BO', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
export const shortDay = iso => new Date(iso + 'T00:00').toLocaleDateString('es-BO', { weekday: 'short', day: '2-digit', month: 'short' });
// horario vigente en una fecha
export const activeOn = (s, iso) => s.weekday === weekdayOf(iso) && s.valid_from <= iso && (!s.valid_to || s.valid_to >= iso);
