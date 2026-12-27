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

function finalizePart(raw, state) {
  const ov = state.partOverrides?.[raw.key] || null;
  const effMatId = ov?.matId || raw.matId;
  const mat = getMaterialById(state.materials, effMatId);
  const settings = state.settings;
  const edge = state.edgeOverrides[raw.key]
    ? Object.assign({ l1: 0, l2: 0, w1: 0, w2: 0 }, state.edgeOverrides[raw.key])
    : Object.assign({ l1: 0, l2: 0, w1: 0, w2: 0 }, raw.defEdge || {});

  // HDF / стъкло не се кантират освен ако потребителят изрично не зададе
  const isEdgeable = mat.category !== 'hdf' && mat.category !== 'glass';
  const effEdge = isEdgeable ? edge : { l1: 0, l2: 0, w1: 0, w2: 0 };

  const finLen = Math.max(20, round1(ov?.len > 0 ? ov.len : raw.len));
  const finWid = Math.max(20, round1(ov?.wid > 0 ? ov.wid : raw.wid));
  const effQty = ov?.qty > 0 ? Math.floor(ov.qty) : raw.qty;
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
    matId: mat.id,
    matName: mat.name,
    matCategory: mat.category,
    thickness: num(mat.thickness, 18),
    color: mat.color,
    secondaryColor: mat.secondaryColor,
    finish: grainDir === 'none' && mat.finish === 'wood' ? 'matte' : mat.finish,
    grainDir,
    grainLocked: isGrainLocked,
    hasOverride: !!ov,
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
export function buildCabinetParts(cab, state) {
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
  const D = Math.max(120, num(cab.depth, 560));
  const legH = cab.type === 'wall' || cab.type === 'custom' ? 0 : Math.max(0, num(cab.legH, 0));

  const parts = [];
  const pushPart = (code, partName, matId, len, wid, qty, defEdge, boxes, role = 'body', anim = null) => {
    parts.push(finalizePart({
      key: `${cab.id}_${code}`,
      cabId: cab.id,
      roomId: cab.roomId || state.rooms?.[0]?.id || '',
      roomName,
      cabName: cabLabel,
      partName,
      matId,
      len,
      wid,
      qty: qty * cQty,
      defEdge,
      boxes, // Масив от { x, y, z, dx, dy, dz, anim? } за 3D и 2D рендер
      role,
      anim
    }, state));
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

  // === СТАНДАРТЕН ПАРАМЕТРИЧЕН КОРПУС ===
  const sidesOnBottom = s.joinery === 'sides_on_bottom';
  const sideH = sidesOnBottom ? Math.max(60, H - t) : H;
  const sideY = sidesOnBottom ? legH + t : legH;
  const innerW = Math.max(40, W - 2 * t);
  const innerH = Math.max(40, H - 2 * t);

  const isGrooved = cab.hasBack && s.backType === 'grooved';
  const backInset = isGrooved ? Math.max(8, num(s.backInset, 16)) : 0;
  const grooveDepth = isGrooved ? Math.max(4, Math.min(t - 4, num(s.grooveDepth, 8))) : 0;
  const usableD = isGrooved ? Math.max(60, D - backInset - tb) : D;
  const backFrontZ = isGrooved ? backInset + tb : 0;

  // 1. Страници (Лява и Дясна)
  const sideDefEdge = cab.type === 'wall'
    ? { l1: 0.8, l2: 0, w1: 0.8, w2: 0.8 }
    : { l1: 0.8, l2: 0, w1: 0, w2: 0 };
  pushPart('side', 'Страница', bodyMat.id, sideH, D, 2, sideDefEdge, [
    { x: 0, y: sideY, z: 0, dx: t, dy: sideH, dz: D },
    { x: W - t, y: sideY, z: 0, dx: t, dy: sideH, dz: D }
  ], 'side');

  // 2. Дъно
  const botLen = sidesOnBottom ? W : innerW;
  const botX = sidesOnBottom ? 0 : t;
  const botEdge = sidesOnBottom
    ? { l1: 0.8, l2: 0, w1: 0.8, w2: 0.8 }
    : { l1: 0.8, l2: 0, w1: 0, w2: 0 };
  pushPart('bottom', 'Дъно', bodyMat.id, botLen, D, 1, botEdge, [
    { x: botX, y: legH, z: 0, dx: botLen, dy: t, dz: D }
  ], 'bottom');

  // 3. Таван или 2 бр. горни царги (при долни шкафове)
  if (cab.topConstruction === 'stretchers' && (cab.type === 'base' || cab.type === 'corner')) {
    const strW = 100;
    pushPart('stretcher', 'Горна царга (бленда)', bodyMat.id, innerW, strW, 2, { l1: 0.8, l2: 0.8, w1: 0, w2: 0 }, [
      { x: t, y: legH + H - t, z: D - strW, dx: innerW, dy: t, dz: strW },
      { x: t, y: legH + H - t, z: backFrontZ, dx: innerW, dy: t, dz: strW }
    ], 'stretcher');
  } else {
    pushPart('top', 'Таван', bodyMat.id, innerW, D, 1, { l1: 0.8, l2: 0, w1: 0, w2: 0 }, [
      { x: t, y: legH + H - t, z: 0, dx: innerW, dy: t, dz: D }
    ], 'top');
  }

  // 4. Гръб HDF (Набит полузакрит кант -9мм / Набит пълен -2мм / В нут навътре)
  if (cab.hasBack) {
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

  // 5. Зона на чекмеджета отдолу + Таванче над чекмеджетата + Скъсени делители + Симетрични рафтове НАД чекмеджетата!
  const isSliding = cab.doorOpenType === 'sliding' && num(cab.doors, 0) > 0;
  const frontTrackInset = isSliding ? 80 : 0;
  const shelfDepth = Math.max(60, usableD - frontTrackInset - 15);
  const dividers = Math.max(0, Math.floor(num(cab.dividers, 0)));
  const shelves = Math.max(0, Math.floor(num(cab.shelves, 0)));
  const doorsCountPre = Math.max(0, Math.floor(num(cab.doors, 0)));
  const drawersCountPre = Math.max(0, Math.floor(num(cab.drawers, 0)));
  const isDresserMidDrawers = doorsCountPre > 0 && drawersCountPre > 0 && cab.type === 'dresser' && dividers >= 2;
  const hasLowerDrawerZone = doorsCountPre > 0 && drawersCountPre > 0 && !isDresserMidDrawers;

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
      pushPart('shelf', 'Рафт', bodyMat.id, shLen, shelfDepth, shelfBoxes.length, { l1: 0.8, l2: 0, w1: 0, w2: 0 }, shelfBoxes, 'shelf');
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
  const doors = Math.max(0, Math.floor(num(cab.doors, 0)));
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
      { x: frontAreaX, y: frontAreaY, z: doorZ, dx: sideDoorW, dy: frontAreaH, dz: doorThick, anim: { type: 'door-left' } },
      { x: frontAreaX + frontAreaW - sideDoorW, y: frontAreaY, z: doorZ, dx: sideDoorW, dy: frontAreaH, dz: doorThick, anim: { type: 'door-right' } }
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
            : (doors > 0 ? round1(Math.min(frontAreaH * 0.42, drawers * 240)) : frontAreaH)));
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
        const overlap = 24;
        const slW = Math.max(200, round1((innerW + overlap * (doors - 1)) / doors));
        const slH = Math.max(120, round1(innerH - 35));
        const doorBoxes = [];
        for (let i = 0; i < doors; i++) {
          const trackZ = i % 2 === 0 ? D - 24 : D - 52;
          const dxPos = t + i * (slW - overlap);
          doorBoxes.push({
            x: dxPos, y: legH + t + 18, z: trackZ, dx: slW, dy: slH, dz: doorThick,
            anim: { type: 'door-slide', dir: i % 2 === 0 ? 1 : -1, travel: Math.round(slW * 0.72) }
          });
        }
        pushPart('door', isGlassDoor ? 'Плъзгаща стъклена врата' : 'Плъзгаща врата', activeDoorMat.id, slH, slW, doors, doorEdgeObj, doorBoxes, 'door');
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
          doorBoxes.push({
            x: frontAreaX, y: dyPos, z: doorZ, dx: liftW, dy: liftH, dz: doorThick,
            anim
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

          // Долна врата под фурната (само ако няма долни чекмеджета)
          if (drawers === 0) {
            pushPart('door_lower', `${dLabel} долна`, activeDoorMat.id, lowerTargetH, frontAreaW, 1, doorEdgeObj, [
              { x: frontAreaX, y: doorsAreaY, z: doorZ, dx: frontAreaW, dy: lowerTargetH, dz: doorThick, anim: { type: hingeSide }, splitPos: 'lower' }
            ], 'door');
          }
          // Горна врата над фурната (+ отделна антресолна врата, ако има горен втори ред)
          if (topCapH > 0 && upperTotalH > topCapH + 180) {
            const midUpH = round1(upperTotalH - topCapH - gapIn);
            pushPart('door_upper', `${dLabel} горна`, activeDoorMat.id, midUpH, frontAreaW, 1, doorEdgeObj, [
              { x: frontAreaX, y: upperStartY, z: doorZ, dx: frontAreaW, dy: midUpH, dz: doorThick, anim: { type: hingeSide }, splitPos: 'upper' }
            ], 'door');
            pushPart('door_topcap', `${dLabel} антресол`, activeDoorMat.id, topCapH, frontAreaW, 1, doorEdgeObj, [
              { x: frontAreaX, y: round1(topLimitY - topCapH), z: doorZ, dx: frontAreaW, dy: topCapH, dz: doorThick, anim: { type: 'door-lift', mech: 'gas' }, splitPos: 'topcap' }
            ], 'door');
          } else if (upperTotalH >= 140) {
            pushPart('door_upper', `${dLabel} горна`, activeDoorMat.id, upperTotalH, frontAreaW, 1, doorEdgeObj, [
              { x: frontAreaX, y: upperStartY, z: doorZ, dx: frontAreaW, dy: upperTotalH, dz: doorThick, anim: { type: hingeSide }, splitPos: 'upper' }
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
            lowerBoxes.push({ x: dxPos, y: doorsAreaY, z: doorZ, dx: dW, dy: lowerH, dz: doorThick, anim: { type: hingeSide }, splitPos: 'lower' });
            upperBoxes.push({ x: dxPos, y: round1(doorsAreaY + lowerH + gapIn), z: doorZ, dx: dW, dy: upperH, dz: doorThick, anim: { type: hingeSide }, splitPos: 'upper' });
            if (topCapH > 0) {
              capBoxes.push({ x: dxPos, y: round1(topLimitY - topCapH), z: doorZ, dx: dW, dy: topCapH, dz: doorThick, anim: { type: 'door-lift', mech: 'gas' }, splitPos: 'topcap' });
            }
          }
          pushPart('door_lower', `${dLabel} долна`, activeDoorMat.id, lowerH, dW, doors, doorEdgeObj, lowerBoxes, 'door');
          pushPart('door_upper', `${dLabel} горна`, activeDoorMat.id, upperH, dW, doors, doorEdgeObj, upperBoxes, 'door');
          if (capBoxes.length) {
            pushPart('door_topcap', `${dLabel} антресол`, activeDoorMat.id, topCapH, dW, doors, doorEdgeObj, capBoxes, 'door');
          }
        } else {
          const doorBoxes = [];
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
            doorBoxes.push({
              x: dxPos, y: doorsAreaY, z: doorZ, dx: dW, dy: doorsAreaH, dz: doorThick,
              anim: { type: hingeSide }
            });
          }
          pushPart('door', dLabel, activeDoorMat.id, doorsAreaH, dW, doors, doorEdgeObj, doorBoxes, 'door');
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
  const { drawers, areaX, areaY, areaW, areaH, frontZ, tf, drGap, innerW, usableD, backFrontZ, t, tb, frontMat, bodyMat, backMat, drawerBoxType, doorEdgeObj } = opt;
  const drH = Math.max(60, round1((areaH - (drawers - 1) * drGap) / drawers));
  const travel = Math.min(380, Math.round(usableD * 0.68));

  // Чела на чекмеджетата
  const frontBoxes = [];
  for (let i = 0; i < drawers; i++) {
    const dyPos = round1(areaY + i * (drH + drGap));
    frontBoxes.push({
      x: areaX, y: dyPos, z: frontZ, dx: areaW, dy: drH, dz: tf,
      anim: { type: 'drawer', travel }
    });
  }
  pushPart('dr_front', 'Чекмедже лице', frontMat.id, areaW, drH, drawers, doorEdgeObj || { l1: 2, l2: 2, w1: 2, w2: 2 }, frontBoxes, 'drawer_front');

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
    pushPart('dr_back', 'Чекмедже гръб (мет. система)', bodyMat.id, bW, boxH, drawers, { l1: 0.8, l2: 0, w1: 0, w2: 0 }, backBoxes, 'drawer_box');
    pushPart('dr_bot', 'Чекмедже дъно (16/18 мм)', bodyMat.id, botD, botW, drawers, { l1: 0, l2: 0, w1: 0, w2: 0 }, botBoxes, 'drawer_box');
    // Металните страници се рисуват в 3D (част от комплекта Tandembox, не се режат от ПДЧ)
    parts.push({
      key: `${cab.id}_dr_metal_sides`,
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
    pushPart('dr_side', 'Чекмедже страница', bodyMat.id, boxD, boxH, drawers * 2, { l1: 0.8, l2: 0, w1: 0, w2: 0 }, sideBoxes, 'drawer_box');
    pushPart('dr_fb', 'Чекмедже предна/задна', bodyMat.id, boxInnerW, boxH, drawers * 2, { l1: 0.8, l2: 0, w1: 0, w2: 0 }, fbBoxes, 'drawer_box');
    pushPart('dr_bot_hdf', `Чекмедже дъно HDF (${tb} мм)`, backMat.id, boxD - 4, boxOuterW - 4, drawers, { l1: 0, l2: 0, w1: 0, w2: 0 }, botBoxes, 'drawer_box');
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
