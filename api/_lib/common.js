import crypto from 'node:crypto';

export const VOICES = {
  pro: { id: 'Y7hWg8PHPCaC5ge9JbiV', label: 'Thamirys (profissional)' },
  clone: { id: 'lbBFqmcgxS8M8Xboc5AC', label: 'Thamirys (clone rápido)' },
};

export function checkPin(req, res) {
  const pin = process.env.APP_PIN;
  const got = req.headers['x-app-pin'] || '';
  if (!pin || got.length !== pin.length || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(pin))) {
    res.status(401).json({ error: 'PIN inválido' });
    return false;
  }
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
export async function resolveShopeeLink(link) {
  let url = String(link || '').trim();
  const m0 = url.match(/https?:\/\/\S+/);
  if (m0) url = m0[0];
  if (!/^https?:\/\//.test(url)) url = 'https://' + url;
  const seen = [];
  for (let i = 0; i < 8; i++) {
    seen.push(url);
    const ids = extractIds(url);
    if (ids) return { ...ids, url };
    const r = await fetch(url, { redirect: 'manual', headers: { 'user-agent': BROWSER_UA } });
    const loc = r.headers.get('location');
    if (loc) { url = new URL(loc, url).toString(); continue; }
    // alguns encurtadores devolvem HTML com o link dentro
    const html = await r.text();
    const inner = html.match(/https?:\/\/shopee\.com\.br\/[^"'<> ]+/);
    if (inner) { url = inner[0].replace(/&amp;/g, '&'); continue; }
    break;
  }
  throw new Error('Não consegui achar o produto nesse link. Copie o link direto do app da Shopee (Compartilhar › Copiar link).');
}

export function extractIds(url) {
  const u = decodeURIComponent(url);
  let m = u.match(/[-.]i\.(\d+)\.(\d+)/);
  if (m) return { shopId: m[1], itemId: m[2] };
  m = u.match(/\/product\/(\d+)\/(\d+)/);
  if (m) return { shopId: m[1], itemId: m[2] };
  m = u.match(/[?&]shopid=(\d+).*?[?&]itemid=(\d+)/i) || u.match(/shop_id=(\d+).*?item_id=(\d+)/i);
  if (m) return { shopId: m[1], itemId: m[2] };
  return null;
}

export async function shopeeAffiliate(query, variables = {}) {
  const appId = process.env.SHOPEE_APP_ID, secret = process.env.SHOPEE_SECRET;
  if (!appId || !secret) throw new Error('Credenciais da Shopee não configuradas');
  const ts = Math.floor(Date.now() / 1000).toString();
  const payload = JSON.stringify({ query, variables });
  const sig = crypto.createHash('sha256').update(appId + ts + payload + secret).digest('hex');
  const r = await fetch('https://open-api.affiliate.shopee.com.br/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `SHA256 Credential=${appId}, Timestamp=${ts}, Signature=${sig}` },
    body: payload,
  });
  const j = await r.json();
  if (j.errors) throw new Error('Shopee: ' + JSON.stringify(j.errors).slice(0, 300));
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

// ---------- IA (Vercel AI Gateway) ----------
export async function aiText({ system, prompt, model = 'anthropic/claude-sonnet-5.5', maxTokens = 1200 }) {
  let token = process.env.AI_GATEWAY_API_KEY;
  if (!token) {
    const { getVercelOidcToken } = await import('@vercel/functions/oidc');
    token = await getVercelOidcToken();
  }
  const models = [model, 'anthropic/claude-haiku-5.5'];
  let lastErr;
  for (const m of models) {
    const r = await fetch('https://ai-gateway.vercel.sh/v1/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ model: m, max_tokens: maxTokens, temperature: 0.9, messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }] }),
    });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j.choices?.[0]?.message?.content) return j.choices[0].message.content;
    lastErr = new Error(`IA (${m}) ${r.status}: ${JSON.stringify(j).slice(0, 300)}`);
  }
  throw lastErr;
}

// ---------- ElevenLabs ----------
export async function tts({ text, voice = 'pro', speed = 1.05 }) {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) throw new Error('Chave do ElevenLabs não configurada');
  const v = VOICES[voice] || VOICES.pro;
  const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${v.id}/with-timestamps?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'xi-api-key': key, 'content-type': 'application/json' },
    body: JSON.stringify({
      text, model_id: 'eleven_multilingual_v2',
      voice_settings: { stability: 0.45, similarity_boost: 0.85, style: 0.25, use_speaker_boost: true, speed: Math.min(1.2, Math.max(0.8, speed)) },
    }),
  });
  if (!r.ok) {
    const t = await r.text();
    if (r.status === 401) throw new Error('ElevenLabs recusou a chave (401).');
    if (/quota|credits/i.test(t)) throw new Error('Acabaram os créditos do ElevenLabs.');
    throw new Error(`ElevenLabs ${r.status}: ${t.slice(0, 200)}`);
  }
  const j = await r.json();
  return { audio: Buffer.from(j.audio_base64, 'base64'), alignment: j.alignment || j.normalized_alignment };
}
