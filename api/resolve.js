import { resolveShopeeLink } from './_lib/common.js';

// Teste público e sem segredos: só diz qual produto um link da Shopee aponta
export default async function handler(req, res) {
  res.setHeader('cache-control', 'no-store');
  try {
    const link = String(req.query.link || '');
    if (!/^https?:\/\/([a-z]+\.)?(shopee\.com\.br|shp\.ee)\//i.test(link)) return res.status(400).json({ error: 'só links da Shopee' });
    const r = await resolveShopeeLink(link);
    res.json({ ok: true, shopId: r.shopId, itemId: r.itemId });
  } catch (e) {
    res.status(200).json({ ok: false, error: e.message });
  }
}
