/**
 * FixCut Studio v4.0 — Студио „Цвят и дизайн“ (1 клик + AI предложения)
 * 8 готови дизайнерски палитри и AI генератор на 3 идеи с 1-клик прилагане на живо (без промяна на размерите!).
 */

import { getActiveRoom, getRoomCabinets } from './store.js';
import {
  DEFAULT_HIGH_ACCURACY_MODEL,
  loadAiSettings,
  buildFallbackModelChain,
  resizeImageDataUrl,
  extractJsonFromAiResponse,
  callGeminiWithRetryAndFallback
} from '../ai/kitchenAi.js';

export const DESIGN_PALETTES = [
  {
    id: 'loft_oak_anthracite',
    name: 'Топъл Дъб + Антрацит Мат',
    tag: 'Модерен лофт',
    desc: 'Тъмен антрацит мат за основните обеми, топъл дъб за акценти/горни и черни минималистични дръжки.',
    swatches: ['#374151', '#9f6d3b', '#18181b'],
    bodyMatId: 'mat_anthracite_18',
    frontMatId: 'mat_anthracite_18',
    upperFrontMatId: 'mat_wotan_18',
    upperBodyMatId: 'mat_wotan_18',
    tallFrontMatId: 'mat_anthracite_18',
    accentMatId: 'mat_wotan_18',
    slatMatId: 'mat_slat_oak_18',
    worktopMatId: 'mat_worktop_38',
    backsplashMatId: 'mat_backsplash_18',
    nicheMatId: 'mat_backsplash_18',
    handleFinish: 'black',
    handleLength: 'standard',
    hasLed: true,
    ledTone: 'warm',
    fluted: false
  },
  {
    id: 'lux_cashmere_white_gold',
    name: 'Кашмир Гланц + Бяло Гланц + Злато',
    tag: 'Луксозна спалня',
    desc: 'Топъл кашмир гланц, светли бели гланцови акценти и златни дръжки с мека топла подсветка.',
    swatches: ['#cbbba8', '#ffffff', '#d4af37'],
    bodyMatId: 'mat_white_18',
    frontMatId: 'mat_cashmere_18',
    upperFrontMatId: 'mat_white_gloss_18',
    upperBodyMatId: 'mat_white_18',
    tallFrontMatId: 'mat_cashmere_18',
    accentMatId: 'mat_white_gloss_18',
    slatMatId: 'mat_slat_oak_18',
    worktopMatId: 'mat_worktop_white_38',
    backsplashMatId: 'mat_backsplash_white_18',
    nicheMatId: 'mat_white_gloss_18',
    handleFinish: 'gold',
    handleLength: 'long',
    hasLed: true,
    ledTone: 'warm',
    fluted: false
  },
  {
    id: 'scandi_oak_black_slats',
    name: 'Натурален Дъб + Черни ламели + Топъл LED',
    tag: 'Скандинавски хол',
    desc: 'Светъл натурален дъб, контрастни черни акустични ламели, черни дръжки и топла LED атмосфера.',
    swatches: ['#b88652', '#1e2026', '#ffe3a8'],
    bodyMatId: 'mat_oak_18',
    frontMatId: 'mat_oak_18',
    upperFrontMatId: 'mat_white_18',
    upperBodyMatId: 'mat_white_18',
    tallFrontMatId: 'mat_oak_18',
    accentMatId: 'mat_black_18',
    slatMatId: 'mat_slat_black_18',
    worktopMatId: 'mat_worktop_sonoma_38',
    backsplashMatId: 'mat_backsplash_sonoma_18',
    nicheMatId: 'mat_backsplash_18',
    handleFinish: 'black',
    handleLength: 'standard',
    hasLed: true,
    ledTone: 'warm',
    fluted: false
  },
  {
    id: 'elegant_walnut_black_long',
    name: 'Тъмен Орех + Черни дълги дръжки',
    tag: 'Елегантен гардероб',
    desc: 'Наситен Орех Пасифик с издължени черни вертикални дръжки за високи гардеробни и витринни врати.',
    swatches: ['#6e472b', '#4a2d18', '#18181b'],
    bodyMatId: 'mat_walnut_18',
    frontMatId: 'mat_walnut_18',
    upperFrontMatId: 'mat_walnut_18',
    upperBodyMatId: 'mat_walnut_18',
    tallFrontMatId: 'mat_walnut_18',
    accentMatId: 'mat_fluted_walnut_18',
    slatMatId: 'mat_slat_black_18',
    worktopMatId: 'mat_worktop_anthracite_38',
    backsplashMatId: 'mat_backsplash_anthracite_18',
    nicheMatId: 'mat_walnut_18',
    handleFinish: 'black',
    handleLength: 'long',
    hasLed: true,
    ledTone: 'warm',
    fluted: false
  },
  {
    id: 'hotel_beige_mirror_brass',
    name: 'Бежов Гланц + LED Огледало + Месинг',
    tag: 'Хотелски лукс',
    desc: 'Бежов висок гланц, акценти в злато/месинг, топло LED осветление и огледална врата при гардероби.',
    swatches: ['#dfd2bf', '#d4af37', '#dde6f0'],
    bodyMatId: 'mat_beige_18',
    frontMatId: 'mat_beige_gloss_18',
    upperFrontMatId: 'mat_beige_gloss_18',
    upperBodyMatId: 'mat_beige_18',
    tallFrontMatId: 'mat_beige_gloss_18',
    accentMatId: 'mat_beige_gloss_18',
    slatMatId: 'mat_slat_oak_18',
    worktopMatId: 'mat_worktop_white_38',
    backsplashMatId: 'mat_backsplash_white_18',
    nicheMatId: 'mat_beige_gloss_18',
    handleFinish: 'gold',
    handleLength: 'long',
    hasLed: true,
    ledTone: 'warm',
    enableMirrorOnWardrobe: true,
    fluted: false
  },
  {
    id: 'minimal_white_halifax',
    name: 'Бяло Сатен + Дъб Халифакс',
    tag: 'Светъл минимализъм',
    desc: 'Изчистено бяло сатен/мат в комбинация с топъл Дъб Халифакс и фини сребърни/инокс акценти.',
    swatches: ['#e8eaed', '#b88652', '#cbd5e1'],
    bodyMatId: 'mat_white_18',
    frontMatId: 'mat_white_18',
    upperFrontMatId: 'mat_oak_18',
    upperBodyMatId: 'mat_oak_18',
    tallFrontMatId: 'mat_white_18',
    accentMatId: 'mat_oak_18',
    slatMatId: 'mat_slat_oak_18',
    worktopMatId: 'mat_worktop_sonoma_38',
    backsplashMatId: 'mat_backsplash_sonoma_18',
    nicheMatId: 'mat_backsplash_18',
    handleFinish: 'silver',
    handleLength: 'standard',
    hasLed: true,
    ledTone: 'neutral',
    fluted: false
  },
  {
    id: 'designer_graphite_fluted_led',
    name: 'Графит Мат + Оребрен Дъб + Скрит LED',
    tag: 'Дизайнерска секция',
    desc: 'Графит/Антрацит мат с оребрени (фрезовани) дъбови акценти, дъбови ламели и топъл скрит LED.',
    swatches: ['#374151', '#b88652', '#ffdf9e'],
    bodyMatId: 'mat_anthracite_18',
    frontMatId: 'mat_anthracite_18',
    upperFrontMatId: 'mat_fluted_oak_18',
    upperBodyMatId: 'mat_anthracite_18',
    tallFrontMatId: 'mat_anthracite_18',
    accentMatId: 'mat_fluted_oak_18',
    slatMatId: 'mat_slat_oak_18',
    worktopMatId: 'mat_worktop_anthracite_38',
    backsplashMatId: 'mat_backsplash_18',
    nicheMatId: 'mat_fluted_oak_18',
    handleFinish: 'black',
    handleLength: 'long',
    hasLed: true,
    ledTone: 'warm',
    fluted: true
  },
  {
    id: 'organic_raw_mdf_oval',
    name: 'Суров МДФ / Натурален Шперплат + Овални форми',
    tag: 'Органичен стил',
    desc: 'Натурален суров МДФ/шперплат, дървени дръжки и меки заоблени овални радиуси (R110 мм) на декоративните модули.',
    swatches: ['#d8be96', '#b89a6e', '#9f6d3b'],
    bodyMatId: 'mat_raw_mdf_18',
    frontMatId: 'mat_raw_mdf_18',
    upperFrontMatId: 'mat_raw_mdf_18',
    upperBodyMatId: 'mat_raw_mdf_18',
    tallFrontMatId: 'mat_raw_mdf_18',
    accentMatId: 'mat_raw_mdf_18',
    slatMatId: 'mat_slat_oak_18',
    worktopMatId: 'mat_worktop_sonoma_38',
    backsplashMatId: 'mat_backsplash_sonoma_18',
    nicheMatId: 'mat_raw_mdf_18',
    handleFinish: 'wood',
    handleLength: 'standard',
    hasLed: true,
    ledTone: 'warm',
    fluted: false,
    applyCornerRadius: 110
  }
];

