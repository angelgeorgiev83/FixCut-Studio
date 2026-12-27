/**
 * FixCut Studio v4.0 — Модул „Кухня по снимка (AI Конструктор)“
 * Режим А: Директно през Gemini Vision API (ключът се пази само локално в localStorage)
 * Режим Б: Без API ключ — готов промпт за копиране в Gemini / ChatGPT + импорт, инженерна санитизация и напасване на JSON.
 */

import { CABINET_TEMPLATES } from '../core/templates.js';
import { num, uid } from '../core/store.js';

const LS_AI_SETTINGS_KEY = 'fixcut_v4_ai_settings_v1';

export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';
export const DEFAULT_HIGH_ACCURACY_MODEL = 'gemini-3.8-flash';
export const DEFAULT_FAST_MODEL = 'gemini-3.5-flash-lite';
export const DEFAULT_GEMINI_MODELS = [
  'gemini-3.8-flash',
  'gemini-3.5-flash',
  'gemini-2.5-flash',
  'gemini-flash-latest',
  'gemini-2.5-pro',
  'gemini-3.5-flash-lite'
];

export const KITCHEN_LAYOUT_KEYS = ['straight', 'l_shape', 'u_shape', 'island', 'l_island'];

export const FURNITURE_LAYOUTS = {
  auto: { label: '✨ Авто (разпознай сам от снимката или чертежа)', category: 'auto' },
  // Кухни
  straight: { label: 'Права кухня (Стена А)', category: 'kitchen' },
  l_shape: { label: 'Г-образна кухня (Стена А + Дясно крило Б)', category: 'kitchen' },
  u_shape: { label: 'П-образна кухня (Стена А + Б + В)', category: 'kitchen' },
  island: { label: 'Кухня с остров (Стена А + Остров)', category: 'kitchen' },
  l_island: { label: 'Г-образна кухня с остров (А + Б + Остров)', category: 'kitchen' },
  // Гардероби и дрешници
  wardrobe_classic: { label: 'Класически гардероб (с врати)', category: 'wardrobe' },
  wardrobe_ceiling: { label: 'Гардероб до тавана с антресол', category: 'wardrobe' },
  wardrobe_open: { label: 'Отворен гардероб / Вътрешно разпределение (лостове, рафтове, чекмеджета)', category: 'wardrobe' },
  wardrobe_bridge: { label: 'Гардероб с надстройка (мост) над врата', category: 'wardrobe' },
  wardrobe_niche_vanity: { label: 'Комбиниран гардероб с централна ниша / вградена тоалетка', category: 'wardrobe' },
  // Холни и ТВ секции
  tv_straight: { label: 'Права ТВ секция', category: 'tv_living' },
  tv_slats: { label: 'ТВ секция с декоративни ламелни панели (ПДЧ/МДФ)', category: 'tv_living' },
  tv_oval: { label: 'Овална / заоблена дизайнерска ТВ секция', category: 'tv_living' },
  // Други мебели
  dresser: { label: 'Скрин / Комод', category: 'dresser' },
  vanity: { label: 'Тоалетка с огледало и съхранение', category: 'vanity' },
  desk: { label: 'Бюро с надстройка / етажерка', category: 'desk' },
  hallway_custom: { label: 'Шкаф за антре / Комбинирана мебел по поръчка', category: 'hallway' }
};

export function isKitchenLayout(layout) {
  return KITCHEN_LAYOUT_KEYS.includes(String(layout || '').toLowerCase().trim());
}

/**
 * Автоматична конверсия на коти от чертежи/скици към милиметри (мм):
 * - cm / см -> × 10
 * - m / м -> × 1000
 * - mm / мм -> × 1
 * - inch / in / " / инч -> × 25.4
 * - ft / ' / фут -> × 304.8
 * Закръгля чисто до кратни на 5 или 10 мм.
 */
export function convertDimensionToMm(val, unitHint = 'mm') {
  if (val === null || val === undefined || val === '') return 0;
  let numeric = 0;
  let unit = String(unitHint || 'mm').toLowerCase().trim();

  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return 0;
    numeric = val;
  } else {
    const raw = String(val).trim().replace(',', '.');
    const m = raw.match(/(-?\d+(?:\.\d+)?)\s*(mm|мм|cm|см|m|м|inch|inches|in|инч|инча|"|ft|feet|foot|')?/i);
    if (!m) return 0;
    numeric = parseFloat(m[1]);
    if (!Number.isFinite(numeric)) return 0;
    if (m[2]) unit = m[2].toLowerCase().trim();
  }

  let mm = numeric;
  if (unit === 'cm' || unit === 'см') mm = numeric * 10;
  else if (unit === 'm' || unit === 'м') mm = numeric * 1000;
  else if (unit === 'inch' || unit === 'inches' || unit === 'in' || unit === '"' || unit === 'инч' || unit === 'инча') mm = numeric * 25.4;
  else if (unit === 'ft' || unit === 'feet' || unit === 'foot' || unit === "'") mm = numeric * 304.8;

  // Закръгляне до 5 или 10 мм (при малки стойности като радиус/дебелина <= 50 мм оставяме точно цяло число)
  if (Math.abs(mm) <= 50) return Math.round(mm);
  const r5 = Math.round(mm / 5) * 5;
  const r10 = Math.round(mm / 10) * 10;
  return Math.abs(r10 - mm) <= 1.5 ? r10 : r5;
}

const NON_KITCHEN_TEMPLATES = new Set([
  'slat_panel', 'tv_back_panel', 'oval_tv_unit', 'open_shelf_tower', 'floating_cube',
  'glass_vitrine', 'vanity_mirror', 'vanity_unit', 'desk_unit', 'door_bridge',
  'wardrobe', 'wardrobe_hinged', 'wardrobe_sliding', 'wardrobe_open', 'wardrobe_mirror',
  'dresser', 'dresser_tv'
]);

const WALL_LAYERED_TYPES = new Set(['slat_panel', 'tv_back_panel', 'vanity_mirror', 'floating_cube']);

const EXCLUDED_MODEL_RE = /(?:tts|transcribe|image|nano-banana|lyria|robotics|computer-use|deep-research|antigravity|gemma|omni|customtools|embedding|imagen|veo|audio|live|aqa|bisociat)/i;

/**
 * Филтрира списъка с модели от Google ListModels — оставя САМО стандартните `gemini-*-flash*` и `gemini-*-pro*`.
 */
export function isAllowedGeminiModel(modelName) {
  const id = cleanModelName(modelName);
  if (!id) return false;
  if (EXCLUDED_MODEL_RE.test(id)) return false;
  return /^gemini-(?:[a-z0-9.\-]+-)?(?:flash|pro)(?:-[a-z0-9.\-]+)?$/i.test(id);
}

export function pickHighAccuracyModel(availableModels = []) {
  const list = normalizeModelList(availableModels).filter(isAllowedGeminiModel);
  const preferred = ['gemini-3.8-flash', 'gemini-3.5-flash', 'gemini-2.5-flash', 'gemini-flash-latest'];
  for (const p of preferred) {
    if (list.includes(p)) return p;
  }
  const nonLiteFlash = list.find(m => /flash/i.test(m) && !/lite/i.test(m));
  return nonLiteFlash || DEFAULT_HIGH_ACCURACY_MODEL;
}

export function isFastLiteModel(modelName) {
  return /lite/i.test(String(modelName || ''));
}

function cleanModelName(name) {
  return String(name || '').trim().replace(/^models\//i, '');
}

function normalizeModelList(list) {
  const seen = new Set();
  const out = [];
  for (const item of (Array.isArray(list) ? list : [])) {
    const m = cleanModelName(item);
    if (!m || seen.has(m)) continue;
    seen.add(m);
    out.push(m);
  }
  return out;
}

export function loadAiSettings() {
  try {
    const raw = localStorage.getItem(LS_AI_SETTINGS_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      if (p && typeof p === 'object') {
        const apiKey = String(p.apiKey || '').trim();
        const rawModels = normalizeModelList(p.availableModels);
        const availableModels = rawModels.filter(isAllowedGeminiModel);
        const storedModel = cleanModelName(p.model);
        const userSet = Boolean(p.modelUserSet);
        const migratedHighAcc = Boolean(p.highAccMigratedV431);

        // По подразбиране активираме режим „Висока точност“ (gemini-3.8-flash), за да не връща flash-lite при презареждане.
        let model = storedModel || DEFAULT_GEMINI_MODEL;
        let needsMigrate = rawModels.length !== availableModels.length;
        if (!migratedHighAcc && (!storedModel || storedModel === 'gemini-3.5-flash-lite' || storedModel === 'gemini-2.5-flash' || !userSet)) {
          model = DEFAULT_GEMINI_MODEL;
          needsMigrate = true;
        }

        const out = {
          apiKey,
          model,
          modelUserSet: migratedHighAcc ? userSet : true,
          highAccMigratedV431: true,
          availableModels
        };
        if (needsMigrate) {
          try { localStorage.setItem(LS_AI_SETTINGS_KEY, JSON.stringify(out)); } catch (e) {}
        }
        return out;
      }
    }
  } catch (e) {}
  return {
    apiKey: '',
    model: DEFAULT_GEMINI_MODEL,
    modelUserSet: true,
    highAccMigratedV431: true,
    availableModels: []
  };
}

export function saveAiSettings(cfg) {
  const prev = loadAiSettings();
  const hasModel = cfg && Object.prototype.hasOwnProperty.call(cfg, 'model');
  const nextModel = hasModel ? (cleanModelName(cfg.model) || DEFAULT_GEMINI_MODEL) : prev.model;
  const nextUserSet = (cfg && Object.prototype.hasOwnProperty.call(cfg, 'modelUserSet'))
    ? Boolean(cfg.modelUserSet)
    : (hasModel ? true : prev.modelUserSet);
  const nextModels = (cfg && Object.prototype.hasOwnProperty.call(cfg, 'availableModels'))
    ? normalizeModelList(cfg.availableModels).filter(isAllowedGeminiModel)
    : prev.availableModels.filter(isAllowedGeminiModel);

  const clean = {
    apiKey: (cfg && Object.prototype.hasOwnProperty.call(cfg, 'apiKey'))
      ? String(cfg.apiKey || '').trim()
      : prev.apiKey,
    model: nextModel,
    modelUserSet: nextUserSet,
    highAccMigratedV431: true,
    availableModels: nextModels
  };
  try {
    localStorage.setItem(LS_AI_SETTINGS_KEY, JSON.stringify(clean));
  } catch (e) {}
  return clean;
}

/**
 * Извиква Google ListModels API с въведения ключ и връща всички реално налични модели с generateContent.
 */
export async function fetchAvailableGeminiModels(apiKey) {
  const cleanKey = String(apiKey || '').trim();
  if (!cleanKey) {
    throw new Error('Моля, въведи Gemini API ключ, за да заредиш наличните модели.');
  }

  const collected = [];
  let pageToken = '';
  for (let page = 0; page < 3; page++) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(cleanKey)}&pageSize=100${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
    let resp;
    try {
      resp = await fetch(url, { method: 'GET' });
    } catch (netErr) {
      throw new Error('Няма връзка с Google API (проверете интернет връзката).');
    }
    const json = await resp.json().catch(() => null);
    if (!resp.ok) {
      const msg = json?.error?.message || `HTTP ${resp.status}`;
      throw new Error(`Грешка при зареждане на моделите: ${msg}`);
    }
    const batch = Array.isArray(json?.models) ? json.models : [];
    for (const m of batch) {
      const methods = Array.isArray(m?.supportedGenerationMethods) ? m.supportedGenerationMethods : [];
      if (!methods.includes('generateContent')) continue;
      const id = cleanModelName(m?.name);
      if (id && isAllowedGeminiModel(id)) collected.push(id);
    }
    pageToken = json?.nextPageToken || '';
    if (!pageToken) break;
  }

  const unique = normalizeModelList(collected).filter(isAllowedGeminiModel);
  const rankModel = (id) => {
    const low = id.toLowerCase();
    const prefIdx = DEFAULT_GEMINI_MODELS.indexOf(id);
    if (prefIdx >= 0) return prefIdx;
    if (low.includes('gemini-3.8') && low.includes('flash') && !low.includes('lite')) return 6;
    if (low.includes('gemini-3.5') && low.includes('flash') && !low.includes('lite')) return 10;
    if (low.includes('gemini-3') && low.includes('flash') && !low.includes('lite')) return 14;
    if (low.includes('gemini-2.5') && low.includes('flash') && !low.includes('lite')) return 18;
    if (low.includes('gemini-flash-latest')) return 20;
    if (low.includes('gemini-3') && low.includes('pro')) return 25;
    if (low.includes('gemini-2.5') && low.includes('pro')) return 30;
    if (low.includes('flash') && !low.includes('lite')) return 35;
    if (low.includes('pro')) return 45;
    if (low.includes('flash')) return 55;
    return 90;
  };
  unique.sort((a, b) => rankModel(a) - rankModel(b) || b.localeCompare(a));

  if (!unique.length) {
    throw new Error('Google API не върна модели с поддръжка на generateContent за този ключ.');
  }

  saveAiSettings({ availableModels: unique });
  return { models: unique, total: unique.length };
}

/**
 * Смалява качената снимка директно в браузъра до максимум maxDim px (по подразбиране 1024 px, JPEG 85%).
 */
export async function resizeImageDataUrl(dataUrl, maxDim = 1024, quality = 0.85) {
  if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.includes('base64,')) {
    throw new Error('Невалидно изображение за обработка.');
  }
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const origW = img.naturalWidth || img.width || 1;
        const origH = img.naturalHeight || img.height || 1;
        const scale = Math.min(1, maxDim / Math.max(origW, origH));
        const targetW = Math.max(1, Math.round(origW * scale));
        const targetH = Math.max(1, Math.round(origH * scale));

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({ dataUrl, mimeType: 'image/jpeg', width: origW, height: origH, origWidth: origW, origHeight: origH, sizeKb: Math.round(dataUrl.length * 0.75 / 1024) });
          return;
        }
        // Бял фон в случай на прозрачен PNG преди конвертиране в JPEG
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, targetW, targetH);

        const outUrl = canvas.toDataURL('image/jpeg', quality);
        const base64Part = outUrl.split('base64,')[1] || '';
        const sizeKb = Math.max(1, Math.round((base64Part.length * 3) / 4 / 1024));
        resolve({
          dataUrl: outUrl,
          mimeType: 'image/jpeg',
          width: targetW,
          height: targetH,
          origWidth: origW,
          origHeight: origH,
          sizeKb
        });
      } catch (err) {
        reject(new Error(`Грешка при смаляване на снимката: ${err.message || err}`));
      }
    };
    img.onerror = () => reject(new Error('Неуспешно прочитане на качената снимка.'));
    img.src = dataUrl;
  });
}

export function isRetryableGeminiError(status, message = '') {
  if (status === 429 || status === 503 || status === 500 || status === 504) return true;
  return /high demand|overloaded|unavailable|resource_?exhausted|rate limit|temporarily|try again|too many requests|quota/i.test(String(message || ''));
}

export function isModelUnavailableError(status, message = '') {
  if (status === 404) return true;
  return /not found|not supported for generatecontent|is not available|deprecated|unknown model/i.test(String(message || ''));
}

export function isAuthGeminiError(status, message = '') {
  if (status === 401 || status === 403) return true;
  return /api[_ ]key[_ ]invalid|invalid api key|permission denied|api key not valid/i.test(String(message || ''));
}

export function buildFallbackModelChain(primaryModel, availableModels = []) {
  const first = cleanModelName(primaryModel) || DEFAULT_GEMINI_MODEL;
  const cachedFlashPro = normalizeModelList(availableModels).filter(isAllowedGeminiModel);
  // Ако потребителят е избрал режим „Висока точност“ (full Flash/Pro), пробваме първо пълните Flash модели преди lite!
  const prefersHighAcc = !isFastLiteModel(first);
  const ordered = prefersHighAcc
    ? [
      first,
      'gemini-3.8-flash',
      'gemini-3.5-flash',
      'gemini-2.5-flash',
      'gemini-flash-latest',
      ...cachedFlashPro.filter(m => !isFastLiteModel(m)),
      'gemini-2.5-pro',
      'gemini-3.5-flash-lite',
      ...cachedFlashPro
    ]
    : [
      first,
      'gemini-3.5-flash-lite',
      'gemini-3.8-flash',
      'gemini-3.5-flash',
      'gemini-2.5-flash',
      'gemini-flash-latest',
      ...cachedFlashPro,
      'gemini-2.5-pro'
    ];
  return normalizeModelList(ordered);
}

function sleepMs(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * СТЪПКА 1 (Vision Blueprint): Чист визуален архитектурен одит на КАКВАТО И ДА Е снимка, 3D рендер,
 * незавършена мебел от суров МДФ/ПДЧ или 2D/3D технически чертеж с коти (в мм, см, м, инчове, футове).
 */
export function buildVisualBlueprintPrompt(params) {
  const layoutKey = String(params.layout || 'auto');
  const layoutInfo = FURNITURE_LAYOUTS[layoutKey] || FURNITURE_LAYOUTS.auto;
  const wallA = Math.max(600, Math.round(num(params.wallA, 3200)));
  const wallB = Math.max(600, Math.round(num(params.wallB, 2400)));
  const wallC = Math.max(600, Math.round(num(params.wallC, 2400)));
  const ceilingH = Math.max(1200, Math.round(num(params.ceilingH, 2600)));
  const notes = String(params.notes || '').trim();

  return `Ти си водещ мебелен архитект и CAD/CAM инженер. Разгледай МНОГО ВНИМАТЕЛНО прикаченото изображение (готова снимка, мебел в монтаж от суров МДФ/ПДЧ, 3D рендер ИЛИ 2D/3D архитектурен чертеж с коти) и попълни ТОЧНО следните 10 точки — копирай 1:1 визуалната архитектура от изображението!

1. CATEGORY_AND_LAYOUT:
   - Категория: kitchen | wardrobe | tv_living | vanity | desk | dresser | hallway | other
   - Конфигурация: ${Object.keys(FURNITURE_LAYOUTS).join(' | ')} (потребителят е избрал: „${layoutInfo.label}“).
   - ВАЖНО за не-кухненски мебели: НЕ измисляй кухненски плотове, мивки, котлони или аспиратори, ако това е гардероб, ТВ секция, тоалетка, бюро или скрин!
2. DRAWING_DIMENSIONS_AND_UNITS (АКО ИМА КОТИ / ЧЕРТЕЖ):
   - Прочети всички написани коти (обща ширина, височина, дълбочина, ширини на секции) и мерната им единица (mm/мм, cm/см, m/м, inch/", ft).
   - Конвертирай всичко в МИЛИМЕТРИ (cm×10, m×1000, inch×25.4, ft×304.8).
   - Ако чертежът има множество изгледи (Front / Side / Top / Exploded View / Key Dimensions), обедини ги в ЕДНА единна 3D мебел (Ширина от Front/Top, Височина от Front/Side, Дълбочина от Side/Top) — НИКОГА не дублирай изгледите!
   - ИГНОРИРАЙ диагонали на телевизори (напр. „65 INCH“, „55\"“) за ширина на шкафа — запиши ги отделно като TV_SIZE_INCH.
   - Провери дали сборът на вътрешните секции съответства на общата ширина (±15%) — ако има противоречие (сгрешени коти), отбележи CONTRADICTION: YES и приеми общия габарит за водещ!
3. SPECIAL_FORMS_AND_DECOR (ЗАОБЛЕНИ ФОРМИ, ЛАМЕЛИ, СТЪКЛО, ОГЛЕДАЛО, LED):
   - Има ли заоблени/овални ъгли или арки (cornerRadius 80–250 мм)? Къде точно?
   - Има ли декоративни вертикални ламелни панели / акустични рейки (slat_panel) или повдигнато ТВ пано (tv_back_panel) със скрит LED?
   - Има ли фрезовани/оребрени врати (fluted), СТЪКЛЕНИ ВРАТИЧКИ / ВИТРИНИ (както от реални снимки, така и от 2D/3D скици с нарисувани рамки и видими рафтове вътре — посочи за кои шкафове или конкретни крила са стъклени, каква е рамката alu_black/alu_gold/wood_mdf, какъв е видът на стъклото clear/smoked/fluted/frosted, има ли стъклени рафтове и вътрешен топъл LED!), огледални врати или тоалетно LED огледало (vanity_mirror), проход/мост над врата (door_bridge), отворени рафтове (open_shelf_tower), плаващи кутии (floating_cube), лостове за дрехи (1 или 2 нива), бюро/тоалетка (750 мм)?
4. APPLIANCES_OR_ZONES_LEFT_TO_RIGHT (ОТЛЯВО НАДЯСНО!):
   - За кухня: точната поредност на уредите отляво надясно (oven_microwave, cooktop, hood, sink, dishwasher, fridge) — ЗАБРАНЕНО е струпване на котлон и мивка!
   - За гардероб / хол / стая: точната поредност на секциите отляво надясно (напр. „ляв гардероб 2 врати | централна тоалетка с LED огледало | десен гардероб с огледална врата“ или „ламелен панел | овална ТВ секция + ТВ пано 65" | стъклена витрина“).
5. CEILING_ANTRESOL_ROW: YES или NO — Има ли горен ред антресол до тавана (row="ceiling"), колко секции, цвят, има ли вътрешна обшивка на ниша (NICHE_LINING: YES/NO + цвят)?
6. MIDDLE_UPPER_ROW: Средни горни шкафове / плаващи кутии / етажерки — за всяка секция отляво надясно: hinged | lift_single | lift_double | open_shelves + цвят/финиш.
7. TALL_COLUMNS_OR_WARDROBES: Високи колони, гардероби, стъклени витрини, мостове над врата — позиции, ширини, брой врати, лостове (1 или 2 нива), рафтове, чекмеджета. ЗАДЪЛЖИТЕЛНО ПРОВЕРИ:
   - Има ли СТРАНИЧНО ОБЪРНАТА крайна колона (facing: "right" или "left" — ако отпред се виждат само дървените страници, а рафтовете/чекмеджетата/вратичката гледат надясно или наляво)? Опиши вертикалните зони отдолу нагоре (напр. 2 чекмеджета + 3 отворени заоблени рафта + горен затворен шкаф)!
   - При плъзгащи врати: има ли ХОРИЗОНТАЛНА или ВЕРТИКАЛНА цветна/дървена лента делител (accentBand) и вкопани вертикални дръжки по външните краища (recessed_pull)?
   - Колко ТОЧНО врати има антресолът над основния гардероб (напр. 2 широки врати, не 3)?
8. BASE_OR_FLOOR_ROW: Долни модули (шкафове, ТВ конзола, скрин, бюро, тоалетка) — отляво надясно всеки модул с брой врати, чекмеджета, радиус на заобляне и уред (ако е кухня).
9. MATERIALS_AND_FINISHES: Точни цветове и финиши (мат, висок гланц, дървесен фладер, оребрен МДФ, суров МДФ/шперплат, ламели, стъкло, огледало, плот и гръб само ако има).
10. HANDLES_AND_LED: Дръжки (none_gola | minimal_edge | standard, дължина standard | long за високи гардероби, цвят black | gold | silver | wood) и скрит LED (YES/NO + топъл/неутрален).

Контекст габарити от клиента: Ширина/Стена А ${wallA} мм${isKitchenLayout(layoutKey) || layoutKey === 'auto' ? `, Крило Б ${wallB} мм, Крило В ${wallC} мм` : ''}, Височина ${ceilingH} мм${notes ? `, Бележки: ${notes}` : ''}.`;
}

/**
 * Генерира универсално AI задание (промпт) за ВСЯКАКВИ мебели (кухни, гардероби, ТВ секции с ламели/овали,
 * тоалетки, бюра, скринове, антрета) и технически чертежи с автоматично превръщане на мерни единици в мм.
 */
export function buildAiKitchenPrompt(params, state, visualBlueprint = '') {
  const rawLayout = String(params.layout || 'auto').toLowerCase().trim();
  const layout = Object.prototype.hasOwnProperty.call(FURNITURE_LAYOUTS, rawLayout) ? rawLayout : 'auto';
  const layoutMeta = FURNITURE_LAYOUTS[layout];
  const isAuto = layout === 'auto';
  const isKitchen = isKitchenLayout(layout);
  const isNonKitchenExplicit = !isAuto && !isKitchen;

  const hasB = isAuto || layout === 'l_shape' || layout === 'u_shape' || layout === 'l_island';
  const hasC = isAuto || layout === 'u_shape';
  const hasIsland = isAuto || layout === 'island' || layout === 'l_island';

  const wallA = Math.max(600, Math.round(num(params.wallA, 3200)));
  const wallB = hasB ? Math.max(600, Math.round(num(params.wallB, 2400))) : 0;
  const wallC = hasC ? Math.max(600, Math.round(num(params.wallC, 2400))) : 0;
  const islandLen = hasIsland ? Math.max(800, Math.round(num(params.islandLen, 1800))) : 0;
  const islandDepth = hasIsland ? Math.max(560, Math.min(1300, Math.round(num(params.islandDepth, 900)))) : 0;
  const islandAisle = hasIsland ? Math.max(850, Math.min(2000, Math.round(num(params.islandAisle, 1100)))) : 0;
  const ceilingH = Math.max(1200, Math.round(num(params.ceilingH, 2600)));
  const baseDepth = Math.max(250, Math.min(800, Math.round(num(params.baseDepth, isNonKitchenExplicit ? 500 : 560))));
  const upperDoorStyle = params.upperDoorStyle || 'auto';
  const upperDoorRule = upperDoorStyle === 'vertical'
    ? 'ЗАДЪЛЖИТЕЛНО направи ВСИЧКИ горни шкафове с ВЕРТИКАЛНИ врати ("doorOpenType": "hinged").'
    : (upperDoorStyle === 'horizontal'
      ? 'ЗАДЪЛЖИТЕЛНО направи ВСИЧКИ горни шкафове с ХОРИЗОНТАЛНИ вдигащи врати ("doorOpenType": "lift_double" или "lift_single").'
      : 'Задавай ОТДЕЛНО на всеки модул точния тип врата от снимката: "hinged", "lift_single", "lift_double" или "sliding"!');
  const notes = String(params.notes || '').trim();
  const lockDims = Boolean(params.lockDimensions);

  const wallChoices = ['"A" (основна стена пред теб)'];
  if (hasB) wallChoices.push('"B" (дясно крило)');
  if (hasC) wallChoices.push('"C" (ляво крило)');
  if (hasIsland) wallChoices.push('"ISLAND" (кухненски остров — само за кухни)');

  const matLines = (state.materials || [])
    .filter(m => ['pdch', 'mdf', 'worktop', 'glass', 'slat', 'hdf'].includes(m.category))
    .map(m => `  - "${m.id}": ${m.name} (${m.thickness} мм, ${m.category}, финиш ${m.finish || 'matte'}, цвят ${m.color || ''})`)
    .join('\n');

  const blueprintBlock = visualBlueprint
    ? `\n\nПОТВЪРДЕН ВИЗУАЛЕН ОДИТ НА ИЗОБРАЖЕНИЕТО ОТ СТЪПКА 1 (ПРЕВЕДИ ГО 1:1 В JSON — НЕ ПРОПУСКАЙ НИТО ЕДИН МОДУЛ, ЛАМЕЛ, ОВАЛ, ОГЛЕДАЛО, АНТРЕСОЛ ИЛИ УРЕД!):\n"""\n${visualBlueprint.trim()}\n"""\n`
    : '';

  const nonKitchenRules = `
ПРАВИЛА ЗА ГАРДЕРОБИ, ТВ СЕКЦИИ, ОВАЛНИ МЕБЕЛИ, ЛАМЕЛИ, ТОАЛЕТКИ И БЮРА (КОГАТО НЕ Е КУХНЯ!):
- ЗАДАЙ "detectedCategory": "wardrobe" | "tv_living" | "vanity" | "desk" | "dresser" | "hallway" | "other", "hasUnifiedWorktop": false, "hasBacksplash": false!
- ЗАБРАНЕНО е да добавяш кухненски плотове, мивки, котлони, фурни или кухненски гръб, освен ако реално не се виждат на снимката!
- **ПРЕПОРЪЧИТЕЛЕН 2-СТЪПКОВ ФОРМАТ ЗА ГАРДЕРОБИ, АНТРЕТА И КОЛОННИ МЕБЕЛИ (columnPlan):**
  Вместо да изчисляваш сурови X/Y/Z координати, върни структуриран обект "columnPlan" (JS компилаторът ще изчисли точните мм с 0 колизии и перфектно подравнени антресоли!):
  * "columnPlan": { "totalWidthMm": 2450, "totalHeightMm": 2400, "totalDepthMm": 600, "columns": [ ... отляво надясно ... ] }
  * Всяка колона съдържа:
    - "name": име на български
    - "widthRatio": дял от общата ширина (сумата на всички колони = 1.0, напр. 0.78 и 0.22)
    - "facing": "front" | "right" | "left" — ЗАДЪЛЖИТЕЛНО ПРОВЕРИ дали крайната колона е отворена настрани към врата/стена (ако отпред се виждат само дървените страници, а рафтовете/чекмеджетата са обърнати надясно -> "facing": "right", наляво -> "facing": "left")!
    - "carcassMatId": материал на корпуса / видимите страници
    - "zones": масив от вертикални зони ОТДОЛУ НАГОРЕ (сумата на "heightRatio" = 1.0):
      • "kind": "sliding_doors" | "hinged_doors" | "open_shelves" | "drawers" | "antresol" | "cabinet" | "niche" | "desk"
      • "heightRatio": дял от височината (напр. 0.80 + 0.20 или 0.22 + 0.56 + 0.22)
      • "doors": ТОЧЕН брой врати (провери антресола — ако са 2 широки врати, върни ТОЧНО 2, не 3!)
      • "count" (за "drawers"), "shelfCount" (за "open_shelves"), "roundedFrontCorners": true/false (за заоблени крайни рафтове!)
      • "accentBand": { "enabled": true, "orientation": "horizontal"|"vertical", "heightMm": 220, "posRatio": 0.5, "materialId": "mat_oak_18" } (ако плъзгащите врати имат хоризонтална или вертикална декоративна дървена/цветна лента!)
      • "doorMatId", "shelfMatId", "handleStyle": "none" | "recessed_pull" | "long_vertical" | "standard" (за плъзгащи врати с вкопани дръжки задай "recessed_pull"!).
      • ЗАБРАНЕНО е зона с "kind": "open_shelves" или "niche" да получава врати!
- За ТВ секции с ламели, овални мебели, тоалетки и слоести стени използвай "modules" със специализираните шаблони ("template"):
  * Гардероби: "wardrobe_hinged", "wardrobe_sliding", "wardrobe_open" (отворен дрешник с лостове/рафтове/чекмеджета), "wardrobe_mirror" (огледална врата), "door_bridge" (проход за интериорна врата с "openingHeight": 2020 + антресол отгоре).
  * Хол / ТВ / Декор: "slat_panel" (акустични вертикални ламели с "slatStep", "slatWidth", "bodyMatId": "mat_slat_oak_18"|"mat_slat_black_18", "backMatId": "mat_felt_black_9"), "tv_back_panel" (повдигнато ТВ пано с "tvSizeInch": 65, "cornerRadius", "fluted", "hasLed": true), "oval_tv_unit" (овална ТВ конзола с "cornerRadius": 120, "curvedEdges": "both"), "open_shelf_tower" (отворена етажерка, опция "cornerRadius": 120), "floating_cube" (плаваща кутия/ниша с "mountY", "cornerRadius", "hasLed"), "glass_vitrine" (стъклена витрина с "hasAluFrame": true, "hasLed": true), "dresser" (скрин / ТВ шкаф).
  * Интериор / Офис: "vanity_unit" (тоалетка на 750 мм с чекмеджета + "hasMirrorTop": true, "mirrorHeight": 900, "mirrorRadius": 130, "hasLed": true), "vanity_mirror" (самостоятелно LED огледало с "mountY", "cornerRadius"), "desk_unit" (бюро 750 мм с място за стол, чекмеджета и опционална надстройка "hasHutch": true, "hutchHeight": 1100).
- За всеки не-кухненски модул в "modules" поддържай също "facing": "front"|"right"|"left", "verticalZones": [...], "accentBand": {...} и "handleStyle": "recessed_pull", както и СТЪКЛЕНИ ВРАТИЧКИ (ВИТРИНИ) навсякъде, където се виждат стъклени врати, рамки или рафтове зад стъкло (на снимка ИЛИ на 2D/3D чертеж):
  * На ниво шкаф: "frontType": "glass", "frameStyle": "alu_black"|"alu_gold"|"wood_mdf", "glassStyle": "clear"|"smoked"|"fluted"|"frosted", "glassShelves": true/false, "hasInteriorLed": true/false!
  * Само на отделна вратичка/крило в шкафа: "frontOverrides": { "door_0": { "frontType": "glass", "frameStyle": "alu_black", "glassStyle": "smoked" } }!
  * Други опции: "cornerRadius" (мм, 0–250), "curvedEdges" ("none"|"left"|"right"|"both"|"all"), "fluted": true/false (оребрен МДФ), "mirrorDoor": true/false, "hasRail": true/false, "railLevels": 1|2, "hasLed": true/false, "ledTone": "warm"|"neutral", "handleLength": "standard"|"long", "handleFinish": "black"|"gold"|"silver"|"wood".`;

  return `Ти си водещ универсален CAD/CAM мебелен конструктор и 3D архитект. Задачата ти е да превърнеш прикаченото изображение (готова снимка, мебел в процес на монтаж от суров МДФ/ПДЧ, 3D рендер ИЛИ 2D/3D технически чертеж с коти) в ТОЧЕН валиден JSON за FixCut Studio v4.0 (всички текстове на български, всички размери в МИЛИМЕТРИ).${blueprintBlock}

ЗАДАДЕНИ ПАРАМЕТРИ ОТ КЛИЕНТА:
- Избран тип / конфигурация: ${layoutMeta.label} (${layout})
- Ширина / Стена А: ${wallA} мм${lockDims ? ' (ЗАКЛЮЧЕН — използвай ТОЧНО този габарит!)' : ' (ако чертежът съдържа ясни общи коти, конвертирай ги в мм в detectedDimensions!)'}${hasB ? `\n- Дясно крило Б (само за Г/П кухня): ${wallB} мм` : ''}${hasC ? `\n- Ляво крило В (само за П кухня): ${wallC} мм` : ''}${hasIsland ? `\n- Остров (само при кухня с остров): ${islandLen} × ${islandDepth} мм (проход ${islandAisle} мм)` : ''}
- Височина на помещението / тавана: ${ceilingH} мм
- Дълбочина: ${baseDepth} мм
${notes ? `- Допълнителни бележки: ${notes}` : '- Допълнителни бележки: няма'}

АВТОМАТИЧНО ЧЕТЕНЕ НА ЧЕРТЕЖИ, КОТИ И МЕРНИ ЕДИНИЦИ (КРИТИЧНО!):
- Разпознавай коти във ВСЯКА мерна единица и ги превръщай в МИЛИМЕТРИ (мм), закръглени до 5 или 10 мм:
  • cm / см -> × 10 (напр. 390 см = 3900 мм)
  • m / м -> × 1000 (напр. 2.6 м = 2600 мм)
  • mm / мм -> × 1
  • inch / in / " -> × 25.4 (напр. 60" = 1525 мм)
  • ft / ' -> × 304.8
- ИГНОРИРАЙ диагонали на телевизори (напр. "65 INCH", "55\"", "75 INCH") за ширина на шкафа — запиши числото (напр. 65) в полето "tvSizeInch" на "tv_back_panel"!
- МНОГОИЗГЛЕДНИ ЧЕРТЕЖИ (Front / Side / Top / Exploded View / Key Dimensions): извлечи Ширина от Front/Top, Височина от Front/Side, Дълбочина от Side/Top и построй ЕДНА единна 3D мебел (НИКОГА не дублирай отделните проекции като отделни шкафове!).
- ЗАЩИТА ПРИ ПРОТИВОРЕЧИВИ КОТИ: провери дали сборът на вътрешните секции отговаря на общата ширина (±15%). Ако котите са сгрешени/противоречиви (напр. общо 390 см, а секции 410+321+450 см), запиши "detectedDimensions.hasContradiction": true, приеми общия габарит за водещ и мащабирай секциите пропорционално по картинката!

НАЛИЧНИ МАТЕРИАЛИ В ПРОГРАМАТА (избирай НАЙ-БЛИЗКИТЕ по цвят и финиш):
${matLines}
${nonKitchenRules}

ПРАВИЛА ЗА КУХНИ (КОГАТО Е КУХНЯ):
1. Попълни "visualAnalysis.lowerNicheCount" и "visualAnalysis.lowerNicheSequence": ["drawers"|"cooktop"|"sink"|"dishwasher"|"door"] — ЗАБРАНЕНО е сливането на долни шкафове или пропускането на шкаф между котлона и мивката!
2. Всеки кухненски модул носи "appliance": "none" | "cooktop" | "sink" | "dishwasher" | "oven" | "oven_microwave" | "fridge" | "hood" (НИКОГА 2 фурни; колона хладилник 600 мм ВИНАГИ "template": "tall_fridge", "doors": 1; антресол "row": "ceiling" макс. 1100–1200 мм ширина, "doorOpenType": "lift_single", "doors": 1).
3. Подравнявай вертикалните фуги на долния ред ("base"), горния ред ("wall") и антресола ("ceiling") по X. При портална ниша задай "hasTopBridge": true, "hasNicheLining": true, "nicheMatId".
4. Кухненски шаблони: "base_doors", "base_sink", "drawers", "tall_oven", "tall_fridge", "corner", "wall", "filler". Редове ("row"): "base" | "wall" | "ceiling" | "tall". Стени: ${wallChoices.join(', ')}. ${upperDoorRule}

Върни САМО чист валиден JSON по тази схема:

{
  "detectedCategory": "kitchen | wardrobe | tv_living | vanity | desk | dresser | hallway | other",
  "detectedDimensions": {
    "totalWidth": 3200,
    "totalHeight": 2600,
    "totalDepth": 580,
    "sourceUnit": "mm | cm | m | inch | ft",
    "hasContradiction": false
  },
  "visualAnalysis": {
    "detectedLayout": "straight | l_shape | u_shape | island | l_island | wardrobe_classic | wardrobe_ceiling | wardrobe_open | wardrobe_bridge | wardrobe_niche_vanity | tv_straight | tv_slats | tv_oval | dresser | vanity | desk | hallway_custom",
    "lowerNicheCount": 0,
    "lowerNicheSequence": [],
    "applianceOrderLeftToRight": [],
    "hasTopBridge": false,
    "topBridgeColor": "none",
    "topBridgeCount": 0,
    "topBridgeHeight": 380,
    "hasNicheLining": false,
    "nicheColor": "none",
    "upperDoorOpenType": "hinged | lift_single | lift_double | mixed",
    "worktopColor": "none",
    "backsplashColor": "none",
    "toCeiling": true,
    "handleStyle": "none_gola | minimal_edge | standard",
    "handleLength": "standard | long",
    "handleOrient": "auto | vertical | horizontal | none",
    "handleFinish": "black | gold | silver | wood"
  },
  "projectName": "Кратко име на мебелта от снимката/чертежа",
  "summary": "Кратко описание на разпознатата конструкция",
  "toCeiling": true,
  "hasTopBridge": false,
  "topBridgeHeight": 380,
  "hasNicheLining": false,
  "nicheMatId": "mat_backsplash_18",
  "lowerFrontMatId": "<id от списъка>",
  "lowerBodyMatId": "<id от списъка>",
  "upperFrontMatId": "<id от списъка>",
  "upperBodyMatId": "<id от списъка>",
  "topBridgeFrontMatId": "<id от списъка>",
  "topBridgeBodyMatId": "<id от списъка>",
  "tallFrontMatId": "<id от списъка>",
  "tallBodyMatId": "<id от списъка>",
  "worktopMatId": "mat_worktop_sonoma_38",
  "backsplashMatId": "mat_backsplash_sonoma_18",
  "hasUnifiedWorktop": false,
  "hasBacksplash": false,
  "doorStyle": "overlay",
  "handleStyle": "none_gola | minimal_edge | standard",
  "handleLength": "standard | long",
  "handleFinish": "black | gold | silver | wood",
  "modules": [
    {
      "wall": "A",
      "row": "base | wall | ceiling | tall",
      "template": "slat_panel | tv_back_panel | oval_tv_unit | wardrobe_hinged | wardrobe_open | wardrobe_mirror | door_bridge | glass_vitrine | open_shelf_tower | floating_cube | vanity_unit | vanity_mirror | desk_unit | dresser | base_doors | base_sink | drawers | tall_oven | tall_fridge | corner | wall | filler",
      "name": "Име на модула на български",
      "width": 1200,
      "height": 2400,
      "depth": 580,
      "x": 0,
      "mountY": 0,
      "doors": 2,
      "drawers": 0,
      "shelves": 4,
      "doorOpenType": "hinged | lift_single | lift_double | sliding",
      "appliance": "none",
      "cornerRadius": 0,
      "curvedEdges": "none | left | right | both | all",
      "fluted": false,
      "mirrorDoor": false,
      "hasRail": false,
      "railLevels": 1,
      "hasLed": false,
      "ledTone": "warm",
      "tvSizeInch": 0,
      "openingHeight": 2020,
      "hasMirrorTop": false,
      "hasHutch": false,
      "handleLength": "standard | long",
      "handleFinish": "black | gold | silver | wood",
      "frontMatId": "<по избор>",
      "bodyMatId": "<по избор>"
    }
  ]
}`;
}

/**
 * Извлича валиден JSON обект от свободен AI отговор (поддържа ```json блокове и обяснителен текст).
 */
export function extractJsonFromAiResponse(rawText) {
  const txt = String(rawText || '').trim();
  if (!txt) throw new Error('Полето за JSON е празно.');

  try {
    return JSON.parse(txt);
  } catch (e) {}

  const fenceMatch = txt.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    try {
      return JSON.parse(fenceMatch[1].trim());
    } catch (e) {}
  }

  const first = txt.indexOf('{');
  const last = txt.lastIndexOf('}');
  if (first >= 0 && last > first) {
    try {
      return JSON.parse(txt.slice(first, last + 1));
    } catch (e) {
      throw new Error('Невалиден JSON синтаксис: ' + e.message);
    }
  }
  throw new Error('Не е намерен валиден JSON обект в текста.');
}

