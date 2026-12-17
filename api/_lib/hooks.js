// Banco de ganchos que vendem, por tipo. O roteirista recebe alguns de tipos que não foram usados
// nos últimos vídeos e adapta um ao produto. {p} = produto em poucas palavras.
export const HOOKS = {
  descoberta: [
    'Depois que eu descobri isso na Shopee, nunca mais {acao}.',
    'Não sei como eu vivi até hoje sem esse {p}.',
    'Esse é o achado que mais mudou a minha rotina esse mês.',
    'Eu demorei pra comprar e me arrependi de não ter comprado antes.',
  ],
  preco: [
    'Isso aqui custa menos que um lanche e resolve {problema}.',
    'Para de pagar caro em {categoria}: olha o que eu achei por {preco}.',
    'Se eu te falar o preço disso você não acredita.',
    'Achei a versão barata de {p} que todo mundo quer.',
  ],
  prova: [
    'Mais de {vendidos} pessoas já compraram isso, e agora eu entendi por quê.',
    'Esse é o {categoria} mais vendido da Shopee e eu fui testar.',
    'Nota {nota} com milhares de avaliações. Eu tive que ver de perto.',
  ],
  ceticismo: [
    'Comprei achando que ia ser furada.',
    'Eu jurava que isso era golpe de internet.',
    'Todo mundo falava desse {p} e eu fui conferir se é tudo isso mesmo.',
    'Testei por uma semana pra te contar a verdade.',
  ],
  problema: [
    'Se você sofre com {problema}, assiste até o final.',
    'Quem tem {problema} precisa conhecer isso.',
    'O jeito mais fácil de acabar com {problema} que eu já vi.',
  ],
  segredo: [
    'Ninguém te conta isso sobre {categoria}.',
    'O segredo das meninas que vivem com {resultado}.',
    'Esse é o tipo de coisa que eu só mostro pras amigas.',
  ],
  comando: [
    'Para tudo e olha isso.',
    'Não compra {categoria} antes de ver esse vídeo.',
    'Salva esse vídeo antes que o preço mude.',
  ],
  reacao: [
    'Eu não esperava que fosse tão bom assim.',
    'Chegou hoje e eu já tô apaixonada.',
    'Meu marido riu de mim quando eu comprei, agora ele usa todo dia.',
  ],
};

export const BANIDOS = ['gente, olha o que eu achei', 'olha o que eu achei', 'olha o que achei', 'achadinho da shopee'];

export const CTAS = {
  sacolinha: { fala: 'toca na sacolinha laranja aqui embaixo', escrita: 'TOCA NA SACOLINHA 🛍️' },
  carrinho: { fala: 'o link tá no carrinho aqui do vídeo', escrita: 'LINK NO CARRINHO 🛒' },
  embaixo: { fala: 'o link tá aqui embaixo', escrita: 'LINK AQUI EMBAIXO 👇' },
  bio: { fala: 'o link tá na minha bio', escrita: 'LINK NA BIO' },
  comentarios: { fala: 'comenta EU QUERO que eu te mando o link', escrita: 'COMENTA "EU QUERO"' },
};

export function pickHooks(recent = [], n = 3, rng = Math.random) {
  const tipos = Object.keys(HOOKS);
  const livres = tipos.filter((t) => !recent.includes(t));
  const pool = (livres.length >= n ? livres : tipos).sort(() => rng() - 0.5).slice(0, n);
  return pool.map((t) => ({ tipo: t, exemplos: HOOKS[t].slice().sort(() => rng() - 0.5).slice(0, 2) }));
}
