// Motor de vídeo: monta um vídeo vertical 9:16 a partir de cenas (fotos/vídeos),
// narração com tempos por palavra, legendas animadas, música e transições.
import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { planVitrine, buildVitrineAss, synthSfx } from './vitrine.js';

const FPS = 30;

export function rng(seed) {
  // mulberry32: aleatório reproduzível por vídeo
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
const between = (r, a, b) => a + (b - a) * r();
const even = (n) => Math.max(2, Math.round(n / 2) * 2);

export function run(bin, args, { onStderr } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => {
      const s = d.toString();
      err = (err + s).slice(-20000);
      onStderr?.(s);
    });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve(err) : reject(new Error(`ffmpeg falhou (${code}): ${err.slice(-1500)}`))));
  });
}

// Lê duração e tamanho usando só o ffmpeg (sem ffprobe)
export async function probe(ffmpeg, file) {
  let out = '';
  try { await run(ffmpeg, ['-hide_banner', '-i', file]); } catch (e) { out = e.message; }
  const dur = out.match(/Duration: (\d+):(\d+):([\d.]+)/);
  const size = out.match(/Video: [^\n]*?(\d{2,5})x(\d{2,5})/);
  const rot = /rotate\s*:\s*(-?90|270)|displaymatrix: rotation of (-?90|270)/.test(out);
  let w = size ? +size[1] : 0, h = size ? +size[2] : 0;
  if (rot) [w, h] = [h, w];
  return {
    duration: dur ? +dur[1] * 3600 + +dur[2] * 60 + +dur[3] : 0,
    width: w, height: h,
    hasAudio: /Audio: /.test(out),
  };
}

// ---------- Legendas (ASS) ----------
function assTime(t) {
  t = Math.max(0, t);
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = Math.floor(t % 60), cs = Math.floor((t % 1) * 100);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}
const assEsc = (s) => String(s).replace(/[{}\\]/g, '').replace(/\n/g, ' ');
// cor ASS é &HBBGGRR&
const hex2ass = (hex) => { const h = hex.replace('#', ''); return `&H00${h.slice(4, 6)}${h.slice(2, 4)}${h.slice(0, 2)}&`.toUpperCase(); };

export const CAPTION_THEMES = [
  { name: 'amarelo', hl: '#FFD400' },
  { name: 'rosa', hl: '#FF4FA3' },
  { name: 'verde', hl: '#3CFF8F' },
  { name: 'laranja', hl: '#FF8A1F' },
  { name: 'ciano', hl: '#35E0FF' },
];

export function chunkWords(words, maxWords = 3, maxChars = 18) {
  const chunks = [];
  let cur = [];
  const flush = () => { if (cur.length) chunks.push(cur); cur = []; };
  for (const w of words) {
    const len = cur.reduce((a, x) => a + x.text.length + 1, 0) + w.text.length;
    if (cur.length && (cur.length >= maxWords || len > maxChars)) flush();
    cur.push(w);
    if (/[.!?,;:…]$/.test(w.text)) flush();
  }
  flush();
  return chunks;
}

