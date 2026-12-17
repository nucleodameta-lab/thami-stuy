import { promises as fs, createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { put } from './_lib/blob.js';
import { waitUntil } from '@vercel/functions';
import { getFfmpeg } from './_lib/ffmpeg.js';
import { checkPin, readJson, tts, BROWSER_UA } from './_lib/common.js';
import { renderVideo, wordsFromAlignment, probe } from './_lib/render.js';
import { musicUrl, MUSIC_NAMES } from './_lib/music.js';

export const config = { maxDuration: 300 };

const ASSETS = path.join(process.cwd(), 'api', '_assets');

async function download(url, file) {
  if (!/^https:\/\//.test(url)) throw new Error('Link de cena inválido');
  const r = await fetch(url, { headers: { 'user-agent': BROWSER_UA, referer: 'https://shopee.com.br/' } });
  if (!r.ok) throw new Error(`Não consegui baixar uma cena (${r.status})`);
  await pipeline(Readable.fromWeb(r.body), createWriteStream(file));
}

async function job(body, progress) {
  const id = new Date().toISOString().slice(0, 10).replace(/-/g, '') + '-' + crypto.randomBytes(5).toString('hex');
  const work = await fs.mkdtemp(path.join(os.tmpdir(), 'vid-'));
  try {
    const { scenes = [], script, voice = 'clone', opts = {}, product = {}, caption = '', whatsapp = '' } = body;
    if (!script || script.trim().length < 10) throw new Error('O roteiro está vazio');
    if (!scenes.length) throw new Error('Escolha pelo menos uma cena');

    progress(0.02, 'Preparando o motor de vídeo');
    const ffmpegReady = getFfmpeg();
    ffmpegReady.catch(() => {});
    progress(0.03, 'Gravando a narração');
    const { audio, alignment } = await tts({ text: script.trim(), voice, speed: opts.speed || 1.05 });
    const narPath = path.join(work, 'nar.mp3');
    await fs.writeFile(narPath, audio);
    const ffmpeg = await ffmpegReady;
    const narMeta = await probe(ffmpeg, narPath);
    const words = wordsFromAlignment(alignment);
    const narDur = narMeta.duration || (words.at(-1)?.end ?? 10);

    progress(0.08, 'Baixando as cenas');
    const local = [];
    await Promise.all(scenes.slice(0, 15).map(async (s, i) => {
      const ext = s.type === 'video' ? '.mp4' : '.jpg';
      const f = path.join(work, `in${i}${ext}`);
      try { await download(s.url, f); local[i] = { type: s.type, path: f }; } catch (e) { console.log('cena falhou', s.url, e.message); }
    }));
    const ok = local.filter(Boolean);
    if (!ok.length) throw new Error('Nenhuma cena pôde ser baixada');

    const musicName = opts.music && opts.music !== 'nenhuma' ? (MUSIC_NAMES.includes(opts.music) ? opts.music : MUSIC_NAMES[Math.floor(Math.random() * MUSIC_NAMES.length)]) : null;
    let musicFile = null;
    if (musicName) {
      try {
        const mu = await musicUrl(musicName);
        if (mu) { musicFile = path.join(work, 'music.mp3'); await download(mu, musicFile); }
      } catch (e) { console.log('música falhou', e.message); musicFile = null; }
    }

    const result = await renderVideo({
      ffmpeg, fontsDir: path.join(ASSETS, 'fonts'), musicFile, workDir: work,
      scenes: ok, narration: { path: narPath, duration: narDur, words },
      opts: { ...opts, title: product.name, hook: opts.hookOn === false ? null : opts.hook, product: { price: product.price, priceMax: product.priceMax, rating: product.rating, sales: product.sales }, placas: Array.isArray(opts.placas) ? opts.placas.slice(0, 4) : [] },
      onProgress: progress,
    });

    progress(0.96, 'Salvando em Meus vídeos');
    const [v, t] = await Promise.all([
      put(`videos/${id}.mp4`, await fs.readFile(result.file), { access: 'public', contentType: 'video/mp4', addRandomSuffix: true }),
      put(`videos/${id}.jpg`, await fs.readFile(result.thumb), { access: 'public', contentType: 'image/jpeg', addRandomSuffix: true }),
    ]);
    const meta = {
      id, createdAt: new Date().toISOString(), title: product.name || 'Vídeo', video: v.url, thumb: t.url,
      duration: result.duration, hd: !!opts.hd, caption, whatsapp: String(whatsapp).slice(0, 2000), offerLink: product.offerLink || '', script,
      sizeMB: +((await fs.stat(result.file)).size / 1048576).toFixed(1),
    };
    await put(`meta/${id}.json`, JSON.stringify(meta), { access: 'public', contentType: 'application/json', addRandomSuffix: true });
    return meta;
  } finally {
    fs.rm(work, { recursive: true, force: true }).catch(() => {});
  }
}

export default async function handler(req, res) {
  if (!(await checkPin(req, res))) return;
  if (req.method !== 'POST') return res.status(405).end();
  const body = await readJson(req);
  res.setHeader('content-type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.setHeader('x-accel-buffering', 'no');
  let open = true;
  req.on('close', () => { open = false; });
  const send = (o) => { if (open) { try { res.write(JSON.stringify(o) + '\n'); } catch { open = false; } } };
  let lastP = 0;
  const progress = (p, msg) => { if (p >= lastP) { lastP = p; send({ p: +p.toFixed(3), msg }); } };
  send({ p: 0.01, msg: 'Começando' });
  const ping = setInterval(() => send({ ping: 1 }), 8000);
  const work = job(body, progress)
    .then((meta) => send({ done: true, video: meta }))
    .catch((e) => { console.error(e); send({ error: e.message }); })
    .finally(() => { clearInterval(ping); if (open) res.end(); });
  waitUntil(work);
  await work;
}
