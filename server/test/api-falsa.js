// Sustituye la API de Claude: tarda FAKE_API_MS y falla. Así las pruebas no gastan
// llamadas y usan las listas de reserva.
const realFetch = global.fetch;
global.fetch = async (url, opts) => {
  if (!String(url).includes('api.anthropic.com')) return realFetch(url, opts);
  await new Promise(r => setTimeout(r, Number(process.env.FAKE_API_MS) || 0));
  return { ok: false, status: 529 };
};
