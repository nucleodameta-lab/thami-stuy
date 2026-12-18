import { list, put, del } from './_lib/blob.js';
import { checkPin, readJson } from './_lib/common.js';
import { limparMarca } from './_lib/marca.js';

// Perfil da Thamirys: 5 fotos dela, avatares salvos, "meus modelos" de prompt e o perfil da marca (tom, público, proibidos...).
async function load() {
  const { blobs } = await list({ prefix: 'perfil/' });
  const cfg = blobs.filter((b) => /perfil\/config-\d+/.test(b.pathname)).sort((a, b) => b.pathname.localeCompare(a.pathname));
  if (!cfg[0]) return { data: { fotos: {}, avatares: [], modelos: [] }, old: [] };
  const data = await (await fetch(cfg[0].url, { cache: 'no-store' })).json().catch(() => ({}));
  return { data: { fotos: {}, avatares: [], modelos: [], ...data }, old: cfg.slice(1) };
}

const clean = (u) => (typeof u === 'string' && /^https:\/\//.test(u) ? u.slice(0, 600) : null);

export default async function handler(req, res) {
  if (!(await checkPin(req, res))) return;
  try {
    const { data, old } = await load();
    if (req.method === 'GET') { res.setHeader('cache-control', 'no-store'); return res.json(data); }
    const b = await readJson(req);
    const next = {
      fotos: Object.fromEntries(['frente', 'direito', 'esquerdo', 'perfil', 'corpo'].map((k) => [k, clean(b.fotos?.[k] ?? data.fotos[k])]).filter(([, v]) => v)),
      avatares: (Array.isArray(b.avatares) ? b.avatares : data.avatares).map((a) => ({ url: clean(a?.url), nome: String(a?.nome || 'Avatar').slice(0, 40) })).filter((a) => a.url).slice(0, 30),
      marca: limparMarca(b.marca && typeof b.marca === 'object' ? b.marca : data.marca),
      modelos: (Array.isArray(b.modelos) ? b.modelos : data.modelos).map((m) => ({ id: String(m?.id || Date.now()).slice(0, 20), nome: String(m?.nome || 'Meu modelo').slice(0, 50), prompt: String(m?.prompt || '').slice(0, 6000) })).filter((m) => m.prompt).slice(0, 40),
    };
    await put(`perfil/config-${Date.now()}.json`, JSON.stringify(next), { contentType: 'application/json' });
    if (old.length) del(old.map((o) => o.url)).catch(() => {});
    res.json(next);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}
