import crypto from 'node:crypto';
import { readJson, checkPin } from './_lib/common.js';
import { vault } from './_lib/vault.js';

// Devolve um link de envio direto do celular para o armazenamento ("Minhas cenas")
export default async function handler(req, res) {
  if (!(await checkPin(req, res))) return;
  try {
    const { ext = 'jpg' } = await readJson(req);
    const clean = String(ext).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'jpg';
    const { json, ok } = await vault({ action: 'put', path: `cenas/${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${clean}` });
    if (!ok) throw new Error(json.error || 'falhou');
    res.json(json);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
}
