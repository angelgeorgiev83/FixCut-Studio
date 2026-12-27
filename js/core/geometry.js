/**
 * FixCut Studio v4.0 — Параметричен CAD/CAM генератор на детайли и 3D геометрия
 * Единен източник на истина за 2D CAD, 3D WebGL, списък детайли, кант и гилотинен разкрой.
 */

import { getMaterialById } from './materials.js';
import { num } from './store.js';

function snap32(val, enabled) {
  if (!enabled) return Math.round(val);
  return Math.max(32, Math.round(val / 32) * 32);
}

function round1(v) {
  return Math.round((num(v, 0) + Number.EPSILON) * 10) / 10;
}

export function hingesPerDoorAuto(doorSpanMm) {
  if (doorSpanMm <= 900) return 2;
  if (doorSpanMm <= 1500) return 3;
  if (doorSpanMm <= 2000) return 4;
  return 5;
}

export function liftHingesPerDoorAuto(doorWidthMm) {
  if (doorWidthMm <= 600) return 2;
  if (doorWidthMm <= 900) return 3;
  return 4;
}

export function liftMechanismMeta(code) {
  if (code === 'aventos_hk') {
    return {
      code: 'aventos_hk',
      label: 'Повдигащ механизъм тип AVENTOS HK',
      shortLabel: 'AVENTOS HK',
      hwKey: 'lift_aventos_hk',
      usesTopHinges: false,
      isBiFold: false,
      unitsPerDoor: 1,
      price: 48.00,
      note: '1 к-т повдигащ механизъм на врата (ляв + десен) — спира плавно във всяка позиция, без нужда от горни панти.'
    };
  }
  if (code === 'aventos_hf') {
    return {
      code: 'aventos_hf',
      label: 'Сгъваем механизъм тип AVENTOS HF (2 врати)',
      shortLabel: 'AVENTOS HF',
      hwKey: 'lift_aventos_hf',
      usesTopHinges: true,
      isBiFold: true,
      unitsPerCab: 1,
      price: 92.00,
      note: 'Сгъва 2 хоризонтални врати нагоре като хармоника — 1 к-т AVENTOS HF + горни панти и средни сгъваеми панти.'
    };
  }
  return {
    code: 'gas',
    label: 'Газови амортисьори (2 бр./врата + горни панти)',
    shortLabel: 'Газови аморт.',
    hwKey: 'lift_gas',
    usesTopHinges: true,
    isBiFold: false,
    unitsPerDoor: 2,
    price: 4.50,
    note: 'По 2 газови амортисьора (80–120N) + стандартни панти на горния кант за всяка вдигаща врата.'
  };
}

export function doorStyleMeta(style) {
  if (style === 'inset') {
    return { code: 'inset', label: 'Открит кант (вътрешни врати)', hingeName: 'Криви панти (открит кант)', hingeKey: 'hinges_inset' };
  }
  if (style === 'half_overlay') {
    return { code: 'half_overlay', label: 'Полуоткрит кант (полувъншни)', hingeName: 'Полукриви панти (полуоткрит кант)', hingeKey: 'hinges_half' };
  }
  return { code: 'overlay', label: 'Закрит кант (външни врати)', hingeName: 'Прави панти (закрит кант)', hingeKey: 'hinges_overlay' };
}

export function glassHingeMeta(type) {
  if (type === 'drill26') {
    return {
      code: 'drill26',
      label: 'Панти за стъкло с отвор Ø26 мм (+ капачка)',
      hwKey: 'hinges_glass_26',
      price: 4.20,
      forcesInset: false,
      note: 'Изисква разпробиване на отвор Ø26 мм в стъклото (4–6 мм). Става за открит, полуоткрит и закрит кант.'
    };
  }
  if (type === 'cristallo') {
    return {
      code: 'cristallo',
      label: 'Blum CRISTALLO (с UV-лепена планка, без пробиване)',
      hwKey: 'hinges_glass_cristallo',
      price: 12.50,
      forcesInset: false,
      note: 'Лепи се с UV лепило без дупчене (4–6 мм стъкло). Мин. фуга 2.5 мм. Става за открит и закрит кант.'
    };
  }
  return {
    code: 'clamp',
    label: 'Шнаперни / Щипкови панти за стъкло (без пробиване)',
    hwKey: 'hinges_glass_clamp',
    price: 4.90,
    forcesInset: true,
    note: 'Хващат стъклото (4–6 мм) с винт и гумени подложки без пробиване — ВИНАГИ за открит кант (вътрешни врати, мин. фуга 3 мм).'
  };
}

/**
 * Точен инженерeн калкулатор за вратички (ПДЧ/МДФ или Стъкло 4–6 мм), кант, фуги и панти:
 * Гарантира точно равенство: [видими страници] + N×(ПДЧ/Стъкло + кант) + [всички фуги] = W (и H)
 */
export function computeDoorSpecs(cab, state, dims = null) {
  const s = state.settings;
  const bodyMat = getMaterialById(state.materials, cab.bodyMatId || s.defaultBodyMatId);
  const t = Math.max(8, num(bodyMat.thickness, 18));
  const W = dims ? dims.W : Math.max(120, num(cab.width, 600));
  const H = dims ? dims.H : Math.max(120, num(cab.height, 720));
  const doors = Math.max(0, Math.floor(num(cab.doors, 0)));
  const drawers = Math.max(0, Math.floor(num(cab.drawers, 0)));

  const isGlass = cab.doorMaterialType === 'glass';
  const gHinge = isGlass ? glassHingeMeta(cab.glassHingeType || 'clamp') : null;

  // Шнаперните панти за стъкло са винаги за открит кант (вътрешни врати)
  const rawStyle = cab.doorStyle || s.doorStyle || 'overlay';
  const style = (isGlass && gHinge.forcesInset) ? 'inset' : rawStyle;

  const minGlassGap = isGlass ? (gHinge.code === 'clamp' ? 3 : 2.5) : 0;
  const gapIn = Math.max(minGlassGap, num(cab.doorGapInner ?? (isGlass ? minGlassGap : s.doorGapInner), 2));
  const gapOut = Math.max(minGlassGap, num(cab.doorGapOuter ?? (isGlass ? minGlassGap : s.doorGapOuter), 2));

  // Стъклото няма ABS кант (има полиран ръб -> 0 мм приспадане)
  const edgeMm = isGlass ? 0 : num(cab.doorEdgeMm ?? 2, 2);
  const deduct = !isGlass && !!s.deductEdgeFromCut && edgeMm >= num(s.deductMinEdgeMm, 0.5);
  const edgeDeductSide = deduct ? edgeMm : 0;

  // Видима част от корпуса (страници/дъно/таван) според вида кант
  const visibleSideEach = style === 'inset' ? t : (style === 'half_overlay' ? round1(t / 2) : 0);
  const visibleHorizEach = style === 'inset' ? t : (style === 'half_overlay' ? round1(t / 2) : 0);

  const availW = Math.max(60, round1(W - 2 * visibleSideEach));
  const availH = Math.max(60, round1(H - 2 * visibleHorizEach));

  const isSliding = cab.doorOpenType === 'sliding';
  const isLift = cab.doorOpenType === 'lift';
  const liftMech = isLift ? liftMechanismMeta(cab.liftMechanism || 'gas') : null;

  // При вдигащи нагоре врати, вратите са подредени ХОРИЗОНТАЛНО (една над друга), а не една до друга!
  const totalGapsW = doors > 0
    ? (isLift ? round1(2 * gapOut) : round1(2 * gapOut + Math.max(0, doors - 1) * gapIn))
    : 0;
  const totalGapsH = (doors > 0 && isLift)
    ? round1(2 * gapOut + Math.max(0, doors - 1) * gapIn)
    : round1(2 * gapOut);

  const finW = doors > 0
    ? (isLift ? Math.max(80, round1(availW - totalGapsW)) : Math.max(40, round1((availW - totalGapsW) / doors)))
    : 0;
  const finH = doors > 0
    ? (isLift ? Math.max(80, round1((availH - totalGapsH) / doors)) : Math.max(60, round1(availH - totalGapsH)))
    : 0;
  const cutW = doors > 0 ? Math.max(30, round1(finW - 2 * edgeDeductSide)) : 0;
  const cutH = doors > 0 ? Math.max(40, round1(finH - 2 * edgeDeductSide)) : 0;

  // Проверка на сумата по ширина и височина
  const checkSumW = doors > 0
    ? (isLift
      ? round1(2 * visibleSideEach + (cutW + 2 * edgeDeductSide) + totalGapsW)
      : round1(2 * visibleSideEach + doors * (cutW + 2 * edgeDeductSide) + totalGapsW))
    : W;
  const checkSumH = doors > 0
    ? (isLift
      ? round1(2 * visibleHorizEach + doors * (cutH + 2 * edgeDeductSide) + totalGapsH)
      : round1(2 * visibleHorizEach + (cutH + 2 * edgeDeductSide) + totalGapsH))
    : H;

  const autoHinges = isLift ? liftHingesPerDoorAuto(finW || W) : hingesPerDoorAuto(finH || H);
  const perDoorHinges = num(cab.hingesPerDoor, 0) > 0 ? Math.floor(num(cab.hingesPerDoor)) : autoHinges;
  let totalHinges = 0;
  if (!isSliding && doors > 0) {
    if (isLift) {
      if (!liftMech.usesTopHinges) totalHinges = 0;
      else if (liftMech.isBiFold) totalHinges = perDoorHinges; // Горните панти са на горната врата (+ отделно средни панти)
      else totalHinges = doors * perDoorHinges;
    } else {
      totalHinges = doors * perDoorHinges;
    }
  }

  const baseMeta = doorStyleMeta(style);
  const meta = isGlass
    ? { code: style, label: `${baseMeta.label} • Стъкло`, hingeName: gHinge.label, hingeKey: gHinge.hwKey }
    : baseMeta;

  return {
    isGlass,
    glassHinge: gHinge,
    isLift,
    liftMech,
    style,
    meta,
    t,
    W,
    H,
    doors,
    drawers,
    gapIn,
    gapOut,
    edgeMm,
    edgeDeductSide,
    visibleSideEach,
    visibleHorizEach,
    availW,
    availH,
    totalGapsW,
    totalGapsH,
    finW,
    finH,
    cutW,
    cutH,
    checkSumW,
    checkSumH,
    autoHinges,
    perDoorHinges,
    totalHinges,
    isSliding
  };
}

/**
 * Корекция за дебелината на канта при рязане:
 * - Кантовете по Д1/Д2 (l1, l2) са залепени по дължината и УВЕЛИЧАВАТ ширината (W).
 * - Кантовете по Ш1/Ш2 (w1, w2) са залепени по ширината и УВЕЛИЧАВАТ дължината (L).
 */
export function computeCutDimensions(finLen, finWid, edge, settings) {
  const deduct = !!settings.deductEdgeFromCut;
  const minEdge = num(settings.deductMinEdgeMm, 1.5);
  const dVal = (e) => (deduct && num(e, 0) >= minEdge) ? num(e, 0) : 0;

  const cutLen = Math.max(20, round1(finLen - dVal(edge.w1) - dVal(edge.w2)));
  const cutWid = Math.max(20, round1(finWid - dVal(edge.l1) - dVal(edge.l2)));
  return { cutLen, cutWid };
}

export function computeEdgeMeters(finLen, finWid, qty, edge, wastePct = 0) {
  let e08Mm = 0;
  let e20Mm = 0;
  const add = (sideMm, val) => {
    const v = num(val, 0);
    if (v > 0 && v < 1.5) e08Mm += sideMm;
    else if (v >= 1.5) e20Mm += sideMm;
  };
  add(finLen, edge.l1);
  add(finLen, edge.l2);
  add(finWid, edge.w1);
  add(finWid, edge.w2);

  const mult = 1 + Math.max(0, num(wastePct, 0)) / 100;
  const edge08Lm = +((e08Mm * qty * mult) / 1000).toFixed(2);
  const edge20Lm = +((e20Mm * qty * mult) / 1000).toFixed(2);
  const edge08Net = +((e08Mm * qty) / 1000).toFixed(2);
  const edge20Net = +((e20Mm * qty) / 1000).toFixed(2);
  return { edge08Lm, edge20Lm, edge08Net, edge20Net };
}

const LEGACY_HANDLE_POS_MAP = {
  default: 'auto',
  h_bottom: 'h_bottom_center',
  horiz_bottom: 'h_bottom_center',
  h_top: 'h_top_center',
  horiz_top: 'h_top_center',
  v_left: 'v_left_center',
  vert_left: 'v_left_center',
  v_right: 'v_right_center',
  vert_right: 'v_right_center'
};

export const VALID_PART_HANDLE_POS = new Set([
  'auto', 'none',
  'h_top_left', 'h_top_center', 'h_top_right',
  'h_bottom_left', 'h_bottom_center', 'h_bottom_right',
  'v_left_top', 'v_left_center', 'v_left_bottom',
  'v_right_top', 'v_right_center', 'v_right_bottom'
]);

export function normalizePartHandlePos(rawVal) {
  const s = String(rawVal || '').trim().toLowerCase();
  if (!s) return 'auto';
  const mapped = LEGACY_HANDLE_POS_MAP[s] || s;
  return VALID_PART_HANDLE_POS.has(mapped) ? mapped : 'auto';
}

export const VALID_FRAME_STYLES = new Set(['alu_black', 'alu_gold', 'wood_mdf']);
export const VALID_GLASS_STYLES = new Set(['clear', 'smoked', 'fluted', 'frosted']);

export function getFrameStyleMeta(style) {
  const s = VALID_FRAME_STYLES.has(style) ? style : 'alu_black';
  if (s === 'alu_gold') return { code: 'alu_gold', label: 'Алум. златна / шампанско (20 мм)', widthMm: 20, isAlu: true };
  if (s === 'wood_mdf') return { code: 'wood_mdf', label: 'Дървена / МДФ рамка (55 мм)', widthMm: 55, isAlu: false };
  return { code: 'alu_black', label: 'Алум. черна (20 мм)', widthMm: 20, isAlu: true };
}

export function getGlassStyleMeta(style) {
  const s = VALID_GLASS_STYLES.has(style) ? style : 'clear';
  if (s === 'smoked') return { code: 'smoked', label: 'Опушено сиво / бронз' };
  if (s === 'fluted') return { code: 'fluted', label: 'Рифеловано (Fluted)' };
  if (s === 'frosted') return { code: 'frosted', label: 'Матирано' };
  return { code: 'clear', label: 'Прозрачно' };
}

/**
 * Връща строго изолираната индивидуална настройка за една конкретна вратичка / чело (`frontKey`).
 * Чете строго от `cab.frontOverrides[frontKey]`. Забранено е споделяне на `partOverrides` между няколко вратички.
 */
export function getFrontOverride(cab, frontKey, state = null, partKey = '', allowLegacyPartOverride = false) {
  let fo = (cab?.frontOverrides && frontKey) ? cab.frontOverrides[frontKey] : null;
  // Обратна съвместимост за двуклапни шкафове (стари проекти с upper/lower -> flap_top/flap_bottom)
  if (!fo && cab?.frontOverrides) {
    if (frontKey === 'flap_top' && cab.frontOverrides.upper) fo = cab.frontOverrides.upper;
    else if (frontKey === 'flap_bottom' && cab.frontOverrides.lower) fo = cab.frontOverrides.lower;
  }
  const hidden = Boolean(fo?.hidden);
  let rawPos = '';
  if (fo && (fo.handlePos || fo.handleMode)) {
    if (fo.handleMode === 'none') rawPos = 'none';
    else if (fo.handlePos) rawPos = fo.handlePos;
    else if (fo.handleMode === 'h') rawPos = 'h_bottom_center';
    else if (fo.handleMode === 'v') rawPos = 'v_left_center';
    else rawPos = fo.handleMode;
  } else if (allowLegacyPartOverride && state && partKey && state.partOverrides?.[partKey]) {
    rawPos = state.partOverrides[partKey].handlePos || state.partOverrides[partKey].handleMode || '';
  }
  const handlePos = normalizePartHandlePos(rawPos);
  const handleMode = handlePos === 'none'
    ? 'none'
    : (handlePos.startsWith('h_') ? 'h' : (handlePos.startsWith('v_') ? 'v' : 'auto'));

  let frontType = 'solid';
  if (fo && ['solid', 'glass', 'mirror'].includes(fo.frontType)) {
    frontType = fo.frontType;
  } else if (cab?.frontType === 'glass' || cab?.type === 'glass_vitrine' || cab?.doorMaterialType === 'glass') {
    frontType = 'glass';
  } else if (cab?.frontType === 'mirror' || cab?.doorMaterialType === 'mirror') {
    frontType = 'mirror';
  }

  const rawFrame = fo?.frameStyle || cab?.frameStyle || 'alu_black';
  const frameStyle = VALID_FRAME_STYLES.has(rawFrame) ? rawFrame : 'alu_black';
  const rawGlass = fo?.glassStyle || cab?.glassStyle || 'clear';
  const glassStyle = VALID_GLASS_STYLES.has(rawGlass) ? rawGlass : 'clear';

  return { hidden, handleMode, handlePos, frontType, frameStyle, glassStyle };
}

/**
 * ЕДИНЕН ИЗТОЧНИК НА ИСТИНАТА за позиционирането на дръжката на ВСЯКА отделна вратичка / чело в Three.js.
 * Всички клонове (антресолна врата, горна/долна на колони, хладилник, шкафове, гардероби, чекмеджета)
 * минават САМО през тази функция — без никакви hardcoded изключения!
 *
 * @param {object} cab - Модулът от state.cabinets
 * @param {string} frontKey - Уникалният ключ на конкретната вратичка (напр. 'antresol', 'upper', 'lower', 'door_0', 'drawer_0')
 * @param {{ w: number, h: number, d: number, isVitrineDoor?: boolean, vitrineFrameT?: number }} doorDims - Локални размери в метри
 * @param {object} ctx - Контекст { state, partKey, isDrawer, animType, splitPos, isSingleBoxPart }
 * @returns {null | { orient: string, pos: string, isHoriz: boolean, isMinimalEdge: boolean, hLen: number, geoDims: [number, number, number], hx: number, hy: number, hz: number }}
 */
