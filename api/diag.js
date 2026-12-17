import crypto from 'node:crypto';
import { list } from '@vercel/blob';
import { resolveShopeeLink, shopeeAffiliate, shopeeMedia, aiText } from './_lib/common.js';

// Diagnóstico (GET ?pin=...&link=...): confere chaves, armazenamento, Shopee e IA
export default async function handler(req, res) {
  const pin = process.env.APP_PIN || '';
  const got = String(req.query.pin || '');
  if (!pin || got.length !== pin.length || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(pin))) return res.status(401).json({ error: 'pin' });
  const out = { env: {} };
  for (const k of ['APP_PIN', 'SHOPEE_APP_ID', 'SHOPEE_SECRET', 'ELEVENLABS_API_KEY', 'BLOB_READ_WRITE_TOKEN']) out.env[k] = !!process.env[k];
  try { const l = await list({ limit: 1 }); out.blob = 'ok ' + l.blobs.length; } catch (e) { out.blob = 'erro ' + e.message; }
  if (req.query.link) {
    try {
      const ids = await resolveShopeeLink(req.query.link); out.ids = ids;
      const d = await shopeeAffiliate(`query($s:Int64,$i:Int64){productOfferV2(shopId:$s,itemId:$i,limit:1){nodes{productName price imageUrl offerLink}}}`, { s: Number(ids.shopId), i: Number(ids.itemId) });
      out.affiliate = d?.productOfferV2?.nodes?.[0] || d;
      const m = await shopeeMedia(ids); out.media = { images: m.images.length, videos: m.videos.length, tried: m.tried, firstVideo: m.videos[0] };
    } catch (e) { out.shopeeError = e.message; }
  }
  if (req.query.fields) {
    try { out.fields = await shopeeAffiliate('{__type(name:"ProductOfferV2"){fields{name}}}'); } catch (e) { out.fieldsError = e.message; }
  }
  if (req.query.ai) {
    try { out.ai = (await aiText({ system: 'Responda curto.', prompt: 'Diga oi em 3 palavras.', maxTokens: 30 })).slice(0, 80); } catch (e) { out.aiError = e.message; }
  }
  res.setHeader('cache-control', 'no-store');
  res.json(out);
}
