import { checkPin, readJson, aiText } from './_lib/common.js';
import { pickHooks, BANIDOS, CTAS, HOOKS } from './_lib/hooks.js';
import { limparMarca, blocoMarca, termosProibidos, comHashtags } from './_lib/marca.js';

const SYSTEM = `Você é a roteirista dos vídeos de achadinhos da Shopee da Thamirys, criadora brasileira que narra com a própria voz.
Regras da fala:
- Português do Brasil, primeira pessoa no feminino, tom de amiga contando uma descoberta. Frases curtas, fáceis de falar.
- Sem emojis, hashtags, asteriscos ou marcações na fala. Números por extenso ("quatro vírgula oito", "menos de setenta reais").
- A PRIMEIRA frase é o gancho. Use o TIPO de gancho indicado e adapte um dos exemplos ao produto (pode reescrever, mas mantenha a ideia). Nunca comece com "gente, olha o que eu achei" nem variações disso.
- Depois do gancho: 2 ou 3 benefícios concretos que estejam nos dados do produto. Não invente medidas, especificações ou promessas. Sem urgência falsa ("últimas unidades", "só hoje").
- Prova social só com os números dados (nota, vendidos). Preço só se vier nos dados.
- Feche com a chamada para ação pedida, com essas palavras ou bem parecidas.
- Tamanho: entre 50 e 80 palavras.
Legenda da Shopee Vídeo: 1ª linha com o nome do produto nas palavras que o comprador digita na busca (até 90 caracteres), 2ª linha com 1 benefício + 1 emoji, 3ª linha a chamada para ação, 4ª linha de 3 a 5 hashtags (#achadinhos #shopee e as do tipo de produto). Sem link (a Shopee liga o produto sozinha).
Texto de WhatsApp: formatação do WhatsApp (*negrito* com um asterisco, ~riscado~), emojis com moderação: 1ª linha emoji + *nome curto*; linha vazia; 2 linhas "✅ benefício"; se houver nota/vendidos, "⭐ Nota X · +N vendidos"; linha vazia; "💰 *R$ X*" se houver preço; NÃO escreva o link (o app coloca).
Letreiros (para o modelo Vitrine): 2 ou 3 benefícios em letras grandes. Cada um: "na_palavra" = UMA palavra copiada exatamente do roteiro (onde o letreiro entra, na ordem da fala, sem repetir), "l1" = linha de cima até 18 caracteres, "l2" = destaque até 14 caracteres. Não use preço, nota nem vendidos (já têm selo próprio).
Responda SOMENTE com JSON válido:
{"gancho_tipo":"tipo usado","gancho":"texto de 2 a 5 palavras para aparecer escrito no topo","roteiro":"fala completa","legenda_shopee":"...","whatsapp":"...","placas":[{"na_palavra":"...","l1":"...","l2":"..."}]}`;

const brl = (v) => `R$ ${Number(v).toFixed(2).replace('.', ',')}`;

