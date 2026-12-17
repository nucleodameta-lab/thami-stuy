// Modelo "Vitrine Shopee": letreiros grandes, selo de preço, nota, contador de vendidos, botão de CTA e sons.
// Inspirado na skill video-produto-shopee, desenhado em ASS (libass) por cima das cenas.
import { promises as fs } from 'node:fs';

const OR = '#EE4D2D', AM = '#FFD43B', PRETO = '#000000', BRANCO = '#FFFFFF', ESCURO = '#0E0A08';
const c = (hex, a = 0) => { const h = hex.replace('#', ''); return `&H${a.toString(16).padStart(2, '0').toUpperCase()}${h.slice(4, 6)}${h.slice(2, 4)}${h.slice(0, 2)}&`.toUpperCase(); };
const col = (hex) => c(hex).replace(/^&H00/, '&H');
function tm(t) {
  t = Math.max(0, t);
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = Math.floor(t % 60), cs = Math.floor((t % 1) * 100);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}
const esc = (s) => String(s).replace(/[{}\\]/g, '').replace(/\n/g, ' ');
const norm = (w) => w.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
export const brl = (v) => 'R$ ' + Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function vendidosTxt(n) {
  n = Number(n) || 0;
  if (n >= 1e6) return { num: Math.floor(n / 1e5) / 10, unid: 'MI+' };
  if (n >= 1000) return { num: Math.floor(n / 1000), unid: 'MIL+' };
  return { num: n, unid: '+' };
}

// Acha a palavra (ou sequência) na fala; devolve o índice ou -1
export function findWord(words, alvo, desde = 0) {
  const a = String(alvo || '').split(/\s+/).map(norm).filter(Boolean);
  if (!a.length) return -1;
  for (let i = desde; i <= words.length - a.length; i++) {
    if (a.every((x, k) => norm(words[i + k].text) === x)) return i;
  }
  return -1;
}
const findRe = (words, re, desde = 0) => { for (let i = desde; i < words.length; i++) if (re.test(norm(words[i].text))) return i; return -1; };

// Decide quando entra cada coisa a partir da fala gravada
export function planVitrine({ words, product, placas = [], hook, total, lead }) {
  const t = (i) => (i >= 0 ? words[i].start + lead : null);
  const n = words.length;
  // CTA: começo da última frase
  let cta = -1;
  for (let i = n - 2; i > 0; i--) if (/[.!?]$/.test(words[i - 1].text)) { cta = i; break; }
  const ctaT = cta > 0 ? t(cta) : total - 2.2;
  const iPreco = product.price ? findRe(words, /^(reais|real|r)$/) : -1;
  const iNota = product.rating ? findRe(words, /^(nota|estrelas?|avaliac)/) : -1;
  const iVend = product.sales ? findRe(words, /^(vendid|compraram|vendas)/) : -1;
  const sel = {
    preco: product.price ? (iPreco >= 0 ? t(Math.max(0, iPreco - 2)) : Math.min(ctaT - 1, total * 0.3)) : null,
    nota: product.rating >= 3.5 ? (iNota >= 0 ? t(iNota) : Math.min(ctaT - 0.8, total * 0.5)) : null,
    vendidos: product.sales >= 10 ? (iVend >= 0 ? t(Math.max(0, iVend - 3)) : Math.min(ctaT - 0.6, total * 0.6)) : null,
  };
  // letreiros: gancho no começo, depois os da IA que forem achados na fala, nota e vendidos
  const pl = [];
  if (hook) {
    const hw = String(hook).trim().split(/\s+/);
    const k = hw.length > 2 ? Math.max(1, hw.length - 2) : 0;
    pl.push({ a: 0.05, l1: hw.slice(0, k).join(' '), l2: hw.slice(k).join(' ') });
  }
  let desde = 0;
  for (const p of placas.slice(0, 4)) {
    const i = findWord(words, p.na_palavra, desde);
    if (i < 0) continue;
    desde = i; pl.push({ a: t(i) - 0.05, l1: p.l1 || '', l2: p.l2 || '' });
  }
  if (sel.nota) pl.push({ a: sel.nota, l1: 'NOTA', l2: `${Number(product.rating).toFixed(1).replace('.', ',')} DE 5` });
  if (sel.vendidos) { const v = vendidosTxt(product.sales); pl.push({ a: sel.vendidos, l1: 'MAIS DE', l2: `${String(v.num).replace('.', ',')} ${v.unid.replace('+', '')}`.trim() }); }
  pl.sort((x, y) => x.a - y.a);
  const placasT = pl.filter((p, k) => k === 0 || p.a - pl[k - 1].a > 0.9).map((p, k, arr) => ({ ...p, b: Math.min(k + 1 < arr.length ? arr[k + 1].a - 0.02 : ctaT, p.a + 4.5) }))
    .filter((p) => p.b - p.a > 0.4 && p.a < ctaT);
  return { ctaT, sel, placas: placasT };
}

