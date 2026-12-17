import { list, del } from './_lib/blob.js';
import { checkPin } from './_lib/common.js';

export default async function handler(req, res) {
  if (!(await checkPin(req, res))) return;
  try {
    const { blobs } = await list({ prefix: 'meta/', limit: 1000 });
    if (req.method === 'DELETE') {
      const id = String(req.query.id || '');
      const m = blobs.find((b) => b.pathname.startsWith(`meta/${id}`));
      if (!m) return res.status(404).json({ error: 'Vídeo não encontrado' });
      const meta = await (await fetch(m.url)).json();
      await del([m.url, meta.video, meta.thumb].filter(Boolean));
      return res.json({ ok: true });
    }
    const metas = await Promise.all(blobs.map(async (b) => {
      try { return await (await fetch(b.url)).json(); } catch { return null; }
    }));
    res.setHeader('cache-control', 'no-store');
    res.json({ videos: metas.filter(Boolean).sort((a, b) => b.createdAt.localeCompare(a.createdAt)) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}
