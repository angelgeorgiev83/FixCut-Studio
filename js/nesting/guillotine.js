/**
 * FixCut Studio v4.0 — Високооптимизиран 2D гилотинен разкрой (Multi-Strategy Industrial Optimizer)
 * Комбинира 30+ стратегии (Guillotine BSSF/BAF/BLSF + SLAS/LLAS/MINAS/H/V + 2-Stage Strip Packing +
 * сливане на свободни зони), за да минимизира броя плочи (напр. от 3 -> 2 плочи) и фирата.
 */

import { getMaterialById } from '../core/materials.js';
import { num, escHtml } from '../core/store.js';

function mergeFreeRects(rects) {
  let merged = true;
  while (merged) {
    merged = false;
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i];
        const b = rects[j];
        // Сливане по X (еднаква Y и височина H)
        if (Math.abs(a.y - b.y) < 0.05 && Math.abs(a.h - b.h) < 0.05) {
          if (Math.abs(a.x + a.w - b.x) < 0.05) {
            a.w += b.w;
            rects.splice(j, 1);
            merged = true;
            break;
          }
          if (Math.abs(b.x + b.w - a.x) < 0.05) {
            a.x = b.x;
            a.w += b.w;
            rects.splice(j, 1);
            merged = true;
            break;
          }
        }
        // Сливане по Y (еднаква X и ширина W)
        if (Math.abs(a.x - b.x) < 0.05 && Math.abs(a.w - b.w) < 0.05) {
          if (Math.abs(a.y + a.h - b.y) < 0.05) {
            a.h += b.h;
            rects.splice(j, 1);
            merged = true;
            break;
          }
          if (Math.abs(b.y + b.h - a.y) < 0.05) {
            a.y = b.y;
            a.h += b.h;
            rects.splice(j, 1);
            merged = true;
            break;
          }
        }
      }
      if (merged) break;
    }
  }
}

