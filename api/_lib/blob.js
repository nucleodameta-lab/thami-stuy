// Substitui o @vercel/blob: guarda no Storage do Supabase via cofre.
import crypto from 'node:crypto';
import { vault } from './vault.js';

export async function put(pathname, data, { contentType = 'application/octet-stream', addRandomSuffix = false } = {}) {
  let p = pathname;
  if (addRandomSuffix) { const i = p.lastIndexOf('.'); const s = '-' + crypto.randomBytes(4).toString('hex'); p = i > 0 ? p.slice(0, i) + s + p.slice(i) : p + s; }
  const { json, ok } = await vault({ action: 'put', path: p });
  if (!ok) throw new Error('Armazenamento: ' + (json.error || 'falhou'));
  const r = await fetch(json.signedUrl, { method: 'PUT', headers: { 'content-type': contentType, 'x-upsert': 'true' }, body: data });
  if (!r.ok) throw new Error(`Armazenamento ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return { url: json.url, pathname: p };
}

export async function list({ prefix = '' } = {}) {
  const { json, ok } = await vault({ action: 'list', prefix: prefix.replace(/\/$/, '') });
  if (!ok) throw new Error('Armazenamento: ' + (json.error || 'falhou'));
  return { blobs: json.blobs || [] };
}

export async function del(urls) {
  const { json, ok } = await vault({ action: 'remove', paths: [].concat(urls) });
  if (!ok) throw new Error('Armazenamento: ' + (json.error || 'falhou'));
}