export function buildAss({ W, H, words, offset, captions, hook, hookEnd, theme, font, total }) {
  const scale = W / 1080;
  const fs = Math.round(90 * scale), outline = Math.max(3, Math.round(7 * scale));
  const hookFs = Math.round(70 * scale);
  const lines = [
    '[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${W}`, `PlayResY: ${H}`, 'WrapStyle: 0', 'ScaledBorderAndShadow: yes', '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Cap,${font},${fs},&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,0,0,0,0,100,100,0,0,1,${outline},${Math.round(2 * scale)},2,${Math.round(60 * scale)},${Math.round(60 * scale)},${Math.round(H * 0.155)},1`,
    `Style: Hook,${font},${hookFs},&H00FFFFFF,&H00FFFFFF,${hex2ass(theme.hookBg || '#E8175D')},&H00000000,0,0,0,0,100,100,0,0,3,${Math.round(18 * scale)},0,8,${Math.round(70 * scale)},${Math.round(70 * scale)},${Math.round(H * 0.085)},1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];
  if (hook) {
    const pop = '{\\fad(120,200)\\t(0,180,\\fscx108\\fscy108)\\t(180,320,\\fscx100\\fscy100)}';
    lines.push(`Dialogue: 1,${assTime(0.05)},${assTime(hookEnd)},Hook,,0,0,0,,${pop}${assEsc(hook).toUpperCase()}`);
  }
  if (captions && words.length) {
    const hl = hex2ass(theme.hl);
    const chunks = chunkWords(words);
    chunks.forEach((ch, ci) => {
      const next = chunks[ci + 1];
      const chunkEnd = next ? next[0].start : Math.min(total, ch[ch.length - 1].end + 0.6);
      ch.forEach((w, wi) => {
        const s = w.start + offset;
        const e = (wi + 1 < ch.length ? ch[wi + 1].start : chunkEnd) + offset;
        if (e - s < 0.02) return;
        const txt = ch.map((x, xi) => {
          const t = assEsc(x.text).toUpperCase();
          return xi === wi ? `{\\c${hl}\\fscx112\\fscy112}${t}{\\c&H00FFFFFF&\\fscx100\\fscy100}` : t;
        }).join(' ');
        const intro = wi === 0 ? '{\\t(0,90,\\fscx104\\fscy104)\\t(90,160,\\fscx100\\fscy100)}' : '';
        lines.push(`Dialogue: 0,${assTime(s)},${assTime(e)},Cap,,0,0,0,,${intro}${txt}`);
      });
    });
  }
  return lines.join('\n') + '\n';
}

// ---------- Cenas ----------
// Planeja quantas fatias de tempo e qual cena vai em cada uma.
export function planSlots(scenes, total, r, opts = {}) {
  const { shuffle } = opts;
  let order = scenes.map((_, i) => i);
  if (shuffle && order.length > 2) {
    const rest = order.slice(1);
    for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
    order = [order[0], ...rest];
  }
  const target = opts.target || (shuffle ? between(r, 2.6, 3.4) : 3.0);
  let k = Math.max(1, Math.round(total / target));
  k = Math.max(k, Math.min(order.length, Math.ceil(total / 4.5)));
  k = Math.min(k, Math.max(1, Math.floor(total / 1.6)));
  const slots = [];
  for (let i = 0; i < k; i++) slots.push(order[i % order.length]);
  return slots;
}

// volume de rede social (-14 LUFS), igual ao vídeo do fone
export const MASTER = 'loudnorm=I=-14:TP=-1.5:LRA=11,alimiter=limit=0.79,aresample=44100,aformat=sample_rates=44100:channel_layouts=stereo';

const XFADES = ['fade', 'smoothleft', 'smoothright', 'smoothup', 'slideleft', 'slideup', 'circleopen', 'wiperight', 'zoomin', 'fadewhite', 'radial', 'hlslice'];