export function resolveFrontHandle(cab, frontKey, doorDims, ctx = {}) {
  const w = Math.max(0.02, num(doorDims?.w, 0.4));
  const h = Math.max(0.02, num(doorDims?.h, 0.4));
  const d = Math.max(0.012, num(doorDims?.d, 0.018));
  const isVitrineDoor = Boolean(doorDims?.isVitrineDoor);
  const vitrineFrameT = Math.max(0, num(doorDims?.vitrineFrameT, 0));

  const isDrawer = Boolean(ctx.isDrawer);
  const animType = String(ctx.animType || '');
  const splitPos = String(ctx.splitPos || '');
  const isLiftDoor = animType.startsWith('door-lift');
  const isBiFoldTop = animType === 'door-lift-bifold-top';
  const isTopCap = splitPos === 'topcap' || frontKey === 'antresol';

  // 1) Четем СТРОГО индивидуалната настройка за този frontKey
  const ov = getFrontOverride(cab, frontKey, ctx.state || null, ctx.partKey || '', Boolean(ctx.isSingleBoxPart));

  // 2) Изрично „Без дръжка“ за този frontKey -> НЕ създавай меш за дръжката!
  if (ov.handleMode === 'none' || ov.handlePos === 'none') {
    return null;
  }

  // Реалистичен отстъп от ръбовете (при витрина — винаги точно върху профила на рамката!)
  const edgeOffCross = isVitrineDoor ? (vitrineFrameT / 2) : 0.040;
  const edgeOffAlong = isVitrineDoor ? Math.max(vitrineFrameT * 0.65, 0.028) : 0.035;

  // 3) Изрична индивидуална позиция ('h' или 'v' — 12 позиции): СТРОГО по ov.handlePos, БЕЗ влияние от cab.handlePos / isTopCap!
  if (ov.handleMode === 'h' || ov.handleMode === 'v') {
    const isHoriz = ov.handleMode === 'h';
    const hLen = isHoriz
      ? Math.min(0.18, Math.max(0.055, Math.min(w - 0.07, w * 0.44)))
      : Math.min(0.17, Math.max(0.055, Math.min(h - 0.07, h * 0.34)));
    const geoDims = isHoriz ? [hLen, 0.012, 0.022] : [0.013, hLen, 0.024];

    let hx = 0;
    let hy = 0;
    if (isHoriz) {
      const maxOffX = Math.max(0, w / 2 - (hLen / 2 + edgeOffAlong));
      const maxOffY = Math.max(0, h / 2 - edgeOffCross);
      if (ov.handlePos.endsWith('_left')) hx = -maxOffX;
      else if (ov.handlePos.endsWith('_right')) hx = maxOffX;
      else hx = 0;
      hy = ov.handlePos.startsWith('h_top_') ? maxOffY : -maxOffY;
    } else {
      const maxOffX = Math.max(0, w / 2 - edgeOffCross);
      const maxOffY = Math.max(0, h / 2 - (hLen / 2 + edgeOffAlong));
      hx = ov.handlePos.startsWith('v_left_') ? -maxOffX : maxOffX;
      if (ov.handlePos.endsWith('_top')) hy = maxOffY;
      else if (ov.handlePos.endsWith('_bottom')) hy = -maxOffY;
      else hy = 0;
    }

    return {
      orient: isHoriz ? 'horizontal' : 'vertical',
      pos: ov.handlePos,
      isHoriz,
      isMinimalEdge: false,
      hLen,
      geoDims,
      hx,
      hy,
      hz: d / 2 + 0.012
    };
  }

  // 4) Само при handleMode === 'auto' (липсва индивидуален override) -> наследява от шкафа / стандарта
  if (isBiFoldTop) return null;
  const cabOrient = cab?.handleOrient || 'auto'; // 'auto' | 'vertical' | 'horizontal' | 'minimal_edge' | 'recessed_pull' | 'none'
  const cabHPos = cab?.handlePos || 'auto';      // 'auto' | 'left' | 'center' | 'right'
  const zoneHandleMode = String(ctx.zoneHandleMode || '').toLowerCase();
  if (zoneHandleMode === 'none' || (zoneHandleMode !== 'recessed_pull' && (cabOrient === 'none' || cab?.handleStyle === 'none_gola'))) {
    return null;
  }

  // Вкопана (фрезована) вертикална дръжка за плъзгащи врати (`recessed` / `recessed_pull`)
  const isSlidingDoor = animType === 'door-slide';
  const rawCabHStyle = String(cab?.handleStyle || '').toLowerCase().trim();
  const isRecessedStyle = rawCabHStyle === 'recessed' || rawCabHStyle === 'recessed_pull' || cabOrient === 'recessed' || cabOrient === 'recessed_pull' || zoneHandleMode === 'recessed' || zoneHandleMode === 'recessed_pull';
  const isRecessedPull = !isDrawer && (
    isRecessedStyle ||
    (isSlidingDoor && rawCabHStyle !== 'none_gola' && cabOrient !== 'none' && cabOrient !== 'horizontal')
  );
  if (isRecessedPull) {
    // При сегментирана плъзгаща врата рисуваме вкопаната дръжка САМО веднъж (на основния сегмент!)
    if (ctx.skipHandle) return null;
    const hLen = Math.min(0.19, Math.max(0.13, h * 0.11));
    const slideIdx = Math.max(0, Math.floor(num(ctx.slideIndex, 0)));
    const slideCnt = Math.max(1, Math.floor(num(ctx.slideCount, 2)));
    const isRightLeaf = slideCnt > 1 && slideIdx === slideCnt - 1;
    const edgePad = Math.min(w * 0.25, 0.044);
    const hx = isRightLeaf ? Math.max(0, w / 2 - edgePad) : -Math.max(0, w / 2 - edgePad);
    // Центриране по височината на декоративната лента (posRatio) или ~1000 мм от пода!
    let hy = 0;
    if (ctx.accentBandEnabled && ctx.accentBandOrientation !== 'vertical') {
      const ratio = Math.max(0.2, Math.min(0.8, num(ctx.accentBandPosRatio, 0.5)));
      hy = (ratio - 0.5) * h;
    } else if (ctx.boxBottomY_m !== undefined) {
      const desiredY = 1.0 - (ctx.boxBottomY_m + h / 2);
      const maxHy = Math.max(0, h / 2 - hLen / 2 - 0.06);
      hy = Math.max(-maxHy, Math.min(maxHy, desiredY));
    }
    return {
      orient: 'vertical',
      pos: isRightLeaf ? 'v_right_center' : 'v_left_center',
      isHoriz: false,
      isMinimalEdge: false,
      isRecessedPull: true,
      hLen,
      geoDims: [0.042, hLen, 0.010],
      hx,
      hy,
      hz: d / 2 + 0.002
    };
  }
  if (ctx.skipHandle) return null;

  const isMinimalEdge = cabOrient === 'minimal_edge';
  const isLongHandle = !isDrawer && !isLiftDoor && !isTopCap && !isMinimalEdge && cab?.handleLength === 'long' && h >= 0.72;
  const isHoriz = isMinimalEdge || (!isLongHandle && (
    cabOrient === 'horizontal' ||
    (cabOrient === 'auto' && (isDrawer || isLiftDoor || isTopCap))
  ));

  const hLen = isMinimalEdge
    ? Math.min(0.14, Math.max(0.05, Math.min(w - 0.05, w * 0.30)))
    : (isLongHandle
      ? Math.min(0.96, Math.max(0.42, Math.min(h - 0.10, h * 0.56)))
      : (isHoriz
        ? Math.min(0.18, Math.max(0.055, Math.min(w - 0.07, w * 0.44)))
        : Math.min(0.17, Math.max(0.055, Math.min(h - 0.07, h * 0.34)))));

  const geoDims = isMinimalEdge
    ? [hLen, 0.008, 0.018]
    : (isHoriz ? [hLen, 0.012, 0.022] : [0.013, hLen, 0.024]);

  const edgePadX = isHoriz ? (hLen / 2 + edgeOffAlong) : edgeOffCross;
  const maxOffX = Math.max(0, w / 2 - edgePadX);
  const maxOffY = Math.max(0, h / 2 - (isHoriz ? edgeOffCross : (hLen / 2 + edgeOffAlong)));

  let hx = 0;
  if (cabHPos === 'left') hx = -maxOffX;
  else if (cabHPos === 'right') hx = maxOffX;
  else if (cabHPos === 'center' || isMinimalEdge) hx = 0;
  else if (isDrawer || isLiftDoor || isTopCap) hx = 0;
  else hx = animType === 'door-right' ? -maxOffX : maxOffX;

  let hy = 0;
  if (isMinimalEdge) {
    hy = (cab?.type === 'wall' || isTopCap)
      ? -Math.max(0, h / 2 - (isVitrineDoor ? vitrineFrameT / 2 : 0.018))
      : Math.max(0, h / 2 - (isVitrineDoor ? vitrineFrameT / 2 : 0.022));
  } else if (isDrawer) {
    hy = 0;
  } else if (isLiftDoor || isTopCap) {
    hy = -maxOffY;
  } else if (cab?.type === 'wall') {
    hy = -Math.min(maxOffY, Math.max(0, h / 2 - (isHoriz ? edgeOffCross : Math.min(0.14, h * 0.28))));
  } else if (splitPos === 'upper') {
    hy = -Math.min(maxOffY, Math.max(0, h / 2 - (isHoriz ? edgeOffCross : Math.min(0.14, Math.max(0.05, h * 0.22)))));
  } else if (splitPos === 'lower') {
    hy = h < 0.48
      ? (isHoriz ? maxOffY : 0)
      : Math.min(maxOffY, Math.max(0, h / 2 - (isHoriz ? edgeOffCross : Math.min(0.14, h * 0.25))));
  } else if (h > 1.2) {
    hy = 0;
  } else {
    hy = Math.min(maxOffY, Math.max(0, h / 2 - (isHoriz ? edgeOffCross : Math.min(0.14, h * 0.28))));
  }

  return {
    orient: isHoriz ? 'horizontal' : 'vertical',
    pos: 'auto',
    isHoriz,
    isMinimalEdge,
    hLen,
    geoDims,
    hx,
    hy,
    hz: d / 2 + (isMinimalEdge ? 0.009 : 0.012)
  };
}

/**
 * Връща подреден отгоре надолу списък на ВСИЧКИ вратички и чела на даден шкаф/колона (видими и премахнати),
 * всяка със своя уникален `frontKey`, размери и индивидуални настройки за дръжка / скриване / стъклена витрина.
 */
export function getCabinetFrontDescriptors(cab, state) {
  if (!cab || cab.type === 'custom') return [];
  const allParts = buildCabinetParts(cab, state, { includeHiddenFronts: true });
  const list = [];
  allParts.forEach(p => {
    if (p.role !== 'door' && p.role !== 'drawer_front') return;
    const isSingleBox = (p.boxes?.length || 0) === 1;
    (p.boxes || []).forEach((b, idx) => {
      const fKey = b.frontKey || `${p.key.replace(`${cab.id}_`, '')}_${idx}`;
      const ov = getFrontOverride(cab, fKey, state, p.key, isSingleBox);
      // Ако вратата е огледална от шаблона wardrobe_mirror и няма изричен frontType override -> 'mirror'
      const effFrontType = (cab.frontOverrides?.[fKey]?.frontType)
        ? ov.frontType
        : (p.isMirrorDoor ? 'mirror' : (p.role === 'drawer_front' ? 'solid' : ov.frontType));
      list.push({
        frontKey: fKey,
        partKey: p.key,
        label: b.frontLabel || p.partName,
        role: p.role,
        dimsText: `${Math.round(b.dy)} × ${Math.round(b.dx)} мм`,
        hidden: ov.hidden,
        handleMode: ov.handleMode,
        handlePos: ov.handlePos,
        frontType: effFrontType,
        frameStyle: ov.frameStyle,
        glassStyle: ov.glassStyle,
        x: num(b.x, 0),
        y: num(b.y, 0),
        dx: num(b.dx, 0),
        dy: num(b.dy, 0),
        topY: num(b.y, 0) + num(b.dy, 0),
        splitPos: b.splitPos || '',
        animType: b.anim?.type || '',
        isGlass: effFrontType === 'glass' || p.matCategory === 'glass'
      });
    });
  });
  // Сортиране отгоре надолу (по горен ръб topY низходящо, толеранс 25 мм), после отляво надясно (x възходящо)
  list.sort((a, b) => {
    if (Math.abs(b.topY - a.topY) > 25) return b.topY - a.topY;
    return a.x - b.x;
  });
  return list;
}

function finalizePart(raw, state) {
  const ov = state.partOverrides?.[raw.key] || null;
  const splitCount = Math.max(1, Math.min(6, Math.floor(num(state.splitPanels?.[raw.key], 1))));
  const effMatId = ov?.matId || raw.matId;
  const mat = getMaterialById(state.materials, effMatId);
  const settings = state.settings;
  const edge = state.edgeOverrides[raw.key]
    ? Object.assign({ l1: 0, l2: 0, w1: 0, w2: 0 }, state.edgeOverrides[raw.key])
    : Object.assign({ l1: 0, l2: 0, w1: 0, w2: 0 }, raw.defEdge || {});

  // HDF / стъкло не се кантират освен ако потребителят изрично не зададе
  const isEdgeable = mat.category !== 'hdf' && mat.category !== 'glass';
  const effEdge = isEdgeable ? edge : { l1: 0, l2: 0, w1: 0, w2: 0 };

  let finLen = Math.max(20, round1(ov?.len > 0 ? ov.len : raw.len));
  let finWid = Math.max(20, round1(ov?.wid > 0 ? ov.wid : raw.wid));
  let effQty = ov?.qty > 0 ? Math.floor(ov.qty) : raw.qty;
  let partName = raw.partName;
  let effBoxes = raw.boxes;

  // Устойчиво разделяне на твърде дълъг детайл на равни части със снадка (не се презаписва при регенерация!)
  if (splitCount > 1 && !(ov?.len > 0 || ov?.wid > 0)) {
    const splitAlongLen = finLen >= finWid;
    if (splitAlongLen) {
      finLen = Math.max(20, round1(finLen / splitCount));
    } else {
      finWid = Math.max(20, round1(finWid / splitCount));
    }
    effQty = effQty * splitCount;
    partName = `${partName} (снадка ${splitCount} части)`;
    if (Array.isArray(raw.boxes) && raw.boxes.length === 1) {
      const b0 = raw.boxes[0];
      const splitBoxes = [];
      const axisKey = b0.dx >= b0.dz && b0.dx >= b0.dy ? 'x' : (b0.dz >= b0.dy ? 'z' : 'y');
      const sizeKey = 'd' + axisKey;
      const segSize = round1(b0[sizeKey] / splitCount);
      for (let i = 0; i < splitCount; i++) {
        const nb = Object.assign({}, b0);
        nb[axisKey] = round1(b0[axisKey] + i * segSize);
        nb[sizeKey] = i === splitCount - 1 ? round1(b0[sizeKey] - segSize * (splitCount - 1)) : segSize;
        splitBoxes.push(nb);
      }
      effBoxes = splitBoxes;
    }
  }

  const { cutLen, cutWid } = isEdgeable
    ? computeCutDimensions(finLen, finWid, effEdge, settings)
    : { cutLen: finLen, cutWid: finWid };

  const cabObj = raw.cabId ? state.cabinets.find(c => c.id === raw.cabId) : null;
  const defaultGrainDir = mat.hasGrain ? (cabObj?.grainDir || 'length') : 'none';
  const grainDir = ov?.grainDir || defaultGrainDir; // 'length' | 'width' | 'none'
  const isGrainLocked = settings.respectGrain && grainDir !== 'none' && !!mat.hasGrain;

  // Ако потребителят избере фладер ПО ШИРИНА, разменяме разкройната ориентация спрямо посоката на плочата (sheetL)!
  const nestCutLen = grainDir === 'width' ? cutWid : cutLen;
  const nestCutWid = grainDir === 'width' ? cutLen : cutWid;

  const edgeMetrics = computeEdgeMeters(finLen, finWid, effQty, effEdge, settings.edgeWastePct);

  return Object.assign({}, raw, {
    partName,
    boxes: effBoxes,
    splitCount,
    matId: mat.id,
    matName: mat.name,
    matCategory: mat.category,
    thickness: num(mat.thickness, 18),
    color: mat.color,
    secondaryColor: mat.secondaryColor,
    finish: grainDir === 'none' && mat.finish === 'wood' ? 'matte' : mat.finish,
    grainDir,
    grainLocked: isGrainLocked,
    handlePos: normalizePartHandlePos(ov?.handlePos || ov?.handleMode),
    handleMode: normalizePartHandlePos(ov?.handlePos || ov?.handleMode),
    hasOverride: !!ov || splitCount > 1,
    qty: effQty,
    finLen,
    finWid,
    cutLen: nestCutLen,
    cutWid: nestCutWid,
    rawCutLen: cutLen,
    rawCutWid: cutWid,
    edge: effEdge,
    edge08Lm: edgeMetrics.edge08Lm,
    edge20Lm: edgeMetrics.edge20Lm,
    edge08Net: edgeMetrics.edge08Net,
    edge20Net: edgeMetrics.edge20Net,
    areaM2: +((finLen * finWid * effQty) / 1e6).toFixed(4)
  });
}

/**
 * Генерира всички детайли (и техните 3D боксове в локални координати на шкафа) за даден модул.
 * Локална координатна система на шкафа:
 *   X: 0 .. W (ляво -> дясно)
 *   Y: 0 .. legH + H (под -> нагоре; корпусът почва от Y = legH)
 *   Z: 0 .. D (гръб -> фронт)
 */
