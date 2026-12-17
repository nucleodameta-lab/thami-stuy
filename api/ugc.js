// UGC com avatar: foto inicial (Nano Banana Pro) → clipes falando (Omni 1.2) → voz dela por cima → vídeo final.
import { promises as fs, createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { waitUntil } from '@vercel/functions';
import { checkPin, readJson } from './_lib/common.js';
import { put, del } from './_lib/blob.js';
import { flow, flowState, sts } from './_lib/flow.js';
import { startImagePrompt, clipPrompt, listaModelos } from './_lib/ugc-prompts.js';
import { getFfmpeg } from './_lib/ffmpeg.js';
import { musicUrl, MUSIC_NAMES } from './_lib/music.js';
import { probe, MASTER } from './_lib/render.js';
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
  const out = await Promise.all(falas.map(async (fala, i) => {
    const prompt = clipPrompt({ modelo: b.modelo, fala, d, primeiro: i === 0, ultimo: i === falas.length - 1 });
    const j = await flow('POST', '/videos', { mode: 'i2v', model: 'omni-1.2', aspect: '9:16', duration: d, resolution: '720p', prompt, image_url: img });
    return { ...flowState(j), fala, creditos: j.creditos ?? null };
  }));
  return { clipes: out, duracao: d };
}

async function status(b) {
  const tipo = b.tipo === 'images' ? 'images' : 'videos';
  const ids = (b.ids || []).map(String).filter((x) => /^[A-Za-z0-9_.-]+$/.test(x)).slice(0, 6);
  return Promise.all(ids.map(async (id) => {
    try { return { ...flowState(await flow('GET', `/${tipo}/${id}`)), id }; } catch (e) { return { id, status: 'pending', error: e.message }; }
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
      parts.push({ file: out, dur: meta.duration || 8 });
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
    let fc = parts.map((_, i) => `[${i}:v][${i}:a]`).join('') + `concat=n=${n}:v=1:a=1[v][a0];`;
    fc += musicFile
      ? `[${n}:a]aresample=44100,aformat=channel_layouts=stereo,volume=0.08,afade=t=out:st=${(total - 1).toFixed(2)}:d=1[m];[a0][m]amix=inputs=2:duration=first:normalize=0,${MASTER}[a]`
      : `[a0]anull[a0b];[a0b]${MASTER}[a]`;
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
      const fn = { imagem, clipes, status }[b.acao];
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
