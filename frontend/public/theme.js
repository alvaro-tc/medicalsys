// Aplica el tema guardado antes de pintar (archivo externo para no necesitar 'unsafe-inline' en script-src)
document.documentElement.dataset.theme = localStorage.theme || 'light';