export function buildCabinetParts(cab, state, opts = {}) {
  const includeHiddenFronts = Boolean(opts?.includeHiddenFronts);
  const s = state.settings;
  const cQty = Math.max(1, Math.floor(num(cab.cabQty, 1)));
  const roomObj = (state.rooms || []).find(r => r.id === cab.roomId);
  const roomName = roomObj?.name || 'Стая 1';
  const showRoomPrefix = (state.rooms || []).length > 1;
  const baseLabel = cQty > 1 ? `${cab.name} (×${cQty})` : cab.name;
  const cabLabel = showRoomPrefix ? `[${roomName}] ${baseLabel}` : baseLabel;

  const bodyMat = getMaterialById(state.materials, cab.bodyMatId || s.defaultBodyMatId);
  const frontMat = getMaterialById(state.materials, cab.frontMatId || s.defaultFrontMatId);
  const backMat = getMaterialById(state.materials, cab.backMatId || s.defaultBackMatId);
  const worktopMat = getMaterialById(state.materials, cab.worktopMatId || s.defaultWorktopMatId);

  const t = Math.max(8, num(bodyMat.thickness, 18));
  const tf = Math.max(8, num(frontMat.thickness, 18));
  const tb = Math.max(1, num(backMat.thickness, 3));
  const tw = Math.max(16, num(worktopMat.thickness, 38));

  const W = Math.max(120, num(cab.width, 600));
  const H = Math.max(120, num(cab.height, 720));
  const isThinPanelType = ['slat_panel', 'tv_back_panel', 'vanity_mirror'].includes(cab.type);
  const D = isThinPanelType ? Math.max(20, num(cab.depth, 36)) : Math.max(120, num(cab.depth, 560));
  const noLegTypes = ['wall', 'custom', 'slat_panel', 'tv_back_panel', 'vanity_mirror', 'floating_cube', 'door_bridge', 'desk_unit', 'vanity_unit'];
  const legH = noLegTypes.includes(cab.type) ? 0 : Math.max(0, num(cab.legH, 0));
  const cornerR = Math.max(0, Math.min(Math.floor(Math.min(W, H) * 0.48), Math.round(num(cab.cornerRadius, 0))));
  const isFlutedFront = cab.doorStyle === 'fluted' || Boolean(cab.flutedDoors) || Boolean(cab.fluted) || frontMat.finish === 'fluted';

  const parts = [];
  const pushPart = (code, partName, matId, len, wid, qty, defEdge, boxes, role = 'body', anim = null, extra = null) => {
    let effBoxes = Array.isArray(boxes) ? boxes : [];
    let effQty = qty;
    if (role === 'door' || role === 'drawer_front') {
      effBoxes = effBoxes.map((b, idx) => (b.frontKey ? b : Object.assign({}, b, { frontKey: `${code}_${idx}` })));
      if (!includeHiddenFronts && cab.frontOverrides && typeof cab.frontOverrides === 'object') {
        const visibleBoxes = effBoxes.filter(b => !cab.frontOverrides[b.frontKey]?.hidden);
        if (!visibleBoxes.length) return null;
        if (visibleBoxes.length !== effBoxes.length) {
          effQty = visibleBoxes.length;
          effBoxes = visibleBoxes;
        }
      }
    }

    // Разделяне на вратички по индивидуален тип (`solid` | `glass` | `mirror`):
    // Стъклените вратички се изваждат от 18 мм ПДЧ/МДФ разкроя и влизат като Закалено стъкло 4 мм + витринна рамка!
    if (!includeHiddenFronts && role === 'door' && effBoxes.length > 0) {
      const solidBoxes = [];
      const glassGroups = new Map();
      const mirrorBoxes = [];

      effBoxes.forEach(b => {
        const ov = getFrontOverride(cab, b.frontKey, state, `${cab.id}_${code}`, effBoxes.length === 1);
        const hasExplicitType = Boolean(cab.frontOverrides?.[b.frontKey]?.frontType);
        const effType = hasExplicitType
          ? ov.frontType
          : (extra?.isMirrorDoor ? 'mirror' : (extra?.isVitrineFrame || cab.type === 'glass_vitrine' || cab.frontType === 'glass' || cab.doorMaterialType === 'glass' ? 'glass' : ov.frontType));

        if (effType === 'glass') {
          const gk = `${ov.frameStyle}|${ov.glassStyle}`;
          if (!glassGroups.has(gk)) glassGroups.set(gk, { frameStyle: ov.frameStyle, glassStyle: ov.glassStyle, boxes: [] });
          glassGroups.get(gk).boxes.push(Object.assign({}, b, {
            frontType: 'glass',
            frameStyle: ov.frameStyle,
            glassStyle: ov.glassStyle,
            isVitrineFrame: true
          }));
        } else if (effType === 'mirror') {
          mirrorBoxes.push(Object.assign({}, b, { frontType: 'mirror' }));
        } else {
          solidBoxes.push(Object.assign({}, b, { frontType: 'solid' }));
        }
      });

      const hasSpecialFront = glassGroups.size > 0 || mirrorBoxes.length > 0;
      if (hasSpecialFront) {
        let lastFin = null;
        // 1) Оставащите плътни ПДЧ/МДФ вратички (ако има)
        if (solidBoxes.length > 0) {
          const solidMatId = (matId === 'mat_glass_4' || matId === 'mat_mirror_4') ? frontMat.id : matId;
          const sFin = finalizePart({
            key: `${cab.id}_${code}`,
            cabId: cab.id,
            roomId: cab.roomId || state.rooms?.[0]?.id || '',
            roomName,
            cabName: cabLabel,
            partName,
            matId: solidMatId,
            len,
            wid,
            qty: solidBoxes.length * cQty,
            defEdge,
            boxes: solidBoxes,
            frontKey: solidBoxes[0]?.frontKey || null,
            frontKeys: solidBoxes.map(b => b.frontKey).filter(Boolean),
            role: 'door',
            anim
          }, state);
          if (extra && typeof extra === 'object') {
            const cleanExtra = Object.assign({}, extra);
            delete cleanExtra.isVitrineFrame;
            delete cleanExtra.isMirrorDoor;
            Object.assign(sFin, cleanExtra);
          }
          parts.push(sFin);
          lastFin = sFin;
        }

        // 2) Стъклени витринни вратички (Закалено стъкло 4 мм + 4-странна алуминиева или МДФ рамка)
        let gIdx = 0;
        glassGroups.forEach(({ frameStyle, glassStyle, boxes: gBoxes }) => {
          const fm = getFrameStyleMeta(frameStyle);
          const gm = getGlassStyleMeta(glassStyle);
          const insetMm = fm.isAlu ? 12 : 45;
          const refB = gBoxes[0];
          const glassH = Math.max(60, round1(num(refB.dy, len) - 2 * insetMm));
          const glassW = Math.max(60, round1(num(refB.dx, wid) - 2 * insetMm));
          const gKey = solidBoxes.length === 0 && gIdx === 0 && mirrorBoxes.length === 0
            ? `${cab.id}_${code}`
            : `${cab.id}_${code}_glass_${gIdx}`;
          gIdx++;
          const gFin = finalizePart({
            key: gKey,
            cabId: cab.id,
            roomId: cab.roomId || state.rooms?.[0]?.id || '',
            roomName,
            cabName: cabLabel,
            partName: `Закалено стъкло 4 мм — Витрина (${fm.label} • ${gm.label})`,
            matId: 'mat_glass_4',
            len: glassH,
            wid: glassW,
            qty: gBoxes.length * cQty,
            defEdge: { l1: 0, l2: 0, w1: 0, w2: 0 },
            boxes: gBoxes,
            frontKey: gBoxes[0]?.frontKey || null,
            frontKeys: gBoxes.map(b => b.frontKey).filter(Boolean),
            role: 'door',
            anim
          }, state);
          Object.assign(gFin, {
            isVitrineDoor: true,
            isVitrineFrame: true,
            frontType: 'glass',
            frameStyle,
            glassStyle,
            frameWidthMm: fm.widthMm,
            frameIsAlu: fm.isAlu,
            frameMatId: frontMat.id,
            frameColor: frontMat.color,
            frameSecondaryColor: frontMat.secondaryColor,
            frameFinish: frontMat.finish,
            finish: 'glass'
          });
          parts.push(gFin);
          lastFin = gFin;
        });

        // 3) Огледални вратички (Огледало 4 мм + ПДЧ основа)
        if (mirrorBoxes.length > 0) {
          const mKey = solidBoxes.length === 0 && glassGroups.size === 0
            ? `${cab.id}_${code}`
            : `${cab.id}_${code}_mirror`;
          const mFin = finalizePart({
            key: mKey,
            cabId: cab.id,
            roomId: cab.roomId || state.rooms?.[0]?.id || '',
            roomName,
            cabName: cabLabel,
            partName: 'Огледална врата (огледало 4 мм + ПДЧ основа)',
            matId: 'mat_mirror_4',
            len,
            wid,
            qty: mirrorBoxes.length * cQty,
            defEdge: { l1: 2, l2: 2, w1: 2, w2: 2 },
            boxes: mirrorBoxes,
            frontKey: mirrorBoxes[0]?.frontKey || null,
            frontKeys: mirrorBoxes.map(b => b.frontKey).filter(Boolean),
            role: 'door',
            anim
          }, state);
          Object.assign(mFin, { finish: 'mirror', isMirrorDoor: true, frontType: 'mirror' });
          parts.push(mFin);
          lastFin = mFin;
        }
        return lastFin;
      }
    }

    const fin = finalizePart({
      key: `${cab.id}_${code}`,
      cabId: cab.id,
      roomId: cab.roomId || state.rooms?.[0]?.id || '',
      roomName,
      cabName: cabLabel,
      partName,
      matId,
      len,
      wid,
      qty: effQty * cQty,
      defEdge,
      boxes: effBoxes, // Масив от { x, y, z, dx, dy, dz, anim?, cornerRadius?, frontKey?, frontLabel?, ... } за 3D и 2D рендер
      frontKey: (role === 'door' || role === 'drawer_front') ? (effBoxes[0]?.frontKey || null) : null,
      frontKeys: (role === 'door' || role === 'drawer_front') ? effBoxes.map(b => b.frontKey).filter(Boolean) : [],
      role,
      anim
    }, state);
    if (extra && typeof extra === 'object') Object.assign(fin, extra);
    parts.push(fin);
    return fin;
  };

  // Режим „Свободен чертеж / По мой проект“
  if (cab.type === 'custom') {
    const fps = Array.isArray(cab.freeParts) ? cab.freeParts : [];
    fps.forEach((fp, idx) => {
      const fMat = getMaterialById(state.materials, fp.matId || bodyMat.id);
      const ft = Math.max(2, num(fMat.thickness, 18));
      const len = Math.max(20, num(fp.len, 600));
      const wid = Math.max(20, num(fp.wid, 400));
      const px = num(fp.x, 0);
      const py = num(fp.y, 0);
      const pz = num(fp.z, 0);
      let dx = len, dy = ft, dz = wid;
      if (fp.orientation === 'vertical-z') {
        dx = ft; dy = len; dz = wid;
      } else if (fp.orientation === 'vertical-x') {
        dx = len; dy = wid; dz = ft;
      }
      parts.push(finalizePart({
        key: `${cab.id}_fp_${fp.id || idx}`,
        freePartId: fp.id,
        isFreePart: true,
        cabId: cab.id,
        cabName: cabLabel,
        partName: fp.name || `Детайл #${idx + 1}`,
        matId: fMat.id,
        len,
        wid,
        qty: Math.max(1, Math.floor(num(fp.qty, 1))) * cQty,
        defEdge: { l1: 0.8, l2: 0, w1: 0, w2: 0 },
        boxes: [{ x: px, y: py, z: pz, dx, dy, dz }],
        role: 'custom'
      }, state));
    });
    return [...parts, ...getBoundCustomParts(cab, state)];
  }

  // === СПЕЦИАЛИЗИРАНИ ИНТЕРИОРНИ И ДЕКОРАТИВНИ МОДУЛИ (ЕТАП 1) ===

  // А. Ламелен панел / Акустични рейки (`slat_panel`)
  if (cab.type === 'slat_panel') {
    const slatStep = Math.max(24, Math.min(120, Math.round(num(cab.slatStep, 42))));
    const slatW = Math.max(14, Math.min(slatStep - 6, Math.round(num(cab.slatWidth, 24))));
    const slatD = Math.max(12, Math.min(48, Math.round(num(cab.slatDepth, 22))));
    const feltMatId = (state.materials || []).some(m => m.id === (cab.backMatId || 'mat_felt_black_9'))
      ? (cab.backMatId || 'mat_felt_black_9')
      : backMat.id;
    const feltT = Math.max(6, Math.min(14, Math.round(D - slatD)));
    const slatMatId = cab.frontMatId || cab.bodyMatId || 'mat_slat_oak_18';

    pushPart(
      'slat_back',
      cornerR > 0 ? `Акустична подложка / гръб (арка R${cornerR})` : 'Акустична подложка / черен филц',
      feltMatId,
      H,
      W,
      1,
      { l1: 0, l2: 0, w1: 0, w2: 0 },
      [{ x: 0, y: 0, z: 0, dx: W, dy: H, dz: feltT, cornerRadius: cornerR, archTopOnly: cornerR > 0 }],
      'slat_back',
      null,
      cornerR > 0 ? { isCurvedMdf: true, cornerRadius: cornerR } : null
    );

    const count = Math.max(2, Math.floor((W - 8) / slatStep));
    const totalUsed = (count - 1) * slatStep + slatW;
    const startX = Math.max(4, round1((W - totalUsed) / 2));
    const slatBoxes = [];
    for (let i = 0; i < count; i++) {
      const sx = round1(startX + i * slatStep);
      let sH = H;
      if (cornerR > 0) {
        // При заоблена арка отгоре изрязваме височината на крайните ламели по радиуса R
        const cx = sx + slatW / 2;
        if (cx < cornerR) {
          const dxA = cornerR - cx;
          sH = Math.max(120, round1(H - cornerR + Math.sqrt(Math.max(0, cornerR * cornerR - dxA * dxA))));
        } else if (cx > W - cornerR) {
          const dxA = cx - (W - cornerR);
          sH = Math.max(120, round1(H - cornerR + Math.sqrt(Math.max(0, cornerR * cornerR - dxA * dxA))));
        }
      }
      slatBoxes.push({ x: sx, y: 0, z: feltT, dx: slatW, dy: sH, dz: slatD });
    }
    pushPart(
      'slats',
      `Декоративни рейки (${count} бр. × ${slatW}×${slatD} мм, стъпка ${slatStep} мм)`,
      slatMatId,
      H,
      slatW,
      count,
      { l1: 0, l2: 0, w1: 0, w2: 0 },
      slatBoxes,
      'slat',
      null,
      { slatCount: count, slatAreaM2: round1((W * H) / 1e6) }
    );
    return [...parts, ...getBoundCustomParts(cab, state)];
  }

  // Б. ТВ гръб / Декоративно пано (`tv_back_panel` — правоъгълно или овално, опция фрезовка + LED + кабелен отвор)
  if (cab.type === 'tv_back_panel') {
    const panelT = tf;
    const cleatD = Math.max(18, Math.round(D - panelT));
    const curvedSuffix = cornerR > 0 ? ` — Радиусно огънат MDF / CNC дъга R${cornerR}` : '';
    const flutedSuffix = isFlutedFront ? ' (Фрезован)' : '';

    // Скрита носеща рамка отзад (осигурява дистанция за LED подсветка и кабели)
    const inset = Math.min(120, Math.round(Math.min(W, H) * 0.14));
    pushPart('tv_cleats', 'Носеща дистанционна рамка (за скрит LED)', bodyMat.id, Math.max(120, W - 2 * inset), 70, 2, { l1: 0, l2: 0, w1: 0, w2: 0 }, [
      { x: inset, y: inset, z: 0, dx: Math.max(120, W - 2 * inset), dy: 70, dz: cleatD },
      { x: inset, y: Math.max(inset + 80, H - inset - 70), z: 0, dx: Math.max(120, W - 2 * inset), dy: 70, dz: cleatD }
    ], 'stretcher');

    pushPart(
      'tv_panel',
      `ТВ декоративно пано${flutedSuffix}${curvedSuffix}`,
      frontMat.id,
      W,
      H,
      1,
      { l1: 2, l2: 2, w1: 2, w2: 2 },
      [{ x: 0, y: 0, z: cleatD, dx: W, dy: H, dz: panelT, cornerRadius: cornerR }],
      'tv_panel',
      null,
      {
        isCurvedMdf: cornerR > 0,
        cornerRadius: cornerR,
        isFluted: isFlutedFront,
        finish: isFlutedFront ? 'fluted' : frontMat.finish
      }
    );
    return [...parts, ...getBoundCustomParts(cab, state)];
  }

  // В. Тоалетно / стенно огледало с LED рамка (`vanity_mirror`)
  if (cab.type === 'vanity_mirror') {
    const mirrorMat = getMaterialById(state.materials, 'mat_mirror_4');
    const backD = Math.max(14, Math.round(D - 4));
    const curvedSuffix = cornerR > 0 ? ` — Овално / CNC R${cornerR}` : '';

    pushPart(
      'mirror_back',
      `Носеща основа за огледало${curvedSuffix}`,
      bodyMat.id,
      Math.max(120, H - 40),
      Math.max(120, W - 40),
      1,
      { l1: 0.8, l2: 0.8, w1: 0.8, w2: 0.8 },
      [{ x: 20, y: 20, z: 0, dx: Math.max(120, W - 40), dy: Math.max(120, H - 40), dz: backD, cornerRadius: Math.max(0, cornerR - 12) }],
      'body',
      null,
      cornerR > 0 ? { isCurvedMdf: true, cornerRadius: cornerR } : null
    );
    pushPart(
      'mirror_glass',
      `Огледало кристал 4 мм${curvedSuffix}`,
      mirrorMat.id,
      H,
      W,
      1,
      { l1: 0, l2: 0, w1: 0, w2: 0 },
      [{ x: 0, y: 0, z: backD, dx: W, dy: H, dz: 4, cornerRadius: cornerR }],
      'mirror',
      null,
      { finish: 'mirror', cornerRadius: cornerR }
    );
    return [...parts, ...getBoundCustomParts(cab, state)];
  }

  // Г. Проход / ниша за интериорна врата с надстройка отгоре (`door_bridge`)
  if (cab.type === 'door_bridge') {
    const openH = Math.max(1600, Math.min(H - 220, Math.round(num(cab.openingHeight, 2020))));
    const topBoxH = Math.max(200, round1(H - openH));
    const innerBridgeW = Math.max(80, W - 2 * t);
    const bDoors = Math.max(0, Math.min(4, Math.floor(num(cab.doors, 2))));

    pushPart('bridge_side', 'Надстройка страница', bodyMat.id, topBoxH, D, 2, { l1: 0.8, l2: 0, w1: 0.8, w2: 0.8 }, [
      { x: 0, y: openH, z: 0, dx: t, dy: topBoxH, dz: D },
      { x: W - t, y: openH, z: 0, dx: t, dy: topBoxH, dz: D }
    ], 'side');
    pushPart('bridge_bottom', 'Надстройка дъно', bodyMat.id, innerBridgeW, D, 1, { l1: 0.8, l2: 0, w1: 0, w2: 0 }, [
      { x: t, y: openH, z: 0, dx: innerBridgeW, dy: t, dz: D }
    ], 'bottom');
    pushPart('bridge_top', 'Надстройка таван', bodyMat.id, innerBridgeW, D, 1, { l1: 0.8, l2: 0, w1: 0, w2: 0 }, [
      { x: t, y: H - t, z: 0, dx: innerBridgeW, dy: t, dz: D }
    ], 'top');
    if (cab.hasBack) {
      pushPart('bridge_back', `Надстройка гръб HDF (${tb} мм)`, backMat.id, topBoxH - 9, W - 9, 1, { l1: 0, l2: 0, w1: 0, w2: 0 }, [
        { x: 4.5, y: openH + 4.5, z: -tb, dx: W - 9, dy: topBoxH - 9, dz: tb }
      ], 'back');
    }
    if (bDoors > 0) {
      const gap = 2;
      const dW = Math.max(120, round1((W - 2 * gap - (bDoors - 1) * gap) / bDoors));
      const dH = Math.max(120, round1(topBoxH - 2 * gap));
      const isLiftBridge = cab.doorOpenType === 'lift';
      const doorBoxes = [];
      if (isLiftBridge) {
        doorBoxes.push({ x: gap, y: openH + gap, z: D + 2, dx: W - 2 * gap, dy: dH, dz: tf, anim: { type: 'door-lift', mech: 'gas' }, frontKey: 'antresol', frontLabel: 'Антресолна клапа (над врата)' });
        pushPart('door', 'Вдигаща клапа над врата', frontMat.id, W - 2 * gap, dH, 1, { l1: 2, l2: 2, w1: 2, w2: 2 }, doorBoxes, 'door', null, isFlutedFront ? { isFluted: true, finish: 'fluted' } : null);
      } else {
        for (let i = 0; i < bDoors; i++) {
          doorBoxes.push({
            x: round1(gap + i * (dW + gap)),
            y: openH + gap,
            z: D + 2,
            dx: dW,
            dy: dH,
            dz: tf,
            anim: { type: (i % 2 === 0) ? 'door-left' : 'door-right' },
            frontKey: `door_${i}`,
            frontLabel: bDoors === 1 ? 'Антресолна вратичка' : `Антресолна вратичка #${i + 1}`
          });
        }
        pushPart('door', 'Вратичка над врата (антресол)', frontMat.id, dH, dW, bDoors, { l1: 2, l2: 2, w1: 2, w2: 2 }, doorBoxes, 'door', null, isFlutedFront ? { isFluted: true, finish: 'fluted' } : null);
      }
    }
    return [...parts, ...getBoundCustomParts(cab, state)];
  }

  // Д. Бюро с чекмеджета и опционална надстройка (`desk_unit`) и Тоалетка с огледало (`vanity_unit`)
  if (cab.type === 'desk_unit' || cab.type === 'vanity_unit') {
    const isDesk = cab.type === 'desk_unit';
    const deskTopY = Math.max(680, Math.min(820, Math.round(H)));
    const topThick = Math.max(t, 25);
    const underTopH = deskTopY - topThick;
    const drCount = Math.max(0, Math.min(5, Math.floor(num(cab.drawers, isDesk ? 3 : 2))));

    // Плот на височина 750 мм
    pushPart(
      'desk_top',
      isDesk ? 'Плот на бюро' : 'Плот на тоалетка',
      bodyMat.id,
      W,
      D,
      1,
      { l1: 2, l2: 0.8, w1: 2, w2: 2 },
      [{ x: 0, y: underTopH, z: 0, dx: W, dy: topThick, dz: D, cornerRadius: cornerR }],
      'top',
      null,
      cornerR > 0 ? { isCurvedMdf: true, cornerRadius: cornerR } : null
    );

    if (isDesk) {
      // Бюро: лява страница + десен контейнер с чекмеджета и свободно пространство за стол вляво
      const pedW = drCount > 0 ? Math.max(320, Math.min(Math.round(W * 0.42), Math.round(num(cab.sidePedestalWidth, 420)))) : 0;
      pushPart('desk_leg_l', 'Страница бюро (лява)', bodyMat.id, underTopH, D, 1, { l1: 2, l2: 0.8, w1: 0.8, w2: 0.8 }, [
        { x: 0, y: 0, z: 0, dx: t, dy: underTopH, dz: D }
      ], 'side');
      if (pedW > 0) {
        const pedX = W - pedW;
        const pedInnerW = Math.max(120, pedW - 2 * t);
        pushPart('ped_sides', 'Страница контейнер бюро', bodyMat.id, underTopH, D, 2, { l1: 0.8, l2: 0, w1: 0.8, w2: 0 }, [
          { x: pedX, y: 0, z: 0, dx: t, dy: underTopH, dz: D },
          { x: W - t, y: 0, z: 0, dx: t, dy: underTopH, dz: D }
        ], 'side');
        pushPart('ped_bot', 'Дъно контейнер бюро', bodyMat.id, pedInnerW, D, 1, { l1: 0.8, l2: 0, w1: 0, w2: 0 }, [
          { x: pedX + t, y: 60, z: 0, dx: pedInnerW, dy: t, dz: D }
        ], 'bottom');
        buildDrawerSet(pushPart, parts, cab, cabLabel, state, {
          drawers: drCount,
          areaX: pedX + 2,
          areaY: 60 + 2,
          areaW: pedW - 4,
          areaH: Math.max(240, underTopH - 64),
          frontZ: D + 2,
          tf,
          drGap: Math.max(2, num(s.drawerGap, 3)),
          innerW: pedInnerW,
          usableD: D,
          backFrontZ: 0,
          t,
          tb,
          frontMat,
          bodyMat,
          backMat,
          drawerBoxType: cab.drawerBoxType,
          doorEdgeObj: { l1: 2, l2: 2, w1: 2, w2: 2 }
        });
      } else {
        pushPart('desk_leg_r', 'Страница бюро (дясна)', bodyMat.id, underTopH, D, 1, { l1: 2, l2: 0.8, w1: 0.8, w2: 0.8 }, [
          { x: W - t, y: 0, z: 0, dx: t, dy: underTopH, dz: D }
        ], 'side');
      }

      // Опционална горна надстройка / етажерка над бюрото
      if (cab.hasHutch) {
        const hutchH = Math.max(450, Math.min(1600, Math.round(num(cab.hutchHeight, 1100))));
        const hutchD = Math.min(320, Math.round(D * 0.55));
        const hInnerW = Math.max(120, W - 2 * t);
        pushPart('hutch_sides', 'Страница надстройка бюро', bodyMat.id, hutchH, hutchD, 2, { l1: 0.8, l2: 0, w1: 0.8, w2: 0.8 }, [
          { x: 0, y: deskTopY, z: 0, dx: t, dy: hutchH, dz: hutchD },
          { x: W - t, y: deskTopY, z: 0, dx: t, dy: hutchH, dz: hutchD }
        ], 'side');
        pushPart('hutch_top', 'Таван надстройка бюро', bodyMat.id, hInnerW, hutchD, 1, { l1: 0.8, l2: 0, w1: 0, w2: 0 }, [
          { x: t, y: deskTopY + hutchH - t, z: 0, dx: hInnerW, dy: t, dz: hutchD }
        ], 'top');
        const hShelves = Math.max(1, Math.min(4, Math.floor(num(cab.shelves, 2))));
        const shBoxes = [];
        for (let i = 1; i <= hShelves; i++) {
          const sy = round1(deskTopY + (hutchH * (i + 0.5)) / (hShelves + 1.5));
          shBoxes.push({ x: t, y: sy, z: 0, dx: hInnerW, dy: t, dz: hutchD - 10 });
        }
        pushPart('hutch_shelves', 'Рафт надстройка бюро', bodyMat.id, hInnerW, hutchD - 10, hShelves, { l1: 0.8, l2: 0, w1: 0, w2: 0 }, shBoxes, 'shelf');
      }
    } else {
      // Тоалетка: 2 странични крака/страници + плитка чекмедже секция под плота (свободно място за табуретка/стол отдолу!) + опционално LED огледало отгоре
      const apronH = drCount > 0 ? 150 : 60;
      const apronY = underTopH - apronH;
      pushPart('vanity_legs', 'Страница тоалетка', bodyMat.id, underTopH, D, 2, { l1: 2, l2: 0.8, w1: 0.8, w2: 0.8 }, [
        { x: 0, y: 0, z: 0, dx: t, dy: underTopH, dz: D },
        { x: W - t, y: 0, z: 0, dx: t, dy: underTopH, dz: D }
      ], 'side');
      pushPart('vanity_bot', 'Дъно кутия тоалетка', bodyMat.id, W - 2 * t, D, 1, { l1: 0.8, l2: 0, w1: 0, w2: 0 }, [
        { x: t, y: apronY, z: 0, dx: W - 2 * t, dy: t, dz: D }
      ], 'bottom');
      if (drCount > 0) {
        const drGapH = 3;
        const drW = Math.max(160, round1((W - 4 - (drCount - 1) * drGapH) / drCount));
        const drH = Math.max(90, apronH - 4);
        const fBoxes = [];
        for (let i = 0; i < drCount; i++) {
          fBoxes.push({ x: round1(2 + i * (drW + drGapH)), y: apronY + 2, z: D + 2, dx: drW, dy: drH, dz: tf, anim: { type: 'drawer', travel: Math.min(300, Math.round(D * 0.6)) }, frontKey: `drawer_${i}`, frontLabel: `Чекмедже тоалетка #${i + 1}` });
        }
        pushPart('vanity_dr_front', 'Чело чекмедже тоалетка', frontMat.id, drW, drH, drCount, { l1: 2, l2: 2, w1: 2, w2: 2 }, fBoxes, 'drawer_front', null, isFlutedFront ? { isFluted: true, finish: 'fluted' } : null);
      }
      if (cab.hasMirrorTop !== false) {
        const mW = Math.max(400, Math.round(W * 0.72));
        const mH = Math.max(450, Math.min(1200, Math.round(num(cab.mirrorHeight, 900))));
        const mX = Math.round((W - mW) / 2);
        const mY = deskTopY + 90;
        const mR = Math.max(0, Math.round(num(cab.mirrorRadius, 130)));
        const mirrorMat = getMaterialById(state.materials, 'mat_mirror_4');
        pushPart('vanity_mirror_glass', `Тоалетно огледало 4 мм${mR > 0 ? ` (овално R${mR})` : ''}`, mirrorMat.id, mH, mW, 1, { l1: 0, l2: 0, w1: 0, w2: 0 }, [
          { x: mX, y: mY, z: 24, dx: mW, dy: mH, dz: 4, cornerRadius: mR }
        ], 'mirror', null, { finish: 'mirror', cornerRadius: mR });
      }
    }
    return [...parts, ...getBoundCustomParts(cab, state)];
  }

  // === СТАНДАРТЕН ПАРАМЕТРИЧЕН КОРПУС (вкл. open_shelf_tower, floating_cube, glass_vitrine, wardrobe, dresser, base, wall, tall) ===
  const sidesOnBottom = s.joinery === 'sides_on_bottom';
  const sideH = sidesOnBottom ? Math.max(60, H - t) : H;
  const sideY = sidesOnBottom ? legH + t : legH;
  const innerW = Math.max(40, W - 2 * t);
  const innerH = Math.max(40, H - 2 * t);

  const hasVerticalZones = Array.isArray(cab.verticalZones) && cab.verticalZones.length > 0;
  const isSideFacingOpenShelfCol = hasVerticalZones &&
    (cab.facing === 'right' || cab.facing === 'left') &&
    cab.verticalZones.some(z => z && ['open_shelves', 'niche'].includes(String(z.kind || '').toLowerCase().trim()));

  const isGrooved = !isSideFacingOpenShelfCol && cab.hasBack && s.backType === 'grooved';
  const backInset = isGrooved ? Math.max(8, num(s.backInset, 16)) : 0;
  const grooveDepth = isGrooved ? Math.max(4, Math.min(t - 4, num(s.grooveDepth, 8))) : 0;
  // При странично обърната колона с 2-странно отворени рафтове слагаме плътна 18 мм вътрешна страница към съседния гардероб (z = 0..t)!
  const usableD = isSideFacingOpenShelfCol ? Math.max(60, D - t) : (isGrooved ? Math.max(60, D - backInset - tb) : D);
  const backFrontZ = isSideFacingOpenShelfCol ? t : (isGrooved ? backInset + tb : 0);

  // 1. Страници (Лява и Дясна) — при странична колона с open_shelves НЕ рисуваме цяла предна страница, за да останат рафтовете отворени от 2 страни!
  const curvedEdges = cab.curvedEdges || (cornerR > 0 ? 'both' : 'none');
  const sideCurvedL = cornerR > 0 && ['left', 'both', 'all'].includes(curvedEdges);
  const sideCurvedR = cornerR > 0 && ['right', 'both', 'all'].includes(curvedEdges);
  const sideDefEdge = (cab.type === 'wall' || cab.type === 'floating_cube' || cab.type === 'open_shelf_tower')
    ? { l1: 0.8, l2: 0, w1: 0.8, w2: 0.8 }
    : { l1: 0.8, l2: 0, w1: 0, w2: 0 };
  const sideLabel = (sideCurvedL || sideCurvedR)
    ? `Страница — Радиусно огънат MDF / CNC дъга R${cornerR}`
    : 'Страница';
  if (isSideFacingOpenShelfCol) {
    // Задна страница към стената на стаята (цяла височина) + плътна 18 мм вътрешна страница към съседния гардероб (z = 0..t)
    const wallSideX = cab.facing === 'right' ? (W - t) : 0;
    const innerBackX = cab.facing === 'right' ? 0 : t;
    pushPart('side_wall', 'Страница към стената', bodyMat.id, sideH, D, 1, sideDefEdge, [
      { x: wallSideX, y: sideY, z: 0, dx: t, dy: sideH, dz: D }
    ], 'side');
    pushPart('side_inner_back', 'Вътрешна страница към гардероба (18 мм)', bodyMat.id, sideH, W - t, 1, { l1: 0.8, l2: 0.8, w1: 0, w2: 0 }, [
      { x: innerBackX, y: sideY, z: 0, dx: W - t, dy: sideH, dz: t }
    ], 'side');
  } else {
    pushPart('side', sideLabel, bodyMat.id, sideH, D, 2, sideDefEdge, [
      { x: 0, y: sideY, z: 0, dx: t, dy: sideH, dz: D, cornerRadius: sideCurvedL ? cornerR : 0, curveSide: sideCurvedL ? 'left' : '' },
      { x: W - t, y: sideY, z: 0, dx: t, dy: sideH, dz: D, cornerRadius: sideCurvedR ? cornerR : 0, curveSide: sideCurvedR ? 'right' : '' }
    ], 'side', null, (sideCurvedL || sideCurvedR) ? { isCurvedMdf: true, cornerRadius: cornerR } : null);
  }

  // 2. Дъно
  const botLen = sidesOnBottom ? W : innerW;
  const botX = sidesOnBottom ? 0 : t;
  const botEdge = sidesOnBottom
    ? { l1: 0.8, l2: 0, w1: 0.8, w2: 0.8 }
    : { l1: 0.8, l2: 0, w1: 0, w2: 0 };
  pushPart('bottom', cornerR > 0 ? `Дъно (CNC дъга R${cornerR})` : 'Дъно', bodyMat.id, botLen, D, 1, botEdge, [
    { x: botX, y: legH, z: 0, dx: botLen, dy: t, dz: D, cornerRadius: cornerR, curvedEdges }
  ], 'bottom', null, cornerR > 0 ? { isCurvedMdf: true, cornerRadius: cornerR } : null);

  // 3. Таван или 2 бр. горни царги (при долни шкафове)
  if (cab.topConstruction === 'stretchers' && (cab.type === 'base' || cab.type === 'corner')) {
    const strW = 100;
    pushPart('stretcher', 'Горна царга (бленда)', bodyMat.id, innerW, strW, 2, { l1: 0.8, l2: 0.8, w1: 0, w2: 0 }, [
      { x: t, y: legH + H - t, z: D - strW, dx: innerW, dy: t, dz: strW },
      { x: t, y: legH + H - t, z: backFrontZ, dx: innerW, dy: t, dz: strW }
    ], 'stretcher');
  } else {
    const topIsOpenSide = isSideFacingOpenShelfCol && ['open_shelves', 'niche'].includes(String(cab.verticalZones[cab.verticalZones.length - 1]?.kind || '').toLowerCase().trim());
    const topX = topIsOpenSide ? (cab.facing === 'right' ? 0 : t) : t;
    const topW = topIsOpenSide ? (W - t) : innerW;
    const topZ = isSideFacingOpenShelfCol ? t : 0;
    const topD = isSideFacingOpenShelfCol ? (D - t) : D;
    pushPart('top', cornerR > 0 ? `Таван (CNC дъга R${cornerR})` : 'Таван', bodyMat.id, topW, topD, 1, { l1: 0.8, l2: 0, w1: 0, w2: 0 }, [
      { x: topX, y: legH + H - t, z: topZ, dx: topW, dy: t, dz: topD, cornerRadius: cornerR, curvedEdges }
    ], 'top', null, cornerR > 0 ? { isCurvedMdf: true, cornerRadius: cornerR } : null);
  }

  // 4. Гръб HDF (пропускаме тънкия HDF при isSideFacingOpenShelfCol, защото там вече има плътна 18 мм страница към гардероба!)
  if (cab.hasBack && !isSideFacingOpenShelfCol) {
    if (isGrooved) {
      const bH = Math.max(40, innerH + 2 * grooveDepth - 2);
      const bW = Math.max(40, innerW + 2 * grooveDepth - 2);
      pushPart('back', `Гръб HDF в нут (${tb} мм)`, backMat.id, bH, bW, 1, { l1: 0, l2: 0, w1: 0, w2: 0 }, [
        { x: t - grooveDepth + 1, y: legH + t - grooveDepth + 1, z: backInset, dx: bW, dy: bH, dz: tb }
      ], 'back');
    } else if (s.backType === 'nailed') {
      // Набит отзад почти до ръба (-2 мм от всяка страна)
      const bH = Math.max(40, H - 4);
      const bW = Math.max(40, W - 4);
      pushPart('back', `Гръб HDF набит (${tb} мм)`, backMat.id, bH, bW, 1, { l1: 0, l2: 0, w1: 0, w2: 0 }, [
        { x: 2, y: legH + 2, z: -tb, dx: bW, dy: bH, dz: tb }
      ], 'back');
    } else {
      // Полузакрит кант по гърба (застъпва половината от 18 мм страници/дъно/таван = 9 мм от външния ръб, набит отгоре отзад!)
      const halfEdge = round1(t / 2);
      const bH = Math.max(40, round1(H - 2 * halfEdge));
      const bW = Math.max(40, round1(W - 2 * halfEdge));
      pushPart('back', `Гръб HDF полузакрит (${tb} мм)`, backMat.id, bH, bW, 1, { l1: 0, l2: 0, w1: 0, w2: 0 }, [
        { x: halfEdge, y: round1(legH + halfEdge), z: -tb, dx: bW, dy: bH, dz: tb }
      ], 'back');
    }
  }

  // 4б. Многозонова вертикална колона (`verticalZones[]` — напр. чекмеджета долу + отворени заоблени рафтове + горен затворен шкаф)
  if (Array.isArray(cab.verticalZones) && cab.verticalZones.length > 0) {
    const zones = cab.verticalZones.filter(z => z && typeof z === 'object');
    const zCount = zones.length;
    const divCount = Math.max(0, zCount - 1);
    const totalZoneSpan = Math.max(120, innerH - divCount * t);

    // Изчисляваме точните височини на зоните отдолу нагоре така, че сборът + разделителите да е 100% равен на innerH
    const rawHeights = zones.map(z => {
      if (num(z.h, 0) >= 80) return num(z.h, 0);
      if (num(z.heightRatio, 0) > 0) return num(z.heightRatio, 0) * totalZoneSpan;
      return totalZoneSpan / zCount;
    });
    const rawSum = rawHeights.reduce((a, b) => a + b, 0) || totalZoneSpan;
    const normHeights = rawHeights.map((rh, i) => {
      if (i === zCount - 1) {
        const prev = rawHeights.slice(0, i).reduce((acc, v) => acc + Math.max(80, Math.round((v / rawSum) * totalZoneSpan)), 0);
        return Math.max(80, round1(totalZoneSpan - prev));
      }
      return Math.max(80, Math.round((rh / rawSum) * totalZoneSpan));
    });

    const drGap = Math.max(0, num(s.drawerGap, 3));
    const gapOut = Math.max(1, num(cab.doorGapOuter ?? s.doorGapOuter, 2));
    const gapIn = Math.max(1, num(cab.doorGapInner ?? s.doorGapInner, 2));
    const rawStyle = cab.doorStyle || s.doorStyle || 'overlay';
    const isInsetZ = rawStyle === 'inset';
    const sideInsetZ = isInsetZ ? t : 0;
    const zoneFrontZ = isInsetZ ? D - tf : D + 2;
    const zoneFrontX = round1(sideInsetZ + gapOut);
    const zoneFrontW = Math.max(80, round1(W - 2 * sideInsetZ - 2 * gapOut));

    let curY = round1(legH + t);
    zones.forEach((z, zIdx) => {
      const zH = normHeights[zIdx];
      const kind = String(z.kind || 'open_shelves').toLowerCase().trim();
      const zDoorMat = getMaterialById(state.materials, z.doorMatId || cab.frontMatId || s.defaultFrontMatId);
      const zShelfMat = getMaterialById(state.materials, z.shelfMatId || z.doorMatId || cab.frontMatId || bodyMat.id);
      const isOpenZone = kind === 'open_shelves' || kind === 'niche';

      // При странично обърната колона с 2-странно отворени рафтове:
      // Предната дървена страница се рисува САМО на височината на затворените зони (`drawers`, `cabinet`, `antresol`),
      // а средната зона `open_shelves` / `niche` остава 100% отворена както настрани, така и отпред!
      if (isSideFacingOpenShelfCol && !isOpenZone) {
        const frontSideX = cab.facing === 'right' ? 0 : (W - t);
        const segBotY = zIdx === 0 ? sideY : round1(curY);
        const segTopY = zIdx === zCount - 1 ? round1(legH + H) : round1(curY + zH);
        const segH = Math.max(60, round1(segTopY - segBotY));
        pushPart(`z${zIdx}_front_side`, `Предна страница (зона ${zIdx + 1})`, bodyMat.id, segH, usableD, 1, { l1: 0.8, l2: 0.8, w1: 0.8, w2: 0.8 }, [
          { x: frontSideX, y: segBotY, z: backFrontZ, dx: t, dy: segH, dz: usableD }
        ], 'side');
      }

      // Хоризонтален разделител над тази зона (ако не е най-горната)
      if (zIdx < zCount - 1) {
        const divY = round1(curY + zH);
        const nextKind = String(zones[zIdx + 1]?.kind || '').toLowerCase().trim();
        const bordersOpen = isSideFacingOpenShelfCol && (isOpenZone || nextKind === 'open_shelves' || nextKind === 'niche');
        const divMat = (isOpenZone && z.shelfMatId) ? zShelfMat : bodyMat;
        const divX = bordersOpen ? (cab.facing === 'right' ? 0 : t) : t;
        const divW = bordersOpen ? (W - t) : innerW;
        pushPart(`z${zIdx}_div`, `Разделителен рафт зона ${zIdx + 1}/${zIdx + 2}`, divMat.id, divW, usableD, 1, { l1: 0.8, l2: 0, w1: 0, w2: 0 }, [
          { x: divX, y: divY, z: backFrontZ, dx: divW, dy: t, dz: usableD }
        ], 'shelf');
      }

      if (kind === 'sliding_doors' || kind === 'sliding') {
        // ПЪЛНА ПОДДРЪЖКА на плъзгащи врати ВЪТРЕ в verticalZones (напр. Зона 1 долу под антресол!)
        const slDoors = Math.max(2, Math.min(4, Math.floor(num(z.doors, 2))));
        const overlap = 26;
        const slW = Math.max(200, round1((innerW + overlap * (slDoors - 1)) / slDoors));
        const slH = Math.max(120, round1(zH - 36));
        const slBaseY = round1(curY + 18);
        const dThick = Math.max(8, num(zDoorMat.thickness, 18));
        const zEdgeObj = { l1: 2, l2: 2, w1: 2, w2: 2 };
        const rawAb = (z.accentBand && typeof z.accentBand === 'object' && z.accentBand.enabled !== false)
          ? z.accentBand
          : ((cab.accentBand && typeof cab.accentBand === 'object' && cab.accentBand.enabled !== false) ? cab.accentBand : null);
        const zHandleMode = z.handleMode || z.handleStyle || cab.handleStyle || 'recessed_pull';

        // Алуминиеви релси (горна и долна) за тази плъзгаща зона
        parts.push({
          key: `${cab.id}_z${zIdx}_sl_tracks`,
          cabId: cab.id,
          cabName: cabLabel,
          partName: 'Алуминиеви релси плъзгащи врати (горна + долна)',
          matId: bodyMat.id,
          matName: 'Алуминий (обков)',
          matCategory: 'hardware_visual',
          thickness: 16,
          color: '#cbd5e1',
          secondaryColor: '#94a3b8',
          finish: 'gloss',
          grainLocked: false,
          finLen: innerW,
          finWid: 60,
          cutLen: innerW,
          cutWid: 60,
          qty: 2,
          edge: { l1: 0, l2: 0, w1: 0, w2: 0 },
          edge08Lm: 0,
          edge20Lm: 0,
          edge08Net: 0,
          edge20Net: 0,
          areaM2: 0,
          boxes: [
            { x: t, y: curY, z: Math.max(0, D - 68), dx: innerW, dy: 16, dz: 64 },
            { x: t, y: round1(curY + zH - 16), z: Math.max(0, D - 68), dx: innerW, dy: 16, dz: 64 }
          ],
          role: 'sliding_track',
          visualOnly: true
        });

        // Вътрешен делител зад плъзгащите врати
        if (slDoors >= 2) {
          const midX = round1(t + innerW / 2 - t / 2);
          const inD = Math.max(120, usableD - 82);
          pushPart(`z${zIdx}_sl_div`, 'Вертикален делител (плъзгащ)', bodyMat.id, zH, inD, 1, { l1: 0.8, l2: 0, w1: 0, w2: 0 }, [
            { x: midX, y: curY, z: backFrontZ, dx: t, dy: zH, dz: inD }
          ], 'divider');
        }

        if (rawAb) {
          const bandMat = getMaterialById(state.materials, rawAb.materialId || rawAb.matId || bodyMat.id);
          const orient = rawAb.orientation === 'vertical' ? 'vertical' : 'horizontal';
          const posRatio = Math.max(0.22, Math.min(0.78, num(rawAb.posRatio, 0.5)));
          const hProfThick = 6;

          if (orient === 'horizontal') {
            const bandH = Math.max(100, Math.min(Math.round(slH * 0.5), Math.round(num(rawAb.heightMm, 220))));
            const bandBotOff = Math.max(60, Math.min(slH - bandH - 60, Math.round(slH * posRatio - bandH / 2)));
            const botH = Math.max(60, round1(bandBotOff - hProfThick));
            const topH = Math.max(60, round1(slH - bandBotOff - bandH - hProfThick));
            const botBoxes = [];
            const bandBoxes = [];
            const topBoxes = [];
            const profBoxes = [];

            for (let i = 0; i < slDoors; i++) {
              const trackZ = i % 2 === 0 ? Math.max(10, D - 54) : Math.max(10, D - 24);
              const dxPos = round1(t + i * (slW - overlap));
              const slideAnim = { type: 'door-slide', dir: i % 2 === 0 ? 1 : -1, travel: Math.round(slW * 0.72) };
              botBoxes.push({
                x: dxPos, y: slBaseY, z: trackZ, dx: slW, dy: botH, dz: dThick,
                anim: slideAnim, frontKey: `z${zIdx}_door_${i}_bot`, frontLabel: `Плъзгаща врата #${i + 1} (долна част)`,
                skipHandle: true
              });
              bandBoxes.push({
                x: dxPos, y: round1(slBaseY + bandBotOff), z: trackZ, dx: slW, dy: bandH, dz: dThick,
                anim: slideAnim, frontKey: `z${zIdx}_door_${i}`, frontLabel: `Плъзгаща врата #${i + 1} (с декоративна лента)`,
                slideIndex: i, slideCount: slDoors, zoneHandleMode: zHandleMode,
                accentBandEnabled: true, accentBandOrientation: 'horizontal', accentBandPosRatio: 0.5
              });
              topBoxes.push({
                x: dxPos, y: round1(slBaseY + bandBotOff + bandH + hProfThick), z: trackZ, dx: slW, dy: topH, dz: dThick,
                anim: slideAnim, frontKey: `z${zIdx}_door_${i}_top`, frontLabel: `Плъзгаща врата #${i + 1} (горна част)`,
                skipHandle: true
              });
              profBoxes.push(
                { x: dxPos, y: round1(slBaseY + bandBotOff - hProfThick), z: trackZ - 1, dx: slW, dy: hProfThick, dz: dThick + 2, anim: slideAnim },
                { x: dxPos, y: round1(slBaseY + bandBotOff + bandH), z: trackZ - 1, dx: slW, dy: hProfThick, dz: dThick + 2, anim: slideAnim }
              );
            }
            pushPart(`z${zIdx}_sl_bot`, 'Плъзгаща врата — долен панел', zDoorMat.id, botH, slW, slDoors, zEdgeObj, botBoxes, 'door');
            pushPart(`z${zIdx}_sl_band`, 'Плъзгаща врата — декоративна лента', bandMat.id, slW, bandH, slDoors, zEdgeObj, bandBoxes, 'door', null, bandMat.hasGrain ? { grainDir: 'width' } : null);
            pushPart(`z${zIdx}_sl_top`, 'Плъзгаща врата — горен панел', zDoorMat.id, topH, slW, slDoors, zEdgeObj, topBoxes, 'door');
            parts.push({
              key: `${cab.id}_z${zIdx}_sl_hprof`, cabId: cab.id, cabName: cabLabel,
              partName: 'Алуминиев H-делител (плъзгащи врати)', matId: bodyMat.id, matName: 'Алуминий (обков)', matCategory: 'hardware_visual',
              thickness: hProfThick, color: '#cbd5e1', secondaryColor: '#94a3b8', finish: 'gloss', grainLocked: false,
              finLen: slW, finWid: hProfThick, cutLen: slW, cutWid: hProfThick, qty: slDoors * 2,
              edge: { l1: 0, l2: 0, w1: 0, w2: 0 }, edge08Lm: 0, edge20Lm: 0, edge08Net: 0, edge20Net: 0, areaM2: 0,
              boxes: profBoxes, role: 'sliding_divider', visualOnly: true
            });
          } else {
            const bandW = Math.max(90, Math.min(Math.round(slW * 0.45), Math.round(num(rawAb.heightMm, 200))));
            const bandLeftOff = Math.max(60, Math.min(slW - bandW - 60, Math.round(slW * posRatio - bandW / 2)));
            const leftW = Math.max(60, round1(bandLeftOff - hProfThick));
            const rightW = Math.max(60, round1(slW - bandLeftOff - bandW - hProfThick));
            const lBoxes = [];
            const bBoxes = [];
            const rBoxes = [];
            const pBoxes = [];
            for (let i = 0; i < slDoors; i++) {
              const trackZ = i % 2 === 0 ? Math.max(10, D - 54) : Math.max(10, D - 24);
              const dxPos = round1(t + i * (slW - overlap));
              const slideAnim = { type: 'door-slide', dir: i % 2 === 0 ? 1 : -1, travel: Math.round(slW * 0.72) };
              const isRightLeaf = slDoors > 1 && i === slDoors - 1;
              lBoxes.push({
                x: dxPos, y: slBaseY, z: trackZ, dx: leftW, dy: slH, dz: dThick,
                anim: slideAnim, frontKey: isRightLeaf ? `z${zIdx}_door_${i}_l` : `z${zIdx}_door_${i}`, frontLabel: `Плъзгаща врата #${i + 1} (лява част)`,
                slideIndex: i, slideCount: slDoors, zoneHandleMode: zHandleMode, skipHandle: isRightLeaf
              });
              bBoxes.push({
                x: round1(dxPos + bandLeftOff), y: slBaseY, z: trackZ, dx: bandW, dy: slH, dz: dThick,
                anim: slideAnim, frontKey: `z${zIdx}_door_${i}_band`, frontLabel: `Плъзгаща врата #${i + 1} (вертикална лента)`,
                skipHandle: true
              });
              rBoxes.push({
                x: round1(dxPos + bandLeftOff + bandW + hProfThick), y: slBaseY, z: trackZ, dx: rightW, dy: slH, dz: dThick,
                anim: slideAnim, frontKey: isRightLeaf ? `z${zIdx}_door_${i}` : `z${zIdx}_door_${i}_r`, frontLabel: `Плъзгаща врата #${i + 1} (дясна част)`,
                slideIndex: i, slideCount: slDoors, zoneHandleMode: zHandleMode, skipHandle: !isRightLeaf
              });
              pBoxes.push(
                { x: round1(dxPos + bandLeftOff - hProfThick), y: slBaseY, z: trackZ - 1, dx: hProfThick, dy: slH, dz: dThick + 2, anim: slideAnim },
                { x: round1(dxPos + bandLeftOff + bandW), y: slBaseY, z: trackZ - 1, dx: hProfThick, dy: slH, dz: dThick + 2, anim: slideAnim }
              );
            }
            pushPart(`z${zIdx}_sl_left`, 'Плъзгаща врата — ляв панел', zDoorMat.id, slH, leftW, slDoors, zEdgeObj, lBoxes, 'door');
            pushPart(`z${zIdx}_sl_band`, 'Плъзгаща врата — вертикална лента', bandMat.id, slH, bandW, slDoors, zEdgeObj, bBoxes, 'door');
            pushPart(`z${zIdx}_sl_right`, 'Плъзгаща врата — десен панел', zDoorMat.id, slH, rightW, slDoors, zEdgeObj, rBoxes, 'door');
            parts.push({
              key: `${cab.id}_z${zIdx}_sl_hprof`, cabId: cab.id, cabName: cabLabel,
              partName: 'Алуминиев H-делител (плъзгащи врати)', matId: bodyMat.id, matName: 'Алуминий (обков)', matCategory: 'hardware_visual',
              thickness: hProfThick, color: '#cbd5e1', secondaryColor: '#94a3b8', finish: 'gloss', grainLocked: false,
              finLen: slH, finWid: hProfThick, cutLen: slH, cutWid: hProfThick, qty: slDoors * 2,
              edge: { l1: 0, l2: 0, w1: 0, w2: 0 }, edge08Lm: 0, edge20Lm: 0, edge08Net: 0, edge20Net: 0, areaM2: 0,
              boxes: pBoxes, role: 'sliding_divider', visualOnly: true
            });
          }
        } else {
          const slBoxes = [];
          for (let i = 0; i < slDoors; i++) {
            const trackZ = i % 2 === 0 ? Math.max(10, D - 54) : Math.max(10, D - 24);
            const dxPos = round1(t + i * (slW - overlap));
            slBoxes.push({
              x: dxPos, y: slBaseY, z: trackZ, dx: slW, dy: slH, dz: dThick,
              anim: { type: 'door-slide', dir: i % 2 === 0 ? 1 : -1, travel: Math.round(slW * 0.72) },
              frontKey: `z${zIdx}_door_${i}`,
              frontLabel: `Плъзгаща врата #${i + 1}`,
              slideIndex: i,
              slideCount: slDoors,
              zoneHandleMode: zHandleMode
            });
          }
          pushPart(`z${zIdx}_sl_door`, 'Плъзгаща врата', zDoorMat.id, slH, slW, slDoors, zEdgeObj, slBoxes, 'door');
        }
      } else if (kind === 'drawers') {
        const dCnt = Math.max(1, Math.min(6, Math.floor(num(z.count ?? z.drawers, 2))));
        const areaY = zIdx === 0 ? round1(legH + gapOut) : round1(curY - t / 2 + gapOut);
        const areaTopY = zIdx === zCount - 1 ? round1(legH + H - gapOut) : round1(curY + zH + t / 2 - gapOut);
        const areaH = Math.max(100, round1(areaTopY - areaY));
        buildDrawerSet(pushPart, parts, cab, cabLabel, state, {
          drawers: dCnt,
          areaX: zoneFrontX,
          areaY,
          areaW: zoneFrontW,
          areaH,
          frontZ: zoneFrontZ,
          tf: Math.max(8, num(zDoorMat.thickness, 18)),
          drGap,
          innerW,
          usableD,
          backFrontZ,
          t,
          tb,
          frontMat: zDoorMat,
          bodyMat,
          backMat,
          drawerBoxType: cab.drawerBoxType,
          doorEdgeObj: { l1: 2, l2: 2, w1: 2, w2: 2 },
          codePrefix: `z${zIdx}_`,
          zoneHandleMode: z.handleMode || z.handleStyle || ''
        });
      } else if (kind === 'open_shelves') {
        // ЗАБРАНЕНО е зона `open_shelves` да получава затворена врата!
        // При странично обърната колона (`facing: "right"` / `"left"`) рафтовете се простират до предния отворен ръб (отворени от 2 страни!) със заоблен външен ъгъл!
        const shCnt = Math.max(1, Math.min(8, Math.floor(num(z.shelfCount ?? z.shelves, 3))));
        const shX = isSideFacingOpenShelfCol ? (cab.facing === 'right' ? 0 : t) : t;
        const shW = isSideFacingOpenShelfCol ? (W - t) : innerW;
        const shDepth = Math.max(80, usableD - (z.roundedFrontCorners || isSideFacingOpenShelfCol ? 0 : 12));
        const wantRound = Boolean(z.roundedFrontCorners) || isSideFacingOpenShelfCol;
        const rCorner = wantRound ? Math.min(125, Math.max(45, Math.round(Math.min(shW * 0.30, shDepth * 0.34)))) : 0;
        const rCornerMode = isSideFacingOpenShelfCol
          ? (cab.facing === 'right' ? 'front_left' : 'front_right')
          : 'front_both';
        const shBoxes = [];
        for (let i = 1; i <= shCnt; i++) {
          const sy = round1(curY + (zH * i) / (shCnt + 1) - t / 2);
          shBoxes.push({
            x: shX,
            y: sy,
            z: backFrontZ,
            dx: shW,
            dy: t,
            dz: shDepth,
            cornerRadius: rCorner,
            isRoundedShelf: Boolean(rCorner > 0),
            roundedCornerMode: rCornerMode
          });
        }
        const shName = rCorner > 0
          ? `Заоблен отворен рафт (CNC дъга R${rCorner})`
          : `Отворен рафт (зона ${zIdx + 1})`;
        pushPart(`z${zIdx}_shelves`, shName, zShelfMat.id, shW, shDepth, shCnt, { l1: 2, l2: 0, w1: 2, w2: 0.8 }, shBoxes, 'shelf', null, rCorner > 0 ? { isCurvedMdf: true, cornerRadius: rCorner } : null);
      } else if (kind === 'cabinet' || kind === 'hinged_doors' || kind === 'antresol') {
        const dCnt = Math.max(1, Math.min(4, Math.floor(num(z.doors, kind === 'antresol' ? 2 : 1))));
        // По желание вътрешен рафт, ако затворената зона е достатъчно висока
        if (zH >= 480 && num(z.shelves, 1) > 0) {
          pushPart(`z${zIdx}_in_shelf`, `Вътрешен рафт (зона ${zIdx + 1})`, bodyMat.id, innerW, Math.max(80, usableD - 20), 1, { l1: 0.8, l2: 0, w1: 0, w2: 0 }, [
            { x: t, y: round1(curY + zH / 2 - t / 2), z: backFrontZ, dx: innerW, dy: t, dz: Math.max(80, usableD - 20) }
          ], 'shelf');
        }
        const areaY = zIdx === 0 ? round1(legH + gapOut) : round1(curY - t / 2 + gapOut);
        const areaTopY = zIdx === zCount - 1 ? round1(legH + H - gapOut) : round1(curY + zH + t / 2 - gapOut);
        const doorH = Math.max(100, round1(areaTopY - areaY));
        const dW = Math.max(80, round1((zoneFrontW - (dCnt - 1) * gapIn) / dCnt));
        const dThick = Math.max(8, num(zDoorMat.thickness, 18));
        const doorBoxes = [];
        for (let i = 0; i < dCnt; i++) {
          const dxPos = round1(zoneFrontX + i * (dW + gapIn));
          const hingeSide = dCnt === 1 ? (cab.doorHingeSide === 'right' ? 'door-right' : 'door-left') : ((i % 2 === 0) ? 'door-left' : 'door-right');
          doorBoxes.push({
            x: dxPos,
            y: areaY,
            z: zoneFrontZ,
            dx: dW,
            dy: doorH,
            dz: dThick,
            anim: { type: hingeSide },
            frontKey: `z${zIdx}_door_${i}`,
            frontLabel: kind === 'antresol'
              ? (dCnt === 1 ? 'Антресолна врата' : `Антресолна врата #${i + 1}`)
              : (zIdx === zCount - 1 ? `Горна врата (зона ${zIdx + 1})${dCnt > 1 ? ` #${i + 1}` : ''}` : `Вратичка (зона ${zIdx + 1})${dCnt > 1 ? ` #${i + 1}` : ''}`),
            zoneHandleMode: z.handleMode || z.handleStyle || ''
          });
        }
        pushPart(`z${zIdx}_door`, kind === 'antresol' ? 'Антресолна вратичка' : `Вратичка (зона ${zIdx + 1})`, zDoorMat.id, doorH, dW, dCnt, { l1: 2, l2: 2, w1: 2, w2: 2 }, doorBoxes, 'door');
      }
      // `kind === 'niche'` -> отворена ниша без врата и рафтове (LED се рисува в 3D при z.hasLed)

      curY = round1(curY + zH + t);
    });

    if (cab.hasPlinth && legH >= 40) {
      const plinthH = Math.max(35, legH - 4);
      pushPart('plinth', 'Цокъл', bodyMat.id, W, plinthH, 1, { l1: 2, l2: 0.8, w1: 0.8, w2: 0.8 }, [
        { x: 0, y: 0, z: Math.max(40, D - 50), dx: W, dy: plinthH, dz: t }
      ], 'plinth');
    }

    return [...parts, ...getBoundCustomParts(cab, state)];
  }

  // 5. Зона на чекмеджета отдолу + Таванче над чекмеджетата + Скъсени делители + Симетрични рафтове НАД чекмеджетата!
  // ЗАБРАНА: Открита етажерка (`open_shelf_tower`) НИКОГА не получава плътна предна врата!
  const isOpenShelfTower = cab.type === 'open_shelf_tower';
  const isSliding = !isOpenShelfTower && cab.doorOpenType === 'sliding' && num(cab.doors, 0) > 0;
  const frontTrackInset = isSliding ? 80 : 0;
  const shelfDepth = Math.max(60, usableD - frontTrackInset - 15);
  const dividers = Math.max(0, Math.floor(num(cab.dividers, 0)));
  const shelves = Math.max(0, Math.floor(num(cab.shelves, 0)));
  const doorsCountPre = Math.max(0, Math.floor(num(cab.doors, 0)));
  const drawersCountPre = Math.max(0, Math.floor(num(cab.drawers, 0)));
  const isDresserMidDrawers = doorsCountPre > 0 && drawersCountPre > 0 && cab.type === 'dresser' && dividers >= 2;
  const hasLowerDrawerZone = (doorsCountPre > 0 || isOpenShelfTower) && drawersCountPre > 0 && !isDresserMidDrawers;

  // Изчисляваме височината на зоната с чекмеджета отдолу, за да поставим таванче и да скъсим делителите + изместим рафтовете нагоре!
  const preGapOut = Math.max(0, num(cab.doorGapOuter ?? s.doorGapOuter, 2));
  const preDrGap = Math.max(0, num(s.drawerGap, 3));
  const preHorizInset = (cab.doorStyle || s.doorStyle) === 'inset' ? t : ((cab.doorStyle || s.doorStyle) === 'half_overlay' ? round1(t / 2) : 0);
  const preFrontH = Math.max(80, round1(H - 2 * preHorizInset - 2 * preGapOut));
  const lowerDrTotalH = hasLowerDrawerZone ? round1(Math.min(preFrontH * 0.42, drawersCountPre * 240)) : 0;

  let upperFloorY = legH + t; // Долна граница за делители и рафтове
  let upperInnerH = innerH;   // Височина на свободното горно пространство

  if (hasLowerDrawerZone && lowerDrTotalH > 60) {
    // Таванче на чекмеджетата (междинно дъно на гардероба/колоната) точно над най-горното чекмедже!
    const drDeckY = round1(legH + preHorizInset + preGapOut + lowerDrTotalH + preDrGap / 2 - t / 2);
    const deckDepth = Math.max(60, usableD - frontTrackInset);
    pushPart('dr_deck', 'Таван над чекмеджета (межд. дъно)', bodyMat.id, innerW, deckDepth, 1, { l1: 0.8, l2: 0, w1: 0, w2: 0 }, [
      { x: t, y: drDeckY, z: backFrontZ, dx: innerW, dy: t, dz: deckDepth }
    ], 'shelf');
    upperFloorY = round1(drDeckY + t);
    upperInnerH = Math.max(80, round1((legH + H - t) - upperFloorY));
  }

  const compCount = dividers + 1;
  const compW = Math.max(60, (innerW - dividers * t) / compCount);

  if (dividers > 0) {
    const divH = hasLowerDrawerZone ? upperInnerH : innerH;
    const divY = hasLowerDrawerZone ? upperFloorY : (legH + t);
    const divBoxes = [];
    for (let i = 1; i <= dividers; i++) {
      const dxPos = t + i * compW + (i - 1) * t;
      divBoxes.push({ x: dxPos, y: divY, z: backFrontZ, dx: t, dy: divH, dz: Math.max(60, usableD - frontTrackInset - 2) });
    }
    pushPart('divider', 'Вертикален делител', bodyMat.id, divH, Math.max(60, usableD - frontTrackInset - 2), dividers, { l1: 0.8, l2: 0, w1: 0, w2: 0 }, divBoxes, 'divider');
  }

  if (shelves > 0) {
    const shLen = Math.max(50, Math.round(compW - 2));
    const shelfBoxes = [];
    const railComp = cab.railComp === 'all' ? -1 : Math.min(compCount - 1, Math.max(0, Math.floor(num(cab.railComp, 0))));
    const topCeilingY = legH + H - t;

    if (dividers === 0) {
      // Симетрично разпределение между upperFloorY (таванчето на чекмеджетата или дъното) и горния таван!
      for (let i = 1; i <= shelves; i++) {
        const rawOffset = (upperInnerH * i) / (shelves + 1);
        const sy = round1(upperFloorY + (s.system32 ? snap32(rawOffset, true) : rawOffset) - t / 2);
        if (sy >= upperFloorY + 24 && sy <= topCeilingY - t - 24) {
          shelfBoxes.push({ x: t + 1, y: sy, z: backFrontZ + 2, dx: shLen, dy: t, dz: shelfDepth });
        }
      }
    } else {
      // Разпределяме рафтовете симетрично по отделенията в горното пространство (upperFloorY .. topCeilingY)
      const shelfComps = [];
      for (let cIdx = 0; cIdx < compCount; cIdx++) {
        if (!cab.hasRail || (cab.railComp !== 'all' && cIdx !== railComp)) {
          shelfComps.push(cIdx);
        }
      }
      // Ако има лост в конкретно отделение, слагаме 1 горен рафт над лоста (ако има >= 2 рафта), а останалите симетрично в другите отделения!
      let remainingShelves = shelves;
      if (cab.hasRail && cab.railComp !== 'all' && shelfComps.length > 0 && remainingShelves >= 1) {
        const railTopShelfY = Math.min(topCeilingY - t - 180, Math.max(upperFloorY + 120, topCeilingY - 340));
        const cx = t + railComp * (compW + t) + 1;
        shelfBoxes.push({ x: cx, y: round1(railTopShelfY), z: backFrontZ + 2, dx: shLen, dy: t, dz: shelfDepth });
        remainingShelves--;
      }

      const targetComps = shelfComps.length ? shelfComps : Array.from({ length: compCount }, (_, i) => i);
      const countsPerComp = targetComps.map(() => 0);
      for (let i = 0; i < remainingShelves; i++) {
        countsPerComp[i % targetComps.length]++;
      }
      targetComps.forEach((cIdx, tIdx) => {
        const cnt = countsPerComp[tIdx];
        const cx = t + cIdx * (compW + t) + 1;
        for (let k = 1; k <= cnt; k++) {
          // Идеално симетрично разпределение между таванчето на чекмеджетата (upperFloorY) и горния таван!
          const rawOffset = (upperInnerH * k) / (cnt + 1);
          const sy = round1(upperFloorY + (s.system32 ? snap32(rawOffset, true) : rawOffset) - t / 2);
          shelfBoxes.push({
            x: cx,
            y: Math.max(upperFloorY + 24, Math.min(topCeilingY - t - 24, sy)),
            z: backFrontZ + 2,
            dx: shLen,
            dy: t,
            dz: shelfDepth
          });
        }
      });
    }
    if (shelfBoxes.length) {
      if (cab.glassShelves) {
        const glassShelfBoxes = shelfBoxes.map(sb => Object.assign({}, sb, { dy: 6 }));
        pushPart('shelf', 'Стъклен рафт 6 мм (закалено стъкло)', 'mat_glass_4', shLen, shelfDepth, glassShelfBoxes.length, { l1: 0, l2: 0, w1: 0, w2: 0 }, glassShelfBoxes, 'shelf', null, {
          finish: 'glass',
          isGlassShelf: true
        });
      } else if (isOpenShelfTower && (cornerR > 0 || cab.roundedFrontCorners)) {
        const rShelf = cornerR > 0 ? cornerR : Math.min(85, Math.max(35, Math.round(Math.min(shLen * 0.24, shelfDepth * 0.26))));
        const roundedBoxes = shelfBoxes.map(sb => Object.assign({}, sb, { cornerRadius: rShelf, isRoundedShelf: true }));
        const shMatId = cab.shelfMatId || cab.frontMatId || bodyMat.id;
        pushPart('shelf', `Заоблен отворен рафт (CNC дъга R${rShelf})`, shMatId, shLen, shelfDepth, roundedBoxes.length, { l1: 2, l2: 0, w1: 0.8, w2: 0.8 }, roundedBoxes, 'shelf', null, {
          isCurvedMdf: true,
          cornerRadius: rShelf
        });
      } else {
        pushPart('shelf', 'Рафт', bodyMat.id, shLen, shelfDepth, shelfBoxes.length, { l1: 0.8, l2: 0, w1: 0, w2: 0 }, shelfBoxes, 'shelf');
      }
    }
  }

  // 6. Ъглова челна бленда (при долен или горен сляп ъглов шкаф — може да е отляво или отдясно за Г/П-образна кухня)
  const blindW = (cab.type === 'corner' || num(cab.blindWidth, 0) > 0)
    ? Math.max(0, Math.min(W - 220, num(cab.blindWidth, cab.type === 'corner' ? 500 : 0)))
    : 0;
  const blindOnRight = cab.blindSide === 'right';
  if (blindW > 0) {
    const blindX = blindOnRight ? round1(W - blindW - 2) : 2;
    const isInsetBlind = (cab.doorStyle || s.doorStyle || 'overlay') === 'inset';
    const blindZ = isInsetBlind ? D - tf : D + 2;
    pushPart('blind', 'Челна бленда (ъгъл)', frontMat.id, H - 4, blindW, 1, { l1: 2, l2: 2, w1: 2, w2: 2 }, [
      { x: blindX, y: legH + 2, z: blindZ, dx: blindW, dy: H - 4, dz: tf }
    ], 'blind');
  }

  // 7. Врати и чекмеджета (ПДЧ/МДФ или Стъкло 4–6 мм, закрит / полуоткрит / открит кант, точни фуги 0.1 мм)
  // ЗАБРАНА: Открита етажерка (`open_shelf_tower`) НИКОГА не генерира предни врати!
  const doors = isOpenShelfTower ? 0 : Math.max(0, Math.floor(num(cab.doors, 0)));
  const drawers = Math.max(0, Math.floor(num(cab.drawers, 0)));
  const isGlassDoor = cab.doorMaterialType === 'glass';
  const gHingeInfo = isGlassDoor ? glassHingeMeta(cab.glassHingeType || 'clamp') : null;
  const glassMatObj = state.materials.find(m => m.category === 'glass') || frontMat;
  const activeDoorMat = isGlassDoor ? glassMatObj : frontMat;
  const doorThick = isGlassDoor ? Math.max(4, Math.min(8, num(glassMatObj.thickness, 4))) : tf;

  const rawDoorStyle = cab.doorStyle || s.doorStyle || 'overlay';
  const doorStyle = (isGlassDoor && gHingeInfo.forcesInset) ? 'inset' : rawDoorStyle;
  const minGlassGap = isGlassDoor ? (gHingeInfo.code === 'clamp' ? 3 : 2.5) : 0;
  const gapOut = Math.max(minGlassGap, num(cab.doorGapOuter ?? (isGlassDoor ? minGlassGap : s.doorGapOuter), 2));
  const gapIn = Math.max(minGlassGap, num(cab.doorGapInner ?? (isGlassDoor ? minGlassGap : s.doorGapInner), 2));
  const drGap = Math.max(0, num(s.drawerGap, 3));
  const doorEdgeMm = isGlassDoor ? 0 : num(cab.doorEdgeMm ?? 2, 2);
  const doorEdgeObj = { l1: doorEdgeMm, l2: doorEdgeMm, w1: doorEdgeMm, w2: doorEdgeMm };

  const isInset = doorStyle === 'inset';
  const isHalf = doorStyle === 'half_overlay';
  const sideInsetMm = isInset ? t : (isHalf ? round1(t / 2) : 0);
  const horizInsetMm = isInset ? t : (isHalf ? round1(t / 2) : 0);

  const frontAreaX = blindW > 0
    ? (blindOnRight ? round1(sideInsetMm + gapOut) : round1(blindW + gapIn))
    : round1(sideInsetMm + gapOut);
  const frontAreaW = blindW > 0
    ? Math.max(100, round1(W - blindW - gapIn - gapOut))
    : Math.max(80, round1(W - 2 * sideInsetMm - 2 * gapOut));
  const frontAreaY = round1(legH + horizInsetMm + gapOut);
  const frontAreaH = Math.max(80, round1(H - 2 * horizInsetMm - 2 * gapOut));
  const frontZ = isInset ? D - tf : D + 2;
  const doorZ = isInset ? D - doorThick - (isGlassDoor ? 4 : 0) : D + 2;

  // Ако има едновременно врати и чекмеджета:
  if (doors > 0 && drawers > 0 && cab.type === 'dresser' && dividers >= 2) {
    const sideDoorW = Math.max(80, round1(compW + t - gapOut - gapIn / 2));
    const midAreaX = frontAreaX + sideDoorW + gapIn;
    const midAreaW = Math.max(80, round1(frontAreaW - 2 * sideDoorW - 2 * gapIn));
    const dLabel = isGlassDoor ? `Стъклена врата (${doorThick}мм)` : `Вратичка (${isInset ? 'открит кант' : (isHalf ? 'полуоткрит' : 'закрит кант')})`;

    pushPart('door', dLabel, activeDoorMat.id, frontAreaH, sideDoorW, 2, doorEdgeObj, [
      { x: frontAreaX, y: frontAreaY, z: doorZ, dx: sideDoorW, dy: frontAreaH, dz: doorThick, anim: { type: 'door-left' }, frontKey: 'door_0', frontLabel: 'Вратичка #1 (лява)' },
      { x: frontAreaX + frontAreaW - sideDoorW, y: frontAreaY, z: doorZ, dx: sideDoorW, dy: frontAreaH, dz: doorThick, anim: { type: 'door-right' }, frontKey: 'door_1', frontLabel: 'Вратичка #2 (дясна)' }
    ], 'door');

    buildDrawerSet(pushPart, parts, cab, cabLabel, state, {
      drawers, areaX: midAreaX, areaY: frontAreaY, areaW: midAreaW, areaH: frontAreaH,
      frontZ, tf, drGap, innerW: compW, usableD, backFrontZ, t, tb,
      frontMat, bodyMat, backMat, drawerBoxType: cab.drawerBoxType, doorEdgeObj: { l1: 2, l2: 2, w1: 2, w2: 2 }
    });
  } else {
    let doorsAreaY = frontAreaY;
    let doorsAreaH = frontAreaH;

    if (drawers > 0) {
      const isBaseOven = cab.type === 'base' && cab.appliance === 'oven' && doors === 0;
      const isTallOvenMw = cab.type === 'tall' && cab.appliance === 'oven_microwave';
      const isTallOvenOnly = cab.type === 'tall' && cab.appliance === 'oven';
      const drTotalH = isBaseOven
        ? Math.min(130, Math.max(95, round1(frontAreaH - 595)))
        : (isTallOvenMw
          ? Math.max(260, Math.min(370, round1((legH + 360) - frontAreaY - gapIn)))
          : (isTallOvenOnly
            ? Math.max(360, Math.min(720, round1((legH + 720) - frontAreaY - gapIn)))
            : ((doors > 0 || isOpenShelfTower) ? round1(Math.min(frontAreaH * 0.42, drawers * 240)) : frontAreaH)));
      doorsAreaY = round1(frontAreaY + drTotalH + drGap);
      doorsAreaH = Math.max(120, round1(frontAreaH - drTotalH - drGap));

      buildDrawerSet(pushPart, parts, cab, cabLabel, state, {
        drawers, areaX: frontAreaX, areaY: frontAreaY, areaW: frontAreaW, areaH: drTotalH,
        frontZ, tf, drGap, innerW, usableD, backFrontZ, t, tb,
        frontMat, bodyMat, backMat, drawerBoxType: cab.drawerBoxType, doorEdgeObj: { l1: 2, l2: 2, w1: 2, w2: 2 }
      });
    }

    if (doors > 0) {
      if (isSliding) {
        const overlap = 26;
        const slW = Math.max(200, round1((innerW + overlap * (doors - 1)) / doors));
        const slH = Math.max(120, round1(innerH - 36));
        const slBaseY = round1(legH + t + 18);
        const ab = (cab.accentBand && typeof cab.accentBand === 'object' && cab.accentBand.enabled !== false) ? cab.accentBand : null;

        // Алуминиеви релси (горна и долна) — вписани чисто вътре в корпуса!
        parts.push({
          key: `${cab.id}_sl_tracks`,
          cabId: cab.id,
          cabName: cabLabel,
          partName: 'Алуминиеви релси плъзгащи врати (горна + долна)',
          matId: bodyMat.id,
          matName: 'Алуминий (обков)',
          matCategory: 'hardware_visual',
          thickness: 18,
          color: '#cbd5e1',
          secondaryColor: '#94a3b8',
          finish: 'gloss',
          grainLocked: false,
          finLen: innerW,
          finWid: 60,
          cutLen: innerW,
          cutWid: 60,
          qty: 2,
          edge: { l1: 0, l2: 0, w1: 0, w2: 0 },
          edge08Lm: 0,
          edge20Lm: 0,
          edge08Net: 0,
          edge20Net: 0,
          areaM2: 0,
          boxes: [
            { x: t, y: legH + t, z: Math.max(0, D - 68), dx: innerW, dy: 16, dz: 64 },
            { x: t, y: legH + H - t - 16, z: Math.max(0, D - 68), dx: innerW, dy: 16, dz: 64 }
          ],
          role: 'sliding_track',
          visualOnly: true
        });

        if (ab) {
          const bandMat = getMaterialById(state.materials, ab.materialId || bodyMat.id);
          const orient = ab.orientation === 'vertical' ? 'vertical' : 'horizontal';
          const posRatio = Math.max(0.22, Math.min(0.78, num(ab.posRatio, 0.5)));
          const hProfThick = 6; // тънък алуминиев H-профил делител между сегментите

          if (orient === 'horizontal') {
            const bandH = Math.max(100, Math.min(Math.round(slH * 0.5), Math.round(num(ab.heightMm, 240))));
            const bandBotOff = Math.max(60, Math.min(slH - bandH - 60, Math.round(slH * posRatio - bandH / 2)));
            const botH = Math.max(60, round1(bandBotOff - hProfThick));
            const topH = Math.max(60, round1(slH - bandBotOff - bandH - hProfThick));

            const botBoxes = [];
            const bandBoxes = [];
            const topBoxes = [];
            const profBoxes = [];

            for (let i = 0; i < doors; i++) {
              // Реален Z-отстъп между задно и предно крило, строго вписани вътре в корпуса (z + doorThick <= D - 4)
              const trackZ = i % 2 === 0 ? Math.max(10, D - 54) : Math.max(10, D - 24);
              const dxPos = round1(t + i * (slW - overlap));
              const slideAnim = { type: 'door-slide', dir: i % 2 === 0 ? 1 : -1, travel: Math.round(slW * 0.72) };
              botBoxes.push({
                x: dxPos, y: slBaseY, z: trackZ, dx: slW, dy: botH, dz: doorThick,
                anim: slideAnim, frontKey: `door_${i}_bot`, frontLabel: `Плъзгаща врата #${i + 1} (долна част)`,
                skipHandle: true
              });
              bandBoxes.push({
                x: dxPos, y: round1(slBaseY + bandBotOff), z: trackZ, dx: slW, dy: bandH, dz: doorThick,
                anim: slideAnim, frontKey: `door_${i}`, frontLabel: `Плъзгаща врата #${i + 1} (с декоративна лента)`,
                slideIndex: i, slideCount: doors, accentBandEnabled: true, accentBandOrientation: 'horizontal', accentBandPosRatio: 0.5
              });
              topBoxes.push({
                x: dxPos, y: round1(slBaseY + bandBotOff + bandH + hProfThick), z: trackZ, dx: slW, dy: topH, dz: doorThick,
                anim: slideAnim, frontKey: `door_${i}_top`, frontLabel: `Плъзгаща врата #${i + 1} (горна част)`,
                skipHandle: true
              });
              profBoxes.push(
                { x: dxPos, y: round1(slBaseY + bandBotOff - hProfThick), z: trackZ - 1, dx: slW, dy: hProfThick, dz: doorThick + 2, anim: slideAnim },
                { x: dxPos, y: round1(slBaseY + bandBotOff + bandH), z: trackZ - 1, dx: slW, dy: hProfThick, dz: doorThick + 2, anim: slideAnim }
              );
            }

            pushPart('sl_bot', 'Плъзгаща врата — долен панел', activeDoorMat.id, botH, slW, doors, doorEdgeObj, botBoxes, 'door');
            pushPart('sl_band', 'Плъзгаща врата — декоративна лента', bandMat.id, slW, bandH, doors, doorEdgeObj, bandBoxes, 'door', null, bandMat.hasGrain ? { grainDir: 'width' } : null);
            pushPart('sl_top', 'Плъзгаща врата — горен панел', activeDoorMat.id, topH, slW, doors, doorEdgeObj, topBoxes, 'door');
            parts.push({
              key: `${cab.id}_sl_hprof`,
              cabId: cab.id,
              cabName: cabLabel,
              partName: 'Алуминиев H-делител (плъзгащи врати)',
              matId: bodyMat.id,
              matName: 'Алуминий (обков)',
              matCategory: 'hardware_visual',
              thickness: hProfThick,
              color: '#cbd5e1',
              secondaryColor: '#94a3b8',
              finish: 'gloss',
              grainLocked: false,
              finLen: slW,
              finWid: hProfThick,
              cutLen: slW,
              cutWid: hProfThick,
              qty: doors * 2,
              edge: { l1: 0, l2: 0, w1: 0, w2: 0 },
              edge08Lm: 0,
              edge20Lm: 0,
              edge08Net: 0,
              edge20Net: 0,
              areaM2: 0,
              boxes: profBoxes,
              role: 'sliding_divider',
              visualOnly: true
            });
          } else {
            // Вертикална декоративна лента на плъзгащото крило
            const bandW = Math.max(90, Math.min(Math.round(slW * 0.45), Math.round(num(ab.heightMm, 200))));
            const bandLeftOff = Math.max(60, Math.min(slW - bandW - 60, Math.round(slW * posRatio - bandW / 2)));
            const leftW = Math.max(60, round1(bandLeftOff - hProfThick));
            const rightW = Math.max(60, round1(slW - bandLeftOff - bandW - hProfThick));

            const lBoxes = [];
            const bBoxes = [];
            const rBoxes = [];
            const pBoxes = [];
            for (let i = 0; i < doors; i++) {
              const trackZ = i % 2 === 0 ? Math.max(10, D - 54) : Math.max(10, D - 24);
              const dxPos = round1(t + i * (slW - overlap));
              const slideAnim = { type: 'door-slide', dir: i % 2 === 0 ? 1 : -1, travel: Math.round(slW * 0.72) };
              const isRightLeaf = doors > 1 && i === doors - 1;
              lBoxes.push({
                x: dxPos, y: slBaseY, z: trackZ, dx: leftW, dy: slH, dz: doorThick,
                anim: slideAnim, frontKey: isRightLeaf ? `door_${i}_l` : `door_${i}`, frontLabel: `Плъзгаща врата #${i + 1} (лява част)`,
                slideIndex: i, slideCount: doors, skipHandle: isRightLeaf
              });
              bBoxes.push({
                x: round1(dxPos + bandLeftOff), y: slBaseY, z: trackZ, dx: bandW, dy: slH, dz: doorThick,
                anim: slideAnim, frontKey: `door_${i}_band`, frontLabel: `Плъзгаща врата #${i + 1} (вертикална лента)`,
                skipHandle: true
              });
              rBoxes.push({
                x: round1(dxPos + bandLeftOff + bandW + hProfThick), y: slBaseY, z: trackZ, dx: rightW, dy: slH, dz: doorThick,
                anim: slideAnim, frontKey: isRightLeaf ? `door_${i}` : `door_${i}_r`, frontLabel: `Плъзгаща врата #${i + 1} (дясна част)`,
                slideIndex: i, slideCount: doors, skipHandle: !isRightLeaf
              });
              pBoxes.push(
                { x: round1(dxPos + bandLeftOff - hProfThick), y: slBaseY, z: trackZ - 1, dx: hProfThick, dy: slH, dz: doorThick + 2, anim: slideAnim },
                { x: round1(dxPos + bandLeftOff + bandW), y: slBaseY, z: trackZ - 1, dx: hProfThick, dy: slH, dz: doorThick + 2, anim: slideAnim }
              );
            }
            pushPart('sl_left', 'Плъзгаща врата — ляв панел', activeDoorMat.id, slH, leftW, doors, doorEdgeObj, lBoxes, 'door');
            pushPart('sl_band', 'Плъзгаща врата — вертикална лента', bandMat.id, slH, bandW, doors, doorEdgeObj, bBoxes, 'door');
            pushPart('sl_right', 'Плъзгаща врата — десен панел', activeDoorMat.id, slH, rightW, doors, doorEdgeObj, rBoxes, 'door');
            parts.push({
              key: `${cab.id}_sl_hprof`, cabId: cab.id, cabName: cabLabel,
              partName: 'Алуминиев H-делител (плъзгащи врати)', matId: bodyMat.id, matName: 'Алуминий (обков)', matCategory: 'hardware_visual',
              thickness: hProfThick, color: '#cbd5e1', secondaryColor: '#94a3b8', finish: 'gloss', grainLocked: false,
              finLen: slH, finWid: hProfThick, cutLen: slH, cutWid: hProfThick, qty: doors * 2,
              edge: { l1: 0, l2: 0, w1: 0, w2: 0 }, edge08Lm: 0, edge20Lm: 0, edge08Net: 0, edge20Net: 0, areaM2: 0,
              boxes: pBoxes, role: 'sliding_divider', visualOnly: true
            });
          }
        } else {
          const doorBoxes = [];
          for (let i = 0; i < doors; i++) {
            const trackZ = i % 2 === 0 ? Math.max(10, D - 54) : Math.max(10, D - 24);
            const dxPos = round1(t + i * (slW - overlap));
            doorBoxes.push({
              x: dxPos, y: slBaseY, z: trackZ, dx: slW, dy: slH, dz: doorThick,
              anim: { type: 'door-slide', dir: i % 2 === 0 ? 1 : -1, travel: Math.round(slW * 0.72) },
              frontKey: `door_${i}`,
              frontLabel: `Плъзгаща врата #${i + 1}`,
              slideIndex: i,
              slideCount: doors
            });
          }
          pushPart('door', isGlassDoor ? 'Плъзгаща стъклена врата' : 'Плъзгаща врата', activeDoorMat.id, slH, slW, doors, doorEdgeObj, doorBoxes, 'door');
        }
      } else if (cab.doorOpenType === 'lift') {
        const liftMech = liftMechanismMeta(cab.liftMechanism || 'gas');
        const liftW = Math.max(80, round1(frontAreaW));
        const liftH = Math.max(80, round1((doorsAreaH - (doors - 1) * gapIn) / doors));
        const doorBoxes = [];
        const isBiFold = liftMech.isBiFold && doors === 2;
        for (let i = 0; i < doors; i++) {
          const dyPos = round1(doorsAreaY + i * (liftH + gapIn));
          let anim;
          if (isBiFold) {
            anim = i === 1
              ? { type: 'door-lift-bifold-top', mech: liftMech.code, lowerH: liftH, gapIn }
              : { type: 'door-lift-bifold-bottom', mech: liftMech.code, upperTopY: round1(doorsAreaY + doorsAreaH), upperH: liftH, gapIn };
          } else {
            anim = { type: 'door-lift', mech: liftMech.code };
          }
          const liftKey = doors === 1 ? (cab.isTopBridge ? 'antresol' : 'door_0') : (doors === 2 ? (i === 1 ? 'flap_top' : 'flap_bottom') : `flap_${i}`);
          const liftLbl = doors === 1
            ? (cab.isTopBridge ? 'Антресолна клапа' : 'Вдигаща клапа')
            : (doors === 2 ? (i === 1 ? 'Горна клапа' : 'Долна клапа') : `Вдигаща клапа #${doors - i}`);
          doorBoxes.push({
            x: frontAreaX, y: dyPos, z: doorZ, dx: liftW, dy: liftH, dz: doorThick,
            anim,
            frontKey: liftKey,
            frontLabel: liftLbl
          });
        }
        const styleTag = isInset ? 'открит кант' : (isHalf ? 'полуоткрит' : 'закрит кант');
        const liftPrefix = isBiFold ? 'Сгъваема вдигаща врата (HF)' : 'Вдигаща врата (клапа)';
        const dLabel = isGlassDoor
          ? `${liftPrefix} • Стъкло ${doorThick}мм (${styleTag})`
          : `${liftPrefix} (${styleTag})`;
        // Дължината (len) е хоризонталната ширина на клапата (естествен хоризонтален фладер + горни панти по дължината)
        pushPart('door', dLabel, activeDoorMat.id, liftW, liftH, doors, doorEdgeObj, doorBoxes, 'door');
        const lastLiftPart = parts[parts.length - 1];
        if (lastLiftPart && !state.partOverrides?.[lastLiftPart.key]?.grainDir && (activeDoorMat.hasGrain || lastLiftPart.finish === 'wood')) {
          lastLiftPart.grainDir = 'width';
        }
      } else {
        const dW = Math.max(60, round1((frontAreaW - (doors - 1) * gapIn) / doors));
        const styleTag = isInset ? 'открит кант' : (isHalf ? 'полуоткрит' : 'закрит кант');
        const dLabel = isGlassDoor ? `Стъклена врата ${doorThick}мм (${styleTag})` : `Вратичка (${styleTag})`;
        const isTallOvenCol = cab.type === 'tall' && (cab.appliance === 'oven' || cab.appliance === 'oven_microwave') && frontAreaH >= 1500;
        const topCapH = (cab.type === 'tall' && num(cab.topCapHeight, 0) >= 180 && num(cab.topCapHeight, 0) < frontAreaH - 900)
          ? round1(num(cab.topCapHeight, 0))
          : 0;

        if (isTallOvenCol) {
          // Висока колона с вградена фурна (+ микровълнова):
          // При фурна + микровълнова (ергономичен евро стандарт!) фурната слиза на ПОЛОВИН долен шкаф (360 мм -> Y=460 мм), за да е удобна микровълновата!
          const isOvenMw = cab.appliance === 'oven_microwave';
          const nicheH = isOvenMw ? 980 : 595;
          const lowerTopTarget = isOvenMw ? (legH + 360) : (legH + 720);
          const lowerTargetH = Math.max(260, Math.min(720, round1(lowerTopTarget - frontAreaY - gapIn)));
          const nicheStartY = drawers > 0 ? round1(doorsAreaY) : round1(frontAreaY + lowerTargetH + gapIn);
          const nicheEndY = round1(nicheStartY + nicheH);
          const upperStartY = round1(nicheEndY + gapIn);
          const topLimitY = round1(frontAreaY + frontAreaH);
          const upperTotalH = Math.max(0, round1(topLimitY - upperStartY));
          const hingeSide = cab.doorHingeSide === 'right' ? 'door-right' : 'door-left';

          // Носещи рафтове под и над нишата на фурната
          const ovShelfD = Math.max(80, usableD - 20);
          pushPart('oven_shelf', 'Рафт под/над фурна', bodyMat.id, innerW, ovShelfD, 2, { l1: 0.8, l2: 0, w1: 0, w2: 0 }, [
            { x: t, y: round1(nicheStartY - t), z: backFrontZ, dx: innerW, dy: t, dz: ovShelfD },
            { x: t, y: round1(nicheEndY), z: backFrontZ, dx: innerW, dy: t, dz: ovShelfD }
          ], 'shelf');

          const upperDoorLabel = isOvenMw ? 'Горна врата (над МВ)' : 'Горна врата (над фурна)';
          // Долна врата под фурната (само ако няма долни чекмеджета)
          if (drawers === 0) {
            pushPart('door_lower', `${dLabel} долна`, activeDoorMat.id, lowerTargetH, frontAreaW, 1, doorEdgeObj, [
              { x: frontAreaX, y: doorsAreaY, z: doorZ, dx: frontAreaW, dy: lowerTargetH, dz: doorThick, anim: { type: hingeSide }, splitPos: 'lower', frontKey: 'lower', frontLabel: 'Долна врата (под фурна)' }
            ], 'door');
          }
          // Горна врата над фурната (+ отделна антресолна врата, ако има горен втори ред)
          if (topCapH > 0 && upperTotalH > topCapH + 180) {
            const midUpH = round1(upperTotalH - topCapH - gapIn);
            pushPart('door_upper', `${dLabel} горна`, activeDoorMat.id, midUpH, frontAreaW, 1, doorEdgeObj, [
              { x: frontAreaX, y: upperStartY, z: doorZ, dx: frontAreaW, dy: midUpH, dz: doorThick, anim: { type: hingeSide }, splitPos: 'upper', frontKey: 'upper', frontLabel: upperDoorLabel }
            ], 'door');
            pushPart('door_topcap', `${dLabel} антресол`, activeDoorMat.id, topCapH, frontAreaW, 1, doorEdgeObj, [
              { x: frontAreaX, y: round1(topLimitY - topCapH), z: doorZ, dx: frontAreaW, dy: topCapH, dz: doorThick, anim: { type: 'door-lift', mech: 'gas' }, splitPos: 'topcap', frontKey: 'antresol', frontLabel: 'Антресолна врата (най-горе)' }
            ], 'door');
          } else if (upperTotalH >= 140) {
            pushPart('door_upper', `${dLabel} горна`, activeDoorMat.id, upperTotalH, frontAreaW, 1, doorEdgeObj, [
              { x: frontAreaX, y: upperStartY, z: doorZ, dx: frontAreaW, dy: upperTotalH, dz: doorThick, anim: { type: hingeSide }, splitPos: 'upper', frontKey: 'upper', frontLabel: upperDoorLabel }
            ], 'door');
          }
        } else if (cab.type === 'tall' && (cab.splitDoors || topCapH > 0) && doorsAreaH >= 1500) {
          // Висока колона с разделена долна и горна врата (+ опционална антресолна врата наравно с втория горен ред!)
          const topLimitY = round1(doorsAreaY + doorsAreaH);
          const bodySpanH = topCapH > 0 ? round1(doorsAreaH - topCapH - gapIn) : doorsAreaH;
          const lowerH = topCapH > 0
            ? Math.min(bodySpanH - 420, Math.max(680, round1((legH + 720) - doorsAreaY - gapIn)))
            : Math.min(bodySpanH - 420, Math.max(700, round1(bodySpanH * 0.54)));
          const upperH = Math.max(360, round1(bodySpanH - lowerH - gapIn));
          const lowerBoxes = [];
          const upperBoxes = [];
          const capBoxes = [];
          const isFridgeCol = cab.appliance === 'fridge';
          for (let i = 0; i < doors; i++) {
            const dxPos = round1(frontAreaX + i * (dW + gapIn));
            let hingeSide;
            if (doors === 1) {
              if (cab.doorHingeSide === 'right') hingeSide = 'door-right';
              else if (cab.doorHingeSide === 'left') hingeSide = 'door-left';
              else hingeSide = 'door-left';
            } else {
              hingeSide = (i % 2 === 0) ? 'door-left' : 'door-right';
            }
            const suf = doors === 1 ? '' : `_${i}`;
            const numTag = doors === 1 ? '' : ` #${i + 1}`;
            lowerBoxes.push({
              x: dxPos, y: doorsAreaY, z: doorZ, dx: dW, dy: lowerH, dz: doorThick, anim: { type: hingeSide }, splitPos: 'lower',
              frontKey: (isFridgeCol ? 'fridge_bottom' : 'lower') + suf,
              frontLabel: (isFridgeCol ? 'Долна врата (фризер)' : 'Долна вратичка') + numTag
            });
            upperBoxes.push({
              x: dxPos, y: round1(doorsAreaY + lowerH + gapIn), z: doorZ, dx: dW, dy: upperH, dz: doorThick, anim: { type: hingeSide }, splitPos: 'upper',
              frontKey: (isFridgeCol ? 'fridge_top' : 'upper') + suf,
              frontLabel: (isFridgeCol ? 'Горна врата (хладилник)' : 'Горна вратичка') + numTag
            });
            if (topCapH > 0) {
              capBoxes.push({
                x: dxPos, y: round1(topLimitY - topCapH), z: doorZ, dx: dW, dy: topCapH, dz: doorThick, anim: { type: 'door-lift', mech: 'gas' }, splitPos: 'topcap',
                frontKey: 'antresol' + suf,
                frontLabel: 'Антресолна врата (най-горе)' + numTag
              });
            }
          }
          pushPart('door_lower', `${dLabel} долна`, activeDoorMat.id, lowerH, dW, doors, doorEdgeObj, lowerBoxes, 'door');
          pushPart('door_upper', `${dLabel} горна`, activeDoorMat.id, upperH, dW, doors, doorEdgeObj, upperBoxes, 'door');
          if (capBoxes.length) {
            pushPart('door_topcap', `${dLabel} антресол`, activeDoorMat.id, topCapH, dW, doors, doorEdgeObj, capBoxes, 'door');
          }
        } else {
          const isVitrine = cab.type === 'glass_vitrine' || Boolean(cab.hasAluFrame);
          const hasMirrorDoor = Boolean(cab.mirrorDoor) || cab.doorMaterialType === 'mirror';
          const mirrorMat = getMaterialById(state.materials, 'mat_mirror_4');
          const doorBoxes = [];
          const mirrorBoxes = [];
          for (let i = 0; i < doors; i++) {
            const dxPos = round1(frontAreaX + i * (dW + gapIn));
            let hingeSide;
            if (doors === 1) {
              if (cab.doorHingeSide === 'right') hingeSide = 'door-right';
              else if (cab.doorHingeSide === 'left') hingeSide = 'door-left';
              else if (blindW > 0 && !blindOnRight) hingeSide = 'door-right';
              else hingeSide = 'door-left';
            } else {
              hingeSide = (i % 2 === 0) ? 'door-left' : 'door-right';
            }
            const isThisMirror = hasMirrorDoor && (doors === 1 || i === Math.floor(doors / 2));
            const sideHint = doors === 1 ? '' : (doors === 2 ? (i === 0 ? ' (лява)' : ' (дясна)') : ` #${i + 1}`);
            const boxObj = {
              x: dxPos, y: doorsAreaY, z: doorZ, dx: dW, dy: doorsAreaH, dz: doorThick,
              anim: { type: hingeSide },
              isVitrineFrame: isVitrine,
              frontKey: `door_${i}`,
              frontLabel: isThisMirror ? `Огледална врата${sideHint}` : (doors === 1 ? 'Вратичка' : `Вратичка${sideHint}`)
            };
            if (isThisMirror) mirrorBoxes.push(boxObj);
            else doorBoxes.push(boxObj);
          }
          if (doorBoxes.length) {
            const doorTag = isFlutedFront ? `Оребрена врата МДФ (${styleTag})` : (isVitrine ? `Витринна стъклена врата с рамка (${doorThick}мм)` : dLabel);
            pushPart('door', doorTag, activeDoorMat.id, doorsAreaH, dW, doorBoxes.length, doorEdgeObj, doorBoxes, 'door', null, {
              isFluted: isFlutedFront && !isGlassDoor,
              finish: (isFlutedFront && !isGlassDoor) ? 'fluted' : activeDoorMat.finish,
              isVitrineFrame: isVitrine
            });
          }
          if (mirrorBoxes.length) {
            pushPart('door_mirror', 'Огледална врата (огледало 4 мм + ПДЧ основа)', mirrorMat.id, doorsAreaH, dW, mirrorBoxes.length, { l1: 2, l2: 2, w1: 2, w2: 2 }, mirrorBoxes, 'door', null, {
              finish: 'mirror',
              isMirrorDoor: true
            });
          }
        }
      }
    }
  }

  // 8. Цокъл (Plinth)
  if (cab.hasPlinth && legH >= 40) {
    const plinthH = Math.max(35, legH - 4);
    pushPart('plinth', 'Цокъл', frontMat.id, W, plinthH, 1, { l1: 2, l2: 0.8, w1: 0.8, w2: 0.8 }, [
      { x: 0, y: 0, z: Math.max(60, D - 60), dx: W, dy: plinthH, dz: tf }
    ], 'plinth');
  }

  // 9. Индивидуален кухненски плот (скрива се автоматично, ако стаята има включен ОБЩ цял плот!)
  const hasRoomUnifiedWorktop = !!roomObj?.worktop?.enabled;
  if (!hasRoomUnifiedWorktop && cab.hasWorktop && (cab.type === 'base' || cab.type === 'corner')) {
    const over = Math.max(0, num(cab.worktopOverhang, 40));
    const wtD = D + over;
    pushPart('worktop', `Плот (${tw} мм)`, worktopMat.id, W, wtD, 1, { l1: 2, l2: 0, w1: 0, w2: 0 }, [
      { x: 0, y: legH + H, z: 0, dx: W, dy: tw, dz: wtD }
    ], 'worktop');
  }

  return [...parts, ...getBoundCustomParts(cab, state)];
}

function buildDrawerSet(pushPart, parts, cab, cabLabel, state, opt) {
  const { drawers, areaX, areaY, areaW, areaH, frontZ, tf, drGap, innerW, usableD, backFrontZ, t, tb, frontMat, bodyMat, backMat, drawerBoxType, doorEdgeObj, codePrefix = '', zoneHandleMode = '' } = opt;
  const drH = Math.max(60, round1((areaH - (drawers - 1) * drGap) / drawers));
  const travel = Math.min(380, Math.round(usableD * 0.68));

  // Чела на чекмеджетата (i = 0 е най-долното, i = drawers - 1 е най-горното)
  const frontBoxes = [];
  for (let i = 0; i < drawers; i++) {
    const dyPos = round1(areaY + i * (drH + drGap));
    const rankFromTop = drawers - i;
    const posHint = drawers === 1 ? '' : (rankFromTop === 1 ? ' (горно)' : (rankFromTop === drawers ? ' (долно)' : ''));
    frontBoxes.push({
      x: areaX, y: dyPos, z: frontZ, dx: areaW, dy: drH, dz: tf,
      anim: { type: 'drawer', travel },
      frontKey: `${codePrefix}drawer_${i}`,
      frontLabel: drawers === 1 ? 'Чело чекмедже' : `Чекмедже #${rankFromTop}${posHint}`,
      zoneHandleMode
    });
  }
  pushPart(`${codePrefix}dr_front`, 'Чекмедже лице', frontMat.id, areaW, drH, drawers, doorEdgeObj || { l1: 2, l2: 2, w1: 2, w2: 2 }, frontBoxes, 'drawer_front');

  // Реални кутии за чекмеджета (ПДЧ кутия или метална система Tandembox)
  const runnerLengths = [250, 300, 350, 400, 450, 500, 550];
  const maxBoxD = Math.max(250, usableD - 35);
  const boxD = runnerLengths.reduce((best, r) => (r <= maxBoxD ? r : best), 250);
  const boxH = Math.max(70, Math.min(180, drH - 42));
  const boxZ = Math.max(backFrontZ + 10, frontZ - boxD - 2);

  if (drawerBoxType === 'metal') {
    // Blum Tandembox стандарт: задна стена = innerW - 87, дъно = innerW - 75 × boxD - 24 + метални страници (визуални в 3D)
    const bW = Math.max(80, Math.round(innerW - 87));
    const botW = Math.max(80, Math.round(innerW - 75));
    const botD = Math.max(150, boxD - 24);
    const backBoxes = [];
    const botBoxes = [];
    const metalSideBoxes = [];
    const metalT = 12;
    for (let i = 0; i < drawers; i++) {
      const baseY = areaY + i * (drH + drGap) + 18;
      const cx = areaX + (areaW - botW) / 2;
      backBoxes.push({ x: areaX + (areaW - bW) / 2, y: baseY + t, z: boxZ, dx: bW, dy: boxH, dz: t, anim: { type: 'drawer', travel } });
      botBoxes.push({ x: cx, y: baseY, z: boxZ, dx: botW, dy: t, dz: botD, anim: { type: 'drawer', travel } });
      metalSideBoxes.push(
        { x: cx - metalT, y: baseY, z: boxZ, dx: metalT, dy: boxH + t, dz: boxD, anim: { type: 'drawer', travel }, isMetalHardware: true },
        { x: cx + botW, y: baseY, z: boxZ, dx: metalT, dy: boxH + t, dz: boxD, anim: { type: 'drawer', travel }, isMetalHardware: true }
      );
    }
    pushPart(`${codePrefix}dr_back`, 'Чекмедже гръб (мет. система)', bodyMat.id, bW, boxH, drawers, { l1: 0.8, l2: 0, w1: 0, w2: 0 }, backBoxes, 'drawer_box');
    pushPart(`${codePrefix}dr_bot`, 'Чекмедже дъно (16/18 мм)', bodyMat.id, botD, botW, drawers, { l1: 0, l2: 0, w1: 0, w2: 0 }, botBoxes, 'drawer_box');
    // Металните страници се рисуват в 3D (част от комплекта Tandembox, не се режат от ПДЧ)
    parts.push({
      key: `${cab.id}_${codePrefix}dr_metal_sides`,
      cabId: cab.id,
      cabName: cabLabel,
      partName: 'Метални страници (Tandembox)',
      matId: bodyMat.id,
      matName: 'Метал (обков)',
      matCategory: 'hardware_visual',
      thickness: metalT,
      color: '#cbd5e1',
      secondaryColor: '#94a3b8',
      finish: 'gloss',
      grainLocked: false,
      finLen: boxD,
      finWid: boxH,
      cutLen: boxD,
      cutWid: boxH,
      qty: drawers * 2,
      edge: { l1: 0, l2: 0, w1: 0, w2: 0 },
      edge08Lm: 0,
      edge20Lm: 0,
      edge08Net: 0,
      edge20Net: 0,
      areaM2: 0,
      boxes: metalSideBoxes,
      role: 'drawer_box',
      visualOnly: true
    });
  } else {
    // Пълна ПДЧ кутия с 26 мм хлабина за сачмени/скрити водачи (2 × 13 мм)
    const boxOuterW = Math.max(100, Math.round(innerW - 26));
    const boxInnerW = Math.max(60, boxOuterW - 2 * t);
    const sideBoxes = [];
    const fbBoxes = [];
    const botBoxes = [];
    for (let i = 0; i < drawers; i++) {
      const baseY = areaY + i * (drH + drGap) + 16;
      const bx = areaX + (areaW - boxOuterW) / 2;
      sideBoxes.push(
        { x: bx, y: baseY, z: boxZ, dx: t, dy: boxH, dz: boxD, anim: { type: 'drawer', travel } },
        { x: bx + boxOuterW - t, y: baseY, z: boxZ, dx: t, dy: boxH, dz: boxD, anim: { type: 'drawer', travel } }
      );
      fbBoxes.push(
        { x: bx + t, y: baseY, z: boxZ, dx: boxInnerW, dy: boxH, dz: t, anim: { type: 'drawer', travel } },
        { x: bx + t, y: baseY, z: boxZ + boxD - t, dx: boxInnerW, dy: boxH, dz: t, anim: { type: 'drawer', travel } }
      );
      botBoxes.push(
        { x: bx + 2, y: baseY - tb, z: boxZ + 2, dx: boxOuterW - 4, dy: tb, dz: boxD - 4, anim: { type: 'drawer', travel } }
      );
    }
    pushPart(`${codePrefix}dr_side`, 'Чекмедже страница', bodyMat.id, boxD, boxH, drawers * 2, { l1: 0.8, l2: 0, w1: 0, w2: 0 }, sideBoxes, 'drawer_box');
    pushPart(`${codePrefix}dr_fb`, 'Чекмедже предна/задна', bodyMat.id, boxInnerW, boxH, drawers * 2, { l1: 0.8, l2: 0, w1: 0, w2: 0 }, fbBoxes, 'drawer_box');
    pushPart(`${codePrefix}dr_bot_hdf`, `Чекмедже дъно HDF (${tb} мм)`, backMat.id, boxD - 4, boxOuterW - 4, drawers, { l1: 0, l2: 0, w1: 0, w2: 0 }, botBoxes, 'drawer_box');
  }
}

function getBoundCustomParts(cab, state) {
  const cQty = Math.max(1, Math.floor(num(cab.cabQty, 1)));
  const roomObj = (state.rooms || []).find(r => r.id === cab.roomId);
  const roomName = roomObj?.name || 'Стая 1';
  const showRoomPrefix = (state.rooms || []).length > 1;
  const baseLabel = cQty > 1 ? `${cab.name} (×${cQty})` : cab.name;
  const cabLabel = showRoomPrefix ? `[${roomName}] ${baseLabel}` : baseLabel;
  return (state.customParts || [])
    .filter(cp => cp.cabId === cab.id)
    .map(cp => finalizePart({
      key: cp.id,
      isCustom: true,
      cabId: cab.id,
      cabName: cabLabel,
      partName: cp.name,
      matId: cp.matId || state.settings.defaultBodyMatId,
      len: num(cp.len, 500),
      wid: num(cp.wid, 200),
      qty: Math.max(1, Math.floor(num(cp.qty, 1))) * cQty,
      defEdge: { l1: 0.8, l2: 0, w1: 0, w2: 0 },
      boxes: [],
      role: 'custom'
    }, state));
}

export function getUnassignedCustomParts(state) {
  const validIds = new Set(state.cabinets.map(c => c.id));
  return (state.customParts || [])
    .filter(cp => !cp.cabId || !validIds.has(cp.cabId))
    .map(cp => finalizePart({
      key: cp.id,
      isCustom: true,
      cabId: '',
      cabName: 'Общ свободен детайл',
      partName: cp.name,
      matId: cp.matId || state.settings.defaultBodyMatId,
      len: num(cp.len, 500),
      wid: num(cp.wid, 200),
      qty: Math.max(1, Math.floor(num(cp.qty, 1))),
      defEdge: { l1: 0.8, l2: 0, w1: 0, w2: 0 },
      boxes: [],
      role: 'custom'
    }, state));
}

/**
 * Изчислява точната позиция и размери на Общия плот и Кухненския гръб за дадена стая
 * (автоматично по наредените долни и горни шкафове, с възможност за потребителска промяна).
 */
export function computeRoomWorktopAndBacksplash(room, state) {
  if (!room) return { worktop: null, backsplash: null };
  const roomCabs = (state.cabinets || []).filter(c => c.roomId === room.id);
  const baseCabs = roomCabs.filter(c => (c.type === 'base' || c.type === 'corner') && num(c.rotY, 0) === 0);
  const wallCabs = roomCabs.filter(c => c.type === 'wall' && num(c.rotY, 0) === 0);
  const wingRightCabs = roomCabs.filter(c => (c.type === 'base' || c.type === 'corner') && ((num(c.rotY, 0) % 360 + 360) % 360) === 270);
  const wingLeftCabs = roomCabs.filter(c => (c.type === 'base' || c.type === 'corner') && ((num(c.rotY, 0) % 360 + 360) % 360) === 90);
  const islandCabs = roomCabs.filter(c => (c.type === 'base' || c.type === 'corner') && ((num(c.rotY, 0) % 360 + 360) % 360) === 180);

  let autoX = 0;
  let autoLen = Math.min(2400, num(room.width, 3200));
  let autoY = 820;
  let autoDepth = 600;

  if (baseCabs.length > 0) {
    let minX = Math.min(...baseCabs.map(c => num(c.x, 0)));
    let maxX = Math.max(...baseCabs.map(c => num(c.x, 0) + num(c.width, 600)));
    // Ако ъгловият шкаф принадлежи на крило Б или крило В, удължаваме плота по Стена А точно до страничната стена!
    if (wingRightCabs.length > 0) {
      const rightBackX = Math.max(...wingRightCabs.map(c => num(c.x, 0) + num(c.depth, 560)));
      if (rightBackX > maxX) maxX = rightBackX;
    }
    if (wingLeftCabs.length > 0) {
      const leftBackX = Math.min(...wingLeftCabs.map(c => num(c.x, 0)));
      if (leftBackX < minX) minX = leftBackX;
    }
    autoX = minX;
    autoLen = Math.max(200, round1(maxX - minX));
    autoY = Math.max(...baseCabs.map(c => num(c.legH, 100) + num(c.height, 720)));
    autoDepth = Math.max(...baseCabs.map(c => {
      const d = num(c.depth, 560);
      const ov = num(c.worktopOverhang, 40);
      // При стандартен корпус <= 560 мм плотът е d + 40 (600 мм); при зададени 561..600 мм плотът остава стандартните 600 мм без фалшива грешка при разкрой!
      return (d > 560 && d <= 600) ? 600 : (d + ov);
    }));
  }

  const wtCfg = room.worktop || {};
  const wtMat = getMaterialById(state.materials, wtCfg.matId || state.settings.defaultWorktopMatId);
  const wtThick = Math.max(16, num(wtMat.thickness, 38));

  const wt = {
    enabled: !!wtCfg.enabled,
    autoSize: wtCfg.autoSize !== false,
    x: wtCfg.autoSize !== false ? autoX : num(wtCfg.x, autoX),
    y: wtCfg.autoSize !== false ? autoY : num(wtCfg.y, autoY),
    length: wtCfg.autoSize !== false ? autoLen : Math.max(200, num(wtCfg.length, autoLen)),
    depth: wtCfg.autoSize !== false ? autoDepth : Math.max(200, num(wtCfg.depth, autoDepth)),
    thickness: wtThick,
    matId: wtMat.id,
    mat: wtMat,
    wings: []
  };

  // Автоматични крила за Г-образна / П-образна кухня (Стена Б вдясно rotY=270 и Стена В вляво rotY=90)
  if (wingRightCabs.length > 0) {
    const maxZ = Math.max(...wingRightCabs.map(c => num(c.z, 0) + num(c.width, 600)));
    const wingY = Math.max(...wingRightCabs.map(c => num(c.legH, 100) + num(c.height, 720)));
    const wingD = Math.max(...wingRightCabs.map(c => {
      const d = num(c.depth, 560);
      const ov = num(c.worktopOverhang, 40);
      return (d > 560 && d <= 600) ? 600 : (d + ov);
    }));
    const rawRightX = Math.max(...wingRightCabs.map(c => num(c.x, 0) + num(c.depth, 560)));
    const backWallX = Math.max(rawRightX, Math.abs(num(room.width, 3200) - rawRightX) <= 30 ? num(room.width, 3200) : rawRightX);
    const startZ = baseCabs.length > 0 ? wt.depth : Math.min(...wingRightCabs.map(c => num(c.z, 0)));
    const lenZ = Math.max(200, round1(maxZ - startZ));
    wt.wings.push({
      side: 'right',
      label: 'крило Б',
      x: Math.max(0, round1(backWallX - wingD)),
      y: wingY,
      z: startZ,
      dx: wingD,
      dz: lenZ,
      backWallX,
      maxZ
    });
  }
  if (wingLeftCabs.length > 0) {
    const maxZ = Math.max(...wingLeftCabs.map(c => num(c.z, 0) + num(c.width, 600)));
    const wingY = Math.max(...wingLeftCabs.map(c => num(c.legH, 100) + num(c.height, 720)));
    const wingD = Math.max(...wingLeftCabs.map(c => {
      const d = num(c.depth, 560);
      const ov = num(c.worktopOverhang, 40);
      return (d > 560 && d <= 600) ? 600 : (d + ov);
    }));
    const rawLeftX = Math.min(...wingLeftCabs.map(c => num(c.x, 0)));
    const minX = rawLeftX <= 30 ? 0 : rawLeftX;
    const startZ = baseCabs.length > 0 ? wt.depth : Math.min(...wingLeftCabs.map(c => num(c.z, 0)));
    const lenZ = Math.max(200, round1(maxZ - startZ));
    wt.wings.push({
      side: 'left',
      label: 'крило В',
      x: minX,
      y: wingY,
      z: startZ,
      dx: wingD,
      dz: lenZ,
      backWallX: minX,
      maxZ
    });
  }

  // Автоматичен плот и декоративен гръб за свободностоящ кухненски остров (rotY = 180)
  wt.island = null;
  if (islandCabs.length > 0) {
    const minX = Math.min(...islandCabs.map(c => num(c.x, 0)));
    const maxX = Math.max(...islandCabs.map(c => num(c.x, 0) + num(c.width, 600)));
    const minZ = Math.min(...islandCabs.map(c => num(c.z, 0)));
    const maxD = Math.max(...islandCabs.map(c => num(c.depth, 560)));
    const islY = Math.max(...islandCabs.map(c => num(c.legH, 100) + num(c.height, 720)));
    const frontOver = 40;
    const islDepth = Math.max(maxD + frontOver, num(wtCfg.islandDepth, maxD + 300));
    wt.island = {
      x: minX,
      y: islY,
      z: Math.max(0, round1(minZ - frontOver)),
      dx: Math.max(400, round1(maxX - minX)),
      dz: islDepth,
      backZ: round1(minZ + maxD),
      backMatId: islandCabs[0].frontMatId || state.settings.defaultFrontMatId
    };
  }

  const wingRightWallCabs = roomCabs.filter(c => c.type === 'wall' && ((num(c.rotY, 0) % 360 + 360) % 360) === 270);
  const wingLeftWallCabs = roomCabs.filter(c => c.type === 'wall' && ((num(c.rotY, 0) % 360 + 360) % 360) === 90);

  // Автоматична височина на кухненския гръб: от горния ръб на плота до долния ръб на горните шкафове
  // Ако на Стена А НЯМА горни шкафове и е включено fullHeightWallA -> гърбът стига чисто до тавана!
  const bsBaseY = wt.enabled ? (wt.y + wt.thickness) : (autoY + wtThick);
  const bsCfg = room.backsplash || {};
  let autoBsH = 600;
  if (wallCabs.length > 0) {
    const minWallY = Math.min(...wallCabs.map(c => num(c.mountY ?? c.y, 1460)));
    const gapH = minWallY - bsBaseY;
    if (gapH >= 200 && gapH <= 1100) autoBsH = Math.round(gapH);
  } else if (bsCfg.fullHeightWallA) {
    autoBsH = Math.max(600, Math.round(num(room.height, 2600) - bsBaseY));
  }

  const bsMat = getMaterialById(state.materials, bsCfg.matId || 'mat_backsplash_18');
  const bsThick = Math.max(4, num(bsMat.thickness, 18));
  const sameAsWt = bsCfg.sameAsWorktop !== false;

  const bs = {
    enabled: !!bsCfg.enabled,
    sameAsWorktop: sameAsWt,
    x: sameAsWt ? wt.x : num(bsCfg.x, wt.x),
    y: sameAsWt ? bsBaseY : num(bsCfg.y, bsBaseY),
    length: sameAsWt ? wt.length : Math.max(200, num(bsCfg.length, wt.length)),
    height: (bsCfg.fullHeightWallA && wallCabs.length === 0) ? autoBsH : Math.max(100, num(bsCfg.height, autoBsH)),
    autoHeight: autoBsH,
    thickness: bsThick,
    matId: bsMat.id,
    mat: bsMat,
    wings: wt.wings.map(w => {
      const wingUppers = w.side === 'right' ? wingRightWallCabs : wingLeftWallCabs;
      const wBaseY = sameAsWt ? (w.y + wtThick) : num(bsCfg.y, bsBaseY);
      let wH = Math.max(100, num(bsCfg.wingHeight, Math.min(620, num(bsCfg.height, autoBsH))));
      if (wingUppers.length > 0) {
        const minUpY = Math.min(...wingUppers.map(c => num(c.mountY ?? c.y, 1460)));
        const gapH = minUpY - wBaseY;
        if (gapH >= 200 && gapH <= 1100) wH = Math.round(gapH);
      }
      return {
        side: w.side,
        label: w.label,
        x: w.side === 'right' ? round1(w.backWallX + 1) : round1(w.backWallX - bsThick - 1),
        y: wBaseY,
        z: 0,
        dx: bsThick,
        dz: Math.max(200, round1(w.maxZ)),
        height: wH
      };
    })
  };

  return { worktop: wt, backsplash: bs };
}

export function buildRoomArchitecturalParts(room, state) {
  const { worktop, backsplash } = computeRoomWorktopAndBacksplash(room, state);
  const out = [];
  const showPrefix = (state.rooms || []).length > 1;
  const label = showPrefix ? `[${room.name}] Кухненски комплект` : `${room.name || 'Кухня'}`;

  if (worktop?.enabled) {
    out.push(finalizePart({
      key: `${room.id}_unified_worktop`,
      cabId: '',
      roomId: room.id,
      roomName: room.name || 'Стая',
      cabName: label,
      partName: `Общ кухненски плот (${worktop.thickness} мм)`,
      matId: worktop.matId,
      len: worktop.length,
      wid: worktop.depth,
      qty: 1,
      defEdge: { l1: 2, l2: 0, w1: 2, w2: 2 },
      boxes: [{ x: worktop.x, y: worktop.y, z: 0, dx: worktop.length, dy: worktop.thickness, dz: worktop.depth }],
      role: 'worktop'
    }, state));

    (worktop.wings || []).forEach(w => {
      out.push(finalizePart({
        key: `${room.id}_unified_worktop_${w.side}`,
        cabId: '',
        roomId: room.id,
        roomName: room.name || 'Стая',
        cabName: label,
        partName: `Плот — ${w.label} (${worktop.thickness} мм)`,
        matId: worktop.matId,
        len: w.dz,
        wid: w.dx,
        qty: 1,
        defEdge: { l1: 2, l2: 0, w1: 2, w2: 2 },
        boxes: [{ x: w.x, y: w.y, z: w.z, dx: w.dx, dy: worktop.thickness, dz: w.dz }],
        role: 'worktop'
      }, state));
    });

    if (worktop.island) {
      const isl = worktop.island;
      // Ако островният плот е по-дълбок от стандартния 600 мм плот, автоматично използваме широкия островен плот (920 мм)!
      const wtMat = worktop.mat;
      const preferWhiteIsl = /white|бял|мрамор/i.test(`${wtMat?.id || ''} ${wtMat?.name || ''}`);
      const islandWtMat = (isl.dz > num(wtMat?.sheetW, 600))
        ? (state.materials.find(m => m.id === (preferWhiteIsl ? 'mat_worktop_island_white_38' : 'mat_worktop_island_38'))
          || state.materials.find(m => m.category === 'worktop' && num(m.sheetW, 0) >= isl.dz)
          || wtMat)
        : wtMat;
      out.push(finalizePart({
        key: `${room.id}_island_worktop`,
        cabId: '',
        roomId: room.id,
        roomName: room.name || 'Стая',
        cabName: `${label} • Остров`,
        partName: `Плот за остров (${num(islandWtMat?.thickness, worktop.thickness)} мм)`,
        matId: islandWtMat?.id || worktop.matId,
        len: isl.dx,
        wid: isl.dz,
        qty: 1,
        defEdge: { l1: 2, l2: 2, w1: 2, w2: 2 },
        boxes: [{ x: isl.x, y: isl.y, z: isl.z, dx: isl.dx, dy: worktop.thickness, dz: isl.dz }],
        role: 'worktop'
      }, state));

      out.push(finalizePart({
        key: `${room.id}_island_back_panel`,
        cabId: '',
        roomId: room.id,
        roomName: room.name || 'Стая',
        cabName: `${label} • Остров`,
        partName: 'Облицовка / гръб на остров (18 мм)',
        matId: isl.backMatId,
        len: isl.dx,
        wid: isl.y,
        qty: 1,
        defEdge: { l1: 2, l2: 0.8, w1: 2, w2: 2 },
        boxes: [{ x: isl.x, y: 0, z: isl.backZ, dx: isl.dx, dy: isl.y, dz: 18 }],
        role: 'blind'
      }, state));
    }
  }

  if (backsplash?.enabled) {
    const bsPart = finalizePart({
      key: `${room.id}_backsplash`,
      cabId: '',
      roomId: room.id,
      roomName: room.name || 'Стая',
      cabName: label,
      partName: `Кухненски гръб / стенен панел (${backsplash.thickness} мм)`,
      matId: backsplash.matId,
      len: backsplash.length,
      wid: backsplash.height,
      qty: 1,
      defEdge: { l1: 0.8, l2: 0.8, w1: 0.8, w2: 0.8 },
      boxes: [{ x: backsplash.x, y: backsplash.y, z: -(backsplash.thickness + 1), dx: backsplash.length, dy: backsplash.height, dz: backsplash.thickness }],
      role: 'backsplash'
    }, state);
    if (bsPart.finish === 'wood' && !state.partOverrides?.[bsPart.key]?.grainDir) bsPart.grainDir = 'width';
    out.push(bsPart);

    (backsplash.wings || []).forEach(w => {
      const wh = Math.max(100, num(w.height, backsplash.height));
      const wPart = finalizePart({
        key: `${room.id}_backsplash_${w.side}`,
        cabId: '',
        roomId: room.id,
        roomName: room.name || 'Стая',
        cabName: label,
        partName: `Кухненски гръб — ${w.label} (${backsplash.thickness} мм)`,
        matId: backsplash.matId,
        len: w.dz,
        wid: wh,
        qty: 1,
        defEdge: { l1: 0.8, l2: 0.8, w1: 0.8, w2: 0.8 },
        boxes: [{ x: w.x, y: w.y, z: w.z, dx: w.dx, dy: wh, dz: w.dz }],
        role: 'backsplash'
      }, state);
      if (wPart.finish === 'wood' && !state.partOverrides?.[wPart.key]?.grainDir) wPart.grainDir = 'width';
      out.push(wPart);
    });
  }

  // СИМЕТРИЧНА 3-СТРАННА ОБЛИЦОВКА НА ПОРТАЛНА НИША (лява страница + горен панел + дясна страница — точно до предната линия на колоните и антресола!)
  const roomCabs = (state.cabinets || []).filter(c => c.roomId === room.id);
  const bridgeCabsA = roomCabs.filter(c => c.isTopBridge && ((num(c.rotY, 0) % 360 + 360) % 360) === 0);
  const recessUpperA = roomCabs.filter(c => c.type === 'wall' && !c.isTopBridge && ((num(c.rotY, 0) % 360 + 360) % 360) === 0);
  const nicheCfg = room.nicheLining || null;
  const nicheEnabled = nicheCfg?.enabled !== undefined ? Boolean(nicheCfg.enabled) : (bridgeCabsA.length > 0);
  if (nicheEnabled && bridgeCabsA.length > 0 && recessUpperA.length > 0) {
    const nicheMinX = Math.min(...bridgeCabsA.map(c => num(c.x, 0)));
    const nicheMaxX = Math.max(...bridgeCabsA.map(c => num(c.x, 0) + num(c.width, 600)));
    const nicheSpan = Math.max(200, round1(nicheMaxX - nicheMinX));
    const bridgeY = Math.min(...bridgeCabsA.map(c => num(c.mountY ?? c.y, 2180)));
    const bridgeD = Math.max(...bridgeCabsA.map(c => num(c.depth, 580)));
    const bridgeFrontMat = getMaterialById(state.materials, bridgeCabsA[0].frontMatId || state.settings.defaultFrontMatId);
    const bridgeDoorT = Math.max(16, num(bridgeFrontMat?.thickness, 18));
    // Предна линия на колоните и антресола (корпус + дебелина на вратата, напр. 580 + 18 = 598 мм)
    const nicheFrontD = round1(bridgeD + bridgeDoorT);

    const upperD = Math.max(...recessUpperA.map(c => num(c.depth, 320)));
    const upperFrontMat = getMaterialById(state.materials, recessUpperA[0].frontMatId || state.settings.defaultFrontMatId);
    const upperDoorT = Math.max(16, num(upperFrontMat?.thickness, 18));
    const upperFrontZ = round1(upperD + upperDoorT);
    const upperMinY = Math.min(...recessUpperA.map(c => num(c.mountY ?? c.y, 1460)));
    const upperMaxY = Math.max(...recessUpperA.map(c => num(c.mountY ?? c.y, 1460) + num(c.height, 680)));
    const overhangFrontD = Math.max(120, round1(nicheFrontD - upperFrontZ));
    const wtTopY = worktop?.enabled ? (worktop.y + worktop.thickness) : 858;

    // Избираме дървесен/термогръб материал (4100 мм при широки ниши, за да няма преливане при разкрой!)
    const upperMat = getMaterialById(state.materials, recessUpperA[0].frontMatId);
    let nicheMatId = nicheCfg?.matId || backsplash?.matId || upperMat?.id || 'mat_backsplash_18';
    const nicheMatCheck = getMaterialById(state.materials, nicheMatId);
    if (nicheSpan > num(nicheMatCheck.sheetL, 2800) - 30) {
      const longWood = (state.materials || []).find(m => m.id === 'mat_backsplash_18')
        || (state.materials || []).find(m => m.id === 'mat_backsplash_sonoma_18')
        || (state.materials || []).find(m => m.category === 'worktop' && num(m.sheetL, 0) >= nicheSpan + 30);
      if (longWood) nicheMatId = longWood.id;
    }

    // 1) Горна декоративна облицовка под антресола (стига точно до предната линия nicheFrontD!)
    const gapBetweenUpperAndBridge = round1(bridgeY - upperMaxY);
    const frameThick = gapBetweenUpperAndBridge >= 20
      ? Math.min(44, gapBetweenUpperAndBridge)
      : Math.max(18, Math.min(40, num(nicheCfg?.frameThick, 36)));
    const topLiningZ = gapBetweenUpperAndBridge >= 20 ? 0 : upperFrontZ;
    const topLiningD = gapBetweenUpperAndBridge >= 20 ? nicheFrontD : overhangFrontD;
    const topLining = finalizePart({
      key: `${room.id}_niche_top_lining`,
      cabId: '',
      roomId: room.id,
      roomName: room.name || 'Стая',
      cabName: label,
      partName: 'Облицовка на ниша — горен панел (рамка)',
      matId: nicheMatId,
      len: nicheSpan,
      wid: topLiningD,
      qty: 1,
      defEdge: { l1: 2, l2: 0.8, w1: 2, w2: 2 },
      boxes: [{ x: nicheMinX, y: round1(bridgeY - frameThick), z: topLiningZ, dx: nicheSpan, dy: frameThick, dz: topLiningD }],
      role: 'niche_lining'
    }, state);
    if (topLining.finish === 'wood' && !state.partOverrides?.[topLining.key]?.grainDir) topLining.grainDir = 'width';
    out.push(topLining);

    // 2) и 3) Лява и Дясна 18 мм страници — плътно по вътрешната страна на двете високи колони до предната им линия!
    const sideT = 18;
    const lowerSideH = Math.max(120, round1(upperMinY - wtTopY));
    const upperSideH = Math.max(120, round1((bridgeY - frameThick) - upperMinY));
    const fullSideH = round1((bridgeY - frameThick) - wtTopY);

    const leftTall = roomCabs.find(c => c.type === 'tall' && ((num(c.rotY, 0) % 360 + 360) % 360) === 0 && Math.abs((num(c.x, 0) + num(c.width, 600)) - nicheMinX) <= 40);
    if (leftTall) {
      const leftX = round1(num(leftTall.x, 0) + num(leftTall.width, 600));
      const sideBoxes = [
        { x: leftX, y: wtTopY, z: 0, dx: sideT, dy: lowerSideH, dz: nicheFrontD },
        { x: leftX, y: upperMinY, z: upperFrontZ, dx: sideT, dy: upperSideH, dz: overhangFrontD }
      ];
      const leftLining = finalizePart({
        key: `${room.id}_niche_left_lining`,
        cabId: '',
        roomId: room.id,
        roomName: room.name || 'Стая',
        cabName: label,
        partName: 'Облицовка на ниша — лява страница (рамка)',
        matId: nicheMatId,
        len: fullSideH,
        wid: nicheFrontD,
        qty: 1,
        defEdge: { l1: 2, l2: 0.8, w1: 0.8, w2: 0.8 },
        boxes: sideBoxes,
        role: 'niche_lining'
      }, state);
      out.push(leftLining);
    }

    const rightTall = roomCabs.find(c => c.type === 'tall' && ((num(c.rotY, 0) % 360 + 360) % 360) === 0 && Math.abs(num(c.x, 0) - nicheMaxX) <= 40);
    if (rightTall) {
      // Дясна страница плътно по вътрешната страна на дясната колона: X = дясна_колона.X - 18 мм (не потъва в корпуса!)
      const rightX = round1(num(rightTall.x, nicheMaxX) - sideT);
      const rightBoxes = [
        { x: rightX, y: wtTopY, z: 0, dx: sideT, dy: lowerSideH, dz: nicheFrontD },
        { x: rightX, y: upperMinY, z: upperFrontZ, dx: sideT, dy: upperSideH, dz: overhangFrontD }
      ];
      const rightLining = finalizePart({
        key: `${room.id}_niche_right_lining`,
        cabId: '',
        roomId: room.id,
        roomName: room.name || 'Стая',
        cabName: label,
        partName: 'Облицовка на ниша — дясна страница (рамка)',
        matId: nicheMatId,
        len: fullSideH,
        wid: nicheFrontD,
        qty: 1,
        defEdge: { l1: 2, l2: 0.8, w1: 0.8, w2: 0.8 },
        boxes: rightBoxes,
        role: 'niche_lining'
      }, state);
      out.push(rightLining);
    }
  }

  return out;
}

/**
 * Превключва подравняването на фронта за дадена стая с 1 клик:
 * - 'flush' (Равна линия — модерна): колони и антресол 580 мм на Z=0, долни шкафове 560 мм изнесени напред на Z=20 мм ->
 *   всички врати и цокълът стоят на ЕДНА ИДЕАЛНО ПРАВА вертикална линия (0 мм стъпало, 20 мм монтажен луфт отзад).
 * - 'overhang' (С 20 мм козирка на плота): долните шкафове се прибират плътно до стената (Z=0), а плотът излиза с 20 мм козирка.
 */
export function applyRoomFrontAlignment(room, state, mode = null) {
  if (!room || !state) return;
  const effMode = (mode === 'overhang' || mode === 'flush')
    ? mode
    : (room.frontAlignment || state.settings?.frontAlignment || 'flush');
  room.frontAlignment = effMode;
  if (state.settings) state.settings.frontAlignment = effMode;

  const roomCabs = (state.cabinets || []).filter(c => c.roomId === room.id);
  const normRot = (c) => ((num(c.rotY, 0) % 360) + 360) % 360;

  // Определяме референтната дълбочина на долните шкафове и колоните в стаята
  const baseCabs = roomCabs.filter(c => c.type === 'base' || c.type === 'corner');
  const tallAndBridge = roomCabs.filter(c => c.type === 'tall' || c.isTopBridge);
  const stdBaseD = baseCabs.length ? Math.round(num(baseCabs[0].depth, 560)) : 560;
  const targetTallD = Math.max(580, stdBaseD + 20);

  if (effMode === 'flush') {
    tallAndBridge.forEach(c => {
      const r = normRot(c);
      if (num(c.depth, 580) < targetTallD) c.depth = targetTallD;
      if (r === 0) c.z = 0;
      else if (r === 270) c.x = Math.max(0, num(room.width, 3200) - num(c.depth, targetTallD));
      else if (r === 90) c.x = 0;
    });
    const actualFrontCarcass = tallAndBridge.length
      ? Math.max(...tallAndBridge.map(c => num(c.depth, targetTallD)))
      : targetTallD;

    roomCabs.forEach(c => {
      if (c.type !== 'base' && c.type !== 'corner' && !(c.type === 'custom' && num(c.y, 0) < 400)) return;
      const r = normRot(c);
      const offset = Math.max(0, Math.min(40, Math.round(actualFrontCarcass - num(c.depth, stdBaseD))));
      if (r === 0) {
        c.z = offset;
      } else if (r === 270) {
        c.x = Math.max(0, num(room.width, 3200) - num(c.depth, stdBaseD) - offset);
      } else if (r === 90) {
        c.x = offset;
      }
    });
  } else {
    // 'overhang': долните шкафове прилепват към стената (Z=0), оставяйки класическа 20 мм козирка на плота
    roomCabs.forEach(c => {
      if (c.type !== 'base' && c.type !== 'corner' && !(c.type === 'custom' && num(c.y, 0) < 400)) return;
      const r = normRot(c);
      if (r === 0) {
        c.z = 0;
      } else if (r === 270) {
        c.x = Math.max(0, num(room.width, 3200) - num(c.depth, stdBaseD));
      } else if (r === 90) {
        c.x = 0;
      }
    });
  }
}

export function buildAllProjectParts(state, roomFilterId = 'all') {
  const rooms = Array.isArray(state.rooms) && state.rooms.length ? state.rooms : [state.room];
  const targetRooms = roomFilterId && roomFilterId !== 'all'
    ? rooms.filter(r => r.id === roomFilterId)
    : rooms;
  const targetCabs = roomFilterId && roomFilterId !== 'all'
    ? state.cabinets.filter(c => c.roomId === roomFilterId)
    : state.cabinets;

  const fromCabs = targetCabs.flatMap(cab => buildCabinetParts(cab, state)).filter(p => !p.visualOnly);
  const fromRooms = targetRooms.flatMap(r => buildRoomArchitecturalParts(r, state));
  const unassigned = (!roomFilterId || roomFilterId === 'all') ? getUnassignedCustomParts(state) : [];
  const all = [...fromCabs, ...fromRooms, ...unassigned];
  // Единна 1:1 номерация (#1, #2, #3...) за 3D етикети, таблица „Детайли и Кант“ и PDF етикети
  all.forEach((p, idx) => { p.partNo = idx + 1; });
  return all;
}

export function buildPartNumberMap(state) {
  const map = new Map();
  const all = buildAllProjectParts(state, 'all');
  all.forEach(p => {
    map.set(p.key, p.partNo);
  });
  return map;
}