function packGuillotineStrategy(items, usableL, usableW, kerf, trimX, trimY, allowRotateDefault, { fitRule, splitRule, globalBest }) {
  const sheets = [];
  const unplaced = [];

  const createSheet = (index) => ({
    index,
    freeRects: [{ x: trimX, y: trimY, w: usableL, h: usableW }],
    placed: [],
    cuts: []
  });

  const canFit = (rect, w, h) => w <= rect.w + 0.01 && h <= rect.h + 0.01;

  const scoreFit = (rect, w, h, sIdx) => {
    const remW = rect.w - w;
    const remH = rect.h - h;
    const sheetBias = globalBest ? 0 : sIdx * 1e10;
    if (fitRule === 'BAF') {
      const areaFit = rect.w * rect.h - w * h;
      return sheetBias + areaFit * 100 + Math.min(remW, remH);
    }
    if (fitRule === 'BLSF') {
      return sheetBias + Math.max(remW, remH) * 1e4 + Math.min(remW, remH);
    }
    // BSSF (Best Short Side Fit)
    return sheetBias + Math.min(remW, remH) * 1e4 + Math.max(remW, remH);
  };

  for (const item of items) {
    const canRot = allowRotateDefault && !item.grainLocked;
    const fitsAtAll =
      (item.cutLen <= usableL + 0.01 && item.cutWid <= usableW + 0.01) ||
      (canRot && item.cutWid <= usableL + 0.01 && item.cutLen <= usableW + 0.01);

    if (!fitsAtAll) {
      unplaced.push(item);
      continue;
    }

    let bestChoice = null;

    for (let sIdx = 0; sIdx < sheets.length; sIdx++) {
      const sh = sheets[sIdx];
      for (let rIdx = 0; rIdx < sh.freeRects.length; rIdx++) {
        const rect = sh.freeRects[rIdx];
        const orientations = [{ w: item.cutLen, h: item.cutWid, rot: false }];
        if (canRot && Math.abs(item.cutLen - item.cutWid) > 0.1) {
          orientations.push({ w: item.cutWid, h: item.cutLen, rot: true });
        }

        for (const o of orientations) {
          if (!canFit(rect, o.w, o.h)) continue;
          const sc = scoreFit(rect, o.w, o.h, sIdx);
          if (!bestChoice || sc < bestChoice.score) {
            bestChoice = { sIdx, rIdx, rect, w: o.w, h: o.h, rot: o.rot, score: sc };
          }
        }
      }
      if (!globalBest && bestChoice) break;
    }

    if (!bestChoice) {
      const sh = createSheet(sheets.length + 1);
      sheets.push(sh);
      const rect = sh.freeRects[0];
      const useNormal = item.cutLen <= usableL + 0.01 && item.cutWid <= usableW + 0.01;
      const w = useNormal ? item.cutLen : item.cutWid;
      const h = useNormal ? item.cutWid : item.cutLen;
      bestChoice = { sIdx: sheets.length - 1, rIdx: 0, rect, w, h, rot: !useNormal, score: 0 };
    }

    const sh = sheets[bestChoice.sIdx];
    const rect = bestChoice.rect;
    const { w, h, rot } = bestChoice;

    sh.placed.push({
      num: item.seqNo,
      key: item.key,
      cabName: item.cabName,
      partName: item.partName,
      x: rect.x,
      y: rect.y,
      w,
      h,
      finLen: item.finLen,
      finWid: item.finWid,
      cutLen: item.cutLen,
      cutWid: item.cutWid,
      rot,
      edge: item.edge,
      grainLocked: item.grainLocked
    });

    sh.freeRects.splice(bestChoice.rIdx, 1);

    const remRight = rect.w - w - kerf;
    const remBottom = rect.h - h - kerf;

    let splitHorizontally;
    if (splitRule === 'length') {
      splitHorizontally = true;
    } else if (splitRule === 'width') {
      splitHorizontally = false;
    } else if (splitRule === 'LLAS') {
      splitHorizontally = remRight >= remBottom;
    } else if (splitRule === 'MINAS') {
      // Minimize smaller leftover area (maximizes larger remnant)
      const areaIfH = Math.max(0, remRight) * h;
      const areaIfV = w * Math.max(0, remBottom);
      splitHorizontally = areaIfH <= areaIfV;
    } else {
      // SLAS (Shorter Leftover Axis)
      splitHorizontally = remRight < remBottom;
    }

    if (splitHorizontally) {
      if (remBottom > 1) {
        sh.freeRects.push({ x: rect.x, y: rect.y + h + kerf, w: rect.w, h: remBottom });
        sh.cuts.push({ x1: rect.x, y1: rect.y + h + kerf / 2, x2: rect.x + rect.w, y2: rect.y + h + kerf / 2 });
      }
      if (remRight > 1) {
        sh.freeRects.push({ x: rect.x + w + kerf, y: rect.y, w: remRight, h });
        sh.cuts.push({ x1: rect.x + w + kerf / 2, y1: rect.y, x2: rect.x + w + kerf / 2, y2: rect.y + h });
      }
    } else {
      if (remRight > 1) {
        sh.freeRects.push({ x: rect.x + w + kerf, y: rect.y, w: remRight, h: rect.h });
        sh.cuts.push({ x1: rect.x + w + kerf / 2, y1: rect.y, x2: rect.x + w + kerf / 2, y2: rect.y + rect.h });
      }
      if (remBottom > 1) {
        sh.freeRects.push({ x: rect.x, y: rect.y + h + kerf, w, h: remBottom });
        sh.cuts.push({ x1: rect.x, y1: rect.y + h + kerf / 2, x2: rect.x + w, y2: rect.y + h + kerf / 2 });
      }
    }

    mergeFreeRects(sh.freeRects);
  }

  return { sheets, unplaced };
}

/**
 * 2-етапен гилотинен лентов разкрой (Strip Packing за форматен циркуляр):
 * Реже плочата на хоризонтални (или вертикални) ленти и пълни всяка лента оптимално.
 */
