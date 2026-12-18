// UGC com avatar: foto inicial (Nano Banana Pro) → clipes falando → vídeo final.
// Motor "omni" (avatar genérico, FlowBooster): o avatar fala sozinho e a voz dela entra por cima (troca de voz).
// Motor "heygen" (fotos dela, WaveSpeed pelo cofre): a fala exata sai do ElevenLabs com a voz dela e o HeyGen faz a boca acompanhar.
import { promises as fs, createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { waitUntil } from '@vercel/functions';
import { checkPin, readJson, tts } from './_lib/common.js';
import { vault } from './_lib/vault.js';
import { put, del } from './_lib/blob.js';
import { flow, flowState, sts } from './_lib/flow.js';
import { startImagePrompt, clipPrompt, listaModelos } from './_lib/ugc-prompts.js';
import { getFfmpeg } from './_lib/ffmpeg.js';
import { musicUrl, MUSIC_NAMES } from './_lib/music.js';
import { probe, MASTER } from './_lib/render.js';
import { planVitrine, buildVitrineAss, synthSfx } from './_lib/vitrine.js';

const FONTS = path.join(process.cwd(), 'api', '_assets', 'fonts');
import { spawn } from 'node:child_process';

export const config = { maxDuration: 300 };
const httpsOnly = (u) => typeof u === 'string' && /^https:\/\//.test(u);

async function download(url, file) {
  if (!httpsOnly(url)) throw new Error('Link inválido');
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Não consegui baixar (${r.status})`);
  await pipeline(Readable.fromWeb(r.body), createWriteStream(file));
}
// A API aceita data:URL; manda as fotos assim para não depender de link público
async function asDataUrl(url) {
  if (!httpsOnly(url)) return null;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Não consegui ler uma foto (${r.status})`);
  let buf = Buffer.from(await r.arrayBuffer());
  let type = (r.headers.get('content-type') || 'image/jpeg').split(';')[0];
  if (buf.length > 600 * 1024 || !/jpe?g|png|webp/.test(type)) {
    // reduz para no máximo 1280 px (o cofre e a API têm limite de tamanho)
    const ffmpeg = await getFfmpeg();
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'img-'));
    try {
      const a = path.join(dir, 'in'), o = path.join(dir, 'out.jpg');
      await fs.writeFile(a, buf);
      await run(ffmpeg, ['-hide_banner', '-y', '-i', a, '-frames:v', '1', '-vf', "scale='min(1280,iw)':-2", '-q:v', '3', o]);
      buf = await fs.readFile(o); type = 'image/jpeg';
    } finally { fs.rm(dir, { recursive: true, force: true }).catch(() => {}); }
  }
  return `data:${type};base64,${buf.toString('base64')}`;
}
// onde a fala começa e termina dentro do clipe (para a legenda palavra a palavra)
export function falaJanela(bin, file, dur) {
  return new Promise((resolve) => {
    const p = spawn(bin, ['-hide_banner', '-i', file, '-af', 'silencedetect=n=-32dB:d=0.3', '-vn', '-f', 'null', '-']); let err = '';
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', () => resolve([0.3, dur - 0.3]));
    p.on('close', () => {
      const ini = [...err.matchAll(/silence_start: ([\d.]+)/g)].map((m) => +m[1]);
      const fim = [...err.matchAll(/silence_end: ([\d.]+)/g)].map((m) => +m[1]);
      let a = 0, b = dur;
      if (ini.length && ini[0] < 0.15 && fim.length) a = fim[0];
      const ult = ini[ini.length - 1];
      if (ult != null && ult > a + 1 && (fim.length < ini.length || fim[fim.length - 1] > dur - 0.2)) b = ult;
      if (b - a < 1) { a = 0.3; b = dur - 0.3; }
      resolve([a, b]);
    });
  });
}
export function palavras(fala, a, b, off) {
  const ws = String(fala || '').trim().split(/\s+/).filter(Boolean);
  const peso = ws.map((w) => w.length + 2), tot = peso.reduce((x, y) => x + y, 0) || 1;
  let t = a; const out = [];
  ws.forEach((w, i) => { const d = (b - a) * peso[i] / tot; out.push({ text: w, start: off + t, end: off + t + d * 0.92 }); t += d; });
  return out;
}

function run(bin, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args); let err = '';
    p.stderr.on('data', (d) => { err += d; if (err.length > 20000) err = err.slice(-10000); });
    p.on('error', reject);
    p.on('close', (c) => (c === 0 ? resolve() : reject(new Error(`ffmpeg falhou (${c}): ${err.slice(-800)}`))));
  });
}

