import { list } from '@vercel/blob';
import { shopeeAffiliate } from './_lib/common.js';

// Saúde pública: só diz se cada peça está configurada e respondendo (sem segredos)
export default async function handler(req, res) {
  const out = { env: {} };
  for (const k of ['APP_PIN', 'SHOPEE_APP_ID', 'SHOPEE_SECRET', 'ELEVENLABS_API_KEY', 'BLOB_READ_WRITE_TOKEN']) out.env[k] = !!process.env[k];
  try { await list({ limit: 1 }); out.blob = 'ok'; } catch (e) { out.blob = 'erro: ' + e.message.slice(0, 120); }
  try {
    const d = await shopeeAffiliate('{productOfferV2(keyword:"garrafa termica",limit:1,sortType:2){nodes{itemId shopId productLink}}}');
    const n = d?.productOfferV2?.nodes?.[0];
    out.shopee = n ? 'ok' : 'vazio';
    out.sample = n ? { shopId: n.shopId, itemId: n.itemId, link: n.productLink } : null;
  } catch (e) { out.shopee = 'erro: ' + e.message.slice(0, 160); }
  res.setHeader('cache-control', 'no-store');
  res.json(out);
}