function packStripStrategy(items, usableL, usableW, kerf, trimX, trimY, allowRotateDefault, verticalStrips = false) {
  const sheets = [];
  const unplaced = [];
  const primaryMax = verticalStrips ? usableW : usableL;
  const secondaryMax = verticalStrips ? usableL : usableW;

  for (const item of items) {
    const canRot = allowRotateDefault && !item.grainLocked;
    const opts = [{ w: item.cutLen, h: item.cutWid, rot: false }];
    if (canRot && Math.abs(item.cutLen - item.cutWid) > 0.1) {
      opts.push({ w: item.cutWid, h: item.cutLen, rot: true });
    }
    const validOpts = opts.filter(o => o.w <= usableL + 0.01 && o.h <= usableW + 0.01);
    if (!validOpts.length) {
      unplaced.push(item);
      continue;
    }

    // Опитваме да поставим детайла в съществуваща лента с минимален остатък по височина/ширина
    let best = null;
    for (let sIdx = 0; sIdx < sheets.length; sIdx++) {
      const sh = sheets[sIdx];
      for (let stIdx = 0; stIdx < sh.strips.length; stIdx++) {
        const st = sh.strips[stIdx];
        for (const o of validOpts) {
          const pDim = verticalStrips ? o.h : o.w;
          const sDim = verticalStrips ? o.w : o.h;
          const nextCursor = st.cursor === 0 ? pDim : st.cursor + kerf + pDim;
          if (sDim <= st.bandSize + 0.01 && nextCursor <= primaryMax + 0.01) {
            const wasteBand = st.bandSize - sDim;
            const sc = sIdx * 1e9 + wasteBand * 1e4 + (primaryMax - nextCursor);
            if (!best || sc < best.score) {
              best = { sIdx, stIdx, o, pDim, sDim, score: sc };
            }
          }
        }
      }
    }

    if (best) {
      const sh = sheets[best.sIdx];
      const st = sh.strips[best.stIdx];
      const posP = st.cursor === 0 ? 0 : st.cursor + kerf;
      const x = trimX + (verticalStrips ? st.offset : posP);
      const y = trimY + (verticalStrips ? posP : st.offset);
      sh.placed.push({
        num: item.seqNo, key: item.key, cabName: item.cabName, partName: item.partName,
        x, y, w: best.o.w, h: best.o.h,
        finLen: item.finLen, finWid: item.finWid, cutLen: item.cutLen, cutWid: item.cutWid,
        rot: best.o.rot, edge: item.edge, grainLocked: item.grainLocked
      });
      st.cursor = posP + best.pDim;
      continue;
    }

    // Опитваме нова лента в съществуваща плоча
    let newStripChoice = null;
    for (let sIdx = 0; sIdx < sheets.length; sIdx++) {
      const sh = sheets[sIdx];
      for (const o of validOpts) {
        const pDim = verticalStrips ? o.h : o.w;
        const sDim = verticalStrips ? o.w : o.h;
        const nextOff = sh.usedBand === 0 ? 0 : sh.usedBand + kerf;
        if (nextOff + sDim <= secondaryMax + 0.01 && pDim <= primaryMax + 0.01) {
          const sc = sIdx * 1e9 + sDim;
          if (!newStripChoice || sc < newStripChoice.score) {
            newStripChoice = { sIdx, o, pDim, sDim, nextOff, score: sc };
          }
        }
      }
    }

    if (!newStripChoice) {
      const o = validOpts[0];
      const pDim = verticalStrips ? o.h : o.w;
      const sDim = verticalStrips ? o.w : o.h;
      sheets.push({ index: sheets.length + 1, usedBand: 0, strips: [], placed: [], cuts: [], freeRects: [] });
      newStripChoice = { sIdx: sheets.length - 1, o, pDim, sDim, nextOff: 0, score: 0 };
    }

    const sh = sheets[newStripChoice.sIdx];
    const st = { offset: newStripChoice.nextOff, bandSize: newStripChoice.sDim, cursor: newStripChoice.pDim };
    sh.strips.push(st);
    sh.usedBand = newStripChoice.nextOff + newStripChoice.sDim;
    const x = trimX + (verticalStrips ? st.offset : 0);
    const y = trimY + (verticalStrips ? 0 : st.offset);
    sh.placed.push({
      num: item.seqNo, key: item.key, cabName: item.cabName, partName: item.partName,
      x, y, w: newStripChoice.o.w, h: newStripChoice.o.h,
      finLen: item.finLen, finWid: item.finWid, cutLen: item.cutLen, cutWid: item.cutWid,
      rot: newStripChoice.o.rot, edge: item.edge, grainLocked: item.grainLocked
    });
  }

  // Генерираме остатъците (freeRects) и линиите на срез (cuts) за всяка лента
  sheets.forEach(sh => {
    sh.strips.forEach(st => {
      const remP = primaryMax - st.cursor - kerf;
      if (remP > 1) {
        sh.freeRects.push(verticalStrips
          ? { x: trimX + st.offset, y: trimY + st.cursor + kerf, w: st.bandSize, h: remP }
          : { x: trimX + st.cursor + kerf, y: trimY + st.offset, w: remP, h: st.bandSize });
      }
      const cutLine = st.offset + st.bandSize + kerf / 2;
      if (cutLine < secondaryMax) {
        sh.cuts.push(verticalStrips
          ? { x1: trimX + cutLine, y1: trimY, x2: trimX + cutLine, y2: trimY + usableW }
          : { x1: trimX, y1: trimY + cutLine, x2: trimX + usableL, y2: trimY + cutLine });
      }
    });
    const remBand = secondaryMax - sh.usedBand - kerf;
    if (remBand > 1) {
      sh.freeRects.push(verticalStrips
        ? { x: trimX + sh.usedBand + kerf, y: trimY, w: remBand, h: usableW }
        : { x: trimX, y: trimY + sh.usedBand + kerf, w: usableL, h: remBand });
    }
  });

  return { sheets, unplaced };
}