async function renderSegment(ffmpeg, { scene, meta, outFile, W, H, dur, r, anti, sceneOffset, card }) {
  const isVideo = scene.type === 'video';
  const fit = meta.width && meta.height ? Math.min(W / meta.width, H / meta.height) : 1;
  const fw = even((meta.width || W) * fit), fh = even((meta.height || H) * fit);
  const fills = fw >= W - 4 && fh >= H - 4;

  // Ken Burns: zoom suave, direção aleatória
  const z0 = anti ? between(r, 1.0, 1.05) : 1.0;
  const zoomIn = r() > 0.35;
  const amt = isVideo ? 0.03 : between(r, 0.07, 0.12);
  const zs = zoomIn ? z0 : z0 + amt, ze = zoomIn ? z0 + amt : z0;
  const panX = pick(r, [-1, 0, 1]), panY = pick(r, [-1, 0, 1]);
  const zExpr = `(${zs.toFixed(4)}+(${(ze - zs).toFixed(4)})*t/${dur.toFixed(3)})`;
  const zoom = (w, h) => {
    const cx = `(in_w-${w})/2+${panX}*(in_w-${w})/2*t/${dur.toFixed(3)}*0.8`;
    const cy = `(in_h-${h})/2+${panY}*(in_h-${h})/2*t/${dur.toFixed(3)}*0.8`;
    return `scale=w='trunc(${w}*${zExpr}/2)*2':h='trunc(${h}*${zExpr}/2)*2':eval=frame:flags=bicubic,crop=${w}:${h}:x='${cx}':y='${cy}'`;
  };

  let color = '';
  if (anti) {
    color = `,eq=brightness=${between(r, -0.03, 0.03).toFixed(3)}:contrast=${between(r, 0.96, 1.06).toFixed(3)}:saturation=${between(r, 0.94, 1.12).toFixed(3)},hue=h=${between(r, -4, 4).toFixed(2)}`;
  }
  const grain = anti ? `,noise=alls=${Math.round(between(r, 2, 5))}:allf=t` : '';
  const norm = `fps=${FPS},format=yuv420p,setsar=1`;

  let filter;
  const bgBlur = `scale=${Math.round(W / 4)}:${Math.round(H / 4)}:force_original_aspect_ratio=increase,crop=${Math.round(W / 4)}:${Math.round(H / 4)},boxblur=10:2,scale=${W}:${H}`;
  if (card && !isVideo) {
    // modelo Vitrine: foto num cartão branco no meio, fundo desfocado da própria foto
    const S = even(W * 960 / 1080), x0 = Math.round(W * 60 / 1080), y0 = Math.round(W * 480 / 1080);
    filter = `[0:v]split[a][b];[a]${bgBlur},eq=brightness=-0.22:saturation=1.25[bg];` +
      `[b]scale=${S}:${S}:force_original_aspect_ratio=decrease,pad=${S}:${S}:(ow-iw)/2:(oh-ih)/2:white,${zoom(S, S)}[fg];` +
      `[bg][fg]overlay=${x0}:${y0}${color}${grain},${norm}[v]`;
  } else if (fills) {
    filter = `[0:v]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},${zoom(W, H)}${color}${grain},${norm}[v]`;
  } else {
    filter = `[0:v]split[a][b];` +
      `[a]scale=${Math.round(W / 4)}:${Math.round(H / 4)}:force_original_aspect_ratio=increase,crop=${Math.round(W / 4)}:${Math.round(H / 4)},boxblur=10:2,scale=${W}:${H},eq=brightness=-0.12:saturation=1.15[bg];` +
      `[b]scale=${fw}:${fh},${zoom(fw, fh)}[fg];` +
      `[bg][fg]overlay=(W-w)/2:(H-h)/2-${Math.round(H * 0.04)}${color}${grain},${norm}[v]`;
  }

  const input = isVideo
    ? ['-stream_loop', '-1', '-ss', String(sceneOffset || 0), '-t', dur.toFixed(3), '-i', scene.path]
    : ['-loop', '1', '-framerate', String(FPS), '-t', dur.toFixed(3), '-i', scene.path];
  await run(ffmpeg, ['-hide_banner', '-y', ...input, '-filter_complex', filter, '-map', '[v]', '-an',
    '-t', dur.toFixed(3), '-r', String(FPS), '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '17', outFile]);
}

/**
 * @param {object} o
 * scenes: [{type:'image'|'video', path}]
 * narration: {path, duration, words:[{text,start,end}]}
 * opts: {hd, captions, transitions, music, antiPunicao, hook, seed}
 */
export async function renderVideo({ ffmpeg, fontsDir, musicFile, workDir, scenes, narration, opts, onProgress = () => {} }) {
  const seed = opts.seed ?? Math.floor(Math.random() * 2 ** 31);
  const r = rng(seed);
  const anti = !!opts.antiPunicao;
  const W = opts.hd ? 1080 : 720, H = opts.hd ? 1920 : 1280;
  const vit = opts.estilo === 'vitrine';
  const lead = 0.25, tail = vit ? 1.8 : 0.8;
  const total = +(lead + narration.duration + tail).toFixed(3);
  // Vitrine: cortes secos no ritmo da fala (o flash laranja do letreiro faz a transição), como na skill
  const T = opts.transitions && !vit ? 0.35 : 0;

  const metas = [];
  for (const s of scenes) metas.push(await probe(ffmpeg, s.path));

  const slots = planSlots(scenes, total, r, { shuffle: anti, target: vit ? 2.1 : undefined });
  const n = slots.length;
  // durações: base igual, com pequena variação no modo anti-punição
  let weights = slots.map(() => (anti ? between(r, 0.85, 1.15) : 1));
  const sumW = weights.reduce((a, b) => a + b, 0);
  const shown = weights.map((w) => (w / sumW) * total);
  const segDur = shown.map((d, i) => d + (i < n - 1 ? T : 0));

  const segFiles = [];
  const useCount = {};
  for (let i = 0; i < n; i++) {
    const si = slots[i];
    const scene = scenes[si], meta = metas[si];
    const uses = (useCount[si] = (useCount[si] || 0) + 1) - 1;
    const sceneOffset = scene.type === 'video' && meta.duration > segDur[i] + 0.5
      ? ((uses * segDur[i]) + (anti ? between(r, 0, 1.5) : 0)) % Math.max(0.1, meta.duration - segDur[i])
      : 0;
    const out = path.join(workDir, `seg${i}.mp4`);
    await renderSegment(ffmpeg, { scene, meta, outFile: out, W, H, dur: segDur[i], r, anti, sceneOffset, card: vit });
    segFiles.push(out);
    onProgress(0.1 + 0.6 * ((i + 1) / n), `Montando cena ${i + 1} de ${n}`);
  }

  // Legendas + gancho
  const theme = anti ? pick(r, CAPTION_THEMES) : CAPTION_THEMES[0];
  theme.hookBg = opts.hookColor || '#E8175D';
  const assFile = path.join(workDir, 'caps.ass');
  const slotTimes = []; { let acc = 0; for (let i = 0; i < n; i++) { slotTimes.push({ a: acc, b: acc + shown[i], card: scenes[slots[i]].type !== 'video' }); acc += shown[i]; } }
  let sfxFile = null;
  if (vit) {
    const product = opts.product || {};
    const plan = planVitrine({ words: narration.words, product, placas: opts.placas || [], hook: opts.hook, total, lead });
    const consultado = new Date().toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' });
    await fs.writeFile(assFile, buildVitrineAss({ W, H, words: narration.words, lead, total, product, plan, captions: opts.captions !== false, ctaTexto: opts.ctaEscrita, slots: slotTimes, consultado }));
    sfxFile = path.join(workDir, 'sfx.wav');
    await synthSfx(sfxFile, { total, plan, slots: slotTimes });
  } else {
    await fs.writeFile(assFile, buildAss({
      W, H, words: narration.words, offset: lead, captions: opts.captions !== false,
      hook: opts.hook, hookEnd: Math.min(3.2, total - 0.2), theme, font: 'Montserrat ExtraBold', total,
    }));
  }

  // Junta cenas
  const args = ['-hide_banner', '-y'];
  segFiles.forEach((f) => args.push('-i', f));
  args.push('-i', narration.path);
  const narIdx = n;
  let musIdx = -1;
  if (musicFile) { args.push('-stream_loop', '-1', '-i', musicFile); musIdx = n + 1; }
  let sfxIdx = -1;
  if (sfxFile) { args.push('-i', sfxFile); sfxIdx = musIdx >= 0 ? n + 2 : n + 1; }

  let fc = '';
  let last = '[0:v]';
  if (n === 1) {
    fc += `[0:v]null[vj];`;
  } else if (T > 0) {
    let acc = 0;
    for (let i = 1; i < n; i++) {
      acc += segDur[i - 1] - T;
      const tr = anti ? pick(r, XFADES) : (opts.transitionType || XFADES[(i - 1) % 6]);
      const outL = i === n - 1 ? '[vj]' : `[x${i}]`;
      fc += `${last}[${i}:v]xfade=transition=${tr}:duration=${T}:offset=${acc.toFixed(3)}${outL};`;
      last = outL;
    }
  } else {
    fc += segFiles.map((_, i) => `[${i}:v]`).join('') + `concat=n=${n}:v=1:a=0[vj];`;
  }
  const assPath = assFile.replace(/\\/g, '/').replace(/:/g, '\\:');
  const fontsPath = fontsDir.replace(/\\/g, '/').replace(/:/g, '\\:');
  fc += `[vj]subtitles='${assPath}':fontsdir='${fontsPath}',format=yuv420p[vout];`;

  const delayMs = Math.round(lead * 1000);
  // voz comprimida (mais presença), como na skill
  fc += `[${narIdx}:a]aresample=44100,aformat=channel_layouts=stereo,acompressor=threshold=-18dB:ratio=3:attack=5:release=80,adelay=${delayMs}|${delayMs},apad[nar];`;
  const mixIn = ['[nar]'];
  if (musIdx >= 0) {
    const vol = opts.musicVolume ?? 0.13;
    fc += `[${musIdx}:a]aresample=44100,aformat=channel_layouts=stereo,volume=${vol},afade=t=in:d=0.6,afade=t=out:st=${(total - 1.2).toFixed(2)}:d=1.2[mus];`;
    mixIn.push('[mus]');
  }
  if (sfxIdx >= 0) { fc += `[${sfxIdx}:a]aresample=44100,aformat=channel_layouts=stereo,volume=0.8,apad[sfx];`; mixIn.push('[sfx]'); }
  fc += mixIn.length > 1
    ? `${mixIn.join('')}amix=inputs=${mixIn.length}:duration=first:normalize=0,atrim=0:${total},${MASTER}[aout]`
    : `[nar]atrim=0:${total},${MASTER}[aout]`;

  args.push('-filter_complex', fc, '-map', '[vout]', '-map', '[aout]', '-t', String(total),
    '-c:v', 'libx264', '-preset', opts.hd ? 'veryfast' : 'fast', '-crf', String(anti ? Math.round(between(r, 19, 23)) : 20),
    '-profile:v', 'high', '-level', opts.hd ? '4.1' : '3.1', '-pix_fmt', 'yuv420p', '-r', String(FPS),
    '-c:a', 'aac', '-b:a', '160k', '-ar', '44100', '-movflags', '+faststart',
    '-metadata', `title=${opts.title ? String(opts.title).slice(0, 60) : 'video'}`,
    '-metadata', `comment=${seed.toString(36)}${Date.now().toString(36)}`);
  const outFile = path.join(workDir, 'final.mp4');
  args.push(outFile);
  onProgress(0.72, 'Juntando cenas, voz e legendas');
  await run(ffmpeg, args, {
    onStderr: (s) => {
      const m = s.match(/time=(\d+):(\d+):([\d.]+)/);
      if (m) {
        const t = +m[1] * 3600 + +m[2] * 60 + +m[3];
        onProgress(0.72 + 0.23 * Math.min(1, t / total), 'Finalizando o vídeo');
      }
    },
  });

  const thumb = path.join(workDir, 'thumb.jpg');
  await run(ffmpeg, ['-hide_banner', '-y', '-ss', String(Math.min(1.2, total / 2)), '-i', outFile, '-frames:v', '1', '-vf', 'scale=360:-2', '-q:v', '4', thumb]);
  return { file: outFile, thumb, duration: total, seed, width: W, height: H };
}

// Converte o alinhamento por caractere do ElevenLabs em palavras com tempo
export function wordsFromAlignment(al) {
  if (!al) return [];
  const chars = al.characters, st = al.character_start_times_seconds, en = al.character_end_times_seconds;
  const words = [];
  let cur = null;
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    if (/\s/.test(c)) { if (cur) { words.push(cur); cur = null; } continue; }
    if (!cur) cur = { text: '', start: st[i], end: en[i] };
    cur.text += c; cur.end = en[i];
  }
  if (cur) words.push(cur);
  return words.filter((w) => /[\p{L}\p{N}]/u.test(w.text));
}