export function buildVitrineAss({ W, H, words, lead, total, product, plan, captions, ctaTexto, slots = [], consultado }) {
  const s = W / 1080, X = (v) => Math.round(v * s), Y = (v) => Math.round(v * s);
  const st = (name, font, size, prim, outl, back, bs, bord, shad, al = 5) =>
    `Style: ${name},${font},${X(size)},${c(prim)},${c(prim)},${c(outl)},${c(back, 0x60)},0,0,0,0,100,100,0,0,${bs},${X(bord)},${X(shad)},${al},0,0,0,1`;
  const L = [
    '[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${W}`, `PlayResY: ${H}`, 'WrapStyle: 2', 'ScaledBorderAndShadow: yes', '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    st('P1', 'Anton', 74, BRANCO, PRETO, PRETO, 1, 6, 0),
    st('P2', 'Anton', 150, AM, PRETO, PRETO, 1, 9, 0),
    st('Glow', 'Anton', 150, OR, OR, OR, 1, 6, 0),
    st('Cap', 'Poppins', 74, BRANCO, PRETO, PRETO, 1, 7, 2),
    st('Preco', 'Anton', 96, OR, AM, PRETO, 3, 26, 0),
    st('PrecoTopo', 'Orbitron', 28, '#1E1400', AM, PRETO, 3, 14, 0),
    st('Pill', 'Anton', 54, AM, ESCURO, PRETO, 3, 22, 0),
    st('Cta', 'Anton', 80, BRANCO, OR, PRETO, 3, 40, 0),
    st('Rot', 'Orbitron', 32, AM, ESCURO, PRETO, 3, 14, 0),
    st('Mono', 'Share Tech Mono', 26, BRANCO, PRETO, PRETO, 1, 0, 0, 6),
    st('Ofe', 'Orbitron', 28, BRANCO, PRETO, PRETO, 1, 0, 0, 4),
    st('Shape', 'Anton', 20, BRANCO, OR, PRETO, 1, 0, 0, 7),
    '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];
  const ev = (layer, a, b, style, text) => { if (b - a > 0.02) L.push(`Dialogue: ${layer},${tm(a)},${tm(b)},${style},,0,0,0,,${text}`); };
  const rect = (x0, y0, x1, y1) => `m ${X(x0)} ${Y(y0)} l ${X(x1)} ${Y(y0)} ${X(x1)} ${Y(y1)} ${X(x0)} ${Y(y1)}`;

  // faixas escuras em cima e embaixo (leitura dos letreiros e da legenda)
  ev(0, 0, total, 'Shape', `{\\an7\\pos(0,0)\\c${col(PRETO)}\\1a&H70&\\bord0\\blur${X(50)}\\p1}${rect(-60, -60, 1140, 430)}{\\p0}`);
  ev(0, 0, total, 'Shape', `{\\an7\\pos(0,0)\\c${col(PRETO)}\\1a&H50&\\bord0\\blur${X(60)}\\p1}${rect(-60, 1430, 1140, 1980)}{\\p0}`);
  // cantos de mira
  const cant = [[30, 30, 1, 1], [1050, 30, -1, 1], [30, 1890, 1, -1], [1050, 1890, -1, -1]];
  for (const [cx, cy, dx, dy] of cant) {
    const p = `m ${X(cx)} ${Y(cy)} l ${X(cx + dx * 100)} ${Y(cy)} ${X(cx + dx * 100)} ${Y(cy + dy * 6)} ${X(cx + dx * 6)} ${Y(cy + dy * 6)} ${X(cx + dx * 6)} ${Y(cy + dy * 100)} ${X(cx)} ${Y(cy + dy * 100)}`;
    ev(1, 0, total, 'Shape', `{\\an7\\pos(0,0)\\c${col(OR)}\\bord0\\fad(400,0)\\p1}${p}{\\p0}`);
  }
  // moldura laranja nas fotos (cartão)
  for (const sl of slots) {
    if (!sl.card) continue;
    const fr = `{\\an7\\pos(0,0)\\1a&HFF&\\3c${col(OR)}\\bord${X(7)}\\fad(250,100)\\p1}${rect(53, 473, 1027, 1447)}{\\p0}`;
    ev(1, sl.a, sl.b, 'Shape', fr);
  }
  // flash laranja no começo
  ev(9, 0, 0.22, 'Shape', `{\\an7\\pos(0,0)\\c${col(OR)}\\1a&H50&\\bord0\\fad(0,200)\\p1}${rect(-10, -10, 1090, 1930)}{\\p0}`);

  // letreiros
  for (const p of plan.placas) {
    const l2 = esc(p.l2).toUpperCase(), l1 = esc(p.l1).toUpperCase();
    const z2 = Math.min(150, Math.floor(940 / Math.max(1, l2.length * 0.5))), z1 = Math.min(74, Math.floor(940 / Math.max(1, l1.length * 0.45)));
    const y2 = l1 ? 135 + z1 * 1.2 : 150;
    const pop = `\\fscx150\\fscy150\\t(0,220,\\fscx100\\fscy100)\\fad(60,120)`;
    if (l1) ev(5, p.a, p.b, 'P1', `{\\an8\\pos(540,135)\\fs${X(z1)}${pop}}${l1}`.replace('pos(540,135)', `pos(${X(540)},${Y(135)})`));
    ev(4, p.a, p.b, 'Glow', `{\\an8\\pos(${X(540)},${Y(y2)})\\fs${X(z2)}\\blur${X(18)}\\1a&H40&\\3a&H40&${pop}}${l2}`);
    ev(5, p.a, p.b, 'P2', `{\\an8\\pos(${X(540)},${Y(y2)})\\fs${X(z2)}${pop}}${l2}`);
    ev(8, p.a + 0.22, p.a + 0.3, 'Shape', `{\\an7\\pos(0,0)\\c${col(BRANCO)}\\1a&HD0&\\bord0\\p1}${rect(-10, -10, 1090, 1930)}{\\p0}`);
  }

  // selo de preço
  if (plan.sel.preco != null) {
    const a = plan.sel.preco, b = total;
    const topo = product.priceMax > product.price ? 'A PARTIR DE' : 'POR APENAS';
    const pop = `\\frz6\\fscx0\\fscy0\\t(0,220,\\fscx112\\fscy112)\\t(220,360,\\fscx100\\fscy100)`;
    ev(6, a, b, 'PrecoTopo', `{\\an2\\pos(${X(840)},${Y(520)})${pop}}${topo}`);
    ev(6, a, b, 'Preco', `{\\an8\\pos(${X(846)},${Y(540)})${pop}}${esc(brl(product.price))}`);
  }
  // nota (estrelas + número) e vendidos (contador)
  if (plan.sel.nota != null) {
    const a = plan.sel.nota; const n = Number(product.rating);
    ev(6, a, total, 'Pill', `{\\an5\\pos(${X(300)},${Y(1420)})\\fscx0\\fscy0\\t(0,200,\\fscx110\\fscy110)\\t(200,300,\\fscx100\\fscy100)}NOTA ${n.toFixed(1).replace('.', ',')}`);
    for (let k = 0; k < 5; k++) {
      const cx = 300 - 2 * 46 + k * 46, cy = 1335, r = 20, cheia = n - k >= 0.5;
      const pts = []; for (let j = 0; j < 10; j++) { const an = -Math.PI / 2 + j * Math.PI / 5, rr = j % 2 ? r * 0.45 : r; pts.push(`${X(cx + rr * Math.cos(an))} ${Y(cy + rr * Math.sin(an))}`); }
      ev(6, a + 0.05 * k, total, 'Shape', `{\\an7\\pos(0,0)\\c${col(cheia ? AM : '#5A503C')}\\3c${col(PRETO)}\\bord${X(2)}\\fad(120,0)\\p1}m ${pts[0]} l ${pts.slice(1).join(' ')}{\\p0}`);
    }
  }
  if (plan.sel.vendidos != null) {
    const a = plan.sel.vendidos; const v = vendidosTxt(product.sales);
    const steps = 18;
    for (let k = 0; k <= steps; k++) {
      const p = 1 - (1 - k / steps) ** 3; const val = v.num * p;
      const txt = (v.num >= 10 ? Math.round(val) : val.toFixed(1).replace('.', ',')) + ' ' + v.unid + ' vendidos';
      const t0 = a + k * 0.05, t1 = k === steps ? total : a + (k + 1) * 0.05;
      const anim = k === 0 ? '\\fscx0\\fscy0\\t(0,200,\\fscx100\\fscy100)' : '';
      ev(6, t0, t1, 'Pill', `{\\an5\\pos(${X(780)},${Y(1420)})\\fs${X(44)}${anim}}${txt}`);
    }
  }

  // legenda: palavra ativa com marca laranja, some quando entra o CTA
  if (captions && words.length) {
    const chunks = []; let cur = [];
    for (const w of words) { cur.push(w); if (cur.length >= 3 || cur.map((x) => x.text).join(' ').length >= 18 || /[.,?!:;]$/.test(w.text)) { chunks.push(cur); cur = []; } }
    if (cur.length) chunks.push(cur);
    chunks.forEach((ch, ci) => {
      const end = ci + 1 < chunks.length ? chunks[ci + 1][0].start : ch.at(-1).end + 0.35;
      ch.forEach((w, wi) => {
        const a = w.start + lead, b = Math.min((wi + 1 < ch.length ? ch[wi + 1].start : end) + lead, plan.ctaT - 0.05);
        const txt = ch.map((x, xi) => {
          const t = esc(x.text).toUpperCase();
          return xi === wi ? `{\\3c${col(OR)}\\bord${X(16)}\\shad0}${t}{\\3c${col(PRETO)}\\bord${X(7)}\\shad${X(2)}}` : t;
        }).join(' ');
        const intro = wi === 0 ? `\\fscx60\\fscy60\\t(0,160,\\fscx110\\fscy110)\\t(160,260,\\fscx100\\fscy100)` : '';
        ev(3, a, b, 'Cap', `{\\an5\\pos(${X(540)},${Y(1585)})${intro}}${txt}`);
      });
    });
  }

  // CTA: botão laranja pulsando, rótulo e seta
  const ca = plan.ctaT - 0.1;
  const ctaTxt = esc(ctaTexto || 'LINK AQUI EMBAIXO').toUpperCase();
  const fsCta = Math.min(80, Math.floor(860 / Math.max(1, ctaTxt.length * 0.48)));
  ev(7, ca, total, 'Cta', `{\\an5\\move(${X(540)},${Y(1720)},${X(540)},${Y(1600)},0,300)\\fs${X(fsCta)}\\fad(150,0)\\t(300,700,\\fscx104\\fscy104)\\t(700,1100,\\fscx100\\fscy100)\\t(1100,1500,\\fscx104\\fscy104)\\t(1500,1900,\\fscx100\\fscy100)}${ctaTxt}`);
  ev(7, ca + 0.15, total, 'Rot', `{\\an5\\pos(${X(540)},${Y(1470)})\\fad(150,0)}COMPRE PELO LINK`);
  for (let k = 0; ca + 0.3 + k * 0.17 < total; k++) {
    const y = 1715 + (k % 2 ? 16 : 0);
    ev(7, ca + 0.3 + k * 0.17, Math.min(total, ca + 0.3 + (k + 1) * 0.17), 'Shape', `{\\an7\\pos(0,0)\\c${col(AM)}\\3c${col(PRETO)}\\bord${X(3)}\\p1}m ${X(494)} ${Y(y)} l ${X(586)} ${Y(y)} ${X(540)} ${Y(y + 52)}{\\p0}`);
  }
  // rodapé: OFERTA piscando + preço visto em
  if (product.price) {
    for (let k = 0; k * 0.5 < total; k += 2) ev(2, k * 0.5, Math.min(total, k * 0.5 + 0.5), 'Shape', `{\\an7\\pos(0,0)\\c&H2832FF&\\bord0\\p1}m ${X(56)} ${Y(1846)} b ${X(56)} ${Y(1832)} ${X(78)} ${Y(1832)} ${X(78)} ${Y(1846)} b ${X(78)} ${Y(1860)} ${X(56)} ${Y(1860)} ${X(56)} ${Y(1846)}{\\p0}`);
    ev(2, 0, total, 'Ofe', `{\\an4\\pos(${X(92)},${Y(1846)})\\1a&H18&}OFERTA`);
    ev(2, 0, total, 'Mono', `{\\an6\\pos(${X(1024)},${Y(1846)})\\1a&H50&}preço visto em ${consultado} · pode mudar`);
  }
  return L.join('\n') + '\n';
}

// ---------- Sons sintetizados (sem direito autoral) ----------
export async function synthSfx(file, { total, plan, slots }) {
  const sr = 44100, n = Math.ceil(sr * total), out = new Float32Array(n);
  let seed = 3; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 * 2 - 1; };
  const add = (t, sig, g) => { const i0 = Math.floor(Math.max(0, t) * sr); for (let k = 0; k < sig.length && i0 + k < n; k++) out[i0 + k] += g * sig[k]; };
  const gen = (dur, f) => { const L = Math.floor(dur * sr), a = new Float32Array(L); for (let i = 0; i < L; i++) a[i] = f(i / sr, i, L); return a; };
  const whoosh = () => { let acc = 0; return gen(0.3, (t, i, L) => { acc = acc * 0.95 + rnd() * 0.05; return acc * 3 * Math.sin(Math.PI * i / L) ** 2; }); };
  const boom = () => gen(0.45, (t) => Math.sin(2 * Math.PI * (65 * t + 70 * (1 - Math.exp(-t * 22)) / 22)) * Math.exp(-t * 8));
  const bip = (f, d = 0.07) => gen(d, (t) => Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 30));
  const caixa = () => gen(0.6, (t) => ([2093, 2637, 3136].reduce((s, f) => s + Math.sin(2 * Math.PI * f * t), 0) / 3) * Math.exp(-t * 7) + (t < 0.03 ? rnd() * 0.6 : 0));
  for (const sl of slots.slice(1)) add(sl.a - 0.18, whoosh(), 0.5);
  for (const p of plan.placas) { add(p.a + 0.2, boom(), 0.6); add(p.a + 0.2, bip(1800, 0.05), 0.1); }
  if (plan.sel.preco != null) add(plan.sel.preco + 0.1, caixa(), 0.45);
  if (plan.sel.nota != null) { add(plan.sel.nota, bip(1500), 0.3); add(plan.sel.nota + 0.08, bip(2200), 0.25); }
  if (plan.sel.vendidos != null) for (let k = 0; k < 8; k++) add(plan.sel.vendidos + k * 0.1, bip(1200 + 120 * k, 0.03), 0.18);
  add(plan.ctaT, boom(), 0.55); add(plan.ctaT + 0.05, caixa(), 0.3);
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(sr, 24);
  buf.writeUInt32LE(sr * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, out[i])) * 32767 * 0.8), 44 + i * 2);
  await fs.writeFile(file, buf);
}
