// FlowBooster (flow.nucleodameta.com/api/v1) pelo cofre: o token fica no Supabase, nunca no app.
import { vault } from './vault.js';

export async function flow(method, path, body) {
  const { ok, status, json } = await vault({ action: 'flow', method, path, body });
  const b = json?.body ?? json;
  if (!ok || json?.ok === false) {
    const msg = b?.error || b?.detail || b?.message || json?.error || `FlowBooster ${json?.status || status}`;
    const e = new Error(typeof msg === 'string' ? msg : JSON.stringify(msg).slice(0, 200)); e.status = json?.status || status; throw e;
  }
  return b?.data ?? b;
}

// Normaliza a resposta de imagem/vídeo do FlowBooster
export function flowState(j = {}) {
  const st = String(j.status || j.state || '').toLowerCase();
  const url = j.video_url || j.image_url || j.url || j.result_url || (Array.isArray(j.images) && (j.images[0]?.url || j.images[0])) || (Array.isArray(j.image_urls) && j.image_urls[0]) || null;
  const done = !!url && (!st || ['done', 'completed', 'succeeded', 'success', 'ready'].includes(st));
  const failed = ['failed', 'error', 'cancelled', 'canceled'].includes(st);
  return { id: j.id || j.pedido_id || null, status: st || (done ? 'done' : 'pending'), url: done ? url : null, failed, error: failed ? String(j.error || j.message || 'falhou') : null };
}

// Troca a voz de um áudio (já no storage) pela voz clonada dela, mantendo o tempo da fala
export async function sts(audioUrl, voice = 'clone') {
  const { ok, json } = await vault({ action: 'sts', voice, audio_url: audioUrl });
  if (!ok || !json?.audio_base64) throw new Error('Troca de voz: ' + (json?.error || 'falhou'));
  return Buffer.from(json.audio_base64, 'base64');
}
