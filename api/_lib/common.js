import { vault, pinOk, usePin } from './vault.js';

export const VOICES = {
  pro: { id: 'Y7hWg8PHPCaC5ge9JbiV', label: 'Thamirys (profissional)' },
  clone: { id: 'lbBFqmcgxS8M8Xboc5AC', label: 'Thamirys (clone rápido)' },
};

export async function checkPin(req, res) {
  const pin = String(req.headers['x-app-pin'] || req.query?.pin || '');
  if (!(await pinOk(pin))) { res.status(401).json({ error: 'PIN inválido' }); return false; }
  usePin(pin);
  return true;
}

export async function readJson(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return JSON.parse(Buffer.concat(chunks).toString() || '{}');
}

export const BROWSER_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

// ---------- Shopee ----------
const DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const SHOPEE_HOST = /(^|\.)shopee\.com\.br$|(^|\.)shp\.ee$/i;

function unescapeHtml(h) {
  return h.replace(/\\u002F/gi, '/').replace(/\\x2F/gi, '/').replace(/\\\//g, '/').replace(/%2F/gi, '/').replace(/%3A/gi, ':').replace(/%3F/gi, '?').replace(/%3D/gi, '=').replace(/%26/gi, '&').replace(/&amp;/g, '&');
}

// Segue o link (curto ou não) até achar shopId/itemId. Tenta como computador e como celular.
export async function resolveShopeeLink(link) {
  let start = String(link || '').trim();
  const m0 = start.match(/https?:\/\/\S+/);
  if (m0) start = m0[0];
  if (!/^https?:\/\//.test(start)) start = 'https://' + start;
  const trail = [];
  for (const ua of [DESKTOP_UA, BROWSER_UA, 'facebookexternalhit/1.1']) {
    let url = start;
    for (let i = 0; i < 8; i++) {
      const ids = extractIds(url);
      if (ids) return { ...ids, url };
      let host;
      try { host = new URL(url).host; } catch { break; }
      if (!SHOPEE_HOST.test(host)) { trail.push('fora da shopee ' + host); break; }
      let r;
      try { r = await fetch(url, { redirect: 'manual', headers: { 'user-agent': ua, 'accept-language': 'pt-BR,pt;q=0.9', accept: 'text/html,application/xhtml+xml,*/*' } }); }
      catch (e) { trail.push('erro ' + e.message); break; }
      const loc = r.headers.get('location');
      trail.push(`${ua.slice(0, 7)} ${r.status} ${host}${loc ? '>' + loc.slice(0, 60) : ''}`);
      if (loc) { url = new URL(loc, url).toString(); continue; }
      const html = unescapeHtml(await r.text());
      const cands = (html.match(/https?:\/\/(?:[a-z]+\.)?shopee\.com\.br\/[^"'<>\s\\]+/g) || []);
      const best = cands.find((u) => extractIds(u));
      if (best) return { ...extractIds(best), url: best };
      const idsHtml = extractIds(html.slice(0, 300000));
      if (idsHtml) return { ...idsHtml, url };
      const meta = html.match(/http-equiv=["']?refresh["']?[^>]*url=([^"'>\s]+)/i) || html.match(/location(?:\.href)?\s*=\s*["']([^"']+)/i);
      if (meta) { url = new URL(meta[1], url).toString(); continue; }
      break;
    }
  }
  throw new Error(`Não consegui achar o produto nesse link. Copie o link direto do app da Shopee (Compartilhar › Copiar link). [${trail.join(' | ').slice(0, 300)}]`);
}

export function extractIds(text) {
  let u = String(text);
  for (let k = 0; k < 3; k++) { try { const d = decodeURIComponent(u); if (d === u) break; u = d; } catch { break; } }
  const pats = [
    /[-.]i\.(\d{3,})\.(\d{3,})/,
    /\/product\/(\d{3,})\/(\d{3,})/,
    /shopee\.com\.br\/(?:[a-z_-]+\/)?(?:opaanlp|product|universal-link\/product)\/(\d{3,})\/(\d{3,})/i,
    /\/opaanlp\/(\d{3,})\/(\d{3,})/,
    /[?&]shopid=(\d+)[^#]*?[?&]itemid=(\d+)/i,
    /shop_?id["'=:\s]+(\d{3,})[\s\S]{0,80}?item_?id["'=:\s]+(\d{3,})/i,
  ];
  for (const re of pats) { const m = u.match(re); if (m) return { shopId: m[1], itemId: m[2] }; }
  const r = u.match(/item_?id["'=:\s]+(\d{3,})[\s\S]{0,80}?shop_?id["'=:\s]+(\d{3,})/i);
  if (r) return { shopId: r[2], itemId: r[1] };
  return null;
}

export async function shopeeAffiliate(query, variables = {}) {
  const { json: j } = await vault({ action: 'shopee', query, variables });
  if (j.errors || j.error) throw new Error('Shopee: ' + JSON.stringify(j.errors || j.error).slice(0, 300));
  return j.data;
}

const CDN = 'https://down-br.img.susercontent.com/file/';
export const imgUrl = (h) => (!h ? null : /^https?:/.test(h) ? h : CDN + h);

// Tenta buscar todas as fotos e vídeos do produto (a API de afiliados só dá 1 foto)
export async function shopeeMedia({ shopId, itemId }) {
  const out = { images: [], videos: [], tried: [] };
  const headers = {
    'user-agent': BROWSER_UA, 'accept': 'application/json', 'accept-language': 'pt-BR,pt;q=0.9',
    'x-api-source': 'rweb', 'x-shopee-language': 'pt-BR', 'referer': `https://shopee.com.br/product/${shopId}/${itemId}`,
  };
  const tries = [
    `https://shopee.com.br/api/v4/pdp/get_pc?item_id=${itemId}&shop_id=${shopId}&tz_offset_minutes=-180&detail_level=0`,
    `https://shopee.com.br/api/v4/item/get?itemid=${itemId}&shopid=${shopId}`,
    `https://shopee.com.br/api/v4/pdp/get_rw?item_id=${itemId}&shop_id=${shopId}`,
  ];
  for (const u of tries) {
    try {
      const r = await fetch(u, { headers });
      const t = await r.text();
      out.tried.push(`${r.status} ${u.split('?')[0].split('/').slice(-2).join('/')} ${t.slice(0, 80)}`);
      if (!r.ok) continue;
      const j = JSON.parse(t);
      const item = j?.data?.item || j?.item || j?.data;
      if (!item) continue;
      collectFromItem(item, out);
      if (out.images.length > 1) return out;
    } catch (e) { out.tried.push('erro ' + e.message); }
  }
  // HTML para robôs (às vezes traz JSON-LD e og:image/og:video)
  for (const ua of ['facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)', 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)']) {
    try {
      const r = await fetch(`https://shopee.com.br/product/${shopId}/${itemId}`, { headers: { 'user-agent': ua, 'accept-language': 'pt-BR' } });
      const html = await r.text();
      out.tried.push(`${r.status} html(${ua.slice(0, 12)}) ${html.length}b`);
      const imgs = [...html.matchAll(/https?:\/\/down-[a-z]+\.img\.susercontent\.com\/file\/[a-z0-9_-]+/gi)].map((m) => m[0]);
      const vids = [...html.matchAll(/https?:\/\/[a-z0-9.-]*(?:susercontent|shopee)[a-z0-9.-]*\/[^"'\s<>]+?\.mp4[^"'\s<>]*/gi)].map((m) => m[0].replace(/\\u002F/g, '/').replace(/&amp;/g, '&'));
      for (const i of imgs) if (!out.images.includes(i)) out.images.push(i);
      for (const v of vids) if (!out.videos.includes(v)) out.videos.push(v);
      if (out.images.length > 1 || out.videos.length) break;
    } catch (e) { out.tried.push('erro html ' + e.message); }
  }
  // A Shopee bloqueia o servidor (403): pede ao cofre, que abre a página num navegador de verdade.
  if (out.images.length < 2 && !out.videos.length) {
    try {
      const r = await vault({ action: 'media', shopId, itemId });
      out.tried.push(`${r.status} cofre media ${r.json?.error || ''}`.trim());
      for (const i of r.json?.images || []) if (!out.images.includes(i)) out.images.push(i);
      for (const v of r.json?.videos || []) if (!out.videos.includes(v)) out.videos.push(v);
    } catch (e) { out.tried.push('erro cofre media ' + e.message); }
  }
  return out;
}

function collectFromItem(item, out) {
  const imgs = item.images || item.product_images?.images || [];
  for (const h of imgs) { const u = imgUrl(h); if (u && !out.images.includes(u)) out.images.push(u); }
  const vl = item.video_info_list || item.product_images?.video || [];
  for (const v of [].concat(vl || [])) {
    const fmt = v?.formats?.sort?.((a, b) => (b.height || 0) - (a.height || 0))?.[0];
    const u = fmt?.url || v?.default_format?.url || v?.video_url || v?.url;
    if (u && !out.videos.includes(u)) out.videos.push(u);
  }
  for (const m of item.models || item.tier_variations?.flatMap?.((t) => t.images || []) || []) {
    const u = imgUrl(typeof m === 'string' ? m : m?.image);
    if (u && !out.images.includes(u)) out.images.push(u);
  }
}

// ---------- IA: Vercel AI Gateway (sem chave, via OIDC) e, se falhar, uma IA gratuita ----------
export async function aiText({ system, prompt, model = 'anthropic/claude-sonnet-5.5', maxTokens = 1200 }) {
  let lastErr;
  try {
    let token = process.env.AI_GATEWAY_API_KEY;
    if (!token) { const { getVercelOidcToken } = await import('@vercel/functions/oidc'); token = await getVercelOidcToken(); }
    for (const m of [model, 'anthropic/claude-haiku-5.5']) {
      const r = await fetch('https://ai-gateway.vercel.sh/v1/chat/completions', {
        method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ model: m, max_tokens: maxTokens, temperature: 0.9, messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }] }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.choices?.[0]?.message?.content) return j.choices[0].message.content;
      lastErr = new Error(`IA (${m}) ${r.status}`);
    }
  } catch (e) { lastErr = e; }
  for (const model of ['openai', 'openai-fast', 'mistral']) {
    try {
      const r = await fetch('https://text.pollinations.ai/openai', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model, max_tokens: maxTokens, temperature: 0.9, messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }] }),
        signal: AbortSignal.timeout(45000),
      });
      const j = await r.json().catch(() => ({}));
      const c = j.choices?.[0]?.message?.content;
      if (r.ok && c) return c;
      lastErr = new Error(`IA ${model} ${r.status}`);
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

// ---------- ElevenLabs ----------
export async function tts({ text, voice = 'clone', speed = 1.05 }) {
  const body = {
    text, model_id: 'eleven_multilingual_v2',
    voice_settings: { stability: 0.45, similarity_boost: 0.85, style: 0.25, use_speaker_boost: true, speed: Math.min(1.2, Math.max(0.8, speed)) },
  };
  const { ok, status, json: j } = await vault({ action: 'tts', voice: VOICES[voice] ? voice : 'clone', body });
  if (!ok) {
    const t = JSON.stringify(j);
    if (/não configurada/.test(t)) throw new Error('Chave do ElevenLabs não configurada');
    if (status === 401 || /invalid_api_key/.test(t)) throw new Error('ElevenLabs recusou a chave.');
    if (/quota|credits/i.test(t)) throw new Error('Acabaram os créditos do ElevenLabs.');
    throw new Error(`ElevenLabs ${status}: ${t.slice(0, 200)}`);
  }
  return { audio: Buffer.from(j.audio_base64, 'base64'), alignment: j.alignment || j.normalized_alignment };
}