function resolveMaterialId(materials, requestedId, fallbackId, allowedCats = null) {
  if (!requestedId) return fallbackId;
  const exact = materials.find(m => m.id === requestedId);
  if (exact && (!allowedCats || allowedCats.includes(exact.category))) return exact.id;
  const q = String(requestedId).toLowerCase();
  const byName = materials.find(m =>
    (!allowedCats || allowedCats.includes(m.category)) &&
    (m.name.toLowerCase().includes(q) || m.id.toLowerCase().includes(q))
  );
  return byName ? byName.id : fallbackId;
}

function makeFillerModule(width, height, depth, wall, row, defaults, yPos = 0, legH = 100, customName = null) {
  const isWall = row === 'wall';
  const actualH = Math.max(120, Math.round(height));
  const actualW = Math.max(20, Math.round(width));
  return {
    id: uid('cab'),
    name: customName || (isWall ? `Горна бленда (${actualW} мм)` : `Челна бленда (${actualW} мм)`),
    type: 'custom',
    width: actualW,
    height: actualH,
    depth: Math.max(120, Math.round(depth)),
    legH: isWall ? 0 : legH,
    mountY: isWall ? yPos : 0,
    x: 0,
    y: isWall ? yPos : 0,
    z: 0,
    rotY: 0,
    cabQty: 1,
    bodyMatId: defaults.bodyMatId,
    frontMatId: defaults.frontMatId,
    backMatId: defaults.backMatId,
    worktopMatId: defaults.worktopMatId,
    hasWorktop: false,
    hasPlinth: !isWall,
    shelves: 0,
    doors: 0,
    drawers: 0,
    freeParts: [
      {
        id: uid('fp'),
        name: 'Челна бленда (фасада)',
        matId: defaults.frontMatId,
        orientation: 'vertical-x',
        x: 0,
        y: isWall ? 0 : legH,
        z: Math.max(18, Math.round(depth) - 18),
        len: actualW,
        wid: actualH,
        qty: 1
      }
    ],
    _aiRow: row,
    _aiWall: wall,
    _fixedWidth: true
  };
}

/**
 * Инженерен контрол на броя врати за даден шкаф:
 * - Когато модулът има изрично зададени `doors`, `drawers` или `doorOpenType` от AI / потребител,
 *   ги СПАЗВАМЕ ДОСЛОВНО (позволява 1 цяла врата до 800 мм и 1 хоризонтална клапа до 1200+ мм без принудително цепене!).
 */
function normalizeCabinetDoors(cab) {
  if (cab.type === 'custom' || cab.doors <= 0) return;

  if (cab.doorOpenType === 'sliding') {
    cab.doors = Math.max(2, cab.doors);
    return;
  }

  if (cab.doorOpenType === 'lift') {
    // При изрично зададена хоризонтална клапа (lift_single / lift_double) спазваме дословно броя клапи (до 1200+ мм без вертикален срез!)
    if (cab._aiExplicitDoors || cab._aiExplicitOpenType) {
      if (cab.liftMechanism === 'aventos_hf') cab.doors = 2;
      else cab.doors = Math.max(1, Math.min(2, Math.floor(num(cab.doors, 1))));
      return;
    }
    if (cab.liftMechanism === 'aventos_hf') {
      cab.doors = 2;
    } else {
      if (cab.doors > 2) cab.doors = 2;
      if (cab.doors === 2 && cab.height >= 540 && !cab.isTopBridge) {
        cab.liftMechanism = 'aventos_hf';
      } else if (cab.doors === 2 && cab.height < 480) {
        cab.doors = 1;
      }
      if (cab.doors < 1) cab.doors = 1;
    }
    return;
  }

  // Странично-отваряеми врати (hinged)
  const blindW = (cab.type === 'corner' || num(cab.blindWidth, 0) > 0) ? num(cab.blindWidth, 0) : 0;
  const openW = Math.max(180, cab.width - blindW);

  // ПРИОРИТЕТ 1: Изрично зададени врати от AI / самопроверка / потребител -> СПАЗВАМЕ ДОСЛОВНО (1 цяла врата до 800 мм!)
  if (cab._aiExplicitDoors && cab.doors >= 1 && cab.doors <= 6) {
    const perDoor = openW / cab.doors;
    if (perDoor >= 160 && perDoor <= 800) return;
  }

  if (cab.type === 'tall') {
    cab.doors = openW <= 800 ? 1 : (openW <= 1220 ? 2 : 3);
    return;
  }

  if (blindW > 0) {
    cab.doors = openW <= 800 ? 1 : 2;
    return;
  }

  if (openW <= 650) {
    cab.doors = 1;
  } else if (openW <= 1220) {
    cab.doors = 2;
  } else {
    cab.doors = Math.min(4, Math.ceil(openW / 580));
  }
}

/**
 * Разпределя общата ширина `total` между `count` модула на чисти кратни на 10 мм или 5 мм
 * (без грозни дробни ширини като 733/734 мм!). Остатъкът от няколко мм влиза в последния свободен шкаф,
 * така че сборът винаги е 100% точен (0 мм отклонение).
 */
function distributeSymmetrically(total, count) {
  const n = Math.max(1, count);
  const T = Math.round(total);
  if (n === 1) return [T];

  // 1) При габарит кратен на 10 мм или 5 мм — всички модули стават чисти кратни на 10 или 5 мм!
  for (const step of [10, 5]) {
    if (T % step === 0) {
      const base = Math.floor(T / n / step) * step;
      const rem = T - base * n;
      const arr = new Array(n).fill(base);
      if (rem > 0) {
        // Ако остатъкът е 1 стъпка (напр. 2200 / 3 -> 730, 730, 740) или <= 20 мм, слагаме го чисто в последния свободен шкаф
        if (rem <= step * 2) {
          arr[n - 1] += rem;
        } else {
          // Иначе разпределяме по +step в края (или симетрично), винаги кратно на 5/10 мм
          let left = rem;
          for (let i = n - 1; i >= 0 && left >= step; i--) {
            arr[i] += step;
            left -= step;
          }
          if (left > 0) arr[n - 1] += left;
        }
      }
      return arr;
    }
  }

  // 2) При некратен габарит (напр. 2203 мм): първите n-1 модула са чисти кратни на 10 или 5 мм, а остатъкът от няколко мм влиза в последния шкаф!
  const ideal = T / n;
  const r10 = Math.round(ideal / 10) * 10;
  const r5 = Math.round(ideal / 5) * 5;
  const cleanUnit = Math.abs(r10 - ideal) <= 4 ? r10 : r5;
  const arr = new Array(n).fill(cleanUnit);
  arr[n - 1] = Math.max(200, T - cleanUnit * (n - 1));
  return arr;
}

/**
 * Разделя прекалено широки шкафове (напр. не-ъглов шкаф > 1100 мм) на 2 еднакви симетрични шкафа,
 * за да изглежда кухнята хармонично и без изкривени огромни врати.
 */
function splitOversizedModules(items, adjustmentsLog, label) {
  const out = [];
  items.forEach(m => {
    // Антресолите (row: "ceiling") са строго ограничени до макс. 1200 мм ширина, за да няма 1400 мм клапи с предупреждения!
    if (m.isTopBridge && m.width > 1200) {
      const partsCnt = Math.max(2, Math.ceil(m.width / 1100));
      const widths = distributeSymmetrically(m.width, partsCnt);
      widths.forEach((pw, idx) => {
        out.push(Object.assign({}, m, {
          id: uid('cab'),
          width: pw,
          name: `${m.name} (${idx + 1})`,
          doors: 1,
          doorOpenType: 'lift',
          liftMechanism: 'gas'
        }));
      });
      adjustmentsLog.push(`${label}: широкият антресол „${m.name}“ (${m.width} мм > 1200 мм) е разделен на ${partsCnt} клапи (${widths.join('+')} мм)`);
      return;
    }
    const maxW = m.type === 'corner' ? 1150 : (m.doorOpenType === 'sliding' ? 2800 : 1200);
    const respectExplicit = m.doorOpenType === 'sliding' || ((m._aiExplicitDoors || m._aiExplicitOpenType) && m.width <= 1200);
    if (!respectExplicit && m.type !== 'custom' && m.type !== 'corner' && m.type !== 'tall' && !m.isTopBridge && m.width > maxW) {
      const half1 = Math.round(m.width / 2 / 5) * 5;
      const half2 = m.width - half1;
      const c1 = Object.assign({}, m, { id: uid('cab'), width: half1, name: `${m.name} (1)` });
      const c2 = Object.assign({}, m, { id: uid('cab'), width: half2, name: `${m.name} (2)` });
      normalizeCabinetDoors(c1);
      normalizeCabinetDoors(c2);
      out.push(c1, c2);
      adjustmentsLog.push(`${label}: широкият модул „${m.name}“ (${m.width} мм) е разделен на 2 симетрични (${half1}+${half2} мм)`);
    } else {
      out.push(m);
    }
  });
  return out;
}

/**
 * МАТЕМАТИЧЕСКИ ГАРАНТИРАНО И СИМЕТРИЧНО НАПАСВАНЕ:
 * - Сборът от ширините винаги е ТОЧНО равен на targetLen (0 мм разминаване, никога не излиза извън стената!).
 * - Редове от колони или горни шкафове се разпределят с ЕДНАКВИ симетрични ширини.
 * - При твърде много шкафове за зададения габарит, излишните обикновени шкафове се обединяват/съкращават, без да се махат фурна или мивка.
 */
function fitRowToSpan(items, targetLen, label, wall, row, defaults, baseDepth, mountY, wallH, adjustmentsLog) {
  if (!items.length || targetLen <= 0) return [];
  const target = Math.max(200, Math.round(targetLen));
  let list = splitOversizedModules(items.map(it => Object.assign({}, it)), adjustmentsLog, label);

  // СЛУЧАЙ 1: Ред изцяло от високи колони (напр. Стена В с колони) -> симетрично делене на равни колони точно в target!
  if (row === 'tall' || list.every(m => m.type === 'tall')) {
    while (list.length > 1 && target / list.length < 380) {
      list.pop();
    }
    while (target / list.length > 680 && list.length < 8) {
      const tplClone = Object.assign({}, list[list.length - 1], { id: uid('cab'), name: `Висока колона ${list.length + 1}` });
      list.push(tplClone);
    }
    const widths = distributeSymmetrically(target, list.length);
    list.forEach((m, i) => {
      m.width = widths[i];
      normalizeCabinetDoors(m);
    });
    adjustmentsLog.push(`${label}: ${list.length} симетрични колони × ${widths[0]} мм (общо ${target} мм)`);
    return list;
  }

  // СЛУЧАЙ 2: Ред изцяло от обикновени горни или долни шкафове (без ъглов/колона/фиксиран уред) -> идеална симетрия!
  const allRegular = list.every(m => !m._fixedWidth && m.type !== 'tall' && m.type !== 'corner' && m.type !== 'custom' && m.appliance !== 'oven' && m.appliance !== 'dishwasher');
  if (allRegular) {
    while (list.length > 1 && target / list.length < 300) {
      // Никога не трием мивката при намаляване на броя шкафове
      const dropIdx = list.findIndex(m => m.appliance !== 'sink' && m.appliance !== 'cooktop');
      if (dropIdx < 0) break;
      list.splice(dropIdx, 1);
    }
    const isBridgeRow = list.every(m => m.isTopBridge);
    const maxAutoPerCab = isBridgeRow ? 1150 : (list.every(m => m.doorOpenType === 'lift') ? 1200 : (row === 'wall' ? 920 : 1000));
    while (target / list.length > maxAutoPerCab && list.length < 10) {
      const ref = list[list.length - 1];
      list.push(Object.assign({}, ref, { id: uid('cab'), appliance: 'none', hasCooktop: false, name: `${ref.name} (${list.length + 1})` }));
    }
    const maxReq = Math.max(...list.map(m => m.width));
    const minReq = Math.min(...list.map(m => m.width));
    // Уеднаквяваме ширините за чиста симетрия, когато AI е дал близки ширини (отношение <= 1.38)
    const shouldEqualize = !isBridgeRow && minReq > 0 && maxReq / minReq <= 1.38;
    if (shouldEqualize) {
      const widths = distributeSymmetrically(target, list.length);
      list.forEach((m, i) => {
        m.width = widths[i];
        normalizeCabinetDoors(m);
      });
      adjustmentsLog.push(`${label}: ${list.length} симетрични модула × ${widths[0]} мм (точно ${target} мм)`);
      return list;
    }
  }

  // СЛУЧАЙ 3: Смесен ред (колони 600 мм, съдомиялна 450/600 мм, ъглов шкаф, вградена фурна 600 мм + регулируеми шкафове)
  const isFixed = (m) => m._fixedWidth || m.type === 'tall' || m.type === 'corner' || m.type === 'custom' || m.appliance === 'oven' || m.appliance === 'dishwasher';
  let adjustable = list.filter(m => !isFixed(m));

  // Ако има твърде много обикновени шкафове за зададения габарит, премахваме излишни обикновени шкафове (никога фурна/мивка/котлон/съдомиялна/ъглов)
  let fixedSum = list.filter(m => isFixed(m)).reduce((a, m) => a + m.width, 0);
  while (adjustable.length > 1 && (target - fixedSum) < adjustable.length * 300) {
    const dropCand = [...adjustable].reverse().find(m => m.appliance !== 'sink' && m.appliance !== 'cooktop' && m.drawers === 0) || adjustable[adjustable.length - 1];
    const idxInList = list.indexOf(dropCand);
    if (idxInList >= 0) list.splice(idxInList, 1);
    adjustable = list.filter(m => !isFixed(m));
    fixedSum = list.filter(m => isFixed(m)).reduce((a, m) => a + m.width, 0);
  }

  let sumW = list.reduce((a, m) => a + m.width, 0);
  const diff = Math.round(target - sumW);
  const maxAdjCheck = adjustable.length > 1 ? Math.max(...adjustable.map(m => m.width)) : 0;
  const minAdjCheck = adjustable.length > 1 ? Math.min(...adjustable.map(m => m.width)) : 0;
  const needsSymmetry = adjustable.length > 1 && minAdjCheck > 0 && maxAdjCheck !== minAdjCheck && (maxAdjCheck / minAdjCheck <= 1.45);
  if (diff === 0 && !needsSymmetry) {
    list.forEach(normalizeCabinetDoors);
    return list;
  }

  // При малък положителен остатък 30–90 мм в смесен ред с фиксирани модули -> чиста бленда
  if (diff >= 30 && diff <= 90 && !adjustable.length) {
    const refH = row === 'wall' ? wallH : 720;
    const refD = row === 'wall' ? 320 : baseDepth;
    list.push(makeFillerModule(diff, refH, refD, wall, row, defaults, mountY, 100));
    list.forEach(normalizeCabinetDoors);
    adjustmentsLog.push(`${label}: добавена челна бленда ${diff} мм за точно пасване (${target} мм)`);
    return list;
  }

  const availForAdj = target - fixedSum;
  if (adjustable.length > 0 && availForAdj >= adjustable.length * 260) {
    const maxAdj = Math.max(...adjustable.map(m => m.width));
    const minAdj = Math.min(...adjustable.map(m => m.width));
    if (minAdj > 0 && maxAdj / minAdj <= 1.45) {
      // Регулируемите шкафове между колоните/уредите стават 100% СИМЕТРИЧНИ!
      const widths = distributeSymmetrically(availForAdj, adjustable.length);
      adjustable.forEach((m, i) => { m.width = widths[i]; });
    } else {
      const curAdjSum = adjustable.reduce((a, m) => a + m.width, 0) || 1;
      const scale = availForAdj / curAdjSum;
      let alloc = 0;
      adjustable.forEach((m, i) => {
        if (i === adjustable.length - 1) {
          m.width = Math.max(260, Math.round(availForAdj - alloc));
        } else {
          const rawW = m.width * scale;
          const snapped = Math.round(rawW / 5) * 5;
          const w = Math.max(260, snapped);
          m.width = w;
          alloc += w;
        }
      });
    }
    list = splitOversizedModules(list, adjustmentsLog, label);
  } else {
    // Краен спасителен режим при много тесен габарит: мащабираме целия ред до кратни на 5 мм, остатъкът в последния шкаф!
    const curSum = list.reduce((a, m) => a + m.width, 0) || 1;
    const scale = target / curSum;
    let alloc = 0;
    list.forEach((m, i) => {
      if (i === list.length - 1) {
        m.width = Math.max(200, Math.round(target - alloc));
      } else {
        const w = Math.max(200, Math.round((m.width * scale) / 5) * 5);
        m.width = w;
        alloc += w;
      }
      if (m.type === 'corner' && num(m.blindWidth, 0) > m.width - 280) {
        m.blindWidth = Math.max(0, m.width - 320);
      }
    });
  }

  // Финална гаранция за точност до 1 мм
  const finalDiff = target - list.reduce((a, m) => a + m.width, 0);
  if (finalDiff !== 0 && list.length > 0) {
    const pick = adjustable[adjustable.length - 1] || list[list.length - 1];
    if (pick.width + finalDiff >= 200) pick.width += finalDiff;
  }

  list.forEach(normalizeCabinetDoors);
  adjustmentsLog.push(`${label}: точно напасване ${sumW} мм → ${list.reduce((a, m) => a + m.width, 0)} мм (габарит ${target} мм)`);
  return list;
}

/**
 * Извлича вертикалните X/Z фуги (граници) на един ред шкафове в интервала [startPos, endPos].
 * Връща сортиран масив [0, s1, s2, ..., span] спрямо startPos.
 */
function extractRowSeams(cabs, axis, startPos, endPos) {
  const span = Math.max(0, Math.round(endPos - startPos));
  if (span <= 0 || !cabs.length) return [0, span];
  const pts = new Set([0, span]);
  cabs.forEach(c => {
    if (c.type === 'tall' || c.type === 'custom') return;
    const p0 = Math.round(num(c[axis], 0) - startPos);
    const p1 = Math.round(p0 + num(c.width, 0));
    if (p0 > 20 && p0 < span - 20) pts.add(p0);
    if (p1 > 20 && p1 < span - 20) pts.add(p1);
  });
  return [...pts].sort((a, b) => a - b);
}

/**
 * ГЕНЕРАЛНО ПОДРАВНЯВАНЕ НА ВЕРТИКАЛНИТЕ ФУГИ МЕЖДУ РЕДОВЕТЕ (GRID ALIGNMENT):
 * Подравнява горния ред (wall) и антресола (ceiling) точно по вертикалните фуги на долния ред (refSeams):
 * - При еднакъв брой модули -> 100% 1:1 подравняване на всяка фуга!
 * - При по-малък брой модули (напр. 3 антресола над 5 долни шкафа) -> DP алгоритъм избира точните вътрешни фуги от refSeams
 *   с най-близки пропорции до снимката, при спазване на [minW, maxW] и точност до 0 мм!
 * - При двойно повече модули -> дели всеки долен интервал точно на 2!
 */
function alignRowSeamsToGrid(list, spanLen, refSeams, opts = {}, adjustmentsLog = null, label = '') {
  const span = Math.round(spanLen);
  if (!list || list.length <= 1 || !refSeams || refSeams.length < 3 || span <= 0) return list;
  if (list.some(m => m._fixedWidth || m.type === 'corner' || m.type === 'custom' || num(m.blindWidth, 0) > 0)) {
    return list;
  }

  const M = list.length;
  const K = refSeams.length - 1; // брой интервали в референтния ред (напр. долния ред)
  const minW = num(opts.minW, 280);
  const maxW = num(opts.maxW, opts.isCeiling ? 1650 : 1200);

  // СЛУЧАЙ 1: Точно съвпадение на броя модули (M === K) -> 1:1 вертикални фуги!
  if (M === K) {
    const widths = [];
    let valid = true;
    for (let i = 0; i < K; i++) {
      const w = refSeams[i + 1] - refSeams[i];
      if (w < minW || w > maxW) { valid = false; break; }
      widths.push(w);
    }
    if (valid) {
      list.forEach((m, i) => {
        m.width = widths[i];
        normalizeCabinetDoors(m);
      });
      if (adjustmentsLog && label) {
        adjustmentsLog.push(`${label}: вертикалните фуги са подравнени 1:1 с долния ред (${widths.join('+')} мм)`);
      }
      return list;
    }
  }

  // СЛУЧАЙ 2: По-малко модули от долните интервали (M < K, напр. 3 широки антресола над 5 шкафа) -> точен DP избор на фуги от refSeams!
  if (M < K) {
    const reqTotal = list.reduce((a, m) => a + Math.max(100, num(m.width, 500)), 0) || span;
    const targetCum = [];
    let acc = 0;
    for (let i = 0; i < M; i++) {
      acc += (Math.max(100, num(list[i].width, 500)) / reqTotal) * span;
      targetCum.push(acc);
    }

    // dp[m][j] = мин. цена за покриване на refSeams[0..j] с m модула
    const INF = 1e15;
    const dp = Array.from({ length: M + 1 }, () => new Array(K + 1).fill(INF));
    const prev = Array.from({ length: M + 1 }, () => new Array(K + 1).fill(-1));
    dp[0][0] = 0;

    for (let m = 1; m <= M; m++) {
      for (let j = m; j <= K; j++) {
        for (let p = m - 1; p < j; p++) {
          if (dp[m - 1][p] >= INF) continue;
          const segW = refSeams[j] - refSeams[p];
          if (segW < minW || segW > maxW) continue;
          const seamDev = Math.abs(refSeams[j] - targetCum[m - 1]);
          const cost = dp[m - 1][p] + seamDev * seamDev;
          if (cost < dp[m][j]) {
            dp[m][j] = cost;
            prev[m][j] = p;
          }
        }
      }
    }

    if (dp[M][K] < INF) {
      const idxPath = [];
      let cur = K;
      for (let m = M; m >= 1; m--) {
        idxPath.unshift(cur);
        cur = prev[m][cur];
      }
      const widths = [];
      let lastPos = 0;
      idxPath.forEach(seamIdx => {
        widths.push(refSeams[seamIdx] - lastPos);
        lastPos = refSeams[seamIdx];
      });
      list.forEach((m, i) => {
        m.width = widths[i];
        normalizeCabinetDoors(m);
      });
      if (adjustmentsLog && label) {
        adjustmentsLog.push(`${label}: фугите са подравнени по X-мрежата на редовете отдолу (${widths.join('+')} мм)`);
      }
      return list;
    }
  }

  // СЛУЧАЙ 3: Точно двойно повече модули (M === 2 * K) -> разделяме всеки интервал на 2 равни половини!
  if (M === K * 2) {
    const widths = [];
    let valid = true;
    for (let i = 0; i < K; i++) {
      const seg = refSeams[i + 1] - refSeams[i];
      const h1 = Math.floor(seg / 2);
      const h2 = seg - h1;
      if (h1 < minW || h2 < minW || h1 > maxW || h2 > maxW) { valid = false; break; }
      widths.push(h1, h2);
    }
    if (valid) {
      list.forEach((m, i) => {
        m.width = widths[i];
        normalizeCabinetDoors(m);
      });
      if (adjustmentsLog && label) {
        adjustmentsLog.push(`${label}: подравнени 2:1 по фугите на долния ред`);
      }
      return list;
    }
  }

  return list;
}

/**
 * Гарантира, че аспираторът ("hood") в горния ред е закачен точно на горния шкаф над котлоните ("cooktop").
 */
function syncHoodOverCooktop(baseCabs, upperCabs, axis = 'x') {
  if (!baseCabs.length || !upperCabs.length) return;
  const cooktopCab = baseCabs.find(c => c.appliance === 'cooktop' || c.appliance === 'hob' || c.hasCooktop);
  if (!cooktopCab) return;
  const cookCenter = num(cooktopCab[axis], 0) + num(cooktopCab.width, 0) / 2;
  let bestUpper = null;
  let bestDist = Infinity;
  upperCabs.forEach(u => {
    const uCenter = num(u[axis], 0) + num(u.width, 0) / 2;
    const dist = Math.abs(uCenter - cookCenter);
    if (dist < bestDist) {
      bestDist = dist;
      bestUpper = u;
    }
  });
  if (bestUpper && bestDist <= Math.max(cooktopCab.width, bestUpper.width) * 0.65) {
    const hadAnyHood = upperCabs.some(u => u.appliance === 'hood');
    // Изчистваме погрешно сложен аспиратор върху друг шкаф и го поставяме точно над котлоните!
    upperCabs.forEach(u => { if (u !== bestUpper && u.appliance === 'hood') u.appliance = 'none'; });
    if (hadAnyHood || bestUpper.appliance !== 'hood') {
      bestUpper.appliance = 'hood';
    }
  }
}

