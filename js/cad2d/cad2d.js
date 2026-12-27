/**
 * FixCut Studio v4.0 — Интерактивно 2D CAD работно поле (HTML5 High-DPI Canvas)
 * Изгледи: Обща стена (wall), Фасада (front), План отгоре (top), Страничен разрез (side).
 * Интерактивност: Zoom/Pan, влачене с магнитно прилепване (Snap), дръжки за преоразмеряване,
 * избор на отделни детайли и режим „Свободен чертеж“.
 */

import { buildCabinetParts, buildRoomArchitecturalParts } from '../core/geometry.js';
import { num, uid, getActiveRoom, getRoomCabinets } from '../core/store.js';

export class Cad2DViewer {
  constructor(canvas, store, onStatusChange) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.store = store;
    this.onStatusChange = onStatusChange || (() => {});

    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.autoFitNeeded = true;
    this.lastViewKey = '';

    this.hitBoxes = []; // { type: 'cab'|'part'|'handle', cabId, partKey, freePartId, handle, rx, ry, rw, rh }
    this.dragState = null;
    this.drawPreview = null; // { kind: 'cab'|'board', x1, y1, x2, y2, horiz? }
    this.snapGuide = null; // { axis: 'x'|'y', value: mm }
    this.hoverInfo = null;
    this._spaceDown = false;

