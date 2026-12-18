// Perfil da marca da Thamirys: tom, público, o que não pode dizer, chamada preferida, emojis/hashtags e textos de exemplo.
const txt = (v, n) => String(v ?? '').replace(/\s+\n/g, '\n').trim().slice(0, n);

export function limparMarca(m = {}) {
  if (!m || typeof m !== 'object') return {};
  const tags = String(m.hashtags || '').match(/#[\p{L}\p{N}_]+/gu) || [];
  const out = {
    tom: txt(m.tom, 300),
    publico: txt(m.publico, 300),
    proibido: txt(m.proibido, 400),
    cta: txt(m.cta, 80),
    emojis: txt(m.emojis, 40),
    hashtags: [...new Set(tags.map((t) => t.toLowerCase()))].slice(0, 6).join(' '),
    exemplos: (Array.isArray(m.exemplos) ? m.exemplos : []).map((e) => txt(e, 600)).filter(Boolean).slice(0, 3),
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => (Array.isArray(v) ? v.length : v)));
}

// termos proibidos: separados por vírgula, ponto e vírgula ou linha
export const termosProibidos = (m) => String(m?.proibido || '').split(/[,;\n]/).map((t) => t.trim().toLowerCase()).filter((t) => t.length >= 3);

export function blocoMarca(m) {
  if (!m || !Object.keys(m).length) return '';
  const l = ['PERFIL DA MARCA DELA (siga em tudo: roteiro, legenda e WhatsApp):'];
  if (m.tom) l.push(`- Tom de voz: ${m.tom}`);
  if (m.publico) l.push(`- Público: ${m.publico}`);
  if (m.proibido) l.push(`- NUNCA use estas palavras nem faça estas promessas: ${m.proibido.split(/\n+/).join(", ")}`);
  if (m.emojis) l.push(`- Emojis que ela usa (só na legenda e no WhatsApp, nunca na fala): ${m.emojis}`);
  if (m.hashtags) l.push(`- Hashtags fixas que SEMPRE entram na legenda: ${m.hashtags}`);
  if (m.exemplos?.length) l.push(`- Textos dela para copiar o jeito de falar (não copie o conteúdo, só o estilo):\n${m.exemplos.map((e, i) => `  Exemplo ${i + 1}: """${e}"""`).join('\n')}`);
  return l.join('\n');
}

// garante as hashtags fixas na última linha da legenda
export function comHashtags(legenda, m) {
  const fixas = String(m?.hashtags || '').split(' ').filter(Boolean);
  if (!fixas.length) return legenda;
  const linhas = String(legenda || '').split('\n');
  const ult = linhas.length - 1;
  const temTags = /#\S/.test(linhas[ult] || '');
  const atuais = temTags ? linhas[ult].match(/#[\p{L}\p{N}_]+/gu) || [] : [];
  const falta = fixas.filter((t) => !atuais.some((a) => a.toLowerCase() === t));
  if (!falta.length) return legenda;
  const tags = [...falta, ...atuais].slice(0, 8).join(' ');
  if (temTags) linhas[ult] = tags; else linhas.push(tags);
  return linhas.join('\n');
}
