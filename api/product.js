import { checkPin, readJson, resolveShopeeLink, shopeeAffiliate, shopeeMedia } from './_lib/common.js';

const FIELDS = 'itemId shopId productName price priceMin priceMax priceDiscountRate sales ratingStar commission commissionRate productLink offerLink imageUrl shopName';

export default async function handler(req, res) {
  if (!(await checkPin(req, res))) return;
  try {
    if (req.method === 'GET' && req.query.introspect) {
      const d = await shopeeAffiliate('{__type(name:"ProductOfferV2"){fields{name type{name kind ofType{name}}}}}');
      return res.json(d);
    }
    const { link } = await readJson(req);
    const ids = await resolveShopeeLink(link);
    let p = null;
    try {
      const d = await shopeeAffiliate(`query($s:Int64,$i:Int64){productOfferV2(shopId:$s,itemId:$i,limit:1){nodes{${FIELDS}}}}`, { s: Number(ids.shopId), i: Number(ids.itemId) });
      p = d?.productOfferV2?.nodes?.[0] || null;
    } catch (e) { console.log('afiliado falhou', e.message); }
    const media = await shopeeMedia(ids);
    console.log('midia', JSON.stringify({ ids, imgs: media.images.length, vids: media.videos.length, tried: media.tried }));
    const images = [...new Set([p?.imageUrl, ...media.images].filter(Boolean))].slice(0, 12);
    if (!p && !images.length) throw new Error('Não encontrei esse produto na Shopee. Confira o link.');
    const product = {
      shopId: ids.shopId, itemId: ids.itemId,
      name: p?.productName || '', shopName: p?.shopName || '',
      price: p ? Number(p.priceMin || p.price) : null, priceMax: p ? Number(p.priceMax) : null,
      discount: p ? Number(p.priceDiscountRate) || 0 : 0,
      sales: p ? Number(p.sales) || 0 : 0, rating: p ? Number(p.ratingStar) || 0 : 0,
      offerLink: p?.offerLink || ids.url, commissionRate: p?.commissionRate || null,
    };
    const scenes = [
      ...media.videos.slice(0, 4).map((url) => ({ type: 'video', url, source: 'produto' })),
      ...images.map((url) => ({ type: 'image', url, source: 'produto' })),
    ];
    res.json({ product, scenes, debug: media.tried });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: e.message });
  }
}