function validMat(materials, id, fallback) {
  if (!id) return fallback;
  return (materials || []).some(m => m.id === id) ? id : fallback;
}

/**
 * Прилага дизайнерска палитра върху активната стая (100% БЕЗ промяна на размери, позиции, брой врати или чекмеджета!).
 * Извиква се вътре в `store.mutate(...)`, така че Undo (Ctrl+Z) връща всичко с 1 клик.
 */
export function applyDesignPaletteToRoom(state, palette) {
  if (!state || !palette) return 0;
  const activeRoom = getActiveRoom(state);
  const mats = state.materials || [];
  const roomCabs = getRoomCabinets(state, activeRoom.id);

  const bodyMat = validMat(mats, palette.bodyMatId, state.settings.defaultBodyMatId);
  const frontMat = validMat(mats, palette.frontMatId, state.settings.defaultFrontMatId);
  const upperFrontMat = validMat(mats, palette.upperFrontMatId, frontMat);
  const upperBodyMat = validMat(mats, palette.upperBodyMatId, upperFrontMat);
  const tallFrontMat = validMat(mats, palette.tallFrontMatId, frontMat);
  const accentMat = validMat(mats, palette.accentMatId, upperFrontMat);
  const slatMat = validMat(mats, palette.slatMatId, 'mat_slat_oak_18');

  if (palette.handleFinish && ['black', 'gold', 'silver', 'wood'].includes(palette.handleFinish)) {
    activeRoom.handleFinish = palette.handleFinish;
  }
  if (activeRoom.worktop && palette.worktopMatId) {
    activeRoom.worktop.matId = validMat(mats, palette.worktopMatId, activeRoom.worktop.matId);
  }
  if (activeRoom.backsplash && palette.backsplashMatId) {
    activeRoom.backsplash.matId = validMat(mats, palette.backsplashMatId, activeRoom.backsplash.matId);
  }
  if (activeRoom.nicheLining && palette.nicheMatId) {
    activeRoom.nicheLining.matId = validMat(mats, palette.nicheMatId, activeRoom.nicheLining.matId);
  }

  let updated = 0;
  roomCabs.forEach(c => {
    if (c.type === 'slat_panel') {
      c.bodyMatId = slatMat;
      c.frontMatId = slatMat;
      if (palette.hasLed !== undefined) c.hasLed = Boolean(palette.hasLed);
      if (palette.ledTone) c.ledTone = palette.ledTone;
      updated++;
      return;
    }

    if (c.type === 'vanity_mirror') {
      c.bodyMatId = bodyMat;
      c.frontMatId = 'mat_mirror_4';
      if (palette.hasLed !== undefined) c.hasLed = Boolean(palette.hasLed);
      if (palette.ledTone) c.ledTone = palette.ledTone;
      updated++;
      return;
    }

    if (c.type === 'tv_back_panel') {
      c.bodyMatId = accentMat;
      c.frontMatId = accentMat;
      c.fluted = Boolean(palette.fluted);
      if (palette.hasLed !== undefined) c.hasLed = Boolean(palette.hasLed);
      if (palette.ledTone) c.ledTone = palette.ledTone;
      if (palette.applyCornerRadius > 0) c.cornerRadius = palette.applyCornerRadius;
      updated++;
      return;
    }

    if (c.type === 'wall' && !c.isTopBridge) {
      c.bodyMatId = upperBodyMat;
      c.frontMatId = c.doorMaterialType === 'glass' ? 'mat_glass_4' : upperFrontMat;
    } else if (c.type === 'tall' || c.isTopBridge) {
      c.bodyMatId = tallFrontMat;
      c.frontMatId = tallFrontMat;
    } else if (c.type === 'floating_cube' || c.type === 'open_shelf_tower') {
      c.bodyMatId = accentMat;
      c.frontMatId = accentMat;
      if (palette.applyCornerRadius > 0) {
        c.cornerRadius = palette.applyCornerRadius;
        c.curvedEdges = c.type === 'floating_cube' ? 'all' : 'both';
      }
    } else {
      c.bodyMatId = bodyMat;
      c.frontMatId = c.doorMaterialType === 'glass' ? 'mat_glass_4' : frontMat;
      if (palette.applyCornerRadius > 0 && (c.type === 'dresser' || c.type === 'vanity_unit')) {
        c.cornerRadius = palette.applyCornerRadius;
        c.curvedEdges = 'both';
      }
    }

    if (palette.fluted !== undefined && (c.type === 'wardrobe' || c.type === 'dresser' || c.type === 'wall')) {
      c.flutedDoors = Boolean(palette.fluted);
    }
    if (palette.enableMirrorOnWardrobe && c.type === 'wardrobe' && (c.doors || 0) >= 1) {
      c.mirrorDoor = true;
    }
    if (palette.handleFinish && ['black', 'gold', 'silver', 'wood'].includes(palette.handleFinish)) {
      c.handleFinish = palette.handleFinish;
    }
    if (palette.handleLength && (c.type === 'wardrobe' || c.type === 'tall' || c.type === 'glass_vitrine')) {
      c.handleLength = palette.handleLength;
    }
    if (palette.hasLed !== undefined && ['wardrobe', 'glass_vitrine', 'open_shelf_tower', 'floating_cube', 'vanity_unit', 'desk_unit', 'dresser'].includes(c.type)) {
      c.hasLed = Boolean(palette.hasLed);
      if (palette.ledTone) c.ledTone = palette.ledTone;
    }
    updated++;
  });

  return updated;
}