function buildNativeCabinetFromAi(mod, idx, defaults, ceilingH, baseDepth, uniformWallH, mountY, doorStyleDefault, matIds, zoneOpts = {}) {
  const unitHint = zoneOpts.unitHint || 'mm';
  const toMm = (v, fb = 0) => {
    if (v === undefined || v === null || v === '') return fb;
    const c = convertDimensionToMm(v, typeof v === 'string' ? unitHint : 'mm');
    return c > 0 ? c : fb;
  };
  const rawTpl = String(mod.template || mod.type || '').toLowerCase().trim();
  const nameStr = String(mod.name || '');
  const looksOpenShelfTower = rawTpl === 'open_shelf_tower' || rawTpl === 'open_shelves' || /открита\s*етажерка|отворена\s*етажерка|крайна\s*етажерка|open_shelf/i.test(nameStr);
  const isNonKitchenMod = Boolean(zoneOpts.isNonKitchen) || NON_KITCHEN_TEMPLATES.has(rawTpl) || looksOpenShelfTower;
  const rawRow = String(mod.row || (rawTpl === 'wall' ? 'wall' : (rawTpl === 'tall_oven' || rawTpl === 'tall' || rawTpl === 'tall_appliance' || rawTpl === 'tall_fridge' ? 'tall' : 'base'))).toLowerCase().trim();
  const looksLikeBridge = !isNonKitchenMod && (
    rawRow === 'top_bridge' || rawRow === 'antresol' || rawRow === 'bridge' || rawRow === 'upper2' || rawRow === 'top' || rawRow === 'ceiling' ||
    Boolean(mod.isTopBridge) ||
    ((rawRow === 'wall' || rawTpl === 'wall') && (
      /антресол|втори\s*ред|надстройка|портал|bridge|под\s*таван|изпъкнал/i.test(nameStr) ||
      toMm(mod.mountY ?? mod.y, 0) >= 1950
    ))
  );
  const isCeilingNonKitchen = isNonKitchenMod && (rawRow === 'ceiling' || rawRow === 'top_bridge' || rawRow === 'antresol' || Boolean(mod.isTopBridge));
  const row = looksLikeBridge ? 'top_bridge' : (isCeilingNonKitchen ? 'top_bridge' : rawRow);
  const rawWall = String(mod.wall || 'A').toUpperCase().trim();
  const wall = (rawWall === 'B' || rawWall === 'Б') ? 'B'
    : ((rawWall === 'C' || rawWall === 'В') ? 'C'
      : ((rawWall === 'ISLAND' || rawWall === 'ОСТРОВ' || rawWall === 'I') ? 'ISLAND' : 'A'));
  const w = Math.max(150, Math.min(4800, Math.round(toMm(mod.width, 600))));

  const zoneDefaults = row === 'top_bridge'
    ? { ...defaults, bodyMatId: zoneOpts.topBridgeBodyMatId || zoneOpts.tallBodyMatId || defaults.bodyMatId, frontMatId: zoneOpts.topBridgeFrontMatId || zoneOpts.tallFrontMatId || defaults.frontMatId }
    : (row === 'wall'
      ? { ...defaults, bodyMatId: zoneOpts.upperBodyMatId || defaults.bodyMatId, frontMatId: zoneOpts.upperFrontMatId || defaults.frontMatId }
      : (row === 'tall'
        ? { ...defaults, bodyMatId: zoneOpts.tallBodyMatId || defaults.bodyMatId, frontMatId: zoneOpts.tallFrontMatId || defaults.frontMatId }
        : { ...defaults, bodyMatId: zoneOpts.lowerBodyMatId || defaults.bodyMatId, frontMatId: zoneOpts.lowerFrontMatId || defaults.frontMatId }));

  if (rawTpl === 'filler' || rawTpl === 'blend' || w <= 140) {
    return makeFillerModule(w, row === 'wall' ? uniformWallH : 720, row === 'wall' ? 320 : baseDepth, wall, row, zoneDefaults, mountY, 100);
  }

  const tplMap = {
    base_doors: 'base_doors',
    base: 'base_doors',
    base_sink: 'sink',
    sink: 'sink',
    drawers: 'drawers',
    wall: 'wall',
    upper: 'wall',
    top_bridge: 'wall',
    tall_oven: 'tall_appliance',
    tall_appliance: 'tall_appliance',
    tall_fridge: 'tall_fridge',
    fridge: 'tall_fridge',
    tall: 'tall_appliance',
    column: 'tall_appliance',
    corner: 'corner_base',
    corner_base: 'corner_base',
    // Гардероби, хол, декор, офис (Етап 1)
    wardrobe: 'wardrobe_hinged',
    wardrobe_hinged: 'wardrobe_hinged',
    wardrobe_sliding: 'wardrobe_sliding',
    wardrobe_open: 'wardrobe_open',
    wardrobe_mirror: 'wardrobe_mirror',
    door_bridge: 'door_bridge',
    slat_panel: 'slat_panel',
    slats: 'slat_panel',
    tv_back_panel: 'tv_back_panel',
    tv_panel: 'tv_back_panel',
    oval_tv_unit: 'oval_tv_unit',
    open_shelf_tower: 'open_shelf_tower',
    open_shelves: 'open_shelf_tower',
    floating_cube: 'floating_cube',
    glass_vitrine: 'glass_vitrine',
    vitrine: 'glass_vitrine',
    vanity_mirror: 'vanity_mirror',
    mirror: 'vanity_mirror',
    vanity_unit: 'vanity_unit',
    vanity: 'vanity_unit',
    desk_unit: 'desk_unit',
    desk: 'desk_unit',
    dresser: 'dresser_tv',
    dresser_tv: 'dresser_tv',
    tv_console: 'dresser_tv'
  };
  const tplKey = looksOpenShelfTower
    ? 'open_shelf_tower'
    : (tplMap[rawTpl] || ((row === 'wall' || row === 'top_bridge') ? 'wall' : (row === 'tall' ? (isNonKitchenMod ? 'wardrobe_hinged' : 'tall_appliance') : (isNonKitchenMod ? 'dresser_tv' : 'base_doors'))));
  const tpl = CABINET_TEMPLATES.find(t => t.key === tplKey) || CABINET_TEMPLATES[0];
  const cab = Object.assign({ id: uid('cab'), x: 0, y: 0, z: 0, rotY: 0 }, tpl.create(idx, zoneDefaults, ceilingH));
  if (tplKey === 'corner_base') cab.type = 'corner';

  cab.name = String(mod.name || cab.name).trim() || cab.name;
  cab.width = w;

  if (isNonKitchenMod) {
    // За не-кухненски мебели: запазваме точните височини/дълбочини/монтажни Y от шаблона или чертежа, без кухненски плот!
    cab.hasWorktop = false;
    if (mod.height !== undefined) {
      const hMm = toMm(mod.height, cab.height);
      if (hMm >= 120 && hMm <= Math.max(ceilingH, 3600)) cab.height = hMm;
    }
    if (mod.depth !== undefined) {
      const dMm = toMm(mod.depth, cab.depth);
      if (dMm >= 20 && dMm <= 1200) cab.depth = dMm;
    }
    if (mod.mountY !== undefined || mod.y !== undefined) {
      const mY = toMm(mod.mountY ?? mod.y, cab.mountY || 0);
      if (mY >= 0 && mY < ceilingH) {
        cab.mountY = mY;
        cab.y = mY;
      }
    }
    if (mod.x !== undefined) {
      const xMm = convertDimensionToMm(mod.x, typeof mod.x === 'string' ? unitHint : 'mm');
      if (Number.isFinite(xMm) && xMm >= 0) cab._aiExplicitX = xMm;
    }
    if (mod.z !== undefined) {
      const zMm = convertDimensionToMm(mod.z, typeof mod.z === 'string' ? unitHint : 'mm');
      if (Number.isFinite(zMm) && zMm >= 0) cab._aiExplicitZ = zMm;
    }
    if (mod.legH !== undefined) cab.legH = Math.max(0, Math.min(300, Math.round(toMm(mod.legH, cab.legH))));
    if (isCeilingNonKitchen) {
      cab.type = 'wall';
      cab.isTopBridge = true;
      cab.legH = 0;
      cab.hasPlinth = false;
      cab.height = mod.height !== undefined ? Math.max(240, Math.min(700, toMm(mod.height, 420))) : 420;
      cab.mountY = mod.mountY !== undefined ? toMm(mod.mountY, Math.max(1800, ceilingH - cab.height - 20)) : Math.max(1800, ceilingH - cab.height - 20);
      cab.y = cab.mountY;
      cab.depth = mod.depth !== undefined ? toMm(mod.depth, baseDepth) : baseDepth;
    }
  } else if (row === 'top_bridge') {
    cab.type = 'wall';
    cab.isTopBridge = true;
    cab.legH = 0;
    cab.depth = zoneOpts.tallDepth || Math.max(560, Math.min(620, baseDepth + 20));
    cab.height = zoneOpts.topBridgeH || 400;
    cab.mountY = zoneOpts.ceilingStartY || (mountY + uniformWallH);
    cab.y = cab.mountY;
    cab.hasWorktop = false;
    cab.hasPlinth = false;
    cab.doorOpenType = 'lift';
    cab.liftMechanism = mod.liftMechanism || 'gas';
    cab.doors = mod.doors !== undefined ? Math.max(1, Math.min(2, Math.floor(num(mod.doors, 1)))) : 1;
    cab.shelves = 0;
    cab.handleOrient = mod.handleOrient || 'none';
  } else if (row === 'wall') {
    cab.type = 'wall';
    cab.legH = 0;
    cab.depth = 320;
    cab.height = uniformWallH;
    cab.mountY = mountY;
    cab.y = mountY;
    cab.hasWorktop = false;
    cab.hasPlinth = false;
  } else if (row === 'tall') {
    cab.type = 'tall';
    cab.legH = 100;
    cab.depth = zoneOpts.tallDepth || Math.max(560, Math.min(620, baseDepth + 20));
    const targetTallH = (zoneOpts.toCeiling || zoneOpts.hasTopBridge)
      ? Math.max(1900, ceilingH - cab.legH - 20)
      : Math.max(1800, Math.min(ceilingH - cab.legH, mountY + uniformWallH - cab.legH));
    cab.height = targetTallH;
    cab.y = 0;
    cab.hasWorktop = false;
    if (zoneOpts.hasTopBridge && zoneOpts.topBridgeH >= 200) {
      cab.topCapHeight = zoneOpts.topBridgeH;
    }
    if (mod.splitDoors !== undefined) cab.splitDoors = Boolean(mod.splitDoors);
    else if ((zoneOpts.toCeiling || zoneOpts.hasTopBridge) && cab.height >= 2100 && num(mod.drawers, 0) === 0) cab.splitDoors = true;
  } else {
    cab.legH = 100;
    cab.depth = baseDepth;
    cab.height = 720;
    cab.y = 0;
    cab.hasWorktop = true;
  }

  // Етап 1: свойства за овали, ламели, фрезовка, огледало, LED, лостове, бюро, тоалетка, проход врата
  if (mod.cornerRadius !== undefined) cab.cornerRadius = Math.max(0, Math.min(300, Math.round(toMm(mod.cornerRadius, 0))));
  if (mod.curvedEdges && ['none', 'left', 'right', 'both', 'all'].includes(String(mod.curvedEdges))) cab.curvedEdges = String(mod.curvedEdges);
  if (mod.fluted !== undefined) cab.fluted = Boolean(mod.fluted);
  if (mod.flutedDoors !== undefined) cab.flutedDoors = Boolean(mod.flutedDoors);
  if (mod.doorStyle === 'fluted') { cab.flutedDoors = true; cab.fluted = true; }
  if (mod.hasLed !== undefined) cab.hasLed = Boolean(mod.hasLed);
  if (mod.ledTone && ['warm', 'neutral'].includes(String(mod.ledTone))) cab.ledTone = String(mod.ledTone);
  if (mod.mirrorDoor !== undefined) cab.mirrorDoor = Boolean(mod.mirrorDoor);
  if (mod.hasAluFrame !== undefined) cab.hasAluFrame = Boolean(mod.hasAluFrame);
  if (mod.frontType && ['solid', 'glass', 'mirror'].includes(String(mod.frontType))) cab.frontType = String(mod.frontType);
  if (mod.frameStyle && ['alu_black', 'alu_gold', 'wood_mdf'].includes(String(mod.frameStyle))) cab.frameStyle = String(mod.frameStyle);
  if (mod.glassStyle && ['clear', 'smoked', 'fluted', 'frosted'].includes(String(mod.glassStyle))) cab.glassStyle = String(mod.glassStyle);
  if (mod.glassShelves !== undefined) cab.glassShelves = Boolean(mod.glassShelves);
  if (mod.hasInteriorLed !== undefined) cab.hasInteriorLed = Boolean(mod.hasInteriorLed);
  if (mod.frontOverrides && typeof mod.frontOverrides === 'object') {
    cab.frontOverrides = Object.assign({}, cab.frontOverrides || {}, mod.frontOverrides);
  }
  if (mod.hasMirrorTop !== undefined) cab.hasMirrorTop = Boolean(mod.hasMirrorTop);
  if (mod.mirrorHeight !== undefined) cab.mirrorHeight = Math.max(400, Math.min(1600, Math.round(toMm(mod.mirrorHeight, 900))));
  if (mod.mirrorRadius !== undefined) cab.mirrorRadius = Math.max(0, Math.min(300, Math.round(toMm(mod.mirrorRadius, 130))));
  if (mod.hasHutch !== undefined) cab.hasHutch = Boolean(mod.hasHutch);
  if (mod.hutchHeight !== undefined) cab.hutchHeight = Math.max(400, Math.min(1800, Math.round(toMm(mod.hutchHeight, 1100))));
  if (mod.sidePedestalWidth !== undefined) cab.sidePedestalWidth = Math.max(300, Math.min(600, Math.round(toMm(mod.sidePedestalWidth, 420))));
  if (mod.openingHeight !== undefined) cab.openingHeight = Math.max(1700, Math.min(2350, Math.round(toMm(mod.openingHeight, 2020))));
  if (mod.slatStep !== undefined) cab.slatStep = Math.max(24, Math.min(120, Math.round(num(mod.slatStep, 42))));
  if (mod.slatWidth !== undefined) cab.slatWidth = Math.max(12, Math.min(60, Math.round(num(mod.slatWidth, 24))));
  if (mod.slatDepth !== undefined) cab.slatDepth = Math.max(12, Math.min(50, Math.round(num(mod.slatDepth, 22))));
  if (mod.tvSizeInch !== undefined) cab.tvSizeInch = Math.max(0, Math.min(110, Math.round(num(mod.tvSizeInch, 0))));
  if (mod.hasCableHole !== undefined) cab.hasCableHole = Boolean(mod.hasCableHole);
  if (mod.hasRail !== undefined) cab.hasRail = Boolean(mod.hasRail);
  if (mod.railLevels !== undefined) {
    cab.railLevels = Math.max(1, Math.min(2, Math.floor(num(mod.railLevels, 1))));
    cab.hasRail = true;
  }
  if (mod.dividers !== undefined) cab.dividers = Math.max(0, Math.min(6, Math.floor(num(mod.dividers, cab.dividers || 0))));
  if (mod.handleLength && ['standard', 'long'].includes(String(mod.handleLength))) {
    cab.handleLength = String(mod.handleLength);
  } else if (zoneOpts.handleLength === 'long' && (cab.type === 'wardrobe' || cab.type === 'tall' || cab.type === 'glass_vitrine')) {
    cab.handleLength = 'long';
  }

  // Пълен каноничен enum за уреди (само за кухни или при изрично зададен уред!)
  const rawApp0 = String(mod.appliance || '').toLowerCase().trim();
  const rawApp = rawApp0 === 'hob' ? 'cooktop' : rawApp0;
  if (['none', 'cooktop', 'sink', 'dishwasher', 'oven', 'oven_microwave', 'fridge', 'hood'].includes(rawApp)) {
    cab.appliance = isNonKitchenMod && rawApp !== 'none' ? 'none' : rawApp;
  } else if (isNonKitchenMod) {
    cab.appliance = 'none';
  } else if (tplKey === 'sink' || /мивк/i.test(cab.name)) {
    cab.appliance = 'sink';
  } else if (row === 'base' && /съдомиял|миялн|dishwasher/i.test(cab.name)) {
    cab.appliance = 'dishwasher';
  } else if (row === 'wall' && /аспират|абсорб|hood/i.test(cab.name)) {
    cab.appliance = 'hood';
  } else if (row === 'tall' && (/микровълн/i.test(cab.name) || (/фурн/i.test(cab.name) && /мв|микр/i.test(cab.name)))) {
    cab.appliance = 'oven_microwave';
  } else if (row === 'tall' && /хладил/i.test(cab.name)) {
    cab.appliance = 'fridge';
  } else if ((row === 'base' || row === 'tall') && /фурн/i.test(cab.name)) {
    cab.appliance = 'oven';
  } else if (row === 'base' && /котлон/i.test(cab.name)) {
    cab.appliance = 'cooktop';
  } else {
    cab.appliance = 'none';
  }

  if (mod.hasCooktop !== undefined && !isNonKitchenMod) cab.hasCooktop = Boolean(mod.hasCooktop);
  else if (!isNonKitchenMod && cab.type === 'base' && (cab.appliance === 'cooktop' || cab.appliance === 'oven' || /котлон/i.test(cab.name))) cab.hasCooktop = true;
  if (cab.hasCooktop && !isNonKitchenMod && cab.type === 'base' && cab.appliance === 'none') cab.appliance = 'cooktop';
  if (mod.applianceColor && ['white', 'black', 'inox'].includes(String(mod.applianceColor).toLowerCase())) {
    cab.applianceColor = String(mod.applianceColor).toLowerCase();
  }

  // Стандартна ширина за съдомиялна (450 или 600 мм) и колони (600 мм)
  if (cab.type === 'base' && cab.appliance === 'dishwasher') {
    cab.width = w <= 500 ? 450 : 600;
    cab.doors = 1;
    cab.drawers = 0;
    cab.shelves = 0;
  }
  // Колона за вграден хладилник (tall_fridge, 600 мм): ВИНАГИ 1 горна + 1 долна врата (doors: 1, splitDoors: true) с по 1 дръжка отляво — НИКОГА двойни дръжки!
  if (cab.type === 'tall' && (cab.appliance === 'fridge' || rawTpl === 'tall_fridge' || rawTpl === 'fridge')) {
    cab.appliance = 'fridge';
    cab.splitDoors = true;
    cab.drawers = 0;
    cab.doorOpenType = 'hinged';
    if (cab.width <= 750) {
      cab.doors = 1;
      cab.doorHingeSide = 'right';
      cab.handleOrient = 'vertical';
      cab.handlePos = 'left';
    }
  }

  const isLockedFridge = cab.type === 'tall' && cab.appliance === 'fridge' && cab.width <= 750;
  if (mod.doors !== undefined && !(cab.type === 'base' && cab.appliance === 'dishwasher') && !isLockedFridge) {
    cab.doors = Math.max(0, Math.min(8, Math.floor(num(mod.doors, cab.doors))));
    if (!isNonKitchenMod && row === 'base' && cab.doors > 0 && mod.drawers === undefined) {
      cab.drawers = 0;
    }
  }
  if (mod.drawers !== undefined && !(cab.type === 'base' && cab.appliance === 'dishwasher') && !isLockedFridge) {
    cab.drawers = Math.max(0, Math.min(10, Math.floor(num(mod.drawers, cab.drawers))));
    if (!isNonKitchenMod && row === 'base' && cab.drawers > 0 && mod.doors === undefined) {
      cab.doors = 0;
      cab.shelves = 0;
    }
  } else if (!isNonKitchenMod && row === 'tall') {
    cab.drawers = 0;
  }
  if (mod.shelves !== undefined && !(cab.type === 'base' && cab.appliance === 'dishwasher')) {
    cab.shelves = Math.max(0, Math.min(14, Math.floor(num(mod.shelves, cab.shelves))));
  }

  // За долен шкаф за вградена фурна: ниша за фурна + 1 долно чекмедже (без врата пред фурната!)
  if (cab.type === 'base' && cab.appliance === 'oven') {
    cab.doors = 0;
    cab.drawers = Math.max(1, Math.min(1, cab.drawers || 1));
    cab.shelves = 0;
    cab.width = 600;
  }

  if (mod.doorStyle && ['overlay', 'half_overlay', 'inset'].includes(mod.doorStyle)) {
    cab.doorStyle = mod.doorStyle;
  } else {
    cab.doorStyle = doorStyleDefault;
  }

  // Поддръжка на смесени типове врати по модул: hinged | lift_single | lift_double (+ legacy lift | sliding)
  const rawOpenType = String(mod.doorOpenType || '').toLowerCase().trim();
  if (rawOpenType === 'lift_double') {
    cab.doorOpenType = 'lift';
    cab.liftMechanism = 'aventos_hf';
    cab.doors = 2;
  } else if (rawOpenType === 'lift_single') {
    cab.doorOpenType = 'lift';
    cab.liftMechanism = mod.liftMechanism === 'aventos_hk' ? 'aventos_hk' : 'gas';
    cab.doors = 1;
  } else if (['hinged', 'lift', 'sliding'].includes(rawOpenType)) {
    cab.doorOpenType = rawOpenType;
  }
  if (cab.doorOpenType === 'lift') {
    cab.liftMechanism = ['gas', 'aventos_hk', 'aventos_hf'].includes(mod.liftMechanism)
      ? mod.liftMechanism
      : (cab.liftMechanism || (cab.doors === 2 && !cab.isTopBridge ? 'aventos_hf' : 'gas'));
    if (cab.liftMechanism === 'aventos_hf') cab.doors = 2;
    else if (cab.doors < 1) cab.doors = 1;
  }
  if (mod.doorMaterialType === 'glass' || cab.type === 'glass_vitrine') {
    cab.doorMaterialType = 'glass';
    cab.glassHingeType = ['clamp', 'drill26', 'cristallo'].includes(mod.glassHingeType) ? mod.glassHingeType : 'cristallo';
  }

  if (mod.frontMatId) cab.frontMatId = resolveMaterialId(matIds.materials, mod.frontMatId, zoneDefaults.frontMatId, ['pdch', 'mdf', 'glass', 'slat']);
  if (mod.bodyMatId) {
    cab.bodyMatId = resolveMaterialId(matIds.materials, mod.bodyMatId, zoneDefaults.bodyMatId, ['pdch', 'mdf', 'slat']);
  } else if (mod.frontMatId && cab.frontMatId !== 'mat_glass_4' && cab.frontMatId !== 'mat_mirror_4') {
    cab.bodyMatId = resolveMaterialId(matIds.materials, mod.frontMatId, zoneDefaults.bodyMatId, ['pdch', 'mdf', 'slat']);
  }
  if (mod.backMatId) {
    cab.backMatId = resolveMaterialId(matIds.materials, mod.backMatId, cab.backMatId || defaults.backMatId, ['hdf', 'pdch', 'mdf']);
  }

  // Единен хоризонтален фладер за дървесни горни шкафове (за да тече шарка непрекъснато между вертикални и хоризонтални клапи!)
  if (row === 'wall' && zoneOpts.horizontalWoodUppers) {
    const fMat = (matIds.materials || []).find(m => m.id === cab.frontMatId);
    if (fMat && fMat.finish === 'wood') {
      cab.grainDir = 'width';
    }
  }

  // Посока на лицето (`facing`), вертикални зони (`verticalZones`) и декоративна лента на плъзгащи врати (`accentBand`)
  if (mod.facing && ['front', 'right', 'left'].includes(String(mod.facing).toLowerCase())) {
    cab.facing = String(mod.facing).toLowerCase();
    cab.rotY = cab.facing === 'right' ? 90 : (cab.facing === 'left' ? 270 : 0);
    // Ако AI в legacy `modules[]` е подал ширина по стената X (напр. 450–550) и дълбочина по Z (600) -> разменяме width <-> depth веднъж,
    // за да може при rotY=90/270 лицето да е по Z (600 мм) и колоната да стъпва точно на X-ширината (450–550 мм)!
    if ((cab.facing === 'right' || cab.facing === 'left') && !mod._alreadyFacingSwapped && cab.width < cab.depth) {
      const tmpW = cab.width;
      cab.width = cab.depth;
      cab.depth = tmpW;
    }
  }
  if (mod.roundedFrontCorners !== undefined) cab.roundedFrontCorners = Boolean(mod.roundedFrontCorners);
  if (Array.isArray(mod.verticalZones) && mod.verticalZones.length > 0) {
    cab.verticalZones = mod.verticalZones.map(z => {
      const kind = String(z.kind || 'open_shelves').toLowerCase().trim();
      const outZ = {
        kind,
        h: num(z.h, 0) > 0 ? Math.round(num(z.h, 0)) : undefined,
        heightRatio: num(z.heightRatio, 0) > 0 ? num(z.heightRatio, 0) : undefined,
        count: kind === 'drawers' ? Math.max(1, Math.min(6, Math.floor(num(z.count ?? z.drawers, 2)))) : undefined,
        shelfCount: kind === 'open_shelves' ? Math.max(1, Math.min(8, Math.floor(num(z.shelfCount ?? z.shelves, 3)))) : undefined,
        roundedFrontCorners: kind === 'open_shelves' ? (z.roundedFrontCorners !== false) : false,
        doors: (kind === 'cabinet' || kind === 'hinged_doors' || kind === 'antresol' || kind === 'sliding_doors' || kind === 'sliding')
          ? Math.max(1, Math.min(4, Math.floor(num(z.doors, (kind === 'antresol' || kind === 'sliding_doors' || kind === 'sliding') ? 2 : 1))))
          : 0,
        accentBand: (z.accentBand && typeof z.accentBand === 'object' && z.accentBand.enabled !== false)
          ? {
            enabled: true,
            orientation: z.accentBand.orientation === 'vertical' ? 'vertical' : 'horizontal',
            heightMm: Math.max(100, Math.min(600, Math.round(num(z.accentBand.heightMm, 220)))),
            posRatio: Math.max(0.22, Math.min(0.78, num(z.accentBand.posRatio, 0.5))),
            materialId: resolveMaterialId(matIds.materials, z.accentBand.materialId || z.accentBand.matId, cab.bodyMatId, ['pdch', 'mdf', 'glass'])
          }
          : undefined,
        doorMatId: z.doorMatId ? resolveMaterialId(matIds.materials, z.doorMatId, cab.frontMatId, ['pdch', 'mdf', 'glass']) : undefined,
        shelfMatId: z.shelfMatId ? resolveMaterialId(matIds.materials, z.shelfMatId, cab.frontMatId, ['pdch', 'mdf']) : undefined,
        handleMode: z.handleMode || z.handleStyle || '',
        hasLed: Boolean(z.hasLed)
      };
      return outZ;
    });
    cab.doors = 0;
    cab.drawers = 0;
    cab.shelves = 0;
  } else if (looksOpenShelfTower || cab.type === 'open_shelf_tower') {
    // ЗАБРАНА за плътна врата върху открита етажерка!
    // Ако AI е дал комбинирана етажерка (чекмеджета + отворени рафтове + 1 горен затворен шкаф), конвертираме чисто в 3-зонова колона!
    const rawDoors = Math.floor(num(mod.doors, 0));
    const rawDr = Math.floor(num(mod.drawers, 0));
    const rawSh = Math.max(2, Math.floor(num(mod.shelves, 3)));
    if (rawDoors >= 1 && rawDr > 0) {
      cab.verticalZones = [
        { kind: 'drawers', heightRatio: 0.24, count: rawDr, doorMatId: cab.frontMatId },
        { kind: 'open_shelves', heightRatio: 0.54, shelfCount: rawSh, roundedFrontCorners: true, shelfMatId: cab.frontMatId },
        { kind: 'cabinet', heightRatio: 0.22, doors: 1, doorMatId: cab.frontMatId, handleMode: 'none' }
      ];
      cab.doors = 0;
      cab.drawers = 0;
      cab.shelves = 0;
    } else {
      cab.type = 'open_shelf_tower';
      cab.doors = 0;
      if (cab.roundedFrontCorners === undefined) cab.roundedFrontCorners = true;
    }
  }
  if (mod.accentBand && typeof mod.accentBand === 'object' && mod.accentBand.enabled !== false) {
    const abMatRaw = mod.accentBand.materialId || mod.accentBand.matId || mod.accentBand.color || '';
    const resolvedAbMat = resolveMaterialId(
      matIds.materials,
      abMatRaw,
      resolveColorHint(abMatRaw, 'board', matIds.materials, cab.bodyMatId),
      ['pdch', 'mdf', 'glass']
    );
    cab.accentBand = {
      enabled: true,
      orientation: mod.accentBand.orientation === 'vertical' ? 'vertical' : 'horizontal',
      heightMm: Math.max(100, Math.min(600, Math.round(num(mod.accentBand.heightMm, 220)))),
      posRatio: Math.max(0.22, Math.min(0.78, num(mod.accentBand.posRatio, 0.5))),
      materialId: resolvedAbMat
    };
  }

  // Дръжки спрямо handleStyle: none_gola | minimal_edge | recessed / recessed_pull | standard
  const rawModHandleStyle = String(mod.handleStyle || '').toLowerCase().trim();
  const normHandleStyle = (rawModHandleStyle === 'recessed' || rawModHandleStyle === 'recessed_pull')
    ? 'recessed_pull'
    : (rawModHandleStyle === 'none' ? 'none_gola' : rawModHandleStyle);
  const hStyle = ['none_gola', 'minimal_edge', 'recessed_pull', 'standard'].includes(normHandleStyle)
    ? normHandleStyle
    : (zoneOpts.handleStyle || 'standard');
  cab.handleStyle = hStyle;
  if (isLockedFridge) {
    cab.handleOrient = 'vertical';
    cab.handlePos = 'left';
    cab.doorHingeSide = 'right';
  } else if (hStyle === 'recessed_pull' || mod.handleOrient === 'recessed' || mod.handleOrient === 'recessed_pull') {
    cab.handleStyle = 'recessed_pull';
    cab.handleOrient = 'recessed_pull';
  } else if (mod.handleOrient && ['auto', 'vertical', 'horizontal', 'minimal_edge', 'none'].includes(mod.handleOrient)) {
    cab.handleOrient = mod.handleOrient;
  } else if (hStyle === 'none_gola') {
    if (cab.type === 'tall' && cab.appliance === 'fridge') {
      cab.handleOrient = 'vertical';
      cab.handlePos = 'left';
    } else if (cab.type === 'base' && cab.appliance === 'dishwasher') {
      cab.handleOrient = 'minimal_edge';
      cab.handlePos = 'center';
    } else {
      cab.handleOrient = 'none';
    }
  } else if (hStyle === 'minimal_edge') {
    if (cab.type === 'tall' && cab.appliance === 'fridge') {
      cab.handleOrient = 'vertical';
      cab.handlePos = 'left';
    } else if (row === 'top_bridge') {
      cab.handleOrient = 'none';
    } else {
      cab.handleOrient = 'minimal_edge';
      cab.handlePos = 'center';
    }
  } else if (cab.type === 'tall' && cab.appliance === 'fridge') {
    cab.handleOrient = 'vertical';
    cab.handlePos = 'left';
  } else if (zoneOpts.handleOrient) {
    cab.handleOrient = zoneOpts.handleOrient;
  }

  if (!isLockedFridge) {
    if (mod.handlePos && ['auto', 'left', 'center', 'right'].includes(mod.handlePos)) {
      cab.handlePos = mod.handlePos;
    } else if (!cab.handlePos && zoneOpts.handlePos) {
      cab.handlePos = zoneOpts.handlePos;
    }
  }
  if (mod.handleFinish && ['gold', 'black', 'silver', 'wood'].includes(mod.handleFinish)) {
    cab.handleFinish = mod.handleFinish;
  } else if (zoneOpts.handleFinish) {
    cab.handleFinish = zoneOpts.handleFinish;
  }

  cab._aiRow = row;
  cab._aiWall = wall;
  cab._fixedWidth = (!isNonKitchenMod && (row === 'tall' || cab.appliance === 'dishwasher' || (cab.type === 'base' && cab.appliance === 'oven')))
    ? (mod.fixedWidth !== false)
    : !!mod.fixedWidth;
  cab._aiExplicitDoors = isNonKitchenMod || mod.doors !== undefined || mod.drawers !== undefined || rawOpenType === 'lift_double' || rawOpenType === 'lift_single';
  cab._aiExplicitOpenType = Boolean(rawOpenType);
  if (!isNonKitchenMod) normalizeCabinetDoors(cab);
  return cab;
}

/**
 * Валидира AI JSON, санитизира врати/ъгли/височини (0 колизии, 0 огромни врати, хармонични пропорции),
 * напасва точно долния и горния ред към зададените габарити (Стена А / Стена Б)
 * и връща готов пакет шкафове + настройки на стаята за директно зареждане в FixCut Studio.
 */
function resolveColorHint(hint, kind, materials, fallbackId) {
  const h = String(hint || '').toLowerCase().trim();
  if (!h || h === 'none') return fallbackId;
  const has = (id) => materials.some(m => m.id === id) ? id : fallbackId;

  if (kind === 'worktop') {
    if (/light.?oak|sonoma|светл.?дъб|сонома/i.test(h)) return has('mat_worktop_sonoma_38');
    if (/white|бял|мрамор|marble|quartz|кварц|светл/i.test(h)) return has('mat_worktop_white_38');
    if (/gray|grey|сив|бетон|concrete|камък|stone/i.test(h)) return has('mat_worktop_gray_38');
    if (/black|anthracite|черн|антрацит|тъмн/i.test(h)) return has('mat_worktop_anthracite_38');
    if (/oak|wood|дъб|дърв|орех|walnut/i.test(h)) return has('mat_worktop_38');
    return fallbackId;
  }
  if (kind === 'backsplash') {
    if (/light.?oak|sonoma|светл.?дъб|сонома/i.test(h)) return has('mat_backsplash_sonoma_18');
    if (/gray|grey|сив|мозайк|плочк|tile|mosaic|бетон/i.test(h)) return has('mat_backsplash_gray_18');
    if (/white|бял|мрамор|marble|светл/i.test(h)) return has('mat_backsplash_white_18');
    if (/black|anthracite|черн|антрацит|тъмн/i.test(h)) return has('mat_backsplash_anthracite_18');
    if (/oak|wood|дъб|дърв|орех/i.test(h)) return has('mat_backsplash_18');
    return fallbackId;
  }
  // Плоскости (корпус / вратички)
  if (/light.?oak|sonoma|светл.?дъб|сонома/i.test(h)) return has('mat_sonoma_18');
  if (/navy|dark.?blue|тъмно.?син|син|blue/i.test(h)) return /slate|petrol|петрол|сиво.?син/i.test(h) ? has('mat_slate_blue_18') : has('mat_navy_18');
  if (/sage|green|зел|салвия/i.test(h)) return has('mat_sage_18');
  if (/white|бял/i.test(h)) return /gloss|гланц/i.test(h) ? has('mat_white_gloss_18') : has('mat_white_18');
  if (/cashmere|кашмир/i.test(h)) return has('mat_cashmere_18');
  if (/beige|беж|пясъч/i.test(h)) return has('mat_beige_18');
  if (/anthracite|антрацит|dark.?gr/i.test(h)) return has('mat_anthracite_18');
  if (/black|черн/i.test(h)) return has('mat_black_18');
  if (/gray|grey|сив/i.test(h)) return has('mat_gray_18');
  if (/walnut|орех/i.test(h)) return has('mat_walnut_18');
  if (/wenge|венге/i.test(h)) return has('mat_wenge_18');
  if (/sonoma|сонома/i.test(h)) return has('mat_sonoma_18');
  if (/oak|wood|дъб|дърв/i.test(h)) return has('mat_oak_18');
  return fallbackId;
}

/**
 * DETERMINISTIC GEOMETRY SANITIZER (`sanitizeGeneratedLayout`):
 * Задължителен филтър след всяко AI генериране и след „Сравни с AI“, преди 3D рендера:
 * 1) Твърдо затворени врати (openProgress = 0, doorRotation = 0) и валидни завъртания (0/90/180/270).
 * 2) Забрана на врати върху open_shelves / niche зони.
 * 3) Нула колизии (AABB Snap по X и Y) + точно подравняване на антресоли върху модулите под тях!
 */