function packMaterialGroup(groupParts, mat, settings) {
  const sheetL = Math.max(400, num(mat.sheetL, 2800));
  const sheetW = Math.max(300, num(mat.sheetW, 2070));
  const trim = Math.max(0, Math.min(50, num(settings.trimMargin, 12)));
  // За кухненски плот (постформинг по ширина) не се обрязват фабричните надлъжни кантове (trimY = 0)
  const trimX = trim;
  const trimY = mat.category === 'worktop' ? 0 : trim;
  const kerf = Math.max(0, Math.min(12, num(settings.kerf, 4)));
  const usableL = Math.max(100, sheetL - 2 * trimX);
  const usableW = Math.max(100, sheetW - 2 * trimY);
  const allowRotDefault = !!settings.allowRotateNonGrain;
  const minOffW = Math.max(80, num(settings.offcutMinW, 300));
  const minOffH = Math.max(80, num(settings.offcutMinH, 300));

  const expanded = [];
  let seq = 1;
  groupParts.forEach(p => {
    const q = Math.max(1, Math.floor(num(p.qty, 1)));
    for (let i = 0; i < q; i++) {
      expanded.push({
        seqNo: seq++,
        key: p.key,
        matId: mat.id,
        matCategory: mat.category,
        roomId: p.roomId || '',
        cabId: p.cabId || '',
        role: p.role || '',
        cabName: p.cabName,
        partName: p.partName,
        cutLen: p.cutLen,
        cutWid: p.cutWid,
        finLen: p.finLen,
        finWid: p.finWid,
        edge: p.edge,
        grainLocked: p.grainLocked
      });
    }
  });

  // 5 доказани подредби на детайлите (макс. страна, площ, ширина, дължина, периметър)
  const sorters = [
    (a, b) => Math.max(b.cutLen, b.cutWid) - Math.max(a.cutLen, a.cutWid) || (b.cutLen * b.cutWid - a.cutLen * a.cutWid),
    (a, b) => (b.cutLen * b.cutWid) - (a.cutLen * a.cutWid),
    (a, b) => b.cutWid - a.cutWid || b.cutLen - a.cutLen,
    (a, b) => b.cutLen - a.cutLen || b.cutWid - a.cutWid,
    (a, b) => (b.cutLen + b.cutWid) - (a.cutLen + a.cutWid)
  ];

  const strategy = settings.cutStrategy || 'auto';
  const splitRules = strategy === 'auto' ? ['SLAS', 'MINAS', 'LLAS', 'length', 'width'] : [strategy];
  const fitRules = strategy === 'auto' ? ['BSSF', 'BAF', 'BLSF'] : ['BSSF', 'BAF'];

  let bestResult = null;
  let bestMetric = Infinity;
  let worstSheetCount = 0;
  let testedCount = 0;

  const evaluateCandidate = (res) => {
    testedCount++;
    if (res.sheets.length > worstSheetCount) worstSheetCount = res.sheets.length;
    const lastSheet = res.sheets[res.sheets.length - 1];
    const lastUsedArea = lastSheet
      ? lastSheet.placed.reduce((acc, it) => acc + it.w * it.h, 0)
      : 0;
    const largestOffcut = lastSheet && lastSheet.freeRects.length
      ? Math.max(...lastSheet.freeRects.map(r => r.w * r.h))
      : 0;
    // Приоритет #1: 0 непобиращи се, #2: МИНИМУМ БРОЙ ПЛОЧИ, #3: най-малко заета последна плоча (най-голям годен остатък!)
    const metric =
      res.unplaced.length * 1e15 +
      res.sheets.length * 1e12 +
      lastUsedArea * 10 -
      largestOffcut * 2;
    if (metric < bestMetric) {
      bestMetric = metric;
      bestResult = res;
    }
  };

  for (const sortFn of sorters) {
    const sorted = [...expanded].sort(sortFn);
    for (const fitRule of fitRules) {
      for (const splitRule of splitRules) {
        evaluateCandidate(packGuillotineStrategy(sorted, usableL, usableW, kerf, trimX, trimY, allowRotDefault, { fitRule, splitRule, globalBest: false }));
      }
      // Глобално най-добро прилягане през всички отворени плочи
      evaluateCandidate(packGuillotineStrategy(sorted, usableL, usableW, kerf, trimX, trimY, allowRotDefault, { fitRule, splitRule: 'MINAS', globalBest: true }));
    }
    // 2-етапен лентов разкрой (хоризонтални и вертикални ленти)
    if (strategy === 'auto' || strategy === 'length') {
      evaluateCandidate(packStripStrategy(sorted, usableL, usableW, kerf, trimX, trimY, allowRotDefault, false));
    }
    if (strategy === 'auto' || strategy === 'width') {
      evaluateCandidate(packStripStrategy(sorted, usableL, usableW, kerf, trimX, trimY, allowRotDefault, true));
    }
  }

  const sheetAreaM2 = (sheetL * sheetW) / 1e6;
  const offcuts = [];
  let totalUsedM2 = 0;

  const enrichedSheets = (bestResult?.sheets || []).map(sh => {
    const usedM2 = sh.placed.reduce((acc, it) => acc + (it.w * it.h) / 1e6, 0);
    totalUsedM2 += usedM2;
    const utilPct = Math.min(100, (usedM2 / Math.max(0.01, sheetAreaM2)) * 100);
    const sheetOffcuts = sh.freeRects
      .filter(r => Math.min(r.w, r.h) >= Math.min(minOffW, minOffH) && Math.max(r.w, r.h) >= Math.max(minOffW, minOffH))
      .map(r => ({
        sheetIndex: sh.index,
        matName: mat.name,
        w: Math.round(r.w),
        h: Math.round(r.h),
        areaM2: +((r.w * r.h) / 1e6).toFixed(2)
      }));
    offcuts.push(...sheetOffcuts);
    return {
      index: sh.index,
      sheetL,
      sheetW,
      trim: trimX,
      trimY,
      kerf,
      placed: sh.placed,
      cuts: sh.cuts,
      freeRects: sh.freeRects,
      usedM2: +usedM2.toFixed(2),
      utilPct: +utilPct.toFixed(1),
      wastePct: +(100 - utilPct).toFixed(1),
      offcuts: sheetOffcuts
    };
  });

  const totalSheetM2 = enrichedSheets.length * sheetAreaM2;
  const avgUtilPct = totalSheetM2 > 0 ? +((totalUsedM2 / totalSheetM2) * 100).toFixed(1) : 0;

  return {
    matId: mat.id,
    mat,
    sheetL,
    sheetW,
    usableL,
    usableW,
    trim: trimX,
    trimY,
    sheetCount: enrichedSheets.length,
    savedSheets: Math.max(0, worstSheetCount - enrichedSheets.length),
    testedStrategies: testedCount,
    sheetAreaM2: +sheetAreaM2.toFixed(2),
    totalUsedM2: +totalUsedM2.toFixed(2),
    avgUtilPct,
    avgWastePct: enrichedSheets.length ? +(100 - avgUtilPct).toFixed(1) : 0,
    sheets: enrichedSheets,
    unplaced: bestResult?.unplaced || [],
    offcuts
  };
}