/**
 * „✨ Предложи 3 дизайн идеи с AI“ — изпраща текущата 3D сцена (+ клиентската снимка, ако има)
 * към Gemini Vision и връща 3 конкретни български предложения с готови палитри за 1-клик прилагане на живо.
 */
export async function generateAiDesignIdeas({
  apiKey,
  model,
  screenshotDataUrl,
  clientPhotoDataUrl = '',
  state,
  onStatus = null
}) {
  const report = (msg) => {
    if (typeof onStatus === 'function') {
      try { onStatus(msg); } catch (e) {}
    }
  };
  const cleanKey = String(apiKey || '').trim();
  if (!cleanKey) {
    throw new Error('Въведи Gemini API ключ в „✨ AI Мебел по снимка“, за да генерираш AI дизайн идеи.');
  }
  if (!screenshotDataUrl || !screenshotDataUrl.includes('base64,')) {
    throw new Error('Неуспешно заснемане на 3D сцената.');
  }

  report('🖼️ Подготовка на 3D кадъра за интериорен AI дизайнер...');
  const shotImg = await resizeImageDataUrl(screenshotDataUrl, 1024, 0.85);
  const parts = [];
  const matLines = (state.materials || [])
    .filter(m => ['pdch', 'mdf', 'worktop', 'slat', 'glass'].includes(m.category))
    .map(m => `  - "${m.id}": ${m.name} (${m.category}, финиш ${m.finish || 'matte'}, цвят ${m.color || ''})`)
    .join('\n');

  const prompt = `Ти си водещ интериорен и мебелен дизайнер. Разгледай текущата 3D мебел (и оригиналната снимка, ако е прикачена) и предложи ТОЧНО 3 различни, стилни и реалистични дизайн идеи на БЪЛГАРСКИ ЕЗИК (без да променяш размерите — само декори, финиш мат/гланц/оребрен, ламели, дръжки и LED подсветка).

НАЛИЧНИ ДЕКОРИ В ПРОГРАМАТА (използвай ТОЧНИ ID-та!):
${matLines}

Върни САМО чист валиден JSON с масив "ideas" (точно 3 елемента):
{
  "ideas": [
    {
      "name": "Име на стила на български (напр. Топъл Сканди Лукс)",
      "tag": "Кратък етикет (2-3 думи)",
      "desc": "1-2 изречения на български защо тази комбинация ще стои впечатляващо пред клиента (материали, дръжки, осветление).",
      "swatches": ["#hex1", "#hex2", "#hex3"],
      "bodyMatId": "<id от списъка>",
      "frontMatId": "<id от списъка>",
      "upperFrontMatId": "<id от списъка>",
      "upperBodyMatId": "<id от списъка>",
      "tallFrontMatId": "<id от списъка>",
      "accentMatId": "<id от списъка>",
      "slatMatId": "mat_slat_oak_18 | mat_slat_black_18",
      "worktopMatId": "<worktop id>",
      "backsplashMatId": "<backsplash id>",
      "nicheMatId": "<id>",
      "handleFinish": "black | gold | silver | wood",
      "handleLength": "standard | long",
      "hasLed": true,
      "ledTone": "warm | neutral",
      "fluted": false,
      "enableMirrorOnWardrobe": false
    }
  ]
}`;

  parts.push({ text: prompt });
  parts.push({ inline_data: { mime_type: 'image/jpeg', data: shotImg.dataUrl.split('base64,')[1] || '' } });
  if (clientPhotoDataUrl && clientPhotoDataUrl.includes('base64,')) {
    try {
      const origImg = await resizeImageDataUrl(clientPhotoDataUrl, 1024, 0.85);
      parts.push({ inline_data: { mime_type: 'image/jpeg', data: origImg.dataUrl.split('base64,')[1] || '' } });
    } catch (e) {}
  }

  const savedCfg = loadAiSettings();
  const modelChain = buildFallbackModelChain(model || savedCfg.model || DEFAULT_HIGH_ACCURACY_MODEL, savedCfg.availableModels);

  const res = await callGeminiWithRetryAndFallback({
    apiKey: cleanKey,
    modelChain,
    stepLabel: '🎨 AI дизайнерът подготвя 3 предложения',
    onStatus: report,
    payload: {
      contents: [{ parts }],
      generationConfig: {
        temperature: 0.45,
        responseMimeType: 'application/json'
      }
    }
  });

  const parsed = extractJsonFromAiResponse(res.textOut);
  const rawIdeas = Array.isArray(parsed?.ideas) ? parsed.ideas : (Array.isArray(parsed) ? parsed : []);
  if (!rawIdeas.length) {
    throw new Error('AI не върна валиден списък с дизайн идеи.');
  }

  const mats = state.materials || [];
  const ideas = rawIdeas.slice(0, 3).map((it, idx) => {
    const fMat = mats.find(m => m.id === it.frontMatId);
    const uMat = mats.find(m => m.id === it.upperFrontMatId);
    const aMat = mats.find(m => m.id === it.accentMatId);
    const fallbackSwatches = [fMat?.color || '#374151', uMat?.color || '#b88652', aMat?.color || '#d4af37'];
    return {
      id: `ai_idea_${idx + 1}`,
      name: String(it.name || `AI Дизайн идея #${idx + 1}`).trim(),
      tag: String(it.tag || 'AI Предложение').trim(),
      desc: String(it.desc || 'Подбрана комбинация от материали, дръжки и осветление.').trim(),
      swatches: Array.isArray(it.swatches) && it.swatches.length >= 2 ? it.swatches.slice(0, 3) : fallbackSwatches,
      bodyMatId: it.bodyMatId,
      frontMatId: it.frontMatId,
      upperFrontMatId: it.upperFrontMatId,
      upperBodyMatId: it.upperBodyMatId,
      tallFrontMatId: it.tallFrontMatId,
      accentMatId: it.accentMatId,
      slatMatId: it.slatMatId,
      worktopMatId: it.worktopMatId,
      backsplashMatId: it.backsplashMatId,
      nicheMatId: it.nicheMatId,
      handleFinish: it.handleFinish,
      handleLength: it.handleLength,
      hasLed: it.hasLed,
      ledTone: it.ledTone,
      fluted: Boolean(it.fluted),
      enableMirrorOnWardrobe: Boolean(it.enableMirrorOnWardrobe)
    };
  });

  return { ideas, usedModel: res.usedModel };
}
