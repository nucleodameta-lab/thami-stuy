const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const S = JSON.parse(localStorage.getItem('draft') || 'null') || {};
const state = {
  pin: localStorage.getItem('pin') || '',
  product: S.product || null,
  scenes: S.scenes || [],        // [{type,url,source}]
  selected: S.selected || [],    // urls em ordem
  caption: S.caption || '',
  whatsapp: S.whatsapp || '',
  placas: S.placas || [],
  ctaEscrita: S.ctaEscrita || '',
  quality: S.quality || 'sd',
  tab: 'produto',
  busy: false,
};
const save = () => localStorage.setItem('draft', JSON.stringify({
  product: state.product, scenes: state.scenes, selected: state.selected, caption: state.caption, whatsapp: state.whatsapp, placas: state.placas, ctaEscrita: state.ctaEscrita, quality: state.quality,
  script: $('#script').value, hook: $('#hook').value, link: $('#link').value,
}));

function toast(msg, ms = 2600) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('on'), ms);
}

async function api(path, opts = {}) {
  const r = await fetch(path, { ...opts, headers: { 'content-type': 'application/json', 'x-app-pin': state.pin, ...(opts.headers || {}) } });
  if (r.status === 401) { localStorage.removeItem('pin'); state.pin = ''; show('pin'); throw new Error('PIN inválido'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Erro ${r.status}`);
  return j;
}

// ---------- navegação ----------
function show(v) {
  $$('.view').forEach((e) => e.classList.toggle('on', e.id === 'v-' + v));
  $$('.tabbar button').forEach((b) => b.classList.toggle('on', b.dataset.go === v));
  $('.tabbar').hidden = v === 'pin';
  $('#gen-bar').hidden = !(v === 'create' && state.product);
  if (v === 'videos') loadVideos();
  window.scrollTo(0, 0);
}
$$('[data-go]').forEach((b) => b.addEventListener('click', () => show(b.dataset.go)));

// ---------- PIN ----------
$('#pin-ok').addEventListener('click', async () => {
  state.pin = $('#pin').value.trim();
  try {
    await api('/api/videos');
    localStorage.setItem('pin', state.pin);
    show('create');
  } catch (e) { $('#pin-err').textContent = 'PIN incorreto, tente de novo.'; }
});
$('#pin').addEventListener('keydown', (e) => e.key === 'Enter' && $('#pin-ok').click());

// ---------- Qualidade ----------
function paintQuality() { $$('#quality button').forEach((b) => b.classList.toggle('on', b.dataset.v === state.quality)); }
$$('#quality button').forEach((b) => b.addEventListener('click', () => { state.quality = b.dataset.v; paintQuality(); save(); }));

// ---------- Link ----------
$('#paste').addEventListener('click', async () => {
  try { const t = await navigator.clipboard.readText(); if (t) { $('#link').value = t.trim(); $('#fetch').click(); } }
  catch { toast('Toque e segure no campo e escolha Colar'); $('#link').focus(); }
});
$('#link').addEventListener('paste', () => setTimeout(() => $('#fetch').click(), 50));

$('#fetch').addEventListener('click', async () => {
  const link = $('#link').value.trim();
  if (!link) return toast('Cole o link do produto primeiro');
  const btn = $('#fetch'); btn.disabled = true; btn.innerHTML = '<span class="spin"></span>Buscando as cenas…';
  $('#fetch-msg').textContent = '';
  try {
    const { product, scenes } = await api('/api/product', { method: 'POST', body: JSON.stringify({ link }) });
    state.product = product;
    const mine = state.scenes.filter((s) => s.source === 'minhas');
    state.scenes = [...scenes, ...mine];
    // pré-seleção: vídeos primeiro, depois até 5 fotos
    state.selected = [...scenes.filter((s) => s.type === 'video').slice(0, 2), ...scenes.filter((s) => s.type === 'image').slice(0, 5)].map((s) => s.url);
    renderEditor();
    $('#fetch-msg').textContent = `${scenes.length} cenas encontradas. Escrevendo o roteiro…`;
    await writeScript();
    $('#fetch-msg').textContent = '';
    $('#editor').scrollIntoView({ behavior: 'smooth' });
  } catch (e) {
    $('#fetch-msg').textContent = e.message;
  } finally { btn.disabled = false; btn.textContent = 'Buscar produto'; save(); }
});

const brl = (v) => 'R$ ' + Number(v).toFixed(2).replace('.', ',');

function renderEditor() {
  const p = state.product;
  $('#editor').hidden = !p;
  $('#gen-bar').hidden = !p;
  if (!p) return;
  const img = state.scenes.find((s) => s.type === 'image')?.url || '';
  $('#product').innerHTML = `${img ? `<img src="${img}" alt="">` : ''}<div style="min-width:0">
    <div class="name">${esc(p.name || 'Produto da Shopee')}</div>
    ${p.price ? `<div class="price">${brl(p.price)}${p.priceMax && p.priceMax > p.price + 0.01 ? ' <small class="muted">a ' + brl(p.priceMax) + '</small>' : ''}</div>` : ''}
    <div class="chips">${p.discount ? `<span class="chip">-${p.discount}%</span>` : ''}${p.sales ? `<span class="chip">${p.sales.toLocaleString('pt-BR')} vendidos</span>` : ''}${p.rating ? `<span class="chip">★ ${p.rating.toFixed(1)}</span>` : ''}${p.commissionRate ? `<span class="chip">comissão ${(Number(p.commissionRate) * 100).toFixed(0)}%</span>` : ''}</div></div>`;
  renderScenes();
  updateLen();
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- Cenas ----------
$$('#scene-tabs button').forEach((b) => b.addEventListener('click', () => {
  state.tab = b.dataset.t;
  $$('#scene-tabs button').forEach((x) => x.classList.toggle('on', x === b));
  renderScenes();
}));

function renderScenes() {
  const list = state.scenes.filter((s) => s.source === state.tab);
  $('#upload-label').hidden = state.tab !== 'minhas';
  $('#scenes').innerHTML = list.length ? list.map((s) => {
    const i = state.selected.indexOf(s.url);
    const media = s.type === 'video'
      ? `<video src="${s.url}#t=0.5" muted playsinline preload="metadata"></video>`
      : `<img src="${s.url}" loading="lazy" alt="">`;
    return `<div class="tile ${i >= 0 ? 'sel' : ''}" data-url="${esc(s.url)}">${media}<span class="n">${i >= 0 ? i + 1 : ''}</span>${s.type === 'video' ? '<span class="kind">▶ vídeo</span>' : ''}</div>`;
  }).join('') : `<p class="muted small" style="grid-column:1/-1">${state.tab === 'minhas' ? 'Adicione fotos ou vídeos seus (unboxing, você usando o produto…).' : 'Nenhuma cena do produto encontrada. Use Minhas cenas.'}</p>`;
  $$('#scenes .tile').forEach((t) => t.addEventListener('click', () => {
    const u = t.dataset.url, i = state.selected.indexOf(u);
    if (i >= 0) state.selected.splice(i, 1); else state.selected.push(u);
    renderScenes(); save();
  }));
  $('#scene-count').textContent = `${state.selected.length} escolhidas`;
}

$('#upload').addEventListener('change', async (ev) => {
  const files = [...ev.target.files];
  ev.target.value = '';
  if (!files.length) return;
  for (const [k, f] of files.entries()) {
    toast(`Enviando ${k + 1} de ${files.length}…`, 60000);
    try {
      const ext = (f.name.split('.').pop() || (f.type.startsWith('video') ? 'mp4' : 'jpg')).toLowerCase();
      const dest = await api('/api/upload', { method: 'POST', body: JSON.stringify({ ext }) });
      const up = await fetch(dest.signedUrl, { method: 'PUT', headers: { 'content-type': f.type || 'application/octet-stream', 'x-upsert': 'true' }, body: f });
      if (!up.ok) throw new Error('envio falhou (' + up.status + ')');
      const b = { url: dest.url };
      const sc = { type: f.type.startsWith('video') ? 'video' : 'image', url: b.url, source: 'minhas' };
      state.scenes.push(sc); state.selected.push(sc.url);
      renderScenes(); save();
    } catch (e) { toast('Falhou: ' + e.message, 4000); }
  }
  toast('Pronto! Cenas adicionadas');
});

// ---------- Roteiro ----------
async function writeScript(prev = '') {
  const btn = $('#regen'); btn.disabled = true; btn.innerHTML = '<span class="spin"></span>Escrevendo…';
  try {
    const recentes = JSON.parse(localStorage.getItem('hookTipos') || '[]');
    const r = await api('/api/script', { method: 'POST', body: JSON.stringify({ product: state.product, cta: $('#cta').value, ctaTexto: $('#cta-text').value.trim(), recentes, anterior: prev }) });
    $('#script').value = r.script; $('#hook').value = r.hook; state.caption = r.caption; state.whatsapp = r.whatsapp || ''; state.placas = r.placas || []; state.ctaEscrita = r.ctaEscrita || '';
    if (r.hookTipo) localStorage.setItem('hookTipos', JSON.stringify([...recentes, r.hookTipo].slice(-6)));
    updateLen(); save();
  } catch (e) { toast(e.message, 4000); }
  finally { btn.disabled = false; btn.textContent = '↻ Outro roteiro'; }
}
$('#regen').addEventListener('click', () => writeScript($('#script').value));
$('#cta').value = localStorage.getItem('cta') || 'sacolinha';
$('#estilo').value = localStorage.getItem('estilo') || 'achadinho';
$('#estilo').addEventListener('change', () => localStorage.setItem('estilo', $('#estilo').value));
$('#cta-text').value = localStorage.getItem('ctaTexto') || '';
$('#cta-text').hidden = $('#cta').value !== 'outro';
$('#cta').addEventListener('change', () => { localStorage.setItem('cta', $('#cta').value); $('#cta-text').hidden = $('#cta').value !== 'outro'; });
$('#cta-text').addEventListener('input', () => localStorage.setItem('ctaTexto', $('#cta-text').value));
function updateLen() {
  const w = $('#script').value.trim().split(/\s+/).filter(Boolean).length;
  $('#script-len').textContent = w ? `${w} palavras · ~${Math.round(w / 2.6)}s` : '';
}
$('#script').addEventListener('input', () => { updateLen(); save(); });
$('#hook').addEventListener('input', save);

// ---------- Gerar ----------
$('#generate').addEventListener('click', async () => {
  if (state.busy) return;
  const scenes = state.selected.map((u) => state.scenes.find((s) => s.url === u)).filter(Boolean);
  if (!scenes.length) return toast('Escolha pelo menos uma cena');
  const script = $('#script').value.trim();
  if (script.length < 10) return toast('Escreva o roteiro primeiro');
  state.busy = true;
  const gb = $('#generate'); gb.disabled = true; gb.innerHTML = '<span class="spin"></span>Gerando…';
  $('#progress-card').hidden = false; $('#result').hidden = true;
  $('#progress-card').scrollIntoView({ behavior: 'smooth', block: 'center' });
  setProgress(0.01, 'Começando…');
  const body = {
    scenes, script, voice: $('#voice').value, product: state.product,
    caption: buildCaption(), whatsapp: state.whatsapp,
    opts: {
      hd: state.quality === 'hd', captions: $('#captions').checked, transitions: $('#transitions').checked,
      antiPunicao: $('#anti').checked, music: $('#music').value, hook: $('#hook').value.trim(), hookOn: $('#hook-on').checked,
      speed: Number($('#speed').value),
      estilo: $('#estilo').value, placas: state.placas, ctaEscrita: state.ctaEscrita,
    },
  };
  let finished = false;
  try {
    const r = await fetch('/api/render', { method: 'POST', headers: { 'content-type': 'application/json', 'x-app-pin': state.pin }, body: JSON.stringify(body) });
    if (!r.ok || !r.body) throw new Error((await r.json().catch(() => ({}))).error || `Erro ${r.status}`);
    const reader = r.body.getReader(); const dec = new TextDecoder(); let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        if (!line.trim()) continue;
        const m = JSON.parse(line);
        if (m.p) setProgress(m.p, m.msg);
        if (m.error) throw new Error(m.error);
        if (m.done) { finished = true; showResult(m.video); }
      }
    }
    if (!finished) throw new Error('A conexão caiu. O vídeo pode aparecer em Meus vídeos em instantes.');
  } catch (e) {
    setProgress(0, '⚠️ ' + e.message);
  } finally {
    state.busy = false; gb.disabled = false; gb.textContent = 'Gerar vídeo';
  }
});

function buildCaption() {
  return state.caption || '';
}

function setProgress(p, msg) {
  $('#progress-bar').style.width = Math.max(2, p * 100) + '%';
  $('#progress-msg').textContent = msg + (p > 0 && p < 1 ? ` (${Math.round(p * 100)}%)` : '');
}

function showResult(v) {
  $('#progress-card').hidden = true;
  const el = $('#result'); el.hidden = false;
  el.innerHTML = `<h2>Vídeo pronto! 🎉</h2>
    <video class="player" src="${v.video}" controls playsinline poster="${v.thumb}"></video>
    <div class="result-acts">
      <button class="btn primary wide" data-a="save">Salvar na galeria</button>
      <button class="btn ghost" data-a="share">Compartilhar</button>
      <button class="btn ghost" data-a="copy">Copiar legenda</button>
      ${v.whatsapp ? '<button class="btn ghost" data-a="zap">Copiar WhatsApp</button>' : ''}
    </div>
    ${v.caption ? `<div class="caption-box">${esc(v.caption)}</div>` : ''}
    <button class="btn ghost" data-a="again">Gerar outra versão</button>`;
  bindActs(el, v);
  el.querySelector('[data-a=again]').addEventListener('click', () => $('#generate').click());
  prefetch(v);
  el.scrollIntoView({ behavior: 'smooth' });
}

// ---------- Salvar / compartilhar (iPhone: folha de compartilhamento › Salvar vídeo) ----------
const files = new Map();
async function prefetch(v) {
  if (files.has(v.video)) return files.get(v.video);
  const pr = fetch(v.video).then((r) => r.blob()).then((b) => new File([b], `achadinho-${v.id}.mp4`, { type: 'video/mp4' }));
  files.set(v.video, pr);
  pr.then((f) => files.set(v.video, f)).catch(() => files.delete(v.video));
  return pr;
}
function bindActs(root, v) {
  root.querySelectorAll('[data-a]').forEach((b) => b.addEventListener('click', async () => {
    const a = b.dataset.a;
    if (a === 'copy') { await copy(v.caption || v.offerLink || ''); return toast('Legenda copiada'); }
    if (a === 'zap') { await copy(v.whatsapp || ''); return toast('Texto do WhatsApp copiado'); }
    if (a === 'del') {
      if (!confirm('Apagar este vídeo?')) return;
      try { await api('/api/videos?id=' + encodeURIComponent(v.id), { method: 'DELETE' }); toast('Apagado'); loadVideos(); } catch (e) { toast(e.message); }
      return;
    }
    if (a === 'open') return openPlayer(v);
    if (a === 'save' || a === 'share') {
      const f = files.get(v.video);
      if (f instanceof File) {
        if (a === 'share' && v.caption) copy(v.caption).catch(() => {});
        try {
          if (navigator.canShare?.({ files: [f] })) await navigator.share({ files: [f] });
          else downloadLink(v);
        } catch (e) { if (e.name !== 'AbortError') downloadLink(v); }
        b.textContent = a === 'save' ? 'Salvar na galeria' : 'Compartilhar';
        return;
      }
      b.innerHTML = '<span class="spin"></span>Preparando…';
      try { await prefetch(v); b.textContent = a === 'save' ? 'Toque para salvar ✓' : 'Toque para compartilhar ✓'; toast('Pronto! Toque de novo'); }
      catch { b.textContent = 'Tentar de novo'; }
    }
  }));
}
function downloadLink(v) { const a = document.createElement('a'); a.href = v.video; a.download = `achadinho-${v.id}.mp4`; a.target = '_blank'; a.click(); }
async function copy(t) {
  try { await navigator.clipboard.writeText(t); }
  catch { const x = document.createElement('textarea'); x.value = t; document.body.appendChild(x); x.select(); document.execCommand('copy'); x.remove(); }
}
function openPlayer(v) {
  const m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = `<video src="${v.video}" controls autoplay playsinline></video><button class="btn ghost" style="margin-top:12px">Fechar</button>`;
  m.querySelector('button').onclick = () => m.remove();
  document.body.appendChild(m);
}

// ---------- Meus vídeos ----------
async function loadVideos() {
  const box = $('#videos');
  box.innerHTML = '<p class="empty"><span class="spin"></span>Carregando…</p>';
  try {
    const { videos } = await api('/api/videos');
    if (!videos.length) { box.innerHTML = '<p class="empty">Nenhum vídeo ainda. Crie o primeiro! ✨</p>'; return; }
    box.innerHTML = '';
    for (const v of videos) {
      const d = new Date(v.createdAt);
      const el = document.createElement('div'); el.className = 'vcard';
      el.innerHTML = `<div class="thumb" data-a="open"><img src="${v.thumb}" alt=""><span>${Math.round(v.duration)}s${v.hd ? ' · HD' : ''}</span></div>
        <div class="info"><div class="t">${esc(v.title)}</div>
        <div class="d">${d.toLocaleDateString('pt-BR')} ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} · ${v.sizeMB} MB</div>
        <div class="acts"><button class="btn primary" data-a="save">Salvar na galeria</button><button class="btn ghost" data-a="share">Compartilhar</button>
        <button class="btn ghost" data-a="copy">Copiar legenda</button>${v.whatsapp ? '<button class="btn ghost" data-a="zap">Copiar WhatsApp</button>' : ''}<button class="btn ghost danger" data-a="del">Apagar</button></div></div>`;
      bindActs(el, v);
      box.appendChild(el);
    }
  } catch (e) { box.innerHTML = `<p class="empty">${esc(e.message)}</p>`; }
}

// ---------- início ----------
$('#link').value = S.link || '';
$('#script').value = S.script || '';
$('#hook').value = S.hook || '';
paintQuality();
renderEditor();
show(state.pin ? 'create' : 'pin');
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