export function runProjectNesting(parts, state) {
  const byMat = new Map();
  parts.forEach(p => {
    if (!byMat.has(p.matId)) byMat.set(p.matId, []);
    byMat.get(p.matId).push(p);
  });

  const groups = [];
  let totalSheets = 0;
  let totalSavedSheets = 0;
  let totalPartsM2 = 0;
  let totalBoardM2 = 0;
  const allUnplaced = [];
  const allOffcuts = [];

  for (const [matId, groupParts] of byMat.entries()) {
    const mat = getMaterialById(state.materials, matId);
    const res = packMaterialGroup(groupParts, mat, state.settings);
    groups.push(res);
    totalSheets += res.sheetCount;
    totalSavedSheets += res.savedSheets;
    totalPartsM2 += res.totalUsedM2;
    totalBoardM2 += res.sheetCount * res.sheetAreaM2;
    res.unplaced.forEach(u => allUnplaced.push({
      ...u,
      matId: mat.id,
      matName: mat.name,
      matCategory: mat.category,
      sheetL: res.sheetL,
      sheetW: res.sheetW,
      usableL: res.usableL,
      usableW: res.usableW,
      trimX: res.trim,
      trimY: res.trimY
    }));
    allOffcuts.push(...res.offcuts);
  }

  const overallUtilPct = totalBoardM2 > 0 ? +((totalPartsM2 / totalBoardM2) * 100).toFixed(1) : 0;

  return {
    groups,
    totalSheets,
    totalSavedSheets,
    totalPartsM2: +totalPartsM2.toFixed(2),
    totalBoardM2: +totalBoardM2.toFixed(2),
    overallUtilPct,
    overallWastePct: totalBoardM2 > 0 ? +(100 - overallUtilPct).toFixed(1) : 0,
    unplaced: allUnplaced,
    offcuts: allOffcuts
  };
}

