// Cliente HTTP. 401 → evento global 'session-expired'; 403 por plan inactivo → 'plan-inactive'. Cada respuesta OK reinicia el temporizador de sesión.
async function request(method, url, body) {
  const r = await fetch(url, {
    method, credentials: 'same-origin',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (r.status === 401 && !url.startsWith('/api/auth/login')) window.dispatchEvent(new Event('session-expired'));
  const data = r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text();
  if (r.status === 403 && /plan activo/.test(data?.error) && !url.startsWith('/api/auth/login')) window.dispatchEvent(new Event('plan-inactive'));
  if (!r.ok) { const e = new Error(data?.error || `Error ${r.status}`); e.status = r.status; throw e; }
  window.dispatchEvent(new Event('api-activity'));
  return data;
}

export const api = {
  get: url => request('GET', url),
  post: (url, body = {}) => request('POST', url, body),
  put: (url, body = {}) => request('PUT', url, body),
  patch: (url, body = {}) => request('PATCH', url, body),
  del: url => request('DELETE', url),
};

// Descargas (CSV / Excel): el servidor responde con Content-Disposition
export const download = url => { window.location.href = url; };

// Arma querystring ignorando vacíos: qs({ q: 'a', page: 2, x: '' }) → '?q=a&page=2'
export const qs = obj => {
  const p = new URLSearchParams(Object.entries(obj).filter(([, v]) => v !== '' && v != null && v !== false));
  const s = p.toString();
  return s ? `?${s}` : '';
};
