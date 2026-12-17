import { vault, ctx } from './_lib/vault.js';
import { seedAll } from './_lib/music.js';

// Saúde: com ?pin= mostra se cofre, Shopee, ElevenLabs e armazenamento respondem (sem segredos)
export default async function handler(req, res) {
  const out = { server: 'ok' };
  const pin = String(req.query.pin || req.headers['x-app-pin'] || '');
  try {
    const p = await vault({ action: 'ping' }, pin);
    out.vault = p.ok ? 'ok' : 'erro';
    out.eleven = p.json.eleven ? 'ok' : 'falta a chave';
    out.fotos = p.json.firecrawl ? 'ok' : 'falta a chave do Firecrawl';
    const l = await vault({ action: 'list', prefix: 'meta' }, pin);
    out.storage = l.ok ? `ok (${(l.json.blobs || []).length} vídeos)` : 'erro: ' + l.json.error;
    const s = await vault({ action: 'shopee', query: '{productOfferV2(listType:0,sortType:2,page:1,limit:1){nodes{itemId shopId productName}}}' }, pin);
    out.musicas = await ctx.run({ pin }, () => seedAll());
    out.shopee = s.json?.data?.productOfferV2?.nodes?.length ? 'ok' : 'erro: ' + JSON.stringify(s.json).slice(0, 200);
  } catch (e) {
    out.vault = e.status === 401 ? (pin ? 'PIN errado' : 'no ar (mande ?pin= para testar tudo)') : 'erro: ' + e.message;
  }
  res.setHeader('cache-control', 'no-store');
  res.json(out);
}