    this._bindEvents();
    this._setupResize();
  }

  _setupResize() {
    this._ro = new ResizeObserver(() => {
      requestAnimationFrame(() => {
        this._resizeCanvas();
        this.render();
      });
    });
    if (this.canvas.parentElement) {
      this._ro.observe(this.canvas.parentElement);
    }
    this._resizeCanvas();
  }

  _resizeCanvas() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    const w = Math.max(240, Math.floor(rect.width));
    const h = Math.max(240, Math.floor(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (this.canvas.width !== Math.floor(w * dpr) || this.canvas.height !== Math.floor(h * dpr)) {
      this.canvas.width = Math.floor(w * dpr);
      this.canvas.height = Math.floor(h * dpr);
      this.canvas.style.width = w + 'px';
      this.canvas.style.height = h + 'px';
      this.cssW = w;
      this.cssH = h;
      this.dpr = dpr;
    }
  }

  fitToView() {
    this.autoFitNeeded = true;
    this.render();
  }

  zoomBy(factor) {
    const cx = (this.cssW || 600) / 2;
    const cy = (this.cssH || 400) / 2;
    this._zoomAt(cx, cy, factor);
  }

  _zoomAt(sx, sy, factor) {
    const oldZoom = this.zoom;
    const nextZoom = Math.max(0.04, Math.min(3.5, oldZoom * factor));
    const ratio = nextZoom / oldZoom;
    this.panX = sx - (sx - this.panX) * ratio;
    this.panY = sy - (sy - this.panY) * ratio;
    this.zoom = nextZoom;
    this.autoFitNeeded = false;
    this.render();
  }

  // Световни координати (мм, Y нагоре) <-> Екранни координати (px, Y надолу)
  w2sX(wx) { return this.panX + wx * this.zoom; }
  w2sY(wy) { return this.panY - wy * this.zoom; }
  s2wX(sx) { return (sx - this.panX) / this.zoom; }
  s2wY(sy) { return (this.panY - sy) / this.zoom; }

  _getBounds(state) {
    const view = state.ui.view2d || 'wall';
    const room = getActiveRoom(state);
    const roomCabs = getRoomCabinets(state, room?.id);
    const activeCab = roomCabs.find(c => c.id === state.ui.selectedCabId) || roomCabs[0];

    if (view === 'wall') {
      return { minX: 0, maxX: Math.max(1200, room.width), minY: 0, maxY: Math.max(1200, room.height) };
    }
    if (view === 'top') {
      const maxD = Math.max(900, ...roomCabs.map(c => num(c.z, 0) + num(c.depth, 560) + 120));
      return { minX: 0, maxX: Math.max(1200, room.width), minY: 0, maxY: maxD };
    }
    if (!activeCab) {
      return { minX: 0, maxX: 1000, minY: 0, maxY: 1000 };
    }
    const legH = activeCab.type === 'wall' || activeCab.type === 'custom' ? 0 : num(activeCab.legH, 0);
    const totalH = legH + num(activeCab.height, 720) + (activeCab.hasWorktop ? 40 : 0);
    if (view === 'side') {
      return { minX: -20, maxX: num(activeCab.depth, 560) + 80, minY: 0, maxY: totalH };
    }
    // front
    return { minX: 0, maxX: num(activeCab.width, 600), minY: 0, maxY: totalH };
  }

  _computeAutoFit(state) {
    const w = this.cssW || 640;
    const h = this.cssH || 400;
    const b = this._getBounds(state);
    const padX = 76;
    const padY = 66;
    const bw = Math.max(200, b.maxX - b.minX);
    const bh = Math.max(200, b.maxY - b.minY);
    this.zoom = Math.min((w - padX * 2) / bw, (h - padY * 2) / bh);
    this.zoom = Math.max(0.05, Math.min(1.6, this.zoom));
    const cx = (b.minX + b.maxX) / 2;
    const cy = (b.minY + b.maxY) / 2;
    this.panX = w / 2 - cx * this.zoom;
    this.panY = h / 2 + cy * this.zoom;
    this.autoFitNeeded = false;
  }

  _themeColors(state) {
    const light = state.ui.theme === 'light';
    return {
      bg: light ? '#f8fafc' : '#0b1120',
      gridMinor: light ? 'rgba(148,163,184,0.18)' : 'rgba(51,65,85,0.28)',
      gridMajor: light ? 'rgba(100,116,139,0.32)' : 'rgba(71,85,105,0.52)',
      wallFill: light ? 'rgba(226,232,240,0.45)' : 'rgba(30,41,59,0.35)',
      wallStroke: light ? '#64748b' : '#475569',
      text: light ? '#0f172a' : '#f1f5f9',
      muted: light ? '#475569' : '#94a3b8',
      dimLine: light ? '#0369a1' : '#38bdf8',
      dimText: light ? '#0c4a6e' : '#7dd3fc',
      accent: '#f59e0b',
      snap: '#22c55e',
      selectedStroke: '#f59e0b',
      partSelected: '#38bdf8'
    };
  }

  render() {
    this._resizeCanvas();
    const state = this.store.state;
    const view = state.ui.view2d || 'wall';
    const viewKey = `${view}_${state.ui.selectedCabId || ''}`;
    if (this.autoFitNeeded || (view !== 'wall' && view !== 'top' && viewKey !== this.lastViewKey)) {
      this._computeAutoFit(state);
      this.lastViewKey = viewKey;
    } else if (view !== this.lastViewKey.split('_')[0]) {
      this._computeAutoFit(state);
      this.lastViewKey = viewKey;
    }

    const ctx = this.ctx;
    const w = this.cssW || 640;
    const h = this.cssH || 400;
    const c = this._themeColors(state);

    ctx.save();
    ctx.scale(this.dpr || 1, this.dpr || 1);

    // Фон
    ctx.fillStyle = c.bg;
    ctx.fillRect(0, 0, w, h);

    // Инженерна мрежа (100 мм / 500 мм)
    this._drawGrid(ctx, w, h, c);

    this.hitBoxes = [];

    if (view === 'wall') {
      this._renderWallView(ctx, state, c);
    } else if (view === 'top') {
      this._renderTopView(ctx, state, c);
    } else if (view === 'front') {
      this._renderFrontView(ctx, state, c);
    } else if (view === 'side') {
      this._renderSideView(ctx, state, c);
    }

    // Визуален преглед при чертане с мишката (Начертай шкаф / Начертай плоскост)
    if (this.drawPreview) {
      this._renderDrawPreview(ctx, c);
    }

    // Линия за магнитно прилепване (Snap)
    if (this.snapGuide) {
      ctx.save();
      ctx.strokeStyle = c.snap;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      if (this.snapGuide.axis === 'x') {
        const sx = this.w2sX(this.snapGuide.value);
        ctx.moveTo(sx, 0);
        ctx.lineTo(sx, h);
      } else {
        const sy = this.w2sY(this.snapGuide.value);
        ctx.moveTo(0, sy);
        ctx.lineTo(w, sy);
      }
      ctx.stroke();
      ctx.restore();
    }

    // HUD етикет горе вляво
    const actRoom = getActiveRoom(state);
    const rTitle = actRoom?.name ? `${actRoom.name.toUpperCase()} — ` : '';
    const labels = {
      wall: `${rTitle}СТЕНА (${actRoom.width} × ${actRoom.height} мм)`,
      top: `${rTitle}ПЛАН ОТГОРЕ (Ширина ${actRoom.width} мм)`,
      front: `${rTitle}ИЗГЛЕД ОТПРЕД (ФАСАДА)`,
      side: `${rTitle}СТРАНИЧЕН РАЗРЕЗ`
    };
    ctx.fillStyle = c.accent;
    ctx.font = '700 12px "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(labels[view] || '', 14, 22);

    ctx.fillStyle = c.muted;
    ctx.font = '600 10.5px "Segoe UI", Roboto, sans-serif';
    const tool = state.ui.drawTool || 'select';
    const tip = tool === 'draw-cab'
      ? '✏️ РЕЖИМ ЧЕРТАНЕ НА ШКАФ: Кликни и влачи правоъгълник с мишката (Esc за Избор)'
      : (tool === 'draw-board'
        ? '📏 РЕЖИМ ЧЕРТАНЕ НА ПЛОСКОСТ: Влачи хоризонтално (рафт/дъно) или вертикално (страница/делител)'
        : (tool === 'move'
          ? '✋ РЪЧИЧКА (МЕСТИ): Хвани и влачи всеки шкаф, детайл или прозорец свободно настрани (със Snap без застъпване)'
          : `Мащаб: ${(this.zoom * 100).toFixed(0)}%  •  Колелце: Zoom  •  Десен бутон / Space: Pan  •  Влачи: Местене със Snap`));
    ctx.fillText(tip, 14, h - 10);

    ctx.restore();
  }

  _renderDrawPreview(ctx, c) {
    const p = this.drawPreview;
    const xMin = Math.min(p.x1, p.x2);
    const xMax = Math.max(p.x1, p.x2);
    const yMin = Math.min(p.y1, p.y2);
    const yMax = Math.max(p.y1, p.y2);
    const wMm = Math.round(xMax - xMin);
    const hMm = Math.round(yMax - yMin);

    ctx.save();
    if (p.kind === 'cab') {
      const sx = this.w2sX(xMin);
      const sy = this.w2sY(yMax);
      const sw = Math.max(4, wMm * this.zoom);
      const sh = Math.max(4, hMm * this.zoom);
      ctx.fillStyle = 'rgba(245, 158, 11, 0.22)';
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.fillRect(sx, sy, sw, sh);
      ctx.strokeRect(sx, sy, sw, sh);
      ctx.setLineDash([]);
      ctx.fillStyle = '#fef3c7';
      ctx.font = '800 12px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`Ш: ${wMm} × В: ${hMm} мм`, sx + sw / 2, sy + sh / 2 + 4);
    } else if (p.kind === 'board') {
      const horiz = wMm >= hMm;
      const thick = 18;
      const bx = horiz ? xMin : p.x1 - thick / 2;
      const by = horiz ? p.y1 - thick / 2 : yMin;
      const bw = horiz ? Math.max(20, wMm) : thick;
      const bh = horiz ? thick : Math.max(20, hMm);
      const sx = this.w2sX(bx);
      const sy = this.w2sY(by + bh);
      const sw = Math.max(5, bw * this.zoom);
      const sh = Math.max(5, bh * this.zoom);
      ctx.fillStyle = 'rgba(168, 85, 247, 0.45)';
      ctx.strokeStyle = '#c084fc';
      ctx.lineWidth = 2;
      ctx.fillRect(sx, sy, sw, sh);
      ctx.strokeRect(sx, sy, sw, sh);
      ctx.fillStyle = '#f3e8ff';
      ctx.font = '800 11.5px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${horiz ? 'Хоризонтал' : 'Вертикал'}: ${Math.max(wMm, hMm)} × ${thick} мм`, sx + sw / 2, sy - 7);
    }
    ctx.restore();
  }

  _drawGrid(ctx, w, h, c) {
    const stepMinor = this.zoom > 0.35 ? 50 : 100;
    const stepMajor = 500;
    const minX = Math.floor(this.s2wX(0) / stepMinor) * stepMinor;
    const maxX = Math.ceil(this.s2wX(w) / stepMinor) * stepMinor;
    const minY = Math.floor(this.s2wY(h) / stepMinor) * stepMinor;
    const maxY = Math.ceil(this.s2wY(0) / stepMinor) * stepMinor;

    ctx.lineWidth = 1;
    for (let x = minX; x <= maxX; x += stepMinor) {
      const sx = Math.round(this.w2sX(x)) + 0.5;
      ctx.strokeStyle = x % stepMajor === 0 ? c.gridMajor : c.gridMinor;
      ctx.beginPath();
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, h);
      ctx.stroke();
    }
    for (let y = minY; y <= maxY; y += stepMinor) {
      const sy = Math.round(this.w2sY(y)) + 0.5;
      ctx.strokeStyle = y % stepMajor === 0 ? c.gridMajor : c.gridMinor;
      ctx.beginPath();
      ctx.moveTo(0, sy);
      ctx.lineTo(w, sy);
      ctx.stroke();
    }
  }

  _drawDimH(ctx, x1, x2, yWorld, offsetPx, label, c) {
    if (Math.abs(x2 - x1) < 1) return;
    const sx1 = this.w2sX(x1);
    const sx2 = this.w2sX(x2);
    const syBase = this.w2sY(yWorld);
    const sy = syBase - offsetPx;

    ctx.save();
    ctx.strokeStyle = c.dimLine;
    ctx.fillStyle = c.dimText;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(sx1, syBase); ctx.lineTo(sx1, sy - (offsetPx > 0 ? 4 : -4));
    ctx.moveTo(sx2, syBase); ctx.lineTo(sx2, sy - (offsetPx > 0 ? 4 : -4));
    ctx.moveTo(sx1, sy); ctx.lineTo(sx2, sy);
    ctx.stroke();

    // Къси тикове
    ctx.beginPath();
    ctx.moveTo(sx1 - 3, sy + 3); ctx.lineTo(sx1 + 3, sy - 3);
    ctx.moveTo(sx2 - 3, sy + 3); ctx.lineTo(sx2 + 3, sy - 3);
    ctx.stroke();

    const midX = (sx1 + sx2) / 2;
    const txt = label || `${Math.round(Math.abs(x2 - x1))} мм`;
    ctx.font = '700 10.5px "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = 'center';
    const tw = ctx.measureText(txt).width + 8;
    ctx.fillStyle = c.bg;
    ctx.fillRect(midX - tw / 2, sy - 13, tw, 13);
    ctx.fillStyle = c.dimText;
    ctx.fillText(txt, midX, sy - 3);
    ctx.restore();
  }

  _drawDimV(ctx, y1, y2, xWorld, offsetPx, label, c) {
    if (Math.abs(y2 - y1) < 1) return;
    const sy1 = this.w2sY(y1);
    const sy2 = this.w2sY(y2);
    const sxBase = this.w2sX(xWorld);
    const sx = sxBase - offsetPx;

    ctx.save();
    ctx.strokeStyle = c.dimLine;
    ctx.fillStyle = c.dimText;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(sxBase, sy1); ctx.lineTo(sx - (offsetPx > 0 ? 4 : -4), sy1);
    ctx.moveTo(sxBase, sy2); ctx.lineTo(sx - (offsetPx > 0 ? 4 : -4), sy2);
    ctx.moveTo(sx, sy1); ctx.lineTo(sx, sy2);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(sx - 3, sy1 + 3); ctx.lineTo(sx + 3, sy1 - 3);
    ctx.moveTo(sx - 3, sy2 + 3); ctx.lineTo(sx + 3, sy2 - 3);
    ctx.stroke();

    const midY = (sy1 + sy2) / 2;
    const txt = label || `${Math.round(Math.abs(y2 - y1))} мм`;
    ctx.save();
    ctx.translate(sx - 5, midY);
    ctx.rotate(-Math.PI / 2);
    ctx.font = '700 10.5px "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = 'center';
    const tw = ctx.measureText(txt).width + 8;
    ctx.fillStyle = c.bg;
    ctx.fillRect(-tw / 2, -10, tw, 12);
    ctx.fillStyle = c.dimText;
    ctx.fillText(txt, 0, -1);
    ctx.restore();
    ctx.restore();
  }

  _renderWallView(ctx, state, c) {
    const room = getActiveRoom(state);
    const roomCabs = getRoomCabinets(state, room?.id);
    const rx = this.w2sX(0);
    const ry = this.w2sY(room.height);
    const rw = room.width * this.zoom;
    const rh = room.height * this.zoom;

    // Контур на стената
    ctx.fillStyle = c.wallFill;
    ctx.fillRect(rx, ry, rw, rh);
    ctx.strokeStyle = c.wallStroke;
    ctx.lineWidth = 1.6;
    ctx.strokeRect(rx, ry, rw, rh);

    // Линия на пода и тавана
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(rx - 14, ry); ctx.lineTo(rx + rw + 14, ry);
    ctx.stroke();
    ctx.fillStyle = '#fca5a5';
    ctx.font = '700 10px "Segoe UI", sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`Таван ${room.height} мм`, rx + rw, ry - 5);

    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(rx - 18, ry + rh); ctx.lineTo(rx + rw + 18, ry + rh);
    ctx.stroke();

    // Препятствия (прозорци, врати, колони)
    (room.obstacles || []).forEach(obs => {
      const ox = this.w2sX(obs.x);
      const oy = this.w2sY(obs.y + obs.height);
      const ow = obs.width * this.zoom;
      const oh = obs.height * this.zoom;
      const isWin = obs.type === 'window';
      const isCol = obs.type === 'column';
      ctx.fillStyle = isWin ? 'rgba(56,189,248,0.14)' : (isCol ? 'rgba(239,68,68,0.2)' : 'rgba(168,85,247,0.14)');
      ctx.strokeStyle = isWin ? '#38bdf8' : (isCol ? '#ef4444' : '#a855f7');
      ctx.lineWidth = 1.4;
      ctx.setLineDash([5, 3]);
      ctx.fillRect(ox, oy, ow, oh);
      ctx.strokeRect(ox, oy, ow, oh);
      ctx.setLineDash([]);
      if (ow > 40 && oh > 20) {
        ctx.fillStyle = c.text;
        ctx.font = '700 10px "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`${obs.name} (${obs.width}×${obs.height})`, ox + ow / 2, oy + oh / 2 + 3);
      }
      this.hitBoxes.push({ type: 'obs', obsId: obs.id, rx: ox, ry: oy, rw: ow, rh: oh });
    });

    // Подсказка при празна стена
    if (!roomCabs.length && !this.drawPreview) {
      ctx.save();
      ctx.fillStyle = c.accent;
      ctx.font = '800 15px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`✏️ ${room.name.toUpperCase()} (${room.width}×${room.height} мм) — ПРАЗЕН ЛИСТ`, rx + rw / 2, ry + rh / 2 - 12);
      ctx.fillStyle = c.muted;
      ctx.font = '600 12px "Segoe UI", sans-serif';
      ctx.fillText('1) Избери „✏️ Чертай шкаф“ или „📏 Чертай плоскост“ горе и влачи с мишката   •   2) Или кликни готов шаблон вляво', rx + rw / 2, ry + rh / 2 + 12);
      ctx.restore();
    }

    // Общ кухненски плот и кухненски гръб в 2D изглед „Стена“
    const archParts = buildRoomArchitecturalParts(room, state);
    archParts.forEach(p => {
      (p.boxes || []).forEach(b => {
        const sx = this.w2sX(b.x);
        const sy = this.w2sY(b.y + b.dy);
        const sw = Math.max(4, b.dx * this.zoom);
        const sh = Math.max(4, b.dy * this.zoom);
        ctx.fillStyle = this._hexAlpha(p.color || '#9c7144', p.role === 'backsplash' ? 0.42 : 0.78);
        ctx.fillRect(sx, sy, sw, sh);
        ctx.strokeStyle = p.role === 'backsplash' ? '#f59e0b' : '#fde68a';
        ctx.lineWidth = 1.6;
        ctx.strokeRect(sx, sy, sw, sh);
        if (sw > 80 && sh > 14) {
          ctx.fillStyle = c.text;
          ctx.font = '700 10px "Segoe UI", sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(`${p.role === 'backsplash' ? 'Кухненски гръб' : 'Общ плот'}: ${b.dx}×${b.dy} мм`, sx + sw / 2, sy + sh / 2 + 3);
        }
      });
    });

    // Всички шкафове в активната стая
    roomCabs.forEach(cab => {
      const parts = buildCabinetParts(cab, state);
      const isSel = cab.id === state.ui.selectedCabId;
      const cabX = num(cab.x, 0);
      const cabBaseY = cab.type === 'wall' ? num(cab.mountY ?? cab.y, 1460) : num(cab.y, 0);
      const legH = cab.type === 'wall' || cab.type === 'custom' ? 0 : num(cab.legH, 0);
      const totalH = legH + num(cab.height, 720) + (cab.hasWorktop ? 38 : 0);

      // Рисуваме реалните плоскости (първо корпус, после врати/чела)
      const ordered = [...parts].sort((a, b) => {
        const zOrder = (r) => r === 'back' ? 0 : (r === 'door' || r === 'drawer_front' || r === 'blind' ? 3 : (r === 'worktop' ? 4 : 1));
        return zOrder(a.role) - zOrder(b.role);
      });

      ordered.forEach(p => {
        if (p.role === 'drawer_box') return; // Вътрешните кутии не загрозяват фасадата
        if (cab.hideDoorsVisual && p.role === 'door') return; // Визуално скрити вратички за редакция отвътре
        const isPartSel = state.ui.selectedPartKey === p.key;
        (p.boxes || []).forEach(b => {
          const sx = this.w2sX(cabX + b.x);
          const sy = this.w2sY(cabBaseY + b.y + b.dy);
          const sw = Math.max(2, b.dx * this.zoom);
          const sh = Math.max(2, b.dy * this.zoom);
          const isFront = p.role === 'door' || p.role === 'drawer_front';

          ctx.fillStyle = this._hexAlpha(p.color || '#b88652', isFront ? 0.55 : 0.35);
          ctx.fillRect(sx, sy, sw, sh);
          ctx.strokeStyle = isPartSel ? c.partSelected : (isFront ? p.color : c.wallStroke);
          ctx.lineWidth = isPartSel ? 2 : 1;
          ctx.strokeRect(sx, sy, sw, sh);

          // Символ за посока на отваряне / дръжка
          if (p.role === 'door' && sw > 16 && sh > 16) {
            ctx.save();
            ctx.strokeStyle = c.muted;
            ctx.lineWidth = 0.8;
            ctx.setLineDash([3, 3]);
            ctx.beginPath();
            const aType = b.anim?.type || '';
            if (aType === 'door-left') {
              ctx.moveTo(sx, sy); ctx.lineTo(sx + sw, sy + sh / 2); ctx.lineTo(sx, sy + sh);
            } else if (aType === 'door-right') {
              ctx.moveTo(sx + sw, sy); ctx.lineTo(sx, sy + sh / 2); ctx.lineTo(sx + sw, sy + sh);
            } else if (aType.startsWith('door-lift')) {
              // Европейски CAD символ за вдигаща нагоре клапа (^)
              ctx.moveTo(sx, sy + sh); ctx.lineTo(sx + sw / 2, sy); ctx.lineTo(sx + sw, sy + sh);
            } else if (aType === 'door-slide') {
              const my = sy + sh / 2;
              ctx.moveTo(sx + sw * 0.25, my); ctx.lineTo(sx + sw * 0.75, my);
            }
            ctx.stroke();
            ctx.setLineDash([]);
            // 2D дръжка според избраната ориентация и позиция (верт./хориз., лява/среда/дясна)
            const hOrient = cab.handleOrient || 'auto';
            const hPos = cab.handlePos || 'auto';
            if (hOrient !== 'none' && aType !== 'door-lift-bifold-top' && sw > 18 && sh > 14) {
              const isHoriz = hOrient === 'horizontal' || (hOrient === 'auto' && aType.startsWith('door-lift'));
              ctx.fillStyle = c.text;
              if (isHoriz) {
                const barW = Math.min(sw * 0.45, Math.max(10, sw * 0.3));
                const bx = hPos === 'left' ? (sx + 4) : (hPos === 'right' ? (sx + sw - barW - 4) : (hPos === 'center' || aType.startsWith('door-lift') ? (sx + (sw - barW) / 2) : (aType === 'door-right' ? sx + 4 : sx + sw - barW - 4)));
                const by = (aType.startsWith('door-lift') || cab.type === 'wall') ? (sy + sh - 5) : (sy + 4);
                ctx.fillRect(bx, by, barW, 2.5);
              } else {
                const barH = Math.min(sh * 0.32, Math.max(10, sh * 0.24));
                const bx = hPos === 'left' ? (sx + 4) : (hPos === 'right' ? (sx + sw - 6.5) : (hPos === 'center' ? (sx + sw / 2 - 1.2) : (aType === 'door-right' ? sx + 4 : sx + sw - 6.5)));
                const by = cab.type === 'wall' ? (sy + sh - barH - 5) : (sh > 90 ? (sy + (sh - barH) / 2) : (sy + 5));
                ctx.fillRect(bx, by, 2.5, barH);
              }
            }
            ctx.restore();
          }
          if (p.role === 'drawer_front' && cab.handleOrient !== 'none' && sw > 24 && sh > 12) {
            ctx.fillStyle = c.text;
            const hPos = cab.handlePos || 'auto';
            const barW = sw * 0.3;
            const bx = hPos === 'left' ? (sx + 4) : (hPos === 'right' ? (sx + sw - barW - 4) : (sx + (sw - barW) / 2));
            ctx.fillRect(bx, sy + sh / 2 - 1.5, barW, 3);
          }
        });
      });

      // Крачета
      if (legH > 0 && !cab.hasPlinth) {
        const lx1 = this.w2sX(cabX + 45);
        const lx2 = this.w2sX(cabX + cab.width - 65);
        const ly = this.w2sY(cabBaseY + legH);
        const lh = legH * this.zoom;
        ctx.fillStyle = '#64748b';
        ctx.fillRect(lx1, ly, Math.max(4, 20 * this.zoom), lh);
        ctx.fillRect(lx2, ly, Math.max(4, 20 * this.zoom), lh);
      }

      // Габаритна рамка на шкафа и хит-бокс
      const cx = this.w2sX(cabX);
      const cy = this.w2sY(cabBaseY + totalH);
      const cw = cab.width * this.zoom;
      const ch = totalH * this.zoom;

      ctx.strokeStyle = isSel ? c.selectedStroke : 'rgba(148,163,184,0.35)';
      ctx.lineWidth = isSel ? 2.2 : 1;
      ctx.strokeRect(cx, cy, cw, ch);

      if (cw > 34 && ch > 22) {
        ctx.fillStyle = isSel ? '#fde68a' : c.text;
        ctx.font = '700 10.5px "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(cab.name, cx + cw / 2, cy + 14);
        ctx.fillStyle = c.muted;
        ctx.font = '600 9.5px "Segoe UI", sans-serif';
        ctx.fillText(`${cab.width}×${cab.height}`, cx + cw / 2, cy + 26);
      }

      this.hitBoxes.push({ type: 'cab', cabId: cab.id, rx: cx, ry: cy, rw: cw, rh: ch });

      // Дръжки за преоразмеряване (ширина и височина) за избрания шкаф
      if (isSel) {
        this._drawHandle(ctx, cx + cw, cy + ch / 2, 'resize-w', cab.id, c);
        this._drawHandle(ctx, cx + cw / 2, cy, 'resize-h', cab.id, c);
      }
    });

    // Автоматични коти на стената и шкафовете
    if (state.ui.showDimensions) {
      this._drawDimH(ctx, 0, room.width, room.height, 26, `Стена: ${room.width} мм`, c);
      this._drawDimV(ctx, 0, room.height, 0, 26, `${room.height} мм`, c);
      roomCabs.forEach(cab => {
        const cabX = num(cab.x, 0);
        const yDim = cab.type === 'wall' ? num(cab.mountY ?? cab.y, 1460) + cab.height : 0;
        const off = cab.type === 'wall' ? 14 : -18;
        this._drawDimH(ctx, cabX, cabX + cab.width, yDim, off, `${cab.width}`, c);
      });
    }
  }

  _renderTopView(ctx, state, c) {
    const room = getActiveRoom(state);
    const roomCabs = getRoomCabinets(state, room?.id);
    const rx = this.w2sX(0);
    const ry = this.w2sY(0);
    const rw = room.width * this.zoom;

    // Задна стена (при Z = 0, рисуваме Y_world = Z_cab за интуитивен план: стената горе или долу — тук стената долу на Z=0, шкафовете напред нагоре)
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(rx - 15, ry); ctx.lineTo(rx + rw + 15, ry);
    ctx.stroke();

    roomCabs.forEach(cab => {
      const isSel = cab.id === state.ui.selectedCabId;
      const cabX = num(cab.x, 0);
      const cabZ = num(cab.z, 0);
      const rotDeg = ((num(cab.rotY, 0) % 360) + 360) % 360;
      const swapped = rotDeg === 90 || rotDeg === 270;
      const rawD = num(cab.depth, 560) + (cab.hasWorktop ? num(cab.worktopOverhang, 40) : 0);
      const footW = swapped ? rawD : cab.width;
      const footD = swapped ? cab.width : rawD;
      const sx = this.w2sX(cabX);
      const sy = this.w2sY(cabZ + footD);
      const sw = footW * this.zoom;
      const sh = footD * this.zoom;

      const isWall = cab.type === 'wall';
      ctx.fillStyle = isWall ? 'rgba(56,189,248,0.18)' : 'rgba(245,158,11,0.22)';
      ctx.strokeStyle = isSel ? c.selectedStroke : (isWall ? '#38bdf8' : '#d97706');
      ctx.lineWidth = isSel ? 2.2 : 1.3;
      if (isWall) ctx.setLineDash([6, 3]);
      ctx.fillRect(sx, sy, sw, sh);
      ctx.strokeRect(sx, sy, sw, sh);
      ctx.setLineDash([]);

      if (sw > 36 && sh > 24) {
        ctx.fillStyle = c.text;
        ctx.font = '700 10.5px "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`${cab.name}${rotDeg ? ` (${rotDeg}°)` : ''}`, sx + sw / 2, sy + sh / 2 - 2);
        ctx.fillStyle = c.muted;
        ctx.font = '600 9.5px "Segoe UI", sans-serif';
        ctx.fillText(`Ш:${cab.width} × Д:${cab.depth}`, sx + sw / 2, sy + sh / 2 + 11);
      }

      this.hitBoxes.push({ type: 'cab', cabId: cab.id, rx: sx, ry: sy, rw: sw, rh: sh });
      if (isSel) {
        this._drawHandle(ctx, sx + sw, sy + sh / 2, 'resize-w', cab.id, c);
        this._drawHandle(ctx, sx + sw / 2, sy, 'resize-d', cab.id, c);
      }
    });

    if (state.ui.showDimensions) {
      this._drawDimH(ctx, 0, room.width, 0, -24, `Стена: ${room.width} мм`, c);
    }
  }

  _renderFrontView(ctx, state, c) {
    const cab = state.cabinets.find(x => x.id === state.ui.selectedCabId) || state.cabinets[0];
    if (!cab) {
      this._drawEmptyHint(ctx, c);
      return;
    }

    const parts = buildCabinetParts(cab, state);
    const legH = cab.type === 'wall' || cab.type === 'custom' ? 0 : num(cab.legH, 0);

    // Винаги рисуваме пунктирана габаритна рамка на модула (особено ясно при празен „Свободен чертеж“)
    const gx = this.w2sX(0);
    const gy = this.w2sY(legH + cab.height);
    const gw = cab.width * this.zoom;
    const gh = cab.height * this.zoom;
    ctx.save();
    ctx.strokeStyle = cab.type === 'custom' ? '#c084fc' : 'rgba(148,163,184,0.45)';
    ctx.lineWidth = cab.type === 'custom' ? 1.8 : 1;
    ctx.setLineDash([7, 4]);
    ctx.strokeRect(gx, gy, gw, gh);
    ctx.setLineDash([]);
    if (cab.type === 'custom' && (!cab.freeParts || cab.freeParts.length === 0)) {
      ctx.fillStyle = '#e9d5ff';
      ctx.font = '800 13px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${cab.name} (${cab.width} × ${cab.height} × ${cab.depth} мм) — 0 плоскости`, gx + gw / 2, gy + gh / 2 - 10);
      ctx.fillStyle = c.muted;
      ctx.font = '600 11.5px "Segoe UI", sans-serif';
      ctx.fillText('Натисни „🧱 Изгради кутия (4 пл.)“ горе или влачи с мишката с „📏 Чертай плоскост“', gx + gw / 2, gy + gh / 2 + 12);
    }
    ctx.restore();

    // Рисуваме конструкцията с възможност за клик върху всеки детайл!
    const ordered = [...parts].sort((a, b) => {
      const ord = (r) => r === 'back' ? 0 : (r === 'door' || r === 'drawer_front' ? 2 : 1);
      return ord(a.role) - ord(b.role);
    });

    ordered.forEach(p => {
      if (p.role === 'drawer_box') return;
      if (cab.hideDoorsVisual && p.role === 'door') return; // Скрити вратички за работа по рафтове и закачалки
      const isPartSel = state.ui.selectedPartKey === p.key;
      (p.boxes || []).forEach(b => {
        const sx = this.w2sX(b.x);
        const sy = this.w2sY(b.y + b.dy);
        const sw = Math.max(3, b.dx * this.zoom);
        const sh = Math.max(3, b.dy * this.zoom);
        const isFront = p.role === 'door' || p.role === 'drawer_front';

        ctx.fillStyle = this._hexAlpha(p.color || '#b88652', isFront ? 0.28 : 0.65);
        ctx.fillRect(sx, sy, sw, sh);
        ctx.strokeStyle = isPartSel ? c.partSelected : (isFront ? '#38bdf8' : c.text);
        ctx.lineWidth = isPartSel ? 2.6 : 1.2;
        ctx.strokeRect(sx, sy, sw, sh);

        // Посока на отваряне на вратите и размери на всяка врата
        const aType = b.anim?.type || '';
        if (p.role === 'door' && sw > 24 && sh > 20) {
          ctx.save();
          ctx.strokeStyle = 'rgba(125,211,252,0.55)';
          ctx.lineWidth = 1;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          if (aType === 'door-left') {
            ctx.moveTo(sx, sy); ctx.lineTo(sx + sw, sy + sh / 2); ctx.lineTo(sx, sy + sh);
          } else if (aType === 'door-right') {
            ctx.moveTo(sx + sw, sy); ctx.lineTo(sx, sy + sh / 2); ctx.lineTo(sx + sw, sy + sh);
          } else if (aType.startsWith('door-lift')) {
            ctx.moveTo(sx, sy + sh); ctx.lineTo(sx + sw / 2, sy); ctx.lineTo(sx + sw, sy + sh);
          }
          ctx.stroke();
          ctx.setLineDash([]);
          const hOrient = cab.handleOrient || 'auto';
          const hPos = cab.handlePos || 'auto';
          if (hOrient !== 'none' && aType !== 'door-lift-bifold-top' && sw > 24 && sh > 18) {
            const isHoriz = hOrient === 'horizontal' || (hOrient === 'auto' && aType.startsWith('door-lift'));
            ctx.fillStyle = c.text;
            if (isHoriz) {
              const barW = Math.min(sw * 0.42, Math.max(12, sw * 0.28));
              const bx = hPos === 'left' ? (sx + 5) : (hPos === 'right' ? (sx + sw - barW - 5) : (hPos === 'center' || aType.startsWith('door-lift') ? (sx + (sw - barW) / 2) : (aType === 'door-right' ? sx + 5 : sx + sw - barW - 5)));
              const by = (aType.startsWith('door-lift') || cab.type === 'wall') ? (sy + sh - 6) : (sy + 5);
              ctx.fillRect(bx, by, barW, 3);
            } else {
              const barH = Math.min(sh * 0.3, Math.max(12, sh * 0.22));
              const bx = hPos === 'left' ? (sx + 5) : (hPos === 'right' ? (sx + sw - 8) : (hPos === 'center' ? (sx + sw / 2 - 1.5) : (aType === 'door-right' ? sx + 5 : sx + sw - 8)));
              const by = cab.type === 'wall' ? (sy + sh - barH - 6) : (sy + 6);
              ctx.fillRect(bx, by, 3, barH);
            }
          }
          ctx.restore();
        }

        if (sw > 46 && sh > 24) {
          ctx.fillStyle = isPartSel ? '#7dd3fc' : c.text;
          ctx.font = '700 10.5px "Segoe UI", sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(p.partName, sx + sw / 2, sy + sh / 2 - 2);
          ctx.fillStyle = c.dimText;
          ctx.font = '700 9.5px "Segoe UI", sans-serif';
          const dimLabel = aType.startsWith('door-lift') ? `${p.cutLen}×${p.cutWid}` : `${p.cutWid}×${p.cutLen}`;
          ctx.fillText(`ПДЧ ${dimLabel}`, sx + sw / 2, sy + sh / 2 + 11);
        }

        this.hitBoxes.push({
          type: 'part',
          cabId: cab.id,
          partKey: p.key,
          freePartId: p.freePartId || null,
          rx: sx, ry: sy, rw: sw, rh: sh
        });
      });
    });

    // Лост и закачалки във фронтален 2D изглед (съобразени с отделение и височина)
    const divCnt2d = Math.max(0, Math.floor(num(cab.dividers, 0)));
    const compCnt2d = divCnt2d + 1;
    const innerW2d = Math.max(80, cab.width - 36);
    const compW2d = (innerW2d - divCnt2d * 18) / compCnt2d;

    if (cab.hasRail) {
      const railYmm = num(cab.railY, 0) > 0
        ? Math.max(legH + 80, Math.min(legH + cab.height - 60, legH + num(cab.railY)))
        : (legH + cab.height - 420);
      const railComps = cab.railComp === 'all'
        ? Array.from({ length: compCnt2d }, (_, i) => i)
        : [Math.min(compCnt2d - 1, Math.max(0, Math.floor(num(cab.railComp, 0))))];
      const ry = this.w2sY(railYmm);
      ctx.save();
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 4;
      railComps.forEach(cIdx => {
        const rx1 = this.w2sX(18 + cIdx * (compW2d + 18) + 4);
        const rx2 = this.w2sX(18 + cIdx * (compW2d + 18) + compW2d - 4);
        ctx.beginPath();
        ctx.moveTo(rx1, ry); ctx.lineTo(rx2, ry);
        ctx.stroke();
      });
      ctx.restore();
    }
    const hookCnt = Math.max(0, Math.floor(num(cab.hooks, 0)));
    if (hookCnt > 0) {
      const hookYmm = num(cab.hooksY, 0) > 0
        ? Math.max(legH + 80, Math.min(legH + cab.height - 60, legH + num(cab.hooksY)))
        : (legH + Math.max(220, cab.height - 220));
      const hy = this.w2sY(hookYmm);
      let spanStart = 18;
      let spanW = innerW2d;
      if (cab.hooksComp !== undefined && cab.hooksComp !== 'all' && cab.hooksComp !== '') {
        const hcIdx = Math.min(compCnt2d - 1, Math.max(0, Math.floor(num(cab.hooksComp, 0))));
        spanStart = 18 + hcIdx * (compW2d + 18);
        spanW = compW2d;
      }
      ctx.save();
      ctx.fillStyle = '#e2e8f0';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.2;
      for (let i = 1; i <= hookCnt; i++) {
        const hx = this.w2sX(spanStart + (spanW * i) / (hookCnt + 1));
        ctx.beginPath();
        ctx.arc(hx, hy, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    if (state.ui.showDimensions) {
      const totalH = legH + cab.height + (cab.hasWorktop ? 38 : 0);
      this._drawDimH(ctx, 0, cab.width, totalH, 24, `Ш: ${cab.width} мм`, c);
      this._drawDimV(ctx, legH, legH + cab.height, 0, 26, `Корпус: ${cab.height} мм`, c);
      if (legH > 0) {
        this._drawDimV(ctx, 0, legH, 0, 26, `${legH}`, c);
      }
      this._drawDimV(ctx, 0, totalH, cab.width, -28, `Общо: ${totalH} мм`, c);
    }
  }

  _renderSideView(ctx, state, c) {
    const cab = state.cabinets.find(x => x.id === state.ui.selectedCabId) || state.cabinets[0];
    if (!cab) {
      this._drawEmptyHint(ctx, c);
      return;
    }

    const parts = buildCabinetParts(cab, state);
    const legH = cab.type === 'wall' || cab.type === 'custom' ? 0 : num(cab.legH, 0);

    parts.forEach(p => {
      const isPartSel = state.ui.selectedPartKey === p.key;
      (p.boxes || []).forEach(b => {
        const sx = this.w2sX(b.z);
        const sy = this.w2sY(b.y + b.dy);
        const sw = Math.max(2.5, b.dz * this.zoom);
        const sh = Math.max(2.5, b.dy * this.zoom);

        const alpha = p.role === 'side' ? 0.14 : (p.role === 'back' ? 0.85 : 0.65);
        ctx.fillStyle = this._hexAlpha(p.color || '#b88652', alpha);
        ctx.fillRect(sx, sy, sw, sh);
        ctx.strokeStyle = isPartSel ? c.partSelected : (p.role === 'back' ? '#22c55e' : c.text);
        ctx.lineWidth = isPartSel ? 2.5 : 1;
        ctx.strokeRect(sx, sy, sw, sh);

        this.hitBoxes.push({
          type: 'part',
          cabId: cab.id,
          partKey: p.key,
          freePartId: p.freePartId || null,
          rx: sx, ry: sy, rw: sw, rh: sh
        });
      });
    });

    // Лост и закачалки във фронтален 2D изглед (съобразени с отделение и височина)
    const divCnt2d = Math.max(0, Math.floor(num(cab.dividers, 0)));
    const compCnt2d = divCnt2d + 1;
    const innerW2d = Math.max(80, cab.width - 36);
    const compW2d = (innerW2d - divCnt2d * 18) / compCnt2d;

    if (cab.hasRail) {
      const railYmm = num(cab.railY, 0) > 0
        ? Math.max(legH + 80, Math.min(legH + cab.height - 60, legH + num(cab.railY)))
        : (legH + cab.height - 420);
      const railComps = cab.railComp === 'all'
        ? Array.from({ length: compCnt2d }, (_, i) => i)
        : [Math.min(compCnt2d - 1, Math.max(0, Math.floor(num(cab.railComp, 0))))];
      const ry = this.w2sY(railYmm);
      ctx.save();
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 4;
      railComps.forEach(cIdx => {
        const rx1 = this.w2sX(18 + cIdx * (compW2d + 18) + 4);
        const rx2 = this.w2sX(18 + cIdx * (compW2d + 18) + compW2d - 4);
        ctx.beginPath();
        ctx.moveTo(rx1, ry); ctx.lineTo(rx2, ry);
        ctx.stroke();
      });
      ctx.restore();
    }
    const hookCnt = Math.max(0, Math.floor(num(cab.hooks, 0)));
    if (hookCnt > 0) {
      const hookYmm = num(cab.hooksY, 0) > 0
        ? Math.max(legH + 80, Math.min(legH + cab.height - 60, legH + num(cab.hooksY)))
        : (legH + Math.max(220, cab.height - 220));
      const hy = this.w2sY(hookYmm);
      let spanStart = 18;
      let spanW = innerW2d;
      if (cab.hooksComp !== undefined && cab.hooksComp !== 'all' && cab.hooksComp !== '') {
        const hcIdx = Math.min(compCnt2d - 1, Math.max(0, Math.floor(num(cab.hooksComp, 0))));
        spanStart = 18 + hcIdx * (compW2d + 18);
        spanW = compW2d;
      }
      ctx.save();
      ctx.fillStyle = '#e2e8f0';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.2;
      for (let i = 1; i <= hookCnt; i++) {
        const hx = this.w2sX(spanStart + (spanW * i) / (hookCnt + 1));
        ctx.beginPath();
        ctx.arc(hx, hy, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    if (state.ui.showDimensions) {
      const totalH = legH + cab.height + (cab.hasWorktop ? 38 : 0);
      this._drawDimH(ctx, 0, cab.depth, totalH, 24, `Дълбочина: ${cab.depth} мм`, c);
      this._drawDimV(ctx, 0, totalH, 0, 26, `В: ${totalH} мм`, c);
    }
  }

  _drawHandle(ctx, sx, sy, handleType, cabId, c) {
    const r = 6;
    ctx.save();
    ctx.fillStyle = c.accent;
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    this.hitBoxes.push({ type: 'handle', handle: handleType, cabId, rx: sx - 10, ry: sy - 10, rw: 20, rh: 20 });
  }

  _drawEmptyHint(ctx, c) {
    ctx.fillStyle = c.muted;
    ctx.font = '700 14px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Избери или добави шкаф от левия панел', (this.cssW || 600) / 2, (this.cssH || 360) / 2);
  }

  _hexAlpha(hex, alpha) {
    const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex || '');
    if (!m) return `rgba(184,134,82,${alpha})`;
    return `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${alpha})`;
  }

  _hitTest(sx, sy) {
    // Първо дръжки, после детайли/шкафове отгоре надолу
    for (let i = this.hitBoxes.length - 1; i >= 0; i--) {
      const h = this.hitBoxes[i];
      if (h.type === 'handle' && sx >= h.rx && sx <= h.rx + h.rw && sy >= h.ry && sy <= h.ry + h.rh) return h;
    }
    for (let i = this.hitBoxes.length - 1; i >= 0; i--) {
      const h = this.hitBoxes[i];
      if (sx >= h.rx && sx <= h.rx + h.rw && sy >= h.ry && sy <= h.ry + h.rh) return h;
    }
    return null;
  }

  _snapValueX(rawX, cabWidth, cabId, state) {
    if (!state.ui.snapEnabled) return Math.round(rawX);
    const tol = 28;
    const room = getActiveRoom(state);
    const roomCabs = getRoomCabinets(state, room?.id);
    const targets = [0, room.width - cabWidth];
    roomCabs.forEach(other => {
      if (other.id === cabId) return;
      const ox = num(other.x, 0);
      const ow = num(other.width, 600);
      targets.push(ox + ow);         // Прилепване отдясно на съседен шкаф
      targets.push(ox - cabWidth);   // Прилепване отляво на съседен шкаф
      targets.push(ox);              // Подравняване по ляв ръб
    });
    for (const t of targets) {
      if (Math.abs(rawX - t) <= tol) {
        this.snapGuide = { axis: 'x', value: t === rawX ? t : (t + cabWidth === state.room.width ? state.room.width : t) };
        return Math.round(t);
      }
    }
    this.snapGuide = null;
    return Math.round(rawX / 10) * 10;
  }

  _bindEvents() {
    const getPos = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space') this._spaceDown = true;
      if (e.code === 'Escape' && this.store.state.ui.drawTool !== 'select') {
        this.drawPreview = null;
        this.dragState = null;
        this.store.mutate(st => { st.ui.drawTool = 'select'; }, { recordHistory: false });
      }
    });
    window.addEventListener('keyup', (e) => { if (e.code === 'Space') this._spaceDown = false; });

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const pos = getPos(e);
      const factor = e.deltaY < 0 ? 1.14 : 0.88;
      this._zoomAt(pos.x, pos.y, factor);
    }, { passive: false });

    this.canvas.addEventListener('pointerdown', (e) => {
      const pos = getPos(e);
      const state = this.store.state;

      // Pan с десен/среден бутон или Space
      if (e.button === 1 || e.button === 2 || this._spaceDown) {
        this.dragState = { mode: 'pan', startX: pos.x, startY: pos.y, origPanX: this.panX, origPanY: this.panY };
        this.canvas.setPointerCapture(e.pointerId);
        return;
      }

      // Интерактивни инструменти за чертане с мишката!
      const tool = state.ui.drawTool || 'select';
      if (tool === 'draw-cab' || tool === 'draw-board') {
        const snap10 = (v) => Math.max(0, Math.round(v / 10) * 10);
        const wx = snap10(this.s2wX(pos.x));
        const wy = snap10(this.s2wY(pos.y));
        const kind = tool === 'draw-cab' ? 'cab' : 'board';
        this.drawPreview = { kind, x1: wx, y1: wy, x2: wx, y2: wy };
        this.dragState = { mode: 'draw', kind };
        this.canvas.setPointerCapture(e.pointerId);
        this.render();
        return;
      }

      const hit = this._hitTest(pos.x, pos.y);
      if (!hit) {
        this.dragState = { mode: 'pan', startX: pos.x, startY: pos.y, origPanX: this.panX, origPanY: this.panY };
        this.canvas.setPointerCapture(e.pointerId);
        return;
      }

      if (hit.type === 'handle') {
        const cab = state.cabinets.find(c => c.id === hit.cabId);
        if (!cab) return;
        this.store.pushHistory();
        this.dragState = {
          mode: hit.handle,
          cabId: cab.id,
          startWx: this.s2wX(pos.x),
          startWy: this.s2wY(pos.y),
          origW: cab.width,
          origH: cab.height,
          origD: cab.depth
        };
        this.canvas.setPointerCapture(e.pointerId);
        return;
      }

      if (hit.type === 'obs') {
        const obs = (state.room.obstacles || []).find(o => o.id === hit.obsId);
        if (!obs) return;
        this.dragState = {
          mode: 'move-obs',
          obsId: obs.id,
          historyPushed: false,
          startWx: this.s2wX(pos.x),
          startWy: this.s2wY(pos.y),
          origX: num(obs.x, 0),
          origY: num(obs.y, 0)
        };
        this.canvas.setPointerCapture(e.pointerId);
        return;
      }

      if (hit.type === 'cab') {
        const cab = state.cabinets.find(c => c.id === hit.cabId);
        if (!cab) return;
        if (state.ui.selectedCabId !== cab.id) {
          this.store.mutate(s => {
            s.ui.selectedCabId = cab.id;
            s.ui.selectedPartKey = null;
          }, { recordHistory: false, scope: 'ui' });
        }
        this.dragState = {
          mode: 'move-cab',
          cabId: cab.id,
          historyPushed: false,
          startWx: this.s2wX(pos.x),
          startWy: this.s2wY(pos.y),
          origX: num(cab.x, 0),
          origY: cab.type === 'wall' ? num(cab.mountY ?? cab.y, 1460) : num(cab.y, 0),
          origZ: num(cab.z, 0)
        };
        this.canvas.setPointerCapture(e.pointerId);
        return;
      }

      if (hit.type === 'part') {
        this.store.mutate(s => {
          s.ui.selectedCabId = hit.cabId;
          s.ui.selectedPartKey = hit.partKey;
        }, { recordHistory: false, scope: 'ui' });

        // Ако е свободен детайл в режим „Свободен чертеж“ — позволяваме влачене!
        if (hit.freePartId) {
          const cab = state.cabinets.find(c => c.id === hit.cabId);
          const fp = cab?.freeParts?.find(f => f.id === hit.freePartId);
          if (fp) {
            this.dragState = {
              mode: 'move-fp',
              cabId: cab.id,
              fpId: fp.id,
              historyPushed: false,
              startWx: this.s2wX(pos.x),
              startWy: this.s2wY(pos.y),
              origX: num(fp.x, 0),
              origY: num(fp.y, 0),
              origZ: num(fp.z, 0)
            };
            this.canvas.setPointerCapture(e.pointerId);
          }
        }
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const pos = getPos(e);
      const state = this.store.state;

      if (!this.dragState) {
        const tool = state.ui.drawTool || 'select';
        if (tool === 'draw-cab' || tool === 'draw-board') {
          this.canvas.style.cursor = 'crosshair';
          return;
        }
        const hit = this._hitTest(pos.x, pos.y);
        if (tool === 'move') {
          this.canvas.style.cursor = hit ? 'grab' : 'move';
          return;
        }
        if (hit?.type === 'handle') {
          this.canvas.style.cursor = hit.handle === 'resize-w' ? 'ew-resize' : 'ns-resize';
        } else if (hit?.type === 'cab' || hit?.type === 'obs' || hit?.freePartId) {
          this.canvas.style.cursor = 'grab';
        } else if (hit?.type === 'part') {
          this.canvas.style.cursor = 'pointer';
        } else {
          this.canvas.style.cursor = 'default';
        }
        return;
      }

      const d = this.dragState;
      if (d.mode === 'move-cab' || d.mode === 'move-fp' || d.mode === 'move-obs') {
        this.canvas.style.cursor = 'grabbing';
      }
      if (d.mode === 'draw' && this.drawPreview) {
        const snap10 = (v) => Math.max(0, Math.round(v / 10) * 10);
        this.drawPreview.x2 = snap10(this.s2wX(pos.x));
        this.drawPreview.y2 = snap10(this.s2wY(pos.y));
        const wMm = Math.abs(this.drawPreview.x2 - this.drawPreview.x1);
        const hMm = Math.abs(this.drawPreview.y2 - this.drawPreview.y1);
        this.render();
        this.onStatusChange(d.kind === 'cab' ? `✏️ Шкаф: ${wMm} × ${hMm} мм` : `📏 Плоскост: ${Math.max(wMm, hMm)} мм`);
        return;
      }
      if (d.mode === 'pan') {
        this.panX = d.origPanX + (pos.x - d.startX);
        this.panY = d.origPanY + (pos.y - d.startY);
        this.autoFitNeeded = false;
        this.render();
        return;
      }

      const wx = this.s2wX(pos.x);
      const wy = this.s2wY(pos.y);
      const dx = wx - d.startWx;
      const dy = wy - d.startWy;

      if (d.mode === 'move-obs') {
        const obs = (state.room.obstacles || []).find(o => o.id === d.obsId);
        if (!obs) return;
        if (!d.historyPushed && (Math.abs(dx) > 4 || Math.abs(dy) > 4)) {
          this.store.pushHistory();
          d.historyPushed = true;
        }
        if (!d.historyPushed) return;
        obs.x = Math.max(0, Math.round((d.origX + dx) / 10) * 10);
        obs.y = Math.max(0, Math.round((d.origY + dy) / 10) * 10);
        this.render();
        this.store.emit('scene');
        this.onStatusChange(`✋ ${obs.name}: X=${obs.x} мм, Y=${obs.y} мм`);
        return;
      }

      const cab = state.cabinets.find(c => c.id === d.cabId);
      if (!cab) return;

      if (d.mode === 'move-cab') {
        if (!d.historyPushed && (Math.abs(dx) > 4 || Math.abs(dy) > 4)) {
          this.store.pushHistory();
          d.historyPushed = true;
        }
        if (!d.historyPushed) return;
        const view = state.ui.view2d;
        cab.x = Math.max(0, this._snapValueX(d.origX + dx, cab.width, cab.id, state));
        if (view === 'wall') {
          const rawY = d.origY + dy;
          if (cab.type === 'wall') {
            cab.mountY = Math.max(0, Math.min(state.room.height - cab.height, Math.round(rawY / 10) * 10));
            cab.y = cab.mountY;
          } else {
            // С ръчичката можеш да местиш шкафа и по Y (напр. да го качиш над друг шкаф), а близо до пода залепя точно на Y = 0!
            const snappedY = Math.abs(rawY) <= 35 ? 0 : Math.max(0, Math.min(state.room.height - cab.height, Math.round(rawY / 10) * 10));
            cab.y = snappedY;
          }
        } else if (view === 'top') {
          cab.z = Math.max(0, Math.round((d.origZ + dy) / 10) * 10);
        }
        this.render();
        this.store.emit('scene');
        const yShow = cab.type === 'wall' ? cab.mountY : num(cab.y, 0);
        this.onStatusChange(`✋ ${cab.name}: X=${cab.x} мм, Y=${yShow} мм${view === 'top' ? `, Z=${cab.z} мм` : ''}`);
      } else if (d.mode === 'resize-w') {
        cab.width = Math.max(150, Math.min(3600, Math.round((d.origW + dx) / 10) * 10));
        this.render();
        this.store.emit('scene');
        this.onStatusChange(`${cab.name}: Ширина = ${cab.width} мм`);
      } else if (d.mode === 'resize-h') {
        cab.height = Math.max(150, Math.min(state.room.height, Math.round((d.origH + dy) / 10) * 10));
        this.render();
        this.store.emit('scene');
        this.onStatusChange(`${cab.name}: Височина = ${cab.height} мм`);
      } else if (d.mode === 'resize-d') {
        cab.depth = Math.max(150, Math.min(1200, Math.round((d.origD + dy) / 10) * 10));
        this.render();
        this.store.emit('scene');
        this.onStatusChange(`${cab.name}: Дълбочина = ${cab.depth} мм`);
      } else if (d.mode === 'move-fp') {
        const fp = cab.freeParts?.find(f => f.id === d.fpId);
        if (!fp) return;
        if (!d.historyPushed && (Math.abs(dx) > 4 || Math.abs(dy) > 4)) {
          this.store.pushHistory();
          d.historyPushed = true;
        }
        if (!d.historyPushed) return;
        if (state.ui.view2d === 'side') {
          fp.z = Math.max(0, Math.round((d.origZ + dx) / 5) * 5);
          fp.y = Math.max(0, Math.round((d.origY + dy) / 5) * 5);
        } else {
          let nx = Math.max(0, Math.round((d.origX + dx) / 5) * 5);
          let ny = Math.max(0, Math.round((d.origY + dy) / 5) * 5);
          // Магнитно прилепване (Snap) към другите плоскости в същия модул, за да не се застъпват!
          if (state.ui.snapEnabled) {
            const myW = fp.orientation === 'vertical-z' ? 18 : num(fp.len, 500);
            const myH = fp.orientation === 'horizontal' ? 18 : num(fp.len, 500);
            const tol = 18;
            for (const other of (cab.freeParts || [])) {
              if (other.id === fp.id) continue;
              const ow = other.orientation === 'vertical-z' ? 18 : num(other.len, 500);
              const oh = other.orientation === 'horizontal' ? 18 : num(other.len, 500);
              const xTargets = [other.x, other.x + ow, other.x - myW];
              const yTargets = [other.y, other.y + oh, other.y - myH];
              for (const tx of xTargets) { if (Math.abs(nx - tx) <= tol) { nx = Math.max(0, tx); break; } }
              for (const ty of yTargets) { if (Math.abs(ny - ty) <= tol) { ny = Math.max(0, ty); break; } }
            }
          }
          fp.x = nx;
          fp.y = ny;
        }
        this.render();
        this.store.emit('scene');
        this.onStatusChange(`✋ ${fp.name}: X=${fp.x}, Y=${fp.y}, Z=${fp.z} мм`);
      }
    });

    const finishDrag = () => {
      if (!this.dragState) return;
      if (this.dragState.mode === 'draw' && this.drawPreview) {
        const prev = this.drawPreview;
        this.drawPreview = null;
        this.dragState = null;
        this._commitDrawnShape(prev);
        return;
      }
      const wasEdit = this.dragState.mode !== 'pan' && (this.dragState.historyPushed !== false);
      this.dragState = null;
      this.snapGuide = null;
      this.render();
      if (wasEdit) {
        this.store.scheduleSave();
        this.store.emit('all');
      }
    };

    this.canvas.addEventListener('pointerup', finishDrag);
    this.canvas.addEventListener('pointercancel', finishDrag);
  }

  _commitDrawnShape(p) {
    const xMin = Math.max(0, Math.round(Math.min(p.x1, p.x2)));
    const xMax = Math.max(0, Math.round(Math.max(p.x1, p.x2)));
    const yMin = Math.max(0, Math.round(Math.min(p.y1, p.y2)));
    const yMax = Math.max(0, Math.round(Math.max(p.y1, p.y2)));
    const wMm = xMax - xMin;
    const hMm = yMax - yMin;

    if (p.kind === 'cab') {
      if (wMm < 120 || hMm < 120) {
        this.render();
        this.onStatusChange('Влачи по-голям правоъгълник (поне 120×120 мм)');
        return;
      }
      const state = this.store.state;
      const isWall = state.ui.view2d === 'wall' && yMin >= 950;
      const isTall = !isWall && hMm >= 1650;
      const legH = isWall ? 0 : 100;
      const bodyH = isWall ? hMm : Math.max(150, hMm - legH);
      const doors = wMm >= 650 ? 2 : 1;
      const n = state.cabinets.length + 1;

      const activeRoom = getActiveRoom(state);
      const newCab = {
        id: uid('cab'),
        roomId: activeRoom?.id || state.rooms?.[0]?.id,
        name: isWall ? `Горен шкаф #${n}` : (isTall ? `Висок шкаф #${n}` : `Долен шкаф #${n}`),
        type: isWall ? 'wall' : (isTall ? 'tall' : 'base'),
        x: xMin,
        y: isWall ? yMin : 0,
        mountY: isWall ? yMin : 0,
        z: state.ui.view2d === 'top' ? yMin : 0,
        rotY: 0,
        width: wMm,
        height: state.ui.view2d === 'top' ? 720 : bodyH,
        depth: state.ui.view2d === 'top' ? Math.max(200, hMm) : (isWall ? 320 : 560),
        legH,
        hasPlinth: !isWall,
        hasWorktop: !isWall && !isTall,
        worktopOverhang: !isWall && !isTall ? 40 : 0,
        topConstruction: !isWall && !isTall ? 'stretchers' : 'full',
        shelves: isTall ? 4 : (isWall ? 2 : 1),
        dividers: wMm >= 1100 ? 1 : 0,
        doors,
        doorOpenType: 'hinged',
        drawers: 0,
        drawerBoxType: 'pdch',
        hasBack: true,
        hasRail: false,
        cabQty: 1,
        bodyMatId: state.settings.defaultBodyMatId,
        frontMatId: state.settings.defaultFrontMatId,
        backMatId: state.settings.defaultBackMatId,
        worktopMatId: state.settings.defaultWorktopMatId,
        freeParts: []
      };

      this.store.mutate(st => {
        st.cabinets.push(newCab);
        st.ui.selectedCabId = newCab.id;
        st.ui.selectedPartKey = null;
      });
      this.onStatusChange(`+ Начертан ${newCab.name} (${newCab.width}×${newCab.height} мм)`);
      return;
    }

    if (p.kind === 'board') {
      const lengthMm = Math.max(wMm, hMm);
      if (lengthMm < 40) {
        this.render();
        this.onStatusChange('Влачи линия поне 40 мм за плоскост');
        return;
      }
      const horiz = wMm >= hMm;
      const thick = 18;
      this.store.mutate(st => {
        let cab = st.cabinets.find(c => c.id === st.ui.selectedCabId && c.type === 'custom');
        if (!cab) {
          cab = st.cabinets.find(c => c.type === 'custom');
        }
        if (!cab) {
          const activeRoom = getActiveRoom(st);
          cab = {
            id: uid('cab'),
            roomId: activeRoom?.id || st.rooms?.[0]?.id,
            name: `Свободен чертеж #${st.cabinets.length + 1}`,
            type: 'custom',
            x: 0, y: 0, z: 0, rotY: 0,
            width: Math.max(800, xMax), height: Math.max(800, yMax), depth: 500,
            legH: 0, mountY: 0, hasPlinth: false, hasWorktop: false, worktopOverhang: 0,
            topConstruction: 'full', shelves: 0, dividers: 0, doors: 0,
            doorOpenType: 'hinged', drawers: 0, drawerBoxType: 'pdch',
            hasBack: false, hasRail: false, cabQty: 1,
            bodyMatId: st.settings.defaultBodyMatId,
            frontMatId: st.settings.defaultFrontMatId,
            backMatId: st.settings.defaultBackMatId,
            worktopMatId: st.settings.defaultWorktopMatId,
            freeParts: []
          };
          st.cabinets.push(cab);
        }
        cab.freeParts = cab.freeParts || [];
        const fpId = uid('fp');
        const fpX = horiz ? xMin : Math.max(0, Math.round(p.x1 - thick / 2));
        const fpY = horiz ? Math.max(0, Math.round(p.y1 - thick / 2)) : yMin;
        cab.freeParts.push({
          id: fpId,
          name: horiz ? `Рафт / Хоризонтал #${cab.freeParts.length + 1}` : `Страница / Вертикал #${cab.freeParts.length + 1}`,
          matId: cab.bodyMatId || st.settings.defaultBodyMatId,
          orientation: horiz ? 'horizontal' : 'vertical-z',
          x: fpX,
          y: fpY,
          z: 0,
          len: lengthMm,
          wid: cab.depth || 500,
          qty: 1
        });
        cab.width = Math.max(cab.width, fpX + (horiz ? lengthMm : thick));
        cab.height = Math.max(cab.height, fpY + (horiz ? thick : lengthMm));
        st.ui.selectedCabId = cab.id;
        st.ui.selectedPartKey = `${cab.id}_fp_${fpId}`;
      });
      this.onStatusChange(`+ Начертана плоскост ${lengthMm} мм`);
    }
  }

  destroy() {
    if (this._ro) this._ro.disconnect();
  }
}
