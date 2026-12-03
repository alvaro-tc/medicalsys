const parse = d => new Date(d.length <= 10 ? d + 'T00:00' : d.replace(' ', 'T'));

export const fmt = {
  date: d => d ? parse(d).toLocaleDateString('es-BO', { day: '2-digit', month: 'short', year: 'numeric' }) : '—',
  dt: d => d ? parse(d).toLocaleString('es-BO', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—',
  time: d => d ? d.slice(11, 16) : '',
  bob: n => 'Bs ' + Number(n || 0).toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
  age: b => b ? Math.floor((Date.now() - parse(b)) / 31557600000) + ' años' : '—',
};

// Fecha local AAAA-MM-DD (no UTC)
export const todayISO = (d = new Date()) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
export const addDays = (iso, n) => { const d = parse(iso); d.setDate(d.getDate() + n); return todayISO(d); };

// Lee un <form> → objeto. Checkbox → boolean. Vacío → null. name="x[]" → array de valores marcados.
export function formData(form) {
  const o = {};
  for (const el of form.elements) {
    if (!el.name || el.disabled) continue;
    if (el.name.endsWith('[]')) { const k = el.name.slice(0, -2); o[k] ??= []; if (el.type !== 'checkbox' || el.checked) o[k].push(el.value); continue; }
    if (el.type === 'checkbox') o[el.name] = el.checked;
    else if (el.type === 'radio') { if (el.checked) o[el.name] = el.value; }
    else o[el.name] = el.value === '' ? null : el.value;
  }
  return o;
}
