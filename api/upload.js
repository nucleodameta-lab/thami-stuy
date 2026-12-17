import { handleUpload } from '@vercel/blob/client';
import { readJson } from './_lib/common.js';

// Upload direto do celular para o Blob (fotos e vídeos dela, "Minhas cenas")
export default async function handler(req, res) {
  try {
    const body = await readJson(req);
    const json = await handleUpload({
      body, request: req,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        if (!process.env.APP_PIN || clientPayload !== process.env.APP_PIN) throw new Error('PIN inválido');
        return {
          allowedContentTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'video/mp4', 'video/quicktime'],
          maximumSizeInBytes: 200 * 1024 * 1024, addRandomSuffix: true,
        };
      },
      onUploadCompleted: async () => {},
    });
    res.json(json);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
}
