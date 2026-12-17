// Modelos de cena para o UGC com avatar (FlowBooster: Nano Banana Pro para a foto inicial, Omni 1.2 para os clipes).
// Prompts em inglês (o modelo entende melhor), fala em português do Brasil.

export const CENARIOS = {
  pov: {
    nome: 'POV ultrarrealista (sem texto)',
    scene: 'ultra-realistic POV product demo at home, she films herself with the front camera and shows the product up close with her hands',
    camera: 'handheld front-facing smartphone, close-up selfie framing (head, shoulders and the product), subtle natural micro jitter, autofocus shifts when the product comes close to the lens',
    lighting: 'soft natural daylight from a window, realistic shadows',
    ambience: 'quiet indoor room tone',
  },
  provador: {
    nome: 'Provador de loja',
    scene: 'luxury clothing boutique fitting room with a large mirror surrounded by warm LED lights, clothing racks and shopping bags softly blurred behind',
    camera: 'selfie-style handheld shot in the mirror reflection, smooth small pan',
    lighting: 'warm LED mirror lighting with soft reflections',
    ambience: 'subtle store background chatter, soft clothing sounds',
  },
  shopping: {
    nome: 'Shopping andando',
    scene: 'bright shopping mall hallway with glass storefronts, she walks proudly with the product',
    camera: 'handheld selfie, smooth walking motion with gentle bounce',
    lighting: 'artificial white LED light with reflections on the glass',
    ambience: 'mall chatter and footsteps',
  },
  haul: {
    nome: 'Recebidos na cama',
    scene: 'simple cozy bedroom, she sits on the bed surrounded by shopping bags and boxes and picks up the product',
    camera: 'handheld selfie medium shot, smooth motion showing the product',
    lighting: 'natural daylight',
    ambience: 'light indoor sound, soft packaging sounds',
  },
  academia: {
    nome: 'Academia pós-treino',
    scene: 'real gym in front of a large wall mirror right after a workout, machines and people slightly blurred in the reflection, subtle real sweat on forehead',
    camera: 'close-up mirror selfie (head and upper torso), handheld with micro jitter',
    lighting: 'cool overhead LED panels, realistic shadows under eyes and chin',
    ambience: 'gym ambience, faint equipment sounds, slightly heavier breathing',
  },
  calcada: {
    nome: 'Calçada da cidade',
    scene: 'busy urban sidewalk on a sunny afternoon, storefronts, parked cars and pedestrians softly blurred, she walks and talks',
    camera: 'handheld front camera close-up, natural walking bounce',
    lighting: 'direct natural sunlight with strong highlights and soft bounce from the pavement',
    ambience: 'city ambience, cars passing, light wind on the microphone',
  },
  carro: {
    nome: 'Story no carro',
    scene: 'inside a parked car during the day, she sits in the driver seat, steering wheel and dashboard visible',
    camera: 'front camera at arm length, eye level, slight hand tremor',
    lighting: 'soft side daylight from the driver window, dashboard bounce light',
    ambience: 'soft car interior ambience, faint distant street noise',
  },
  quarto: {
    nome: 'Quarto (beleza e perfume)',
    scene: 'modern softly lit bedroom near a wooden dresser with a mirror, small plant and jewelry tray, warm bedside lamp on',
    camera: 'handheld close-up to medium close-up, shallow depth of field',
    lighting: 'late afternoon window light mixed with a warm lamp',
    ambience: 'soft bedroom ambience',
  },
};

const REAL = 'Ultra-realistic authentic smartphone UGC footage, not CGI, not anime: visible skin pores, natural imperfections and facial asymmetry, real fabric texture, no beauty filter, no HDR, no oversharpening.';
const NAO = 'Do not generate: subtitles, captions, on-screen text, letters, numbers, watermark, logos, extra people, face changes, clothing changes, deformed hands, extra fingers, distorted or invented product label, floating objects, repeated dialogue.';

function cena(modelo) {
  if (modelo?.tipo === 'meu' && modelo.prompt) return { scene: `as described here: ${String(modelo.prompt).slice(0, 1500)}`, camera: 'handheld smartphone', lighting: 'natural', ambience: 'natural room tone' };
  return CENARIOS[modelo?.id] || CENARIOS.pov;
}

export function startImagePrompt({ modelo, pessoa, nRefs, produto }) {
  const c = cena(modelo);
  const quem = pessoa === 'eu'
    ? `EXACTLY the woman in the first ${nRefs} reference photos (same face, age, skin tone, eyes, eyebrows, nose, lips and hair; do not beautify, do not change her face)`
    : 'EXACTLY the person in the first reference photo (same face, age, skin tone and hair; do not change the face)';
  return `ONE single vertical 9:16 photo, never a collage, never a grid. A realistic smartphone photo of ${quem}, holding the product from the LAST reference photo${produto ? ` (${produto})` : ''} toward the camera: exact same shape, colors, packaging and label as the reference, correct size in her hands. Setting: ${c.scene}. Camera: ${c.camera}. Lighting: ${c.lighting}. ${REAL} No text, no logos, no watermark.`;
}

export function clipPrompt({ modelo, fala, d = 8, primeiro, ultimo }) {
  const c = cena(modelo);
  const acao = primeiro
    ? `0-1 s: she looks straight into the camera with a curious expression. 1-${d - 1} s:`
    : `0-${d - 1} s:`;
  const fim = ultimo ? 'she smiles, points down toward the bottom of the screen and keeps her mouth closed' : 'she smiles with her mouth closed';
  return `Vertical 9:16, ${d} seconds, one continuous shot, no cuts. ${REAL} The start image is the first frame and the truth: same woman, same face, same hair and clothes, holding the same product (same shape, colors and label) for the whole clip. Scene: ${c.scene}. Camera: ${c.camera}. Lighting: ${c.lighting}. ${acao} she talks to the camera naturally, shows the product closer to the lens (slight autofocus shift) and says: "${String(fala).replace(/"/g, '')}" ${d - 1}-${d} s: ${fim}. Speech: native Brazilian Portuguese (never European Portuguese, never English), warm natural female voice, smartphone microphone quality, mouth in sync. Say the line exactly once, word for word, no extra speech. Audio: ${c.ambience}, no music. ${NAO}`;
}

export const listaModelos = () => Object.entries(CENARIOS).map(([id, c]) => ({ id, nome: c.nome }));