export default async function handler(req, res) {
  if (!(await checkPin(req, res))) return;
  try {
    const { product = {}, cta = 'sacolinha', ctaTexto: ctaLivre = '', recentes = [], anterior = '', estilo = '', modo = '', marca: marcaBruta } = await readJson(req);
    const marca = limparMarca(marcaBruta);
    const ctaTexto = cta === 'marca' ? marca.cta || ctaLivre : ctaLivre;
    const c = CTAS[cta] || { fala: ctaTexto || CTAS.sacolinha.fala, escrita: (ctaTexto || '').toUpperCase().slice(0, 30) };
    const opcoes = pickHooks(Array.isArray(recentes) ? recentes.slice(-4) : []);
    const dados = {
      nome: product.name, loja: product.shopName,
      preco: product.price ? (product.priceMax > product.price ? `a partir de ${brl(product.price)}` : brl(product.price)) : null,
      desconto: product.discount ? `${product.discount}%` : null,
      vendidos: product.sales || null, nota: product.rating ? Number(product.rating).toFixed(1) : null,
    };
    const prompt = `Dados do produto (os únicos fatos que você pode usar): ${JSON.stringify(dados)}
Tipos de gancho para escolher UM (com exemplos): ${JSON.stringify(opcoes)}
Chamada para ação: "${c.fala}".
${estilo ? `Estilo pedido: ${estilo}.` : ''}
${anterior ? `Escreva uma versão DIFERENTE desta, com outro gancho: ${anterior}` : ''}
${blocoMarca(marca)}
${modo === 'ugc' ? 'MODO UGC: ela fala olhando para a câmera, segurando o produto, em 3 cenas de 8 segundos. Devolva também "falas": exatamente 3 frases, cada uma com NO MÁXIMO 16 palavras; a 1ª é o gancho, a 2ª benefício ou prova, a 3ª traz a chamada para ação. "roteiro" = as 3 falas juntas.' : ''}`;
    let j;
    const proibidos = termosProibidos(marca);
    const pedir = async (p) => {
      const txt = await aiText({ system: SYSTEM, prompt: p });
      const m = txt.match(/\{[\s\S]*\}/);
      const r = JSON.parse(m ? m[0] : txt);
      if (!r.roteiro) throw new Error('vazio');
      const ini = r.roteiro.toLowerCase().slice(0, 40);
      if (BANIDOS.some((b) => ini.includes(b))) throw new Error('gancho proibido');
      return r;
    };
    const usados = (r) => { const t = [r.roteiro, r.legenda_shopee, r.whatsapp, ...(r.falas || [])].join(' ').toLowerCase(); return proibidos.filter((p) => t.includes(p)); };
    try {
      j = await pedir(prompt);
      // se usou algo que ela proibiu no perfil, pede de novo uma vez dizendo o que tirar
      const ruins = usados(j);
      if (ruins.length) {
        console.log('usou termo proibido, refazendo:', ruins);
        const j2 = await pedir(`${prompt}\nATENÇÃO: a versão anterior usou termos proibidos (${ruins.join(', ')}). Escreva outra sem eles.`).catch(() => null);
        if (j2 && usados(j2).length < ruins.length) j = j2;
      }
    } catch (e) {
      console.log('IA falhou, usando modelo pronto:', e.message);
      j = modelo(product, c, opcoes[0]);
    }
    const link = product.offerLink || '';
    const whatsapp = [String(j.whatsapp || '').replace(/https?:\/\/\S+/g, '').trim(),
      dados.preco ? '_preço visto em ' + new Date().toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' }) + ', pode mudar_' : '',
      link ? `👉 Compre aqui: ${link}` : ''].filter(Boolean).join('\n\n');
    res.json({
      hook: j.gancho || '', hookTipo: j.gancho_tipo || opcoes[0].tipo, script: j.roteiro || '',
      caption: comHashtags(String(j.legenda_shopee || '').trim(), marca), whatsapp, ctaEscrita: c.escrita,
      falas: modo === 'ugc' ? falasDe(j) : undefined,
      placas: Array.isArray(j.placas) ? j.placas.filter((x) => x && x.na_palavra && x.l2).slice(0, 4) : [],
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Não consegui escrever o roteiro agora: ' + e.message });
  }
}

// Roteiro de reserva quando a IA não responde
export function modelo(p, c, op) {
  const nome = String(p.name || 'esse produto').split(/[,|\-–]/)[0].trim().split(' ').slice(0, 6).join(' ');
  const simples = [...op.exemplos, ...Object.values(HOOKS).flat().sort(() => Math.random() - 0.5)].filter((h) => !/\{(?!p\})/.test(h));
  const g = simples[0].replace(/\{p\}/g, nome.split(' ').slice(0, 3).join(' ').toLowerCase());
  const preco = p.price ? ` E tá saindo por menos de ${Math.ceil(p.price)} reais.` : '';
  const prova = p.sales > 100 ? ` Já são mais de ${Number(p.sales).toLocaleString('pt-BR')} vendidos.` : '';
  return {
    gancho_tipo: op.tipo, gancho: nome.split(' ').slice(0, 3).join(' ').toUpperCase(),
    roteiro: `${g} É ${nome}: bonito, prático e facilita demais o dia a dia.${prova}${preco} Se quiser o seu, ${c.fala}!`,
    legenda_shopee: `${nome}\nFacilita o dia a dia ✨\n${c.escrita}\n#achadinhos #shopee #achadosdashopee #comprinhas`,
    whatsapp: `🛍️ *${nome}*\n\n✅ Prático no dia a dia${p.rating ? `\n⭐ Nota ${Number(p.rating).toFixed(1)}${p.sales ? ` · +${Number(p.sales).toLocaleString('pt-BR')} vendidos` : ''}` : ''}${p.price ? `\n\n💰 *${brl(p.price)}*` : ''}`,
  };
}

// 3 falas curtas (uma por cena de 8 s) para o modo UGC
function falasDe(j) {
  let f = Array.isArray(j.falas) ? j.falas.map((x) => String(x).trim()).filter(Boolean) : [];
  if (f.length < 2) {
    const frases = String(j.roteiro || '').match(/[^.!?]+[.!?]*/g)?.map((x) => x.trim()).filter(Boolean) || [];
    f = []; let cur = '';
    for (const fr of frases) {
      if (cur && (cur + ' ' + fr).split(/\s+/).length > 16) { f.push(cur); cur = fr; } else cur = (cur + ' ' + fr).trim();
    }
    if (cur) f.push(cur);
  }
  return f.slice(0, 4);
}