export function sanitizeGeneratedLayout(modules, roomDims = {}, opts = {}) {
  if (!Array.isArray(modules)) return [];
  const totalW = Math.max(600, Math.round(num(roomDims.width, 3200)));
  const totalH = Math.max(1200, Math.round(num(roomDims.height, 2600)));
  const isNonKitchen = Boolean(opts.isNonKitchen);

  const worldFootW = (c) => {
    const r = c.facing === 'right' ? 90 : (c.facing === 'left' ? 270 : (((num(c.rotY, 0) % 360) + 360) % 360));
    return (r === 90 || r === 270) ? Math.max(120, Math.round(num(c.depth, 560))) : Math.max(120, Math.round(num(c.width, 600)));
  };

  // 1) Нормализация на флагове, facing <-> rotY, твърдо затворени врати и защита на open_shelves/niche
  modules.forEach(c => {
    delete c.openProgress;
    delete c.doorRotation;
    if (c.facing === 'right') c.rotY = 90;
    else if (c.facing === 'left') c.rotY = 270;
    else if (c.facing === 'front') c.rotY = 0;
    else {
      const r = ((Math.round(num(c.rotY, 0) / 90) * 90) % 360 + 360) % 360;
      c.rotY = [0, 90, 180, 270].includes(r) ? r : 0;
    }

    if (Array.isArray(c.verticalZones) && c.verticalZones.length > 0) {
      c.verticalZones.forEach(z => {
        const k = String(z.kind || '').toLowerCase();
        if (k === 'open_shelves' || k === 'niche') {
          z.doors = 0;
        }
      });
      c.doors = 0;
      c.drawers = 0;
    }
    if (c.type === 'open_shelf_tower') {
      c.doors = 0;
    }
    // Никой модул не излиза над тавана
    const baseY = c.type === 'wall' ? num(c.mountY ?? c.y, 0) : num(c.y, 0);
    const leg = c.type === 'wall' || c.type === 'custom' ? 0 : num(c.legH, 0);
    if (baseY + leg + num(c.height, 720) > totalH + 1) {
      c.height = Math.max(180, Math.round(totalH - baseY - leg));
    }
  });

  if (!isNonKitchen) {
    return modules;
  }

  // 2) За не-кухненски мебели: AABB Snap по X за подовите колони (0 застъпвания!) и точен Snap по X/Y/W/D за антресолите!
  const isOverhead = (c) => Boolean(c.isTopBridge) || (c.type === 'wall' && num(c.mountY ?? c.y, 0) >= 1100);
  const isLayered = (c) => WALL_LAYERED_TYPES.has(c.type);
  const floorCols = modules.filter(c => !isOverhead(c) && !isLayered(c));
  const overheads = modules.filter(c => isOverhead(c) && !isLayered(c));

  if (floorCols.length > 0) {
    floorCols.sort((a, b) => num(a.x, 0) - num(b.x, 0));

    // НЕ ЦЕПИ 2-КРИЛЕН ПЛЪЗГАЩ ГАРДЕРОБ НА ДВА ШКАФА ПО 1000 ММ:
    // Ако два съседни фронтални плъзгащи гардероба (общо <= 2400 мм) са генерирани поотделно (напр. 1000+1000 с по 2 врати = 4 тесни врати),
    // обединяваме ги в ЕДИН плъзгащ гардероб с пълната ширина и 2 широки врати (~1000 мм всяка)!
    for (let i = 0; i < floorCols.length - 1; i++) {
      const a = floorCols[i];
      const b = floorCols[i + 1];
      const bothFrontSliding = a.doorOpenType === 'sliding' && b.doorOpenType === 'sliding' &&
        (a.rotY === 0 || !a.rotY) && (b.rotY === 0 || !b.rotY) &&
        Math.abs(num(a.height, 0) - num(b.height, 0)) <= 40 &&
        Math.abs(num(a.depth, 0) - num(b.depth, 0)) <= 40 &&
        (num(a.width, 0) + num(b.width, 0)) <= 2400;
      if (bothFrontSliding) {
        a.width = Math.round(num(a.width, 0) + num(b.width, 0));
        a.doors = 2;
        if (!a.accentBand?.enabled && b.accentBand?.enabled) a.accentBand = b.accentBand;
        if (b.handleStyle === 'recessed_pull' || b.handleStyle === 'recessed') {
          a.handleStyle = 'recessed_pull';
          a.handleOrient = 'recessed_pull';
        }
        const idxInMods = modules.indexOf(b);
        if (idxInMods >= 0) modules.splice(idxInMods, 1);
        floorCols.splice(i + 1, 1);
        i--;
      }
    }

    let curX = 0;
    floorCols.forEach(col => {
      col.x = Math.round(curX);
      col.y = 0;
      if (num(col.z, 0) < 0) col.z = 0;
      curX += worldFootW(col);
    });
  }

  // Антресоли / надстройки (`isTopBridge` / `row: "ceiling"`):
  // Всяка надстройка стъпва ПЛЪТНО върху модула/групата под нея (`y = mountY = base.y + base.legH + base.height`),
  // и се подравнява по точния X, W и D, БЕЗ да се забива в съседна пълновисока колона!
  if (overheads.length > 0 && floorCols.length > 0) {
    // Откриваме подовите колони, които имат свободно място отгоре (под тавана >= 220 мм)
    const lowerCandidates = floorCols.filter(fc => (num(fc.legH, 0) + num(fc.height, 0)) <= totalH - 200);
    const snapPool = lowerCandidates.length > 0 ? lowerCandidates : floorCols;

    overheads.sort((a, b) => num(a.x, 0) - num(b.x, 0));
    overheads.forEach((ov, idx) => {
      // Намираме най-добре съвпадащия базов модул по X-припокриване (или по индекс)
      const ovCenter = num(ov.x, 0) + worldFootW(ov) / 2;
      let anchor = snapPool.find(fc => ovCenter >= num(fc.x, 0) - 20 && ovCenter <= num(fc.x, 0) + worldFootW(fc) + 20)
        || snapPool[Math.min(idx, snapPool.length - 1)];
      if (!anchor) return;

      const anchorX = Math.round(num(anchor.x, 0));
      const anchorW = worldFootW(anchor);
      const anchorTopY = Math.round(num(anchor.y, 0) + num(anchor.legH, 0) + num(anchor.height, 0));
      const anchorD = (anchor.rotY === 90 || anchor.rotY === 270) ? num(anchor.width, 600) : num(anchor.depth, 600);

      // Ако има точно 1 антресол за този базов модул -> 100% точно съвпадение по X, W, D и Y!
      const siblingsForAnchor = overheads.filter(o => {
        const cX = num(o.x, 0) + worldFootW(o) / 2;
        return cX >= anchorX - 20 && cX <= anchorX + anchorW + 20;
      });
      if (siblingsForAnchor.length <= 1 || overheads.length === 1) {
        ov.x = anchorX;
        ov.width = anchorW;
        ov.depth = Math.round(anchorD);
      } else {
        // Няколко антресола над един и същи базов модул -> подреждаме ги плътно без застъпване в [anchorX, anchorX + anchorW]
        const sIdx = siblingsForAnchor.indexOf(ov);
        const segWidths = distributeSymmetrically(anchorW, siblingsForAnchor.length);
        const offsetBefore = segWidths.slice(0, Math.max(0, sIdx)).reduce((a, b) => a + b, 0);
        ov.x = anchorX + offsetBefore;
        ov.width = segWidths[Math.max(0, sIdx)];
        ov.depth = Math.round(anchorD);
      }
      ov.rotY = 0;
      ov.facing = 'front';
      ov.z = num(anchor.z, 0);
      ov.mountY = anchorTopY;
      ov.y = anchorTopY;
      const availH = Math.max(180, totalH - anchorTopY);
      ov.height = Math.min(Math.max(180, Math.round(num(ov.height, availH))), availH);
    });
  }

  // Финално закръгляне на ширини, за да не превишават totalW
  if (floorCols.length > 0) {
    const sumFloor = floorCols.reduce((a, c) => a + worldFootW(c), 0);
    if (sumFloor > totalW + 2) {
      const lastCol = floorCols[floorCols.length - 1];
      const excess = sumFloor - totalW;
      if (lastCol.rotY === 90 || lastCol.rotY === 270) {
        lastCol.depth = Math.max(200, Math.round(num(lastCol.depth, 560) - excess));
      } else {
        lastCol.width = Math.max(200, Math.round(num(lastCol.width, 600) - excess));
      }
    }
  }

  return modules;
}

/**
 * СТЪПКА 2 (DETERMINISTIC LAYOUT COMPILER):
 * Превръща структуриран AI `columnPlan` (колони отляво надясно с widthRatio, facing и verticalZones)
 * в точни, закръглени на 5/10 мм модули с идеално залепени X/Y/Z, нула колизии и твърдо затворени врати.
 */
export function compileColumnPlanToModules(rawData, params, state) {
  const plan = rawData?.columnPlan && typeof rawData.columnPlan === 'object' ? rawData.columnPlan : rawData;
  const cols = Array.isArray(plan?.columns) ? plan.columns.filter(c => c && typeof c === 'object') : [];
  if (!cols.length) {
    throw new Error('columnPlan не съдържа колони (columns[]).');
  }

  const lockDims = Boolean(params?.lockDimensions);
  const mats = state.materials || [];
  const totalW = (!lockDims && num(plan.totalWidthMm, 0) >= 600)
    ? Math.round(num(plan.totalWidthMm, 2450) / 5) * 5
    : Math.max(600, Math.round(num(params?.wallA, num(plan.totalWidthMm, 2450)) / 5) * 5);
  const totalH = (!lockDims && num(plan.totalHeightMm, 0) >= 1200)
    ? Math.round(num(plan.totalHeightMm, 2400) / 5) * 5
    : Math.max(1200, Math.round(num(params?.ceilingH, num(plan.totalHeightMm, 2400)) / 5) * 5);
  const totalD = (!lockDims && num(plan.totalDepthMm, 0) >= 280)
    ? Math.round(num(plan.totalDepthMm, 600) / 5) * 5
    : Math.max(280, Math.min(800, Math.round(num(params?.baseDepth, num(plan.totalDepthMm, 600)) / 5) * 5));

  const defaultBody = resolveMaterialId(mats, rawData?.lowerBodyMatId || rawData?.bodyMatId || plan.carcassMatId, 'mat_oak_18', ['pdch', 'mdf']);
  const defaultFront = resolveMaterialId(mats, rawData?.lowerFrontMatId || rawData?.frontMatId || plan.doorMatId, 'mat_white_18', ['pdch', 'mdf']);
  const defaultBack = state.settings.defaultBackMatId || 'mat_hdf_3';
  const defaultWorktop = state.settings.defaultWorktopMatId || 'mat_worktop_38';
  const defaultHandleFinish = ['gold', 'black', 'silver', 'wood'].includes(rawData?.handleFinish || plan.handleFinish)
    ? (rawData?.handleFinish || plan.handleFinish)
    : 'silver';

  // Нормализиране на widthRatio -> чисти ширини (кратни на 10 мм), сбор === totalW (0 мм отклонение!)
  const rawRatios = cols.map(c => Math.max(0.08, num(c.widthRatio, 1 / cols.length)));
  const ratioSum = rawRatios.reduce((a, b) => a + b, 0) || 1;
  let allocW = 0;
  const colWidths = rawRatios.map((r, i) => {
    if (i === cols.length - 1) return Math.max(240, Math.round(totalW - allocW));
    const w = Math.max(240, Math.round(((r / ratioSum) * totalW) / 10) * 10);
    allocW += w;
    return w;
  });

  const compiled = [];
  const legH = 60;
  let curX = 0;

  cols.forEach((col, colIdx) => {
    const colW = colWidths[colIdx];
    const facing = ['front', 'right', 'left'].includes(String(col.facing || 'front').toLowerCase())
      ? String(col.facing || 'front').toLowerCase()
      : 'front';
    const carcassMatId = resolveMaterialId(mats, col.carcassMatId || col.bodyMatId, defaultBody, ['pdch', 'mdf']);
    const zones = Array.isArray(col.zones) && col.zones.length
      ? col.zones
      : [{ kind: 'hinged_doors', heightRatio: 1, doors: colW > 800 ? 2 : 1, doorMatId: defaultFront }];

    // Нормализираме heightRatio на зоните
    const zRatios = zones.map(z => Math.max(0.1, num(z.heightRatio, 1 / zones.length)));
    const zRatioSum = zRatios.reduce((a, b) => a + b, 0) || 1;
    const normZones = zones.map((z, zi) => Object.assign({}, z, {
      kind: String(z.kind || 'open_shelves').toLowerCase().trim(),
      heightRatio: zRatios[zi] / zRatioSum
    }));

    // СЛУЧАЙ 1: Странично обърната колона (`facing: "right"` или `"left"`) — напр. 2 чекмеджета + 3 заоблени рафта + горен шкаф!
    if (facing === 'right' || facing === 'left') {
      const colFrontMat = resolveMaterialId(mats, normZones[0]?.doorMatId || normZones[0]?.shelfMatId, defaultFront, ['pdch', 'mdf']);
      const vZones = normZones.map(z => {
        const k = z.kind === 'antresol' || z.kind === 'hinged_doors' ? 'cabinet' : z.kind;
        return {
          kind: k,
          heightRatio: z.heightRatio,
          count: k === 'drawers' ? Math.max(1, Math.min(6, Math.floor(num(z.count ?? z.drawers, 2)))) : undefined,
          shelfCount: k === 'open_shelves' ? Math.max(1, Math.min(8, Math.floor(num(z.shelfCount ?? z.shelves, 3)))) : undefined,
          roundedFrontCorners: k === 'open_shelves' ? (z.roundedFrontCorners !== false) : false,
          doors: k === 'cabinet' ? Math.max(1, Math.min(2, Math.floor(num(z.doors, 1)))) : 0,
          doorMatId: resolveMaterialId(mats, z.doorMatId || z.shelfMatId, colFrontMat, ['pdch', 'mdf', 'glass']),
          shelfMatId: resolveMaterialId(mats, z.shelfMatId || z.doorMatId, colFrontMat, ['pdch', 'mdf']),
          handleMode: z.handleStyle === 'none' || z.handleMode === 'none' ? 'none' : (z.handleMode || z.handleStyle || 'auto'),
          hasLed: Boolean(z.hasLed)
        };
      });

      compiled.push({
        id: uid('cab'),
        name: col.name || `Странична колона #${colIdx + 1}`,
        type: 'wardrobe',
        facing,
        rotY: facing === 'right' ? 90 : 270,
        // При rotY=90/270: локалната ширина (width) е дълбочината по Z (totalD), а локалната дълбочина (depth) е ширината по X (colW)!
        width: totalD,
        height: Math.max(400, totalH - legH),
        depth: colW,
        legH,
        mountY: 0,
        x: curX,
        y: 0,
        z: 0,
        hasPlinth: true,
        hasWorktop: false,
        worktopOverhang: 0,
        topConstruction: 'full',
        shelves: 0,
        dividers: 0,
        doors: 0,
        drawers: 0,
        doorStyle: 'overlay',
        doorOpenType: 'hinged',
        drawerBoxType: 'pdch',
        hasBack: true,
        hasRail: false,
        cabQty: 1,
        bodyMatId: carcassMatId,
        frontMatId: colFrontMat,
        backMatId: defaultBack,
        worktopMatId: defaultWorktop,
        handleFinish: defaultHandleFinish,
        handleOrient: 'auto',
        verticalZones: vZones,
        freeParts: []
      });
      curX += colW;
      return;
    }

    // СЛУЧАЙ 2: Фронтална колона с основна секция (sliding_doors / hinged_doors) + антресол отгоре!
    const topZone = normZones[normZones.length - 1];
    const hasTopAntresol = normZones.length === 2 && topZone.kind === 'antresol';
    if (hasTopAntresol) {
      const mainZ = normZones[0];
      const antresolH = Math.max(280, Math.min(700, Math.round((totalH * topZone.heightRatio) / 10) * 10));
      const splitY = totalH - antresolH;
      const baseCabH = Math.max(800, splitY - legH);
      const isSlidingMain = mainZ.kind === 'sliding_doors';
      const mainDoorMat = resolveMaterialId(mats, mainZ.doorMatId, defaultFront, ['pdch', 'mdf', 'glass']);
      const mainHandleStyle = String(mainZ.handleStyle || (isSlidingMain ? 'recessed_pull' : 'standard')).toLowerCase();
      const abRaw = mainZ.accentBand && typeof mainZ.accentBand === 'object' ? mainZ.accentBand : null;
      const accentBand = abRaw && abRaw.enabled ? {
        enabled: true,
        orientation: abRaw.orientation === 'vertical' ? 'vertical' : 'horizontal',
        heightMm: Math.max(100, Math.min(600, Math.round(num(abRaw.heightMm, 220)))),
        posRatio: Math.max(0.22, Math.min(0.78, num(abRaw.posRatio, 0.5))),
        materialId: resolveMaterialId(mats, abRaw.materialId, carcassMatId, ['pdch', 'mdf', 'glass'])
      } : null;

      compiled.push({
        id: uid('cab'),
        name: col.name || (isSlidingMain ? `Плъзгащ гардероб #${colIdx + 1}` : `Гардероб #${colIdx + 1}`),
        type: 'wardrobe',
        facing: 'front',
        rotY: 0,
        width: colW,
        height: baseCabH,
        depth: totalD,
        legH,
        mountY: 0,
        x: curX,
        y: 0,
        z: 0,
        hasPlinth: true,
        hasWorktop: false,
        worktopOverhang: 0,
        topConstruction: 'full',
        shelves: Math.max(2, Math.floor(num(mainZ.shelfCount ?? mainZ.shelves, 4))),
        dividers: Math.max(1, Math.min(3, Math.floor(num(mainZ.doors, 2)) - 1)),
        doors: Math.max(1, Math.min(4, Math.floor(num(mainZ.doors, 2)))),
        doorOpenType: isSlidingMain ? 'sliding' : 'hinged',
        doorStyle: 'overlay',
        drawers: 0,
        drawerBoxType: 'pdch',
        hasBack: true,
        hasRail: true,
        cabQty: 1,
        bodyMatId: carcassMatId,
        frontMatId: mainDoorMat,
        backMatId: defaultBack,
        worktopMatId: defaultWorktop,
        handleStyle: mainHandleStyle === 'none' ? 'none_gola' : mainHandleStyle,
        handleOrient: mainHandleStyle === 'none' ? 'none' : (mainHandleStyle === 'recessed_pull' ? 'recessed_pull' : 'auto'),
        handleLength: mainHandleStyle === 'long_vertical' ? 'long' : 'standard',
        handleFinish: defaultHandleFinish,
        accentBand,
        freeParts: []
      });

      const antDoorMat = resolveMaterialId(mats, topZone.doorMatId, mainDoorMat, ['pdch', 'mdf', 'glass']);
      const antDoors = Math.max(1, Math.min(4, Math.floor(num(topZone.doors, 2))));
      const antHandleStyle = String(topZone.handleStyle || 'none').toLowerCase();
      compiled.push({
        id: uid('cab'),
        name: topZone.name || `Антресол над ${col.name || 'гардероба'}`,
        type: 'wall',
        isTopBridge: true,
        facing: 'front',
        rotY: 0,
        width: colW,
        height: antresolH,
        depth: totalD,
        legH: 0,
        mountY: splitY,
        x: curX,
        y: splitY,
        z: 0,
        hasPlinth: false,
        hasWorktop: false,
        worktopOverhang: 0,
        topConstruction: 'full',
        shelves: 0,
        dividers: antDoors > 1 ? 1 : 0,
        doors: antDoors,
        doorOpenType: topZone.doorOpenType === 'lift' ? 'lift' : 'hinged',
        doorStyle: 'overlay',
        drawers: 0,
        drawerBoxType: 'pdch',
        hasBack: true,
        hasRail: false,
        cabQty: 1,
        bodyMatId: carcassMatId,
        frontMatId: antDoorMat,
        backMatId: defaultBack,
        worktopMatId: defaultWorktop,
        handleStyle: antHandleStyle === 'none' ? 'none_gola' : 'standard',
        handleOrient: antHandleStyle === 'none' ? 'none' : 'auto',
        handleFinish: defaultHandleFinish,
        freeParts: []
      });

      curX += colW;
      return;
    }

    // СЛУЧАЙ 3: Единична фронтална колона (плъзгащ / отваряем гардероб) или фронтална многозонова колона
    if (normZones.length === 1 && (normZones[0].kind === 'sliding_doors' || normZones[0].kind === 'hinged_doors')) {
      const z0 = normZones[0];
      const isSl = z0.kind === 'sliding_doors';
      const dMat = resolveMaterialId(mats, z0.doorMatId, defaultFront, ['pdch', 'mdf', 'glass']);
      const hSt = String(z0.handleStyle || (isSl ? 'recessed_pull' : 'standard')).toLowerCase();
      const ab = z0.accentBand?.enabled ? {
        enabled: true,
        orientation: z0.accentBand.orientation === 'vertical' ? 'vertical' : 'horizontal',
        heightMm: Math.max(100, Math.min(600, Math.round(num(z0.accentBand.heightMm, 220)))),
        posRatio: Math.max(0.22, Math.min(0.78, num(z0.accentBand.posRatio, 0.5))),
        materialId: resolveMaterialId(mats, z0.accentBand.materialId, carcassMatId, ['pdch', 'mdf', 'glass'])
      } : null;
      compiled.push({
        id: uid('cab'),
        name: col.name || `Гардероб #${colIdx + 1}`,
        type: 'wardrobe',
        facing: 'front',
        rotY: 0,
        width: colW,
        height: Math.max(400, totalH - legH),
        depth: totalD,
        legH,
        mountY: 0,
        x: curX,
        y: 0,
        z: 0,
        hasPlinth: true,
        hasWorktop: false,
        worktopOverhang: 0,
        topConstruction: 'full',
        shelves: Math.max(2, Math.floor(num(z0.shelfCount ?? z0.shelves, 4))),
        dividers: Math.max(0, Math.min(3, Math.floor(num(z0.doors, 2)) - 1)),
        doors: Math.max(1, Math.min(4, Math.floor(num(z0.doors, 2)))),
        doorOpenType: isSl ? 'sliding' : 'hinged',
        doorStyle: 'overlay',
        drawers: 0,
        drawerBoxType: 'pdch',
        hasBack: true,
        hasRail: true,
        cabQty: 1,
        bodyMatId: carcassMatId,
        frontMatId: dMat,
        backMatId: defaultBack,
        worktopMatId: defaultWorktop,
        handleStyle: hSt === 'none' ? 'none_gola' : hSt,
        handleOrient: hSt === 'none' ? 'none' : (hSt === 'recessed_pull' ? 'recessed_pull' : 'auto'),
        handleLength: hSt === 'long_vertical' ? 'long' : 'standard',
        handleFinish: defaultHandleFinish,
        accentBand: ab,
        freeParts: []
      });
    } else {
      const colFrontMat = resolveMaterialId(mats, normZones[0]?.doorMatId || normZones[0]?.shelfMatId, defaultFront, ['pdch', 'mdf']);
      const vZones = normZones.map(z => {
        const k = z.kind === 'antresol' || z.kind === 'hinged_doors' ? 'cabinet' : z.kind;
        return {
          kind: k,
          heightRatio: z.heightRatio,
          count: k === 'drawers' ? Math.max(1, Math.min(6, Math.floor(num(z.count ?? z.drawers, 2)))) : undefined,
          shelfCount: k === 'open_shelves' ? Math.max(1, Math.min(8, Math.floor(num(z.shelfCount ?? z.shelves, 3)))) : undefined,
          roundedFrontCorners: k === 'open_shelves' ? Boolean(z.roundedFrontCorners) : false,
          doors: k === 'cabinet' ? Math.max(1, Math.min(3, Math.floor(num(z.doors, 1)))) : 0,
          doorMatId: resolveMaterialId(mats, z.doorMatId || z.shelfMatId, colFrontMat, ['pdch', 'mdf', 'glass']),
          shelfMatId: resolveMaterialId(mats, z.shelfMatId || z.doorMatId, colFrontMat, ['pdch', 'mdf']),
          handleMode: z.handleStyle === 'none' || z.handleMode === 'none' ? 'none' : (z.handleMode || z.handleStyle || 'auto'),
          hasLed: Boolean(z.hasLed)
        };
      });
      compiled.push({
        id: uid('cab'),
        name: col.name || `Комбинирана колона #${colIdx + 1}`,
        type: 'wardrobe',
        facing: 'front',
        rotY: 0,
        width: colW,
        height: Math.max(400, totalH - legH),
        depth: totalD,
        legH,
        mountY: 0,
        x: curX,
        y: 0,
        z: 0,
        hasPlinth: true,
        hasWorktop: false,
        worktopOverhang: 0,
        topConstruction: 'full',
        shelves: 0,
        dividers: 0,
        doors: 0,
        drawers: 0,
        doorStyle: 'overlay',
        doorOpenType: 'hinged',
        drawerBoxType: 'pdch',
        hasBack: true,
        hasRail: false,
        cabQty: 1,
        bodyMatId: carcassMatId,
        frontMatId: colFrontMat,
        backMatId: defaultBack,
        worktopMatId: defaultWorktop,
        handleFinish: defaultHandleFinish,
        handleOrient: 'auto',
        verticalZones: vZones,
        freeParts: []
      });
    }

    curX += colW;
  });

  const sanitized = sanitizeGeneratedLayout(compiled, { width: totalW, height: totalH, depth: totalD }, { isNonKitchen: true });
  const cat = String(rawData?.detectedCategory || 'wardrobe').toLowerCase();
  const roomNames = { wardrobe: 'Гардероб (AI)', tv_living: 'ТВ секция (AI)', hallway: 'Антре (AI)', dresser: 'Скрин / Комод (AI)' };

  return {
    projectName: String(rawData?.projectName || 'Гардероб по снимка (AI)').trim(),
    summary: String(rawData?.summary || `Компилирани ${sanitized.length} модула от columnPlan (${totalW}×${totalH}×${totalD} мм).`).trim(),
    isNonKitchen: true,
    detectedCategory: cat,
    detectedDimensionsMm: { width: totalW, height: totalH, depth: totalD },
    contradictionWarning: '',
    roomPatch: {
      name: roomNames[cat] || 'Мебел (AI)',
      width: totalW,
      height: totalH,
      depth: Math.max(2400, totalD + 1800),
      handleFinish: defaultHandleFinish,
      handleStyle: 'standard',
      frontAlignment: 'overhang',
      nicheLining: { enabled: false, matId: 'mat_backsplash_18', frameThick: 36, wrapRight: false },
      worktop: { enabled: false, autoSize: false, matId: defaultWorktop },
      backsplash: { enabled: false, sameAsWorktop: false, matId: 'mat_backsplash_gray_18' }
    },
    cabinets: sanitized,
    adjustmentsLog: [`columnPlan компилиран детерминистично (${colWidths.join(' + ')} = ${totalW} мм, 0 колизии)`]
  };
}