async function imagem(b) {
  const refs = (b.refs || []).filter(httpsOnly).slice(0, 5);
  if (!refs.length) throw new Error(b.pessoa === 'eu' ? 'Envie pelo menos a sua foto de frente' : 'Escolha um avatar');
  if (!httpsOnly(b.produtoFoto)) throw new Error('Escolha a foto do produto');
  const image_urls = await Promise.all([...refs, b.produtoFoto].map(asDataUrl));
  const prompt = startImagePrompt({ modelo: b.modelo, pessoa: b.pessoa, nRefs: refs.length, produto: String(b.produtoNome || '').slice(0, 80) });
  const j = await flow('POST', '/images', { model: 'nano-pro', aspect: '9:16', prompt, image_urls });
  return flowState(j);
}

async function clipes(b) {
  const falas = (b.falas || []).map((f) => String(f).trim()).filter(Boolean).slice(0, 5);
  if (!falas.length) throw new Error('Escreva o roteiro (uma linha por cena)');
  if (!httpsOnly(b.imagem)) throw new Error('Falta a foto inicial aprovada');
  const img = await asDataUrl(b.imagem);
  const d = Math.min(10, Math.max(5, Number(b.duracao) || 8));
  // refazer uma cena: offset/totalCenas dizem a posição dela no vídeo (abertura e fechamento mudam o prompt)
  const off = Math.max(0, Number(b.offset) || 0), tot = Math.max(falas.length + off, Number(b.totalCenas) || 0);
  const out = await Promise.all(falas.map(async (fala, i) => {
    const prompt = clipPrompt({ modelo: b.modelo, fala, d, primeiro: off + i === 0, ultimo: off + i === tot - 1 });
    const j = await flow('POST', '/videos', { mode: 'i2v', model: 'omni-1.2', aspect: '9:16', duration: d, resolution: '720p', prompt, image_url: img });
    return { ...flowState(j), fala, creditos: j.creditos ?? null };
  }));
  return { clipes: out, duracao: d };
}

// HeyGen Avatar 6 Turbo: cada fala vira um áudio exato com a voz dela e um clipe com a boca sincronizada
const HG_PROMPT = 'Natural UGC selfie video for social media. She holds the product near the camera, speaks warmly and naturally to the camera, small natural head and hand movements, keeps the same face, clothes and background as the photo.';
async function falar(b) {
  const falas = (b.falas || []).map((f) => String(f).trim()).filter(Boolean).slice(0, 5);
  if (!falas.length) throw new Error('Escreva o roteiro (uma linha por cena)');
  if (!httpsOnly(b.imagem)) throw new Error('Falta a foto inicial aprovada');
  const voice = b.voice === 'pro' ? 'pro' : 'clone';
  const speed = Math.min(1.2, Math.max(0.8, Number(b.speed) || 1.05));
  // uma fala por vez: o ElevenLabs limita pedidos simultâneos
  const out = [];
  for (const fala of falas) out.push(await (async () => {
    try {
      const { audio } = await tts({ text: fala, voice, speed });
      const up = await put(`tmp/fala-${Date.now()}.mp3`, audio, { contentType: 'audio/mpeg', addRandomSuffix: true });
      const { ok, json } = await vault({ action: 'avatar', image_url: b.imagem, audio_url: up.url, prompt: HG_PROMPT, resolution: '1080p' });
      if (!ok || json?.ok === false || !json?.id) throw new Error(json?.error || 'HeyGen não aceitou o pedido');
      return { id: 'hg-' + json.id, status: 'pending', url: null, failed: false, error: null, fala, audioUrl: up.url };
    } catch (e) {
      return { id: null, status: 'failed', url: null, failed: true, error: e.message, fala };
    }
  })());
  return { clipes: out, motor: 'heygen' };
}

async function statusHeygen(id) {
  const { ok, json } = await vault({ action: 'avatar_status', id: id.slice(3) });
  if (!ok && !json?.status) throw new Error(json?.error || 'HeyGen sem resposta');
  const st = String(json.status || '').toLowerCase();
  const url = Array.isArray(json.outputs) && json.outputs[0];
  if (st === 'completed' && url) return { id, status: 'done', url, failed: false, error: null };
  if (st === 'failed') return { id, status: 'failed', url: null, failed: true, error: String(json.error || 'HeyGen falhou') };
  return { id, status: st || 'pending', url: null, failed: false, error: null };
}

async function status(b) {
  const tipo = b.tipo === 'images' ? 'images' : 'videos';
  const ids = (b.ids || []).map(String).filter((x) => /^[A-Za-z0-9_.-]+$/.test(x)).slice(0, 6);
  return Promise.all(ids.map(async (id) => {
    try {
      if (id.startsWith('hg-')) return await statusHeygen(id);
      return { ...flowState(await flow('GET', `/${tipo}/${id}`)), id };
    } catch (e) { return { id, status: 'pending', error: e.message }; }
  }));
}

