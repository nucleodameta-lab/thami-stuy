import { list, put } from './blob.js';

export const MUSIC_NAMES = ['animada', 'pop', 'suave', 'lofi'];

// Links temporários das trilhas geradas no ElevenLabs. Na primeira vez que o
// servidor precisa de uma trilha, ele copia para o Blob e passa a usar a cópia.
const SEED = {
  pop: 'https://elevenlabsusercontent.com/database/workspace/5d8b9a0c7c4c44829a5d2968472edfb5/content_generation/qvQg1YSusXPwope4601Q/veLi9X8FZdCsrU5lUNUH/content.mp3?Expires=1797541200&KeyName=assets-cdn-key-1&Signature=uXbKlqy8u6_TVTDaGZLcIBugdaA=',
  suave: 'https://elevenlabsusercontent.com/database/workspace/5d8b9a0c7c4c44829a5d2968472edfb5/content_generation/TXrq0sWiqDZOVowG9Lq2/zqkx6cNiAQze9GNpmHhQ/content.mp3?Expires=1797541200&KeyName=assets-cdn-key-1&Signature=rBbYNRWTyjXJ2CuqugGZNo2GHYY=',
  lofi: 'https://elevenlabsusercontent.com/database/workspace/5d8b9a0c7c4c44829a5d2968472edfb5/content_generation/L96K6pofT54Z3brsGL8K/AhDVsZ4XaHX9W1eWDCoh/content.mp3?Expires=1797541200&KeyName=assets-cdn-key-1&Signature=557737k80ZpiI_A2FvZbJLvXg6w=',
  animada: 'https://elevenlabsusercontent.com/database/workspace/5d8b9a0c7c4c44829a5d2968472edfb5/content_generation/a3Pu2SUjpeLHo16txnzi/7qy0DmeyOv0xgydMO6Iu/content.mp3?Expires=1797541200&KeyName=assets-cdn-key-1&Signature=uLF5ZELSibP5x8CjsgrpOJOgglU=',
};

export async function musicUrl(name) {
  const { blobs } = await list({ prefix: 'music' });
  const hit = blobs.find((b) => (b.pathname || '').replace(/^music\//, '').startsWith(name + '-') || (b.pathname || '').replace(/^music\//, '') === name + '.mp3');
  if (hit) return hit.url;
  const seed = SEED[name];
  if (!seed || !seed.startsWith('https://')) return null;
  const r = await fetch(seed);
  if (!r.ok) return null;
  const b = await put(`music/${name}.mp3`, Buffer.from(await r.arrayBuffer()), { access: 'public', contentType: 'audio/mpeg', addRandomSuffix: true });
  return b.url;
}

export async function seedAll() {
  const out = {};
  for (const n of MUSIC_NAMES) { try { out[n] = (await musicUrl(n)) ? 'ok' : 'faltando'; } catch (e) { out[n] = 'erro ' + e.message.slice(0, 60); } }
  return out;
}
