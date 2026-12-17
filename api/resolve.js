import { resolveShopeeLink, shopeeMedia } from './_lib/common.js';

// Teste público e sem segredos: diz qual produto um link da Shopee aponta e quantas fotos/vídeos o app consegue pegar
export default async function handler(req, res) {
  res.setHeader('cache-control', 'no-store');
  try {
    const link = String(req.query.link || '');
    if (!/^https?:\/\/([a-z]+\.)?(shopee\.com\.br|shp\.ee)\//i.test(link)) return res.status(400).json({ error: 'só links da Shopee' });
    const r = await resolveShopeeLink(link);
    const m = await shopeeMedia(r);
    res.json({ ok: true, shopId: r.shopId, itemId: r.itemId, images: m.images.length, videos: m.videos.length, tried: m.tried });
  } catch (e) {
    res.status(200).json({ ok: false, error: e.message });
  }
}