async function montar(b, progress) {
  const ffmpeg = await getFfmpeg();
  const urls = (b.clipes || []).filter(httpsOnly).slice(0, 6);
  if (!urls.length) throw new Error('Nenhum clipe pronto');
  const id = new Date().toISOString().slice(0, 10).replace(/-/g, '') + '-' + crypto.randomBytes(5).toString('hex');
  const work = await fs.mkdtemp(path.join(os.tmpdir(), 'ugc-'));
  const tmpUploads = [];
  try {
    const hd = !!b.hd, W = hd ? 1080 : 720, H = hd ? 1920 : 1280;
    const parts = [];
    let vozTrocada = 0;
    for (const [i, u] of urls.entries()) {
      progress(0.05 + 0.6 * (i / urls.length), `Colocando a sua voz na cena ${i + 1} de ${urls.length}`);
      const clip = path.join(work, `c${i}.mp4`);
      await download(u, clip);
      const meta = await probe(ffmpeg, clip);
      let audio = null;
      const audioOriginal = Array.isArray(b.audios) ? b.audios[i] : null;
      if (!meta.hasAudio && httpsOnly(audioOriginal)) {
        try { audio = path.join(work, `o${i}.mp3`); await download(audioOriginal, audio); vozTrocada++; } catch (e) { console.log('áudio da fala falhou', e.message); audio = null; }
      } else if (meta.hasAudio && b.trocarVoz === false) vozTrocada++;
      if (meta.hasAudio && b.trocarVoz !== false) {
        try {
          const a = path.join(work, `a${i}.mp3`);
          await run(ffmpeg, ['-hide_banner', '-y', '-i', clip, '-vn', '-ac', '1', '-ar', '44100', '-b:a', '128k', a]);
          const up = await put(`tmp/sts-${id}-${i}.mp3`, await fs.readFile(a), { contentType: 'audio/mpeg', addRandomSuffix: true });
          tmpUploads.push(up.url);
          audio = path.join(work, `v${i}.mp3`);
          await fs.writeFile(audio, await sts(up.url, b.voice === 'pro' ? 'pro' : 'clone'));
          vozTrocada++;
        } catch (e) { console.log('troca de voz falhou', e.message); audio = null; }
      }
      const out = path.join(work, `p${i}.mp4`);
      const ain = audio ? ['-i', audio] : meta.hasAudio ? [] : ['-f', 'lavfi', '-t', '1', '-i', 'anullsrc=r=44100:cl=stereo'];
      const amap = audio || !meta.hasAudio ? '1:a' : '0:a';
      await run(ffmpeg, ['-hide_banner', '-y', '-i', clip, ...ain,
        '-filter_complex', `[0:v]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},fps=30,format=yuv420p,setsar=1[v];[${amap}]aresample=44100,aformat=channel_layouts=stereo,apad[a]`,
        '-map', '[v]', '-map', '[a]', '-t', String(meta.duration || 8), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-c:a', 'aac', '-b:a', '160k', out]);
      const dur = meta.duration || 8;
      parts.push({ file: out, dur, janela: b.letreiros ? await falaJanela(ffmpeg, out, dur) : null });
    }
    progress(0.72, 'Juntando as cenas');
    const total = parts.reduce((s, p) => s + p.dur, 0);
    let musicFile = null;
    if (b.music && b.music !== 'nenhuma') {
      try {
        const name = b.music === 'aleatoria' || !MUSIC_NAMES.includes(b.music) ? MUSIC_NAMES[Math.floor(Math.random() * MUSIC_NAMES.length)] : b.music;
        const mu = await musicUrl(name);
        if (mu) { musicFile = path.join(work, 'm.mp3'); await download(mu, musicFile); }
      } catch (e) { console.log('música falhou', e.message); }
    }
    const args = ['-hide_banner', '-y'];
    parts.forEach((p) => args.push('-i', p.file));
    if (musicFile) args.push('-stream_loop', '-1', '-i', musicFile);
    const n = parts.length;
    // Letreiros, legenda palavra a palavra, selos e CTA por cima (opcional, igual ao modelo Vitrine)
    let sfxIdx = -1, overlay = '';
    if (b.letreiros) {
      const falas = (b.falas || []).map(String);
      const words = []; let off = 0;
      parts.forEach((p, i) => { if (falas[i] && p.janela) words.push(...palavras(falas[i], p.janela[0], p.janela[1], off)); off += p.dur; });
      if (words.length) {
        const pr = b.product || {};
        const product = { price: +pr.price || null, priceMax: +pr.priceMax || null, rating: +pr.rating || null, sales: +pr.sales || null };
        const plan = planVitrine({ words, product, placas: Array.isArray(b.placas) ? b.placas.slice(0, 4) : [], hook: b.hook || null, total, lead: 0 });
        const consultado = new Date().toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' });
        const assFile = path.join(work, 'caps.ass');
        await fs.writeFile(assFile, buildVitrineAss({ W, H, words, lead: 0, total, product, plan, captions: true, ctaTexto: b.ctaEscrita, slots: [{ a: 0, b: total, card: false }], consultado }));
        const sfx = path.join(work, 'sfx.wav');
        await synthSfx(sfx, { total, plan, slots: [{ a: 0, b: total, card: false }] });
        args.push('-i', sfx); sfxIdx = n + (musicFile ? 1 : 0);
        const esc = (x) => x.replace(/\\/g, '/').replace(/:/g, '\\:');
        overlay = `[vc]subtitles='${esc(assFile)}':fontsdir='${esc(FONTS)}',format=yuv420p[v];`;
      }
    }
    let fc = parts.map((_, i) => `[${i}:v][${i}:a]`).join('') + `concat=n=${n}:v=1:a=1[${overlay ? 'vc' : 'v'}][a0];` + overlay;
    const mix = ['[a0]'];
    if (musicFile) { fc += `[${n}:a]aresample=44100,aformat=channel_layouts=stereo,volume=0.08,afade=t=out:st=${(total - 1).toFixed(2)}:d=1[m];`; mix.push('[m]'); }
    if (sfxIdx >= 0) { fc += `[${sfxIdx}:a]aresample=44100,aformat=channel_layouts=stereo,volume=0.7,apad[sx];`; mix.push('[sx]'); }
    fc += mix.length > 1 ? `${mix.join('')}amix=inputs=${mix.length}:duration=first:normalize=0,${MASTER}[a]` : `[a0]${MASTER}[a]`;
    const final = path.join(work, 'final.mp4');
    args.push('-filter_complex', fc, '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-profile:v', 'high', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', '-metadata', `comment=${id}`, final);
    await run(ffmpeg, args);
    const thumb = path.join(work, 't.jpg');
    await run(ffmpeg, ['-hide_banner', '-y', '-ss', '1', '-i', final, '-frames:v', '1', '-vf', 'scale=360:-2', '-q:v', '4', thumb]);
    progress(0.94, 'Salvando em Meus vídeos');
    const [v, t] = await Promise.all([
      put(`videos/${id}.mp4`, await fs.readFile(final), { contentType: 'video/mp4', addRandomSuffix: true }),
      put(`videos/${id}.jpg`, await fs.readFile(thumb), { contentType: 'image/jpeg', addRandomSuffix: true }),
    ]);
    const meta = {
      id, createdAt: new Date().toISOString(), title: String(b.title || 'Vídeo UGC').slice(0, 120), video: v.url, thumb: t.url, ugc: true,
      duration: +total.toFixed(2), hd, caption: String(b.caption || '').slice(0, 2000), whatsapp: String(b.whatsapp || '').slice(0, 2000),
      offerLink: String(b.offerLink || ''), script: (b.falas || []).join('\n'), vozTrocada: `${vozTrocada}/${n}`,
      sizeMB: +((await fs.stat(final)).size / 1048576).toFixed(1),
    };
    await put(`meta/${id}.json`, JSON.stringify(meta), { contentType: 'application/json', addRandomSuffix: true });
    return meta;
  } finally {
    if (tmpUploads.length) del(tmpUploads).catch(() => {});
    fs.rm(work, { recursive: true, force: true }).catch(() => {});
  }
}

export default async function handler(req, res) {
  if (!(await checkPin(req, res))) return;
  if (req.method === 'GET') return res.json({ modelos: listaModelos() });
  const b = await readJson(req);
  if (b.acao !== 'montar') {
    try {
      const fn = { imagem, clipes, falar, status }[b.acao];
      if (!fn) return res.status(400).json({ error: 'Ação desconhecida' });
      return res.json(await fn(b));
    } catch (e) {
      console.error(e);
      return res.status(e.status === 401 ? 401 : 500).json({ error: e.message });
    }
  }
  res.setHeader('content-type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  let open = true;
  req.on('close', () => { open = false; });
  const send = (o) => { if (open) { try { res.write(JSON.stringify(o) + '\n'); } catch { open = false; } } };
  send({ p: 0.02, msg: 'Começando' });
  const ping = setInterval(() => send({ ping: 1 }), 8000);
  const work = montar(b, (p, msg) => send({ p: +p.toFixed(3), msg }))
    .then((meta) => send({ done: true, video: meta }))
    .catch((e) => { console.error(e); send({ error: e.message }); })
    .finally(() => { clearInterval(ping); if (open) res.end(); });
  waitUntil(work);
  await work;
}
