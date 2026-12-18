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
  if (v === 'perfil') paintMarca();
  window.scrollTo(0, 0);
}
$$('[data-go]').forEach((b) => b.addEventListener('click', () => show(b.dataset.go)));

// ---------- PIN ----------
$('#pin-ok').addEventListener('click', async () => {
  state.pin = $('#pin').value.trim();
  try {
    await api('/api/videos');
    localStorage.setItem('pin', state.pin);
    show('create'); paintTipo();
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
  if (ugc.tipo === 'ugc' && ugc.perfil) paintUgc();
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
    const marca = (await perfilPronto().catch(() => null))?.marca;
    const r = await api('/api/script', { method: 'POST', body: JSON.stringify({ product: state.product, cta: $('#cta').value, ctaTexto: $('#cta-text').value.trim(), recentes, anterior: prev, modo: ugc.tipo === 'ugc' ? 'ugc' : '', marca }) });
    $('#script').value = ugc.tipo === 'ugc' && r.falas?.length ? r.falas.join('\n') : r.script; $('#hook').value = r.hook; state.caption = r.caption; state.whatsapp = r.whatsapp || ''; state.placas = r.placas || []; state.ctaEscrita = r.ctaEscrita || '';
    if (r.hookTipo) localStorage.setItem('hookTipos', JSON.stringify([...recentes, r.hookTipo].slice(-6)));
    updateLen(); save();
  } catch (e) { toast(e.message, 4000); }
  finally { btn.disabled = false; btn.textContent = '↻ Outro roteiro'; }
}
$('#regen').addEventListener('click', () => writeScript($('#script').value));
$('#cta').value = localStorage.getItem('cta') || 'sacolinha';
// Vitrine Shopee é o padrão (é o modelo do vídeo do fone que ela aprovou)
$('#estilo').value = localStorage.getItem('estilo2') || 'vitrine';
$('#estilo').addEventListener('change', () => localStorage.setItem('estilo2', $('#estilo').value));
$('#ugc-letreiros').checked = localStorage.getItem('ugcLetreiros') === '1';
$('#ugc-letreiros').addEventListener('change', () => localStorage.setItem('ugcLetreiros', $('#ugc-letreiros').checked ? '1' : '0'));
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
  if (ugc.tipo === 'ugc') return ugcGenerate();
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

const GUIA_SHOPEE = `<details class="guia"><summary>Como postar no Shopee Vídeo</summary><ol>
  <li>Toque em <b>Salvar na galeria</b> e escolha <b>Salvar vídeo</b>. A legenda já fica copiada.</li>
  <li>Abra o app da Shopee, vá na aba <b>Vídeo</b> e toque na câmera (＋) › <b>Galeria</b>. Escolha o vídeo.</li>
  <li>Toque em <b>Adicionar produto</b> e escolha este produto (é assim que a comissão é ligada ao vídeo).</li>
  <li>Na descrição, toque e segure › <b>Colar</b>. Confira as hashtags.</li>
  <li>Toque em <b>Postar</b>. Para WhatsApp, use <b>Copiar WhatsApp</b> e mande o vídeo junto.</li>
</ol></details>`;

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
    ${GUIA_SHOPEE}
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
        if (v.caption) copy(v.caption).then(() => toast(a === 'save' ? 'Legenda copiada também: é só colar na Shopee' : 'Legenda copiada')).catch(() => {});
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
    box.innerHTML = GUIA_SHOPEE;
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


// ---------- UGC com avatar ----------
const SLOTS = [['frente', 'Frente'], ['direito', 'Lado dir.'], ['esquerdo', 'Lado esq.'], ['perfil', 'Perfil'], ['corpo', 'Corpo todo']];
const ugc = {
  tipo: localStorage.getItem('tipo') || 'cenas',
  pessoa: localStorage.getItem('pessoa') || 'eu',
  avatar: localStorage.getItem('avatar') || '',
  produtoFoto: localStorage.getItem('produtoFoto') || '',
  modelo: localStorage.getItem('ugcModelo') || 'pov',
  perfil: null, modelos: [],
  job: JSON.parse(localStorage.getItem('ugcJob') || 'null'),
};
const saveJob = () => localStorage.setItem('ugcJob', JSON.stringify(ugc.job));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function uploadImage(f) {
  const ext = (f.name.split('.').pop() || 'jpg').toLowerCase();
  const dest = await api('/api/upload', { method: 'POST', body: JSON.stringify({ ext }) });
  const up = await fetch(dest.signedUrl, { method: 'PUT', headers: { 'content-type': f.type || 'image/jpeg', 'x-upsert': 'true' }, body: f });
  if (!up.ok) throw new Error('envio falhou (' + up.status + ')');
  return dest.url;
}
async function savePerfil(patch) {
  ugc.perfil = await api('/api/perfil', { method: 'POST', body: JSON.stringify({ ...ugc.perfil, ...patch }) });
}
function paintTipo() {
  $$('#tipo button').forEach((b) => b.classList.toggle('on', b.dataset.v === ugc.tipo));
  const u = ugc.tipo === 'ugc';
  $('#ugc-box').hidden = !u; $('#cenas-card').hidden = u; $('#hook-field').hidden = u; $('#ugc-script-hint').hidden = !u;
  $$('.cenas-only').forEach((e) => { e.hidden = u; });
  $$('.ugc-only').forEach((e) => { e.hidden = !u; });
  $('#tipo-hint').textContent = u ? 'Você (ou um avatar) segurando o produto e falando na câmera, com a sua voz. Com as suas fotos, a fala sai exata (HeyGen, ~US$ 0,06 por segundo). Com avatar, usa o FlowBooster (~24 créditos por cena).' : 'Fotos e vídeos do anúncio com a sua voz narrando.';
  if (!state.busy) $('#generate').textContent = u ? (ugc.job?.fase === 'revisar' ? 'Ver as cenas' : ugc.job?.fase === 'clipes' ? 'Continuar vídeo UGC' : 'Gerar foto inicial') : 'Gerar vídeo';
  if (u) loadUgc();
}
$$('#tipo button').forEach((b) => b.addEventListener('click', () => {
  const novo = b.dataset.v; if (novo === ugc.tipo) return;
  ugc.tipo = novo; localStorage.setItem('tipo', novo); paintTipo();
  if (state.product) writeScript();
}));
$$('#pessoa button').forEach((b) => b.addEventListener('click', () => { ugc.pessoa = b.dataset.v; localStorage.setItem('pessoa', ugc.pessoa); paintUgc(); }));

// perfil (fotos, avatares, modelos e marca) é buscado uma vez e reaproveitado
let perfilReq = null;
function perfilPronto() {
  if (ugc.perfil) return Promise.resolve(ugc.perfil);
  perfilReq ||= api('/api/perfil').then((p) => { ugc.perfil ||= p; paintCtaMarca(); return ugc.perfil; }).finally(() => { perfilReq = null; });
  return perfilReq;
}
let modelosOk = false;
async function loadUgc() {
  if (!ugc.perfil || !modelosOk) {
    try {
      const [, m] = await Promise.all([perfilPronto(), api('/api/ugc')]);
      ugc.modelos = m.modelos || []; modelosOk = true;
    } catch (e) { toast(e.message); ugc.perfil ||= { fotos: {}, avatares: [], modelos: [] }; }
  }
  paintUgc();
}

// ---------- Perfil da marca ----------
const MARCA = [['tom', '#m-tom'], ['publico', '#m-publico'], ['proibido', '#m-proibido'], ['cta', '#m-cta'], ['emojis', '#m-emojis'], ['hashtags', '#m-hashtags']];
function paintCtaMarca() {
  const cta = ugc.perfil?.marca?.cta || '';
  const op = $('#cta option[value=marca]'); op.hidden = !cta; op.disabled = !cta;
  if (cta) op.textContent = `Minha: ${cta.slice(0, 28)}${cta.length > 28 ? '…' : ''}`;
  if (cta && localStorage.getItem('cta') === 'marca') $('#cta').value = 'marca';
  if (!cta && $('#cta').value === 'marca') { $('#cta').value = 'sacolinha'; localStorage.setItem('cta', 'sacolinha'); }
}
async function paintMarca() {
  try { await perfilPronto(); } catch (e) { return toast(e.message); }
  const m = ugc.perfil.marca || {};
  MARCA.forEach(([k, sel]) => { $(sel).value = m[k] || ''; });
  $$('.m-ex').forEach((t, i) => { t.value = m.exemplos?.[i] || ''; });
}
$('#m-salvar').addEventListener('click', async () => {
  const b = $('#m-salvar'); b.disabled = true; b.innerHTML = '<span class="spin"></span>Salvando…';
  const marca = Object.fromEntries(MARCA.map(([k, sel]) => [k, $(sel).value.trim()]));
  marca.exemplos = $$('.m-ex').map((t) => t.value.trim()).filter(Boolean);
  try {
    await perfilPronto();
    await savePerfil({ marca });
    if (marca.cta) localStorage.setItem('cta', 'marca');
    paintMarca(); paintCtaMarca();
    $('#cta-text').hidden = $('#cta').value !== 'outro';
    toast('Perfil salvo ✓ O próximo roteiro já usa o seu jeito');
  } catch (e) { toast('⚠️ ' + e.message); }
  finally { b.disabled = false; b.textContent = 'Salvar meu perfil'; }
});
let pickTarget = null;
function paintUgc() {
  const P = ugc.perfil || { fotos: {}, avatares: [], modelos: [] };
  $$('#pessoa button').forEach((b) => b.classList.toggle('on', b.dataset.v === ugc.pessoa));
  const eu = ugc.pessoa === 'eu';
  $('#fotos-eu').hidden = !eu; $('#avatares').hidden = eu;
  $('#fotos-eu').innerHTML = `<div class="slots">${SLOTS.map(([k, l]) => `<div class="slot" data-k="${k}">${P.fotos[k] ? `<img src="${P.fotos[k]}" alt="">` : ''}<span>${l}</span></div>`).join('')}</div>
    <p class="hint">Fotos nítidas, rosto sem óculos escuros. Quanto mais ângulos, mais parecida você fica. A de frente é obrigatória.</p>`;
  $('#avatares').innerHTML = `<div class="grid">${P.avatares.map((a) => `<div class="tile ${a.url === ugc.avatar ? 'sel' : ''}" data-av="${esc(a.url)}"><img src="${a.url}" alt=""><span class="n">${a.url === ugc.avatar ? '✓' : ''}</span></div>`).join('')}<div class="tile slot add" data-k="novo-avatar">＋</div></div>
    <p class="hint">Suba a foto de qualquer avatar (rosto bem visível). Toque para escolher.</p>`;
  $$('#fotos-eu .slot').forEach((el) => el.addEventListener('click', () => { pickTarget = el.dataset.k; $('#ugc-file').click(); }));
  $$('#avatares [data-av]').forEach((el) => el.addEventListener('click', () => { ugc.avatar = el.dataset.av; localStorage.setItem('avatar', ugc.avatar); paintUgc(); }));
  $('#avatares [data-k=novo-avatar]')?.addEventListener('click', () => { pickTarget = 'novo-avatar'; $('#ugc-file').click(); });
  // fotos do produto
  const imgs = state.scenes.filter((x) => x.type === 'image');
  if (!imgs.some((x) => x.url === ugc.produtoFoto)) ugc.produtoFoto = imgs[0]?.url || '';
  $('#prod-fotos').innerHTML = imgs.map((x) => `<div class="tile ${x.url === ugc.produtoFoto ? 'sel' : ''}" data-pf="${esc(x.url)}"><img src="${x.url}" loading="lazy" alt=""><span class="n">${x.url === ugc.produtoFoto ? '✓' : ''}</span></div>`).join('')
    + '<div class="tile slot add" data-k="nova-prod">＋</div>';
  $$('#prod-fotos [data-pf]').forEach((el) => el.addEventListener('click', () => { ugc.produtoFoto = el.dataset.pf; localStorage.setItem('produtoFoto', ugc.produtoFoto); paintUgc(); }));
  $('#prod-fotos [data-k=nova-prod]').addEventListener('click', () => { pickTarget = 'nova-prod'; $('#ugc-file').click(); });
  // modelos
  const opts = ugc.modelos.map((m) => `<option value="${m.id}">${esc(m.nome)}</option>`).join('')
    + (P.modelos.length ? `<optgroup label="Meus modelos">${P.modelos.map((m) => `<option value="meu:${esc(m.id)}">${esc(m.nome)}</option>`).join('')}</optgroup>` : '');
  $('#ugc-modelo').innerHTML = opts;
  $('#ugc-modelo').value = [...$('#ugc-modelo').options].some((o) => o.value === ugc.modelo) ? ugc.modelo : 'pov';
  paintStart();
}
$('#ugc-modelo').addEventListener('change', () => { ugc.modelo = $('#ugc-modelo').value; localStorage.setItem('ugcModelo', ugc.modelo); });
$('#ugc-file').addEventListener('change', async (ev) => {
  const f = ev.target.files[0]; ev.target.value = '';
  if (!f) return;
  toast('Enviando foto…', 60000);
  try {
    const url = await uploadImage(f);
    if (pickTarget === 'novo-avatar') { await savePerfil({ avatares: [...ugc.perfil.avatares, { url, nome: 'Avatar' }] }); ugc.avatar = url; localStorage.setItem('avatar', url); }
    else if (pickTarget === 'nova-prod') { state.scenes.push({ type: 'image', url, source: 'minhas' }); ugc.produtoFoto = url; localStorage.setItem('produtoFoto', url); save(); }
    else await savePerfil({ fotos: { ...ugc.perfil.fotos, [pickTarget]: url } });
    toast('Foto salva ✓'); paintUgc();
  } catch (e) { toast('Falhou: ' + e.message, 4000); }
});
$('#mm-salvar').addEventListener('click', async () => {
  const nome = $('#mm-nome').value.trim() || 'Meu modelo', prompt = $('#mm-prompt').value.trim();
  if (prompt.length < 10) return toast('Cole o prompt primeiro');
  const id = Date.now().toString(36);
  try {
    await savePerfil({ modelos: [...ugc.perfil.modelos, { id, nome, prompt }] });
    ugc.modelo = 'meu:' + id; localStorage.setItem('ugcModelo', ugc.modelo);
    $('#mm-nome').value = ''; $('#mm-prompt').value = ''; $('.meu-modelo').open = false;
    toast('Modelo salvo ✓'); paintUgc();
  } catch (e) { toast(e.message); }
});
function modeloAtual() {
  if (ugc.modelo.startsWith('meu:')) {
    const m = ugc.perfil.modelos.find((x) => 'meu:' + x.id === ugc.modelo);
    return m ? { tipo: 'meu', prompt: m.prompt } : { tipo: 'cenario', id: 'pov' };
  }
  return { tipo: 'cenario', id: ugc.modelo };
}
function refsAtuais() {
  const P = ugc.perfil;
  if (ugc.pessoa === 'eu') return SLOTS.map(([k]) => P.fotos[k]).filter(Boolean);
  return ugc.avatar ? [ugc.avatar] : [];
}
// preço estimado: HeyGen cobra por segundo de fala (~2,6 palavras por segundo); Omni ~24 créditos por cena
function custo(motor, falas) {
  if (motor !== 'heygen') return `~${(falas.length || 3) * 24} créditos`;
  const seg = falas.reduce((t, f) => t + f.split(/\s+/).filter(Boolean).length / 2.6 + 0.6, 0) || 15;
  return `~US$ ${(seg * 0.06).toFixed(2).replace('.', ',')}`;
}
const falasAtuais = () => $('#script').value.split('\n').map((x) => x.trim()).filter(Boolean);

function paintStart(msg) {
  const box = $('#ugc-start'); const j = ugc.job;
  if (j?.fase === 'revisar' || j?.fase === 'montar') { j.fase = 'revisar'; return paintRevisar(msg); }
  if (!j || !(j.imagemUrl || msg)) { box.hidden = true; return; }
  box.hidden = false;
  const n = falasAtuais().length || 3;
  box.innerHTML = `<h2>Foto inicial</h2>${msg ? `<p class="muted">${msg}</p>` : ''}
    ${j.imagemUrl ? `<img class="start-img" src="${j.imagemUrl}" alt="">` : ''}
    ${j.imagemUrl && j.fase === 'aprovar' ? `<button class="btn primary" id="ugc-ok">Aprovar e gerar vídeo (${custo(ugc.pessoa === 'eu' ? 'heygen' : 'omni', falasAtuais())})</button>
      <button class="btn ghost" id="ugc-outra" style="margin-top:8px">Gerar outra foto</button>` : ''}
    ${j.semImagem ? `<button class="btn ghost" id="ugc-sem" style="margin-top:8px">Usar minha foto de frente como início</button>` : ''}`;
  $('#ugc-ok')?.addEventListener('click', () => ugcClipes());
  $('#ugc-outra')?.addEventListener('click', () => { ugc.job = null; saveJob(); ugcGenerate(); });
  $('#ugc-sem')?.addEventListener('click', () => { const r = refsAtuais()[0]; if (!r) return toast('Envie a foto de frente'); ugc.job = { fase: 'aprovar', imagemUrl: r }; saveJob(); paintStart(); });
}

async function ugcGenerate() {
  if (ugc.job?.fase === 'revisar' || ugc.job?.fase === 'montar') { paintStart(); return $('#ugc-start').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  if (ugc.job?.fase === 'clipes') return ugcEsperarClipes();
  if (ugc.job?.fase === 'aprovar') return paintStart();
  const refs = refsAtuais();
  if (!refs.length) return toast(ugc.pessoa === 'eu' ? 'Envie pelo menos a sua foto de frente' : 'Escolha ou envie um avatar');
  if (!ugc.produtoFoto) return toast('Escolha a foto do produto');
  if (!falasAtuais().length) return toast('Escreva o roteiro primeiro');
  state.busy = true; const gb = $('#generate'); gb.disabled = true; gb.innerHTML = '<span class="spin"></span>Criando a foto inicial…';
  ugc.job = { fase: 'imagem' }; paintStart('Criando você segurando o produto… leva uns 30 segundos.');
  $('#ugc-start').scrollIntoView({ behavior: 'smooth', block: 'center' });
  try {
    let st = await api('/api/ugc', { method: 'POST', body: JSON.stringify({ acao: 'imagem', pessoa: ugc.pessoa, refs, produtoFoto: ugc.produtoFoto, modelo: modeloAtual(), produtoNome: state.product?.name }) });
    for (let k = 0; !st.url && !st.failed && st.id && k < 40; k++) {
      await sleep(5000);
      [st] = await api('/api/ugc', { method: 'POST', body: JSON.stringify({ acao: 'status', tipo: 'images', ids: [st.id] }) });
    }
    if (!st.url) throw new Error(st.error || 'A foto inicial não ficou pronta');
    ugc.job = { fase: 'aprovar', imagemUrl: st.url }; saveJob(); paintStart();
  } catch (e) {
    ugc.job = { fase: 'erro', semImagem: ugc.pessoa === 'eu' }; paintStart('⚠️ ' + e.message);
  } finally { state.busy = false; gb.disabled = false; paintTipo(); }
}

async function ugcClipes() {
  const falas = falasAtuais();
  if (!falas.length) return toast('Escreva o roteiro primeiro');
  state.busy = true; const gb = $('#generate'); gb.disabled = true; gb.innerHTML = '<span class="spin"></span>Gerando as cenas…';
  $('#progress-card').hidden = false; $('#result').hidden = true; setProgress(0.03, 'Enviando as cenas para o FlowBooster');
  $('#progress-card').scrollIntoView({ behavior: 'smooth', block: 'center' });
  try {
    const modelo = modeloAtual();
    const motor = ugc.pessoa === 'eu' ? 'heygen' : 'omni';
    const r = await api('/api/ugc', { method: 'POST', body: JSON.stringify({ acao: motor === 'heygen' ? 'falar' : 'clipes', imagem: ugc.job.imagemUrl, falas, modelo, voice: $('#voice').value, speed: $('#speed').value }) });
    ugc.job = { ...ugc.job, fase: 'clipes', falas, modelo, motor, clipes: r.clipes.map((c) => ({ ...c, takes: [] })), desde: Date.now() }; saveJob();
  } catch (e) { setProgress(0, '⚠️ ' + e.message); state.busy = false; gb.disabled = false; paintTipo(); return; }
  state.busy = false;
  return ugcEsperarClipes();
}

// cada cena guarda todos os takes prontos ({url, fala}); "sel" é o take que entra no vídeo
function anotarTake(c) {
  c.takes ||= [];
  if (c.url && !c.takes.some((t) => t.url === c.url)) { c.takes.push({ url: c.url, fala: c.fala, audioUrl: c.audioUrl }); c.sel = c.url; }
}
const pendente = (c) => c.id && !c.url && !c.failed;
let pollRevisar = false;

async function ugcEsperarClipes() {
  const revisando = ugc.job.fase === 'revisar';
  if (revisando) { if (pollRevisar) return; pollRevisar = true; }
  const gb = $('#generate');
  if (!revisando) { state.busy = true; gb.disabled = true; gb.innerHTML = '<span class="spin"></span>Gerando as cenas…'; $('#progress-card').hidden = false; }
  try {
    ugc.job.clipes.forEach(anotarTake);
    for (let k = 0; k < 120; k++) {
      const falta = ugc.job.clipes.filter(pendente);
      if (!falta.length) break;
      const st = await api('/api/ugc', { method: 'POST', body: JSON.stringify({ acao: 'status', ids: falta.map((c) => c.id) }) });
      let mudou = false;
      for (const x of st) { const c = ugc.job.clipes.find((y) => y.id === x.id); if (c && (x.url || x.failed)) { Object.assign(c, { url: x.url, failed: x.failed, error: x.error }); anotarTake(c); mudou = true; } }
      saveJob();
      if (ugc.job.fase === 'revisar') { if (mudou) paintRevisar(); }
      else {
        const prontos = ugc.job.clipes.filter((c) => c.url).length, tot = ugc.job.clipes.length;
        setProgress(0.05 + 0.6 * prontos / tot, `Cenas prontas: ${prontos} de ${tot} (cada uma leva ${ugc.job.motor === 'heygen' ? 'uns 2 minutos' : 'alguns minutos'})`);
      }
      if (!ugc.job.clipes.some(pendente)) break;
      await sleep(15000);
    }
    if (!ugc.job.clipes.some((c) => c.sel)) {
      // todas falharam (ex.: FlowBooster sem crédito): volta para "Aprovar" com a mesma foto, sem perder nada
      const erro = ugc.job.clipes.find((c) => c.error)?.error || 'tente de novo';
      ugc.job = { fase: 'aprovar', imagemUrl: ugc.job.imagemUrl }; saveJob();
      $('#progress-card').hidden = true;
      paintStart(`⚠️ As cenas não ficaram prontas: ${erro} Quando resolver, toque em Aprovar para tentar de novo com a mesma foto.`);
      $('#ugc-start').scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    // em vez de montar direto, ela revisa: assiste cada cena, refaz só a que ficou ruim e escolhe o melhor take
    const novo = ugc.job.fase !== 'revisar';
    ugc.job.fase = 'revisar'; saveJob();
    $('#progress-card').hidden = true;
    paintRevisar();
    if (novo) $('#ugc-start').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (e) { if (revisando) toast('⚠️ ' + e.message, 5000); else setProgress(0, '⚠️ ' + e.message); }
  finally { if (revisando) pollRevisar = false; else { state.busy = false; gb.disabled = false; } paintTipo(); }
}

function paintRevisar(msg) {
  const box = $('#ugc-start'); const j = ugc.job; box.hidden = false;
  const usar = j.clipes.filter((c) => c.sel && c.usar !== false);
  const gerando = j.clipes.some(pendente);
  box.innerHTML = `<h2>Revise as cenas</h2>${msg ? `<p class="muted">${msg}</p>` : ''}
    <p class="hint">Assista cada cena. Se uma ficou ruim, ajuste a fala e refaça só ela (${j.motor === 'heygen' ? '~US$ 0,30' : '~24 créditos'}). Os takes antigos ficam guardados para você escolher o melhor.</p>
    ${j.clipes.map((c, i) => {
      const take = c.takes.findIndex((t) => t.url === c.sel);
      const st = pendente(c) ? '<span class="spin"></span>gerando…' : c.failed && !c.sel ? '⚠️ falhou' : c.failed ? '⚠️ o take novo falhou' : '';
      return `<div class="cena" data-i="${i}">
        <div class="row between"><b>Cena ${i + 1}</b><span class="muted small">${st}</span></div>
        ${c.sel ? `<video src="${esc(c.sel)}#t=0.1" playsinline controls preload="metadata"></video>` : `<div class="cena-vazia">${pendente(c) ? 'Gerando esta cena…' : esc(c.error || 'Esta cena não ficou pronta')}</div>`}
        ${c.takes.length > 1 ? `<div class="takes">${c.takes.map((t, k) => `<button class="${k === take ? 'on' : ''}" data-take="${k}">Take ${k + 1}</button>`).join('')}</div>` : ''}
        <textarea class="fala" rows="2" maxlength="160" placeholder="O que você fala nesta cena">${esc(c.falaNova ?? c.fala ?? '')}</textarea>
        <div class="row gap">
          <button class="btn ghost small refazer" ${pendente(c) ? 'disabled' : ''}>↻ ${c.sel ? 'Refazer esta cena' : 'Tentar de novo'}</button>
          ${c.sel ? `<label class="usar"><input type="checkbox" ${c.usar !== false ? 'checked' : ''}> Usar no vídeo</label>` : ''}
        </div>
      </div>`;
    }).join('')}
    <button class="btn primary" id="ugc-montar" ${!usar.length || gerando ? 'disabled' : ''}>${gerando ? 'Espere as cenas terminarem' : `Montar vídeo (${usar.length} cena${usar.length === 1 ? '' : 's'})`}</button>
    <button class="btn ghost small" id="ugc-descartar" style="margin-top:8px">Descartar e começar outro</button>`;
  box.querySelectorAll('.cena').forEach((el) => {
    const c = j.clipes[+el.dataset.i];
    el.querySelectorAll('[data-take]').forEach((b) => b.addEventListener('click', () => { c.sel = c.takes[+b.dataset.take].url; saveJob(); paintRevisar(); }));
    el.querySelector('.usar input')?.addEventListener('change', (e) => { c.usar = e.target.checked; saveJob(); paintRevisar(); });
    el.querySelector('.fala').addEventListener('input', (e) => { c.falaNova = e.target.value; saveJob(); });
    el.querySelector('.refazer').addEventListener('click', () => ugcRefazer(+el.dataset.i, el.querySelector('.fala').value.trim()));
  });
  $('#ugc-montar').addEventListener('click', () => ugcMontarEscolhidas());
  const d = $('#ugc-descartar');
  d.addEventListener('click', () => {
    if (!d.dataset.ok) { d.dataset.ok = 1; d.textContent = 'Toque de novo para descartar as cenas'; return; }
    ugc.job = null; saveJob(); paintStart(); paintTipo();
  });
  if (gerando && !pollRevisar) setTimeout(() => { if (ugc.job?.fase === 'revisar') ugcEsperarClipes(); }, 0);
}

async function ugcRefazer(i, fala) {
  const j = ugc.job; const c = j.clipes[i];
  if (!fala) return toast('Escreva a fala desta cena');
  const btn = $(`.cena[data-i="${i}"] .refazer`); if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spin"></span>Enviando…'; }
  try {
    const r = await api('/api/ugc', { method: 'POST', body: JSON.stringify({ acao: j.motor === 'heygen' ? 'falar' : 'clipes', imagem: j.imagemUrl, falas: [fala], modelo: j.modelo || modeloAtual(), offset: i, totalCenas: j.clipes.length, voice: $('#voice').value, speed: $('#speed').value }) });
    const n = r.clipes[0];
    Object.assign(c, { id: n.id, url: n.url || null, failed: n.failed, error: n.error, fala, audioUrl: n.audioUrl, falaNova: undefined });
    anotarTake(c); saveJob(); paintRevisar();
  } catch (e) { toast('⚠️ ' + e.message, 5000); paintRevisar(); }
}

async function ugcMontarEscolhidas() {
  const usar = ugc.job.clipes.filter((c) => c.sel && c.usar !== false);
  if (!usar.length) return toast('Escolha pelo menos uma cena');
  // a fala de cada cena é a do take escolhido (é ela que a voz vai dizer por cima)
  const takes = usar.map((c) => c.takes.find((t) => t.url === c.sel) || { url: c.sel, fala: c.fala });
  state.busy = true; const gb = $('#generate'); gb.disabled = true; gb.innerHTML = '<span class="spin"></span>Montando o vídeo…';
  $('#ugc-montar').disabled = true;
  $('#progress-card').hidden = false; $('#result').hidden = true;
  $('#progress-card').scrollIntoView({ behavior: 'smooth', block: 'center' });
  try { await ugcMontar(takes.map((t) => t.url), takes.map((t) => t.fala), ugc.job.motor === 'heygen' ? { trocarVoz: false, audios: takes.map((t) => t.audioUrl || null) } : {}); }
  catch (e) { setProgress(0, '⚠️ ' + e.message); if (ugc.job) paintRevisar(); }
  finally { state.busy = false; gb.disabled = false; paintTipo(); }
}

async function ugcMontar(clipes, falas, extra = {}) {
  setProgress(0.66, 'Colocando a sua voz e juntando');
  const body = { ...extra, acao: 'montar', clipes, falas, voice: $('#voice').value, music: $('#music').value, hd: state.quality === 'hd',
    title: state.product?.name, caption: buildCaption(), whatsapp: state.whatsapp, offerLink: state.product?.offerLink,
    letreiros: $('#ugc-letreiros').checked, hook: $('#hook').value, placas: state.placas, ctaEscrita: state.ctaEscrita,
    product: { price: state.product?.price, priceMax: state.product?.priceMax, rating: state.product?.rating, sales: state.product?.sales } };
  const r = await fetch('/api/ugc', { method: 'POST', headers: { 'content-type': 'application/json', 'x-app-pin': state.pin }, body: JSON.stringify(body) });
  if (!r.ok || !r.body) throw new Error((await r.json().catch(() => ({}))).error || `Erro ${r.status}`);
  const reader = r.body.getReader(); const dec = new TextDecoder(); let buf = '', fim = false;
  for (;;) {
    const { value, done } = await reader.read(); if (done) break;
    buf += dec.decode(value, { stream: true }); let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1); if (!line.trim()) continue;
      const m = JSON.parse(line);
      if (m.p) setProgress(0.66 + 0.34 * m.p, m.msg);
      if (m.error) throw new Error(m.error);
      if (m.done) { fim = true; ugc.job = null; saveJob(); paintStart(); showResult(m.video); }
    }
  }
  if (!fim) throw new Error('A conexão caiu. O vídeo pode aparecer em Meus vídeos em instantes.');
}

// ---------- início ----------
$('#link').value = S.link || '';
$('#script').value = S.script || '';
$('#hook').value = S.hook || '';
paintQuality();
renderEditor();
show(state.pin ? 'create' : 'pin');
if (state.pin) { paintTipo(); perfilPronto().catch(() => {}); }
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