/**
 * Рендира чист векторен SVG чертеж за една разкроена плоча (с обрязване, номерация, кант маркери и годни остатъци)
 */
export function renderSheetSvg(sheet, mat, { widthPx = 860, heightPx = 360, printMode = false } = {}) {
  const pad = 22;
  const availW = widthPx - pad * 2;
  const availH = heightPx - pad * 2;
  const scale = Math.min(availW / sheet.sheetL, availH / sheet.sheetW);
  const bw = sheet.sheetL * scale;
  const bh = sheet.sheetW * scale;
  const ox = (widthPx - bw) / 2;
  const oy = (heightPx - bh) / 2;

  const bg = printMode ? '#ffffff' : '#0b1120';
  const boardFill = printMode ? '#f8fafc' : '#151e31';
  const boardStroke = printMode ? '#334155' : '#475569';
  const textFill = printMode ? '#0f172a' : '#f8fafc';
  const mutedFill = printMode ? '#475569' : '#94a3b8';

  let svg = `<svg class="sheet-svg" viewBox="0 0 ${widthPx} ${heightPx}" xmlns="http://www.w3.org/2000/svg">`;
  svg += `<rect x="0" y="0" width="${widthPx}" height="${heightPx}" fill="${bg}" rx="6" />`;

  // Контур на цялата плоча
  svg += `<rect x="${ox.toFixed(1)}" y="${oy.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" fill="${boardFill}" stroke="${boardStroke}" stroke-width="1.5" />`;

  // Линия на обрязване (trim)
  const trX = (sheet.trim || 0) * scale;
  const trY = (sheet.trimY !== undefined ? sheet.trimY : (sheet.trim || 0)) * scale;
  if (trX > 0 || trY > 0) {
    svg += `<rect x="${(ox + trX).toFixed(1)}" y="${(oy + trY).toFixed(1)}" width="${(bw - 2 * trX).toFixed(1)}" height="${(bh - 2 * trY).toFixed(1)}" fill="none" stroke="#ef4444" stroke-opacity="0.45" stroke-dasharray="4 3" stroke-width="1" />`;
  }

  // Годни остатъци (щриховани в зелено)
  sheet.freeRects.forEach(r => {
    const isGood = r.w >= 280 && r.h >= 280;
    if (!isGood) return;
    const rx = ox + r.x * scale;
    const ry = oy + r.y * scale;
    const rw = r.w * scale;
    const rh = r.h * scale;
    svg += `<rect x="${rx.toFixed(1)}" y="${ry.toFixed(1)}" width="${rw.toFixed(1)}" height="${rh.toFixed(1)}" fill="rgba(34,197,94,0.09)" stroke="#22c55e" stroke-opacity="0.5" stroke-dasharray="5 3" stroke-width="1" />`;
    if (rw > 56 && rh > 22) {
      svg += `<text x="${(rx + rw / 2).toFixed(1)}" y="${(ry + rh / 2 + 3).toFixed(1)}" fill="${printMode ? '#15803d' : '#86efac'}" font-size="9.5" font-weight="700" text-anchor="middle">Ост. ${Math.round(r.w)}×${Math.round(r.h)}</text>`;
    }
  });

  // Гилотинни линии на рязане
  sheet.cuts.forEach(c => {
    svg += `<line x1="${(ox + c.x1 * scale).toFixed(1)}" y1="${(oy + c.y1 * scale).toFixed(1)}" x2="${(ox + c.x2 * scale).toFixed(1)}" y2="${(oy + c.y2 * scale).toFixed(1)}" stroke="#f59e0b" stroke-opacity="0.25" stroke-width="0.9" />`;
  });

  // Детайли + маркери за кант по 4-те страни
  sheet.placed.forEach(it => {
    const rx = ox + it.x * scale;
    const ry = oy + it.y * scale;
    const rw = Math.max(4, it.w * scale);
    const rh = Math.max(4, it.h * scale);

    const isHdf = mat.category === 'hdf';
    const partFill = printMode
      ? (isHdf ? '#e2e8f0' : (it.rot ? '#e0f2fe' : '#fef3c7'))
      : (isHdf ? 'rgba(148,163,184,0.22)' : (it.rot ? 'rgba(56,189,248,0.2)' : 'rgba(245,158,11,0.22)'));
    const partStroke = isHdf ? '#64748b' : (it.rot ? '#0284c7' : '#d97706');

    svg += `<rect x="${rx.toFixed(1)}" y="${ry.toFixed(1)}" width="${rw.toFixed(1)}" height="${rh.toFixed(1)}" fill="${partFill}" stroke="${partStroke}" stroke-width="1.2">
      <title>#${it.num} ${escHtml(it.cabName)} — ${escHtml(it.partName)} (${it.cutLen}×${it.cutWid} мм)</title>
    </rect>`;

    // Индикатори за кант: l1 (горе), l2 (долу), w1 (ляво), w2 (дясно) — съобразени с ротацията!
    const e = it.edge || {};
    const topE = it.rot ? e.w1 : e.l1;
    const botE = it.rot ? e.w2 : e.l2;
    const leftE = it.rot ? e.l1 : e.w1;
    const rightE = it.rot ? e.l2 : e.w2;
    const eColor = (v) => v >= 1.5 ? '#0ea5e9' : '#f59e0b';
    const eWidth = (v) => v >= 1.5 ? 3 : 2;
    const ins = 1.6;

    if (topE > 0) svg += `<line x1="${(rx + ins).toFixed(1)}" y1="${(ry + ins).toFixed(1)}" x2="${(rx + rw - ins).toFixed(1)}" y2="${(ry + ins).toFixed(1)}" stroke="${eColor(topE)}" stroke-width="${eWidth(topE)}" />`;
    if (botE > 0) svg += `<line x1="${(rx + ins).toFixed(1)}" y1="${(ry + rh - ins).toFixed(1)}" x2="${(rx + rw - ins).toFixed(1)}" y2="${(ry + rh - ins).toFixed(1)}" stroke="${eColor(botE)}" stroke-width="${eWidth(botE)}" />`;
    if (leftE > 0) svg += `<line x1="${(rx + ins).toFixed(1)}" y1="${(ry + ins).toFixed(1)}" x2="${(rx + ins).toFixed(1)}" y2="${(ry + rh - ins).toFixed(1)}" stroke="${eColor(leftE)}" stroke-width="${eWidth(leftE)}" />`;
    if (rightE > 0) svg += `<line x1="${(rx + rw - ins).toFixed(1)}" y1="${(ry + ins).toFixed(1)}" x2="${(rx + rw - ins).toFixed(1)}" y2="${(ry + rh - ins).toFixed(1)}" stroke="${eColor(rightE)}" stroke-width="${eWidth(rightE)}" />`;

    if (rw > 46 && rh > 24) {
      svg += `<text x="${(rx + rw / 2).toFixed(1)}" y="${(ry + rh / 2 - 2).toFixed(1)}" fill="${textFill}" font-size="9.5" font-weight="800" text-anchor="middle">#${it.num} ${it.cutLen}×${it.cutWid}${it.rot ? ' ↻' : ''}</text>`;
      if (rh > 36 && rw > 64) {
        const shortName = it.partName.length > 16 ? it.partName.slice(0, 15) + '…' : it.partName;
        svg += `<text x="${(rx + rw / 2).toFixed(1)}" y="${(ry + rh / 2 + 10).toFixed(1)}" fill="${mutedFill}" font-size="8.5" text-anchor="middle">${escHtml(shortName)}</text>`;
      }
    } else if (rw > 20 && rh > 14) {
      svg += `<text x="${(rx + rw / 2).toFixed(1)}" y="${(ry + rh / 2 + 3).toFixed(1)}" fill="${textFill}" font-size="8.5" font-weight="700" text-anchor="middle">#${it.num}</text>`;
    }
  });

  // Коти на плочата
  svg += `<text x="${(ox + bw / 2).toFixed(1)}" y="${(oy - 6).toFixed(1)}" fill="${mutedFill}" font-size="10.5" font-weight="700" text-anchor="middle">${sheet.sheetL} мм ${mat.hasGrain ? '(→ Фладер)' : ''}</text>`;
  svg += `<text x="${(ox - 6).toFixed(1)}" y="${(oy + bh / 2).toFixed(1)}" fill="${mutedFill}" font-size="10.5" font-weight="700" text-anchor="end" transform="rotate(-90 ${(ox - 6).toFixed(1)} ${(oy + bh / 2).toFixed(1)})">${sheet.sheetW} мм</text>`;
  svg += `</svg>`;
  return svg;
}
