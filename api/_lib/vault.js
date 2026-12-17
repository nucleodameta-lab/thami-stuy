// Fala com o cofre (Supabase Edge Function): chaves da Shopee/ElevenLabs e armazenamento dos vídeos.
import { AsyncLocalStorage } from 'node:async_hooks';

export const ctx = new AsyncLocalStorage();
const VAULT = process.env.VAULT_URL || 'https://uukyaggohdywjqboiahi.supabase.co/functions/v1/thami-vault';

// Só existe um PIN válido, então guardar o último PIN conferido é seguro.
let lastPin = '';
export const usePin = (p) => { lastPin = p; };

export async function vault(body, pin = ctx.getStore()?.pin || lastPin) {
  const r = await fetch(VAULT, { method: 'POST', headers: { 'content-type': 'application/json', 'x-app-pin': pin || '' }, body: JSON.stringify(body) });
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch { json = { error: text.slice(0, 300) }; }
  if (r.status === 401) { const e = new Error('PIN inválido'); e.status = 401; throw e; }
  return { status: r.status, ok: r.ok, json };
}

const good = new Map();
export async function pinOk(pin) {
  if (!pin) return false;
  if (good.has(pin) && Date.now() - good.get(pin) < 10 * 60e3) return true;
  try { await vault({ action: 'ping' }, pin); good.set(pin, Date.now()); return true; } catch { return false; }
}
