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
  if (!(await checkPin(req, res))) return;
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
    let j;
    try {
      const txt = await aiText({ system: SYSTEM, prompt });
      const m = txt.match(/\{[\s\S]*\}/);
      j = JSON.parse(m ? m[0] : txt);
      if (!j.roteiro) throw new Error('vazio');
    } catch (e) {
      console.log('IA falhou, usando modelo pronto:', e.message);
      j = modelo(product, cta, !!anterior);
    }
    res.json({ hook: j.gancho || '', script: j.roteiro || '', caption: j.legenda || '' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Não consegui escrever o roteiro agora: ' + e.message });
  }
}

// Roteiro de reserva quando a IA não responde
function modelo(p, cta, outra) {
  const nome = String(p.name || 'esse achadinho').split(/[,|\-–]/)[0].trim().split(' ').slice(0, 7).join(' ');
  const onde = cta === 'bio' ? 'na bio' : cta === 'comentarios' ? 'nos comentários' : 'no carrinho';
  const preco = p.price ? ` E o melhor: tá saindo por menos de ${Math.ceil(p.price)} reais.` : '';
  const prova = p.sales > 100 ? ` Já são mais de ${Number(p.sales).toLocaleString('pt-BR')} vendidos, e a avaliação é ótima.` : '';
  const ganchos = ['Gente, olha o que eu achei na Shopee!', 'Para tudo que eu preciso te mostrar isso!', 'Esse achadinho me surpreendeu demais!'];
  const g = ganchos[outra ? Math.floor(Math.random() * 3) : 0];
  return {
    gancho: outra ? 'Olha isso!' : 'Achadinho Shopee',
    roteiro: `${g} É ${nome}. Eu fiquei apaixonada, porque é bonito, prático e resolve a vida no dia a dia.${prova}${preco} Corre que o link tá ${onde}, antes que acabe!`,
    legenda: `Achadinho da Shopee que vale a pena 🛍️✨ Link ${onde}! #achadinhos #shopee #achadosdashopee #comprinhas`,
  };
}