export function parseAndFitAiKitchen(rawInput, params, state, visualBlueprint = '') {
  const data = typeof rawInput === 'string' ? extractJsonFromAiResponse(rawInput) : rawInput;
  if (!data || typeof data !== 'object') {
    throw new Error('JSON структурата трябва да е обект { ... }.');
  }

  // СТЪПКА 2 (2-стъпков AI pipeline): Ако AI е върнал структуриран `columnPlan` -> компилираме го детерминистично!
  if (data.columnPlan && Array.isArray(data.columnPlan.columns) && data.columnPlan.columns.length > 0) {
    return compileColumnPlanToModules(data, params, state);
  }
  const va = (data.visualAnalysis && typeof data.visualAnalysis === 'object') ? data.visualAnalysis : null;
  let rawMods = Array.isArray(data.modules) ? data.modules.map(m => Object.assign({}, m)) : (Array.isArray(data.cabinets) ? data.cabinets.map(m => Object.assign({}, m)) : []);

  // Автоматично четене на мерните единици от чертежа (cm/m/mm/inch/ft -> мм)
  const detDimsRaw = (data.detectedDimensions && typeof data.detectedDimensions === 'object') ? data.detectedDimensions : null;
  const sourceUnit = String(detDimsRaw?.sourceUnit || detDimsRaw?.unit || data.unit || 'mm').toLowerCase().trim();
  const detectedTotalW = detDimsRaw?.totalWidth ? convertDimensionToMm(detDimsRaw.totalWidth, sourceUnit) : 0;
  const detectedTotalH = detDimsRaw?.totalHeight ? convertDimensionToMm(detDimsRaw.totalHeight, sourceUnit) : 0;
  const detectedTotalD = detDimsRaw?.totalDepth ? convertDimensionToMm(detDimsRaw.totalDepth, sourceUnit) : 0;
  const lockDimensions = Boolean(params.lockDimensions);

  // Определяне дали това е Кухня или Универсална мебел (гардероб, ТВ секция, ламели, овална мебел, тоалетка, бюро, скрин, антре)
  const requestedLayout = String(params.layout || 'auto').toLowerCase().trim();
  const detCategoryRaw = String(data.detectedCategory || '').toLowerCase().trim();
  const detLayoutRaw = String(va?.detectedLayout || data.layout || '').toLowerCase().trim();
  const hasNonKitchenTpl = rawMods.some(m => NON_KITCHEN_TEMPLATES.has(String(m.template || m.type || '').toLowerCase().trim()));
  const hasKitchenAppliance = rawMods.some(m => ['cooktop', 'hob', 'sink', 'dishwasher', 'oven', 'oven_microwave', 'fridge', 'hood'].includes(String(m.appliance || '').toLowerCase().trim()));

  let isNonKitchen = false;
  if (requestedLayout !== 'auto' && !isKitchenLayout(requestedLayout) && Object.prototype.hasOwnProperty.call(FURNITURE_LAYOUTS, requestedLayout)) {
    isNonKitchen = true;
  } else if (detCategoryRaw && detCategoryRaw !== 'kitchen') {
    isNonKitchen = true;
  } else if (detLayoutRaw && !isKitchenLayout(detLayoutRaw) && Object.prototype.hasOwnProperty.call(FURNITURE_LAYOUTS, detLayoutRaw)) {
    isNonKitchen = true;
  } else if (hasNonKitchenTpl && !hasKitchenAppliance) {
    isNonKitchen = true;
  }

  // === УНИВЕРСАЛЕН ПЪТ ЗА НЕ-КУХНЕНСКИ МЕБЕЛИ (Гардероби, ТВ секции с ламели/овали, Тоалетки, Бюра, Скринове, Антре) ===
  if (isNonKitchen) {
    if (!rawMods.length) {
      throw new Error('В JSON-а липсва списък "modules" с поне 1 мебелен елемент.');
    }

    const effWallA = (!lockDimensions && detectedTotalW >= 600 && detectedTotalW <= 12000)
      ? detectedTotalW
      : Math.max(600, Math.round(num(params.wallA, detectedTotalW || 3200)));
    const effCeilingH = (!lockDimensions && detectedTotalH >= 1200 && detectedTotalH <= 4200)
      ? Math.max(2000, detectedTotalH)
      : Math.max(1200, Math.round(num(params.ceilingH, 2600)));
    const effDepth = (!lockDimensions && detectedTotalD >= 250 && detectedTotalD <= 900)
      ? detectedTotalD
      : Math.max(250, Math.min(800, Math.round(num(params.baseDepth, 500))));

    const mats = state.materials || [];
    const baseFront = resolveMaterialId(mats, data.lowerFrontMatId || data.frontMatId || data.tallFrontMatId, state.settings.defaultFrontMatId, ['pdch', 'mdf', 'slat']);
    const baseBody = resolveMaterialId(mats, data.lowerBodyMatId || data.bodyMatId || baseFront, baseFront, ['pdch', 'mdf', 'slat']);
    const defaults = {
      bodyMatId: baseBody,
      frontMatId: baseFront,
      backMatId: state.settings.defaultBackMatId,
      worktopMatId: state.settings.defaultWorktopMatId
    };
    const doorStyleDefault = ['overlay', 'half_overlay', 'inset'].includes(data.doorStyle) ? data.doorStyle : 'overlay';
    const rawHandleStyle = String(data.handleStyle || va?.handleStyle || 'standard').toLowerCase().trim();
    const handleStyle = ['none_gola', 'minimal_edge', 'standard'].includes(rawHandleStyle) ? rawHandleStyle : 'standard';
    const rawHandleFinish = String(data.handleFinish || va?.handleFinish || 'black').toLowerCase().trim();
    const handleFinish = ['black', 'gold', 'silver', 'wood'].includes(rawHandleFinish) ? rawHandleFinish : 'black';
    const handleLength = String(data.handleLength || va?.handleLength || 'standard') === 'long' ? 'long' : 'standard';

    const zoneOpts = {
      isNonKitchen: true,
      unitHint: sourceUnit,
      toCeiling: data.toCeiling !== false,
      lowerFrontMatId: baseFront,
      lowerBodyMatId: baseBody,
      upperFrontMatId: resolveMaterialId(mats, data.upperFrontMatId || baseFront, baseFront, ['pdch', 'mdf', 'slat']),
      upperBodyMatId: resolveMaterialId(mats, data.upperBodyMatId || baseBody, baseBody, ['pdch', 'mdf', 'slat']),
      tallFrontMatId: resolveMaterialId(mats, data.tallFrontMatId || baseFront, baseFront, ['pdch', 'mdf', 'slat']),
      tallBodyMatId: resolveMaterialId(mats, data.tallBodyMatId || baseBody, baseBody, ['pdch', 'mdf', 'slat']),
      topBridgeFrontMatId: resolveMaterialId(mats, data.topBridgeFrontMatId || baseFront, baseFront, ['pdch', 'mdf']),
      topBridgeBodyMatId: resolveMaterialId(mats, data.topBridgeBodyMatId || baseBody, baseBody, ['pdch', 'mdf']),
      handleStyle,
      handleLength,
      handleFinish
    };

    const builtAll = rawMods.map((m, i) => buildNativeCabinetFromAi(m, i + 1, defaults, effCeilingH, effDepth, 680, 1460, doorStyleDefault, { materials: mats }, zoneOpts));

    // Разделяме стоящи (подови) секции от окачени / слоести декоративни елементи (ламели, ТВ пано, огледало, плаващи кутии, антресоли)
    const floorMods = [];
    const layeredMods = [];
    const upperMods = [];
    const ceilingMods = [];

    builtAll.forEach(c => {
      if (c.isTopBridge || c._aiRow === 'top_bridge') {
        ceilingMods.push(c);
      } else if (WALL_LAYERED_TYPES.has(c.type)) {
        layeredMods.push(c);
      } else if (c.type === 'wall' || num(c.mountY, 0) >= 350) {
        upperMods.push(c);
      } else {
        floorMods.push(c);
      }
    });

    // Сливане на 2 съседни плъзгащи гардероба (напр. 1000+1000 мм с по 2 врати = 4 тесни врати) в ЕДИН 2-крилен плъзгащ гардероб (2000 мм, 2 широки врати)!
    for (let i = 0; i < floorMods.length - 1; i++) {
      const a = floorMods[i];
      const b = floorMods[i + 1];
      const bothFrontSliding = a.doorOpenType === 'sliding' && b.doorOpenType === 'sliding' &&
        (a.rotY === 0 || !a.rotY) && (b.rotY === 0 || !b.rotY) &&
        Math.abs(num(a.height, 0) - num(b.height, 0)) <= 40 &&
        Math.abs(num(a.depth, 0) - num(b.depth, 0)) <= 40 &&
        (num(a.width, 0) + num(b.width, 0)) <= 2400;
      if (bothFrontSliding) {
        a.width = Math.round(num(a.width, 0) + num(b.width, 0));
        a.doors = 2;
        if (!a.accentBand?.enabled && b.accentBand?.enabled) a.accentBand = b.accentBand;
        if (b.handleStyle === 'recessed_pull' || b.handleStyle === 'recessed') {
          a.handleStyle = 'recessed_pull';
          a.handleOrient = 'recessed_pull';
        }
        floorMods.splice(i + 1, 1);
        i--;
      }
    }

    const isSideFacingMod = (m) => m.facing === 'right' || m.facing === 'left' || m.rotY === 90 || m.rotY === 270;
    const getXSpan = (m) => Math.max(150, isSideFacingMod(m) ? num(m.depth, 540) : num(m.width, 600));
    const setXSpan = (m, val) => {
      if (isSideFacingMod(m)) m.depth = val;
      else m.width = val;
    };

    // ЗАЩИТА ПРИ ПРОТИВОРЕЧИВИ КОТИ: проверяваме дали сборът на основните секции се отклонява с > 15% от водещия габарит effWallA
    const adjustmentsLog = [];
    let contradictionWarning = '';
    const primaryLine = floorMods.length ? floorMods : (layeredMods.length ? layeredMods : upperMods);
    const rawPrimarySum = primaryLine.reduce((acc, m) => acc + getXSpan(m), 0);
    const ratioDiff = effWallA > 0 && rawPrimarySum > 0 ? Math.abs(rawPrimarySum - effWallA) / effWallA : 0;
    const blueprintSaysContradiction = /CONTRADICTION\s*:\s*(YES|ДА)/i.test(String(visualBlueprint || ''));

    if (detDimsRaw?.hasContradiction || blueprintSaysContradiction || (rawPrimarySum > 0 && (ratioDiff > 0.15 && (detDimsRaw || rawPrimarySum > effWallA * 1.15)))) {
      contradictionWarning = 'Засечени противоречиви коти на чертежа — размерите са нормализирани пропорционално в мм';
      adjustmentsLog.push(`⚠️ ${contradictionWarning} (суров сбор ${rawPrimarySum} мм → водещ габарит ${effWallA} мм)`);
    }

    // Пропорционално мащабиране на подовия ред до effWallA в чисти кратни на 5/10 мм (зачита facing: right/left!)
    const fitLineProportionally = (line, targetSpan, label) => {
      if (!line.length) return 1;
      const curSum = line.reduce((a, m) => a + getXSpan(m), 0) || targetSpan;
      const needsFit = Math.abs(curSum - targetSpan) > 25 || curSum > targetSpan || Boolean(contradictionWarning);
      if (!needsFit) {
        let curX = Math.max(0, Math.round((targetSpan - curSum) / 2 / 5) * 5);
        line.forEach(m => {
          const span = getXSpan(m);
          m.x = m._aiExplicitX !== undefined ? Math.min(Math.max(0, targetSpan - span), m._aiExplicitX) : curX;
          m.z = m._aiExplicitZ !== undefined ? m._aiExplicitZ : 0;
          m.y = 0;
          curX = m.x + span;
        });
        return 1;
      }
      const scale = targetSpan / curSum;
      let alloc = 0;
      let cursor = 0;
      line.forEach((m, idx) => {
        const w = (idx === line.length - 1)
          ? Math.max(200, Math.round(targetSpan - alloc))
          : Math.max(200, Math.round((getXSpan(m) * scale) / 10) * 10);
        setXSpan(m, w);
        m.x = cursor;
        m.y = 0;
        m.z = m._aiExplicitZ !== undefined ? m._aiExplicitZ : 0;
        alloc += w;
        cursor += w;
      });
      adjustmentsLog.push(`${label}: пропорционално напасване ${curSum} мм → ${targetSpan} мм (${line.map(m => getXSpan(m)).join('+')} мм)`);
      return scale;
    };

    const floorScale = floorMods.length ? fitLineProportionally(floorMods, effWallA, 'Основен ред') : 1;

    // Ако има ламелен панел (slat_panel) на задната стена + ТВ секция отпред, позиционираме чисто по слоеве без припокриване!
    const slatMods = layeredMods.filter(m => m.type === 'slat_panel');
    const otherLayered = layeredMods.filter(m => m.type !== 'slat_panel');

    if (slatMods.length) {
      let sCursor = 0;
      const slatSum = slatMods.reduce((a, m) => a + m.width, 0);
      const sScale = slatSum > effWallA ? (effWallA / slatSum) : (floorMods.length ? 1 : (effWallA / Math.max(1, slatSum)));
      slatMods.forEach((s, idx) => {
        if (sScale !== 1) {
          s.width = (idx === slatMods.length - 1 && !floorMods.length)
            ? Math.max(200, Math.round(effWallA - sCursor))
            : Math.max(200, Math.round((s.width * sScale) / 10) * 10);
        }
        s.x = s._aiExplicitX !== undefined ? Math.min(Math.max(0, effWallA - s.width), Math.round(s._aiExplicitX * floorScale / 10) * 10) : sCursor;
        s.y = num(s.mountY, 0);
        s.z = 0;
        sCursor = s.x + s.width;
      });
    }

    // Позициониране на ТВ пана, тоалетни огледала и плаващи кутии
    const consoleAnchor = floorMods.find(m => m.type === 'dresser' || m.type === 'vanity_unit' || m.type === 'desk_unit') || floorMods[0] || null;
    otherLayered.forEach((m, idx) => {
      if (m.width > effWallA) {
        m.width = Math.max(300, Math.round((effWallA * 0.65) / 10) * 10);
      } else if (contradictionWarning && floorScale > 0 && floorScale < 0.9) {
        m.width = Math.max(300, Math.round((m.width * floorScale) / 10) * 10);
      }
      if (m._aiExplicitX !== undefined) {
        const scaledX = contradictionWarning ? Math.round((m._aiExplicitX * floorScale) / 10) * 10 : m._aiExplicitX;
        m.x = Math.max(0, Math.min(effWallA - m.width, scaledX));
      } else if (consoleAnchor) {
        // Центрираме ТВ паното / огледалото чисто над конзолата / тоалетката
        const cx = consoleAnchor.x + (consoleAnchor.width - m.width) / 2;
        m.x = Math.max(0, Math.min(effWallA - m.width, Math.round(cx / 10) * 10));
      } else {
        m.x = Math.max(0, Math.round(((effWallA - m.width) / 2) / 10) * 10);
      }
      if (m.type === 'tv_back_panel') {
        const minMountY = consoleAnchor ? Math.round((consoleAnchor.legH || 0) + consoleAnchor.height + 120) : 650;
        m.mountY = Math.max(minMountY, num(m.mountY, minMountY));
        m.y = m.mountY;
        // Ако зад ТВ паното има ламелен панел, изнасяме ТВ паното чисто пред ламелите (Z = 38 мм)
        const behindSlat = slatMods.some(s => s.x < m.x + m.width && s.x + s.width > m.x);
        m.z = behindSlat ? 38 : 0;
      } else if (m.type === 'vanity_mirror') {
        const minMountY = consoleAnchor ? Math.round(consoleAnchor.height + 100) : 850;
        m.mountY = Math.max(minMountY, num(m.mountY, minMountY));
        m.y = m.mountY;
        m.z = 0;
      } else {
        m.mountY = Math.max(300, num(m.mountY, 1450 + idx * 420));
        m.y = m.mountY;
        m.z = 0;
      }
    });

    // Ако под ТВ/ламелите има подов шкаф, който се засича по X със заден ламелен панел (стигащ до пода), изнасяме шкафа на Z = 36 мм!
    floorMods.forEach(f => {
      const overlapsFloorSlat = slatMods.some(s => num(s.mountY, 0) < 200 && s.x < f.x + f.width && s.x + s.width > f.x);
      if (overlapsFloorSlat && num(f.z, 0) < 36) f.z = 36;
    });

    // Окачени горни шкафове и антресоли (ако има)
    if (upperMods.length) fitLineProportionally(upperMods, effWallA, 'Горен ред');
    upperMods.forEach(u => { u.y = u.mountY || 1460; });
    if (ceilingMods.length) {
      fitLineProportionally(ceilingMods, effWallA, 'Антресол');
      ceilingMods.forEach(c => {
        c.mountY = Math.max(1800, effCeilingH - c.height - 20);
        c.y = c.mountY;
      });
    }

    const finalNonKitchen = sanitizeGeneratedLayout(
      [...slatMods, ...floorMods, ...otherLayered, ...upperMods, ...ceilingMods],
      { width: effWallA, height: effCeilingH, depth: effDepth },
      { isNonKitchen: true }
    );
    finalNonKitchen.forEach(c => {
      delete c._aiRow;
      delete c._aiWall;
      delete c._fixedWidth;
      delete c._aiExplicitDoors;
      delete c._aiExplicitOpenType;
      delete c._aiExplicitX;
      delete c._aiExplicitZ;
    });

    const catRoomNameMap = {
      wardrobe: 'Гардероб (AI)',
      tv_living: 'ТВ секция (AI)',
      vanity: 'Тоалетка (AI)',
      desk: 'Бюро / Офис (AI)',
      dresser: 'Скрин / Комод (AI)',
      hallway: 'Антре (AI)'
    };
    const resolvedCat = detCategoryRaw || FURNITURE_LAYOUTS[requestedLayout]?.category || 'other';

    return {
      projectName: String(data.projectName || 'Мебел по снимка (AI)').trim(),
      summary: String(data.summary || `Конструирани ${finalNonKitchen.length} мебелни модула.`).trim(),
      isNonKitchen: true,
      detectedCategory: resolvedCat,
      detectedDimensionsMm: { width: effWallA, height: effCeilingH, depth: effDepth },
      contradictionWarning,
      roomPatch: {
        name: catRoomNameMap[resolvedCat] || 'Мебел (AI)',
        width: effWallA,
        height: effCeilingH,
        depth: Math.max(2400, effDepth + 1800),
        handleFinish,
        handleStyle,
        frontAlignment: 'overhang',
        nicheLining: { enabled: false, matId: 'mat_backsplash_18', frameThick: 36, wrapRight: false },
        worktop: { enabled: false, autoSize: false, matId: defaults.worktopMatId },
        backsplash: { enabled: false, sameAsWorktop: false, matId: 'mat_backsplash_gray_18' }
      },
      cabinets: finalNonKitchen,
      adjustmentsLog
    };
  }

  // === КУХНЕНСКИ ПЪТ (100% ЗАПАЗЕН ОТ v4.34) ===
  // Разпознаване на дълбоки горни антресолни шкафове (ако AI е написал row:"wall", но depth >= 450 до нормални <= 380 мм горни, или име "Антресол" / y >= 1950!)
  const hasShallowWallMod = rawMods.some(m => String(m.row || m.template || '').toLowerCase() === 'wall' && num(m.depth, 320) <= 380 && !m.isTopBridge && !/антресол|втори\s*ред|надстройка|портал|bridge|под\s*таван/i.test(String(m.name || '')));
  rawMods.forEach(m => {
    const r = String(m.row || m.template || '').toLowerCase().trim();
    if (r === 'top_bridge' || r === 'antresol' || r === 'bridge' || r === 'upper2' || r === 'top' || r === 'ceiling') {
      m.row = 'top_bridge';
      m.isTopBridge = true;
    } else if (r === 'wall') {
      const byName = /антресол|втори\s*ред|надстройка|портал|bridge|под\s*таван|изпъкнал/i.test(String(m.name || ''));
      const byDepth = hasShallowWallMod && num(m.depth, 320) >= 450;
      const byY = num(m.mountY ?? m.y, 0) >= 1950;
      if (byName || byDepth || byY) {
        m.row = 'top_bridge';
        m.isTopBridge = true;
      }
    }
  });

  // Автоматично разпознаване на конфигурацията при layout === 'auto' (или ако AI върне ясни крила)
  const explicitLayouts = ['straight', 'l_shape', 'u_shape', 'island', 'l_island'];
  const normW = (w) => {
    const s = String(w || 'A').toUpperCase().trim();
    if (s === 'B' || s === 'Б') return 'B';
    if (s === 'C' || s === 'В') return 'C';
    if (s === 'ISLAND' || s === 'ОСТРОВ' || s === 'I') return 'ISLAND';
    return 'A';
  };
  let layout = explicitLayouts.includes(params.layout) ? params.layout : 'auto';
  if (layout === 'auto') {
    const det = String(va?.detectedLayout || data.layout || '').toLowerCase().trim();
    if (explicitLayouts.includes(det)) {
      layout = det;
    } else {
      const hasBMod = rawMods.some(m => normW(m.wall) === 'B') || (va?.rightWallB?.present && va?.rightWallB?.type !== 'none');
      const hasCMod = rawMods.some(m => normW(m.wall) === 'C') || (va?.leftWallC?.present && va?.leftWallC?.type !== 'none');
      const hasIslMod = rawMods.some(m => normW(m.wall) === 'ISLAND');
      if (hasBMod && hasCMod) layout = 'u_shape';
      else if (hasBMod && hasIslMod) layout = 'l_island';
      else if (hasBMod) layout = 'l_shape';
      else if (hasIslMod) layout = 'island';
      else layout = 'straight';
    }
  }

  const hasBLayout = layout === 'l_shape' || layout === 'u_shape' || layout === 'l_island';
  const hasCLayout = layout === 'u_shape';
  const hasIslandLayout = layout === 'island' || layout === 'l_island';

  const wallA = (!lockDimensions && detectedTotalW >= 1000 && detectedTotalW <= 12000)
    ? detectedTotalW
    : Math.max(800, Math.round(num(params.wallA, 3200)));
  const wallB = hasBLayout ? Math.max(800, Math.round(num(params.wallB, 2400))) : 0;
  const wallC = hasCLayout ? Math.max(800, Math.round(num(params.wallC, 2400))) : 0;
  const islandLen = hasIslandLayout ? Math.max(800, Math.round(num(params.islandLen, 1800))) : 0;
  const islandDepth = hasIslandLayout ? Math.max(560, Math.min(1300, Math.round(num(params.islandDepth, 900)))) : 0;
  const islandAisle = hasIslandLayout ? Math.max(850, Math.min(2000, Math.round(num(params.islandAisle, 1100)))) : 0;
  const ceilingH = (!lockDimensions && detectedTotalH >= 1800 && detectedTotalH <= 4200)
    ? detectedTotalH
    : Math.max(1800, Math.round(num(params.ceilingH, 2600)));
  const baseDepth = Math.max(400, Math.min(700, Math.round(num(params.baseDepth, 560))));
  const mountY = 1460;

  let kitchenContradictionWarning = '';
  const kitchenPrimaryA = rawMods.filter(m => normW(m.wall) === 'A' && ['base', 'tall', 'tall_oven', 'tall_fridge', 'base_doors', 'base_sink', 'drawers', 'corner'].includes(String(m.row || m.template || '').toLowerCase().trim()));
  const kitchenRawSumA = kitchenPrimaryA.reduce((a, m) => a + convertDimensionToMm(m.width, sourceUnit), 0);
  if (detDimsRaw?.hasContradiction || (detDimsRaw && kitchenRawSumA > 0 && Math.abs(kitchenRawSumA - wallA) / wallA > 0.15)) {
    kitchenContradictionWarning = 'Засечени противоречиви коти на чертежа — размерите са нормализирани пропорционално в мм';
  }

  // Кръстосана проверка и корекция на rawMods спрямо visualAnalysis (елиминира халюцинации на Vision модела!)
  if (va) {
    // 1) Ако на задната стена А НЯМА горни шкафове -> изчистваме евентуално измислени горни шкафове на Стена А
    if (va.backWallA && (va.backWallA.type === 'base_only' || va.backWallA.upperCount === 0)) {
      rawMods = rawMods.filter(m => !(normW(m.wall) === 'A' && String(m.row || m.template || '').toLowerCase() === 'wall'));
    }

    // 2) Ако лявото крило В (leftWallC) е ИЗЦЯЛО високи колони:
    if (hasCLayout && va.leftWallC && va.leftWallC.present !== false && va.leftWallC.type === 'tall_columns') {
      // Ако AI погрешно е сложил високите колони на Стена А, местим ги на Стена В!
      if (va.backWallA?.type !== 'tall_columns') {
        rawMods.forEach(m => {
          const r = String(m.row || m.template || '').toLowerCase();
          if (normW(m.wall) === 'A' && (r === 'tall' || r === 'tall_oven' || r === 'tall_appliance')) {
            m.wall = 'C';
          }
        });
      }
      // Премахваме случайни долни/горни на Стена В и гарантираме високи колони на Стена В
      const existingTallC = rawMods.filter(m => normW(m.wall) === 'C' && ['tall', 'tall_oven', 'tall_appliance'].includes(String(m.row || m.template || '').toLowerCase()));
      rawMods = rawMods.filter(m => normW(m.wall) !== 'C');
      const wantedCount = Math.max(1, Math.min(6, Math.round(num(va.leftWallC.count, existingTallC.length || Math.round(wallC / 600)))));
      const splitFlag = va.leftWallC.splitDoors !== false;
      for (let i = 0; i < wantedCount; i++) {
        const src = existingTallC[i] || {};
        rawMods.push({
          wall: 'C',
          row: 'tall',
          template: 'tall_oven',
          name: src.name || `Висока колона ${i + 1}`,
          width: Math.round(wallC / wantedCount),
          doors: 1,
          drawers: 0,
          shelves: 4,
          splitDoors: splitFlag
        });
      }
    }

    // 3) Ако дясното крило Б (rightWallB) е ИЗЦЯЛО високи колони:
    if (hasBLayout && va.rightWallB && va.rightWallB.present !== false && va.rightWallB.type === 'tall_columns') {
      const existingTallB = rawMods.filter(m => normW(m.wall) === 'B' && ['tall', 'tall_oven', 'tall_appliance'].includes(String(m.row || m.template || '').toLowerCase()));
      rawMods = rawMods.filter(m => normW(m.wall) !== 'B');
      const wantedCount = Math.max(1, Math.min(6, Math.round(num(va.rightWallB.count, existingTallB.length || Math.round(wallB / 600)))));
      const splitFlag = va.rightWallB.splitDoors !== false;
      for (let i = 0; i < wantedCount; i++) {
        const src = existingTallB[i] || {};
        rawMods.push({
          wall: 'B',
          row: 'tall',
          template: 'tall_oven',
          name: src.name || `Висока колона ${i + 1}`,
          width: Math.round(wallB / wantedCount),
          doors: 1,
          drawers: 0,
          shelves: 4,
          splitDoors: splitFlag
        });
      }
    }

    // 4) Ако на Стена А липсват долни шкафове -> генерираме симетрични според visualAnalysis.backWallA
    const baseOnA = rawMods.filter(m => normW(m.wall) === 'A' && String(m.row || m.template || '').toLowerCase() !== 'wall');
    if (!baseOnA.length && va.backWallA?.present !== false) {
      const cnt = Math.max(2, Math.min(6, Math.round(num(va.backWallA?.baseCount, 3))));
      const midIdx = Math.floor(cnt / 2);
      for (let i = 0; i < cnt; i++) {
        const isSink = va.backWallA?.hasSink && i === midIdx;
        rawMods.push({
          wall: 'A',
          row: 'base',
          template: isSink ? 'base_sink' : 'base_doors',
          name: isSink ? 'Шкаф за мивка' : `Долен шкаф ${i + 1}`,
          width: 600,
          doors: 1,
          shelves: isSink ? 0 : 1,
          appliance: isSink ? 'sink' : ''
        });
      }
    } else if (va.backWallA?.hasSink && !baseOnA.some(m => m.appliance === 'sink' || m.template === 'base_sink' || /мивк/i.test(m.name || ''))) {
      const mid = baseOnA[Math.floor(baseOnA.length / 2)];
      if (mid) { mid.appliance = 'sink'; mid.template = 'base_sink'; }
    }

    // 5) Ако на Стена Б има горни шкафове по visualAnalysis, но липсват в modules -> генерираме симетрични горни шкафове
    if (hasBLayout && va.rightWallB?.type === 'base_and_upper') {
      const baseOnB = rawMods.filter(m => normW(m.wall) === 'B' && String(m.row || m.template || '').toLowerCase() !== 'wall');
      if (!baseOnB.length) {
        const cntB = Math.max(2, Math.min(5, Math.round(num(va.rightWallB.baseCount, 3))));
        const midB = Math.floor(cntB / 2);
        for (let i = 0; i < cntB; i++) {
          const isOv = va.rightWallB.hasOven && i === midB;
          rawMods.push({
            wall: 'B',
            row: 'base',
            template: isOv ? 'base_doors' : (i === 0 ? 'drawers' : 'base_doors'),
            name: isOv ? 'Шкаф вградена фурна' : (i === 0 ? 'Шкаф чекмеджета' : 'Долен шкаф'),
            width: 600,
            doors: isOv || i === 0 ? 0 : 1,
            drawers: isOv ? 1 : (i === 0 ? 3 : 0),
            shelves: isOv || i === 0 ? 0 : 1,
            appliance: isOv ? 'oven' : '',
            hasCooktop: isOv ? (va.rightWallB.hasCooktop !== false) : false,
            applianceColor: va.rightWallB.ovenColor || 'black',
            fixedWidth: isOv
          });
        }
      } else if (va.rightWallB.hasOven && !baseOnB.some(m => m.appliance === 'oven' || /фурн/i.test(m.name || ''))) {
        const mid = baseOnB[Math.floor(baseOnB.length / 2)];
        if (mid) {
          mid.appliance = 'oven';
          mid.doors = 0;
          mid.drawers = 1;
          mid.hasCooktop = va.rightWallB.hasCooktop !== false;
          mid.applianceColor = va.rightWallB.ovenColor || 'black';
          mid.fixedWidth = true;
        }
      }

      const upOnB = rawMods.filter(m => normW(m.wall) === 'B' && String(m.row || m.template || '').toLowerCase() === 'wall');
      if (!upOnB.length && num(va.rightWallB.upperCount, 0) > 0) {
        const uCnt = Math.max(1, Math.min(6, Math.round(num(va.rightWallB.upperCount, Math.round(wallB / 600)))));
        for (let i = 0; i < uCnt; i++) {
          rawMods.push({
            wall: 'B',
            row: 'wall',
            template: 'wall',
            name: `Горен шкаф ${i + 1}`,
            width: Math.round(wallB / uCnt),
            doors: 1,
            shelves: 2
          });
        }
      }
    }
  }

  if (!rawMods.length) {
    throw new Error('В JSON-а липсва списък "modules" с поне 1 шкаф.');
  }

  // ЗАБРАНА ЗА ДВЕ ФУРНИ: ако вече има вградена фурна във висока колона (tall), премахваме евентуална 2-ра дублирана фурна под котлоните в долния ред!
  const hasTallOven = rawMods.some(m => {
    const r = String(m.row || m.template || '').toLowerCase();
    const isTall = r === 'tall' || r === 'tall_oven' || r === 'tall_appliance';
    const app = String(m.appliance || '').toLowerCase();
    return isTall && (app === 'oven' || app === 'oven_microwave' || /фурн|микровълн/i.test(String(m.name || '')));
  });
  if (hasTallOven) {
    rawMods.forEach(m => {
      const r = String(m.row || m.template || '').toLowerCase();
      const isBase = r === 'base' || r === 'base_doors' || r === 'drawers';
      const app = String(m.appliance || '').toLowerCase();
      if (isBase && (app === 'oven' || (/фурн/i.test(String(m.name || '')) && !/мивк/i.test(String(m.name || ''))))) {
        m.appliance = 'hob';
        m.hasCooktop = true;
        if (m.doors === 0 && num(m.drawers, 0) <= 1) {
          m.doors = 1;
          m.drawers = 0;
        }
        if (/фурн/i.test(String(m.name || ''))) {
          m.name = 'Шкаф под котлони';
        }
      }
    });
  }

  // Проверяваме дали кухнята има 2-ри горен дълбок ред (антресол / портал наравно с колоните!) — вкл. от Стъпка 1 visualBlueprint!
  const blueprintSaysBridge = /(?:TOP_BRIDGE_ANTRESOL|CEILING_ANTRESOL_ROW)\s*:\s*(YES|ДА)/i.test(String(visualBlueprint || ''))
    || /Ниво\s*3[^.\n]*(?:\bДА\b|\bYES\b)/i.test(String(visualBlueprint || ''));
  const blueprintSaysNiche = /NICHE_LINING\s*:\s*(YES|ДА)/i.test(String(visualBlueprint || ''));
  const blueprintSaysCeil = /TO_CEILING\s*:\s*(YES|ДА)/i.test(String(visualBlueprint || ''));
  const hasTopBridge = blueprintSaysBridge || data.hasTopBridge === true || va?.hasTopBridge === true || rawMods.some(m => {
    const r = String(m.row || '').toLowerCase().trim();
    return r === 'top_bridge' || r === 'antresol' || r === 'bridge' || r === 'ceiling' || Boolean(m.isTopBridge);
  });
  const hasNicheLining = (data.hasNicheLining !== undefined)
    ? Boolean(data.hasNicheLining)
    : ((va?.hasNicheLining !== undefined) ? Boolean(va.hasNicheLining) : (blueprintSaysNiche || hasTopBridge));
  const tallDepthStd = Math.max(560, Math.min(620, baseDepth + 20));
  const rawBridgeH = Math.round(num(data.topBridgeHeight ?? va?.topBridgeHeight, 380));
  const topBridgeH = hasTopBridge ? Math.max(280, Math.min(520, rawBridgeH)) : 0;
  const nicheFrameThick = (hasTopBridge && hasNicheLining) ? 36 : 0;

  // ЗАБРАНА ЗА СЛИВАНЕ НА ДОЛНИ ШКАФОВЕ: масивът `modules` на Стена А ТРЯБВА да има ТОЧНО толкова долни модула, колкото е `lowerNicheCount` / `lowerNicheSequence`!
  if (va) {
    const seqRaw = Array.isArray(va.lowerNicheSequence) ? va.lowerNicheSequence.map(x => String(x || '').toLowerCase().trim()).filter(Boolean) : [];
    const expectedBaseCount = Math.max(seqRaw.length, Math.round(num(va.lowerNicheCount, 0)));
    if (expectedBaseCount >= 2 && expectedBaseCount <= 10) {
      const isBaseA = (m) => {
        if (normW(m.wall) !== 'A') return false;
        const r = String(m.row || m.template || '').toLowerCase().trim();
        return r === 'base' || r === 'base_doors' || r === 'base_sink' || r === 'drawers';
      };
      const curBaseA = rawMods.filter(isBaseA);
      if (curBaseA.length > 0 && curBaseA.length < expectedBaseCount) {
        const refSample = curBaseA[0] || {};
        const makeBaseFromSlot = (kind, slotIdx) => {
          const k = String(kind || 'door').toLowerCase();
          if (k === 'drawers' || k === 'drawer') {
            return { wall: 'A', row: 'base', template: 'drawers', name: `Долен шкаф чекмеджета ${slotIdx + 1}`, width: 550, doors: 0, drawers: 2, shelves: 0, appliance: 'none', frontMatId: refSample.frontMatId, bodyMatId: refSample.bodyMatId };
          }
          if (k === 'cooktop' || k === 'hob') {
            return { wall: 'A', row: 'base', template: 'base_doors', name: 'Шкаф котлон', width: 550, doors: 1, drawers: 0, shelves: 1, appliance: 'cooktop', hasCooktop: true, frontMatId: refSample.frontMatId, bodyMatId: refSample.bodyMatId };
          }
          if (k === 'sink') {
            return { wall: 'A', row: 'base', template: 'base_sink', name: 'Шкаф мивка', width: 550, doors: 1, drawers: 0, shelves: 0, appliance: 'sink', frontMatId: refSample.frontMatId, bodyMatId: refSample.bodyMatId };
          }
          if (k === 'dishwasher') {
            return { wall: 'A', row: 'base', template: 'base_doors', name: 'Съдомиялна 600', width: 600, doors: 1, drawers: 0, shelves: 0, appliance: 'dishwasher', fixedWidth: true, frontMatId: refSample.frontMatId, bodyMatId: refSample.bodyMatId };
          }
          return { wall: 'A', row: 'base', template: 'base_doors', name: `Долен шкаф ${slotIdx + 1}`, width: 550, doors: 1, drawers: 0, shelves: 1, appliance: 'none', frontMatId: refSample.frontMatId, bodyMatId: refSample.bodyMatId };
        };

        const sequence = seqRaw.length === expectedBaseCount
          ? seqRaw
          : [...seqRaw, ...Array(Math.max(0, expectedBaseCount - seqRaw.length)).fill('door')];
        const unused = [...curBaseA];
        const matchSlot = (kind) => {
          const k = String(kind || 'door').toLowerCase();
          const idx = unused.findIndex(m => {
            const app = String(m.appliance || '').toLowerCase();
            if (k === 'cooktop' || k === 'hob') return app === 'cooktop' || app === 'hob' || Boolean(m.hasCooktop);
            if (k === 'sink') return app === 'sink' || m.template === 'base_sink';
            if (k === 'dishwasher') return app === 'dishwasher';
            if (k === 'drawers' || k === 'drawer') return num(m.drawers, 0) > 0 && num(m.doors, 0) === 0;
            return (!app || app === 'none') && num(m.doors, 0) > 0;
          });
          if (idx >= 0) return unused.splice(idx, 1)[0];
          return null;
        };

        const rebuiltBaseA = sequence.map((kind, sIdx) => matchSlot(kind) || makeBaseFromSlot(kind, sIdx));
        // Подменяме долните шкафове на Стена А на точната им позиция (между колоните!)
        const firstBaseIdx = rawMods.findIndex(isBaseA);
        const withoutBaseA = rawMods.filter(m => !isBaseA(m));
        const insertAt = firstBaseIdx >= 0 ? Math.min(firstBaseIdx, withoutBaseA.length) : withoutBaseA.length;
        withoutBaseA.splice(insertAt, 0, ...rebuiltBaseA);
        rawMods = withoutBaseA;
      }
    }
  }

  // Ако visualAnalysis описва уреди в лява/дясна колона на Стена А (напр. фурна+микровълнова), гарантираме ги!
  if (va?.backWallA) {
    const tallOnA = rawMods.filter(m => normW(m.wall) === 'A' && ['tall', 'tall_oven', 'tall_appliance'].includes(String(m.row || m.template || '').toLowerCase()));
    const lApp = String(va.backWallA.leftTallAppliance || '').toLowerCase();
    const rApp = String(va.backWallA.rightTallAppliance || '').toLowerCase();
    if (tallOnA.length >= 1 && ['oven', 'oven_microwave', 'fridge'].includes(lApp) && !tallOnA[0].appliance) {
      tallOnA[0].appliance = lApp;
    }
    if (tallOnA.length >= 2 && ['oven', 'oven_microwave', 'fridge'].includes(rApp) && !tallOnA[tallOnA.length - 1].appliance) {
      tallOnA[tallOnA.length - 1].appliance = rApp;
    }
  }

  // Ако visualAnalysis показва горен антресол (hasTopBridge), но AI е пропуснал модулите "ceiling"/"top_bridge" -> генерираме ги автоматично!
  if (hasTopBridge && !rawMods.some(m => ['top_bridge', 'antresol', 'bridge', 'ceiling'].includes(String(m.row || '').toLowerCase()) || m.isTopBridge)) {
    const tbCount = Math.max(2, Math.min(5, Math.round(num(va?.topBridgeCount, 3))));
    for (let i = 0; i < tbCount; i++) {
      rawMods.push({
        wall: 'A',
        row: 'ceiling',
        template: 'wall',
        name: `Антресол ${i + 1}`,
        width: 900,
        doors: 1,
        doorOpenType: 'lift_single',
        handleOrient: 'none',
        isTopBridge: true
      });
    }
  }

  // Ако visualAnalysis ясно казва, че целият горен ред е с вдигащи хоризонтални врати, подсигуряваме го (без да газим "mixed"!)
  if (va?.upperDoorOpenType === 'lift' || va?.upperDoorOpenType === 'lift_double' || va?.upperDoorOpenType === 'lift_single') {
    rawMods.forEach(m => {
      if (String(m.row || m.template || '').toLowerCase() === 'wall' && !m.isTopBridge && !m.doorOpenType) {
        m.doorOpenType = va.upperDoorOpenType === 'lift_single' ? 'lift_single' : 'lift_double';
      }
    });
  }

  // Изчисляваме ЕДНАКВА хармонична височина за всички горни шкафове и дали стигат до тавана
  const toCeiling = hasTopBridge || blueprintSaysCeil || data.toCeiling === true || va?.toCeiling === true || rawMods.some(m => {
    const r = String(m.row || m.template || '').toLowerCase();
    return (r === 'tall' || r === 'tall_oven' || r === 'tall_appliance') && num(m.height, 0) >= ceilingH - 220;
  });
  const availUpperTotal = Math.max(420, ceilingH - mountY - 20);
  const maxWallH = hasTopBridge
    ? Math.max(440, Math.min(760, availUpperTotal - topBridgeH - nicheFrameThick))
    : Math.max(420, Math.min(1180, availUpperTotal));
  const rawWallHeights = rawMods
    .filter(m => String(m.row || m.template || '').toLowerCase() === 'wall' && !m.isTopBridge)
    .map(m => Math.round(num(m.height, 720)))
    .filter(h => h >= 360 && h <= maxWallH);
  const uniformWallH = hasTopBridge
    ? maxWallH
    : (toCeiling
      ? Math.max(720, maxWallH)
      : (rawWallHeights.length
        ? Math.max(420, Math.min(maxWallH, rawWallHeights.sort((a, b) => a - b)[Math.floor(rawWallHeights.length / 2)]))
        : Math.min(720, maxWallH)));
  const ceilingStartY = mountY + uniformWallH + nicheFrameThick;
  const finalTopBridgeH = hasTopBridge ? Math.max(260, ceilingH - ceilingStartY - 20) : 0;

  const mats = state.materials || [];
  // Резолв на цветовете по зони с подсилване от visualAnalysis (ако AI е върнал грешен ID по навик!)
  const hintLower = va?.backWallA?.lowerColor || va?.rightWallB?.lowerColor || '';
  const hintUpper = va?.rightWallB?.upperColor && va.rightWallB.upperColor !== 'none'
    ? va.rightWallB.upperColor
    : (va?.backWallA?.upperColor && va.backWallA.upperColor !== 'none' ? va.backWallA.upperColor : '');
  const hintTall = va?.leftWallC?.doorColor || va?.rightWallB?.doorColor || hintLower;
  const hintTallBody = va?.leftWallC?.bodyColor || hintTall;
  const hintTopBridge = va?.topBridgeColor || hintTall || hintLower;

  const baseFrontFallback = resolveMaterialId(
    mats,
    data.lowerFrontMatId || data.frontMatId,
    resolveColorHint(hintLower, 'board', mats, state.settings.defaultFrontMatId),
    ['pdch', 'mdf']
  );
  const baseBodyRaw = data.lowerBodyMatId || data.bodyMatId;
  const lowerBodyMatId = (baseBodyRaw && (data.lowerBodyMatId || baseBodyRaw !== 'mat_white_18'))
    ? resolveMaterialId(mats, baseBodyRaw, baseFrontFallback, ['pdch', 'mdf'])
    : baseFrontFallback;
  const upperFrontMatId = resolveMaterialId(
    mats,
    data.upperFrontMatId || (hintUpper ? resolveColorHint(hintUpper, 'board', mats, '') : data.frontMatId),
    resolveColorHint(hintUpper, 'board', mats, baseFrontFallback),
    ['pdch', 'mdf']
  );
  const upperBodyMatId = resolveMaterialId(mats, data.upperBodyMatId || upperFrontMatId, upperFrontMatId, ['pdch', 'mdf']);
  const tallFrontMatId = resolveMaterialId(
    mats,
    data.tallFrontMatId || (hintTall ? resolveColorHint(hintTall, 'board', mats, '') : baseFrontFallback),
    resolveColorHint(hintTall, 'board', mats, baseFrontFallback),
    ['pdch', 'mdf']
  );
  const tallBodyMatId = resolveMaterialId(
    mats,
    data.tallBodyMatId || (hintTallBody ? resolveColorHint(hintTallBody, 'board', mats, '') : tallFrontMatId),
    tallFrontMatId,
    ['pdch', 'mdf']
  );
  const topBridgeFrontMatId = resolveMaterialId(
    mats,
    data.topBridgeFrontMatId || (hintTopBridge ? resolveColorHint(hintTopBridge, 'board', mats, '') : tallFrontMatId),
    tallFrontMatId,
    ['pdch', 'mdf']
  );
  const topBridgeBodyMatId = resolveMaterialId(mats, data.topBridgeBodyMatId || topBridgeFrontMatId, topBridgeFrontMatId, ['pdch', 'mdf']);

  // Ако visualAnalysis ясно казва цвета на плота/гърба — избираме реален 4100 мм кухненски плот/термогръб (0 грешки при разкрой!)
  const wtHintId = va?.worktopColor ? resolveColorHint(va.worktopColor, 'worktop', mats, '') : '';
  const rawWtId = (wtHintId && (!data.worktopMatId || (data.worktopMatId === 'mat_worktop_38' && wtHintId !== 'mat_worktop_38')))
    ? wtHintId
    : data.worktopMatId;
  const bsHintId = va?.backsplashColor ? resolveColorHint(va.backsplashColor, 'backsplash', mats, '') : '';
  let rawBsId = (bsHintId && (!data.backsplashMatId || (data.backsplashMatId === 'mat_backsplash_18' && bsHintId !== 'mat_backsplash_18')))
    ? bsHintId
    : data.backsplashMatId;
  // Ако AI е подал обикновено 2800 мм ПДЧ за гръб (напр. mat_sonoma_18), автоматично го сменяме с 4100 мм термогръб (mat_backsplash_sonoma_18)!
  if (rawBsId === 'mat_sonoma_18') rawBsId = 'mat_backsplash_sonoma_18';
  else if (rawBsId === 'mat_oak_18' || rawBsId === 'mat_wotan_18') rawBsId = 'mat_backsplash_18';
  else if (rawBsId === 'mat_white_18' || rawBsId === 'mat_white_gloss_18') rawBsId = 'mat_backsplash_white_18';
  else if (rawBsId === 'mat_gray_18') rawBsId = 'mat_backsplash_gray_18';
  else if (rawBsId === 'mat_anthracite_18' || rawBsId === 'mat_black_18') rawBsId = 'mat_backsplash_anthracite_18';

  const defaults = {
    bodyMatId: lowerBodyMatId,
    frontMatId: baseFrontFallback,
    backMatId: state.settings.defaultBackMatId,
    worktopMatId: resolveMaterialId(mats, rawWtId, state.settings.defaultWorktopMatId, ['worktop', 'pdch', 'mdf'])
  };
  const backsplashMatId = resolveMaterialId(mats, rawBsId, 'mat_backsplash_gray_18', ['worktop', 'pdch', 'mdf']);

  // Резолв на декоративния материал за вътрешната ниша (избираме 4100 мм термогръб/дърво, за да няма преливане на лист при широки ниши!)
  let rawNicheId = data.nicheMatId || (va?.nicheColor ? resolveColorHint(va.nicheColor, 'backsplash', mats, '') : '');
  if (!rawNicheId) {
    rawNicheId = (backsplashMatId === 'mat_backsplash_sonoma_18') ? 'mat_backsplash_18' : (backsplashMatId || 'mat_backsplash_18');
  }
  if (rawNicheId === 'mat_oak_18' || rawNicheId === 'mat_wotan_18') rawNicheId = 'mat_backsplash_18';
  else if (rawNicheId === 'mat_sonoma_18') rawNicheId = 'mat_backsplash_sonoma_18';
  const nicheMatId = resolveMaterialId(mats, rawNicheId, 'mat_backsplash_18', ['worktop', 'pdch', 'mdf']);

  const doorStyleDefault = ['overlay', 'half_overlay', 'inset'].includes(data.doorStyle) ? data.doorStyle : 'overlay';

  const rawHandleOrient = data.handleOrient || va?.handleOrient || '';
  const rawHandlePos = data.handlePos || va?.handlePos || '';
  const rawHandleFinish = data.handleFinish || va?.handleFinish || 'silver';
  const rawHandleStyle = String(data.handleStyle || va?.handleStyle || '').toLowerCase().trim();
  const handleStyle = ['none_gola', 'minimal_edge', 'standard'].includes(rawHandleStyle)
    ? rawHandleStyle
    : (rawHandleOrient === 'none' ? 'none_gola' : 'standard');

  const upperHasLift = rawMods.some(m => {
    const r = String(m.row || m.template || '').toLowerCase();
    const ot = String(m.doorOpenType || '').toLowerCase();
    return r === 'wall' && !m.isTopBridge && (ot === 'lift' || ot === 'lift_single' || ot === 'lift_double');
  });

  const zoneOpts = {
    toCeiling,
    hasTopBridge,
    topBridgeH: finalTopBridgeH,
    ceilingStartY,
    tallDepth: tallDepthStd,
    horizontalWoodUppers: upperHasLift || va?.upperDoorOpenType === 'mixed',
    lowerFrontMatId: baseFrontFallback,
    lowerBodyMatId,
    upperFrontMatId,
    upperBodyMatId,
    topBridgeFrontMatId,
    topBridgeBodyMatId,
    tallFrontMatId,
    tallBodyMatId,
    handleStyle,
    handleOrient: ['auto', 'vertical', 'horizontal', 'minimal_edge', 'none'].includes(rawHandleOrient) ? rawHandleOrient : '',
    handlePos: ['auto', 'left', 'center', 'right'].includes(rawHandlePos) ? rawHandlePos : '',
    handleFinish: ['gold', 'black', 'silver'].includes(rawHandleFinish) ? rawHandleFinish : 'silver'
  };

  const upperDoorStyle = params.ignoreGlobalUpperDoorStyle ? 'auto' : (params.upperDoorStyle || 'auto');
  const builtAll = rawMods.map((m, i) => {
    const c = buildNativeCabinetFromAi(m, i + 1, defaults, ceilingH, baseDepth, uniformWallH, mountY, doorStyleDefault, { materials: mats }, zoneOpts);
    if (c._aiRow === 'wall' && c.type === 'wall' && c.doors > 0 && !params.ignoreGlobalUpperDoorStyle) {
      if (upperDoorStyle === 'vertical') {
        c.doorOpenType = 'hinged';
        c._aiExplicitOpenType = false;
        normalizeCabinetDoors(c);
      } else if (upperDoorStyle === 'horizontal') {
        c.doorOpenType = 'lift';
        if (!c.liftMechanism) c.liftMechanism = c.height >= 640 ? 'aventos_hf' : 'gas';
        c._aiExplicitOpenType = false;
        normalizeCabinetDoors(c);
      }
    }
    return c;
  });

  const adjustmentsLog = [];
  const finalCabinets = [];
  const wallBModsAll = builtAll.filter(m => m._aiWall === 'B');
  const wallCModsAll = builtAll.filter(m => m._aiWall === 'C');
  const wallBIsTallWing = hasBLayout && wallB > 0 && wallBModsAll.length > 0 && wallBModsAll.every(m => m._aiRow === 'tall' || m.type === 'tall');
  const wallCIsTallWing = hasCLayout && wallC > 0 && wallCModsAll.length > 0 && wallCModsAll.every(m => m._aiRow === 'tall' || m.type === 'tall');
  const tallDepthB = wallBIsTallWing ? Math.max(560, ...wallBModsAll.map(m => num(m.depth, baseDepth + 20))) : 0;
  const tallDepthC = wallCIsTallWing ? Math.max(560, ...wallCModsAll.map(m => num(m.depth, baseDepth + 20))) : 0;

  const hasWallBBase = hasBLayout && wallB > 0 && !wallBIsTallWing && wallBModsAll.some(m => m._aiRow === 'base' || m._aiRow === 'tall');
  const hasWallBUpper = hasBLayout && wallB > 0 && !wallBIsTallWing && wallBModsAll.some(m => m._aiRow === 'wall');
  const hasWallCBase = hasCLayout && wallC > 0 && !wallCIsTallWing && wallCModsAll.some(m => m._aiRow === 'base' || m._aiRow === 'tall');
  const hasWallCUpper = hasCLayout && wallC > 0 && !wallCIsTallWing && wallCModsAll.some(m => m._aiRow === 'wall');
  const islandRaw = builtAll.filter(m => m._aiWall === 'ISLAND');
  const hasIsland = (hasIslandLayout && islandLen > 0) || islandRaw.length > 0;
  const upperCornerSide = params.upperCornerSide === 'B' ? 'B' : 'A';
  const lowerCornerSide = params.lowerCornerSide === 'B' ? 'B' : 'A';

  // === СТЕНА А (основна стена, rotY = 0) ===
  const wallAMods = builtAll.filter(m => m._aiWall === 'A');
  const lowerARaw = wallAMods.filter(m => m._aiRow === 'base' || m._aiRow === 'tall');
  const upperARaw = wallAMods.filter(m => m._aiRow === 'wall');
  const topBridgeARaw = wallAMods.filter(m => m._aiRow === 'top_bridge');
  const hasWallAUpper = upperARaw.length > 0;

  // Ако Стена В (ляво) е ИЗЦЯЛО високи колони -> на Стена А НЯМА ляв сляп ъглов шкаф (Стена А започва чисто от X = tallDepthC)!
  if (wallCIsTallWing) {
    lowerARaw.forEach((c, idx) => {
      if (idx === 0 && c.type === 'corner') {
        c.type = 'base';
        c.blindWidth = 0;
        c.width = Math.max(400, Math.min(700, c.width - baseDepth));
        c._fixedWidth = false;
        normalizeCabinetDoors(c);
      }
    });
  }
  if (wallBIsTallWing) {
    lowerARaw.forEach((c, idx) => {
      if (idx === lowerARaw.length - 1 && c.type === 'corner') {
        c.type = 'base';
        c.blindWidth = 0;
        c.width = Math.max(400, Math.min(700, c.width - baseDepth));
        c._fixedWidth = false;
        normalizeCabinetDoors(c);
      }
    });
  }

  // При П-образна кухня (ляво крило В): ако има ляв ъглов шкаф -> сляпа бленда ОТЛЯВО, врата вдясно!
  let leftCornerOnA = false;
  if (hasWallCBase) {
    const firstCornerIdx = lowerARaw.findIndex(m => m.type === 'corner');
    const cornerCount = lowerARaw.filter(m => m.type === 'corner').length;
    if (firstCornerIdx >= 0 && (!hasWallBBase || cornerCount >= 2 || firstCornerIdx === 0)) {
      const lc = lowerARaw.splice(firstCornerIdx, 1)[0];
      const targetBlind = baseDepth + 40;
      lc.blindSide = 'left';
      lc.blindWidth = targetBlind;
      lc.width = Math.max(targetBlind + 380, Math.min(targetBlind + 550, lc.width));
      lc.doors = 1;
      lc.doorHingeSide = 'right';
      lc._fixedWidth = true;
      lowerARaw.unshift(lc);
      leftCornerOnA = true;
    }
  }

  // При Г/П-образна кухня (дясно крило Б): усвоен долен ъгъл към Стена А ИЛИ към Стена Б!
  let rightCornerOnA = false;
  if (hasWallBBase && lowerCornerSide === 'A') {
    let rCornerIdx = -1;
    for (let i = lowerARaw.length - 1; i >= 0; i--) {
      if (lowerARaw[i].type === 'corner' && lowerARaw[i].blindSide !== 'left') { rCornerIdx = i; break; }
    }
    if (rCornerIdx < 0) {
      // Ако потребителят е прехвърлил долния ъгъл обратно към Стена А, последният долен шкаф усвоява ъгъла
      for (let i = lowerARaw.length - 1; i >= 0; i--) {
        if (lowerARaw[i].type === 'base' && lowerARaw[i].drawers === 0) { rCornerIdx = i; break; }
      }
    }
    if (rCornerIdx >= 0) {
      const cc = lowerARaw.splice(rCornerIdx, 1)[0];
      cc.type = 'corner';
      const targetBlind = baseDepth + 40;
      const origW = cc.width;
      cc.blindSide = 'right';
      cc.blindWidth = targetBlind;
      cc.width = Math.max(targetBlind + 380, Math.min(targetBlind + 550, origW < targetBlind + 380 ? (targetBlind + 450) : origW));
      cc.doors = 1;
      cc.doorOpenType = 'hinged';
      cc.doorHingeSide = 'left';
      cc._fixedWidth = true;
      if (origW - cc.width >= 350) {
        const extraW = Math.round(origW - cc.width);
        const extraCab = buildNativeCabinetFromAi(
          { wall: 'A', row: 'base', template: 'base_doors', name: 'Долен шкаф', width: extraW, doors: extraW > 580 ? 2 : 1, shelves: 1 },
          95, defaults, ceilingH, baseDepth, uniformWallH, mountY, doorStyleDefault, { materials: mats }
        );
        lowerARaw.push(extraCab);
        adjustmentsLog.push(`Огромният ъглов шкаф (${origW} мм) е разделен на долен шкаф (${extraW} мм) + нормален ъглов (${cc.width} мм)`);
      }
      lowerARaw.push(cc);
      rightCornerOnA = true;
    }
  } else if (hasWallBBase && lowerCornerSide === 'B') {
    // Долният ъгъл принадлежи на Стена Б -> премахваме сляпата бленда от Стена А, ако е имало ъглов там
    lowerARaw.forEach(c => {
      if (c.type === 'corner' && c.blindSide !== 'left') {
        c.type = 'base';
        c.blindWidth = 0;
        c.blindSide = 'left';
        c.width = Math.max(400, Math.min(800, c.width - baseDepth));
        normalizeCabinetDoors(c);
      }
    });
  }

  // Начална и крайна координата на долния ред по Стена А (отчитаме колоните на Стена В / Стена Б!)
  const lowerCornerGapA = (hasWallBBase && !rightCornerOnA) ? 50 : 0;
  const lowerAStartX = wallCIsTallWing
    ? tallDepthC
    : ((hasWallCBase && !leftCornerOnA) ? (baseDepth + 50) : 0);
  const lowerAEndX = wallBIsTallWing
    ? Math.max(lowerAStartX + 400, wallA - tallDepthB)
    : ((hasWallBBase && !rightCornerOnA) ? Math.max(lowerAStartX + 400, wallA - baseDepth - lowerCornerGapA) : wallA);
  const lowerATargetSpan = Math.max(400, Math.round(lowerAEndX - lowerAStartX));

  const fittedLowerA = fitRowToSpan(lowerARaw, lowerATargetSpan, 'Стена А (долен ред)', 'A', 'base', defaults, baseDepth, mountY, uniformWallH, adjustmentsLog);

  let cursorA = lowerAStartX;
  const tallIntervalsA = [];
  fittedLowerA.forEach((c, idx) => {
    c.rotY = 0;
    c.x = cursorA;
    c.z = 0;
    c.y = 0;
    if (c.type === 'tall') {
      tallIntervalsA.push({ start: cursorA, end: cursorA + c.width });
      if (c.doors === 1) c.doorHingeSide = cursorA <= 60 ? 'left' : 'right';
    } else if (c.doors === 1 && c.doorOpenType === 'hinged') {
      const prev = fittedLowerA[idx - 1];
      if (c.blindSide === 'right') c.doorHingeSide = 'left';
      else if (c.blindSide === 'left') c.doorHingeSide = 'right';
      else if (prev?.type === 'tall') c.doorHingeSide = 'right';
      else if (idx === fittedLowerA.length - 1 && hasWallBBase) c.doorHingeSide = 'left';
      else if (idx === 0 && hasWallCBase) c.doorHingeSide = 'right';
    }
    cursorA += c.width;
    finalCabinets.push(c);
  });

  // Ако долният ъгъл принадлежи на Стена Б, поставяме чиста 50 мм ъглова бленда на Стена А точно преди Стена Б
  if (hasWallBBase && !rightCornerOnA) {
    const gapLowerA = Math.round((wallA - baseDepth) - cursorA);
    if (gapLowerA >= 20 && gapLowerA <= 140) {
      const lfA = makeFillerModule(gapLowerA, 720, baseDepth, 'A', 'base', defaults, 0, 100, `Долна ъглова бленда А (${gapLowerA} мм)`);
      lfA.x = cursorA;
      lfA.y = 0;
      lfA.z = 0;
      lfA.rotY = 0;
      finalCabinets.push(lfA);
    }
  }

  // Горен ред на Стена А — 100% усвоен горен ъгъл (БЕЗ мъртва кутийка 320×320!) към Стена А или Стена Б!
  if (upperARaw.length > 0) {
    let freeStartA = wallCIsTallWing ? tallDepthC : 0;
    // Ако горният ъгъл принадлежи на Стена А -> Стена А стига чак до wallA (последният шкаф усвоява ъгъла)!
    // Ако принадлежи на Стена Б -> Стена А спира на wallA - 360 (+ 40 мм бленда), а Стена Б усвоява ъгъла от Z=0!
    let freeEndA = wallBIsTallWing
      ? Math.max(freeStartA + 400, wallA - tallDepthB)
      : ((hasWallBUpper && upperCornerSide === 'B') ? Math.max(freeStartA + 400, wallA - 360) : wallA);

    tallIntervalsA.forEach(iv => {
      if (iv.start <= freeStartA + 20 && iv.end > freeStartA) {
        freeStartA = iv.end;
      } else if (iv.end >= freeEndA - 20 && iv.start < freeEndA) {
        freeEndA = iv.start;
      }
    });

    // При П-образна кухня (ляво крило В): първият горен шкаф на Стена А усвоява левия ъгъл (сляпа бленда 360 мм отляво!)
    if (hasWallCUpper && freeStartA === 0 && upperARaw.length > 0) {
      const firstUpA = upperARaw[0];
      firstUpA.blindSide = 'left';
      firstUpA.blindWidth = 360;
      firstUpA.width = Math.max(720, Math.min(920, firstUpA.width < 720 ? 780 : firstUpA.width));
      firstUpA.doorOpenType = 'hinged';
      firstUpA.doors = 1;
      firstUpA.doorHingeSide = 'right';
      firstUpA._fixedWidth = true;
    }

    // При Г/П-образна кухня с горен ъгъл към Стена А: последният горен шкаф на Стена А усвоява десния ъгъл (сляпа бленда 360 мм отдясно!)
    let upperCornerAbsorbedByA = false;
    if (hasWallBUpper && upperCornerSide === 'A' && upperARaw.length > 0) {
      const lastUpA = upperARaw[upperARaw.length - 1];
      lastUpA.blindSide = 'right';
      lastUpA.blindWidth = 360;
      lastUpA.width = Math.max(720, Math.min(920, lastUpA.width < 720 ? 800 : lastUpA.width));
      lastUpA.doorOpenType = 'hinged';
      lastUpA.doors = 1;
      lastUpA.doorHingeSide = 'left';
      lastUpA._fixedWidth = true;
      if (!/ъглов/i.test(lastUpA.name)) lastUpA.name = `${lastUpA.name} (ъглов А)`;
      upperCornerAbsorbedByA = true;
      adjustmentsLog.push(`Горният ъгъл (320×320 мм) е усвоен изцяло от Стена А (${lastUpA.width} мм шкаф със сляпа бленда 360 мм)`);
    }

    const freeUpperSpanA = Math.max(300, Math.round(freeEndA - freeStartA));
    let fittedUpperA = fitRowToSpan(upperARaw, freeUpperSpanA, 'Стена А (горен ред)', 'A', 'wall', defaults, baseDepth, mountY, uniformWallH, adjustmentsLog);
    // ГЕНЕРАЛНО X-ПОДРАВНЯВАНЕ НА ВЕРТИКАЛНИТЕ ФУГИ: подравняваме горния ред по вертикалните фуги на долния ред!
    const baseSeamsA = extractRowSeams(fittedLowerA, 'x', freeStartA, freeEndA);
    if (!upperCornerAbsorbedByA && !hasWallCUpper) {
      fittedUpperA = alignRowSeamsToGrid(fittedUpperA, freeUpperSpanA, baseSeamsA, { minW: 280, maxW: 1200 }, adjustmentsLog, 'Стена А (горен ред)');
    }
    // При горен ъгъл към Стена А гарантираме, че ъгловият шкаф остава накрая (точно до wallA!)
    if (upperCornerAbsorbedByA) {
      const ucIdx = fittedUpperA.findIndex(c => c.blindSide === 'right' && num(c.blindWidth, 0) >= 300);
      if (ucIdx >= 0 && ucIdx !== fittedUpperA.length - 1) {
        const [uc] = fittedUpperA.splice(ucIdx, 1);
        fittedUpperA.push(uc);
      }
    }
    if (hasWallBUpper && upperCornerSide === 'B' && fittedUpperA.length > 1 && fittedUpperA[fittedUpperA.length - 1].type === 'custom') {
      fittedUpperA.pop();
    }

    let uCursorA = freeStartA;
    fittedUpperA.forEach((c, idx) => {
      c.rotY = 0;
      c.x = uCursorA;
      c.z = 0;
      c.y = c.mountY || mountY;
      if (c.doors === 1 && c.doorOpenType === 'hinged') {
        if (c.blindSide === 'right') c.doorHingeSide = 'left';
        else if (c.blindSide === 'left') c.doorHingeSide = 'right';
        else if (idx === fittedUpperA.length - 1 && hasWallBUpper) c.doorHingeSide = 'left';
        else if (idx === 0 && freeStartA > 0) c.doorHingeSide = 'right';
      }
      uCursorA += c.width;
      finalCabinets.push(c);
    });
    // Гарантираме, че аспираторът (hood) седи точно над котлона (cooktop)
    syncHoodOverCooktop(fittedLowerA, fittedUpperA, 'x');

    // Ако горният ъгъл принадлежи на Стена Б, поставяме само 40 мм дистанционна бленда на Стена А (без мъртва кутия!)
    if (hasWallBUpper && upperCornerSide === 'B' && uCursorA < wallA - 320) {
      const gapCorner = Math.round((wallA - 320) - uCursorA);
      if (gapCorner >= 20 && gapCorner <= 150) {
        const uf = makeFillerModule(gapCorner, uniformWallH, 320, 'A', 'wall', defaults, mountY, 0, `Горна ъглова бленда А (${gapCorner} мм)`);
        uf.x = uCursorA;
        uf.y = mountY;
        uf.z = 0;
        uf.rotY = 0;
        finalCabinets.push(uf);
      }
    }

    // ТРЕТИ ГОРЕН ДЪЛБОК РЕД (АНТРЕСОЛ — row: "ceiling") НА СТЕНА А — наравно с високите колони и подравнен по X-фугите отдолу!
    if (topBridgeARaw.length > 0 && finalTopBridgeH > 0) {
      const bridgeStartA = freeStartA;
      const bridgeEndA = freeEndA;
      const bridgeSpanA = Math.max(300, Math.round(bridgeEndA - bridgeStartA));
      const bridgeDefs = { ...defaults, bodyMatId: topBridgeBodyMatId, frontMatId: topBridgeFrontMatId };
      // Ограничаваме антресолите до макс. 1100–1200 мм ширина (без 1400 мм клапи с предупреждения!) и без 6+ тесни кутийки
      let cleanBridgeA = topBridgeARaw;
      if (cleanBridgeA.length > 4 && bridgeSpanA / cleanBridgeA.length <= 580) {
        const idealCnt = Math.max(2, Math.min(4, Math.ceil(bridgeSpanA / 1100)));
        cleanBridgeA = Array.from({ length: idealCnt }, (_, i) => Object.assign({}, topBridgeARaw[0], {
          id: uid('cab'),
          name: `Антресол ${i + 1}`,
          width: Math.round(bridgeSpanA / idealCnt),
          doors: 1,
          doorOpenType: 'lift',
          liftMechanism: 'gas',
          handleOrient: 'none'
        }));
      } else if (cleanBridgeA.length > 0 && bridgeSpanA / cleanBridgeA.length > 1200) {
        const minNeed = Math.max(2, Math.ceil(bridgeSpanA / 1100));
        cleanBridgeA = Array.from({ length: minNeed }, (_, i) => Object.assign({}, topBridgeARaw[0], {
          id: uid('cab'),
          name: `Антресол ${i + 1}`,
          width: Math.round(bridgeSpanA / minNeed),
          doors: 1,
          doorOpenType: 'lift',
          liftMechanism: 'gas',
          handleOrient: 'none'
        }));
      }
      let fittedBridgeA = fitRowToSpan(cleanBridgeA, bridgeSpanA, 'Стена А (антресол)', 'A', 'wall', bridgeDefs, tallDepthStd, ceilingStartY, finalTopBridgeH, adjustmentsLog);
      // Подравняваме вертикалните фуги на антресола точно върху фугите на горния/долния ред!
      const upperSeamsA = extractRowSeams(fittedUpperA, 'x', bridgeStartA, bridgeEndA);
      const refGridA = upperSeamsA.length >= 3 ? upperSeamsA : baseSeamsA;
      fittedBridgeA = alignRowSeamsToGrid(fittedBridgeA, bridgeSpanA, refGridA, { minW: 360, maxW: 1200, isCeiling: true }, adjustmentsLog, 'Стена А (антресол)');
      let bCursorA = bridgeStartA;
      fittedBridgeA.forEach(c => {
        c.rotY = 0;
        c.x = bCursorA;
        c.z = 0;
        c.depth = tallDepthStd;
        c.height = finalTopBridgeH;
        c.mountY = ceilingStartY;
        c.y = c.mountY;
        c.isTopBridge = true;
        // Антресолите по подразбиране са широки хоризонтални клапи (lift_single, 1 клапа без вертикален срез!),
        // освен ако изрично не е зададено друго (напр. doorOpenType: "hinged").
        if (!c._aiExplicitOpenType) {
          c.doorOpenType = 'lift';
          c.liftMechanism = 'gas';
          c.doors = 1;
        }
        if (!c.handleOrient) c.handleOrient = 'none';
        bCursorA += c.width;
        finalCabinets.push(c);
      });
    }
  }

  // === СТЕНА Б (дясно крило при Г/П-образна кухня, rotY = 270) ===
  if (hasBLayout && wallB > 0) {
    const wallBMods = wallBModsAll;
    const lowerBRaw = wallBMods.filter(m => m._aiRow === 'base' || m._aiRow === 'tall');
    const upperBRaw = wallBMods.filter(m => m._aiRow === 'wall');
    const topBridgeBRaw = wallBMods.filter(m => m._aiRow === 'top_bridge');

    if (wallBIsTallWing) {
      // Дясното крило е ИЗЦЯЛО от високи колони -> започват плътно от Z = 0 до wallB без празна дупка отзад!
      const fittedTallB = fitRowToSpan(lowerBRaw, wallB, 'Стена Б (колони)', 'B', 'tall', { ...defaults, bodyMatId: tallBodyMatId, frontMatId: tallFrontMatId }, baseDepth, mountY, uniformWallH, adjustmentsLog);
      let cursorB = 0;
      fittedTallB.forEach(c => {
        c.rotY = 270;
        c.x = Math.max(0, wallA - c.depth);
        c.z = cursorB;
        c.y = 0;
        cursorB += c.width;
        finalCabinets.push(c);
      });
    } else if (lowerBRaw.length > 0) {
      if (lowerCornerSide === 'B') {
        // Долният ъгъл се усвоява от ПЪРВИЯ долен шкаф на Стена Б (започва от Z = 0 със сляпа бленда 600 мм отляво!)
        const firstB = lowerBRaw[0];
        const targetBlind = baseDepth + 40;
        firstB.type = 'corner';
        firstB.blindSide = 'left';
        firstB.blindWidth = targetBlind;
        firstB.width = Math.max(targetBlind + 380, Math.min(targetBlind + 550, firstB.width < targetBlind + 380 ? (targetBlind + 450) : firstB.width));
        firstB.doors = 1;
        firstB.doorOpenType = 'hinged';
        firstB.doorHingeSide = 'right'; // Отваря към предната част на стаята (далеч от Стена А!)
        firstB._fixedWidth = true;
        if (!/ъглов/i.test(firstB.name)) firstB.name = `${firstB.name} (ъглов Б)`;
        adjustmentsLog.push(`Долният ъгъл е усвоен изцяло от Стена Б (${firstB.width} мм ъглов шкаф от Z=0)`);

        const fittedLowerB = fitRowToSpan(lowerBRaw, Math.max(targetBlind + 400, wallB), 'Стена Б (долен ред)', 'B', 'base', defaults, baseDepth, mountY, uniformWallH, adjustmentsLog);
        // Гарантираме, че ъгловият шкаф е първи (при Z = 0)
        const bcIdx = fittedLowerB.findIndex(c => c.type === 'corner' && c.blindSide === 'left');
        if (bcIdx > 0) {
          const [bc] = fittedLowerB.splice(bcIdx, 1);
          fittedLowerB.unshift(bc);
        }
        let cursorB = 0;
        fittedLowerB.forEach(c => {
          c.rotY = 270;
          c.x = Math.max(0, wallA - c.depth);
          c.z = cursorB;
          c.y = 0;
          cursorB += c.width;
          finalCabinets.push(c);
        });
      } else {
        const cornerClearance = 50;
        const startZB = baseDepth + cornerClearance;
        const baseSpanB = Math.max(400, wallB - startZB);

        const baseFillerB = makeFillerModule(cornerClearance, 720, baseDepth, 'B', 'base', defaults, 0, 100, `Ъглова бленда Б (${cornerClearance} мм)`);
        baseFillerB.rotY = 270;
        baseFillerB.x = Math.max(0, wallA - baseDepth);
        baseFillerB.z = baseDepth;
        baseFillerB.y = 0;
        finalCabinets.push(baseFillerB);

        const fittedLowerB = fitRowToSpan(lowerBRaw, baseSpanB, 'Стена Б (долен ред)', 'B', 'base', defaults, baseDepth, mountY, uniformWallH, adjustmentsLog);
        let cursorB = startZB;
        fittedLowerB.forEach((c, idx) => {
          c.rotY = 270;
          c.x = Math.max(0, wallA - c.depth);
          c.z = cursorB;
          c.y = 0;
          if (idx === 0 && c.doors === 1 && c.doorOpenType === 'hinged') {
            c.doorHingeSide = 'right';
          }
          cursorB += c.width;
          finalCabinets.push(c);
        });
      }
    }

    if (!wallBIsTallWing && upperBRaw.length > 0) {
      if (!hasWallAUpper) {
        // НА СТЕНА А НЯМА ГОРНИ ШКАФОВЕ -> горните шкафове на Стена Б започват ПЛЪТНО от Z = 0 (до задната стена) и завършват точно на wallB!
        const upperZoneDefs = { ...defaults, bodyMatId: upperBodyMatId, frontMatId: upperFrontMatId };
        const fittedUpperB = fitRowToSpan(upperBRaw, wallB, 'Стена Б (горен ред)', 'B', 'wall', upperZoneDefs, baseDepth, mountY, uniformWallH, adjustmentsLog);
        let uCursorB = 0;
        fittedUpperB.forEach(c => {
          c.rotY = 270;
          c.x = Math.max(0, wallA - c.depth);
          c.z = uCursorB;
          c.y = c.mountY || mountY;
          uCursorB += c.width;
          finalCabinets.push(c);
        });
      } else if (upperCornerSide === 'B') {
        // Горният ъгъл (320×320) се усвоява изцяло от ПЪРВИЯ горен шкаф на Стена Б (започва от Z = 0, сляпа бленда 360 мм отляво!)
        const firstUpB = upperBRaw[0];
        firstUpB.blindSide = 'left';
        firstUpB.blindWidth = 360;
        firstUpB.width = Math.max(720, Math.min(920, firstUpB.width < 720 ? 800 : firstUpB.width));
        firstUpB.doorOpenType = 'hinged';
        firstUpB.doors = 1;
        firstUpB.doorHingeSide = 'right'; // Отваря далеч от Стена А!
        firstUpB._fixedWidth = true;
        if (!/ъглов/i.test(firstUpB.name)) firstUpB.name = `${firstUpB.name} (ъглов Б)`;
        adjustmentsLog.push(`Горният ъгъл (320×320 мм) е усвоен изцяло от Стена Б (${firstUpB.width} мм шкаф от Z=0)`);

        const fittedUpperB = fitRowToSpan(upperBRaw, Math.max(760, wallB), 'Стена Б (горен ред)', 'B', 'wall', defaults, baseDepth, mountY, uniformWallH, adjustmentsLog);
        const ubIdx = fittedUpperB.findIndex(c => c.blindSide === 'left' && num(c.blindWidth, 0) >= 300);
        if (ubIdx > 0) {
          const [ub] = fittedUpperB.splice(ubIdx, 1);
          fittedUpperB.unshift(ub);
        }
        let uCursorB = 0;
        fittedUpperB.forEach(c => {
          c.rotY = 270;
          c.x = Math.max(0, wallA - c.depth);
          c.z = uCursorB;
          c.y = c.mountY || mountY;
          uCursorB += c.width;
          finalCabinets.push(c);
        });
      } else {
        const upperCornerClear = 40;
        const startZUpperB = 320 + upperCornerClear;
        const upperSpanB = Math.max(360, wallB - startZUpperB);

        const upperFillerB = makeFillerModule(upperCornerClear, uniformWallH, 320, 'B', 'wall', defaults, mountY, 0, `Горна ъглова бленда Б (${upperCornerClear} мм)`);
        upperFillerB.rotY = 270;
        upperFillerB.x = Math.max(0, wallA - 320);
        upperFillerB.z = 320;
        upperFillerB.y = mountY;
        finalCabinets.push(upperFillerB);

        const fittedUpperB = fitRowToSpan(upperBRaw, upperSpanB, 'Стена Б (горен ред)', 'B', 'wall', defaults, baseDepth, mountY, uniformWallH, adjustmentsLog);
        let uCursorB = startZUpperB;
        fittedUpperB.forEach((c, idx) => {
          c.rotY = 270;
          c.x = Math.max(0, wallA - c.depth);
          c.z = uCursorB;
          c.y = c.mountY || mountY;
          if (idx === 0 && c.doors === 1 && c.doorOpenType === 'hinged') {
            c.doorHingeSide = 'right';
          }
          uCursorB += c.width;
          finalCabinets.push(c);
        });
      }
    }

    // Антресол (втори горен дълбок ред) по Стена Б при Г/П-образна кухня
    if (!wallBIsTallWing && topBridgeBRaw.length > 0 && finalTopBridgeH > 0) {
      const startBridgeB = (hasWallAUpper && topBridgeARaw.length > 0) ? tallDepthStd : 0;
      const spanBridgeB = Math.max(360, wallB - startBridgeB);
      const bridgeDefs = { ...defaults, bodyMatId: topBridgeBodyMatId, frontMatId: topBridgeFrontMatId };
      const fittedBridgeB = fitRowToSpan(topBridgeBRaw, spanBridgeB, 'Стена Б (антресол)', 'B', 'wall', bridgeDefs, tallDepthStd, ceilingStartY, finalTopBridgeH, adjustmentsLog);
      let bCursorB = startBridgeB;
      fittedBridgeB.forEach(c => {
        c.rotY = 270;
        c.x = Math.max(0, wallA - tallDepthStd);
        c.z = bCursorB;
        c.depth = tallDepthStd;
        c.height = finalTopBridgeH;
        c.mountY = ceilingStartY;
        c.y = c.mountY;
        c.isTopBridge = true;
        c.doorOpenType = 'lift';
        c.doors = 1;
        c.handleOrient = 'none';
        bCursorB += c.width;
        finalCabinets.push(c);
      });
    }
  }

  // === СТЕНА В (ляво крило при П-образна кухня, rotY = 90) ===
  if (hasCLayout && wallC > 0) {
    const wallCMods = wallCModsAll;
    const lowerCRaw = wallCMods.filter(m => m._aiRow === 'base' || m._aiRow === 'tall');
    const upperCRaw = wallCMods.filter(m => m._aiRow === 'wall');
    const topBridgeCRaw = wallCMods.filter(m => m._aiRow === 'top_bridge');

    if (wallCIsTallWing) {
      // Лявото крило е ИЗЦЯЛО от високи колони (като на снимката!) -> започват ПЛЪТНО от Z = 0 до wallC без празна дупка и без бленда!
      const tallZoneDefs = { ...defaults, bodyMatId: tallBodyMatId, frontMatId: tallFrontMatId };
      const fittedTallC = fitRowToSpan(lowerCRaw, wallC, 'Стена В (колони)', 'C', 'tall', tallZoneDefs, baseDepth, mountY, uniformWallH, adjustmentsLog);
      let cursorC = 0;
      fittedTallC.forEach((c, idx) => {
        c.rotY = 90;
        c.x = 0;
        c.z = cursorC;
        c.y = 0;
        if (idx === 0 && c.doors === 1 && c.doorOpenType === 'hinged') {
          c.doorHingeSide = 'left';
        }
        cursorC += c.width;
        finalCabinets.push(c);
      });
    } else if (lowerCRaw.length > 0) {
      const cornerClearance = 50;
      const startZC = baseDepth + cornerClearance;
      const baseSpanC = Math.max(400, wallC - startZC);

      const baseFillerC = makeFillerModule(cornerClearance, 720, baseDepth, 'C', 'base', defaults, 0, 100, `Ъглова бленда В (${cornerClearance} мм)`);
      baseFillerC.rotY = 90;
      baseFillerC.x = 0;
      baseFillerC.z = baseDepth;
      baseFillerC.y = 0;
      finalCabinets.push(baseFillerC);

      const fittedLowerC = fitRowToSpan(lowerCRaw, baseSpanC, 'Стена В (долен ред)', 'C', 'base', defaults, baseDepth, mountY, uniformWallH, adjustmentsLog);
      let cursorC = startZC;
      fittedLowerC.forEach((c, idx) => {
        c.rotY = 90;
        c.x = 0;
        c.z = cursorC;
        c.y = 0;
        if (idx === 0 && c.doors === 1 && c.doorOpenType === 'hinged') {
          c.doorHingeSide = 'left';
        }
        cursorC += c.width;
        finalCabinets.push(c);
      });
    }

    if (!wallCIsTallWing && upperCRaw.length > 0) {
      const upperZoneDefs = { ...defaults, bodyMatId: upperBodyMatId, frontMatId: upperFrontMatId };
      if (!hasWallAUpper) {
        const fittedUpperC = fitRowToSpan(upperCRaw, wallC, 'Стена В (горен ред)', 'C', 'wall', upperZoneDefs, baseDepth, mountY, uniformWallH, adjustmentsLog);
        let uCursorC = 0;
        fittedUpperC.forEach(c => {
          c.rotY = 90;
          c.x = 0;
          c.z = uCursorC;
          c.y = c.mountY || mountY;
          uCursorC += c.width;
          finalCabinets.push(c);
        });
      } else {
        const upperCornerClear = 40;
        const startZUpperC = 320 + upperCornerClear;
        const upperSpanC = Math.max(360, wallC - startZUpperC);

        const upperFillerC = makeFillerModule(upperCornerClear, uniformWallH, 320, 'C', 'wall', upperZoneDefs, mountY, 0, `Горна ъглова бленда В (${upperCornerClear} мм)`);
        upperFillerC.rotY = 90;
        upperFillerC.x = 0;
        upperFillerC.z = 320;
        upperFillerC.y = mountY;
        finalCabinets.push(upperFillerC);

        const fittedUpperC = fitRowToSpan(upperCRaw, upperSpanC, 'Стена В (горен ред)', 'C', 'wall', upperZoneDefs, baseDepth, mountY, uniformWallH, adjustmentsLog);
        let uCursorC = startZUpperC;
        fittedUpperC.forEach((c, idx) => {
          c.rotY = 90;
          c.x = 0;
          c.z = uCursorC;
          c.y = c.mountY || mountY;
          if (idx === 0 && c.doors === 1 && c.doorOpenType === 'hinged') {
            c.doorHingeSide = 'left';
          }
          uCursorC += c.width;
          finalCabinets.push(c);
        });
      }
    }

    // Антресол (втори горен дълбок ред) по Стена В при П-образна кухня
    if (!wallCIsTallWing && topBridgeCRaw.length > 0 && finalTopBridgeH > 0) {
      const startBridgeC = (hasWallAUpper && topBridgeARaw.length > 0) ? tallDepthStd : 0;
      const spanBridgeC = Math.max(360, wallC - startBridgeC);
      const bridgeDefs = { ...defaults, bodyMatId: topBridgeBodyMatId, frontMatId: topBridgeFrontMatId };
      const fittedBridgeC = fitRowToSpan(topBridgeCRaw, spanBridgeC, 'Стена В (антресол)', 'C', 'wall', bridgeDefs, tallDepthStd, ceilingStartY, finalTopBridgeH, adjustmentsLog);
      let bCursorC = startBridgeC;
      fittedBridgeC.forEach(c => {
        c.rotY = 90;
        c.x = 0;
        c.z = bCursorC;
        c.depth = tallDepthStd;
        c.height = finalTopBridgeH;
        c.mountY = ceilingStartY;
        c.y = c.mountY;
        c.isTopBridge = true;
        c.doorOpenType = 'lift';
        c.doors = 1;
        c.handleOrient = 'none';
        bCursorC += c.width;
        finalCabinets.push(c);
      });
    }
  }

  // === КУХНЕНСКИ ОСТРОВ (свободностоящ отпред, rotY = 180 — вратите гледат към кухнята!) ===
  let islandMaxZ = 0;
  if (hasIsland) {
    const targetIslLen = islandLen > 0
      ? islandLen
      : Math.max(900, islandRaw.reduce((a, m) => a + m.width, 0) || 1800);
    // Ако потребителят е избрал „Кухня с остров“, но JSON-ът не съдържа ISLAND модули, генерираме 2 стандартни островни шкафа!
    const islSource = islandRaw.length > 0 ? islandRaw : [
      buildNativeCabinetFromAi({ wall: 'ISLAND', row: 'base', template: 'drawers', name: 'Остров чекмеджета', width: Math.round(targetIslLen / 2), drawers: 3 }, 91, defaults, ceilingH, baseDepth, uniformWallH, mountY, doorStyleDefault, { materials: mats }),
      buildNativeCabinetFromAi({ wall: 'ISLAND', row: 'base', template: 'base_doors', name: 'Остров шкаф', width: targetIslLen - Math.round(targetIslLen / 2), doors: 2, shelves: 1 }, 92, defaults, ceilingH, baseDepth, uniformWallH, mountY, doorStyleDefault, { materials: mats })
    ];

    const fittedIsl = fitRowToSpan(islSource, targetIslLen, 'Остров', 'ISLAND', 'base', defaults, baseDepth, mountY, uniformWallH, adjustmentsLog);
    const actualIslW = fittedIsl.reduce((a, m) => a + m.width, 0);
    // При Г-образна кухня с остров оставяме комфортен проход и до Стена Б (поне 1000 мм)
    const maxRightX = hasWallBBase ? Math.max(actualIslW, wallA - baseDepth - 1000) : wallA;
    const islStartX = Math.max(0, Math.round((maxRightX - actualIslW) / 2));
    const islZ = baseDepth + (islandAisle || 1100);

    let islCursor = islStartX;
    fittedIsl.forEach(c => {
      c.rotY = 180;
      c.x = islCursor;
      c.z = islZ;
      c.y = 0;
      c.hasWorktop = true;
      islCursor += c.width;
      finalCabinets.push(c);
    });
    islandMaxZ = islZ + Math.max(baseDepth, islandDepth || 900);
  }

  // Почистваме временните мета-полета
  finalCabinets.forEach(c => {
    delete c._aiRow;
    delete c._aiWall;
    delete c._fixedWidth;
    delete c._aiExplicitDoors;
    delete c._aiExplicitOpenType;
  });

  // Подравняване на фронта: по подразбиране 'flush' (равна модерна линия: колони/антресол 580 мм на Z=0, долни 560 мм на Z=20 мм + прав цокъл!)
  const frontAlignment = (data.frontAlignment === 'overhang' || state.settings?.frontAlignment === 'overhang')
    ? 'overhang'
    : 'flush';
  if (frontAlignment === 'flush') {
    const targetFrontCarcass = Math.max(580, tallDepthStd);
    finalCabinets.forEach(c => {
      if (c.type === 'tall' || c.isTopBridge) {
        if (num(c.depth, 580) < targetFrontCarcass) c.depth = targetFrontCarcass;
        return;
      }
      if (c.type !== 'base' && c.type !== 'corner' && !(c.type === 'custom' && num(c.y, 0) < 400)) return;
      const r = ((num(c.rotY, 0) % 360) + 360) % 360;
      const offset = Math.max(0, Math.min(40, Math.round(targetFrontCarcass - num(c.depth, baseDepth))));
      if (r === 0) c.z = offset;
      else if (r === 270) c.x = Math.max(0, wallA - num(c.depth, baseDepth) - offset);
      else if (r === 90) c.x = offset;
    });
  }

  const hasAnyBase = finalCabinets.some(c => c.type === 'base' || c.type === 'corner');
  const enableWt = data.hasUnifiedWorktop !== false && hasAnyBase;
  const enableBs = data.hasBacksplash !== false && enableWt;
  const maxWingDepth = Math.max(wallB || 0, wallC || 0, islandMaxZ || 0);

  sanitizeGeneratedLayout(finalCabinets, { width: wallA, height: ceilingH, depth: baseDepth }, { isNonKitchen: false });

  return {
    projectName: String(data.projectName || 'Кухня по снимка (AI)').trim(),
    summary: String(data.summary || `Конструирани ${finalCabinets.length} модула.`).trim(),
    isNonKitchen: false,
    detectedCategory: 'kitchen',
    detectedDimensionsMm: { width: wallA, height: ceilingH, depth: baseDepth },
    contradictionWarning: kitchenContradictionWarning,
    roomPatch: {
      name: 'Кухня (AI)',
      width: wallA,
      height: ceilingH,
      depth: Math.max(2600, maxWingDepth + 800),
      upperCornerSide,
      lowerCornerSide,
      handleFinish: zoneOpts.handleFinish,
      handleStyle,
      frontAlignment,
      nicheLining: {
        enabled: hasNicheLining && hasTopBridge,
        matId: nicheMatId,
        frameThick: nicheFrameThick || 36,
        wrapRight: true
      },
      worktop: {
        enabled: enableWt,
        autoSize: true,
        matId: defaults.worktopMatId,
        islandDepth: islandDepth || (baseDepth + 300)
      },
      backsplash: {
        enabled: enableBs,
        sameAsWorktop: true,
        fullHeightWallA: !hasWallAUpper,
        matId: backsplashMatId
      }
    },
    cabinets: finalCabinets,
    adjustmentsLog
  };
}

