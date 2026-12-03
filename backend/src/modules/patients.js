// Pacientes (RF-21, RF-22, RF-23). Acceso entre organizaciones en portal.js.
import { all, get, db, ts } from '../db.js';
import { guard, audit, fail, parse, z, zx, orgScope, can, pageOf } from '../core.js';

// Acceso a un paciente: 'own' (misma org o usuario global), 'shared' (acceso entre centros vigente) o 404.
// Exportado para otros módulos: import { patientAccess } from './patients.js'
export async function patientAccess(req, id) {
  const p = Number.isInteger(id) && id > 0 && id < 2 ** 31 ? await get('SELECT p.*, o.trade_name org_name FROM patients p JOIN organizations o ON o.id=p.org_id WHERE p.id=?', id) : null;
  if (!p) fail(404, 'Paciente no encontrado');
  if (req.user.global || p.org_id === req.user.org_id) return { patient: p, access: 'own' };
  const a = await db().patient_access.findFirst({ where: { patient_id: id, requesting_org_id: req.user.org_id, status: 'active', expires_at: { gt: ts() } },
    orderBy: { expires_at: 'desc' }, select: { id: true, expires_at: true } });
  if (!a) fail(404, 'Paciente no encontrado');
  return { patient: p, access: 'shared', shared_until: a.expires_at, access_id: a.id };
}

const DOC_TYPES = ['CI', 'PAS', 'CE', 'OTRO'];
const PatientSchema = z.object({
  doc_type: z.enum(DOC_TYPES).default('CI'),
  doc_number: zx.str(),
  first_name: zx.str(),
  last_name: zx.str(),
  birth_date: zx.date.nullish(),
  sex: z.enum(['F', 'M', 'X']).nullish(),
  phone: zx.opt, email: zx.opt, address: zx.opt,
  emergency_name: zx.opt, emergency_phone: zx.opt, emergency_relation: zx.opt,
});
const FIELDS = Object.keys(PatientSchema.shape);
const fields = d => Object.fromEntries(FIELDS.map(f => [f, d[f] ?? null]));

const dupOf = async (org_id, doc_type, doc_number, exclude = 0) => {
  const p = await db().patients.findFirst({ where: { org_id, doc_type: String(doc_type), doc_number: String(doc_number).trim(), id: { not: Math.trunc(exclude) || 0 } },
    select: { id: true, first_name: true, last_name: true } });
  return p && { id: p.id, name: `${p.first_name} ${p.last_name}` };
};

export default async function (app) {
  // Búsqueda (RF-21). Sin ?page → arreglo (API compartida). Con ?page → { rows, total, page, size }.
  app.get('/api/patients', { preHandler: guard('patients.read') }, async req => {
    const q = String(req.query.q || '').trim(), like = `%${q}%`;
    const where = `${orgScope(req, 'p')} AND (?::text = '' OR p.first_name||' '||p.last_name ILIKE ? OR p.last_name||' '||p.first_name ILIKE ? OR p.doc_number ILIKE ?)`;
    const args = [q, like, like, like];
    const cols = `p.id, p.org_id, p.doc_type, p.doc_number, p.first_name, p.last_name, p.birth_date, p.sex, p.phone, p.email`;
    if (req.query.page == null) return all(`SELECT ${cols} FROM patients p WHERE ${where} ORDER BY p.last_name, p.first_name LIMIT 50`, ...args);
    const { size, offset } = pageOf(req.query);
    const rows = await all(`SELECT ${cols} FROM patients p WHERE ${where} ORDER BY p.last_name, p.first_name LIMIT ? OFFSET ?`, ...args, size, offset);
    const { n } = await get(`SELECT COUNT(*) n FROM patients p WHERE ${where}`, ...args);
    return { rows, total: n, page: Number(req.query.page) || 1, size };
  });

  // Detección de duplicado (RF-22): ?doc_type&doc_number[&exclude=id]
  app.get('/api/patients/check', { preHandler: guard('patients.read') }, async req => {
    const { doc_type = 'CI', doc_number = '', exclude } = req.query;
    if (!String(doc_number).trim()) return { exists: false };
    const p = await dupOf(req.user.org_id, doc_type, doc_number, exclude);
    return p ? { exists: true, patient: p } : { exists: false };
  });

  // Ficha (RF-23)
  app.get('/api/patients/:id', { preHandler: guard('patients.read') }, async req => {
    const { patient, access, shared_until } = await patientAccess(req, Number(req.params.id));
    const id = patient.id, out = { patient, access, shared_until: shared_until ?? null };
    if (can(req.user, 'clinical.read') && req.user.phi >= 2) {
      out.clinical = {
        allergies: await db().allergies.findMany({ where: { patient_id: id }, select: { id: true, substance: true, reaction: true, severity: true }, orderBy: { created_at: 'desc' } }),
        antecedents: await db().antecedents.findMany({ where: { patient_id: id }, select: { id: true, kind: true, description: true }, orderBy: [{ kind: 'asc' }, { created_at: 'desc' }] }),
        chronic: await all(`SELECT d.icd10_code code, i.description, MAX(e.started_at) last_seen FROM diagnoses d
          JOIN encounters e ON e.id=d.encounter_id JOIN icd10 i ON i.code=d.icd10_code
          WHERE e.patient_id=? AND d.is_chronic=1 AND e.status<>'anulado' GROUP BY d.icd10_code, i.description ORDER BY i.description`, id),
      };
      out.encounters = await all(`SELECT e.id, e.started_at, e.reason, e.status, u.full_name professional,
          (SELECT d.icd10_code||' '||i.description FROM diagnoses d JOIN icd10 i ON i.code=d.icd10_code WHERE d.encounter_id=e.id AND d.is_primary=1) diagnosis
        FROM encounters e LEFT JOIN professionals pr ON pr.id=e.professional_id LEFT JOIN users u ON u.id=pr.user_id
        WHERE e.patient_id=? ORDER BY e.started_at DESC LIMIT 5`, id);
    }
    await audit(req, { area: 'pacientes', action: 'ver_ficha', patient_id: id, detail: access === 'shared' ? { acceso: 'entre_centros' } : undefined });
    return out;
  });

  app.post('/api/patients', { preHandler: guard('patients.write') }, async req => {
    const d = parse(PatientSchema, req.body);
    const dup = await dupOf(req.user.org_id, d.doc_type, d.doc_number);
    if (dup) { await audit(req, { area: 'pacientes', action: 'crear', result: 'denied', detail: `duplicado de ${dup.id}`, patient_id: dup.id }); fail(409, `Ya existe un paciente con ese documento: ${dup.name}`); }
    const { id } = await db().patients.create({ data: { org_id: req.user.org_id, ...fields(d) } });
    await audit(req, { area: 'pacientes', action: 'crear', patient_id: id });
    return { id };
  });

  app.put('/api/patients/:id', { preHandler: guard('patients.write') }, async req => {
    const { patient, access } = await patientAccess(req, Number(req.params.id));
    if (access !== 'own') fail(403, 'Paciente de otra organización: solo lectura');
    const d = parse(PatientSchema, req.body);
    const dup = await dupOf(patient.org_id, d.doc_type, d.doc_number, patient.id);
    if (dup) fail(409, `Ya existe un paciente con ese documento: ${dup.name}`);
    await db().patients.update({ where: { id: patient.id }, data: fields(d) });
    const changed = FIELDS.filter(f => (patient[f] ?? null) !== (d[f] ?? null));
    await audit(req, { area: 'pacientes', action: 'editar', patient_id: patient.id, detail: { campos: changed } });
    return { id: patient.id };
  });
}
