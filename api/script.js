import { checkPin, readJson, aiText } from './_lib/common.js';

const SYSTEM = `Você escreve roteiros curtos de vídeo de "achadinho da Shopee" para a Thamirys, uma criadora brasileira que narra os vídeos com a própria voz.
Regras:
- Português do Brasil, tom de amiga animada e natural, primeira pessoa no feminino.
- Frases curtas, fáceis de falar em voz alta. Nada de emojis, hashtags, asteriscos ou marcações no roteiro.
- Comece com um gancho forte nos primeiros 2 segundos (pergunta ou surpresa).
- Fale de 2 ou 3 benefícios concretos que aparecem no nome/dados do produto. Não invente especificações, medidas ou promessas que não estejam nos dados.
- Se houver preço, diga em palavras naturais (ex.: "menos de setenta reais"). Se não houver, não cite preço.
- Termine com chamada para ação: o link está no carrinho / na bio / nos comentários (use a opção pedida).
- Tamanho: entre 55 e 85 palavras (cerca de 25 a 35 segundos falando).
Responda SOMENTE com JSON válido: {"gancho": "texto de 2 a 5 palavras para aparecer escrito no topo do vídeo", "roteiro": "texto completo da narração", "legenda": "legenda para postar com 1 ou 2 emojis, 3 a 5 hashtags e a frase do link"}`;

export default async function handler(req, res) {
  if (!checkPin(req, res)) return;
  try {
    const { product = {}, cta = 'carrinho', estilo = '', anterior = '' } = await readJson(req);
    const dados = {
      nome: product.name, loja: product.shopName,
      preco: product.price ? `R$ ${product.price.toFixed(2).replace('.', ',')}` : null,
      desconto: product.discount ? `${product.discount}%` : null,
      vendidos: product.sales || null, nota: product.rating || null,
    };
    const prompt = `Dados do produto: ${JSON.stringify(dados)}
Chamada para ação: link ${cta === 'bio' ? 'na bio' : cta === 'comentarios' ? 'nos comentários' : 'no carrinho amarelo / carrinho do vídeo'}.
${estilo ? `Estilo pedido: ${estilo}.` : ''}
${anterior ? `Escreva uma versão DIFERENTE desta (outro gancho e outra ordem): ${anterior}` : ''}`;
    const txt = await aiText({ system: SYSTEM, prompt });
    const m = txt.match(/\{[\s\S]*\}/);
    const j = JSON.parse(m ? m[0] : txt);
    res.json({ hook: j.gancho || '', script: j.roteiro || '', caption: j.legenda || '' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Não consegui escrever o roteiro agora: ' + e.message });
  }
}