export async function callGeminiWithRetryAndFallback({
  apiKey,
  modelChain,
  payload,
  stepLabel,
  onStatus,
  retryDelayMs = 3000,
  maxRetries = 2
}) {
  const totalAttemptsPerModel = 1 + Math.max(0, maxRetries);
  const delaySec = Math.max(1, Math.round(retryDelayMs / 1000));
  let lastErrorMsg = '';
  const failedModels = [];

  for (let mIdx = 0; mIdx < modelChain.length; mIdx++) {
    const curModel = modelChain[mIdx];
    const nextModel = modelChain[mIdx + 1] || null;
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(curModel)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    for (let attempt = 1; attempt <= totalAttemptsPerModel; attempt++) {
      if (attempt === 1) {
        onStatus(
          mIdx === 0
            ? `${stepLabel} (${curModel})...`
            : `🔄 Прехвърлям към резервен модел: ${curModel}...`
        );
      }

      let resp;
      try {
        resp = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
      } catch (netErr) {
        lastErrorMsg = 'Няма връзка с Gemini API (проверете интернет връзката или използвайте Режим Б).';
        if (attempt < totalAttemptsPerModel) {
          onStatus(`⏳ Временна мрежова грешка, пробвам отново... (опит ${attempt + 1}/${totalAttemptsPerModel} след ${delaySec} сек.)`);
          await sleepMs(retryDelayMs);
          continue;
        }
        throw new Error(lastErrorMsg);
      }

      const json = await resp.json().catch(() => null);
      if (!resp.ok) {
        const apiMsg = json?.error?.message || `HTTP ${resp.status}`;
        lastErrorMsg = `${curModel}: ${apiMsg}`;

        if (isAuthGeminiError(resp.status, apiMsg)) {
          throw new Error(`Невалиден Gemini API ключ или липса на достъп: ${apiMsg}`);
        }

        if (isRetryableGeminiError(resp.status, apiMsg)) {
          if (attempt < totalAttemptsPerModel) {
            onStatus(`⏳ Сървърът е натоварен, пробвам отново... (${curModel}, опит ${attempt + 1}/${totalAttemptsPerModel} след ${delaySec} сек.)`);
            await sleepMs(retryDelayMs);
            continue;
          }
          failedModels.push(`${curModel} (натоварен)`);
          if (nextModel) {
            onStatus(`🔄 Сървърът за ${curModel} остава натоварен — прехвърлям към резервен модел: ${nextModel}...`);
          }
          break;
        }

        if (isModelUnavailableError(resp.status, apiMsg)) {
          failedModels.push(`${curModel} (недостъпен)`);
          if (nextModel) {
            onStatus(`🔄 Моделът ${curModel} не е наличен — прехвърлям към ${nextModel}...`);
            break;
          }
        }

        throw new Error(`Gemini API грешка (${curModel}): ${apiMsg}`);
      }

      const textOut = json?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('\n').trim();
      if (!textOut) {
        lastErrorMsg = `Моделът ${curModel} не върна текстови отговор.`;
        if (attempt < totalAttemptsPerModel) {
          onStatus(`⏳ Празен отговор от ${curModel}, пробвам отново... (опит ${attempt + 1}/${totalAttemptsPerModel})`);
          await sleepMs(retryDelayMs);
          continue;
        }
        failedModels.push(`${curModel} (празен отговор)`);
        break;
      }

      return { textOut, usedModel: curModel };
    }
  }

  throw new Error(
    `Всички пробвани Gemini модели (${failedModels.join(', ') || modelChain[0]}) са временно натоварени или недостъпни. Последна грешка: ${lastErrorMsg}. Опитай бутона „🔄 Обнови моделите“ или използвай Режим Б.`
  );
}

