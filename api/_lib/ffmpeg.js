import { promises as fs, createWriteStream, constants } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';
import path from 'node:path';
import os from 'node:os';

// Acha o ffmpeg. Se a Vercel não empacotou o binário, baixa a mesma versão do ffmpeg-static para /tmp
// (fica guardado enquanto a função estiver quente).
const RELEASE = 'https://github.com/eugeneware/ffmpeg-static/releases/download/b6.0/ffmpeg-linux-x64.gz';
const TMP = path.join(os.tmpdir(), 'ffmpeg-b6.0');
let pending;

async function usable(p) {
  if (!p) return false;
  try { await fs.access(p, constants.X_OK); return true; } catch { return false; }
}

async function bundled() {
  try { const m = await import('ffmpeg-static'); return m.default; } catch { return null; }
}

export function getFfmpeg() {
  pending ||= (async () => {
    const candidates = [process.env.FFMPEG_PATH, await bundled(), path.join(process.cwd(), 'node_modules/ffmpeg-static/ffmpeg'), TMP];
    for (const c of candidates) if (await usable(c)) return c;
    const r = await fetch(RELEASE);
    if (!r.ok) throw new Error(`Não consegui baixar o motor de vídeo (${r.status})`);
    const part = TMP + '.part';
    await pipeline(Readable.fromWeb(r.body), createGunzip(), createWriteStream(part, { mode: 0o755 }));
    await fs.chmod(part, 0o755);
    await fs.rename(part, TMP);
    return TMP;
  })().catch((e) => { pending = null; throw e; });
  return pending;
}