/**
 * Режим А: Двуетапен Gemini Vision API конструктор (работи за снимки, 3D рендери и ръчни скици):
 * - Смалява снимката до макс. 1024 px (JPEG 85%)
 * - Стъпка 1/2: Чист визуален архитектурен одит (брои редовете, антресола, вратичките, чекмеджетата, уредите, цветовете и дръжките)
 * - Стъпка 2/2: Генерира точен FixCut CAD JSON 1:1 по визуалния одит и зададените габарити
 * - Автоматично повтаря при 503 / 429 / "high demand" (3 сек., до 2 пъти) и прехвърля към резервен модел
 */
export async function generateKitchenViaGeminiApi({
  apiKey,
  model,
  imageDataUrl,
  params,
  state,
  onStatus = null,
  retryDelayMs = 3000,
  maxRetries = 2
}) {
  const report = (msg) => {
    if (typeof onStatus === 'function') {
      try { onStatus(msg); } catch (e) {}
    }
  };

  const cleanKey = String(apiKey || '').trim();
  const cleanModel = cleanModelName(model) || DEFAULT_GEMINI_MODEL;
  if (!cleanKey) {
    throw new Error('Моля, въведи Gemini API ключ (или използвай Режим Б — без API ключ).');
  }
  if (!imageDataUrl || !imageDataUrl.includes('base64,')) {
    throw new Error('Моля, качи снимка или скица на кухнята.');
  }

  // 1) Смаляване на снимката в браузъра до максимум 1024 px (JPEG 85%)
  report('🖼️ Оптимизиране на снимката (макс. 1024 px, JPEG 85%)...');
  const imageInfo = await resizeImageDataUrl(imageDataUrl, 1024, 0.85);
  const base64Data = imageInfo.dataUrl.split('base64,')[1] || '';
  const mimeType = imageInfo.mimeType || 'image/jpeg';

  const savedCfg = loadAiSettings();
  const modelChain = buildFallbackModelChain(cleanModel, savedCfg.availableModels);

  // 2) СТЪПКА 1/2 — Чист визуален архитектурен одит на снимката/скицата (без JSON разсейване!)
  const blueprintPrompt = buildVisualBlueprintPrompt(params);
  let visualBlueprint = '';
  let preferredModel = modelChain[0];
  try {
    const pass1 = await callGeminiWithRetryAndFallback({
      apiKey: cleanKey,
      modelChain,
      stepLabel: `👁️ Стъпка 1/2: Визуален анализ на снимката (${imageInfo.width}×${imageInfo.height} px)`,
      onStatus: report,
      retryDelayMs,
      maxRetries,
      payload: {
        contents: [
          {
            parts: [
              { text: blueprintPrompt },
              { inline_data: { mime_type: mimeType, data: base64Data } }
            ]
          }
        ],
        generationConfig: {
          temperature: 0.1
        }
      }
    });
    visualBlueprint = pass1.textOut;
    preferredModel = pass1.usedModel;
  } catch (err) {
    // Ако ключът е невалиден или няма мрежа, спираме веднага
    if (/Невалиден|Няма връзка|натоварени/i.test(err.message || '')) throw err;
  }

  // 3) СТЪПКА 2/2 — Генериране на точния FixCut CAD JSON 1:1 спрямо снимката + Стъпка 1 одита
  const pass2Chain = normalizeModelList([preferredModel, ...modelChain]);
  const promptText = buildAiKitchenPrompt(params, state, visualBlueprint);
  const pass2 = await callGeminiWithRetryAndFallback({
    apiKey: cleanKey,
    modelChain: pass2Chain,
    stepLabel: '🏗️ Стъпка 2/2: Изграждане на 3D CAD кухня по размерите',
    onStatus: report,
    retryDelayMs,
    maxRetries,
    payload: {
      contents: [
        {
          parts: [
            { text: promptText },
            { inline_data: { mime_type: mimeType, data: base64Data } }
          ]
        }
      ],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json'
      }
    }
  });

  const result = parseAndFitAiKitchen(pass2.textOut, params, state, visualBlueprint);
  return { rawJsonText: pass2.textOut, result, usedModel: pass2.usedModel, imageInfo, visualBlueprint };
}

/**
 * Бутон „Поправи врати и ъгли (1 клик)“:
 * - Когато НЕ се сменя принадлежността на Г-ъгъл (`cornerOverrides === null`):
 *   поправя САМО посоката на отваряне на единичните врати (лява/дясна панта спрямо стена, колона и ъгъл)
 *   и реалните застъпвания/сблъсъци по стените — БЕЗ да сменя `1 врата` на `2 врати`,
 *   БЕЗ да трие чекмеджета и БЕЗ да обръща хоризонтални клапи във вертикални!
 * - Когато изрично се прехвърля Г-ъгъл към Стена А или Б (`cornerOverrides`), преизчислява ъгъла при 100% запазване на вратите и чекмеджетата.
 */
export function sanitizeActiveRoomKitchen(state, cornerOverrides = null) {
  const rooms = Array.isArray(state.rooms) && state.rooms.length ? state.rooms : [state.room];
  const activeRoom = rooms.find(r => r.id === state.ui?.activeRoomId) || rooms[0];
  const roomCabs = (state.cabinets || []).filter(c => c.roomId === activeRoom.id);
  if (!roomCabs.length) {
    throw new Error('Няма шкафове в активната стая за подравняване.');
  }

  const normRot = (c) => ((num(c.rotY, 0) % 360) + 360) % 360;

  // РЕЖИМ 1 (стандартен бутон „Поправи врати и ъгли“): щадяща корекция на място — САМО панти и сблъсъци!
  if (!cornerOverrides) {
    let fixedHinges = 0;
    let fixedOverlaps = 0;
    const hasWallB = roomCabs.some(c => normRot(c) === 270);
    const hasWallC = roomCabs.some(c => normRot(c) === 90);

    const wallGroups = [
      { rot: 0, axis: 'x', wallLen: Math.max(800, num(activeRoom.width, 3200)) },
      { rot: 270, axis: 'z', wallLen: Math.max(800, num(activeRoom.depth, 2600)) },
      { rot: 90, axis: 'z', wallLen: Math.max(800, num(activeRoom.depth, 2600)) },
      { rot: 180, axis: 'x', wallLen: Math.max(800, num(activeRoom.width, 3200)) }
    ];

    wallGroups.forEach(({ rot, axis }) => {
      const wCabs = roomCabs.filter(c => normRot(c) === rot);
      if (!wCabs.length) return;

      const rowBuckets = [
        wCabs.filter(c => c.type === 'base' || c.type === 'corner' || c.type === 'tall' || (c.type === 'custom' && num(c.y, 0) < 400)),
        wCabs.filter(c => c.type === 'wall' && !c.isTopBridge),
        wCabs.filter(c => Boolean(c.isTopBridge))
      ];

      rowBuckets.forEach(rowList => {
        if (!rowList.length) return;
        rowList.sort((a, b) => num(a[axis], 0) - num(b[axis], 0));

        // 1) Отстраняване само на реални припокривания (> 2 мм) между съседни модули в реда (без промяна на ширини, врати или чекмеджета!)
        for (let i = 1; i < rowList.length; i++) {
          const prev = rowList[i - 1];
          const cur = rowList[i];
          const prevEnd = Math.round(num(prev[axis], 0) + num(prev.width, 0));
          const curStart = Math.round(num(cur[axis], 0));
          if (curStart < prevEnd - 2) {
            cur[axis] = prevEnd;
            fixedOverlaps++;
          }
        }

        // 2) Корекция само на посоката на пантата (лява/дясна) за единични странично-отваряеми врати (doors === 1 && hinged)
        rowList.forEach((c, idx) => {
          if (c.type === 'custom' || c.doorOpenType !== 'hinged' || num(c.doors, 0) !== 1) return;
          const prev = rowList[idx - 1];
          const next = rowList[idx + 1];
          let ideal = c.doorHingeSide || 'left';
          if (c.blindSide === 'right') ideal = 'left';
          else if (c.blindSide === 'left') ideal = 'right';
          else if (c.type === 'tall') ideal = num(c[axis], 0) <= 60 ? 'left' : 'right';
          else if (rot === 0) {
            if (prev?.type === 'tall' || (idx === 0 && hasWallC)) ideal = 'right';
            else if (next?.type === 'tall' || (idx === rowList.length - 1 && hasWallB)) ideal = 'left';
          } else if (rot === 270 && idx === 0) {
            ideal = 'right';
          } else if (rot === 90 && idx === 0) {
            ideal = 'left';
          }
          if (c.doorHingeSide !== ideal) {
            c.doorHingeSide = ideal;
            fixedHinges++;
          }
        });
      });
    });

    return {
      inPlaceFixed: true,
      fixedHinges,
      fixedOverlaps
    };
  }

  // РЕЖИМ 2 (изрично прехвърляне на ъгъл към Стена А / Стена Б): запазваме всички врати/чекмеджета дословно!
  const upperCornerSide = cornerOverrides?.upperCornerSide || activeRoom.upperCornerSide || 'A';
  const lowerCornerSide = cornerOverrides?.lowerCornerSide || activeRoom.lowerCornerSide || 'A';

  // Премахваме старите автоматични бленди и ъглови кубове 320×320, за да ги изчислим начисто без дублиране
  const coreCabs = roomCabs.filter(c => {
    if (c.type === 'custom' && /бленда/i.test(c.name || '')) return false;
    if (c.type === 'wall' && c.doors === 0 && c.width <= 340 && /ъглов корпус/i.test(c.name || '')) return false;
    return true;
  });

  const hasB = coreCabs.some(c => normRot(c) === 270);
  const hasC = coreCabs.some(c => normRot(c) === 90);
  const hasIsl = coreCabs.some(c => normRot(c) === 180);

  let layout = 'straight';
  if (hasB && hasC) layout = 'u_shape';
  else if (hasB && hasIsl) layout = 'l_island';
  else if (hasB) layout = 'l_shape';
  else if (hasIsl) layout = 'island';

  const baseCabs = coreCabs.filter(c => c.type === 'base' || c.type === 'corner');
  const baseDepth = baseCabs.length ? Math.round(baseCabs[0].depth || 560) : 560;
  const wallA = Math.max(800, Math.round(num(activeRoom.width, 3200)));

  const wallBCabs = coreCabs.filter(c => normRot(c) === 270);
  const wallB = hasB
    ? Math.max(1200, ...wallBCabs.map(c => Math.round(num(c.z, 0) + num(c.width, 600))))
    : 0;

  const wallCCabs = coreCabs.filter(c => normRot(c) === 90);
  const wallC = hasC
    ? Math.max(1200, ...wallCCabs.map(c => Math.round(num(c.z, 0) + num(c.width, 600))))
    : 0;

  const islCabs = coreCabs.filter(c => normRot(c) === 180);
  const islandLen = hasIsl ? Math.max(900, islCabs.reduce((a, c) => a + Math.round(num(c.width, 600)), 0)) : 0;
  const islandDepth = Math.max(baseDepth + 40, num(activeRoom.worktop?.islandDepth, 900));
  const islandAisle = hasIsl && islCabs.length
    ? Math.max(900, Math.round(num(islCabs[0].z, baseDepth + 1100) - baseDepth))
    : 1100;

  // Сортираме модулите по координата, за да запазим реда на потребителя
  const sorted = [...coreCabs].sort((a, b) => {
    const rA = normRot(a), rB = normRot(b);
    if (rA !== rB) return rA - rB;
    if (rA === 270 || rA === 90) return num(a.z, 0) - num(b.z, 0);
    return num(a.x, 0) - num(b.x, 0);
  });

  // Засичаме дали вдясно на Стена А има голям ъглов шкаф (дори ако е бил записан като 'base' с име „Ъглов“ или на края до Стена Б!)
  const lowerA = sorted.filter(c => normRot(c) === 0 && (c.type === 'base' || c.type === 'corner'));
  const rightmostBaseA = lowerA[lowerA.length - 1];

  // Намираме основния цвят на корпуса в стаята (най-често срещания bodyMatId), за да няма 1 шкаф с различен тъмен корпус при Открит кант!
  const bodyCounts = new Map();
  coreCabs.forEach(c => {
    if (c.bodyMatId) bodyCounts.set(c.bodyMatId, (bodyCounts.get(c.bodyMatId) || 0) + 1);
  });
  let dominantBodyMatId = state.settings.defaultBodyMatId;
  let maxBodyCnt = 0;
  bodyCounts.forEach((cnt, id) => {
    if (cnt > maxBodyCnt) { maxBodyCnt = cnt; dominantBodyMatId = id; }
  });

  const modules = sorted.map(c => {
    const rot = normRot(c);
    const wall = rot === 270 ? 'B' : (rot === 90 ? 'C' : (rot === 180 ? 'ISLAND' : 'A'));
    const row = c.isTopBridge ? 'top_bridge' : (c.type === 'wall' ? 'wall' : (c.type === 'tall' ? 'tall' : 'base'));
    let template = 'base_doors';
    if (c.type === 'wall') template = 'wall';
    else if (c.type === 'tall') template = 'tall_appliance';
    else if (c.type === 'corner' || (hasB && c === rightmostBaseA && (/ъгл/i.test(c.name || '') || num(c.width, 0) >= 950))) {
      template = 'corner_base';
    } else if (/мивк/i.test(c.name || '')) template = 'base_sink';
    else if (num(c.drawers, 0) > 0 && num(c.doors, 0) === 0) template = 'drawers';

    return {
      wall,
      row,
      isTopBridge: !!c.isTopBridge,
      template,
      name: String(c.name || '').replace(/\s*\(ъглов [АБ]\)\s*/gi, '').trim() || c.name,
      width: num(c.width, 600),
      height: num(c.height, 720),
      depth: num(c.depth, row === 'wall' ? 320 : baseDepth),
      doors: num(c.doors, 0),
      drawers: num(c.drawers, 0),
      shelves: num(c.shelves, 0),
      doorStyle: c.doorStyle,
      doorOpenType: c.doorOpenType,
      liftMechanism: c.liftMechanism,
      doorMaterialType: c.doorMaterialType,
      glassHingeType: c.glassHingeType,
      bodyMatId: c.bodyMatId || dominantBodyMatId,
      frontMatId: c.frontMatId,
      handleOrient: c.handleOrient,
      handlePos: c.handlePos,
      handleFinish: c.handleFinish,
      appliance: c.appliance,
      hasCooktop: c.hasCooktop,
      applianceColor: c.applianceColor,
      splitDoors: c.splitDoors,
      fixedWidth: c.type === 'tall'
    };
  });

  const firstCab = coreCabs[0];
  const anyTallToCeil = coreCabs.some(c => c.type === 'tall' && num(c.height, 0) >= num(activeRoom.height, 2600) - 220);
  const topBridgeSample = coreCabs.find(c => c.isTopBridge);
  const syntheticJson = {
    projectName: state.meta?.projectName || 'Кухня (поправена)',
    summary: 'Автоматично подравнена кухня без колизии на врати и ъгли',
    toCeiling: anyTallToCeil,
    hasTopBridge: !!topBridgeSample,
    topBridgeHeight: topBridgeSample ? num(topBridgeSample.height, 380) : 380,
    topBridgeFrontMatId: topBridgeSample?.frontMatId,
    topBridgeBodyMatId: topBridgeSample?.bodyMatId,
    hasNicheLining: activeRoom.nicheLining?.enabled !== undefined ? Boolean(activeRoom.nicheLining.enabled) : !!topBridgeSample,
    nicheMatId: activeRoom.nicheLining?.matId,
    nicheWrapRight: Boolean(activeRoom.nicheLining?.wrapRight),
    bodyMatId: dominantBodyMatId,
    frontMatId: firstCab?.frontMatId || state.settings.defaultFrontMatId,
    worktopMatId: activeRoom.worktop?.matId || state.settings.defaultWorktopMatId,
    backsplashMatId: activeRoom.backsplash?.matId || 'mat_backsplash_gray_18',
    hasUnifiedWorktop: activeRoom.worktop?.enabled !== false,
    hasBacksplash: activeRoom.backsplash?.enabled !== false,
    doorStyle: firstCab?.doorStyle || state.settings.doorStyle || 'overlay',
    handleStyle: activeRoom.handleStyle || 'standard',
    handleFinish: activeRoom.handleFinish || 'silver',
    modules
  };

  return parseAndFitAiKitchen(
    syntheticJson,
    {
      layout,
      wallA,
      wallB,
      wallC,
      islandLen,
      islandDepth,
      islandAisle,
      ceilingH: num(activeRoom.height, 2600),
      baseDepth,
      upperCornerSide,
      lowerCornerSide
    },
    state
  );
}

/**
 * Сериализира текущата активна стая в чист каноничен FixCut AI JSON (за подаване при AI самопроверка със скрийншот).
 */
export function exportRoomToAiJson(state) {
  const rooms = Array.isArray(state.rooms) && state.rooms.length ? state.rooms : [state.room];
  const activeRoom = rooms.find(r => r.id === state.ui?.activeRoomId) || rooms[0];
  const roomCabs = (state.cabinets || []).filter(c => c.roomId === activeRoom.id && !(c.type === 'custom' && /бленда/i.test(c.name || '')));
  const normRot = (c) => ((num(c.rotY, 0) % 360) + 360) % 360;

  const sorted = [...roomCabs].sort((a, b) => {
    const rA = normRot(a), rB = normRot(b);
    if (rA !== rB) return rA - rB;
    if (rA === 270 || rA === 90) return num(a.z, 0) - num(b.z, 0);
    return num(a.x, 0) - num(b.x, 0);
  });

  const hasB = sorted.some(c => !c.facing && normRot(c) === 270);
  const hasC = sorted.some(c => !c.facing && normRot(c) === 90);
  const hasIsl = sorted.some(c => !c.facing && normRot(c) === 180);
  const hasNonKitchenInRoom = sorted.some(c => NON_KITCHEN_TEMPLATES.has(c.type) || Boolean(c.facing) || (Array.isArray(c.verticalZones) && c.verticalZones.length > 0));
  const detectedCategory = hasNonKitchenInRoom
    ? (sorted.some(c => c.type === 'slat_panel' || c.type === 'tv_back_panel') ? 'tv_living'
      : (sorted.some(c => c.type === 'vanity_unit' || c.type === 'vanity_mirror') ? 'vanity'
        : (sorted.some(c => c.type === 'desk_unit') ? 'desk'
          : (sorted.some(c => c.type === 'wardrobe' || c.type === 'door_bridge' || c.type === 'open_shelf_tower') ? 'wardrobe' : 'other'))))
    : 'kitchen';
  const layout = detectedCategory !== 'kitchen'
    ? (detectedCategory === 'wardrobe' ? 'wardrobe_ceiling' : 'auto')
    : ((hasB && hasC) ? 'u_shape' : ((hasB && hasIsl) ? 'l_island' : (hasB ? 'l_shape' : (hasIsl ? 'island' : 'straight'))));
  const baseCabs = sorted.filter(c => c.type === 'base' || c.type === 'corner');
  const baseDepth = baseCabs.length ? Math.round(num(baseCabs[0].depth, 560)) : Math.round(num(sorted[0]?.depth, 600));
  const wallA = Math.max(800, Math.round(num(activeRoom.width, 3200)));
  const wallBCabs = sorted.filter(c => !c.facing && normRot(c) === 270);
  const wallB = hasB ? Math.max(1200, ...wallBCabs.map(c => Math.round(num(c.z, 0) + num(c.width, 600)))) : 0;
  const wallCCabs = sorted.filter(c => !c.facing && normRot(c) === 90);
  const wallC = hasC ? Math.max(1200, ...wallCCabs.map(c => Math.round(num(c.z, 0) + num(c.width, 600)))) : 0;
  const islCabs = sorted.filter(c => !c.facing && normRot(c) === 180);
  const islandLen = hasIsl ? Math.max(900, islCabs.reduce((a, c) => a + Math.round(num(c.width, 600)), 0)) : 0;
  const ceilingSample = sorted.find(c => c.isTopBridge);
  const upperSample = sorted.find(c => c.type === 'wall' && !c.isTopBridge);
  const tallSample = sorted.find(c => c.type === 'tall');
  const lowerSample = baseCabs[0] || sorted[0];

  const modules = sorted.map(c => {
    const rot = normRot(c);
    const wall = c.facing ? 'A' : (rot === 270 ? 'B' : (rot === 90 ? 'C' : (rot === 180 ? 'ISLAND' : 'A')));
    const row = c.isTopBridge ? 'ceiling' : (c.type === 'wall' ? 'wall' : (c.type === 'tall' ? 'tall' : 'base'));
    let doorOpenType = 'hinged';
    if (c.doorOpenType === 'lift') {
      doorOpenType = (c.liftMechanism === 'aventos_hf' || num(c.doors, 1) >= 2) ? 'lift_double' : 'lift_single';
    } else if (c.doorOpenType === 'sliding') {
      doorOpenType = 'sliding';
    }
    let template = 'base_doors';
    if (NON_KITCHEN_TEMPLATES.has(c.type)) {
      if (c.type === 'wardrobe') {
        template = c.doorOpenType === 'sliding' ? 'wardrobe_sliding' : (c.mirrorDoor ? 'wardrobe_mirror' : (num(c.doors, 0) === 0 ? 'wardrobe_open' : 'wardrobe_hinged'));
      } else if (c.type === 'dresser' && num(c.cornerRadius, 0) >= 40) {
        template = 'oval_tv_unit';
      } else {
        template = c.type;
      }
    } else {
      template = c.type === 'wall'
        ? 'wall'
        : (c.type === 'tall'
          ? (c.appliance === 'fridge' ? 'tall_fridge' : 'tall_oven')
          : (c.type === 'corner' ? 'corner' : (c.appliance === 'sink' ? 'base_sink' : (num(c.drawers, 0) > 0 && num(c.doors, 0) === 0 ? 'drawers' : 'base_doors'))));
    }
    const item = {
      wall,
      row,
      template,
      name: c.name,
      width: Math.round(num(c.width, 600)),
      height: Math.round(num(c.height, 720)),
      depth: Math.round(num(c.depth, 560)),
      x: Math.round(num(c.x, 0)),
      mountY: Math.round(num(c.mountY ?? c.y, 0)),
      doors: num(c.doors, 0),
      drawers: num(c.drawers, 0),
      shelves: num(c.shelves, 0),
      doorOpenType,
      appliance: c.appliance || (c.hasCooktop ? 'cooktop' : 'none'),
      applianceColor: c.applianceColor || 'black',
      frontMatId: c.frontMatId,
      bodyMatId: c.bodyMatId
    };
    if (num(c.cornerRadius, 0) > 0) { item.cornerRadius = Math.round(num(c.cornerRadius, 0)); item.curvedEdges = c.curvedEdges || 'both'; }
    if (c.fluted || c.flutedDoors) item.fluted = true;
    if (c.mirrorDoor) item.mirrorDoor = true;
    if (c.hasLed) { item.hasLed = true; item.ledTone = c.ledTone || 'warm'; }
    if (c.hasRail) { item.hasRail = true; item.railLevels = num(c.railLevels, 1); }
    if (c.handleLength === 'long') item.handleLength = 'long';
    if (c.handleFinish) item.handleFinish = c.handleFinish;
    if (num(c.tvSizeInch, 0) > 0) item.tvSizeInch = Math.round(num(c.tvSizeInch, 0));
    if (c.type === 'door_bridge') item.openingHeight = Math.round(num(c.openingHeight, 2020));
    if (c.type === 'vanity_unit') { item.hasMirrorTop = c.hasMirrorTop !== false; item.mirrorHeight = num(c.mirrorHeight, 900); item.mirrorRadius = num(c.mirrorRadius, 130); }
    if (c.type === 'desk_unit') { item.hasHutch = Boolean(c.hasHutch); item.hutchHeight = num(c.hutchHeight, 1100); }
    if (c.type === 'glass_vitrine') item.hasAluFrame = c.hasAluFrame !== false;
    if (c.frontType && c.frontType !== 'solid') item.frontType = c.frontType;
    if (c.frameStyle) item.frameStyle = c.frameStyle;
    if (c.glassStyle) item.glassStyle = c.glassStyle;
    if (c.glassShelves) item.glassShelves = true;
    if (c.hasInteriorLed) item.hasInteriorLed = true;
    if (c.frontOverrides && Object.keys(c.frontOverrides).length > 0) item.frontOverrides = c.frontOverrides;
    if (c.facing) {
      item.facing = c.facing;
      if (c.facing === 'right' || c.facing === 'left') item._alreadyFacingSwapped = true;
    }
    if (Array.isArray(c.verticalZones) && c.verticalZones.length > 0) item.verticalZones = c.verticalZones;
    if (c.accentBand && c.accentBand.enabled !== false) item.accentBand = c.accentBand;
    if (c.handleStyle === 'recessed_pull' || c.handleStyle === 'recessed') item.handleStyle = 'recessed_pull';
    if (c.roundedFrontCorners) item.roundedFrontCorners = true;
    if (c.type === 'slat_panel') { item.slatStep = num(c.slatStep, 42); item.slatWidth = num(c.slatWidth, 24); item.backMatId = c.backMatId; }
    return item;
  });

  const json = {
    detectedCategory,
    projectName: state.meta?.projectName || 'Мебел по снимка',
    toCeiling: sorted.some(c => c.type === 'tall' && num(c.height, 0) >= num(activeRoom.height, 2600) - 220) || !!ceilingSample,
    hasTopBridge: !!ceilingSample,
    topBridgeHeight: ceilingSample ? Math.round(num(ceilingSample.height, 380)) : 380,
    hasNicheLining: activeRoom.nicheLining?.enabled !== undefined ? Boolean(activeRoom.nicheLining.enabled) : !!ceilingSample,
    nicheMatId: activeRoom.nicheLining?.matId || 'mat_backsplash_18',
    lowerFrontMatId: lowerSample?.frontMatId || state.settings.defaultFrontMatId,
    lowerBodyMatId: lowerSample?.bodyMatId || state.settings.defaultBodyMatId,
    upperFrontMatId: upperSample?.frontMatId || lowerSample?.frontMatId || state.settings.defaultFrontMatId,
    upperBodyMatId: upperSample?.bodyMatId || upperSample?.frontMatId || state.settings.defaultBodyMatId,
    topBridgeFrontMatId: ceilingSample?.frontMatId || tallSample?.frontMatId || lowerSample?.frontMatId,
    topBridgeBodyMatId: ceilingSample?.bodyMatId || ceilingSample?.frontMatId || tallSample?.bodyMatId,
    tallFrontMatId: tallSample?.frontMatId || lowerSample?.frontMatId,
    tallBodyMatId: tallSample?.bodyMatId || tallSample?.frontMatId,
    worktopMatId: activeRoom.worktop?.matId || state.settings.defaultWorktopMatId,
    backsplashMatId: activeRoom.backsplash?.matId || 'mat_backsplash_sonoma_18',
    hasUnifiedWorktop: activeRoom.worktop?.enabled !== false,
    hasBacksplash: activeRoom.backsplash?.enabled !== false,
    doorStyle: lowerSample?.doorStyle || state.settings.doorStyle || 'overlay',
    handleStyle: activeRoom.handleStyle || 'none_gola',
    handleFinish: activeRoom.handleFinish || 'black',
    modules
  };

  return {
    json,
    params: {
      layout,
      wallA,
      wallB,
      wallC,
      islandLen,
      islandDepth: Math.max(baseDepth + 40, num(activeRoom.worktop?.islandDepth, 900)),
      islandAisle: 1100,
      ceilingH: Math.round(num(activeRoom.height, 2600)),
      baseDepth,
      upperCornerSide: activeRoom.upperCornerSide || 'A',
      lowerCornerSide: activeRoom.lowerCornerSide || 'A'
    }
  };
}

/**
 * Генерира промпт за AI самопроверка: сравнява СНИМКА 1 (оригинал от клиента) със СНИМКА 2 (3D скрийншот от FixCut)
 * и връща САМО коригиран валиден JSON + кратко поле `fixesApplied`.
 */
export function buildAiSelfCheckPrompt(currentJson, params, state) {
  const matLines = (state.materials || [])
    .filter(m => ['pdch', 'mdf', 'worktop', 'glass', 'slat', 'hdf'].includes(m.category))
    .map(m => `  - "${m.id}": ${m.name} (${m.thickness} мм, ${m.category}, финиш ${m.finish || 'matte'})`)
    .join('\n');

  const isKitchenMode = !currentJson.detectedCategory || currentJson.detectedCategory === 'kitchen';

  return `Ти си Главен универсален CAD/CAM мебелен архитект. Получаваш ДВЕ изображения:
- ИЗОБРАЖЕНИЕ 1 (първото): ОРИГИНАЛНАТА снимка/скица/чертеж на клиента (ЦЕЛТА).
- ИЗОБРАЖЕНИЕ 2 (второто): ТЕКУЩИЯТ 3D рендер във FixCut Studio v4.0.

ЗАДАЧА — УНИВЕРСАЛНА AI САМОПРОВЕРКА И КОРЕКЦИЯ (СПАЗВАЙ СТРОГО РЕДА НА ПРОВЕРКИТЕ!):
ПРОВЕРКА №1 (БРОЙ СЕКЦИИ — ДОБАВЯЙ ЛИПСВАЩ МОДУЛ, НЕ ТРИЙ СЪЩЕСТВУВАЩИ!):
- Преброй ТОЧНИЯ брой вертикални секции в ОРИГИНАЛНАТА снимка (ИЗОБРАЖЕНИЕ 1) спрямо 3D скрийншота (ИЗОБРАЖЕНИЕ 2).
${isKitchenMode
    ? `- За кухня: запиши "lowerNicheCount" и "lowerNicheSequence": ["drawers"|"cooktop"|"sink"|"dishwasher"|"door"]. При липсващ долен шкаф ЗАДЪЛЖИТЕЛНО го ДОБАВИ, ВМЕСТО да триеш горни шкафове!`
    : `- За гардероб / ТВ секция / тоалетка / бюро / скрин: провери броя секции, височините, разположението на отворени ниши, антресоли, огледала, стъклени витрини, лостове и чекмеджета. НЕ добавяй кухненски плотове или уреди!`}

ПРОВЕРКА №2 (ЗАБРАНА ЗА ТРИЕНЕ НА ВЕЧЕ НАМЕРЕНИ ЕЛЕМЕНТИ, СТЪКЛЕНИ ВИТРИНИ И УРЕДИ!):
- ЗАДЪЛЖИТЕЛНО ЗАПАЗИ всички вече разпознати елементи и уреди от текущия JSON:
  • за кухни: "oven_microwave", "oven", "fridge", "cooktop", "sink", "dishwasher", "hood";
  • за стъклени вратички / витрини: провери дали витрините от оригиналната снимка са ренднати като "frontType": "glass" (с правилния "frameStyle": "alu_black"|"alu_gold"|"wood_mdf", "glassStyle": "clear"|"smoked"|"fluted"|"frosted" и "hasInteriorLed") — ЗАБРАНЕНО е да превръщаш вече разпознати стъклени вратички ("frontType": "glass" или "frontOverrides" с "glass") обратно в плътни!
  • за интериорни мебели: "slat_panel" (ламели), "tv_back_panel" (ТВ пано), "vanity_mirror" (огледало), "glass_vitrine" (стъклена витрина), "cornerRadius" (овални ъгли), "hasRail" (лостове), "mirrorDoor", "fluted" (оребрен МДФ), "hasLed"!

ПРОВЕРКА №3 (ВИЗУАЛНА ТОЧНОСТ — ФОРМИ, ВРАТИ, ФИНИШИ И СИМЕТРИЯ):
- Провери овалните/заоблени ъгли ("cornerRadius", "curvedEdges"), декоративните ламели ("slat_panel"), фрезованите врати ("fluted"), огледалата ("mirrorDoor", "vanity_mirror", "hasMirrorTop"), стъклените витрини ("glass_vitrine"), лостовете ("hasRail", "railLevels": 1|2), чекмеджетата ("drawers"), отворените ниши ("open_shelf_tower", "floating_cube"), антресолите ("row": "ceiling", макс. 1100–1200 мм), финиша (мат / висок гланц / дърво / оребрен МДФ) и дръжките ("handleStyle", "handleLength": "standard"|"long", "handleFinish": "black"|"gold"|"silver"|"wood").
- За кухни: позволи 1 цяла врата до 800 мм; колона хладилник 600 мм винаги "template": "tall_fridge", "doors": 1; 3-странна ниша ("hasNicheLining", "nicheMatId").

2. Запази зададените габаритни размери на помещението:
   - Конфигурация: ${params.layout}, Ширина / Стена А: ${params.wallA} мм${params.wallB ? `, Стена Б: ${params.wallB} мм` : ''}${params.wallC ? `, Стена В: ${params.wallC} мм` : ''}, Височина: ${params.ceilingH} мм, Дълбочина: ${params.baseDepth} мм.

НАЛИЧНИ МАТЕРИАЛИ В ПРОГРАМАТА:
${matLines}

ТЕКУЩ JSON НА ПРОЕКТА (КОРИГИРАЙ ГО ДИРЕКТНО):
${JSON.stringify(currentJson, null, 2)}

ВЪРНИ САМО ЧИСТ ВАЛИДЕН JSON ОБЕКТ (без markdown коментари извън JSON) със същата структура + задължително поле:
"fixesApplied": ["кратко описание на поправка 1 на български", "поправка 2", ...]`;
}

/**
 * Изпраща ОРИГИНАЛНАТА снимка + 3D СКРИЙНШОТА + текущия JSON към Gemini Vision API
 * за автоматично сравнение и корекция с пълна retry + fallback поддръжка.
 */
export async function reviewAndFixKitchenWithAi({
  apiKey,
  model,
  clientPhotoDataUrl,
  screenshotDataUrl,
  params = null,
  state,
  onStatus = null,
  retryDelayMs = 3000,
  maxRetries = 2
}) {
  const report = (msg) => {
    if (typeof onStatus === 'function') {
      try { onStatus(msg); } catch (e) {}
    }
  };

  const cleanKey = String(apiKey || '').trim();
  const cleanModel = cleanModelName(model) || DEFAULT_HIGH_ACCURACY_MODEL;
  if (!cleanKey) {
    throw new Error('Въведи Gemini API ключ в „AI Кухня“, за да използваш AI самопроверката.');
  }
  if (!clientPhotoDataUrl || !clientPhotoDataUrl.includes('base64,')) {
    throw new Error('Липсва качена оригинална снимка на клиента. Качи снимка през „🖼️ Снимка за сравнение“ или „📷 AI Кухня“.');
  }
  if (!screenshotDataUrl || !screenshotDataUrl.includes('base64,')) {
    throw new Error('Неуспешно заснемане на 3D екрана.');
  }

  report('🖼️ Подготовка на оригиналната снимка и 3D скрийншота...');
  const [origImg, shotImg] = await Promise.all([
    resizeImageDataUrl(clientPhotoDataUrl, 1024, 0.85),
    resizeImageDataUrl(screenshotDataUrl, 1024, 0.85)
  ]);

  const exported = exportRoomToAiJson(state);
  const effParams = Object.assign({}, exported.params, params || {}, {
    upperDoorStyle: 'auto',
    ignoreGlobalUpperDoorStyle: true
  });
  const promptText = buildAiSelfCheckPrompt(exported.json, effParams, state);

  const savedCfg = loadAiSettings();
  const modelChain = buildFallbackModelChain(cleanModel, savedCfg.availableModels);

  const res = await callGeminiWithRetryAndFallback({
    apiKey: cleanKey,
    modelChain,
    stepLabel: '🔍 AI сравнява оригиналната снимка с 3D проекта',
    onStatus: report,
    retryDelayMs,
    maxRetries,
    payload: {
      contents: [
        {
          parts: [
            { text: promptText },
            { inline_data: { mime_type: origImg.mimeType || 'image/jpeg', data: origImg.dataUrl.split('base64,')[1] || '' } },
            { inline_data: { mime_type: shotImg.mimeType || 'image/jpeg', data: shotImg.dataUrl.split('base64,')[1] || '' } }
          ]
        }
      ],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json'
      }
    }
  });

  const parsedRaw = extractJsonFromAiResponse(res.textOut);
  const restoredNotes = preserveExistingAppliancesInSelfCheck(
    exported.json.modules || [],
    Array.isArray(parsedRaw.modules) ? parsedRaw.modules : []
  );
  const fixesApplied = [
    ...(Array.isArray(parsedRaw.fixesApplied)
      ? parsedRaw.fixesApplied.map(s => String(s || '').trim()).filter(Boolean).slice(0, 6)
      : []),
    ...restoredNotes
  ];

  const result = parseAndFitAiKitchen(parsedRaw, effParams, state);
  return {
    rawJsonText: JSON.stringify(parsedRaw, null, 2),
    result,
    fixesApplied,
    usedModel: res.usedModel
  };
}

/**
 * ЗАЩИТА ПРИ AI САМОПРОВЕРКА:
 * Не позволява „Сравни и доизкусури с AI“ случайно да изтрие вече намерен уред
 * (напр. `oven_microwave` в лявата колона, `fridge` в дясната колона, `cooktop`, `sink`, `dishwasher`, `hood`),
 * който е съществувал в проекта преди самопроверката.
 */
export function preserveExistingAppliancesInSelfCheck(prevModules = [], nextModules = []) {
  if (!Array.isArray(prevModules) || !Array.isArray(nextModules) || !nextModules.length) return [];
  const notes = [];
  const normApp = (m) => {
    const a = String(m?.appliance || '').toLowerCase().trim();
    return a === 'hob' ? 'cooktop' : a;
  };
  const normRow = (m) => String(m?.row || m?.template || '').toLowerCase().trim();
  const isTall = (m) => ['tall', 'tall_oven', 'tall_appliance', 'tall_fridge'].includes(normRow(m));
  const isBase = (m) => ['base', 'base_doors', 'base_sink', 'drawers'].includes(normRow(m));
  const isWall = (m) => normRow(m) === 'wall' && !m.isTopBridge;

  // 1) Пазим уредите във високите колони (oven_microwave, oven, fridge) по позиция (лява / дясна колона)
  const prevTalls = prevModules.filter(isTall);
  const nextTalls = nextModules.filter(isTall);
  prevTalls.forEach((pt, idx) => {
    const app = normApp(pt);
    if (!['oven_microwave', 'oven', 'fridge'].includes(app)) return;
    const stillExists = nextTalls.some(nt => normApp(nt) === app || (app === 'oven_microwave' && normApp(nt) === 'oven'));
    if (stillExists) return;
    const target = nextTalls[idx] || (idx === 0 ? nextTalls[0] : nextTalls[nextTalls.length - 1]);
    if (target) {
      target.appliance = app;
      if (pt.applianceColor && !target.applianceColor) target.applianceColor = pt.applianceColor;
      if (app === 'fridge') {
        target.template = 'tall_fridge';
        target.doors = 1;
      }
      notes.push(`Запазен уредът „${app}“ в колоната (${target.name || 'Колона'})`);
    }
  });

  // 2) Пазим основните уреди в долния ред (cooktop, sink, dishwasher) и аспиратора (hood) в горния ред
  const prevBases = prevModules.filter(isBase);
  const nextBases = nextModules.filter(isBase);
  ['cooktop', 'sink', 'dishwasher'].forEach(app => {
    const prevIdx = prevBases.findIndex(m => normApp(m) === app);
    if (prevIdx < 0) return;
    if (nextBases.some(m => normApp(m) === app)) return;
    const clampedIdx = Math.min(nextBases.length - 1, Math.max(0, prevIdx));
    const cand = nextBases[clampedIdx] && (!normApp(nextBases[clampedIdx]) || normApp(nextBases[clampedIdx]) === 'none')
      ? nextBases[clampedIdx]
      : nextBases.find(m => !normApp(m) || normApp(m) === 'none');
    if (cand) {
      cand.appliance = app;
      if (app === 'cooktop') cand.hasCooktop = true;
      if (app === 'dishwasher') { cand.doors = 1; cand.drawers = 0; cand.width = 600; }
      notes.push(`Запазен уредът „${app}“ в долния ред`);
    }
  });

  const prevHasHood = prevModules.some(m => isWall(m) && normApp(m) === 'hood');
  const nextWalls = nextModules.filter(isWall);
  if (prevHasHood && nextWalls.length && !nextWalls.some(m => normApp(m) === 'hood')) {
    const cookIdx = nextBases.findIndex(m => normApp(m) === 'cooktop');
    const targetWall = nextWalls[Math.min(nextWalls.length - 1, Math.max(0, cookIdx >= 0 ? cookIdx : 0))];
    if (targetWall) targetWall.appliance = 'hood';
  }

  // 3) Универсална защита за не-кухненски елементи (ламели, ТВ пана, огледала, стъклени витрини, лостове, овални ъгли)
  const keyFeatureTpls = [
    { tpl: 'slat_panel', label: 'Ламелен панел' },
    { tpl: 'tv_back_panel', label: 'ТВ гръб пано' },
    { tpl: 'vanity_mirror', label: 'Тоалетно LED огледало' },
    { tpl: 'glass_vitrine', label: 'Стъклена витрина' }
  ];
  keyFeatureTpls.forEach(({ tpl, label }) => {
    const prevFeat = prevModules.find(m => String(m?.template || '').toLowerCase() === tpl);
    if (!prevFeat) return;
    if (!nextModules.some(m => String(m?.template || '').toLowerCase() === tpl)) {
      nextModules.push(Object.assign({}, prevFeat));
      notes.push(`Запазен ключовият елемент „${label}“`);
    }
  });
  if (prevModules.some(m => m.hasRail) && !nextModules.some(m => m.hasRail)) {
    const wMod = nextModules.find(m => /wardrobe/i.test(String(m?.template || '')));
    if (wMod) { wMod.hasRail = true; notes.push('Запазен лостът за дрехи в гардероба'); }
  }
  if (prevModules.some(m => m.mirrorDoor) && !nextModules.some(m => m.mirrorDoor)) {
    const wMod = nextModules.find(m => /wardrobe/i.test(String(m?.template || '')));
    if (wMod) { wMod.mirrorDoor = true; notes.push('Запазена огледалната врата'); }
  }
  // ЗАБРАНА за превръщане на вече разпознати стъклени вратички (frontType: "glass" / frontOverrides) обратно в плътни!
  prevModules.forEach((pm, idx) => {
    const hasGlassOv = pm?.frontOverrides && Object.values(pm.frontOverrides).some(v => v?.frontType === 'glass');
    if (pm?.frontType !== 'glass' && !hasGlassOv) return;
    const target = nextModules[idx] || nextModules.find(nm => nm.wall === pm.wall && nm.row === pm.row && nm.name === pm.name);
    if (!target) return;
    const targetHasGlassOv = target.frontOverrides && Object.values(target.frontOverrides).some(v => v?.frontType === 'glass');
    if (pm.frontType === 'glass' && target.frontType !== 'glass') {
      target.frontType = 'glass';
      if (pm.frameStyle && !target.frameStyle) target.frameStyle = pm.frameStyle;
      if (pm.glassStyle && !target.glassStyle) target.glassStyle = pm.glassStyle;
      if (pm.hasInteriorLed) target.hasInteriorLed = true;
      if (pm.glassShelves) target.glassShelves = true;
      notes.push(`Запазена стъклената витрина на „${target.name || pm.name}“`);
    }
    if (hasGlassOv && !targetHasGlassOv) {
      target.frontOverrides = Object.assign({}, pm.frontOverrides, target.frontOverrides || {});
      notes.push(`Запазени индивидуалните стъклени вратички на „${target.name || pm.name}“`);
    }
  });

  return notes;
}

/**
 * Разпределя точна дължина `total` между `count` модула симетрично със закръгляне до 10 мм или 5 мм,
 * гарантирайки 0 мм отклонение от общия габарит.
 */
function distributeSymmetricCleanStep(total, count) {
  const n = Math.max(1, count);
  const T = Math.round(total);
  if (n === 1) return [T];

  // 1) Пробваме стъпка 10 мм (напр. 2200 / 4 -> 550, 550, 550, 550; 2220 / 4 -> 550, 560, 560, 550)
  for (const step of [10, 5]) {
    if (T % step === 0) {
      const units = T / step;
      const baseU = Math.floor(units / n);
      const remU = units - baseU * n;
      const arr = new Array(n).fill(baseU * step);
      // Разпределяме остатъка симетрично от центъра навън
      const order = [];
      let l = Math.floor((n - 1) / 2);
      let r = l + 1;
      while (order.length < n) {
        if (l >= 0) order.push(l--);
        if (r < n) order.push(r++);
      }
      for (let i = 0; i < remU; i++) {
        arr[order[i]] += step;
      }
      return arr;
    }
  }
  return distributeSymmetrically(T, n);
}

/**
 * Бутон „📐 Подравни симетрията (1 клик)“ — работи директно върху активната стая (Undo-безопасно):
 * - По всяка стена (A, B, C и Остров) пази непроменени фиксираните модули (колони 600 мм, съдомиялна 450/600 мм,
 *   вградена фурна, ъглови модули, бленди и модули с `fixedWidth: true`).
 * - Изравнява ширините на съседните обикновени долни шкафове между фиксираните модули до чисти симетрични
 *   стойности (стъпка 10/5 мм), запазвайки точния габарит на стената до 0 мм.
 * - Синхронизира вертикалните фуги на горния ред (wall) и антресола (ceiling) по X/Z линиите на долния ред.
 */
export function alignRoomSymmetry(state) {
  const rooms = Array.isArray(state.rooms) && state.rooms.length ? state.rooms : [state.room];
  const activeRoom = rooms.find(r => r.id === state.ui?.activeRoomId) || rooms[0];
  const roomCabs = (state.cabinets || []).filter(c => c.roomId === activeRoom.id);
  if (!roomCabs.length) {
    return { changedCount: 0, summary: 'Няма модули в активната стая.' };
  }

  const normRot = (c) => ((num(c.rotY, 0) % 360) + 360) % 360;
  const isFixedBase = (c) => (
    Boolean(c.fixedWidth) ||
    c.type === 'tall' ||
    c.type === 'corner' ||
    c.type === 'custom' ||
    num(c.blindWidth, 0) > 0 ||
    c.appliance === 'dishwasher' ||
    (c.type === 'base' && c.appliance === 'oven')
  );

  const wallDefs = [
    { name: 'Стена А', rot: 0, axis: 'x' },
    { name: 'Стена Б', rot: 270, axis: 'z' },
    { name: 'Стена В', rot: 90, axis: 'z' },
    { name: 'Остров', rot: 180, axis: 'x' }
  ];

  let changedCount = 0;
  const details = [];

  wallDefs.forEach(({ name, rot, axis }) => {
    const wCabs = roomCabs.filter(c => normRot(c) === rot);
    if (!wCabs.length) return;

    const lower = wCabs
      .filter(c => c.type === 'base' || c.type === 'corner' || c.type === 'tall' || (c.type === 'custom' && num(c.y, 0) < 400))
      .sort((a, b) => num(a[axis], 0) - num(b[axis], 0));
    const upper = wCabs
      .filter(c => (c.type === 'wall' && !c.isTopBridge) || (c.type === 'custom' && num(c.y, 0) >= 400 && num(c.y, 0) < 1900))
      .sort((a, b) => num(a[axis], 0) - num(b[axis], 0));
    const ceiling = wCabs
      .filter(c => Boolean(c.isTopBridge))
      .sort((a, b) => num(a[axis], 0) - num(b[axis], 0));

    // 1) Долен ред: групираме съседни регулируеми шкафове между фиксираните модули и ги изравняваме симетрично
    if (lower.length > 0) {
      let i = 0;
      while (i < lower.length) {
        if (isFixedBase(lower[i])) { i++; continue; }
        const run = [];
        let j = i;
        while (j < lower.length && !isFixedBase(lower[j])) {
          if (run.length > 0) {
            const prev = run[run.length - 1];
            const gap = num(lower[j][axis], 0) - (num(prev[axis], 0) + num(prev.width, 0));
            if (gap > 80) break; // Разделена секция (напр. проход/врата) -> отделна група
          }
          run.push(lower[j]);
          j++;
        }
        if (run.length >= 2) {
          const runStart = Math.round(num(run[0][axis], 0));
          const runEnd = Math.round(num(run[run.length - 1][axis], 0) + num(run[run.length - 1].width, 0));
          const span = Math.max(run.length * 250, runEnd - runStart);
          const newWidths = distributeSymmetricCleanStep(span, run.length);
          let cursor = runStart;
          run.forEach((cab, idx) => {
            const nw = newWidths[idx];
            if (Math.round(num(cab.width, 0)) !== nw || Math.round(num(cab[axis], 0)) !== cursor) {
              cab.width = nw;
              cab[axis] = cursor;
              changedCount++;
            }
            cursor += nw;
          });
          details.push(`${name} долен ред: ${newWidths.join('+')} мм`);
        }
        i = j;
      }
    }

    // 2) Горен ред (wall): синхронизираме вертикалните фуги по X/Z линиите на долния ред
    const alignOverlayRow = (rowCabs, isCeilingRow, rowLabel) => {
      if (!rowCabs.length || !lower.length) return;
      const isFixedOver = (c) => Boolean(c.fixedWidth) || c.type === 'custom' || num(c.blindWidth, 0) > 0;
      let i = 0;
      while (i < rowCabs.length) {
        if (isFixedOver(rowCabs[i])) { i++; continue; }
        const run = [];
        let j = i;
        while (j < rowCabs.length && !isFixedOver(rowCabs[j])) {
          if (run.length > 0) {
            const prev = run[run.length - 1];
            const gap = num(rowCabs[j][axis], 0) - (num(prev[axis], 0) + num(prev.width, 0));
            if (gap > 80) break;
          }
          run.push(rowCabs[j]);
          j++;
        }
        if (run.length >= 2) {
          const runStart = Math.round(num(run[0][axis], 0));
          const runEnd = Math.round(num(run[run.length - 1][axis], 0) + num(run[run.length - 1].width, 0));
          const span = Math.max(300, runEnd - runStart);

          // Избираме референтната мрежа от фуги: за антресол -> горния ред (или долния), за горен ред -> долния ред
          let refSeams = isCeilingRow
            ? extractRowSeams(upper, axis, runStart, runEnd)
            : extractRowSeams(lower, axis, runStart, runEnd);
          if (refSeams.length < 3 && isCeilingRow) {
            refSeams = extractRowSeams(lower, axis, runStart, runEnd);
          }

          if (refSeams.length >= 3) {
            const clones = run.map(c => Object.assign({}, c));
            const aligned = alignRowSeamsToGrid(
              clones,
              span,
              refSeams,
              { minW: isCeilingRow ? 320 : 260, maxW: isCeilingRow ? 1650 : 1200, isCeiling: isCeilingRow }
            );
            let cursor = runStart;
            run.forEach((cab, idx) => {
              const nw = Math.round(num(aligned[idx].width, cab.width));
              if (Math.round(num(cab.width, 0)) !== nw || Math.round(num(cab[axis], 0)) !== cursor) {
                cab.width = nw;
                cab[axis] = cursor;
                changedCount++;
              }
              cursor += nw;
            });
            details.push(`${name} ${rowLabel}: ${run.map(c => c.width).join('+')} мм`);
          } else {
            // Ако няма припокриващ се долен ред, изравняваме самия горен ред симетрично
            const newWidths = distributeSymmetricCleanStep(span, run.length);
            let cursor = runStart;
            run.forEach((cab, idx) => {
              const nw = newWidths[idx];
              if (Math.round(num(cab.width, 0)) !== nw || Math.round(num(cab[axis], 0)) !== cursor) {
                cab.width = nw;
                cab[axis] = cursor;
                changedCount++;
              }
              cursor += nw;
            });
          }
        }
        i = j;
      }
    };

    alignOverlayRow(upper, false, 'горен ред');
    alignOverlayRow(ceiling, true, 'антресол');
    syncHoodOverCooktop(lower, upper, axis);
  });

  return {
    changedCount,
    summary: details.length ? details.join(' • ') : 'Всички модули вече са симетрични и подравнени.'
  };
}
