/**
 * FixCut Studio v4.0 — Модулен CAD UI контролер
 * Управлява табовете, левия панел (библиотека + дърво), десния Инспектор,
 * таблицата Детайли и Кант, Разкроя и Обков/Оферта (€).
 */

import { CABINET_TEMPLATES } from '../core/templates.js';
import { SHEET_PRESETS, STANDARD_THICKNESSES, categoryLabel } from '../core/materials.js';
import { buildAllProjectParts, computeDoorSpecs, computeRoomWorktopAndBacksplash, applyRoomFrontAlignment, normalizePartHandlePos, getFrontOverride, getCabinetFrontDescriptors } from '../core/geometry.js';
import { validateProject } from '../core/validator.js';
import { runProjectNesting, renderSheetSvg } from '../nesting/guillotine.js';
import { generateAutoHardware, calculatePricing } from '../pricing/pricing.js';
import {
  exportCutlistCsv,
  exportCncDxf,
  exportProjectJson,
  copyClientQuoteViber,
  exportClientPdf,
  exportProductionPdf,
  exportLabelsPdf,
  exportDrillingPdf,
  exportMaterialsOrderPdf,
  exportSingleMaterialPdf
} from '../export/exporters.js';
import {
  MATERIALS_CLAUSES,
  buildContractHtml,
  buildAnnexHtml,
  buildProtocolHtml,
  printLegalDocument
} from '../legal/legal.js';
import {
  DEFAULT_GEMINI_MODEL,
  DEFAULT_FAST_MODEL,
  DEFAULT_GEMINI_MODELS,
  isKitchenLayout,
  isAllowedGeminiModel,
  pickHighAccuracyModel,
  isFastLiteModel,
  loadAiSettings,
  saveAiSettings,
  fetchAvailableGeminiModels,
  buildAiKitchenPrompt,
  parseAndFitAiKitchen,
  generateKitchenViaGeminiApi,
  sanitizeActiveRoomKitchen,
  reviewAndFixKitchenWithAi,
  alignRoomSymmetry
} from '../ai/kitchenAi.js';
import {
  DESIGN_PALETTES,
  applyDesignPaletteToRoom,
  generateAiDesignIdeas
} from '../core/designStudio.js';
import { uid, num, fmtEur, escHtml, getActiveRoom, getRoomCabinets, createDefaultRoomExtras } from '../core/store.js';

export class StudioUI {
  constructor(store, cad2d, cad3d) {
    this.store = store;
    this.cad2d = cad2d;
    this.cad3d = cad3d;
    this.inspTab = 'cabinet'; // 'cabinet' | 'part' | 'room' | 'engineering'
    this.leftTab = 'tree';    // 'tree' | 'templates'
    this.cache = { parts: [], nesting: null, pricing: null };
    this._toastTimer = null;
    this._aiPhotoDataUrl = null;
    this._frontCheckedMap = new Map(); // cabId -> Set<frontKey> (мулти-избор с чекбоксове)
    this._bindGlobalControls();
    this._bindDelegatedEvents();
  }

  toast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => el.classList.remove('show'), 2300);
  }

  recompute() {
    const state = this.store.state;
    getActiveRoom(state);
    if (state.hardwareAutoSync) {
      state.hardware = generateAutoHardware(state);
    }
    const allParts = buildAllProjectParts(state, 'all');
    const roomFilter = state.ui.roomFilterId || 'all';
    const nestParts = roomFilter !== 'all' ? buildAllProjectParts(state, roomFilter) : allParts;
    const allNesting = runProjectNesting(allParts, state);
    const nesting = roomFilter !== 'all' ? runProjectNesting(nestParts, state) : allNesting;
    const pricing = calculatePricing(allParts, allNesting, state);
    const validation = validateProject(state, allParts, allNesting);
    this.cache = { parts: allParts, nestParts, nesting, allNesting, pricing, validation };
  }

  render(scope = 'all') {
    const state = this.store.state;
    document.body.classList.toggle('theme-light', state.ui.theme === 'light');

    if (scope === 'scene') {
      // Бърз ъпдейт само на сцените по време на влачене в 2D
      this.cad3d.rebuild(state);
      return;
    }

    this.recompute();
    this._renderTopbar();

    const activeTab = state.ui.activeTab || 'design';
    document.querySelectorAll('.main-tab').forEach(b => {
      b.classList.toggle('active', b.dataset.tab === activeTab);
    });
    ['design', 'parts', 'nesting', 'quote', 'legal'].forEach(t => {
      const sec = document.getElementById('tab-' + t);
      if (sec) sec.style.display = t === activeTab ? '' : 'none';
    });

    const roomsBar = document.getElementById('rooms-bar');
    if (roomsBar) {
      roomsBar.style.display = activeTab === 'design' ? 'flex' : 'none';
      if (activeTab === 'design') this._renderRoomsBar();
    }

    if (activeTab === 'design') {
      this._renderDesignChrome();
      this.cad2d.render();
      this.cad3d.rebuild(state);
      this._renderLeftPanel();
      this._renderInspector();
    } else if (activeTab === 'parts') {
      this._renderPartsTab();
    } else if (activeTab === 'nesting') {
      this._renderNestingTab();
    } else if (activeTab === 'quote') {
      this._renderQuoteTab();
    } else if (activeTab === 'legal') {
      this._renderLegalTab();
    }
  }

  _renderTopbar() {
    const state = this.store.state;
    const titleEl = document.getElementById('top-project-name');
    if (titleEl && document.activeElement !== titleEl) {
      titleEl.value = state.meta.projectName || '';
    }
    const btnUndo = document.getElementById('btn-undo');
    const btnRedo = document.getElementById('btn-redo');
    if (btnUndo) btnUndo.disabled = !this.store.canUndo();
    if (btnRedo) btnRedo.disabled = !this.store.canRedo();

    const { allNesting, pricing, validation } = this.cache;
    const valBtn = document.getElementById('btn-validator-status');
    if (valBtn && validation) {
      if (validation.errors > 0) {
        valBtn.className = 'btn btn-xs btn-red btn-blink-err';
        valBtn.textContent = `🚨 ${validation.errors} ГРЕШКИ${validation.warnings ? ` • ${validation.warnings} препор.` : ''}`;
      } else if (validation.warnings > 0) {
        valBtn.className = 'btn btn-xs btn-gold btn-blink-warn';
        valBtn.textContent = `⚠️ ${validation.warnings} препоръки`;
      } else {
        valBtn.className = 'btn btn-xs btn-green';
        valBtn.textContent = '✅ 0 грешки';
      }
    }

    const kpi = document.getElementById('topbar-kpi');
    if (kpi && allNesting && pricing) {
      const roomCnt = (state.rooms || []).length;
      kpi.innerHTML = `
        ${roomCnt > 1 ? `<span>Стаи: <strong>${roomCnt}</strong></span>` : ''}
        <span>Модули: <strong>${state.cabinets.length}</strong></span>
        <span>Листове: <strong>${allNesting.totalSheets}</strong></span>
        <span>Използваемост: <strong>${allNesting.overallUtilPct}%</strong></span>
        <span>Оферта: <span class="price-hl">${fmtEur(pricing.clientTotal)}</span></span>
      `;
    }
  }

  _renderRoomsBar() {
    const state = this.store.state;
    const bar = document.getElementById('rooms-bar');
    if (!bar) return;
    const activeRoom = getActiveRoom(state);
    const rooms = state.rooms || [activeRoom];

    bar.innerHTML = `
      <span style="font-size:10.5px;font-weight:700;color:var(--muted);margin-right:2px;">Стая:</span>
      ${rooms.map(r => {
        const cnt = state.cabinets.filter(c => c.roomId === r.id).length;
        const isAct = r.id === activeRoom.id;
        return `
          <span class="room-pill ${isAct ? 'active' : ''}" data-select-room="${r.id}">
            ${escHtml(r.name)} <span style="opacity:0.7;font-size:10px;">${r.width}×${r.height} · ${cnt}</span>
            ${rooms.length > 1 ? `<button class="icon-mini-btn del" style="width:16px;height:16px;font-size:10px;margin-left:1px;" data-del-room="${r.id}" title="Изтрий стаята">✕</button>` : ''}
          </span>
        `;
      }).join('')}
      <button class="btn btn-xs" id="btn-open-add-room" style="border-radius:99px;padding:2px 8px;">+ Нова стая</button>
    `;
  }

  _renderDesignChrome() {
    const state = this.store.state;
    const stage = document.getElementById('viewport-stage');
    if (stage) {
      stage.classList.remove('mode-split', 'mode-2d', 'mode-3d');
      stage.classList.add('mode-' + (state.ui.sceneMode || 'split'));
    }
    document.querySelectorAll('[data-drawtool]').forEach(b => {
      b.classList.toggle('active', b.dataset.drawtool === (state.ui.drawTool || 'select'));
    });
    document.querySelectorAll('[data-scenemode]').forEach(b => {
      b.classList.toggle('active', b.dataset.scenemode === (state.ui.sceneMode || 'split'));
    });
    document.querySelectorAll('[data-view2d]').forEach(b => {
      b.classList.toggle('active', b.dataset.view2d === (state.ui.view2d || 'wall'));
    });
    document.getElementById('btn-toggle-snap')?.classList.toggle('active', !!state.ui.snapEnabled);
    document.getElementById('btn-toggle-dims')?.classList.toggle('active', !!state.ui.showDimensions);
    document.getElementById('btn-toggle-xray')?.classList.toggle('active', !!state.ui.xray);

    // Активен бутон за бърз преглед Закрит / Полуоткрит / Открит кант + Вертикални / Хоризонтални врати + Скрий/Покажи вратичките
    const activeCabForEdge = state.cabinets.find(c => c.id === state.ui.selectedCabId);
    const curStyle = activeCabForEdge?.doorStyle || state.settings.doorStyle || 'overlay';
    document.querySelectorAll('[data-quick-doorstyle]').forEach(b => {
      b.classList.toggle('active', b.dataset.quickDoorstyle === curStyle);
    });
    const curOrient = activeCabForEdge?.doorOpenType === 'lift' ? 'horizontal' : (activeCabForEdge?.doorOpenType === 'sliding' ? '' : 'vertical');
    document.querySelectorAll('[data-quick-doororient]').forEach(b => {
      b.classList.toggle('active', !!activeCabForEdge && activeCabForEdge.doors > 0 && b.dataset.quickDoororient === curOrient);
    });
    const hideBtn = document.getElementById('btn-toggle-hide-doors');
    if (hideBtn) {
      const hidden = !!activeCabForEdge?.hideDoorsVisual;
      hideBtn.classList.toggle('active', hidden);
      hideBtn.textContent = hidden ? '👁️ Покажи вратички' : '🙈 Скрий вратички';
    }

    const wtBtn = document.getElementById('btn-open-worktop-modal');
    if (wtBtn) {
      const ar = getActiveRoom(state);
      const hasWt = !!ar?.worktop?.enabled;
      const hasBs = !!ar?.backsplash?.enabled;
      wtBtn.textContent = (hasWt || hasBs) ? `🪵 Плот${hasBs ? ' + Гръб' : ''} ✓` : '🪵 Общ плот и Гръб';
    }

    const slider = document.getElementById('slider-open-doors');
    if (slider) slider.value = String(num(state.ui.openDoorsPct, 0));

    // Контроли за 3D Разглобен изглед (Exploded View) и 3D номерация
    const exSlider = document.getElementById('slider-explode');
    const exPct = Math.round(num(state.ui.explodePct, 0));
    if (exSlider) exSlider.value = String(exPct);
    const exLbl = document.getElementById('lbl-explode-pct');
    if (exLbl) exLbl.textContent = `${exPct}%`;
    const exScope = document.getElementById('sel-explode-scope');
    if (exScope) exScope.value = state.ui.explodeScope || 'all';
    const chkNums = document.getElementById('chk-part-numbers-3d');
    if (chkNums) chkNums.checked = !!state.ui.showPartNumbers3d;

    // Дискретен банер за AI чернова по снимка
    const aiBanner = document.getElementById('ai-draft-banner');
    if (aiBanner) {
      aiBanner.style.display = state.ui.aiDraftBanner ? 'flex' : 'none';
      const txtEl = document.getElementById('ai-draft-banner-text');
      if (txtEl && state.ui.aiDraftModel) {
        txtEl.innerHTML = `🤖 <strong>AI чернова (${escHtml(state.ui.aiDraftModel)})</strong> — проверете точните мм, уреди и бленди преди разкрой.`;
      }
    }

    // Лента за свободен чертеж
    const activeCab = state.cabinets.find(c => c.id === state.ui.selectedCabId);
    const freeBar = document.getElementById('free-draw-bar');
    if (freeBar) {
      freeBar.style.display = activeCab?.type === 'custom' ? 'flex' : 'none';
    }

    // 3D инспекционен HUD за избран детайл
    const hud = document.getElementById('hud-3d-inspect');
    if (hud) {
      const selPart = this.cache.parts.find(p => p.key === state.ui.selectedPartKey);
      if (selPart) {
        const selFront = (activeCab && state.ui.selectedFrontKey)
          ? getCabinetFrontDescriptors(activeCab, state).find(f => f.frontKey === state.ui.selectedFrontKey)
          : null;
        const displayName = selFront ? selFront.label : selPart.partName;
        const e = selPart.edge || {};
        const fmtE = v => v > 0 ? `${v}мм` : '—';
        hud.style.display = 'block';
        hud.innerHTML = `🔍 <strong style="color:var(--accent);">#${selPart.partNo || '?'}</strong> <strong>${escHtml(displayName)}</strong> (${escHtml(selPart.cabName)}) • Готов: ${selPart.finLen}×${selPart.finWid}×${selPart.thickness} мм • Разкрой: ${selPart.cutLen}×${selPart.cutWid} мм • Кант: ${fmtE(e.l1)}/${fmtE(e.l2)}/${fmtE(e.w1)}/${fmtE(e.w2)}`;
      } else {
        hud.style.display = 'none';
      }
    }
  }

  _renderLeftPanel() {
    const state = this.store.state;
    const tplWrap = document.getElementById('left-templates');
    if (tplWrap && !tplWrap.dataset.built) {
      const groups = ['Кухня', 'Спалня и хол', 'Хол и декор', 'Интериор и офис', 'Нестандартни'];
      tplWrap.innerHTML = groups.map(gName => {
        const items = CABINET_TEMPLATES.filter(t => t.group === gName);
        return `
          <div class="tpl-group-title">${gName}</div>
          <div class="tpl-grid">
            ${items.map(t => `
              <button class="tpl-btn" data-add-tpl="${t.key}" title="${escHtml(t.desc)}">
                <span class="t-top">${t.icon} ${escHtml(t.label)}</span>
                <span class="t-sub">${escHtml(t.desc)}</span>
              </button>
            `).join('')}
          </div>
        `;
      }).join('');
      tplWrap.dataset.built = '1';
    }

    const activeRoom = getActiveRoom(state);
    const roomCabs = getRoomCabinets(state, activeRoom?.id);
    const countEl = document.getElementById('tree-count');
    if (countEl) countEl.textContent = `(${roomCabs.length})`;

    // Превключване на левите табове (Шкафове | + Добави шкаф)
    document.querySelectorAll('.left-tab').forEach(b => {
      b.classList.toggle('active', b.dataset.lefttab === this.leftTab);
    });
    const pTree = document.getElementById('left-pane-tree');
    const pTpl = document.getElementById('left-pane-templates');
    if (pTree) pTree.style.display = this.leftTab === 'tree' ? 'block' : 'none';
    if (pTpl) pTpl.style.display = this.leftTab === 'templates' ? 'block' : 'none';

    const tree = document.getElementById('left-tree');
    if (!tree) return;
    if (!roomCabs.length) {
      tree.innerHTML = `<div style="color:var(--muted);font-size:11.5px;padding:14px 8px;text-align:center;">Няма шкафове в „${escHtml(activeRoom?.name || 'стаята')}“.<br/>Натисни <strong>+ Добави шкаф</strong> или <strong>📷 AI Снимка</strong>.</div>`;
      return;
    }

    tree.innerHTML = roomCabs.map((c, idx) => {
      const act = c.id === state.ui.selectedCabId;
      const q = Math.max(1, Math.floor(num(c.cabQty, 1)));
      return `
        <div class="tree-item ${act ? 'active' : ''}" data-select-cab="${c.id}">
          <span class="ti-idx">${idx + 1}</span>
          <div class="ti-info">
            <div class="ti-name">${escHtml(c.name)}${q > 1 ? ` ×${q}` : ''}</div>
            <div class="ti-dims">${c.width}×${c.height}×${c.depth} мм · X:${num(c.x, 0)}</div>
          </div>
          <div class="ti-actions">
            <button class="icon-mini-btn" data-dup-cab="${c.id}" title="Копирай шкафа">⧉</button>
            <button class="icon-mini-btn del" data-del-cab="${c.id}" title="Изтрий шкафа">✕</button>
          </div>
        </div>
      `;
    }).join('');
  }

  _renderInspector() {
    const state = this.store.state;
    // Автоматично избираме първия шкаф в активната стая, ако никой не е избран
    const roomCabs = getRoomCabinets(state);
    if (roomCabs.length && !roomCabs.some(c => c.id === state.ui.selectedCabId)) {
      state.ui.selectedCabId = roomCabs[0].id;
    }
    // Ако избран детайл вече не съществува (напр. изтрит шкаф или сменена стая), чистим избора и връщаме на „Шкаф“.
    // Ако потребителят изрично кликне таб „Детайл“ без избран детайл, оставяме го на списъка с детайли на шкафа!
    if (this.inspTab === 'part' && state.ui.selectedPartKey && !this.cache.parts.some(p => p.key === state.ui.selectedPartKey)) {
      state.ui.selectedPartKey = null;
      if (!state.ui.selectedFrontKey) this.inspTab = 'cabinet';
    }

    document.querySelectorAll('.insp-tab').forEach(b => {
      b.classList.toggle('active', b.dataset.insptab === this.inspTab);
    });
    const body = document.getElementById('inspector-body');
    if (!body) return;

    if (this.inspTab === 'cabinet') {
      body.innerHTML = this._htmlInspectCabinet(state);
    } else if (this.inspTab === 'part') {
      body.innerHTML = this._htmlInspectPart(state);
    } else if (this.inspTab === 'room') {
      body.innerHTML = this._htmlInspectRoom(state);
    } else if (this.inspTab === 'engineering') {
      body.innerHTML = this._htmlInspectEngineering(state);
    }
  }

  _matOptions(materials, selectedId, filterCats = null) {
    return materials
      .filter(m => !filterCats || filterCats.includes(m.category))
      .map(m => `<option value="${m.id}" ${m.id === selectedId ? 'selected' : ''}>${escHtml(m.name)} (${m.thickness}мм)</option>`)
      .join('');
  }

  _htmlInspectCabinet(state) {
    const cab = state.cabinets.find(c => c.id === state.ui.selectedCabId);
    if (!cab) {
      return `<div style="color:var(--muted);padding:16px;text-align:center;">Избери шкаф от сцената или дървото вляво.</div>`;
    }

    const isCustom = cab.type === 'custom';
    const isWall = cab.type === 'wall';
    const isBase = cab.type === 'base' || cab.type === 'corner';
    const dSpec = !isCustom ? computeDoorSpecs(cab, state) : null;
    const activeDoorStyle = cab.doorStyle || state.settings.doorStyle || 'overlay';
    const activeDoorEdge = num(cab.doorEdgeMm ?? 2, 2);
    const activeGapIn = num(cab.doorGapInner ?? state.settings.doorGapInner, 2);
    const activeGapOut = num(cab.doorGapOuter ?? state.settings.doorGapOuter, 2);
    const activeHingesPerDoor = num(cab.hingesPerDoor, 0);

    let freeHtml = '';
    if (isCustom) {
      const fps = cab.freeParts || [];
      freeHtml = `
        <div class="sec-title">✏️ Плоскости в свободния чертеж (${fps.length})</div>
        <div style="display:flex;flex-direction:column;gap:6px;">
          ${fps.map(fp => `
            <div style="background:var(--bg);border:1px solid var(--border);border-radius:7px;padding:7px;">
              <div style="display:flex;justify-content:space-between;gap:5px;margin-bottom:5px;">
                <input type="text" value="${escHtml(fp.name)}" data-fp-id="${fp.id}" data-fp-field="name" style="font-weight:700;" />
                <button class="btn btn-xs btn-red" data-del-fp="${fp.id}">✕</button>
              </div>
              <div class="grid-2" style="margin-bottom:5px;">
                <label class="field">Ориентация
                  <select data-fp-id="${fp.id}" data-fp-field="orientation">
                    <option value="vertical-z" ${fp.orientation === 'vertical-z' ? 'selected' : ''}>Страница / Делител</option>
                    <option value="horizontal" ${fp.orientation === 'horizontal' ? 'selected' : ''}>Рафт / Дъно / Таван</option>
                    <option value="vertical-x" ${fp.orientation === 'vertical-x' ? 'selected' : ''}>Чело / Гръб / Бленда</option>
                  </select>
                </label>
                <label class="field">Материал
                  <select data-fp-id="${fp.id}" data-fp-field="matId">${this._matOptions(state.materials, fp.matId)}</select>
                </label>
              </div>
              <div class="grid-3" style="margin-bottom:5px;">
                <label class="field">Д (мм)<input type="number" min="20" max="4000" value="${fp.len}" data-fp-id="${fp.id}" data-fp-field="len" /></label>
                <label class="field">Ш (мм)<input type="number" min="20" max="2500" value="${fp.wid}" data-fp-id="${fp.id}" data-fp-field="wid" /></label>
                <label class="field">Бр.<input type="number" min="1" max="20" value="${fp.qty || 1}" data-fp-id="${fp.id}" data-fp-field="qty" /></label>
              </div>
              <div class="grid-3">
                <label class="field">X (мм)<input type="number" value="${fp.x}" data-fp-id="${fp.id}" data-fp-field="x" /></label>
                <label class="field">Y (мм)<input type="number" value="${fp.y}" data-fp-id="${fp.id}" data-fp-field="y" /></label>
                <label class="field">Z (мм)<input type="number" value="${fp.z}" data-fp-id="${fp.id}" data-fp-field="z" /></label>
              </div>
            </div>
          `).join('')}
        </div>
      `;
    }

    return `
      <div style="display:flex;gap:5px;margin-bottom:8px;">
        <button class="btn btn-xs" style="flex:1;" data-dup-cab="${cab.id}">⧉ Копирай</button>
        <button class="btn btn-xs" style="flex:1;color:var(--red);" data-del-cab="${cab.id}">🗑️ Изтрий</button>
      </div>

      <details class="insp-acc" open>
        <summary>📐 Основни размери и позиция</summary>
        <div class="acc-body">
          <div class="grid-2" style="margin-bottom:7px;">
            <label class="field">Име
              <input type="text" value="${escHtml(cab.name)}" data-cab-field="name" />
            </label>
            <label class="field">Тип
              <select data-cab-field="type">
                <option value="base" ${cab.type === 'base' ? 'selected' : ''}>Долен шкаф</option>
                <option value="wall" ${cab.type === 'wall' ? 'selected' : ''}>Горен шкаф</option>
                <option value="tall" ${cab.type === 'tall' ? 'selected' : ''}>Колона / Висок</option>
                <option value="corner" ${cab.type === 'corner' ? 'selected' : ''}>Ъглов шкаф</option>
                <option value="wardrobe" ${cab.type === 'wardrobe' ? 'selected' : ''}>Гардероб</option>
                <option value="dresser" ${cab.type === 'dresser' ? 'selected' : ''}>Скрин / ТВ</option>
                <option value="slat_panel" ${cab.type === 'slat_panel' ? 'selected' : ''}>Ламелен панел</option>
                <option value="tv_back_panel" ${cab.type === 'tv_back_panel' ? 'selected' : ''}>ТВ гръб / Пано</option>
                <option value="open_shelf_tower" ${cab.type === 'open_shelf_tower' ? 'selected' : ''}>Отворена етажерка</option>
                <option value="floating_cube" ${cab.type === 'floating_cube' ? 'selected' : ''}>Плаваща кутия</option>
                <option value="glass_vitrine" ${cab.type === 'glass_vitrine' ? 'selected' : ''}>Стъклена витрина</option>
                <option value="door_bridge" ${cab.type === 'door_bridge' ? 'selected' : ''}>Мост над врата</option>
                <option value="vanity_mirror" ${cab.type === 'vanity_mirror' ? 'selected' : ''}>Тоалетно огледало</option>
                <option value="vanity_unit" ${cab.type === 'vanity_unit' ? 'selected' : ''}>Тоалетка</option>
                <option value="desk_unit" ${cab.type === 'desk_unit' ? 'selected' : ''}>Бюро</option>
                <option value="custom" ${cab.type === 'custom' ? 'selected' : ''}>✏️ Свободен чертеж</option>
              </select>
            </label>
          </div>

          <div class="grid-3" style="margin-bottom:7px;">
            <label class="field">Ширина (мм)<input type="number" min="120" max="4000" step="10" value="${cab.width}" data-cab-field="width" /></label>
            <label class="field">Височина (мм)<input type="number" min="120" max="3600" step="10" value="${cab.height}" data-cab-field="height" /></label>
            <label class="field">Дълбочина (мм)<input type="number" min="120" max="1500" step="10" value="${cab.depth}" data-cab-field="depth" /></label>
          </div>

          <div style="display:flex;gap:4px;margin-bottom:7px;">
            <button class="btn btn-xs" style="flex:1;" id="btn-cab-to-ceil">⬆️ До тавана</button>
            <button class="btn btn-xs" style="flex:1;" id="btn-cab-below-ceil">↓ -120 мм</button>
            <button class="btn btn-xs" id="btn-cab-snap-next" title="Прилепи до предишния шкаф">🧲 Прилепи</button>
          </div>

          <div class="grid-3" style="margin-bottom:7px;">
            <label class="field">Поз. X (мм)<input type="number" step="10" value="${num(cab.x, 0)}" data-cab-field="x" /></label>
            <label class="field">${isWall ? 'Монтаж Y (мм)' : 'Поз. Y (мм)'}<input type="number" step="10" value="${isWall ? num(cab.mountY ?? cab.y, 1460) : num(cab.y, 0)}" data-cab-field="${isWall ? 'mountY' : 'y'}" /></label>
            <label class="field">Поз. Z (мм)<input type="number" step="10" value="${num(cab.z, 0)}" data-cab-field="z" /></label>
          </div>

          <div class="grid-2">
            <label class="field">Посока / Завъртане
              <select data-cab-field="rotY">
                <option value="0" ${(cab.facing === 'front' || (!cab.facing && num(cab.rotY, 0) === 0)) ? 'selected' : ''}>0° — Отпред (по стена)</option>
                <option value="90" ${(cab.facing === 'right' || (!cab.facing && num(cab.rotY, 0) === 90)) ? 'selected' : ''}>+90° — Лице надясно / ляво крило</option>
                <option value="270" ${(cab.facing === 'left' || (!cab.facing && num(cab.rotY, 0) === 270)) ? 'selected' : ''}>-90° — Лице наляво / дясно крило</option>
                <option value="180" ${(!cab.facing && num(cab.rotY, 0) === 180) ? 'selected' : ''}>180° — Остров / обратно</option>
              </select>
            </label>
            <label class="field">Бр. еднакви<input type="number" min="1" max="30" value="${cab.cabQty || 1}" data-cab-field="cabQty" /></label>
          </div>
        </div>
      </details>

      ${!isCustom ? `
        <details class="insp-acc">
          <summary>📦 Вътрешно разпределение (рафтове: ${cab.shelves}, чекм.: ${cab.drawers})</summary>
          <div class="acc-body">
            <div style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:7px;">
              <button class="btn btn-xs ${cab.hideDoorsVisual ? 'btn-gold' : ''}" data-cab-action="toggle-hide-doors">
                ${cab.hideDoorsVisual ? '👁️ Покажи врати' : '🙈 Скрий врати'}
              </button>
              <button class="btn btn-xs" data-cab-action="add-shelf">+ Рафт</button>
              <button class="btn btn-xs" data-cab-action="rem-shelf">− Рафт</button>
              <button class="btn btn-xs" data-cab-action="add-hook">🪝 + Закач.</button>
              <button class="btn btn-xs" data-cab-action="rem-hook">🪝 −</button>
              <button class="btn btn-xs ${cab.hasRail ? 'btn-gold' : ''}" data-cab-action="toggle-rail">🧥 Лост</button>
            </div>

            <div class="grid-4" style="margin-bottom:7px;">
              <label class="field">Рафтове<input type="number" min="0" max="18" value="${cab.shelves}" data-cab-field="shelves" /></label>
              <label class="field">Делители<input type="number" min="0" max="8" value="${cab.dividers || 0}" data-cab-field="dividers" /></label>
              <label class="field">Врати<input type="number" min="0" max="12" value="${cab.doors}" data-cab-field="doors" /></label>
              <label class="field">Чекм.<input type="number" min="0" max="10" value="${cab.drawers}" data-cab-field="drawers" /></label>
            </div>

            <div class="grid-2" style="margin-bottom:6px;">
              <label class="field">Закачалки / кукички (бр.)
                <input type="number" min="0" max="20" value="${num(cab.hooks, 0)}" data-cab-field="hooks" />
              </label>
              <div style="display:flex;align-items:flex-end;">
                <label class="chk"><input type="checkbox" ${cab.hasRail ? 'checked' : ''} data-cab-chk="hasRail" />Гардеробен лост</label>
              </div>
            </div>

            ${(() => {
              const compCnt = Math.max(0, Math.floor(num(cab.dividers, 0))) + 1;
              const compOpts = (curVal, allowAll) => {
                let html = allowAll ? `<option value="all" ${curVal === 'all' ? 'selected' : ''}>Всички отделения</option>` : '';
                for (let i = 0; i < compCnt; i++) {
                  const lbl = compCnt === 1 ? 'Цялата ширина' : `Отделение ${i + 1}${i === 0 ? ' (ляво)' : (i === compCnt - 1 ? ' (дясно)' : '')}`;
                  html += `<option value="${i}" ${String(curVal) === String(i) ? 'selected' : ''}>${lbl}</option>`;
                }
                if (!allowAll && compCnt > 1) {
                  html += `<option value="all" ${curVal === 'all' ? 'selected' : ''}>Всички отделения</option>`;
                }
                return html;
              };
              let extra = '';
              if (cab.hasRail) {
                extra += `
                  <div class="grid-2" style="margin-bottom:6px;background:var(--surface);padding:6px;border-radius:7px;border:1px solid var(--border);">
                    <label class="field">🧥 Къде да е лостът?
                      <select data-cab-field="railComp">${compOpts(cab.railComp ?? 0, false)}</select>
                    </label>
                    <label class="field">Височина лост (0=Авто)
                      <input type="number" min="0" max="${cab.height}" step="50" value="${num(cab.railY, 0)}" data-cab-field="railY" placeholder="напр. 1650" />
                    </label>
                  </div>`;
              }
              if (num(cab.hooks, 0) > 0) {
                extra += `
                  <div class="grid-2" style="margin-bottom:6px;background:var(--surface);padding:6px;border-radius:7px;border:1px solid var(--border);">
                    <label class="field">🪝 Къде да са закачалките?
                      <select data-cab-field="hooksComp">${compOpts(cab.hooksComp ?? 'all', true)}</select>
                    </label>
                    <label class="field">Височина (мм, 0=Авто)
                      <input type="number" min="0" max="${cab.height}" step="50" value="${num(cab.hooksY, 0)}" data-cab-field="hooksY" placeholder="напр. 1500" />
                    </label>
                  </div>`;
              }
              return extra;
            })()}
          </div>
        </details>

        <details class="insp-acc">
          <summary>🚪 Вратички, чекмеджета, кант и панти</summary>
          <div class="acc-body">
            <div style="display:flex;flex-direction:column;gap:6px;margin-bottom:7px;">

          <!-- Винаги достъпен 1-клик превключвател: Единичен ↔ Двоен (врати / чекмеджета) + Раздели на 2 -->
          <div style="background:var(--surface);border:1px solid var(--border);border-radius:7px;padding:7px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
              <span style="font-size:10.5px;font-weight:700;color:var(--accent);">⚡ Единичен ↔ Двоен (врати / чекмеджета):</span>
              <button class="btn btn-xs" data-cab-action="split-cabinet" title="Раздели този шкаф на 2 отделни шкафа един до друг">✂️ Раздели на 2</button>
            </div>
            <div class="grid-4" style="margin-bottom:4px;">
              <button class="btn btn-xs btn-toggle-gold ${cab.doors === 1 && cab.drawers === 0 ? 'active' : ''}" data-cab-front="doors:1" title="Единичен шкаф (1 врата)">1 врата</button>
              <button class="btn btn-xs btn-toggle-gold ${cab.doors === 2 && cab.drawers === 0 ? 'active' : ''}" data-cab-front="doors:2" title="Двоен шкаф (2 врати)">2 врати</button>
              <button class="btn btn-xs btn-toggle-gold ${cab.doors === 3 && cab.drawers === 0 ? 'active' : ''}" data-cab-front="doors:3" title="Троен шкаф (3 врати)">3 врати</button>
              <button class="btn btn-xs btn-toggle-gold ${cab.doors === 0 && cab.drawers === 0 ? 'active' : ''}" data-cab-front="doors:0" title="Отворен шкаф без врати и чекмеджета">⬜ Без</button>
            </div>
            <div class="grid-4" style="margin-bottom:5px;">
              <button class="btn btn-xs btn-toggle-gold ${cab.drawers === 1 && cab.doors === 0 ? 'active' : ''}" data-cab-front="drawers:1" title="1 чекмедже">1 чекм.</button>
              <button class="btn btn-xs btn-toggle-gold ${cab.drawers === 2 && cab.doors === 0 ? 'active' : ''}" data-cab-front="drawers:2" title="Двойни (2 дълбоки чекмеджета)">2 чекм.</button>
              <button class="btn btn-xs btn-toggle-gold ${cab.drawers === 3 && cab.doors === 0 ? 'active' : ''}" data-cab-front="drawers:3" title="3 чекмеджета">3 чекм.</button>
              <button class="btn btn-xs btn-toggle-gold ${cab.drawers === 4 && cab.doors === 0 ? 'active' : ''}" data-cab-front="drawers:4" title="4 чекмеджета">4 чекм.</button>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;padding-top:4px;border-top:1px dashed var(--border);">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:3px;font-size:11px;">
                <span style="color:var(--muted);">Врати:</span>
                <div style="display:flex;align-items:center;gap:3px;">
                  <button class="btn btn-xs" data-cab-action="dec-door" title="Намали броя врати с 1">−</button>
                  <strong style="min-width:16px;text-align:center;">${num(cab.doors, 0)}</strong>
                  <button class="btn btn-xs" data-cab-action="inc-door" title="Увеличи броя врати с 1">+</button>
                </div>
              </div>
              <div style="display:flex;align-items:center;justify-content:space-between;gap:3px;font-size:11px;">
                <span style="color:var(--muted);">Чекм.:</span>
                <div style="display:flex;align-items:center;gap:3px;">
                  <button class="btn btn-xs" data-cab-action="dec-drawer" title="Намали броя чекмеджета с 1">−</button>
                  <strong style="min-width:16px;text-align:center;">${num(cab.drawers, 0)}</strong>
                  <button class="btn btn-xs" data-cab-action="inc-drawer" title="Увеличи броя чекмеджета с 1">+</button>
                </div>
              </div>
            </div>
          </div>

          <div>
            <div style="font-size:10.5px;color:var(--muted);margin-bottom:3px;font-weight:700;">Ориентация на вратичките (за този шкаф):</div>
            <div class="grid-2">
              <button class="btn btn-xs btn-toggle-gold ${cab.doorOpenType !== 'lift' && cab.doorOpenType !== 'sliding' ? 'active' : ''}" data-cab-action="set-doors-vertical">║ Вертикални (настрани)</button>
              <button class="btn btn-xs btn-toggle-gold ${cab.doorOpenType === 'lift' ? 'active' : ''}" data-cab-action="set-doors-horizontal">═ Хоризонтални (вдигащи)</button>
            </div>
            <div style="display:flex;gap:4px;margin-top:4px;">
              <button class="btn btn-xs" style="flex:1;" data-bulk-wall-doors="vertical" title="Превключва ВСИЧКИ горни шкафове в активната стая на вертикални врати">⬆️ Всички горни: ║ Верт.</button>
              <button class="btn btn-xs" style="flex:1;" data-bulk-wall-doors="horizontal" title="Превключва ВСИЧКИ горни шкафове в активната стая на хоризонтални (вдигащи) врати">⬆️ Всички горни: ═ Хориз.</button>
            </div>
          </div>

          <label class="field">Материал на вратичките
            <select data-cab-field="doorMaterialType">
              <option value="board" ${cab.doorMaterialType !== 'glass' ? 'selected' : ''}>🪵 ПДЧ / МДФ вратички</option>
              <option value="glass" ${cab.doorMaterialType === 'glass' ? 'selected' : ''}>🪟 Стъклени вратички (4–6 мм стъкло)</option>
            </select>
          </label>

          ${cab.doorMaterialType === 'glass' ? `
            <label class="field">Панти за стъклени вратички
              <select data-cab-field="glassHingeType">
                <option value="clamp" ${(cab.glassHingeType || 'clamp') === 'clamp' ? 'selected' : ''}>Шнаперни / Щипкови (без пробиване → Открит кант)</option>
                <option value="drill26" ${cab.glassHingeType === 'drill26' ? 'selected' : ''}>Скрити с отвор Ø26 мм + капачка (Закрит/Открит)</option>
                <option value="cristallo" ${cab.glassHingeType === 'cristallo' ? 'selected' : ''}>Blum CRISTALLO UV-лепене (без пробиване)</option>
              </select>
            </label>
            <div style="font-size:10.5px;color:var(--blue);background:rgba(56,189,248,0.1);border:1px solid rgba(56,189,248,0.35);border-radius:6px;padding:6px;">
              ℹ️ ${escHtml(dSpec?.glassHinge?.note || '')}
            </div>
          ` : ''}

          <label class="field">Тип кант на вратите (определя вида панти)
            <select data-cab-field="doorStyle" ${cab.doorMaterialType === 'glass' && (cab.glassHingeType || 'clamp') === 'clamp' ? 'disabled' : ''}>
              <option value="overlay" ${(dSpec?.style || activeDoorStyle) === 'overlay' ? 'selected' : ''}>Закрит кант (външни врати${cab.doorMaterialType === 'glass' ? '' : ' → Прави панти'})</option>
              <option value="half_overlay" ${(dSpec?.style || activeDoorStyle) === 'half_overlay' ? 'selected' : ''}>Полуоткрит кант (полувъншни${cab.doorMaterialType === 'glass' ? '' : ' → Полукриви панти'})</option>
              <option value="inset" ${(dSpec?.style || activeDoorStyle) === 'inset' ? 'selected' : ''}>Открит кант (вътрешни врати${cab.doorMaterialType === 'glass' ? ' → Щипкови/Стъкло' : ' → Криви панти'})</option>
            </select>
          </label>
          <div>
            <div style="font-size:10px;color:var(--muted);margin-bottom:3px;font-weight:700;">Приложи за ВСИЧКИ вратички в стаята (1 клик):</div>
            <div class="grid-3">
              <button class="btn btn-xs" data-bulk-doorstyle="overlay" title="Всички шкафове в стаята стават със ЗАКРИТ кант (външни врати + Прави панти)">Всички: Закрит</button>
              <button class="btn btn-xs" data-bulk-doorstyle="half_overlay" title="Всички шкафове в стаята стават с ПОЛУОТКРИТ кант (Полукриви панти)">Всички: Полу.</button>
              <button class="btn btn-xs" data-bulk-doorstyle="inset" title="Всички шкафове в стаята стават с ОТКРИТ кант (вътрешни врати + Криви панти)">Всички: Открит</button>
            </div>
          </div>
          <div class="grid-3">
            <label class="field">${cab.doorMaterialType === 'glass' ? 'Ръб стъкло' : 'Кант врати'}
              ${cab.doorMaterialType === 'glass' ? `
                <input type="text" value="Полиран (0мм)" disabled />
              ` : `
                <select data-cab-field="doorEdgeMm">
                  <option value="2" ${activeDoorEdge === 2 ? 'selected' : ''}>2 мм ABS</option>
                  <option value="1" ${activeDoorEdge === 1 ? 'selected' : ''}>1 мм</option>
                  <option value="0.8" ${activeDoorEdge === 0.8 ? 'selected' : ''}>0.8 мм</option>
                  <option value="0" ${activeDoorEdge === 0 ? 'selected' : ''}>0 мм</option>
                </select>
              `}
            </label>
            <label class="field">Фуга м/у врати
              <input type="number" min="${cab.doorMaterialType === 'glass' ? 2 : 1}" max="8" step="0.5" value="${dSpec ? dSpec.gapIn : activeGapIn}" data-cab-field="doorGapInner" />
            </label>
            <label class="field">Луфт край (мм)
              <input type="number" min="${cab.doorMaterialType === 'glass' ? 2 : 0}" max="8" step="0.5" value="${dSpec ? dSpec.gapOut : activeGapOut}" data-cab-field="doorGapOuter" />
            </label>
          </div>
          <div class="grid-2">
            <label class="field">Отваряне врати
              <select data-cab-field="doorOpenType">
                <option value="hinged" ${cab.doorOpenType !== 'sliding' && cab.doorOpenType !== 'lift' ? 'selected' : ''}>Отваряеми (панти настрани)</option>
                <option value="lift" ${cab.doorOpenType === 'lift' ? 'selected' : ''}>⬆️ Вдигащи нагоре (клапа)</option>
                <option value="sliding" ${cab.doorOpenType === 'sliding' ? 'selected' : ''}>Плъзгащи</option>
              </select>
            </label>
            <label class="field">Панти на 1 врата
              <select data-cab-field="hingesPerDoor" ${cab.doorOpenType === 'sliding' || (cab.doorOpenType === 'lift' && cab.liftMechanism === 'aventos_hk') ? 'disabled' : ''}>
                <option value="0" ${activeHingesPerDoor === 0 ? 'selected' : ''}>Авто (${dSpec?.autoHinges || 2} бр. ${cab.doorOpenType === 'lift' ? 'по ширина' : 'по височина'})</option>
                <option value="2" ${activeHingesPerDoor === 2 ? 'selected' : ''}>2 панти / врата</option>
                <option value="3" ${activeHingesPerDoor === 3 ? 'selected' : ''}>3 панти / врата</option>
                <option value="4" ${activeHingesPerDoor === 4 ? 'selected' : ''}>4 панти / врата</option>
                <option value="5" ${activeHingesPerDoor === 5 ? 'selected' : ''}>5 панти / врата</option>
                <option value="6" ${activeHingesPerDoor === 6 ? 'selected' : ''}>6 панти / врата</option>
              </select>
            </label>
          </div>

          ${cab.doors === 1 && cab.doorOpenType !== 'sliding' && cab.doorOpenType !== 'lift' ? `
            <label class="field">Посока на отваряне (за 1 врата)
              <select data-cab-field="doorHingeSide">
                <option value="auto" ${!cab.doorHingeSide || cab.doorHingeSide === 'auto' ? 'selected' : ''}>Автоматично</option>
                <option value="left" ${cab.doorHingeSide === 'left' ? 'selected' : ''}>Панти отляво (отваря наляво)</option>
                <option value="right" ${cab.doorHingeSide === 'right' ? 'selected' : ''}>Панти отдясно (отваря надясно)</option>
              </select>
            </label>
          ` : ''}

          <div style="background:var(--surface);border:1px solid var(--border);border-radius:7px;padding:7px;">
            <div style="font-size:10.5px;font-weight:700;color:var(--muted);margin-bottom:2px;">🧲 Дръжки (общо за целия шкаф):</div>
            <div style="font-size:9.5px;color:var(--accent);margin-bottom:5px;">За отделна вратичка (напр. само антресол или горна/долна) ползвай „🎯 Индивидуални вратички и дръжки“ по-долу.</div>
            <div class="grid-2" style="margin-bottom:5px;">
              <label class="field">Ориентация
                <select data-cab-field="handleOrient">
                  <option value="auto" ${!cab.handleOrient || cab.handleOrient === 'auto' ? 'selected' : ''}>Авто (стандарт)</option>
                  <option value="vertical" ${cab.handleOrient === 'vertical' ? 'selected' : ''}>║ Вертикални</option>
                  <option value="horizontal" ${cab.handleOrient === 'horizontal' ? 'selected' : ''}>═ Хоризонтални</option>
                  <option value="recessed_pull" ${cab.handleOrient === 'recessed_pull' ? 'selected' : ''}>▯ Вкопани (плъзгащи)</option>
                  <option value="none" ${cab.handleOrient === 'none' ? 'selected' : ''}>🚫 Без (Push / TIP-ON)</option>
                </select>
              </label>
              <label class="field">Позиция (ляво / дясно)
                <select data-cab-field="handlePos" ${cab.handleOrient === 'none' ? 'disabled' : ''}>
                  <option value="auto" ${!cab.handlePos || cab.handlePos === 'auto' ? 'selected' : ''}>Авто (срещу пантата)</option>
                  <option value="left" ${cab.handlePos === 'left' ? 'selected' : ''}>⬅️ Лява дръжка</option>
                  <option value="center" ${cab.handlePos === 'center' ? 'selected' : ''}>↔️ В средата</option>
                  <option value="right" ${cab.handlePos === 'right' ? 'selected' : ''}>➡️ Дясна дръжка</option>
                </select>
              </label>
            </div>
            <div class="grid-2" style="margin-bottom:5px;">
              <label class="field">Цвят дръжка
                <select data-cab-field="handleFinish" ${cab.handleOrient === 'none' ? 'disabled' : ''}>
                  <option value="silver" ${(cab.handleFinish || 'silver') === 'silver' ? 'selected' : ''}>Инокс / Сребро</option>
                  <option value="black" ${cab.handleFinish === 'black' ? 'selected' : ''}>Черно мат</option>
                  <option value="gold" ${cab.handleFinish === 'gold' ? 'selected' : ''}>Злато / Месинг</option>
                  <option value="wood" ${cab.handleFinish === 'wood' ? 'selected' : ''}>Дърво</option>
                </select>
              </label>
              <label class="field">Дължина дръжка
                <select data-cab-field="handleLength" ${cab.handleOrient === 'none' ? 'disabled' : ''}>
                  <option value="standard" ${cab.handleLength !== 'long' ? 'selected' : ''}>Стандартна</option>
                  <option value="long" ${cab.handleLength === 'long' ? 'selected' : ''}>Дълга (гардеробна)</option>
                </select>
              </label>
            </div>
            <div style="font-size:10px;color:var(--muted);margin-bottom:3px;">Приложи за ВСИЧКИ шкафове в стаята:</div>
            <div class="grid-4">
              <button class="btn btn-xs" data-bulk-handles="vertical" title="Всички дръжки вертикални">║ Верт.</button>
              <button class="btn btn-xs" data-bulk-handles="horizontal" title="Всички дръжки хоризонтални">═ Хориз.</button>
              <button class="btn btn-xs" data-bulk-handles="auto" title="Автоматично по тип врата">✨ Авто</button>
              <button class="btn btn-xs" data-bulk-handles="none" title="Без дръжки (Push-to-open)">🚫 Без</button>
            </div>
          </div>

          ${cab.type === 'corner' || num(cab.blindWidth, 0) > 0 ? `
            <div class="grid-2">
              <label class="field">Сляпа бленда (мм)
                <input type="number" min="0" max="900" step="10" value="${num(cab.blindWidth, 500)}" data-cab-field="blindWidth" />
              </label>
              <label class="field">Позиция на блендата
                <select data-cab-field="blindSide">
                  <option value="left" ${cab.blindSide !== 'right' ? 'selected' : ''}>Отляво (врата вдясно)</option>
                  <option value="right" ${cab.blindSide === 'right' ? 'selected' : ''}>Отдясно (врата вляво — Г-ъгъл)</option>
                </select>
              </label>
            </div>
          ` : ''}

          ${cab.doorOpenType === 'sliding' ? `
            <div style="background:var(--surface);border:1px solid var(--border);border-radius:7px;padding:7px;">
              <label class="chk" style="font-weight:700;margin-bottom:5px;">
                <input type="checkbox" ${cab.accentBand?.enabled ? 'checked' : ''} data-accent-band-chk="enabled" />
                🎨 Декоративна лента / H-делител на плъзгащите врати
              </label>
              ${cab.accentBand?.enabled ? `
                <div class="grid-2" style="margin-bottom:5px;">
                  <label class="field">Ориентация
                    <select data-accent-band-field="orientation">
                      <option value="horizontal" ${cab.accentBand.orientation !== 'vertical' ? 'selected' : ''}>Хоризонтална лента</option>
                      <option value="vertical" ${cab.accentBand.orientation === 'vertical' ? 'selected' : ''}>Вертикална лента</option>
                    </select>
                  </label>
                  <label class="field">Височина / ширина (мм)
                    <input type="number" min="100" max="600" step="10" value="${num(cab.accentBand.heightMm, 220)}" data-accent-band-field="heightMm" />
                  </label>
                </div>
                <label class="field">Материал на лентата
                  <select data-accent-band-field="materialId">${this._matOptions(state.materials, cab.accentBand.materialId || cab.bodyMatId, ['pdch', 'mdf', 'glass'])}</select>
                </label>
              ` : ''}
            </div>
          ` : ''}

          ${cab.doorOpenType === 'lift' ? `
            <label class="field">⬆️ Механизъм за вдигане нагоре
              <select data-cab-field="liftMechanism">
                <option value="gas" ${(cab.liftMechanism || 'gas') === 'gas' ? 'selected' : ''}>Газови амортисьори (2 бр./врата + горни панти)</option>
                <option value="aventos_hk" ${cab.liftMechanism === 'aventos_hk' ? 'selected' : ''}>Повдигащ механизъм тип Blum AVENTOS HK (без панти)</option>
                <option value="aventos_hf" ${cab.liftMechanism === 'aventos_hf' ? 'selected' : ''}>Сгъваем механизъм тип Blum AVENTOS HF (2 врати хармоника)</option>
              </select>
            </label>
            <div style="font-size:10.5px;color:var(--accent);background:rgba(245,158,11,0.1);border:1px solid rgba(245,158,11,0.35);border-radius:6px;padding:6px;">
              ⬆️ ${escHtml(dSpec?.liftMech?.note || '')}
            </div>
          ` : ''}
        </div>

        ${dSpec && dSpec.doors > 0 && !dSpec.isSliding ? `
          <div style="background:${dSpec.isGlass ? 'rgba(56,189,248,0.1)' : 'rgba(34,197,94,0.1)'};border:1px solid ${dSpec.isGlass ? 'rgba(56,189,248,0.45)' : 'rgba(34,197,94,0.45)'};border-radius:8px;padding:8px;margin-bottom:8px;font-size:11.5px;line-height:1.45;">
            <div style="font-weight:800;color:${dSpec.isGlass ? 'var(--blue)' : 'var(--green)'};margin-bottom:3px;">📐 Точна сметка (${dSpec.doors} ${dSpec.isLift ? 'вдигащи врати' : 'врати'} • ${dSpec.meta.label})</div>
            ${dSpec.isGlass ? `
              <div>Чисто <strong>Стъкло за стъклар</strong> (полиран ръб): <strong style="color:var(--accent);">${dSpec.cutW} × ${dSpec.cutH} мм</strong></div>
            ` : `
              <div>Чисто <strong>ПДЧ за разкрой</strong>: <strong style="color:var(--accent);">${dSpec.cutW} × ${dSpec.cutH} мм</strong></div>
              <div>Готова врата (с ${dSpec.edgeMm} мм кант): <strong>${dSpec.finW} × ${dSpec.finH} мм</strong></div>
            `}
            <div style="font-size:10.5px;color:var(--text-dim);margin-top:3px;">
              Ширина: ${dSpec.visibleSideEach > 0 ? `2×${dSpec.visibleSideEach} корпус + ` : ''}${dSpec.isLift ? '' : `${dSpec.doors}×`}(${dSpec.cutW}${dSpec.isGlass ? ' стъкло' : ` ПДЧ + ${dSpec.edgeDeductSide * 2} кант`}) + ${dSpec.totalGapsW} фуги = <strong>${dSpec.checkSumW} мм</strong> ✅<br/>
              Височина: ${dSpec.visibleHorizEach > 0 ? `2×${dSpec.visibleHorizEach} корпус + ` : ''}${dSpec.isLift ? `${dSpec.doors}×` : ''}(${dSpec.cutH}${dSpec.isGlass ? ' стъкло' : ` ПДЧ + ${dSpec.edgeDeductSide * 2} кант`}) + ${dSpec.totalGapsH} фуги = <strong>${dSpec.checkSumH} мм</strong> ✅
            </div>
            <div style="margin-top:4px;padding-top:4px;border-top:1px dashed rgba(148,163,184,0.35);">
              ${dSpec.isLift ? `
                <div>⬆️ Механизъм: <strong>${dSpec.liftMech.code === 'gas' ? `${dSpec.doors * 2} бр. газови амортисьори` : (dSpec.liftMech.code === 'aventos_hf' ? `1 к-т AVENTOS HF${dSpec.doors >= 2 ? ` + ${dSpec.perDoorHinges} бр. средни панти` : ''}` : `${dSpec.doors} к-т AVENTOS HK`)}</strong></div>
                <div>🔩 Горни панти: <strong>${dSpec.totalHinges > 0 ? `${dSpec.totalHinges} бр. ${dSpec.meta.hingeName}` : '0 бр. (без панти при AVENTOS HK)'}</strong></div>
              ` : `
                🔩 Панти: <strong>${dSpec.doors} × ${dSpec.perDoorHinges} = ${dSpec.totalHinges} бр. ${dSpec.meta.hingeName}</strong>
              `}
            </div>
          </div>
        ` : ''}

        <div class="grid-2" style="margin-bottom:7px;">
          <label class="field">Кутии чекмеджета
            <select data-cab-field="drawerBoxType">
              <option value="pdch" ${cab.drawerBoxType !== 'metal' ? 'selected' : ''}>ПДЧ кутия (сачмени)</option>
              <option value="metal" ${cab.drawerBoxType === 'metal' ? 'selected' : ''}>Метална (Tandembox)</option>
            </select>
          </label>
          <label class="field">Крачета / Цокъл (мм)
            <input type="number" min="0" max="300" step="10" value="${isWall ? 0 : num(cab.legH, 100)}" data-cab-field="legH" ${isWall ? 'disabled' : ''} />
          </label>
        </div>

        <div class="grid-2" style="margin-bottom:7px;">
          ${isBase ? `
            <label class="field">Горна конструкция
              <select data-cab-field="topConstruction">
                <option value="stretchers" ${cab.topConstruction === 'stretchers' ? 'selected' : ''}>2 бр. Царги (100мм)</option>
                <option value="full" ${cab.topConstruction !== 'stretchers' ? 'selected' : ''}>Цял таван</option>
              </select>
            </label>
          ` : `
            <label class="field">Сляпа бленда (мм)
              <input type="number" min="0" max="800" value="${num(cab.blindWidth, 0)}" data-cab-field="blindWidth" ${cab.type !== 'corner' ? 'disabled' : ''} />
            </label>
          `}
          <div style="display:flex;align-items:flex-end;font-size:10.5px;color:var(--muted);">
            ${isBase ? 'При долен шкаф царгите пестят материал.' : 'За ъглов шкаф задайте ширина на блендата.'}
          </div>
        </div>

        <div class="grid-2" style="margin-bottom:6px;">
          <label class="chk"><input type="checkbox" ${cab.hasBack ? 'checked' : ''} data-cab-chk="hasBack" />Гръб HDF</label>
          <label class="chk"><input type="checkbox" ${cab.hasPlinth ? 'checked' : ''} data-cab-chk="hasPlinth" ${isWall ? 'disabled' : ''} />Цокъл отпред</label>
          <label class="chk"><input type="checkbox" ${cab.hasWorktop ? 'checked' : ''} data-cab-chk="hasWorktop" ${!isBase ? 'disabled' : ''} />Кухненски плот</label>
          <label class="chk"><input type="checkbox" ${cab.hasRail ? 'checked' : ''} data-cab-chk="hasRail" />Лост за дрехи</label>
          <label class="chk"><input type="checkbox" ${cab.hasLed ? 'checked' : ''} data-cab-chk="hasLed" />💡 LED подсветка</label>
          <label class="chk"><input type="checkbox" ${cab.flutedDoors || cab.fluted ? 'checked' : ''} data-cab-chk="flutedDoors" />🪵 Оребрен МДФ</label>
          <label class="chk"><input type="checkbox" ${cab.mirrorDoor ? 'checked' : ''} data-cab-chk="mirrorDoor" />🪞 Огледална врата</label>
        </div>

        <div class="grid-2" style="margin-bottom:6px;">
          <label class="field">⭕ Радиус заобляне (мм)
            <input type="number" min="0" max="280" step="10" value="${num(cab.cornerRadius, 0)}" data-cab-field="cornerRadius" title="Овални / заоблени ъгли (напр. 80–250 мм → CNC огънат MDF)" />
          </label>
          ${cab.hasRail ? `
            <label class="field">Нива лост за дрехи
              <select data-cab-field="railLevels">
                <option value="1" ${num(cab.railLevels, 1) === 1 ? 'selected' : ''}>1 ниво (горен)</option>
                <option value="2" ${num(cab.railLevels, 1) === 2 ? 'selected' : ''}>2 нива (горен + среден)</option>
              </select>
            </label>
          ` : `
            <label class="field">Тон LED светлина
              <select data-cab-field="ledTone" ${!cab.hasLed ? 'disabled' : ''}>
                <option value="warm" ${(cab.ledTone || 'warm') === 'warm' ? 'selected' : ''}>Топла (3000K)</option>
                <option value="neutral" ${cab.ledTone === 'neutral' ? 'selected' : ''}>Неутрална (4000K)</option>
              </select>
            </label>
          `}
        </div>
          </div>
        </details>

        <details class="insp-acc" id="acc-individual-fronts" open style="border-color:rgba(245,158,11,0.52);">
          <summary style="color:var(--accent);">🎯 Индивидуални вратички и дръжки</summary>
          <div class="acc-body">
            ${this._htmlIndividualFrontsSection(cab, state)}
          </div>
        </details>

        <details class="insp-acc">
          <summary>🎨 Цветове, декори и фладер</summary>
          <div class="acc-body">
            ${(() => {
              const boardMats = state.materials.filter(m => m.category === 'pdch' || m.category === 'mdf');
              const solidMats = boardMats.filter(m => !m.hasGrain);
              const woodMats = boardMats.filter(m => m.hasGrain);
              const renderSwatches = (field, curId, list) => list.map(m =>
                `<button class="swatch-btn ${m.hasGrain ? 'is-wood' : ''} ${curId === m.id ? 'active' : ''}" style="background:${m.color};" data-quick-mat-field="${field}" data-quick-mat-id="${m.id}" title="${escHtml(m.name)}"></button>`
              ).join('');
              const curGrain = cab.grainDir || 'length';
              return `
                <div style="margin-bottom:8px;">
                  <div style="font-size:11px;font-weight:700;color:var(--muted);margin-bottom:3px;">Корпус (изчистени + с фладер):</div>
                  <div class="swatch-grid" style="margin-bottom:7px;">
                    ${renderSwatches('bodyMatId', cab.bodyMatId, solidMats)}
                    ${renderSwatches('bodyMatId', cab.bodyMatId, woodMats)}
                  </div>
                  <div style="font-size:11px;font-weight:700;color:var(--muted);margin-bottom:3px;">Вратички / Лица (изчистени + с фладер):</div>
                  <div class="swatch-grid" style="margin-bottom:8px;">
                    ${renderSwatches('frontMatId', cab.frontMatId, solidMats)}
                    ${renderSwatches('frontMatId', cab.frontMatId, woodMats)}
                  </div>
                  <div style="font-size:11px;font-weight:700;color:var(--muted);margin-bottom:4px;">Посока на фладера:</div>
                  <div class="grid-3" style="margin-bottom:7px;">
                    <button class="btn btn-xs btn-toggle-gold ${curGrain === 'length' ? 'active' : ''}" data-cab-grain="length" title="Фладер по дължина (вертикално)">→ Дължина</button>
                    <button class="btn btn-xs btn-toggle-gold ${curGrain === 'width' ? 'active' : ''}" data-cab-grain="width" title="Фладер по ширина (хоризонтално)">↕ Ширина</button>
                    <button class="btn btn-xs btn-toggle-gold ${curGrain === 'none' ? 'active' : ''}" data-cab-grain="none" title="Изчистен цвят без фладер">◻ Изчистен</button>
                  </div>
                  <button class="btn btn-xs" style="width:100%;" id="btn-apply-colors-room">🎨 Приложи тези цветове за цялата стая</button>
                </div>
              `;
            })()}
            <div style="display:flex;flex-direction:column;gap:6px;">
              <label class="field">Корпус (пълен списък)<select data-cab-field="bodyMatId">${this._matOptions(state.materials, cab.bodyMatId, ['pdch', 'mdf'])}</select></label>
              <label class="field">Врати / Фасади (пълен списък)<select data-cab-field="frontMatId">${this._matOptions(state.materials, cab.frontMatId, ['pdch', 'mdf', 'glass'])}</select></label>
              <label class="field">Гръб<select data-cab-field="backMatId">${this._matOptions(state.materials, cab.backMatId, ['hdf', 'pdch'])}</select></label>
              ${cab.hasWorktop ? `<label class="field">Плот<select data-cab-field="worktopMatId">${this._matOptions(state.materials, cab.worktopMatId, ['worktop', 'pdch'])}</select></label>` : ''}
            </div>
          </div>
        </details>
      ` : freeHtml}
    `;
  }

  _getCheckedFrontSet(cabId) {
    if (!this._frontCheckedMap) this._frontCheckedMap = new Map();
    if (!this._frontCheckedMap.has(cabId)) this._frontCheckedMap.set(cabId, new Set());
    return this._frontCheckedMap.get(cabId);
  }

  _handlePosBadge(pos) {
    const map = {
      auto: '✨ Авто',
      none: '🚫 Без дръжка',
      h_top_left: '═ ↖ Горе ляво',
      h_top_center: '═ ↑ Горе среда',
      h_top_right: '═ ↗ Горе дясно',
      h_bottom_left: '═ ↙ Долу ляво',
      h_bottom_center: '═ ↓ Долу среда',
      h_bottom_right: '═ ↘ Долу дясно',
      v_left_top: '║ ↖ Ляво горе',
      v_left_center: '║ ← Ляво среда',
      v_left_bottom: '║ ↙ Ляво долу',
      v_right_top: '║ ↗ Дясно горе',
      v_right_center: '║ → Дясно среда',
      v_right_bottom: '║ ↘ Дясно долу'
    };
    return map[pos] || '✨ Авто';
  }

  _htmlHandle12Controls(curHandlePos, targetCabId, targetFrontKey) {
    const pHandle = normalizePartHandlePos(curHandlePos);
    const isH = pHandle.startsWith('h_');
    const isV = pHandle.startsWith('v_');
    const attrs = `data-front-handle-cab="${escHtml(targetCabId)}" data-front-handle-key="${escHtml(targetFrontKey)}"`;
    return `
      <div class="grid-4" style="gap:3px;margin-bottom:${(isH || isV) ? '6px' : '0'};">
        <button class="btn btn-xs btn-toggle-gold ${pHandle === 'auto' ? 'active' : ''}" ${attrs} data-handle-val="auto" title="Наследява от шкафа">✨ Авто</button>
        <button class="btn btn-xs btn-toggle-gold ${pHandle === 'none' ? 'active' : ''}" ${attrs} data-handle-val="none" title="Махни дръжката напълно (в 3D и в офертата)">🚫 Без дръжка</button>
        <button class="btn btn-xs btn-toggle-gold ${isH ? 'active' : ''}" ${attrs} data-handle-val="${isH ? pHandle : 'h_bottom_center'}" title="Хоризонтална дръжка (6 позиции)">═ Хориз.</button>
        <button class="btn btn-xs btn-toggle-gold ${isV ? 'active' : ''}" ${attrs} data-handle-val="${isV ? pHandle : 'v_left_center'}" title="Вертикална дръжка (6 позиции)">║ Верт.</button>
      </div>
      ${isH ? `
        <div style="font-size:10px;color:var(--muted);margin-bottom:3px;">Хоризонтална позиция:</div>
        <div class="grid-3" style="gap:3px;">
          <button class="btn btn-xs btn-toggle-gold ${pHandle === 'h_top_left' ? 'active' : ''}" style="font-size:10px;padding:4px 2px;justify-content:center;" ${attrs} data-handle-val="h_top_left">↖ Горе ляво</button>
          <button class="btn btn-xs btn-toggle-gold ${pHandle === 'h_top_center' ? 'active' : ''}" style="font-size:10px;padding:4px 2px;justify-content:center;" ${attrs} data-handle-val="h_top_center">↑ Горе средата</button>
          <button class="btn btn-xs btn-toggle-gold ${pHandle === 'h_top_right' ? 'active' : ''}" style="font-size:10px;padding:4px 2px;justify-content:center;" ${attrs} data-handle-val="h_top_right">↗ Горе дясно</button>
          <button class="btn btn-xs btn-toggle-gold ${pHandle === 'h_bottom_left' ? 'active' : ''}" style="font-size:10px;padding:4px 2px;justify-content:center;" ${attrs} data-handle-val="h_bottom_left">↙ Долу ляво</button>
          <button class="btn btn-xs btn-toggle-gold ${pHandle === 'h_bottom_center' ? 'active' : ''}" style="font-size:10px;padding:4px 2px;justify-content:center;" ${attrs} data-handle-val="h_bottom_center">↓ Долу средата</button>
          <button class="btn btn-xs btn-toggle-gold ${pHandle === 'h_bottom_right' ? 'active' : ''}" style="font-size:10px;padding:4px 2px;justify-content:center;" ${attrs} data-handle-val="h_bottom_right">↘ Долу дясно</button>
        </div>
      ` : ''}
      ${isV ? `
        <div style="font-size:10px;color:var(--muted);margin-bottom:3px;">Вертикална позиция:</div>
        <div class="grid-2" style="gap:3px;">
          <button class="btn btn-xs btn-toggle-gold ${pHandle === 'v_left_top' ? 'active' : ''}" style="font-size:10.5px;padding:4px 4px;justify-content:center;" ${attrs} data-handle-val="v_left_top">↖ Ляво горе</button>
          <button class="btn btn-xs btn-toggle-gold ${pHandle === 'v_right_top' ? 'active' : ''}" style="font-size:10.5px;padding:4px 4px;justify-content:center;" ${attrs} data-handle-val="v_right_top">↗ Дясно горе</button>
          <button class="btn btn-xs btn-toggle-gold ${pHandle === 'v_left_center' ? 'active' : ''}" style="font-size:10.5px;padding:4px 4px;justify-content:center;" ${attrs} data-handle-val="v_left_center">← Ляво среда</button>
          <button class="btn btn-xs btn-toggle-gold ${pHandle === 'v_right_center' ? 'active' : ''}" style="font-size:10.5px;padding:4px 4px;justify-content:center;" ${attrs} data-handle-val="v_right_center">→ Дясно среда</button>
          <button class="btn btn-xs btn-toggle-gold ${pHandle === 'v_left_bottom' ? 'active' : ''}" style="font-size:10.5px;padding:4px 4px;justify-content:center;" ${attrs} data-handle-val="v_left_bottom">↙ Ляво долу</button>
          <button class="btn btn-xs btn-toggle-gold ${pHandle === 'v_right_bottom' ? 'active' : ''}" style="font-size:10.5px;padding:4px 4px;justify-content:center;" ${attrs} data-handle-val="v_right_bottom">↘ Дясно долу</button>
        </div>
      ` : ''}
    `;
  }

  _htmlFrontTypeControls(cab, curFrontType, curFrameStyle, curGlassStyle, targetFrontKey) {
    const attrs = `data-front-type-cab="${escHtml(cab.id)}" data-front-type-key="${escHtml(targetFrontKey)}"`;
    const isGlass = curFrontType === 'glass';
    return `
      <div style="margin-bottom:6px;padding-bottom:6px;border-bottom:1px dashed var(--border);">
        <div style="font-size:10px;color:var(--muted);margin-bottom:3px;font-weight:700;">Тип вратичка:</div>
        <div class="grid-3" style="gap:3px;">
          <button class="btn btn-xs btn-toggle-gold ${curFrontType === 'solid' ? 'active' : ''}" style="font-size:10.5px;padding:4px 3px;justify-content:center;" ${attrs} data-ftype-val="solid">🧱 Плътна</button>
          <button class="btn btn-xs btn-toggle-gold ${isGlass ? 'active' : ''}" style="font-size:10.5px;padding:4px 3px;justify-content:center;" ${attrs} data-ftype-val="glass">🪟 Витрина</button>
          <button class="btn btn-xs btn-toggle-gold ${curFrontType === 'mirror' ? 'active' : ''}" style="font-size:10.5px;padding:4px 3px;justify-content:center;" ${attrs} data-ftype-val="mirror">🪞 Огледало</button>
        </div>
        ${isGlass ? `
          <div style="margin-top:6px;padding:6px;border-radius:7px;background:rgba(56,189,248,0.08);border:1px solid rgba(56,189,248,0.32);display:flex;flex-direction:column;gap:5px;">
            <label class="field" style="font-size:10.5px;">Тип рамка
              <select data-front-frame-cab="${escHtml(cab.id)}" data-front-frame-key="${escHtml(targetFrontKey)}" style="font-size:11px;">
                <option value="alu_black" ${curFrameStyle === 'alu_black' ? 'selected' : ''}>Алуминиева черна (20 мм)</option>
                <option value="alu_gold" ${curFrameStyle === 'alu_gold' ? 'selected' : ''}>Алуминиева златна / шампанско (20 мм)</option>
                <option value="wood_mdf" ${curFrameStyle === 'wood_mdf' ? 'selected' : ''}>Дървена / МДФ рамка (55 мм)</option>
              </select>
            </label>
            <div>
              <div style="font-size:10px;color:var(--muted);margin-bottom:2px;">Тип стъкло:</div>
              <div class="grid-2" style="gap:3px;">
                <button class="btn btn-xs btn-toggle-gold ${curGlassStyle === 'clear' ? 'active' : ''}" style="font-size:10px;padding:3px 4px;justify-content:center;" data-front-glass-cab="${escHtml(cab.id)}" data-front-glass-key="${escHtml(targetFrontKey)}" data-gstyle-val="clear">Прозрачно</button>
                <button class="btn btn-xs btn-toggle-gold ${curGlassStyle === 'smoked' ? 'active' : ''}" style="font-size:10px;padding:3px 4px;justify-content:center;" data-front-glass-cab="${escHtml(cab.id)}" data-front-glass-key="${escHtml(targetFrontKey)}" data-gstyle-val="smoked">Опушено</button>
                <button class="btn btn-xs btn-toggle-gold ${curGlassStyle === 'fluted' ? 'active' : ''}" style="font-size:10px;padding:3px 4px;justify-content:center;" data-front-glass-cab="${escHtml(cab.id)}" data-front-glass-key="${escHtml(targetFrontKey)}" data-gstyle-val="fluted">Рифеловано</button>
                <button class="btn btn-xs btn-toggle-gold ${curGlassStyle === 'frosted' ? 'active' : ''}" style="font-size:10px;padding:3px 4px;justify-content:center;" data-front-glass-cab="${escHtml(cab.id)}" data-front-glass-key="${escHtml(targetFrontKey)}" data-gstyle-val="frosted">Матирано</button>
              </div>
            </div>
            <div style="display:flex;flex-direction:column;gap:3px;padding-top:3px;border-top:1px dashed rgba(56,189,248,0.28);">
              <label class="chk" style="font-size:10.5px;"><input type="checkbox" ${cab.glassShelves ? 'checked' : ''} data-cab-chk="glassShelves" />🪟 Стъклени вътрешни рафтове (6 мм)</label>
              <label class="chk" style="font-size:10.5px;"><input type="checkbox" ${cab.hasInteriorLed ? 'checked' : ''} data-cab-chk="hasInteriorLed" />💡 Вътрешен LED (топъл, видим през стъклото)</label>
            </div>
          </div>
        ` : ''}
      </div>
    `;
  }

  _htmlIndividualFrontsSection(cab, state) {
    const fronts = getCabinetFrontDescriptors(cab, state);
    if (!fronts.length) {
      return '<div style="font-size:11px;color:var(--muted);padding:4px 2px;">Този шкаф няма вратички или чекмеджета.</div>';
    }
    const checkedSet = this._getCheckedFrontSet(cab.id);
    // Чистим невалидни ключове (ако броят врати е променен)
    const validKeys = new Set(fronts.map(f => f.frontKey));
    [...checkedSet].forEach(k => { if (!validKeys.has(k)) checkedSet.delete(k); });

    const checkedCount = checkedSet.size;
    const hiddenCount = fronts.filter(f => f.hidden).length;
    const activeFront = fronts.find(f => f.frontKey === state.ui.selectedFrontKey) || fronts[0];
    const targetKeyAttr = checkedCount > 0 ? '__checked__' : activeFront.frontKey;
    const curHandlePos = checkedCount > 0
      ? (() => {
        const vals = [...checkedSet].map(k => fronts.find(f => f.frontKey === k)?.handlePos || 'auto');
        return vals.every(v => v === vals[0]) ? vals[0] : 'auto';
      })()
      : activeFront.handlePos;
    const firstTargetFront = checkedCount > 0
      ? (fronts.find(f => checkedSet.has(f.frontKey)) || activeFront)
      : activeFront;
    const canChangeType = checkedCount > 0
      ? [...checkedSet].some(k => fronts.find(f => f.frontKey === k)?.role === 'door')
      : activeFront.role === 'door';

    return `
      <div style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:6px;">
        <button class="btn btn-xs ${checkedCount > 0 ? 'btn-red' : ''}" data-batch-hide-fronts="${cab.id}" ${checkedCount === 0 ? 'disabled' : ''} title="Премахни всички маркирани с чекбокса вратички (от 3D, разкрой и оферта)">✖ Махни избраните${checkedCount > 0 ? ` (${checkedCount})` : ''}</button>
        ${hiddenCount > 0 ? `<button class="btn btn-xs btn-green" data-restore-all-fronts="${cab.id}" title="Върни всички премахнати вратички с оригиналните им размери">↩ Върни всички (${hiddenCount})</button>` : ''}
      </div>

      <div style="display:flex;flex-direction:column;gap:4px;margin-bottom:8px;">
        ${fronts.map((f, idx) => {
          const isSelected = f.frontKey === activeFront.frontKey;
          const isChecked = checkedSet.has(f.frontKey);
          const typeTag = f.frontType === 'glass'
            ? '<span style="color:var(--blue);font-weight:700;">🪟 Витрина</span>'
            : (f.frontType === 'mirror' ? '<span style="color:var(--purple);font-weight:700;">🪞 Огледало</span>' : '');
          return `
            <div style="display:flex;align-items:center;gap:5px;padding:5px 6px;border-radius:7px;border:1px solid ${isSelected ? 'var(--accent)' : 'var(--border)'};background:${isSelected ? 'rgba(245,158,11,0.12)' : 'var(--surface)'};opacity:${f.hidden ? '0.62' : '1'};">
              <input type="checkbox" ${isChecked ? 'checked' : ''} data-front-chk-cab="${cab.id}" data-front-chk-key="${escHtml(f.frontKey)}" style="width:auto;margin:0;accent-color:var(--accent);cursor:pointer;" title="Маркирай за групово действие" />
              <button type="button" data-select-front-cab="${cab.id}" data-select-front-key="${escHtml(f.frontKey)}" data-select-front-part="${escHtml(f.partKey)}" style="flex:1;min-width:0;text-align:left;background:transparent;border:0;color:var(--text);cursor:pointer;padding:0;font-family:inherit;">
                <div style="font-size:11.5px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;${f.hidden ? 'text-decoration:line-through;color:var(--muted);' : ''}">
                  ${idx + 1}. ${escHtml(f.label)}
                </div>
                <div style="font-size:10px;color:var(--muted);display:flex;gap:5px;flex-wrap:wrap;align-items:center;">
                  <span>${escHtml(f.dimsText)}</span>
                  ${f.hidden
                    ? '<span style="color:var(--red);font-weight:700;">Премахната</span>'
                    : `${typeTag}<span style="color:${f.handlePos === 'none' ? 'var(--red)' : 'var(--accent)'};font-weight:600;">${this._handlePosBadge(f.handlePos)}</span>`}
                </div>
              </button>
              <button class="btn btn-xs ${f.hidden ? 'btn-green' : ''}" style="flex-shrink:0;padding:3px 6px;" data-toggle-front-cab="${cab.id}" data-toggle-front-key="${escHtml(f.frontKey)}" title="${f.hidden ? 'Върни вратичката в 3D, разкроя и офертата' : 'Махни само тази вратичка (отваря ниша, маха я от разкроя и офертата)'}">
                ${f.hidden ? '↩ Върни' : '✖ Махни'}
              </button>
            </div>
          `;
        }).join('')}
      </div>

      <div style="background:var(--surface);border:1px solid rgba(245,158,11,0.42);border-radius:8px;padding:8px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:5px;margin-bottom:6px;flex-wrap:wrap;">
          <div style="font-size:10.5px;font-weight:700;color:var(--text);">
            🎯 ${checkedCount > 0
              ? `Настройки за маркираните (${checkedCount} вратички):`
              : `Само за: <span style="color:var(--accent);">${escHtml(activeFront.label)}</span> <code style="font-size:9.5px;color:var(--muted);">[${escHtml(activeFront.frontKey)}]</code>`}
          </div>
          ${checkedCount === 0 ? `
            <button class="btn btn-xs ${activeFront.hidden ? 'btn-green' : 'btn-red'}" style="padding:3px 7px;" data-toggle-front-cab="${cab.id}" data-toggle-front-key="${escHtml(activeFront.frontKey)}">
              ${activeFront.hidden ? '👁 Върни вратичката' : '👁 Махни вратичката'}
            </button>
          ` : ''}
        </div>
        ${canChangeType ? this._htmlFrontTypeControls(cab, firstTargetFront.frontType, firstTargetFront.frameStyle, firstTargetFront.glassStyle, targetKeyAttr) : ''}
        <div style="font-size:10px;color:var(--muted);margin-bottom:3px;font-weight:700;">🧲 Дръжка (изолирано за тази вратичка):</div>
        ${this._htmlHandle12Controls(curHandlePos, cab.id, targetKeyAttr)}
      </div>
    `;
  }

  _htmlInspectPart(state) {
    const activeCab = state.cabinets.find(c => c.id === state.ui.selectedCabId);
    const cabFronts = activeCab ? getCabinetFrontDescriptors(activeCab, state) : [];
    const selectedFrontDesc = (activeCab && state.ui.selectedFrontKey)
      ? cabFronts.find(f => f.frontKey === state.ui.selectedFrontKey)
      : null;
    const part = this.cache.parts.find(p => p.key === state.ui.selectedPartKey);
    const cabParts = activeCab ? this.cache.parts.filter(p => p.cabId === activeCab.id) : [];

    // Ако избраната вратичка е скрита (hidden: true), пак показваме удобен панел за връщане с 1 клик!
    if (!part && selectedFrontDesc && activeCab) {
      return `
        <button class="btn btn-xs btn-gold" style="width:100%;margin-bottom:8px;" data-back-to-cab="1">← Обратно към шкафа</button>
        <div class="sec-title">Премахната вратичка / чело</div>
        <div style="background:var(--bg);border:1px solid var(--border);border-radius:8px;padding:10px;margin-bottom:9px;">
          <div style="font-weight:800;font-size:13px;text-decoration:line-through;color:var(--muted);">${escHtml(selectedFrontDesc.label)}</div>
          <div style="font-size:11px;color:var(--muted);margin-top:3px;">Размери: ${escHtml(selectedFrontDesc.dimsText)} • Изключена от 3D, разкрой и оферта (€).</div>
          <button class="btn btn-sm btn-green" style="width:100%;margin-top:8px;justify-content:center;" data-toggle-front-cab="${activeCab.id}" data-toggle-front-key="${escHtml(selectedFrontDesc.frontKey)}">↩ Върни вратичката</button>
        </div>
      `;
    }

    if (!part) {
      return `
        <button class="btn btn-xs btn-gold" style="width:100%;margin-bottom:9px;" data-back-to-cab="1">← Обратно към размерите на шкафа</button>
        ${cabFronts.length && activeCab ? `
          <div class="sec-title">🚪 Вратички и дръжки на шкафа (клик за редакция)</div>
          <div style="margin-bottom:10px;">${this._htmlIndividualFrontsSection(activeCab, state)}</div>
        ` : ''}
        <div class="sec-title">Избери детайл за отделна редакция</div>
        <div style="display:flex;flex-direction:column;gap:4px;">
          ${cabParts.map(cp => `
            <button class="tree-item" style="width:100%;text-align:left;" data-pick-part-key="${cp.key}">
              <div>
                <div class="ti-name">${escHtml(cp.partName)}</div>
                <div class="ti-dims">${cp.finLen} × ${cp.finWid} × ${cp.thickness} мм • ×${cp.qty}</div>
              </div>
              <span class="mat-swatch" style="background:${cp.color};"></span>
            </button>
          `).join('') || '<div style="color:var(--muted);padding:12px;text-align:center;">Избери шкаф отляво или кликни детайл в 3D.</div>'}
        </div>
      `;
    }

    const e = part.edge || { l1: 0, l2: 0, w1: 0, w2: 0 };
    const edgeBtn = (side, label) => {
      const v = num(e[side], 0);
      const cls = v >= 1.5 ? 'ebtn e20' : (v > 0 ? 'ebtn e08' : 'ebtn');
      const txt = v >= 1.5 ? '2 мм' : (v > 0 ? '0.8 мм' : 'Няма');
      return `<button class="${cls}" style="padding:5px 7px;width:100%;" data-cycle-edge="${part.key}" data-edge-side="${side}">${label}: ${txt}</button>`;
    };
    const pGrain = part.grainDir || 'length';
    const partFrontMatch = (part.role === 'door' || part.role === 'drawer_front') && activeCab
      ? (selectedFrontDesc || cabFronts.find(f => f.partKey === part.key) || null)
      : null;

    return `
      <button class="btn btn-xs btn-gold" style="width:100%;margin-bottom:8px;" data-back-to-cab="1">← Обратно към общите размери на шкафа</button>
      ${partFrontMatch && activeCab && cabFronts.length > 1 ? `
        <div style="display:flex;gap:3px;flex-wrap:wrap;margin-bottom:8px;">
          ${cabFronts.map((f, idx) => `
            <button type="button" class="btn btn-xs ${f.frontKey === partFrontMatch.frontKey ? 'btn-gold' : ''}" style="font-size:10px;padding:3px 6px;" data-select-front-cab="${activeCab.id}" data-select-front-key="${escHtml(f.frontKey)}" data-select-front-part="${escHtml(f.partKey)}">
              ${idx + 1}. ${escHtml(f.label.split(' (')[0])}
            </button>
          `).join('')}
        </div>
      ` : ''}
      <div class="sec-title">Индивидуална редакция на детайл</div>
      <div style="background:var(--bg);border:1px solid var(--border);border-radius:8px;padding:9px;margin-bottom:8px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
          <div style="font-weight:800;font-size:13px;">
            ${escHtml(partFrontMatch ? partFrontMatch.label : part.partName)}
            ${partFrontMatch ? `<span style="font-size:10.5px;font-weight:600;color:var(--accent);"> — [frontKey: ${escHtml(partFrontMatch.frontKey)}]</span>` : ''}
          </div>
          ${part.hasOverride ? `<button class="btn btn-xs" data-reset-part-ov="${part.key}" title="Възстанови автоматичните размери от шкафа">↺ Авто</button>` : ''}
        </div>
        <div style="font-size:11px;color:var(--muted);margin-top:2px;">Модул: ${escHtml(part.cabName)}</div>
        ${partFrontMatch && activeCab ? `
          <div style="display:flex;gap:5px;margin-top:7px;">
            <button class="btn btn-xs ${partFrontMatch.hidden ? 'btn-green' : 'btn-red'}" style="flex:1;justify-content:center;" data-toggle-front-cab="${activeCab.id}" data-toggle-front-key="${escHtml(partFrontMatch.frontKey)}">${partFrontMatch.hidden ? '👁 Върни тази вратичка' : '👁 Махни тази вратичка'}</button>
          </div>
        ` : ''}
      </div>

      ${partFrontMatch && activeCab ? `
        <div style="background:var(--bg);border:1px solid rgba(245,158,11,0.45);border-radius:8px;padding:8px;margin-bottom:8px;">
          <div style="font-size:11px;font-weight:700;color:var(--text);margin-bottom:5px;">🎯 Дръжка и тип само за: <span style="color:var(--accent);">${escHtml(partFrontMatch.label)}</span> <code style="font-size:9.5px;color:var(--muted);">[${escHtml(partFrontMatch.frontKey)}]</code></div>
          ${partFrontMatch.role === 'door' ? this._htmlFrontTypeControls(activeCab, partFrontMatch.frontType, partFrontMatch.frameStyle, partFrontMatch.glassStyle, partFrontMatch.frontKey) : ''}
          <div style="font-size:10px;color:var(--muted);margin-bottom:3px;font-weight:700;">🧲 Дръжка на този детайл:</div>
          ${this._htmlHandle12Controls(partFrontMatch.handlePos, activeCab.id, partFrontMatch.frontKey)}
        </div>
      ` : ''}

      <div class="grid-3" style="margin-bottom:7px;">
        <label class="field">Дължина (мм)<input type="number" min="20" max="4100" step="1" value="${part.finLen}" data-pov-key="${part.key}" data-pov-field="len" /></label>
        <label class="field">Ширина (мм)<input type="number" min="20" max="2500" step="1" value="${part.finWid}" data-pov-key="${part.key}" data-pov-field="wid" /></label>
        <label class="field">Бр.<input type="number" min="1" max="50" step="1" value="${part.qty}" data-pov-key="${part.key}" data-pov-field="qty" /></label>
      </div>

      <label class="field" style="margin-bottom:7px;">Цвят / Материал на този детайл
        <select data-pov-key="${part.key}" data-pov-field="matId">${this._matOptions(state.materials, part.matId)}</select>
      </label>

      <div style="font-size:11px;color:var(--muted);margin-bottom:3px;">Посока на фладера на детайла:</div>
      <div class="grid-3" style="margin-bottom:8px;">
        <button class="btn btn-xs btn-toggle-gold ${pGrain === 'length' ? 'active' : ''}" data-pov-grain="${part.key}" data-grain-val="length">→ Дължина</button>
        <button class="btn btn-xs btn-toggle-gold ${pGrain === 'width' ? 'active' : ''}" data-pov-grain="${part.key}" data-grain-val="width">↕ Ширина</button>
        <button class="btn btn-xs btn-toggle-gold ${pGrain === 'none' ? 'active' : ''}" data-pov-grain="${part.key}" data-grain-val="none">◻ Изчистен</button>
      </div>

      <div class="grid-2" style="margin-bottom:8px;">
        <div style="background:var(--bg);border:1px solid var(--border);border-radius:7px;padding:6px;">
          <div style="font-size:10px;color:var(--muted);">Готов размер</div>
          <div style="font-weight:800;font-size:13px;">${part.finLen} × ${part.finWid} мм</div>
        </div>
        <div style="background:var(--bg);border:1px solid var(--border);border-radius:7px;padding:6px;">
          <div style="font-size:10px;color:var(--muted);">За рязане (Разкрой)</div>
          <div style="font-weight:800;font-size:13px;color:var(--accent);">${part.cutLen} × ${part.cutWid} мм</div>
        </div>
      </div>

      <div class="sec-title">Кантиране по 4-те страни (клик: Няма / 0.8 / 2 мм)</div>
      <div class="grid-2" style="margin-bottom:7px;">
        ${edgeBtn('l1', 'Д1 (дълга 1)')}
        ${edgeBtn('l2', 'Д2 (дълга 2)')}
        ${edgeBtn('w1', 'Ш1 (къса 1)')}
        ${edgeBtn('w2', 'Ш2 (къса 2)')}
      </div>

      <div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:8px;">
        <button class="btn btn-xs" data-preset-part-edge="${part.key}" data-preset-val="4x2">4×2 мм</button>
        <button class="btn btn-xs" data-preset-part-edge="${part.key}" data-preset-val="4x08">4×0.8 мм</button>
        <button class="btn btn-xs" data-preset-part-edge="${part.key}" data-preset-val="1x08">1×0.8 мм</button>
        <button class="btn btn-xs" data-preset-part-edge="${part.key}" data-preset-val="none">Без кант</button>
      </div>

      <div style="font-size:11px;color:var(--muted);">
        Дебелина: <strong>${part.thickness} мм</strong> • Площ: <strong>${part.areaM2} м²</strong><br/>
        Кант 0.8 мм: <strong>${part.edge08Lm} м</strong> • Кант 2 мм: <strong>${part.edge20Lm} м</strong>
      </div>
    `;
  }

  _htmlInspectRoom(state) {
    const r = getActiveRoom(state);
    const roomCabs = getRoomCabinets(state, r?.id);
    const baseW = roomCabs.filter(c => c.type !== 'wall').reduce((a, c) => a + num(c.width) * Math.max(1, num(c.cabQty, 1)), 0);
    const wallW = roomCabs.filter(c => c.type === 'wall').reduce((a, c) => a + num(c.width) * Math.max(1, num(c.cabQty, 1)), 0);
    const { worktop: wt, backsplash: bs } = computeRoomWorktopAndBacksplash(r, state);

    return `
      <div class="sec-title">Активна стая / помещение</div>
      <label class="field" style="margin-bottom:7px;">Име на стаята
        <input type="text" value="${escHtml(r.name || 'Стая')}" data-room-field="name" />
      </label>
      <div class="grid-3" style="margin-bottom:8px;">
        <label class="field">Ширина (мм)<input type="number" min="600" max="12000" step="50" value="${r.width}" data-room-field="width" /></label>
        <label class="field">Височина (мм)<input type="number" min="800" max="4500" step="50" value="${r.height}" data-room-field="height" /></label>
        <label class="field">Дълбочина (мм)<input type="number" min="800" max="8000" step="50" value="${r.depth}" data-room-field="depth" /></label>
      </div>
      <div style="background:var(--bg);border:1px solid var(--border);border-radius:7px;padding:7px;font-size:11.5px;margin-bottom:9px;">
        Долен ред: <strong>${baseW} мм</strong> / ${r.width} мм (свободни <strong style="color:${r.width - baseW >= 0 ? 'var(--green)' : 'var(--red)'};">${r.width - baseW} мм</strong>)<br/>
        Горен ред: <strong>${wallW} мм</strong> / ${r.width} мм (свободни <strong style="color:${r.width - wallW >= 0 ? 'var(--green)' : 'var(--red)'};">${r.width - wallW} мм</strong>)
      </div>

      <div class="sec-title">🪵 Общ кухненски плот и гръб</div>
      <div style="background:var(--bg);border:1px solid var(--border);border-radius:7px;padding:8px;margin-bottom:9px;font-size:11.5px;">
        <div>Общ плот: <strong>${wt?.enabled ? `ВКЛ. (${wt.length} × ${wt.depth} × ${wt.thickness} мм)` : 'Изключен (отделни плотове)'}</strong></div>
        <div style="margin-top:2px;">Кухненски гръб: <strong>${bs?.enabled ? `ВКЛ. (${bs.length} × ${bs.height} × ${bs.thickness} мм)` : 'Няма'}</strong></div>
        <button class="btn btn-xs btn-gold" style="width:100%;margin-top:7px;" data-open-wt-from-insp="1">⚙️ Настрой общ плот и кухненски гръб</button>
      </div>

      <div class="sec-title">📏 Подравняване на фронта и цокъла</div>
      <div style="background:var(--bg);border:1px solid var(--border);border-radius:7px;padding:8px;margin-bottom:9px;font-size:11px;">
        <div class="grid-2" style="margin-bottom:5px;">
          <button class="btn btn-xs btn-toggle-gold ${(r.frontAlignment || state.settings.frontAlignment || 'flush') === 'flush' ? 'active' : ''}" data-set-front-align="flush" title="Колони и антресол 580 мм (Z=0), долни шкафове 560 мм изнесени напред (Z=20 мм) — равна предна линия и прав цокъл без чупка">📏 Равна линия (модерна)</button>
          <button class="btn btn-xs btn-toggle-gold ${(r.frontAlignment || state.settings.frontAlignment) === 'overhang' ? 'active' : ''}" data-set-front-align="overhang" title="Долните шкафове прилепват до стената (Z=0), а плотът излиза с класическа 20 мм козирка">📐 С 20 мм козирка на плота</button>
        </div>
        <div style="color:var(--muted);line-height:1.3;">
          ${(r.frontAlignment || state.settings.frontAlignment || 'flush') === 'flush'
            ? '✅ Вратите на колоните, антресола и долните шкафове + цокълът са на 1 права линия (20 мм монтажен луфт отзад).'
            : 'ℹ️ Долните шкафове са до стената (Z=0), а плотът стърчи с 20 мм козирка пред вратичките.'}
        </div>
      </div>

      <div class="sec-title">📐 Усвояване на Г-ъгъла (към коя стена принадлежи)</div>
      <div style="background:var(--bg);border:1px solid var(--border);border-radius:7px;padding:8px;margin-bottom:9px;font-size:11px;">
        <div style="color:var(--muted);margin-bottom:3px;font-weight:700;">Горен ъгъл (100% усвоен без мъртва кутия):</div>
        <div class="grid-2" style="margin-bottom:6px;">
          <button class="btn btn-xs btn-toggle-gold ${(r.upperCornerSide || 'A') === 'A' ? 'active' : ''}" data-set-corner="upper:A">Към Стена А</button>
          <button class="btn btn-xs btn-toggle-gold ${r.upperCornerSide === 'B' ? 'active' : ''}" data-set-corner="upper:B">Към Стена Б</button>
        </div>
        <div style="color:var(--muted);margin-bottom:3px;font-weight:700;">Долен ъгъл (сляп ъглов шкаф):</div>
        <div class="grid-2">
          <button class="btn btn-xs btn-toggle-gold ${(r.lowerCornerSide || 'A') === 'A' ? 'active' : ''}" data-set-corner="lower:A">Към Стена А</button>
          <button class="btn btn-xs btn-toggle-gold ${r.lowerCornerSide === 'B' ? 'active' : ''}" data-set-corner="lower:B">Към Стена Б</button>
        </div>
      </div>

      <div class="sec-title">Прозорци, врати и колони</div>
      <div style="display:flex;gap:5px;margin-bottom:8px;">
        <button class="btn btn-xs btn-blue" data-add-obs="window">+ Прозорец</button>
        <button class="btn btn-xs btn-purple" data-add-obs="door">+ Врата</button>
        <button class="btn btn-xs btn-red" data-add-obs="column">+ Колона</button>
      </div>
      <div style="display:flex;flex-direction:column;gap:6px;">
        ${(r.obstacles || []).map(o => `
          <div style="background:var(--bg);border:1px solid var(--border);border-radius:7px;padding:7px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;">
              <strong>${escHtml(o.name)}</strong>
              <button class="btn btn-xs btn-red" data-del-obs="${o.id}">✕</button>
            </div>
            <div class="grid-4">
              <label class="field">X<input type="number" step="50" value="${o.x}" data-obs-id="${o.id}" data-obs-field="x" /></label>
              <label class="field">Y<input type="number" step="50" value="${o.y}" data-obs-id="${o.id}" data-obs-field="y" /></label>
              <label class="field">Ш<input type="number" step="50" value="${o.width}" data-obs-id="${o.id}" data-obs-field="width" /></label>
              <label class="field">В<input type="number" step="50" value="${o.height}" data-obs-id="${o.id}" data-obs-field="height" /></label>
            </div>
          </div>
        `).join('') || '<div style="color:var(--muted);font-size:11.5px;">Няма добавени отвори или колони.</div>'}
      </div>
    `;
  }

  _htmlInspectEngineering(state) {
    const s = state.settings;
    return `
      <div class="sec-title">Инженерни стандарти (Система 32 мм)</div>
      <div style="display:flex;flex-direction:column;gap:7px;">
        <label class="field">Сглобка на корпуса
          <select data-set-field="joinery">
            <option value="sides_on_bottom" ${s.joinery === 'sides_on_bottom' ? 'selected' : ''}>Страници върху дъното (Евро стандарт)</option>
            <option value="between_sides" ${s.joinery === 'between_sides' ? 'selected' : ''}>Дъно и таван между страниците</option>
          </select>
        </label>
        <label class="field">Монтаж на HDF гръб (фазер)
          <select data-set-field="backType">
            <option value="nailed_half" ${s.backType !== 'grooved' && s.backType !== 'nailed' ? 'selected' : ''}>Набит отзад — полузакрит кант (-9 мм, застъпва корпуса)</option>
            <option value="nailed" ${s.backType === 'nailed' ? 'selected' : ''}>Набит отзад — пълен (-2 мм от външния ръб)</option>
            <option value="grooved" ${s.backType === 'grooved' ? 'selected' : ''}>В нут / фалц (скрит на 16 мм навътре)</option>
          </select>
        </label>
        ${s.backType === 'grooved' ? `
          <div class="grid-2">
            <label class="field">Отстъп нут (мм)<input type="number" min="8" max="30" value="${s.backInset}" data-set-field="backInset" /></label>
            <label class="field">Дълбочина нут (мм)<input type="number" min="4" max="12" value="${s.grooveDepth}" data-set-field="grooveDepth" /></label>
          </div>
        ` : ''}
        <label class="field">Подравняване на фронта (колони / долни / цокъл)
          <div class="grid-2" style="margin-top:2px;">
            <button type="button" class="btn btn-xs btn-toggle-gold ${(getActiveRoom(state)?.frontAlignment || s.frontAlignment || 'flush') === 'flush' ? 'active' : ''}" data-set-front-align="flush">📏 Равна линия (модерна)</button>
            <button type="button" class="btn btn-xs btn-toggle-gold ${(getActiveRoom(state)?.frontAlignment || s.frontAlignment) === 'overhang' ? 'active' : ''}" data-set-front-align="overhang">📐 С 20 мм козирка</button>
          </div>
        </label>
        <label class="field">Тип врати по подразбиране
          <select data-set-field="doorStyle">
            <option value="overlay" ${s.doorStyle === 'overlay' ? 'selected' : ''}>Закрит кант (външни — Прави панти)</option>
            <option value="half_overlay" ${s.doorStyle === 'half_overlay' ? 'selected' : ''}>Полуоткрит кант (полувъншни — Полукриви панти)</option>
            <option value="inset" ${s.doorStyle === 'inset' ? 'selected' : ''}>Открит кант (вътрешни — Криви панти)</option>
          </select>
        </label>
        <div class="grid-3">
          <label class="field">Външ. луфт<input type="number" min="0" max="6" step="0.5" value="${s.doorGapOuter}" data-set-field="doorGapOuter" /></label>
          <label class="field">Фуга врати<input type="number" min="1" max="6" step="0.5" value="${s.doorGapInner}" data-set-field="doorGapInner" /></label>
          <label class="field">Фуга чекм.<input type="number" min="1" max="6" step="0.5" value="${s.drawerGap}" data-set-field="drawerGap" /></label>
        </div>
        <label class="chk"><input type="checkbox" ${s.system32 ? 'checked' : ''} data-set-chk="system32" />Система 32 мм (рафтове през 32 мм)</label>
        <label class="chk"><input type="checkbox" ${s.deductEdgeFromCut ? 'checked' : ''} data-set-chk="deductEdgeFromCut" />Приспади дебелината на канта при рязане</label>
        ${s.deductEdgeFromCut ? `
          <label class="field">Приспадане за кантове
            <select data-set-field="deductMinEdgeMm">
              <option value="1.5" ${num(s.deductMinEdgeMm, 1.5) >= 1.5 ? 'selected' : ''}>Само дебел кант (2 мм)</option>
              <option value="0.5" ${num(s.deductMinEdgeMm, 1.5) < 1.5 ? 'selected' : ''}>Всички кантове (0.8 мм и 2 мм)</option>
            </select>
          </label>
        ` : ''}
        <label class="field">Технологичен резерв за кант (%)
          <input type="number" min="0" max="40" value="${s.edgeWastePct}" data-set-field="edgeWastePct" />
        </label>
      </div>

      ${(() => {
        const aiCfg = loadAiSettings();
        return `
          <div class="sec-title">🤖 AI Конструктор (Gemini API — само локално)</div>
          <div style="display:flex;flex-direction:column;gap:7px;">
            <label class="field">Gemini API ключ (пази се само в localStorage)
              <input type="password" value="${escHtml(aiCfg.apiKey)}" placeholder="AIza..." autocomplete="off" data-ai-cfg="apiKey" />
            </label>
            <div class="field">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                <span>Gemini модел</span>
                <button type="button" class="btn btn-xs" data-ai-refresh-models="1">🔄 Обнови моделите</button>
              </div>
              <input type="text" list="ai-models-list" value="${escHtml(aiCfg.model)}" placeholder="${DEFAULT_GEMINI_MODEL}" data-ai-cfg="model" />
            </div>
            <div style="font-size:10.5px;color:var(--muted);">
              Ключът никога не се изнася в JSON файловете на проектите. Без ключ можете да ползвате Режим Б (копиране на промпт).
            </div>
          </div>
        `;
      })()}
    `;
  }

  /* === ТАБ 2: ДЕТАЙЛИ И КАНТ === */
  _renderPartsTab() {
    const state = this.store.state;
    const { parts, pricing } = this.cache;
    const scope = state.ui.partsScope || 'all';
    const filtered = scope === 'active' && state.ui.selectedCabId
      ? parts.filter(p => p.cabId === state.ui.selectedCabId)
      : parts;

    const totalPieces = filtered.reduce((a, p) => a + p.qty, 0);
    const totalM2 = filtered.reduce((a, p) => a + p.areaM2, 0);

    const sideBtn = (p, side, lbl) => {
      const v = num(p.edge?.[side], 0);
      const cls = v >= 1.5 ? 'ebtn e20' : (v > 0 ? 'ebtn e08' : 'ebtn');
      const txt = v >= 1.5 ? '2' : (v > 0 ? '0.8' : '—');
      return `<button class="${cls}" data-cycle-edge="${p.key}" data-edge-side="${side}">${lbl}:${txt}</button>`;
    };

    const el = document.getElementById('tab-parts');
    el.innerHTML = `
      <div class="kpi-grid">
        <div class="kpi-box"><div class="k-lbl">Общо детайли</div><div class="k-val">${totalPieces} бр.</div></div>
        <div class="kpi-box"><div class="k-lbl">Нетна площ детайли</div><div class="k-val" style="color:var(--blue);">${totalM2.toFixed(2)} м²</div></div>
        <div class="kpi-box"><div class="k-lbl">Кант 0.8 мм (+${state.settings.edgeWastePct}% резерв)</div><div class="k-val" style="color:var(--accent);">${pricing.edge08Lm.toFixed(2)} м</div></div>
        <div class="kpi-box"><div class="k-lbl">Кант 2.0 мм (+${state.settings.edgeWastePct}% резерв)</div><div class="k-val" style="color:var(--green);">${pricing.edge20Lm.toFixed(2)} м</div></div>
      </div>

      <div class="export-bar">
        <strong style="font-size:11.5px;color:var(--muted);">🏭 Производствени и CNC експорти:</strong>
        <button class="btn btn-xs btn-gold" data-exp="labels-pdf">🏷️ PDF Етикети (A4)</button>
        <button class="btn btn-xs btn-blue" data-exp="drilling-pdf">🔩 PDF Отвори (Сис. 32)</button>
        <button class="btn btn-xs btn-purple" data-exp="cnc-dxf">⚙️ DXF за CNC</button>
        <button class="btn btn-xs btn-green" data-exp="csv-cut">📊 CSV Приспаднати кантове</button>
        <button class="btn btn-xs" data-exp="csv-fin">📊 CSV Крайни размери</button>
        <button class="btn btn-xs" data-exp="csv-supplier">📋 Бланка Стилекс / JAF / Димат</button>
      </div>

      <div class="card">
        <div class="card-hdr">
          <h2>➕ Добави свободен / нестандартен детайл</h2>
          <span class="badge badge-muted">Привързаните детайли се копират и трият заедно с модула</span>
        </div>
        <div style="display:grid;grid-template-columns:1.4fr 1.1fr 1.2fr 0.7fr 0.7fr 0.55fr auto;gap:7px;align-items:end;">
          <label class="field">Име на детайла<input type="text" id="new-cp-name" placeholder="напр. Странична бленда / Полица" /></label>
          <label class="field">Модул
            <select id="new-cp-cab">
              ${state.cabinets.map(c => `<option value="${c.id}" ${c.id === state.ui.selectedCabId ? 'selected' : ''}>${escHtml(c.name)}</option>`).join('')}
              <option value="">Общ (към проекта)</option>
            </select>
          </label>
          <label class="field">Материал
            <select id="new-cp-mat">${this._matOptions(state.materials, state.settings.defaultBodyMatId)}</select>
          </label>
          <label class="field">Д (мм)<input type="number" id="new-cp-len" value="720" min="20" max="4100" /></label>
          <label class="field">Ш (мм)<input type="number" id="new-cp-wid" value="300" min="20" max="2500" /></label>
          <label class="field">Бр.<input type="number" id="new-cp-qty" value="1" min="1" max="50" /></label>
          <button class="btn btn-gold" id="btn-add-cp">+ Добави</button>
        </div>
      </div>

      <div class="card">
        <div class="card-hdr">
          <h2>📋 Спецификация на детайли и кантиране (0.8 мм / 2 мм)</h2>
          <div class="toolbar-group">
            <button class="btn btn-xs" id="btn-bulk-doors-2mm">🚪 Всички врати и чела = 4×2 мм</button>
            <button class="btn btn-xs" data-sel-sides="1" title="Задай 1 страна 0.8 мм на избрания ред">Избран: 1 стр.</button>
            <button class="btn btn-xs" data-sel-sides="2">2 стр.</button>
            <button class="btn btn-xs" data-sel-sides="3">3 стр.</button>
            <button class="btn btn-xs" data-sel-sides="4">4 стр.</button>
            <select id="sel-parts-scope" style="width:auto;">
              <option value="all" ${scope === 'all' ? 'selected' : ''}>Всички модули</option>
              <option value="active" ${scope === 'active' ? 'selected' : ''}>Само избрания модул</option>
            </select>
          </div>
        </div>

        <div class="table-wrap">
          <table class="cad-table">
            <thead>
              <tr>
                <th>№</th>
                <th>Модул</th>
                <th>Детайл</th>
                <th>Материал</th>
                <th class="num">Разкрой (мм)</th>
                <th class="num">Готов (мм)</th>
                <th class="num">Бр.</th>
                <th>Кант (клик: — / 0.8 / 2 мм)</th>
                <th class="num">0.8 мм</th>
                <th class="num">2 мм</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              ${filtered.map(p => `
                <tr class="${state.ui.selectedPartKey === p.key ? 'row-selected' : ''}" data-select-part-row="${p.key}" data-part-cab="${p.cabId}">
                  <td><strong style="color:var(--accent);">#${p.partNo || ''}</strong></td>
                  <td>${escHtml(p.cabName)}</td>
                  <td><strong>${escHtml(p.partName)}</strong> ${p.isCustom ? '<span class="badge badge-blue">свободен</span>' : ''}</td>
                  <td><span class="mat-swatch" style="background:${p.color};"></span>${escHtml(p.matName)}</td>
                  <td class="num"><strong style="color:var(--accent);">${p.cutLen} × ${p.cutWid}</strong></td>
                  <td class="num" style="color:var(--muted);">${p.finLen} × ${p.finWid}</td>
                  <td class="num"><strong>${p.qty}</strong></td>
                  <td>
                    ${p.matCategory !== 'hdf' && p.matCategory !== 'glass' ? `
                      <div class="edge-group">
                        ${sideBtn(p, 'l1', 'Д1')}
                        ${sideBtn(p, 'l2', 'Д2')}
                        ${sideBtn(p, 'w1', 'Ш1')}
                        ${sideBtn(p, 'w2', 'Ш2')}
                      </div>
                    ` : '<span class="badge badge-muted">без кант</span>'}
                  </td>
                  <td class="num">${p.edge08Lm.toFixed(2)} м</td>
                  <td class="num">${p.edge20Lm.toFixed(2)} м</td>
                  <td class="num">${p.isCustom ? `<button class="btn btn-xs btn-red" data-del-cp="${p.key}">✕</button>` : ''}</td>
                </tr>
              `).join('') || `<tr><td colspan="11" style="text-align:center;color:var(--muted);padding:18px;">Няма детайли в проекта.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  /* === ТАБ 3: ОПТИМАЛЕН ГИЛОТИНЕН РАЗКРОЙ + ДЕТАЙЛИ И КАНТ НА ЕДНО МЯСТО === */
  _renderNestingTab() {
    const state = this.store.state;
    const s = state.settings;
    const { nestParts: parts, nesting, pricing } = this.cache;
    const rooms = state.rooms || [];
    const roomFilter = state.ui.roomFilterId || 'all';
    const e08Sum = parts.reduce((a, p) => a + num(p.edge08Lm, 0), 0);
    const e20Sum = parts.reduce((a, p) => a + num(p.edge20Lm, 0), 0);
    const e08Net = parts.reduce((a, p) => a + num(p.edge08Net, 0), 0);
    const e20Net = parts.reduce((a, p) => a + num(p.edge20Net, 0), 0);

    const fmtEdge4 = (e) => {
      if (!e) return '—';
      const f = (v) => v >= 1.5 ? '2' : (v > 0 ? String(v) : '—');
      return `Д1:${f(e.l1)} · Д2:${f(e.l2)} · Ш1:${f(e.w1)} · Ш2:${f(e.w2)}`;
    };

    const el = document.getElementById('tab-nesting');
    el.innerHTML = `
      ${rooms.length > 1 ? `
        <div class="export-bar" style="justify-content:space-between;">
          <div class="toolbar-group">
            <strong style="font-size:11.5px;color:var(--muted);">🏠 Обхват на разкроя:</strong>
            <button class="btn btn-xs btn-toggle-gold ${roomFilter === 'all' ? 'active' : ''}" data-nest-room="all">Всички стаи (Общ разкрой — пести плочи!)</button>
            ${rooms.map(r => `<button class="btn btn-xs btn-toggle-gold ${roomFilter === r.id ? 'active' : ''}" data-nest-room="${r.id}">${escHtml(r.name)}</button>`).join('')}
          </div>
          <span class="badge badge-green">Еднаквите материали от всички стаи се обединяват в общи плочи</span>
        </div>
      ` : ''}

      <div class="kpi-grid">
        <div class="kpi-box">
          <div class="k-lbl">Необходими плоскости</div>
          <div class="k-val" style="color:var(--accent);">${nesting.totalSheets} листа</div>
          ${nesting.totalSavedSheets > 0 ? `<div style="font-size:10.5px;color:var(--green);font-weight:700;">⚡ Спестени ${nesting.totalSavedSheets} листа чрез оптимизация!</div>` : ''}
        </div>
        <div class="kpi-box"><div class="k-lbl">Средна използваемост / Фира</div><div class="k-val" style="color:var(--green);">${nesting.overallUtilPct}% <span style="font-size:13px;color:var(--red);">/ ${nesting.overallWastePct}%</span></div></div>
        <div class="kpi-box"><div class="k-lbl">Общо кант 0.8 мм (+${s.edgeWastePct}%)</div><div class="k-val" style="color:var(--accent);">${e08Sum.toFixed(2)} м</div><div style="font-size:10.5px;color:var(--muted);">нето: ${e08Net.toFixed(2)} м</div></div>
        <div class="kpi-box"><div class="k-lbl">Общо кант 2.0 мм (+${s.edgeWastePct}%)</div><div class="k-val" style="color:var(--blue);">${e20Sum.toFixed(2)} м</div><div style="font-size:10.5px;color:var(--muted);">нето: ${e20Net.toFixed(2)} м</div></div>
        <div class="kpi-box"><div class="k-lbl">Годни остатъци</div><div class="k-val" style="color:var(--text);">${nesting.offcuts.length} бр.</div></div>
      </div>

      ${nesting.unplaced.length ? `
        <div class="alert-warn">
          <strong>⚠️ Внимание: ${nesting.unplaced.length} детайла не се побират върху избрания формат на плочата!</strong>
          <ul style="margin:5px 0 0 18px;padding:0;">
            ${nesting.unplaced.map(u => `<li>${escHtml(u.cabName)} — ${escHtml(u.partName)}: <strong>${u.cutLen}×${u.cutWid} мм</strong> (Лист ${escHtml(u.matName)}: ${u.sheetL}×${u.sheetW} мм)</li>`).join('')}
          </ul>
        </div>
      ` : ''}

      <div class="card">
        <div class="card-hdr">
          <h2>📦 Необходими плоскости по материал и дебелина</h2>
          <div class="toolbar-group">
            <button class="btn btn-xs ${!s.respectGrain ? 'btn-green' : 'btn-gold'}" id="btn-max-optimize" title="Разрешава завъртане на 90° за абсолютно минимален брой плоскости">
              ${!s.respectGrain ? '✅ Макс. икономия (завъртане 90° активна)' : '🚀 Макс. оптимизация (опитай с по-малко плочи)'}
            </button>
            <button class="btn btn-xs btn-blue" data-exp="labels-pdf">🏷️ PDF Етикети</button>
            <button class="btn btn-xs btn-green" data-exp="csv-cut">📊 CSV за рязане</button>
            <button class="btn btn-xs btn-purple" id="btn-nest-pdf-prod">🏭 PDF Карти разкрой</button>
          </div>
        </div>
        <div class="table-wrap">
          <table class="cad-table">
            <thead>
              <tr><th>Материал / Декор</th><th>Предназначение / Надпис</th><th class="num">Дебелина</th><th class="num">Нужни плочи</th><th class="num">Използваемост</th><th class="num">Цена (€)</th><th>Отделен PDF</th></tr>
            </thead>
            <tbody>
              ${nesting.groups.map(g => `
                <tr>
                  <td><span class="mat-swatch" style="background:${g.mat.color};"></span><strong>${escHtml(g.mat.name)}</strong> ${g.savedSheets > 0 ? `<span class="badge badge-green">-${g.savedSheets} лист</span>` : ''}</td>
                  <td style="font-size:11.5px;color:var(--text-dim);">${escHtml(g.mat.roleNote || '—')}</td>
                  <td class="num">${g.mat.thickness} мм</td>
                  <td class="num"><strong style="color:var(--accent);font-size:13.5px;">${g.sheetCount} бр.</strong></td>
                  <td class="num"><span class="badge ${g.avgUtilPct >= 70 ? 'badge-green' : 'badge-muted'}">${g.avgUtilPct}%</span></td>
                  <td class="num"><strong>${fmtEur(g.sheetCount * num(g.mat.pricePerSheet, 0))}</strong></td>
                  <td><button class="btn btn-xs btn-blue" data-pdf-mat="${g.matId}" title="Изтегли отделен PDF разкрой само за този цвят и предназначение">📄 PDF само този</button></td>
                </tr>
              `).join('') || `<tr><td colspan="7" style="text-align:center;color:var(--muted);">Няма детайли за разкрой.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-hdr">
          <h2>✂️ Детайли за рязане и колко кант изисква всеки детайл</h2>
          <span class="badge badge-muted">Общо ${parts.reduce((a, p) => a + p.qty, 0)} бр. детайли • Кант 0.8 мм: ${pricing.edge08Lm.toFixed(2)} м • Кант 2 мм: ${pricing.edge20Lm.toFixed(2)} м</span>
        </div>
        <div class="table-wrap">
          <table class="cad-table">
            <thead>
              <tr>
                <th>Модул</th>
                <th>Детайл</th>
                <th>Материал</th>
                <th class="num">Размер за рязане (ПДЧ)</th>
                <th class="num">Бр.</th>
                <th>Кант по 4-те страни</th>
                <th class="num">Кант 0.8 мм</th>
                <th class="num">Кант 2 мм</th>
              </tr>
            </thead>
            <tbody>
              ${parts.map(p => `
                <tr>
                  <td>${escHtml(p.cabName)}</td>
                  <td><strong>${escHtml(p.partName)}</strong></td>
                  <td><span class="mat-swatch" style="background:${p.color};"></span>${escHtml(p.matName)}</td>
                  <td class="num"><strong style="color:var(--accent);">${p.cutLen} × ${p.cutWid} мм</strong></td>
                  <td class="num"><strong>${p.qty}</strong></td>
                  <td style="font-size:11px;color:var(--text-dim);">${p.matCategory !== 'hdf' && p.matCategory !== 'glass' ? fmtEdge4(p.edge) : 'без кант'}</td>
                  <td class="num">${p.edge08Lm > 0 ? `<strong>${p.edge08Lm.toFixed(2)} м</strong>` : '—'}</td>
                  <td class="num">${p.edge20Lm > 0 ? `<strong style="color:var(--blue);">${p.edge20Lm.toFixed(2)} м</strong>` : '—'}</td>
                </tr>
              `).join('') || `<tr><td colspan="8" style="text-align:center;color:var(--muted);">Няма детайли.</td></tr>`}
              ${parts.length ? `
                <tr style="background:var(--bg-elev);font-weight:800;">
                  <td colspan="6" style="text-align:right;">ОБЩО КАНТ (+${s.edgeWastePct}% технологичен резерв):</td>
                  <td class="num" style="color:var(--accent);">${pricing.edge08Lm.toFixed(2)} м</td>
                  <td class="num" style="color:var(--blue);">${pricing.edge20Lm.toFixed(2)} м</td>
                </tr>
              ` : ''}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-hdr">
          <h2>⚙️ Параметри на форматния циркуляр (Гилотинен разкрой)</h2>
          <div class="toolbar-group">
            <select id="sel-sheet-preset" style="width:auto;">
              <option value="">Приложи стандарт на всички ПДЧ/МДФ...</option>
              ${SHEET_PRESETS.map(p => `<option value="${p.id}">${escHtml(p.name)}</option>`).join('')}
            </select>
          </div>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:8px;margin-bottom:8px;">
          <label class="field">Ширина на срез / Kerf (мм)<input type="number" min="0" max="10" step="0.5" value="${s.kerf}" data-set-field="kerf" /></label>
          <label class="field">Обрязване край / Trim (мм)<input type="number" min="0" max="40" step="1" value="${s.trimMargin}" data-set-field="trimMargin" /></label>
          <label class="field">Посока на гилотинен ряз
            <select data-set-field="cutStrategy">
              <option value="auto" ${s.cutStrategy === 'auto' ? 'selected' : ''}>Авто (най-малко плочи и фира)</option>
              <option value="length" ${s.cutStrategy === 'length' ? 'selected' : ''}>Първи ряз по дължина</option>
              <option value="width" ${s.cutStrategy === 'width' ? 'selected' : ''}>Първи ряз по ширина</option>
            </select>
          </label>
          <label class="field">Мин. годен остатък Д (мм)<input type="number" min="100" max="1500" step="50" value="${s.offcutMinW}" data-set-field="offcutMinW" /></label>
          <label class="field">Мин. годен остатък Ш (мм)<input type="number" min="100" max="1500" step="50" value="${s.offcutMinH}" data-set-field="offcutMinH" /></label>
        </div>
        <div style="display:flex;gap:14px;flex-wrap:wrap;">
          <label class="chk"><input type="checkbox" ${s.respectGrain ? 'checked' : ''} data-set-chk="respectGrain" />Спазвай / заключи посоката на фладера при дървесни декори</label>
          <label class="chk"><input type="checkbox" ${s.allowRotateNonGrain ? 'checked' : ''} data-set-chk="allowRotateNonGrain" />Разреши завъртане на 90° за едноцветни плоскости</label>
        </div>
      </div>

      <div class="card">
        <div class="card-hdr">
          <h2>🪵 Каталог материали, формати и цени (€ / лист)</h2>
          <button class="btn btn-xs btn-gold" id="btn-add-material">+ Нов материал</button>
        </div>
        <div class="table-wrap">
          <table class="cad-table">
            <thead>
              <tr>
                <th>Цвят</th>
                <th>Име на декора</th>
                <th>Предназначение (напр. Врати Хол / Корпус)</th>
                <th>Тип</th>
                <th>Дебелина</th>
                <th class="num">Лист Д</th>
                <th class="num">Лист Ш</th>
                <th class="num">Цена (€)</th>
                <th>Фладер</th>
              </tr>
            </thead>
            <tbody>
              ${state.materials.map(m => `
                <tr>
                  <td><input type="color" value="${m.color}" data-mat-id="${m.id}" data-mat-field="color" style="width:34px;height:26px;" /></td>
                  <td><input type="text" value="${escHtml(m.name)}" data-mat-id="${m.id}" data-mat-field="name" /></td>
                  <td><input type="text" value="${escHtml(m.roleNote || '')}" placeholder="напр. Врати Хол / Корпус..." data-mat-id="${m.id}" data-mat-field="roleNote" /></td>
                  <td><span class="badge badge-muted">${categoryLabel(m.category)}</span></td>
                  <td>
                    <select data-mat-id="${m.id}" data-mat-field="thickness" style="width:74px;">
                      ${STANDARD_THICKNESSES.map(t => `<option value="${t}" ${num(m.thickness) === t ? 'selected' : ''}>${t} мм</option>`).join('')}
                    </select>
                  </td>
                  <td class="num"><input type="number" min="400" max="5000" value="${m.sheetL}" data-mat-id="${m.id}" data-mat-field="sheetL" style="width:76px;text-align:right;" /></td>
                  <td class="num"><input type="number" min="300" max="2600" value="${m.sheetW}" data-mat-id="${m.id}" data-mat-field="sheetW" style="width:74px;text-align:right;" /></td>
                  <td class="num"><input type="number" min="0" step="0.5" value="${m.pricePerSheet}" data-mat-id="${m.id}" data-mat-field="pricePerSheet" style="width:70px;text-align:right;" /></td>
                  <td><input type="checkbox" ${m.hasGrain ? 'checked' : ''} data-mat-id="${m.id}" data-mat-chk="hasGrain" /></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>

      ${nesting.groups.map(g => `
        <div class="card">
          <div class="card-hdr">
            <h2><span class="mat-swatch" style="background:${g.mat.color};"></span>${escHtml(g.mat.name)}${g.mat.roleNote ? ` — <span style="color:var(--accent);">${escHtml(g.mat.roleNote)}</span>` : ''} (${g.mat.thickness} мм • ${g.sheetCount} листа)</h2>
            <div class="toolbar-group">
              <button class="btn btn-xs btn-blue" data-pdf-mat="${g.matId}">📄 PDF само този материал</button>
              <span class="badge badge-green">Използваемост: ${g.avgUtilPct}%</span>
              <span class="badge badge-red">Фира: ${g.avgWastePct}%</span>
              <span class="badge badge-muted">Тествани ${g.testedStrategies || 30} алгоритъма</span>
            </div>
          </div>
          ${g.sheets.map(sh => `
            <div class="sheet-card">
              <div class="sheet-hdr">
                <strong>Лист № ${sh.index} / ${g.sheetCount} — ${sh.sheetL} × ${sh.sheetW} мм (${sh.placed.length} детайла)</strong>
                <span>Използваемост: <strong>${sh.utilPct}%</strong> (${sh.usedM2} м²) • Фира: ${sh.wastePct}%</span>
              </div>
              ${renderSheetSvg(sh, g.mat)}
            </div>
          `).join('')}
        </div>
      `).join('') || `<div class="card" style="text-align:center;color:var(--muted);padding:24px;">Няма детайли за разкрой.</div>`}

      ${nesting.offcuts.length ? `
        <div class="card">
          <div class="card-hdr">
            <h2>♻️ Годни остатъци за повторна употреба (≥ ${s.offcutMinW}×${s.offcutMinH} мм)</h2>
          </div>
          <div class="table-wrap">
            <table class="cad-table">
              <thead><tr><th>№</th><th>Материал</th><th class="num">Лист</th><th class="num">Размер (мм)</th><th class="num">Площ (м²)</th></tr></thead>
              <tbody>
                ${nesting.offcuts.map((o, i) => `
                  <tr>
                    <td>${i + 1}</td>
                    <td>${escHtml(o.matName)}</td>
                    <td class="num">№ ${o.sheetIndex}</td>
                    <td class="num"><strong>${o.w} × ${o.h} мм</strong></td>
                    <td class="num">${o.areaM2} м²</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      ` : ''}
    `;
  }

  /* === ТАБ 4: ОБКОВ, СКРИТИ ФИРМЕНИ РАЗХОДИ И ОФЕРТА (€) === */
  _renderQuoteTab() {
    const state = this.store.state;
    const s = state.settings;
    const comp = state.company || {};
    const hc = state.hiddenCosts || {};
    const { pricing } = this.cache;
    const viewMode = state.ui.pricingView || 'internal';

    const el = document.getElementById('tab-quote');
    el.innerHTML = `
      <div class="card">
        <div class="card-hdr">
          <h2>📁 Данни за проекта и клиента (синхронизирани с Оферта и Договор)</h2>
          <button class="btn btn-xs btn-blue" data-jump-tab="legal">📜 Към Договор, Анекс и Протокол →</button>
        </div>
        <div class="grid-4" style="margin-bottom:8px;">
          <label class="field">Име на проекта<input type="text" value="${escHtml(state.meta.projectName)}" data-meta-field="projectName" /></label>
          <label class="field">Клиент (Възложител)<input type="text" value="${escHtml(state.meta.clientName)}" data-meta-field="clientName" /></label>
          <label class="field">Телефон клиент<input type="text" value="${escHtml(state.meta.clientPhone)}" data-meta-field="clientPhone" /></label>
          <label class="field">Номер на оферта<input type="text" value="${escHtml(state.meta.offerNumber || '')}" data-meta-field="offerNumber" /></label>
        </div>
        <div style="display:grid;grid-template-columns:1.2fr 1fr 110px 110px;gap:8px;">
          <label class="field">Адрес на обекта<input type="text" value="${escHtml(state.meta.siteAddress || '')}" placeholder="гр., ул., №, ап." data-meta-field="siteAddress" /></label>
          <label class="field">Условия и бележки за офертата<input type="text" value="${escHtml(state.meta.notes)}" data-meta-field="notes" /></label>
          <label class="field">Отстъпка (%)<input type="number" min="0" max="50" step="0.5" value="${num(state.meta.discountPct, 0)}" data-meta-field="discountPct" /></label>
          <label class="field">Валидност (дни)<input type="number" min="1" max="180" value="${state.meta.offerValidityDays || 14}" data-meta-field="offerValidityDays" /></label>
        </div>
      </div>

      <div class="quote-grid">
        <div>
          <div class="card">
            <div class="card-hdr">
              <h2>🔩 Обков, механизми и крепежи (€)</h2>
              <div class="toolbar-group">
                <label class="chk" style="margin-right:6px;">
                  <input type="checkbox" ${state.hardwareAutoSync ? 'checked' : ''} id="chk-hw-autosync" />Автоматично (Blum)
                </label>
                <button class="btn btn-xs btn-green" id="btn-hw-recalc">🪄 Преизчисли</button>
                <button class="btn btn-xs btn-gold" id="btn-hw-add">+ Позиция</button>
              </div>
            </div>

            <div class="table-wrap">
              <table class="cad-table">
                <thead>
                  <tr>
                    <th>Позиция</th>
                    <th class="num">Кол.</th>
                    <th>Мярка</th>
                    <th class="num">Ед. цена (€)</th>
                    <th class="num">Сума (€)</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  ${(state.hardware || []).map(h => `
                    <tr>
                      <td><input type="text" value="${escHtml(h.name)}" data-hw-id="${h.id}" data-hw-field="name" /></td>
                      <td class="num"><input type="number" min="0" step="1" value="${h.qty}" data-hw-id="${h.id}" data-hw-field="qty" style="width:66px;text-align:right;" /></td>
                      <td><input type="text" value="${escHtml(h.unit || 'бр.')}" data-hw-id="${h.id}" data-hw-field="unit" style="width:58px;" /></td>
                      <td class="num"><input type="number" min="0" step="0.1" value="${h.price}" data-hw-id="${h.id}" data-hw-field="price" style="width:74px;text-align:right;" /></td>
                      <td class="num"><strong>${fmtEur(num(h.qty) * num(h.price))}</strong></td>
                      <td class="num"><button class="btn btn-xs btn-red" data-del-hw="${h.id}">✕</button></td>
                    </tr>
                  `).join('') || `<tr><td colspan="6" style="text-align:center;color:var(--muted);padding:14px;">Няма обков.</td></tr>`}
                </tbody>
              </table>
            </div>

            <div class="sec-title">Ценови ставки за калкулацията (€)</div>
            <div class="grid-3" style="margin-bottom:7px;">
              <label class="field">Кант 0.8 мм (€/м)<input type="number" min="0" step="0.05" value="${s.edge08Price}" data-set-field="edge08Price" /></label>
              <label class="field">Кант 2.0 мм (€/м)<input type="number" min="0" step="0.05" value="${s.edge20Price}" data-set-field="edge20Price" /></label>
              <label class="field">Рязане (€/лист)<input type="number" min="0" step="0.5" value="${s.cutServicePerSheet}" data-set-field="cutServicePerSheet" /></label>
            </div>
            <div class="grid-3" style="margin-bottom:6px;">
              <label class="field">Доставка (€)<input type="number" min="0" step="5" value="${s.transportCost}" data-set-field="transportCost" /></label>
              <label class="field">Базов труд / монтаж (%)<input type="number" min="0" max="200" step="5" value="${s.laborPct}" data-set-field="laborPct" /></label>
              <label class="field">Търг. надценка (%)<input type="number" min="0" max="200" step="5" value="${s.marginPct}" data-set-field="marginPct" /></label>
            </div>
            <label class="chk"><input type="checkbox" ${s.vatEnabled ? 'checked' : ''} data-set-chk="vatEnabled" />Включи ДДС (20%) в клиентската оферта и договора</label>
          </div>

          ${viewMode === 'internal' ? `
            <div class="card">
              <div class="card-hdr">
                <h2>🏢 Фирмени настройки (Изпълнител — запазени локално)</h2>
                <span class="badge badge-muted">Само вътрешни + Договор</span>
              </div>
              <div class="grid-3" style="margin-bottom:7px;">
                <label class="field">Фирма<input type="text" value="${escHtml(comp.name || '')}" data-comp-field="name" /></label>
                <label class="field">Град<input type="text" value="${escHtml(comp.city || '')}" data-comp-field="city" /></label>
                <label class="field">Управител / МОЛ<input type="text" value="${escHtml(comp.manager || '')}" data-comp-field="manager" /></label>
              </div>
              <div class="grid-3" style="margin-bottom:7px;">
                <label class="field">Телефон<input type="text" value="${escHtml(comp.phone || '')}" data-comp-field="phone" /></label>
                <label class="field">ЕИК<input type="text" value="${escHtml(comp.eik || '')}" placeholder="9 или 13 цифри" data-comp-field="eik" /></label>
                <label class="field">Имейл<input type="text" value="${escHtml(comp.email || '')}" placeholder="office@..." data-comp-field="email" /></label>
              </div>
              <div class="grid-2">
                <label class="field">Месечни фирмени разходи (€/мес.)<input type="number" min="0" step="10" value="${num(comp.monthlyOverhead, 250)}" data-comp-field="monthlyOverhead" /></label>
                <label class="field">Работни дни в месеца (дни)<input type="number" min="1" max="31" value="${num(comp.billableDays, 20)}" data-comp-field="billableDays" /></label>
              </div>
              <div style="font-size:11px;color:var(--muted);margin-top:5px;">
                Фирмен разход на 1 работен ден: <strong>${fmtEur(pricing.dailyOverhead)}</strong> / ден
              </div>
            </div>
          ` : ''}
        </div>

        <div class="card">
          <div class="card-hdr">
            <h2>💶 Финансов преглед (€)</h2>
            <div class="toolbar-group">
              <button class="btn btn-xs btn-toggle-gold ${viewMode === 'internal' ? 'active' : ''}" data-pricing-view="internal">🔒 Вътрешна калкулация</button>
              <button class="btn btn-xs btn-toggle-gold ${viewMode === 'client' ? 'active' : ''}" data-pricing-view="client">📄 Клиентска оферта</button>
            </div>
          </div>

          ${viewMode === 'internal' ? `
            <div class="offer-panel">
              <div style="font-size:11px;font-weight:800;color:var(--muted);text-transform:uppercase;margin-bottom:6px;">🔒 Вътрешна себестойност (100% невидима за клиента)</div>
              ${pricing.materialLines.map(ml => `
                <div class="offer-row"><span>${escHtml(ml.name)} (${ml.sheets} л. × ${fmtEur(ml.unitPrice)})</span><strong>${fmtEur(ml.total)}</strong></div>
              `).join('')}
              <div class="offer-row"><span>Услуга разкрой (${pricing.totalSheets} л. × ${fmtEur(s.cutServicePerSheet)})</span><strong>${fmtEur(pricing.costCutting)}</strong></div>
              <div class="offer-row"><span>Кант 0.8 мм (${pricing.edge08Lm} м) + 2 мм (${pricing.edge20Lm} м)</span><strong>${fmtEur(pricing.costEdging)}</strong></div>
              <div class="offer-row"><span>Обков и крепежи (${(state.hardware || []).length} поз.)</span><strong>${fmtEur(pricing.costHardware)}</strong></div>
              <div class="offer-row"><span>Доставка / транспорт</span><strong>${fmtEur(pricing.costTransport)}</strong></div>
              <div class="offer-row" style="border-top:1px dashed var(--border);margin-top:5px;padding-top:6px;">
                <span><strong>Материали и разкрой (без промяна):</strong></span><strong>${fmtEur(pricing.costMaterialsDirect)}</strong>
              </div>
              <div class="offer-row" style="color:var(--blue);"><span>Базов труд (+${s.laborPct}%${pricing.weekendPct > 0 ? `, уикенд +${pricing.weekendPct}%` : ''})</span><strong>${fmtEur(pricing.baseLabor)}</strong></div>
              ${pricing.hiddenSum > 0 ? `<div class="offer-row" style="color:#d8b4fe;"><span>Скрити фирмени разходи (само в труда)</span><strong>+${fmtEur(pricing.hiddenSum)}</strong></div>` : ''}
              <div class="offer-row" style="color:var(--blue);"><span><strong>Ефективен труд (×${pricing.laborMult.toFixed(3)})</strong></span><strong>${fmtEur(pricing.laborCost)}</strong></div>
              ${pricing.marginAmount > 0 ? `<div class="offer-row" style="color:var(--green);"><span>Търговска надценка (+${s.marginPct}%)</span><strong>+${fmtEur(pricing.marginAmount)}</strong></div>` : ''}
              ${pricing.discountAmount > 0 ? `<div class="offer-row" style="color:var(--red);"><span>Отстъпка (-${pricing.discountPct}%)</span><strong>-${fmtEur(pricing.discountAmount)}</strong></div>` : ''}
              ${s.vatEnabled ? `<div class="offer-row"><span>ДДС (20%)</span><strong>+${fmtEur(pricing.vatAmount)}</strong></div>` : ''}
              <div class="offer-grand">
                <span>КРАЙНА ЦЕНА ЗА КЛИЕНТА:</span>
                <span class="grand-val">${fmtEur(pricing.clientTotal)}</span>
              </div>
            </div>

            <!-- СКРИТО РАЗПРЕДЕЛЕНИЕ САМО В ТРУДА (1:1 с FixBuild v4.8.6) -->
            <div class="private-box">
              <div style="font-weight:800;font-size:12.5px;color:#d8b4fe;margin-bottom:6px;">🕵️ Скрито разпределение само в труда (невидимо за клиента)</div>
              <div class="hidden-row">
                <label class="chk"><input type="checkbox" ${hc.weekendEnabled ? 'checked' : ''} data-hc-chk="weekendEnabled" />Уикенд / спешна надбавка (%)</label>
                <input type="number" min="0" max="200" step="5" value="${num(hc.weekendPct, 0)}" data-hc-field="weekendPct" ${!hc.weekendEnabled ? 'disabled' : ''} />
                <span style="font-size:11px;color:var(--muted);">×${pricing.weekendMult.toFixed(2)}</span>
              </div>
              <div class="hidden-row">
                <label class="chk"><input type="checkbox" ${hc.unforeseenEnabled ? 'checked' : ''} data-hc-chk="unforeseenEnabled" />Непредвидени (% от базовия труд)</label>
                <input type="number" min="0" max="100" step="1" value="${num(hc.unforeseenPct, 10)}" data-hc-field="unforeseenPct" ${!hc.unforeseenEnabled ? 'disabled' : ''} />
                <strong style="font-size:11.5px;">+${fmtEur(pricing.unforeseen)}</strong>
              </div>
              <div class="hidden-row">
                <div>
                  <label class="chk"><input type="checkbox" ${hc.generalEnabled ? 'checked' : ''} data-hc-chk="generalEnabled" />Организация (€)</label>
                  <div style="font-size:10px;color:var(--muted);padding-left:20px;">По избор: оглед, замерване, координация, консумативи (ако не е отметнато = 0 €)</div>
                </div>
                <input type="number" min="0" step="5" value="${num(hc.generalEur, 0)}" data-hc-field="generalEur" ${!hc.generalEnabled ? 'disabled' : ''} />
                <strong style="font-size:11.5px;">+${fmtEur(pricing.generalEur)}</strong>
              </div>
              <div class="hidden-row">
                <label class="chk"><input type="checkbox" ${hc.fuelEnabled ? 'checked' : ''} data-hc-chk="fuelEnabled" />Транспорт и гориво (€)</label>
                <input type="number" min="0" step="5" value="${num(hc.fuelEur, 0)}" data-hc-field="fuelEur" ${!hc.fuelEnabled ? 'disabled' : ''} />
                <strong style="font-size:11.5px;">+${fmtEur(pricing.fuelEur)}</strong>
              </div>
              <div style="padding-top:6px;">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;">
                  <label class="chk"><input type="checkbox" ${hc.overheadEnabled ? 'checked' : ''} data-hc-chk="overheadEnabled" /><strong>Фирмени разходи / режийни (€)</strong></label>
                  <strong style="font-size:12px;color:#d8b4fe;">+${fmtEur(pricing.companyOverhead)}</strong>
                </div>
                ${hc.overheadEnabled ? `
                  <div class="grid-3" style="margin-bottom:4px;">
                    <label class="field">Режим
                      <select data-hc-field="overheadMode">
                        <option value="days" ${(hc.overheadMode || 'days') === 'days' ? 'selected' : ''}>По дни</option>
                        <option value="months" ${hc.overheadMode === 'months' ? 'selected' : ''}>По месеци</option>
                        <option value="manual" ${hc.overheadMode === 'manual' ? 'selected' : ''}>Ръчна сума (€)</option>
                      </select>
                    </label>
                    ${(hc.overheadMode || 'days') === 'days' ? `
                      <label class="field" title="Когато „Синхр. с Договора“ е включено, промяната тук обновява автоматично и срока в Договора (Чл. 4)">Дни за обекта
                        <input type="number" min="1" max="365" value="${pricing.syncedDays}" data-hc-field="companyDays" />
                      </label>
                      <div style="display:flex;align-items:flex-end;">
                        <label class="chk" style="font-size:11px;" title="Двупосочна синхронизация със срока в Договора"><input type="checkbox" ${hc.companyDaysSync !== false ? 'checked' : ''} data-hc-chk="companyDaysSync" />Синхр. с Договора</label>
                      </div>
                    ` : (hc.overheadMode === 'months' ? `
                      <label class="field">Месеци<input type="number" min="0.25" max="24" step="0.25" value="${num(hc.companyMonths, 1)}" data-hc-field="companyMonths" /></label>
                      <div style="display:flex;align-items:flex-end;font-size:11px;color:var(--muted);">× ${fmtEur(num(comp.monthlyOverhead, 250))}/мес.</div>
                    ` : `
                      <label class="field">Сума (€)<input type="number" min="0" step="10" value="${num(hc.companyManualEur, 0)}" data-hc-field="companyManualEur" /></label>
                      <div></div>
                    `)}
                  </div>
                ` : ''}
              </div>
              <div style="margin-top:8px;padding:7px 9px;border-radius:7px;background:rgba(15,23,42,0.55);border:1px solid rgba(168,85,247,0.4);font-size:11.5px;color:#e9d5ff;">
                Скрита сума в труда: <strong>+${fmtEur(pricing.hiddenSum)}</strong> • Ефективен коефициент върху труда: <strong>+${pricing.laborMultPct.toFixed(1)}%</strong> (материалите остават без промяна)
              </div>
            </div>

            <!-- ЧАСТЕН ПАНЕЛ: МОЯТА ЧИСТА ПЕЧАЛБА И НАДНИК -->
            <div class="profit-box">
              <div style="font-weight:800;font-size:12.5px;color:var(--green);margin-bottom:6px;">💰 Моята чиста печалба и надник (само за вътрешен преглед)</div>
              <div class="grid-2">
                <div style="background:rgba(15,23,42,0.45);border-radius:8px;padding:8px 10px;">
                  <div style="font-size:10.5px;color:var(--muted);">Обща чиста печалба (след всички разходи)</div>
                  <div style="font-size:19px;font-weight:900;color:var(--green);">${fmtEur(pricing.netProfitEur)}</div>
                </div>
                <div style="background:rgba(15,23,42,0.45);border-radius:8px;padding:8px 10px;">
                  <div style="font-size:10.5px;color:var(--muted);">Реален чист надник (${pricing.workDays} дни по договор)</div>
                  <div style="font-size:19px;font-weight:900;color:var(--accent);">${fmtEur(pricing.netDailyWageEur)} / ден</div>
                </div>
              </div>
              <div style="font-size:10.5px;color:var(--muted);margin-top:5px;">
                Приспада всички преки разходи (${fmtEur(pricing.realExpensesTotal)} — плочи, рязане, кант, обков, доставка, организация, гориво и фирмени режийни) от нетния приход (${fmtEur(pricing.clientNet)}).
              </div>
            </div>
          ` : `
            <div class="offer-panel">
              <div style="font-size:11px;font-weight:800;color:var(--accent);text-transform:uppercase;margin-bottom:6px;">📄 Чиста клиентска оферта (без вътрешни разходи)</div>
              <div class="offer-row"><span>Изработка на корпуси, фасади и кантиране</span><strong>${fmtEur(pricing.clientBreakdown.furniture)}</strong></div>
              <div class="offer-row"><span>Обков и механизми с плавно затваряне</span><strong>${fmtEur(pricing.clientBreakdown.hardware)}</strong></div>
              <div class="offer-row"><span>Производство, доставка и монтаж</span><strong>${fmtEur(pricing.clientBreakdown.install)}</strong></div>
              ${pricing.discountAmount > 0 ? `<div class="offer-row" style="color:var(--green);"><span>Договорена отстъпка (${pricing.discountPct}%)</span><strong>-${fmtEur(pricing.discountAmount)}</strong></div>` : ''}
              ${s.vatEnabled ? `<div class="offer-row"><span>ДДС (20%)</span><strong>${fmtEur(pricing.vatAmount)}</strong></div>` : ''}
              <div class="offer-grand">
                <span>ОБЩА СТОЙНОСТ${s.vatEnabled ? ' (С ДДС)' : ''}:</span>
                <span class="grand-val">${fmtEur(pricing.clientTotal)}</span>
              </div>
            </div>
          `}

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:12px;">
            <button class="btn btn-gold" id="btn-q-pdf-client">📄 PDF Клиентска оферта</button>
            <button class="btn btn-blue" id="btn-q-pdf-prod">🏭 PDF Производствен пакет</button>
            <button class="btn" data-exp="order-pdf">📦 PDF Заявка материали</button>
            <button class="btn" data-exp="labels-pdf">🏷️ PDF Етикети детайли</button>
            <button class="btn btn-purple" id="btn-q-viber">💜 Копирай за Viber (€)</button>
            <button class="btn btn-green" id="btn-q-csv">📊 Експорт CSV разкрой</button>
          </div>
        </div>
      </div>
    `;
  }

  /* === ТАБ 5: ДОГОВОР, АНЕКС И ПРИЕМО-ПРЕДАВАТЕЛЕН ПРОТОКОЛ === */
  _renderLegalTab() {
    const state = this.store.state;
    const legal = state.legal || {};
    const annex = legal.annex || { items: [] };
    const proto = legal.protocol || {};
    const { pricing } = this.cache;
    const sub = legal.subTab || 'contract';
    const isSmr = legal.mode === 'smr';

    const customSum = (legal.customStages || []).reduce((a, x) => a + num(x.pct, 0), 0);

    const previewHtml = sub === 'annex'
      ? buildAnnexHtml(state, pricing, 'ЕЛЕКТРОНЕН ЕКЗЕМПЛЯР')
      : (sub === 'protocol'
        ? buildProtocolHtml(state, pricing, 'ЕЛЕКТРОНЕН ЕКЗЕМПЛЯР')
        : buildContractHtml(state, pricing, 'ЕЛЕКТРОНЕН ЕКЗЕМПЛЯР'));

    const el = document.getElementById('tab-legal');
    el.innerHTML = `
      <div class="card">
        <div class="card-hdr">
          <h2>📜 Данни за Възложител, Обект и Режим на документа</h2>
          <div class="toolbar-group">
            <button class="btn btn-xs btn-toggle-gold ${!isSmr ? 'active' : ''}" data-legal-mode="furniture">🪵 Режим: Мебели и монтаж</button>
            <button class="btn btn-xs btn-toggle-gold ${isSmr ? 'active' : ''}" data-legal-mode="smr">🧱 Режим: СМР (ремонти)</button>
          </div>
        </div>
        <div style="display:grid;grid-template-columns:1.2fr 0.9fr 0.9fr 1.4fr 0.8fr 0.8fr;gap:8px;">
          <label class="field">Възложител (Име)<input type="text" value="${escHtml(state.meta.clientName || '')}" data-meta-field="clientName" /></label>
          <label class="field">ЕГН / Лична карта<input type="text" value="${escHtml(state.meta.clientEgn || '')}" placeholder="ЕГН или № ЛК" data-meta-field="clientEgn" /></label>
          <label class="field">Телефон клиент<input type="text" value="${escHtml(state.meta.clientPhone || '')}" data-meta-field="clientPhone" /></label>
          <label class="field">Адрес на обекта<input type="text" value="${escHtml(state.meta.siteAddress || '')}" placeholder="гр. Пловдив, ул. ..." data-meta-field="siteAddress" /></label>
          <label class="field">Оферта №<input type="text" value="${escHtml(state.meta.offerNumber || '')}" data-meta-field="offerNumber" /></label>
          <label class="field">Дата оферта<input type="date" value="${escHtml(state.meta.offerDate || '')}" data-meta-field="offerDate" /></label>
        </div>
      </div>

      <div class="export-bar" style="justify-content:space-between;">
        <div class="toolbar-group">
          <button class="btn btn-sm btn-toggle-gold ${sub === 'contract' ? 'active' : ''}" data-legal-sub="contract">📄 А. Договор</button>
          <button class="btn btn-sm btn-toggle-gold ${sub === 'annex' ? 'active' : ''}" data-legal-sub="annex">➕ Б. Анекс №${num(annex.number, 1)} (${(annex.items || []).length})</button>
          <button class="btn btn-sm btn-toggle-gold ${sub === 'protocol' ? 'active' : ''}" data-legal-sub="protocol">✅ В. Приемо-предавателен протокол</button>
        </div>
        <div class="toolbar-group">
          <button class="btn btn-sm btn-blue" data-print-legal="${sub}" data-copies="1">🖨️ PDF / Печат (1 екз. Електронен)</button>
          <button class="btn btn-sm btn-gold" data-print-legal="${sub}" data-copies="2">🖨️ PDF / Печат (2 екз. Възл. + Изп.)</button>
        </div>
      </div>

      <div class="legal-grid">
        <div class="card">
          ${sub === 'contract' ? `
            <div class="sec-title">Параметри на Договора</div>
            <div class="grid-2" style="margin-bottom:8px;">
              <label class="field">Дата на договора<input type="date" value="${escHtml(legal.contractDate || '')}" data-legal-field="contractDate" /></label>
              <label class="field">Гаранция (месеци)<input type="number" min="1" max="120" value="${num(legal.warrantyMonths, 24)}" data-legal-field="warrantyMonths" /></label>
            </div>
            <div class="grid-2" style="margin-bottom:8px;">
              <label class="field">Срок за изпълнение (синхр. с режийни)<input type="number" min="1" max="365" value="${num(legal.durationDays, 15)}" data-legal-field="durationDays" /></label>
              <label class="field">Единица на срока
                <select data-legal-field="durationUnit">
                  <option value="работни дни" ${(legal.durationUnit || 'работни дни') === 'работни дни' ? 'selected' : ''}>работни дни</option>
                  <option value="календарни дни" ${legal.durationUnit === 'календарни дни' ? 'selected' : ''}>календарни дни</option>
                </select>
              </label>
            </div>

            <div class="sec-title">Чл. 3 — Схема на плащане</div>
            <label class="field" style="margin-bottom:7px;">Избери вариант
              <select data-legal-field="paymentPlan">
                <option value="plan1" ${(legal.paymentPlan || 'plan1') === 'plan1' ? 'selected' : ''}>Вариант 1 (4 етапа: 30% / 30% / 30% / 10%)</option>
                <option value="plan2" ${legal.paymentPlan === 'plan2' ? 'selected' : ''}>Вариант 2 (3 етапа: 50% / 40% / 10%)</option>
                <option value="custom" ${legal.paymentPlan === 'custom' ? 'selected' : ''}>Вариант 3 (По договаряне — редактируеми %)</option>
              </select>
            </label>
            ${legal.paymentPlan === 'custom' ? `
              <div style="background:var(--bg);border:1px solid var(--border);border-radius:7px;padding:7px;margin-bottom:8px;">
                ${(legal.customStages || []).map((st, idx) => `
                  <div style="display:grid;grid-template-columns:1fr 70px;gap:6px;margin-bottom:5px;">
                    <input type="text" value="${escHtml(st.label)}" data-stage-idx="${idx}" data-stage-field="label" />
                    <input type="number" min="0" max="100" value="${st.pct}" data-stage-idx="${idx}" data-stage-field="pct" style="text-align:right;" />
                  </div>
                `).join('')}
                <div style="font-size:11px;color:${Math.abs(customSum - 100) < 0.01 ? 'var(--green)' : 'var(--red)'};font-weight:700;">
                  Сбор на процентите: ${customSum}% ${Math.abs(customSum - 100) < 0.01 ? '✅' : '(трябва да е 100%!)'}
                </div>
              </div>
            ` : ''}

            <div class="sec-title">Чл. 5 — Осигуряване на материалите</div>
            <label class="field" style="margin-bottom:8px;">Опция за материали
              <select data-legal-field="materialsClause">
                <option value="opt1" ${legal.materialsClause === 'opt1' ? 'selected' : ''}>1) Изпълнителят осигурява описаните, финалните — Възложителят</option>
                <option value="opt2" ${(legal.materialsClause || 'opt2') === 'opt2' ? 'selected' : ''}>2) Всички материали по Офертата се осигуряват от Изпълнителя</option>
                <option value="opt3" ${legal.materialsClause === 'opt3' ? 'selected' : ''}>3) Всички материали се осигуряват от Възложителя</option>
              </select>
            </label>

            <div class="sec-title">Чл. 10 — Допълнителни уговорки (по избор)</div>
            <textarea rows="3" placeholder="Оставете празно, ако няма допълнителни уговорки (Чл. 10 няма да се показва)..." data-legal-field="extraClauses">${escHtml(legal.extraClauses || '')}</textarea>
          ` : (sub === 'annex' ? `
            <div class="sec-title">Параметри на Анекса</div>
            <div class="grid-3" style="margin-bottom:8px;">
              <label class="field">Анекс №<input type="number" min="1" value="${num(annex.number, 1)}" data-annex-field="number" /></label>
              <label class="field">Дата<input type="date" value="${escHtml(annex.date || '')}" data-annex-field="date" /></label>
              <label class="field">Удълж. (раб. дни)<input type="number" min="0" value="${num(annex.extraDays, 3)}" data-annex-field="extraDays" /></label>
            </div>
            <label class="field" style="margin-bottom:9px;">Начин на плащане
              <input type="text" value="${escHtml(annex.paymentTerms || '100% при завършване на допълнителните дейности')}" data-annex-field="paymentTerms" />
            </label>

            <div class="sec-title">➕ Добави ред в Анекса (коефициент труд: ×${pricing.laborMult.toFixed(3)})</div>
            <div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:8px;">
              <button class="btn btn-xs btn-blue" data-add-annex="labor">+ Труд / монтаж (×коеф.)</button>
              <button class="btn btn-xs btn-gold" data-add-annex="material">+ Материал / обков</button>
              <button class="btn btn-xs btn-purple" data-add-annex="custom">+ Свободна позиция</button>
            </div>

            <div style="display:flex;flex-direction:column;gap:7px;">
              ${(pricing.annex?.items || []).map(it => `
                <div style="background:var(--bg);border:1px solid var(--border);border-radius:7px;padding:7px;">
                  <div style="display:flex;gap:5px;margin-bottom:5px;">
                    <input type="text" value="${escHtml(it.name)}" data-aitem-id="${it.id}" data-aitem-field="name" placeholder="Описание..." />
                    <button class="btn btn-xs btn-red" data-del-aitem="${it.id}">✕</button>
                  </div>
                  <div class="grid-3" style="margin-bottom:4px;">
                    <label class="field">Кол.<input type="number" min="0" step="0.5" value="${it.qty}" data-aitem-id="${it.id}" data-aitem-field="qty" /></label>
                    <label class="field">Мярка<input type="text" value="${escHtml(it.unit || 'бр.')}" data-aitem-id="${it.id}" data-aitem-field="unit" /></label>
                    <label class="field">Базова цена (€)<input type="number" min="0" step="1" value="${it.basePrice}" data-aitem-id="${it.id}" data-aitem-field="basePrice" /></label>
                  </div>
                  <div style="display:flex;justify-content:space-between;align-items:center;font-size:11px;color:var(--muted);">
                    ${it.kind === 'custom' ? `
                      <label class="chk" style="font-size:11px;"><input type="checkbox" ${it.applyHidden ? 'checked' : ''} data-aitem-id="${it.id}" data-aitem-chk="applyHidden" />Включи скрити разходи</label>
                    ` : `<span>${it.kind === 'labor' ? 'Труд (×' + pricing.laborMult.toFixed(2) + ')' : 'Материал (без скрити)'}</span>`}
                    <span>Клиент: <strong style="color:var(--accent);">${fmtEur(it.effPrice)}</strong> • Общо: <strong>${fmtEur(it.lineTotal)}</strong></span>
                  </div>
                </div>
              `).join('') || '<div style="color:var(--muted);font-size:11.5px;padding:8px;">Няма добавени редове. Използвай бутоните отгоре.</div>'}
            </div>
          ` : `
            <div class="sec-title">Параметри на Приемо-предавателния протокол</div>
            <label class="field" style="margin-bottom:8px;">Дата на предаване / приемане
              <input type="date" value="${escHtml(proto.date || '')}" data-proto-field="date" />
            </label>
            <label class="field">Забележки (ако оставите празно, в PDF излизат празни редове за попълване на ръка)
              <textarea rows="4" placeholder="Празно = редове за ръчни бележки..." data-proto-field="notes">${escHtml(proto.notes || '')}</textarea>
            </label>
          `)}
        </div>

        <div class="legal-preview-paper">
          ${previewHtml}
        </div>
      </div>
    `;
  }

  _addCabinetFromTemplate(tplKey) {
    const tpl = CABINET_TEMPLATES.find(t => t.key === tplKey) || CABINET_TEMPLATES[0];
    const s = this.store.state;
    const activeRoom = getActiveRoom(s);
    const roomCabs = getRoomCabinets(s, activeRoom?.id);
    const defaults = {
      bodyMatId: s.settings.defaultBodyMatId,
      frontMatId: s.settings.defaultFrontMatId,
      backMatId: s.settings.defaultBackMatId,
      worktopMatId: s.settings.defaultWorktopMatId
    };
    const item = Object.assign({ id: uid('cab'), roomId: activeRoom?.id, x: 0, y: 0, z: 0 }, tpl.create(roomCabs.length + 1, defaults, activeRoom?.height || 2600));

    // Автоматично позициониране веднага след последния шкаф от същия ред В АКТИВНАТА СТАЯ без припокриване!
    const sameRow = roomCabs.filter(c => (c.type === 'wall') === (item.type === 'wall'));
    const nextX = sameRow.reduce((maxX, c) => Math.max(maxX, num(c.x, 0) + num(c.width, 0)), 0);
    item.x = nextX;
    item.y = item.type === 'wall' ? num(item.mountY, 1460) : 0;

    this.store.mutate(st => {
      st.cabinets.push(item);
      st.ui.selectedCabId = item.id;
      st.ui.selectedPartKey = null;
      if (item.type === 'custom') {
        st.ui.view2d = 'front';
      }
    });
    this.inspTab = 'cabinet';
    this.cad2d.fitToView();
    this.toast(`+ Добавен ${item.name} в „${activeRoom?.name || 'Стая'}“`);
  }

  _openWorktopModal() {
    this._renderWorktopModalBody();
    const modal = document.getElementById('worktop-modal');
    if (modal) modal.style.display = 'flex';
  }

  _renderWorktopModalBody() {
    const body = document.getElementById('worktop-modal-body');
    if (!body) return;
    const state = this.store.state;
    const room = getActiveRoom(state);
    const { worktop: wt, backsplash: bs } = computeRoomWorktopAndBacksplash(room, state);

    body.innerHTML = `
      <div style="font-size:11.5px;color:var(--muted);margin-bottom:10px;">
        Стая: <strong>${escHtml(room.name)}</strong> — когато включите <strong>Общ кухненски плот</strong>, долните шкафове получават един цял плот без фуги (и влиза като 1 цял детайл в разкроя).
      </div>

      <div style="background:var(--bg);border:1px solid var(--border);border-radius:9px;padding:10px;margin-bottom:10px;">
        <label class="chk" style="font-size:13px;font-weight:800;margin-bottom:6px;">
          <input type="checkbox" ${wt.enabled ? 'checked' : ''} data-wt-chk="enabled" />
          🪵 Включи ОБЩ цял плот за долните шкафове
        </label>
        ${wt.enabled ? `
          <label class="chk" style="margin-bottom:7px;">
            <input type="checkbox" ${wt.autoSize ? 'checked' : ''} data-wt-chk="autoSize" />
            Автоматичен размер по наредените долни шкафове (<strong>${wt.length} × ${wt.depth} мм</strong>)
          </label>
          <div class="grid-4" style="margin-bottom:7px;">
            <label class="field">Дължина (мм)<input type="number" min="200" max="4100" step="10" value="${wt.length}" data-wt-field="length" ${wt.autoSize ? 'disabled' : ''} /></label>
            <label class="field">Дълбочина (мм)<input type="number" min="300" max="1200" step="10" value="${wt.depth}" data-wt-field="depth" ${wt.autoSize ? 'disabled' : ''} /></label>
            <label class="field">Поз. X (мм)<input type="number" min="0" step="10" value="${wt.x}" data-wt-field="x" ${wt.autoSize ? 'disabled' : ''} /></label>
            <label class="field">Височина Y<input type="number" min="400" step="10" value="${wt.y}" data-wt-field="y" ${wt.autoSize ? 'disabled' : ''} /></label>
          </div>
          <label class="field">Материал / Декор на плота
            <select data-wt-field="matId">${this._matOptions(state.materials, wt.matId, ['worktop', 'pdch', 'mdf'])}</select>
          </label>
        ` : ''}
      </div>

      <div style="background:var(--bg);border:1px solid var(--border);border-radius:9px;padding:10px;">
        <label class="chk" style="font-size:13px;font-weight:800;margin-bottom:6px;">
          <input type="checkbox" ${bs.enabled ? 'checked' : ''} data-bs-chk="enabled" />
          🧱 Искаш ли и КУХНЕНСКИ ГРЪБ (стенен панел / термогръб)?
        </label>
        ${bs.enabled ? `
          <label class="chk" style="margin-bottom:7px;">
            <input type="checkbox" ${bs.sameAsWorktop ? 'checked' : ''} data-bs-chk="sameAsWorktop" />
            Същата дължина и позиция като плота (<strong>${bs.length} мм</strong>)
          </label>
          <div class="grid-3" style="margin-bottom:7px;">
            <label class="field">Дължина гръб (мм)<input type="number" min="200" max="4100" step="10" value="${bs.length}" data-bs-field="length" ${bs.sameAsWorktop ? 'disabled' : ''} /></label>
            <label class="field">Височина гръб (мм)<input type="number" min="150" max="1200" step="10" value="${bs.height}" data-bs-field="height" /></label>
            <label class="field">Поз. X (мм)<input type="number" min="0" step="10" value="${bs.x}" data-bs-field="x" ${bs.sameAsWorktop ? 'disabled' : ''} /></label>
          </div>
          <label class="field">Материал / Декор на кухненския гръб
            <select data-bs-field="matId">${this._matOptions(state.materials, bs.matId, ['worktop', 'pdch', 'mdf', 'glass'])}</select>
          </label>
          <div style="font-size:10.5px;color:var(--muted);margin-top:5px;">
            Подсказка: разстоянието от плота до горните шкафове в тази стая е <strong>${bs.autoHeight} мм</strong>.
          </div>
        ` : ''}
      </div>
    `;
  }

  _deleteCurrentlySelected() {
    const st = this.store.state;
    const selCab = st.cabinets.find(c => c.id === st.ui.selectedCabId);
    if (!selCab) {
      this.toast('Няма избран шкаф или плоскост за изтриване.');
      return;
    }
    // Ако сме избрали конкретна свободна плоскост вътре в Свободен чертеж -> трием първо нея
    if (selCab.type === 'custom' && st.ui.selectedPartKey && st.ui.selectedPartKey.includes('_fp_')) {
      const fpId = st.ui.selectedPartKey.split('_fp_')[1];
      if (selCab.freeParts?.some(f => f.id === fpId)) {
        this.store.mutate(s => {
          const c = s.cabinets.find(x => x.id === selCab.id);
          if (c?.freeParts) c.freeParts = c.freeParts.filter(f => f.id !== fpId);
          s.ui.selectedPartKey = null;
        });
        this.toast('🗑️ Изтрита плоскост (Ctrl+Z за връщане)');
        return;
      }
    }
    // Иначе трием избрания шкаф
    const name = selCab.name;
    this.store.mutate(s => {
      s.cabinets = s.cabinets.filter(c => c.id !== selCab.id);
      s.customParts = s.customParts.filter(cp => cp.cabId !== selCab.id);
      s.ui.selectedCabId = s.cabinets[0]?.id || null;
      s.ui.selectedPartKey = null;
    });
    this.toast(`🗑️ Изтрит „${name}“ (Ctrl+Z за връщане)`);
  }

  _renderProjectsModalList() {
    const body = document.getElementById('projects-modal-body');
    if (!body) return;
    const list = this.store.listSavedProjects();
    if (!list.length) {
      body.innerHTML = `<div style="padding:20px;text-align:center;color:var(--muted);">Все още нямате запазени проекти. Натиснете <strong>„💾 Запази проект“</strong> горе, за да запазите текущия проект в браузъра, или заредете <code>.json</code> файл.</div>`;
      return;
    }
    body.innerHTML = list.map(p => {
      const dt = p.updatedAt ? new Date(p.updatedAt).toLocaleString('bg-BG', { dateStyle: 'short', timeStyle: 'short' }) : '';
      const isCur = p.id === this.store.state.projectId;
      return `
        <div class="val-item" style="${isCur ? 'border-color:var(--accent);' : ''}">
          <div>
            <div style="font-weight:800;font-size:13px;">${escHtml(p.projectName)} ${isCur ? '<span class="badge">текущ</span>' : ''}</div>
            <div style="font-size:11.5px;color:var(--muted);">
              ${p.clientName ? `Клиент: ${escHtml(p.clientName)} • ` : ''}${p.cabCount} модула • <strong>${fmtEur(p.totalEur)}</strong> • ${dt}
            </div>
          </div>
          <div style="display:flex;gap:5px;">
            <button class="btn btn-xs btn-gold" data-open-saved-proj="${p.id}">📂 Отвори</button>
            <button class="btn btn-xs btn-red" data-del-saved-proj="${p.id}">✕</button>
          </div>
        </div>
      `;
    }).join('');
  }

  _captureAndStore3d() {
    try {
      const url = this.cad3d.capturePng();
      this.store.state.ui.snapshot3dDataUrl = url;
      return url;
    } catch (e) {
      return this.store.state.ui.snapshot3dDataUrl || null;
    }
  }

  _bindGlobalControls() {
    // Преки клавишни комбинации Undo / Redo / Delete
    window.addEventListener('keydown', (e) => {
      const tag = document.activeElement?.tagName;
      const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if (inInput) return;
      if (e.ctrlKey || e.metaKey) {
        if (e.key.toLowerCase() === 'z' && !e.shiftKey) {
          e.preventDefault();
          if (this.store.undo()) this.toast('↶ Отменено действие');
        } else if (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey)) {
          e.preventDefault();
          if (this.store.redo()) this.toast('↷ Възстановено действие');
        }
      } else if (e.key === 'Delete') {
        this._deleteCurrentlySelected();
      }
    });

    document.getElementById('top-project-name')?.addEventListener('change', (e) => {
      this.store.mutate(st => { st.meta.projectName = e.target.value.trim() || 'Проект'; });
    });

    document.getElementById('btn-undo')?.addEventListener('click', () => {
      if (this.store.undo()) this.toast('↶ Назад');
    });
    document.getElementById('btn-redo')?.addEventListener('click', () => {
      if (this.store.redo()) this.toast('↷ Напред');
    });
    document.getElementById('btn-theme')?.addEventListener('click', () => {
      this.store.mutate(st => { st.ui.theme = st.ui.theme === 'dark' ? 'light' : 'dark'; }, { recordHistory: false });
    });

    // Модал „Нов проект“
    const openNewProjModal = () => {
      const m = document.getElementById('new-project-modal');
      if (!m) return;
      document.getElementById('np-room-w').value = String(this.store.state.room.width || 3200);
      document.getElementById('np-room-h').value = String(this.store.state.room.height || 2600);
      m.style.display = 'flex';
      document.getElementById('np-name')?.focus();
    };
    document.getElementById('btn-new-project')?.addEventListener('click', openNewProjModal);
    document.getElementById('btn-close-new-proj')?.addEventListener('click', () => {
      document.getElementById('new-project-modal').style.display = 'none';
    });
    document.getElementById('new-project-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'new-project-modal') e.target.style.display = 'none';
    });

    // Запази проект (директно в библиотеката „Моите проекти“)
    const saveToLibrary = () => {
      const entry = this.store.saveCurrentToLibrary(this.cache.pricing?.clientTotal || 0);
      if (entry) {
        this.toast(`💾 Проектът „${entry.projectName}“ е запазен в „Моите проекти“`);
      }
    };
    document.getElementById('btn-save-project')?.addEventListener('click', saveToLibrary);
    document.getElementById('btn-modal-save-now')?.addEventListener('click', () => {
      saveToLibrary();
      this._renderProjectsModalList();
    });
    document.getElementById('btn-modal-export-json')?.addEventListener('click', () => {
      exportProjectJson(this.store.state);
      this.toast('⬇️ JSON файлът на проекта е изтеглен');
    });

    // Модал „Моите проекти“
    document.getElementById('btn-my-projects')?.addEventListener('click', () => {
      this._renderProjectsModalList();
      document.getElementById('projects-modal').style.display = 'flex';
    });
    document.getElementById('btn-close-projects')?.addEventListener('click', () => {
      document.getElementById('projects-modal').style.display = 'none';
    });
    document.getElementById('projects-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'projects-modal') e.target.style.display = 'none';
    });

    document.getElementById('btn-goto-nesting')?.addEventListener('click', () => {
      if (this.store.state.ui.activeTab === 'design') this._captureAndStore3d();
      this.store.mutate(st => { st.ui.activeTab = 'nesting'; }, { recordHistory: false });
    });

    // Бърз 1-клик превключвател в 3D/2D: Закрит / Полуоткрит / Открит кант
    document.querySelectorAll('[data-quick-doorstyle]').forEach(btn => {
      btn.addEventListener('click', () => {
        const style = btn.dataset.quickDoorstyle;
        const label = style === 'inset' ? 'Открит кант (вътрешни врати — Криви панти)' : (style === 'half_overlay' ? 'Полуоткрит кант (Полукриви панти)' : 'Закрит / Покрит кант (външни врати — Прави панти)');
        this.store.mutate(st => {
          const cab = st.cabinets.find(c => c.id === st.ui.selectedCabId);
          if (cab && cab.type !== 'custom') {
            cab.doorStyle = style;
          } else {
            st.settings.doorStyle = style;
            st.cabinets.forEach(c => { if (c.type !== 'custom') c.doorStyle = style; });
          }
        });
        this.toast(`🚪 ${label}`);
      });
    });

    document.getElementById('btn-quick-add')?.addEventListener('click', () => this._addCabinetFromTemplate('base_doors'));
    document.getElementById('btn-viber')?.addEventListener('click', () => {
      copyClientQuoteViber(this.store.state, this.cache.pricing).then(() => this.toast('💜 Офертата (€) е копирана за Viber'));
    });
    document.getElementById('btn-csv')?.addEventListener('click', () => {
      exportCutlistCsv(this.cache.parts, this.store.state);
      this.toast('📊 CSV файлът за разкрой е изтеглен');
    });
    document.getElementById('btn-pdf-client')?.addEventListener('click', () => {
      const snap = this._captureAndStore3d();
      exportClientPdf(this.store.state, this.cache.pricing, snap);
    });
    document.getElementById('btn-pdf-prod')?.addEventListener('click', () => {
      const snap = this._captureAndStore3d();
      exportProductionPdf(this.cache.parts, this.cache.nesting, this.cache.pricing, this.store.state, snap);
    });
    document.getElementById('input-json-open')?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(reader.result);
          this.store.importJsonData(parsed);
          document.getElementById('projects-modal').style.display = 'none';
          this.cad2d.fitToView();
          this.cad3d.setCameraPreset('iso', this.store.state);
          this.toast('📂 Проектът е зареден успешно');
        } catch (err) {
          alert('Грешка при четене на JSON файла.');
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    });

    document.getElementById('btn-pwa-refresh')?.addEventListener('click', async () => {
      this.store.saveNow();
      this.toast('🔄 Опресняване на кеша...');
      try {
        if ('caches' in window) {
          const keys = await caches.keys();
          await Promise.all(keys.map(k => caches.delete(k)));
        }
        if ('serviceWorker' in navigator) {
          const regs = await navigator.serviceWorker.getRegistrations();
          await Promise.all(regs.map(r => r.unregister().catch(() => {})));
        }
      } catch (e) {}
      window.location.replace(window.location.origin + window.location.pathname + '?r=' + Date.now());
    });

    // Основни табове
    document.querySelectorAll('.main-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        const nextTab = btn.dataset.tab;
        if (this.store.state.ui.activeTab === 'design' && nextTab !== 'design') {
          this._captureAndStore3d();
        }
        this.store.mutate(st => { st.ui.activeTab = nextTab; }, { recordHistory: false });
      });
    });

    // Инспектор табове
    document.querySelectorAll('.insp-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        this.inspTab = btn.dataset.insptab;
        this._renderInspector();
      });
    });

    // Инструменти за чертане в 2D (Избор / Чертай шкаф / Чертай плоскост)
    document.querySelectorAll('[data-drawtool]').forEach(btn => {
      btn.addEventListener('click', () => {
        const tool = btn.dataset.drawtool;
        this.store.mutate(st => {
          st.ui.drawTool = tool;
          if (tool === 'draw-cab' && st.ui.view2d !== 'wall' && st.ui.view2d !== 'top') {
            st.ui.view2d = 'wall';
          } else if (tool === 'draw-board' && st.ui.view2d === 'top') {
            st.ui.view2d = 'front';
          }
        }, { recordHistory: false });
        if (tool === 'draw-cab') this.toast('✏️ Влачи с мишката върху 2D стената, за да начертаеш шкаф');
        else if (tool === 'draw-board') this.toast('📏 Влачи хоризонтално или вертикално в 2D, за да начертаеш плоскост');
        else if (tool === 'move') this.toast('✋ Ръчичка: хвани и премести всеки шкаф, плоскост или прозорец свободно');
      });
    });

    document.getElementById('btn-auto-arrange')?.addEventListener('click', () => {
      this.store.mutate(st => {
        const activeRoom = getActiveRoom(st);
        const roomCabs = getRoomCabinets(st, activeRoom?.id);
        let floorX = 0;
        let wallX = 0;
        roomCabs.forEach(c => {
          const rot = ((num(c.rotY, 0) % 360) + 360) % 360;
          const footW = (rot === 90 || rot === 270) ? num(c.depth, 560) : num(c.width, 600);
          if (c.type === 'wall') {
            c.x = wallX;
            c.y = num(c.mountY ?? c.y, 1460);
            c.mountY = c.y;
            wallX += footW;
          } else {
            c.x = floorX;
            c.y = 0;
            floorX += footW;
          }
        });
      });
      this.cad2d.fitToView();
      this.toast('📐 Шкафовете в стаята са подредени един до друг без застъпване');
    });

    // 2D / 3D лента
    document.querySelectorAll('[data-scenemode]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.store.mutate(st => { st.ui.sceneMode = btn.dataset.scenemode; }, { recordHistory: false });
        setTimeout(() => { this.cad2d.fitToView(); }, 30);
      });
    });
    document.querySelectorAll('[data-view2d]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.store.mutate(st => { st.ui.view2d = btn.dataset.view2d; }, { recordHistory: false });
        this.cad2d.fitToView();
      });
    });
    document.getElementById('btn-2d-fit')?.addEventListener('click', () => this.cad2d.fitToView());
    document.getElementById('btn-2d-zin')?.addEventListener('click', () => this.cad2d.zoomBy(1.22));
    document.getElementById('btn-2d-zout')?.addEventListener('click', () => this.cad2d.zoomBy(0.82));
    document.getElementById('btn-toggle-snap')?.addEventListener('click', () => {
      this.store.mutate(st => { st.ui.snapEnabled = !st.ui.snapEnabled; }, { recordHistory: false });
    });
    document.getElementById('btn-toggle-dims')?.addEventListener('click', () => {
      this.store.mutate(st => { st.ui.showDimensions = !st.ui.showDimensions; }, { recordHistory: false });
    });

    document.querySelectorAll('[data-cam3d]').forEach(btn => {
      btn.addEventListener('click', () => this.cad3d.setCameraPreset(btn.dataset.cam3d, this.store.state));
    });

    document.getElementById('btn-open-doors')?.addEventListener('click', () => {
      const cur = num(this.store.state.ui.openDoorsPct, 0);
      const next = cur > 40 ? 0 : 100;
      this.store.state.ui.openDoorsPct = next;
      const sl = document.getElementById('slider-open-doors');
      if (sl) sl.value = String(next);
      this.cad3d.setOpenDoorsPct(next);
    });
    document.getElementById('slider-open-doors')?.addEventListener('input', (e) => {
      const val = num(e.target.value, 0);
      this.store.state.ui.openDoorsPct = val;
      this.cad3d.setOpenDoorsPct(val);
    });
    document.getElementById('btn-play-assembly')?.addEventListener('click', () => {
      this.toast('🧩 Анимирано сглобяване на модулите...');
      const sl = document.getElementById('slider-explode');
      const lbl = document.getElementById('lbl-explode-pct');
      this.cad3d.playAssemblyAnimation((pct) => {
        const rem = Math.max(0, Math.min(100, 100 - pct));
        if (sl) sl.value = String(rem);
        if (lbl) lbl.textContent = `${rem}%`;
      });
    });
    document.getElementById('slider-explode')?.addEventListener('input', (e) => {
      const val = Math.round(num(e.target.value, 0));
      const st = this.store.state;
      st.ui.explodePct = val;
      const lbl = document.getElementById('lbl-explode-pct');
      if (lbl) lbl.textContent = `${val}%`;
      this.cad3d.setExplodePct(val, st.ui.explodeScope || 'all', st.ui.selectedCabId || null);
    });
    document.getElementById('sel-explode-scope')?.addEventListener('change', (e) => {
      const scope = e.target.value === 'selected' ? 'selected' : 'all';
      this.store.mutate(st => {
        st.ui.explodeScope = scope;
      }, { recordHistory: false });
      this.cad3d.setExplodeScope(scope, this.store.state.ui.selectedCabId || null);
      this.toast(scope === 'selected' ? '💥 Разглобен изглед: само избрания шкаф' : '💥 Разглобен изглед: всички шкафове');
    });
    document.getElementById('chk-part-numbers-3d')?.addEventListener('change', (e) => {
      const checked = !!e.target.checked;
      this.store.mutate(st => {
        st.ui.showPartNumbers3d = checked;
      }, { recordHistory: false });
      this.toast(checked ? '#️⃣ Показани са 1:1 номерата на детайлите в 3D' : 'Скрити са 3D номерата');
    });
    document.getElementById('btn-dismiss-ai-banner')?.addEventListener('click', () => {
      this.store.mutate(st => { st.ui.aiDraftBanner = false; }, { recordHistory: false });
    });
    const runFixKitchenNow = () => {
      try {
        let info = null;
        this.store.mutate(st => {
          info = sanitizeActiveRoomKitchen(st);
        });
        if (info?.inPlaceFixed) {
          this.cad2d.fitToView();
          const summary = (info.fixedHinges > 0 || info.fixedOverlaps > 0)
            ? `поправени ${info.fixedHinges} панти и ${info.fixedOverlaps} застъпвания (вратичките, чекмеджетата и клапите са запазени!)`
            : 'всички панти и ъгли вече са подредени без колизии (вратите и клапите са запазени!)';
          this.toast(`🪄 ${summary}`);
        } else if (info?.cabinets) {
          this._applyAiKitchenResult(info);
          this.toast('🪄 Ъглите и пантите са подравнени!');
        }
      } catch (err) {
        this.toast(`⚠️ ${err.message || String(err)}`);
      }
    };
    document.getElementById('btn-fix-kitchen-now')?.addEventListener('click', runFixKitchenNow);
    document.getElementById('btn-ai-banner-fix')?.addEventListener('click', runFixKitchenNow);

    // Бутон „📐 Подравни симетрията (1 клик)“ — Undo-безопасно изравняване по всяка стена + X-фуги
    const runAlignSymmetryNow = () => {
      let info = null;
      this.store.mutate(st => {
        info = alignRoomSymmetry(st);
      });
      this.cad2d.fitToView();
      if (info && info.changedCount > 0) {
        this.toast(`📐 Подравнени ${info.changedCount} модула (${info.summary}) • Ctrl+Z за връщане`);
      } else {
        this.toast(`📐 ${info?.summary || 'Всички модули вече са симетрични и подравнени.'}`);
      }
    };
    document.getElementById('btn-align-symmetry')?.addEventListener('click', runAlignSymmetryNow);
    document.getElementById('btn-align-symmetry-menu')?.addEventListener('click', runAlignSymmetryNow);

    // Бутон „↩ Върни преди AI поправка“
    document.getElementById('btn-ai-undo-fix')?.addEventListener('click', () => {
      this.store.undo();
      const undoBtn = document.getElementById('btn-ai-undo-fix');
      if (undoBtn) undoBtn.style.display = 'none';
      const fixBar = document.getElementById('ai-selfcheck-fixes-bar');
      if (fixBar) fixBar.style.display = 'none';
      this.cad2d.fitToView();
      this.toast('↩ Върнато е състоянието преди AI поправката');
    });

    // Модал „Кухня по снимка (AI Конструктор)“ + Режим „Снимката до 3D“ + AI Самопроверка със скрийншот
    this._bindAiKitchenModal();
    this._bindPhotoCompareAndSelfCheck();
    this._bindDesignStudioModal();

    // Компактни падащи менюта (Проект / Експорт / Инструменти) + Леви табове (Шкафове | + Добави) + Търсене на шаблон
    document.querySelectorAll('[data-menu-toggle]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = btn.dataset.menuToggle;
        const pop = document.getElementById(id);
        const wasOpen = pop?.classList.contains('open');
        document.querySelectorAll('.menu-popover.open').forEach(p => p.classList.remove('open'));
        if (pop && !wasOpen) pop.classList.add('open');
      });
    });
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.menu-wrap')) {
        document.querySelectorAll('.menu-popover.open').forEach(p => p.classList.remove('open'));
      } else if (e.target.closest('.menu-item')) {
        document.querySelectorAll('.menu-popover.open').forEach(p => p.classList.remove('open'));
      }
    });

    document.querySelectorAll('.left-tab').forEach(b => {
      b.addEventListener('click', () => {
        this.leftTab = b.dataset.lefttab === 'templates' ? 'templates' : 'tree';
        this._renderLeftPanel();
        if (this.leftTab === 'templates') document.getElementById('tpl-search')?.focus();
      });
    });
    document.getElementById('tpl-search')?.addEventListener('input', (e) => {
      const q = String(e.target.value || '').trim().toLowerCase();
      document.querySelectorAll('#left-templates .tpl-btn').forEach(btn => {
        const txt = (btn.textContent || '').toLowerCase();
        btn.style.display = (!q || txt.includes(q)) ? 'flex' : 'none';
      });
    });

    // Модал за проверка на грешки преди производство
    const openValModal = () => {
      const modal = document.getElementById('validator-modal');
      const body = document.getElementById('validator-modal-body');
      const val = this.cache.validation;
      if (!modal || !body || !val) return;
      if (!val.issues.length) {
        body.innerHTML = `<div style="padding:18px;text-align:center;color:var(--green);font-weight:700;font-size:14px;">✅ Отлично! Не са открити колизии, грешки в размерите или липсващи кантове. Проектът е готов за производство.</div>`;
      } else {
        const fixableCount = val.issues.filter(i => i.fixCode).length;
        const headerBar = fixableCount > 0
          ? `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;padding:8px 10px;background:var(--bg);border:1px solid var(--border);border-radius:8px;">
               <span style="font-size:12px;color:var(--muted);">Открити проблеми: <strong style="color:var(--text);">${val.issues.length}</strong> (${val.errors} грешки, ${val.warnings} предупреждения)</span>
               <button class="btn btn-xs btn-green" data-autofix-all="1">⚡ Поправи ВСИЧКИ (${fixableCount}) с 1 клик</button>
             </div>`
          : '';
        body.innerHTML = headerBar + val.issues.map(it => {
          const metaAttr = it.fixMeta ? ` data-fix-meta="${escHtml(JSON.stringify(it.fixMeta))}"` : '';
          return `
            <div class="val-item ${it.severity === 'error' ? 'err' : 'wrn'}">
              <div>
                <div style="font-weight:800;font-size:12.5px;">${it.severity === 'error' ? '⛔' : '⚠️'} ${escHtml(it.title)}</div>
                <div style="font-size:11.5px;color:var(--muted);margin-top:2px;">${escHtml(it.detail)}</div>
              </div>
              <div style="display:flex;gap:4px;flex-shrink:0;flex-wrap:wrap;justify-content:flex-end;">
                ${it.fixCode ? `<button class="btn btn-xs btn-green" data-autofix="${it.fixCode}" data-fix-room="${it.roomId || ''}" data-fix-cab="${it.cabId || ''}"${metaAttr}>${escHtml(it.fixLabel || '⚡ Поправи')}</button>` : ''}
                ${it.altFixCode ? `<button class="btn btn-xs btn-blue" data-autofix="${it.altFixCode}" data-fix-room="${it.roomId || ''}" data-fix-cab="${it.cabId || ''}"${metaAttr}>${escHtml(it.altFixLabel || 'Опция 2')}</button>` : ''}
                ${it.cabId ? `<button class="btn btn-xs btn-gold" data-jump-cab="${it.cabId}" data-jump-room="${it.roomId || ''}" data-jump-part="${it.partKey || ''}">Покажи →</button>` : ''}
              </div>
            </div>
          `;
        }).join('');
      }
      modal.style.display = 'flex';
    };
    this._openValidatorModal = openValModal;
    document.getElementById('btn-validator-status')?.addEventListener('click', openValModal);
    document.getElementById('btn-close-validator')?.addEventListener('click', () => {
      const modal = document.getElementById('validator-modal');
      if (modal) modal.style.display = 'none';
    });
    document.getElementById('validator-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'validator-modal') e.target.style.display = 'none';
    });

    // Модал „Общ кухненски плот и Кухненски гръб“
    document.getElementById('btn-open-worktop-modal')?.addEventListener('click', () => this._openWorktopModal());
    document.getElementById('btn-close-worktop')?.addEventListener('click', () => {
      document.getElementById('worktop-modal').style.display = 'none';
    });
    document.getElementById('worktop-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'worktop-modal') e.target.style.display = 'none';
    });

    // Модал „Нова стая / помещение“
    document.getElementById('btn-close-add-room')?.addEventListener('click', () => {
      document.getElementById('add-room-modal').style.display = 'none';
    });
    document.getElementById('add-room-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'add-room-modal') e.target.style.display = 'none';
    });
    document.getElementById('btn-confirm-add-room')?.addEventListener('click', () => {
      const name = document.getElementById('ar-name')?.value.trim() || 'Нова стая';
      const w = Math.max(600, num(document.getElementById('ar-w')?.value, 3200));
      const h = Math.max(800, num(document.getElementById('ar-h')?.value, 2600));
      const d = Math.max(800, num(document.getElementById('ar-d')?.value, 2600));
      const newRoom = Object.assign({ id: uid('room'), name, width: w, height: h, depth: d, obstacles: [] }, createDefaultRoomExtras());
      document.getElementById('add-room-modal').style.display = 'none';
      this.store.mutate(st => {
        st.rooms = st.rooms || [st.room];
        st.rooms.push(newRoom);
        st.ui.activeRoomId = newRoom.id;
        st.room = newRoom;
        st.ui.selectedCabId = null;
        st.ui.selectedPartKey = null;
      });
      this.cad2d.fitToView();
      this.cad3d.setCameraPreset('iso', this.store.state);
      this.toast(`🏠 Добавена стая „${name}“ (${w}×${h} мм)`);
    });
    document.getElementById('btn-toggle-hide-doors')?.addEventListener('click', () => {
      const cab = this.store.state.cabinets.find(c => c.id === this.store.state.ui.selectedCabId);
      if (!cab) return this.toast('Избери шкаф, за да скриеш или покажеш вратичките му.');
      this.store.mutate(st => {
        const c = st.cabinets.find(x => x.id === cab.id);
        if (c) c.hideDoorsVisual = !c.hideDoorsVisual;
      }, { recordHistory: false });
      const nowHidden = !!this.store.state.cabinets.find(x => x.id === cab.id)?.hideDoorsVisual;
      this.toast(nowHidden ? `🙈 Вратичките на „${cab.name}“ са скрити (само визуално) — можеш да добавяш рафтове и закачалки` : `👁️ Вратичките на „${cab.name}“ отново се виждат`);
    });

    document.getElementById('btn-toggle-xray')?.addEventListener('click', () => {
      this.store.mutate(st => { st.ui.xray = !st.ui.xray; }, { recordHistory: false });
    });
    document.getElementById('btn-snap-3d')?.addEventListener('click', () => {
      const dataUrl = this._captureAndStore3d();
      if (!dataUrl) return;
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `FixCut_3D_${new Date().toISOString().slice(0, 10)}.png`;
      a.click();
      this.toast('📸 3D визуализацията (PNG) е запазена и готова за офертата');
    });

    // Свободен чертеж бутони
    const addFreePanel = (orientation, defaultName, len, wid) => {
      this.store.mutate(st => {
        const cab = st.cabinets.find(c => c.id === st.ui.selectedCabId);
        if (!cab || cab.type !== 'custom') return;
        cab.freeParts = cab.freeParts || [];
        const offset = (cab.freeParts.length % 5) * 40;
        cab.freeParts.push({
          id: uid('fp'),
          name: `${defaultName} #${cab.freeParts.length + 1}`,
          matId: cab.bodyMatId || st.settings.defaultBodyMatId,
          orientation,
          x: 60 + offset,
          y: 120 + offset,
          z: 0,
          len,
          wid,
          qty: 1
        });
      });
      this.toast('+ Добавена плоскост в свободния чертеж');
    };
    document.getElementById('btn-delete-selected')?.addEventListener('click', () => this._deleteCurrentlySelected());
    document.getElementById('btn-fp-box')?.addEventListener('click', () => {
      this.store.mutate(st => {
        const cab = st.cabinets.find(c => c.id === st.ui.selectedCabId && c.type === 'custom');
        if (!cab) return;
        const t = 18;
        const W = Math.max(120, num(cab.width, 800));
        const H = Math.max(120, num(cab.height, 800));
        const D = Math.max(120, num(cab.depth, 500));
        const m = cab.bodyMatId || st.settings.defaultBodyMatId;
        cab.freeParts = [
          { id: uid('fp'), name: 'Страница лява', matId: m, orientation: 'vertical-z', x: 0, y: 0, z: 0, len: H, wid: D, qty: 1 },
          { id: uid('fp'), name: 'Страница дясна', matId: m, orientation: 'vertical-z', x: W - t, y: 0, z: 0, len: H, wid: D, qty: 1 },
          { id: uid('fp'), name: 'Дъно', matId: m, orientation: 'horizontal', x: t, y: 0, z: 0, len: W - 2 * t, wid: D, qty: 1 },
          { id: uid('fp'), name: 'Таван', matId: m, orientation: 'horizontal', x: t, y: H - t, z: 0, len: W - 2 * t, wid: D, qty: 1 }
        ];
      });
      this.toast('🧱 Изградена кутия (2 страници + дъно + таван)');
    });
    document.getElementById('btn-fp-vert')?.addEventListener('click', () => addFreePanel('vertical-z', 'Страница / Делител', 760, 480));
    document.getElementById('btn-fp-horiz')?.addEventListener('click', () => addFreePanel('horizontal', 'Рафт / Плот', 600, 460));
    document.getElementById('btn-fp-face')?.addEventListener('click', () => addFreePanel('vertical-x', 'Чело / Бленда', 500, 350));
  }

  _bindDelegatedEvents() {
    document.body.addEventListener('click', (e) => {
      const t = e.target.closest('button, .tree-item, .room-pill, tr[data-select-part-row]');
      if (!t) return;

      // Стаи: избор, добавяне, изтриване
      if (t.id === 'btn-open-add-room') {
        document.getElementById('add-room-modal').style.display = 'flex';
        document.getElementById('ar-name')?.focus();
        return;
      }
      if (t.dataset.roomPreset) {
        document.getElementById('ar-name').value = t.dataset.roomPreset;
        document.getElementById('ar-w').value = t.dataset.rw || '3200';
        document.getElementById('ar-h').value = t.dataset.rh || '2600';
        return;
      }
      if (t.dataset.delRoom) {
        e.stopPropagation();
        if (!confirm('Да изтрия ли тази стая и шкафовете в нея?')) return;
        this.store.mutate(st => {
          if ((st.rooms || []).length <= 1) return;
          const rid = t.dataset.delRoom;
          st.rooms = st.rooms.filter(r => r.id !== rid);
          st.cabinets = st.cabinets.filter(c => c.roomId !== rid);
          st.ui.activeRoomId = st.rooms[0].id;
          st.room = st.rooms[0];
          const rc = getRoomCabinets(st, st.rooms[0].id);
          st.ui.selectedCabId = rc[0]?.id || null;
        });
        this.cad2d.fitToView();
        this.cad3d.setCameraPreset('iso', this.store.state);
        this.toast('🗑️ Стаята е изтрита');
        return;
      }
      if (t.dataset.selectRoom) {
        this.inspTab = 'cabinet';
        this.store.mutate(st => {
          const r = (st.rooms || []).find(x => x.id === t.dataset.selectRoom);
          if (!r) return;
          st.ui.activeRoomId = r.id;
          st.room = r;
          const rc = getRoomCabinets(st, r.id);
          st.ui.selectedCabId = rc[0]?.id || null;
          st.ui.selectedPartKey = null;
        }, { recordHistory: false });
        this.cad2d.fitToView();
        this.cad3d.setCameraPreset('iso', this.store.state);
        return;
      }

      // Бърза смяна на цвят/декор, фладер и индивидуален детайл в Инспектора
      if (t.dataset.backToCab) {
        this.inspTab = 'cabinet';
        this._renderInspector();
        return;
      }
      if (t.dataset.pickPartKey) {
        this.inspTab = 'part';
        this.store.mutate(st => { st.ui.selectedPartKey = t.dataset.pickPartKey; }, { recordHistory: false });
        return;
      }
      if (t.dataset.quickMatField && t.dataset.quickMatId) {
        const field = t.dataset.quickMatField;
        const matId = t.dataset.quickMatId;
        this.store.mutate(st => {
          const cab = st.cabinets.find(c => c.id === st.ui.selectedCabId);
          if (cab) cab[field] = matId;
        });
        return;
      }
      if (t.dataset.cabGrain) {
        const gVal = t.dataset.cabGrain;
        this.store.mutate(st => {
          const cab = st.cabinets.find(c => c.id === st.ui.selectedCabId);
          if (cab) cab.grainDir = gVal;
        });
        this.toast(gVal === 'width' ? '↕ Фладер по ширина (хоризонтално)' : (gVal === 'none' ? '◻ Изчистен цвят без фладер' : '→ Фладер по дължина (вертикално)'));
        return;
      }
      if (t.id === 'btn-apply-colors-room') {
        this.store.mutate(st => {
          const src = st.cabinets.find(c => c.id === st.ui.selectedCabId);
          if (!src) return;
          const roomCabIds = new Set();
          getRoomCabinets(st).forEach(c => {
            c.bodyMatId = src.bodyMatId;
            c.frontMatId = src.frontMatId;
            c.grainDir = src.grainDir || 'length';
            roomCabIds.add(c.id);
          });
          // Изчистваме и евентуални индивидуални презаписвания на цвят (partOverrides) за детайлите в тази стая!
          Object.keys(st.partOverrides || {}).forEach(k => {
            const matchedCab = [...roomCabIds].some(id => k.startsWith(id + '_'));
            if (matchedCab && st.partOverrides[k]?.matId) {
              delete st.partOverrides[k].matId;
            }
          });
        });
        this.toast('🎨 Цветовете на корпусите, вратите и фладера са уеднаквени за цялата стая');
        return;
      }
      if (t.dataset.povGrain && t.dataset.grainVal) {
        const key = t.dataset.povGrain;
        const gVal = t.dataset.grainVal;
        this.store.mutate(st => {
          st.partOverrides = st.partOverrides || {};
          st.partOverrides[key] = Object.assign({}, st.partOverrides[key] || {}, { grainDir: gVal });
        });
        return;
      }
      // Индивидуално управление на вратички и дръжки (`frontOverrides[frontKey]`)
      if (t.dataset.selectFrontCab && t.dataset.selectFrontKey) {
        const cid = t.dataset.selectFrontCab;
        const fKey = t.dataset.selectFrontKey;
        const pKey = t.dataset.selectFrontPart || null;
        this.store.mutate(st => {
          st.ui.selectedCabId = cid;
          st.ui.selectedFrontKey = fKey;
          st.ui.selectedPartKey = pKey;
        }, { recordHistory: false });
        return;
      }

      const pruneFrontOv = (cab, fk) => {
        const cur = cab?.frontOverrides?.[fk];
        if (!cur) return;
        const hasAny = Boolean(
          cur.hidden ||
          (cur.handlePos && cur.handlePos !== 'auto') ||
          (cur.handleMode && cur.handleMode !== 'auto') ||
          cur.frontType ||
          cur.frameStyle ||
          cur.glassStyle
        );
        if (!hasAny) delete cab.frontOverrides[fk];
      };

      if (t.dataset.toggleFrontCab && t.dataset.toggleFrontKey) {
        const cid = t.dataset.toggleFrontCab;
        const fKey = t.dataset.toggleFrontKey;
        let nowHidden = false;
        this.store.mutate(st => {
          const cab = st.cabinets.find(c => c.id === cid);
          if (!cab) return;
          cab.frontOverrides = cab.frontOverrides || {};
          const cur = Object.assign({}, cab.frontOverrides[fKey] || {});
          cur.hidden = !cur.hidden;
          nowHidden = cur.hidden;
          cab.frontOverrides[fKey] = cur;
          pruneFrontOv(cab, fKey);
          st.ui.selectedCabId = cid;
          st.ui.selectedFrontKey = fKey;
        });
        this.toast(nowHidden ? '👁 Вратичката е премахната (от 3D, разкроя и офертата) — Ctrl+Z или „👁 Върни“ я възстановява' : '👁 Вратичката е върната с оригиналните си размери и позиция на дръжката');
        return;
      }

      if (t.dataset.batchHideFronts) {
        const cid = t.dataset.batchHideFronts;
        const set = this._getCheckedFrontSet(cid);
        const keys = [...set];
        if (!keys.length) return;
        this.store.mutate(st => {
          const cab = st.cabinets.find(c => c.id === cid);
          if (!cab) return;
          cab.frontOverrides = cab.frontOverrides || {};
          keys.forEach(fk => {
            const cur = Object.assign({}, cab.frontOverrides[fk] || {});
            cur.hidden = true;
            cab.frontOverrides[fk] = cur;
          });
        });
        set.clear();
        this.toast(`✖ Премахнати ${keys.length} вратички (от 3D, разкроя и офертата)`);
        return;
      }

      if (t.dataset.restoreAllFronts) {
        const cid = t.dataset.restoreAllFronts;
        let restored = 0;
        this.store.mutate(st => {
          const cab = st.cabinets.find(c => c.id === cid);
          if (!cab?.frontOverrides) return;
          Object.keys(cab.frontOverrides).forEach(fk => {
            if (cab.frontOverrides[fk]?.hidden) {
              cab.frontOverrides[fk].hidden = false;
              restored++;
              pruneFrontOv(cab, fk);
            }
          });
        });
        this.toast(`↩ Върнати са всички ${restored} премахнати вратички`);
        return;
      }

      if (t.dataset.frontTypeCab && t.dataset.frontTypeKey && t.dataset.ftypeVal) {
        const cid = t.dataset.frontTypeCab;
        const rawKey = t.dataset.frontTypeKey;
        const fType = t.dataset.ftypeVal; // 'solid' | 'glass' | 'mirror'
        const targetKeys = rawKey === '__checked__' ? [...this._getCheckedFrontSet(cid)] : [rawKey];
        if (!targetKeys.length) return;
        this.store.mutate(st => {
          const cab = st.cabinets.find(c => c.id === cid);
          if (!cab) return;
          cab.frontOverrides = cab.frontOverrides || {};
          targetKeys.forEach(fk => {
            const cur = Object.assign({}, cab.frontOverrides[fk] || {});
            cur.frontType = fType;
            if (fType === 'glass') {
              if (!cur.frameStyle) cur.frameStyle = cab.frameStyle || 'alu_black';
              if (!cur.glassStyle) cur.glassStyle = cab.glassStyle || 'clear';
            }
            cab.frontOverrides[fk] = cur;
          });
          if (targetKeys.length === 1) {
            st.ui.selectedCabId = cid;
            st.ui.selectedFrontKey = targetKeys[0];
          }
        });
        const lbl = fType === 'glass' ? '🪟 Стъклена витрина' : (fType === 'mirror' ? '🪞 Огледална врата' : '🧱 Плътна врата');
        this.toast(targetKeys.length > 1 ? `${lbl} приложена на ${targetKeys.length} вратички` : `Тип вратичка: ${lbl}`);
        return;
      }

      if (t.dataset.frontGlassCab && t.dataset.frontGlassKey && t.dataset.gstyleVal) {
        const cid = t.dataset.frontGlassCab;
        const rawKey = t.dataset.frontGlassKey;
        const gStyle = t.dataset.gstyleVal;
        const targetKeys = rawKey === '__checked__' ? [...this._getCheckedFrontSet(cid)] : [rawKey];
        if (!targetKeys.length) return;
        this.store.mutate(st => {
          const cab = st.cabinets.find(c => c.id === cid);
          if (!cab) return;
          cab.frontOverrides = cab.frontOverrides || {};
          targetKeys.forEach(fk => {
            const cur = Object.assign({}, cab.frontOverrides[fk] || {});
            cur.frontType = 'glass';
            cur.glassStyle = gStyle;
            if (!cur.frameStyle) cur.frameStyle = cab.frameStyle || 'alu_black';
            cab.frontOverrides[fk] = cur;
          });
        });
        const gLbl = { clear: 'Прозрачно', smoked: 'Опушено сиво/бронз', fluted: 'Рифеловано (Fluted)', frosted: 'Матирано' }[gStyle] || gStyle;
        this.toast(`🪟 Стъкло: ${gLbl}`);
        return;
      }

      if (t.dataset.frontHandleCab && t.dataset.frontHandleKey && t.dataset.handleVal) {
        const cid = t.dataset.frontHandleCab;
        const rawKey = t.dataset.frontHandleKey;
        const hVal = normalizePartHandlePos(t.dataset.handleVal);
        const hMode = hVal === 'none' ? 'none' : (hVal.startsWith('h_') ? 'h' : (hVal.startsWith('v_') ? 'v' : 'auto'));
        const targetKeys = rawKey === '__checked__' ? [...this._getCheckedFrontSet(cid)] : [rawKey];
        if (!targetKeys.length) return;
        this.store.mutate(st => {
          const cab = st.cabinets.find(c => c.id === cid);
          if (!cab) return;
          cab.frontOverrides = cab.frontOverrides || {};
          targetKeys.forEach(fk => {
            const cur = Object.assign({}, cab.frontOverrides[fk] || {});
            if (hVal === 'auto') {
              delete cur.handlePos;
              delete cur.handleMode;
              cab.frontOverrides[fk] = cur;
              pruneFrontOv(cab, fk);
            } else {
              cur.handleMode = hMode;
              cur.handlePos = hVal;
              cab.frontOverrides[fk] = cur;
            }
            // Изчистваме евентуален стар legacy handlePos в partOverrides за този шкаф, за да няма конфликт!
            if (st.partOverrides && typeof st.partOverrides === 'object') {
              Object.keys(st.partOverrides).forEach(pk => {
                if (pk.startsWith(`${cid}_`) && (st.partOverrides[pk]?.handlePos || st.partOverrides[pk]?.handleMode)) {
                  delete st.partOverrides[pk].handlePos;
                  delete st.partOverrides[pk].handleMode;
                  if (Object.keys(st.partOverrides[pk]).length === 0) delete st.partOverrides[pk];
                }
              });
            }
          });
          if (targetKeys.length === 1) {
            st.ui.selectedCabId = cid;
            st.ui.selectedFrontKey = targetKeys[0];
          }
        });
        const badge = this._handlePosBadge(hVal);
        this.toast(targetKeys.length > 1 ? `🧲 Дръжки (${targetKeys.length} вратички): ${badge}` : `🧲 Дръжка [${targetKeys[0]}]: ${badge}`);
        return;
      }

      if (t.dataset.povHandle && t.dataset.handleVal) {
        const key = t.dataset.povHandle;
        const hVal = normalizePartHandlePos(t.dataset.handleVal);
        this.store.mutate(st => {
          st.partOverrides = st.partOverrides || {};
          const cur = Object.assign({}, st.partOverrides[key] || {});
          delete cur.handleMode;
          if (hVal === 'auto') {
            delete cur.handlePos;
            if (Object.keys(cur).length === 0) delete st.partOverrides[key];
            else st.partOverrides[key] = cur;
          } else {
            cur.handlePos = hVal;
            st.partOverrides[key] = cur;
          }
        });
        const lblMap = {
          auto: 'От шкафа (Авто)',
          none: 'Без дръжка',
          h_top_left: 'Хориз. — Горе вляво',
          h_top_center: 'Хориз. — Горе средата',
          h_top_right: 'Хориз. — Горе вдясно',
          h_bottom_left: 'Хориз. — Долу вляво',
          h_bottom_center: 'Хориз. — Долу средата',
          h_bottom_right: 'Хориз. — Долу вдясно',
          v_left_top: 'Верт. — Ляво горе',
          v_left_center: 'Верт. — Ляво среда',
          v_left_bottom: 'Верт. — Ляво долу',
          v_right_top: 'Верт. — Дясно горе',
          v_right_center: 'Верт. — Дясно среда',
          v_right_bottom: 'Верт. — Дясно долу'
        };
        this.toast(`🧲 Дръжка на детайла: ${lblMap[hVal] || hVal}`);
        return;
      }
      if (t.dataset.resetPartOv) {
        this.store.mutate(st => {
          if (st.partOverrides) delete st.partOverrides[t.dataset.resetPartOv];
          if (st.splitPanels) delete st.splitPanels[t.dataset.resetPartOv];
        });
        this.toast('↺ Възстановени автоматичните размери и настройки на детайла');
        return;
      }

      // Филтър по стаи в Разкрой + Отделен PDF за конкретен материал
      if (t.dataset.nestRoom) {
        this.store.mutate(st => { st.ui.roomFilterId = t.dataset.nestRoom; }, { recordHistory: false });
        return;
      }
      if (t.dataset.pdfMat) {
        const grp = this.cache.nesting?.groups?.find(g => g.matId === t.dataset.pdfMat);
        if (grp) exportSingleMaterialPdf(grp, this.cache.nestParts || this.cache.parts, this.store.state);
        return;
      }

      if (t.dataset.openWtFromInsp) {
        this._openWorktopModal();
        return;
      }

      // Автоматично поправяне на ВСИЧКИ грешки с 1 клик или на конкретна грешка от модала за грешки
      const applySingleAutoFix = (st, code, rid, cid, meta = null) => {
        const room = (st.rooms || []).find(r => r.id === rid) || getActiveRoom(st);
        const cab = cid ? st.cabinets.find(c => c.id === cid) : null;

        if (code === 'auto_arrange') {
          const rc = getRoomCabinets(st, room?.id);
          const hasRotated = rc.some(c => ((num(c.rotY, 0) % 360) + 360) % 360 !== 0);
          if (hasRotated) {
            try {
              const prevActive = st.ui.activeRoomId;
              if (room?.id) st.ui.activeRoomId = room.id;
              const fixed = sanitizeActiveRoomKitchen(st);
              if (fixed?.cabinets) {
                const otherCabs = st.cabinets.filter(c => c.roomId !== room.id);
                const newCabs = fixed.cabinets.map(c => Object.assign({}, c, { roomId: room.id }));
                st.cabinets = [...otherCabs, ...newCabs];
              }
              if (prevActive) st.ui.activeRoomId = prevActive;
              return;
            } catch (e) {}
          }
          let fx = 0, wx = 0;
          rc.forEach(c => {
            const rot = ((num(c.rotY, 0) % 360) + 360) % 360;
            const fw = (rot === 90 || rot === 270) ? num(c.depth, 560) : num(c.width, 600);
            if (c.type === 'wall') { c.x = wx; wx += fw; } else { c.x = fx; c.y = 0; fx += fw; }
          });
        } else if (code === 'fix_edges') {
          this.cache.parts.forEach(p => {
            if (p.matCategory !== 'glass' && (p.role === 'door' || p.role === 'drawer_front' || p.role === 'blind')) {
              st.edgeOverrides[p.key] = { l1: 2, l2: 2, w1: 2, w2: 2 };
            }
          });
        } else if (code === 'add_door' && cab) {
          cab.doors = Math.max(num(cab.doors, 1) + 1, Math.ceil(num(cab.width, 600) / 600));
        } else if (code === 'split_cab' && cab) {
          const idx = st.cabinets.findIndex(c => c.id === cab.id);
          const half1 = Math.round(num(cab.width, 800) / 2 / 5) * 5;
          const half2 = num(cab.width, 800) - half1;
          const rot = ((num(cab.rotY, 0) % 360) + 360) % 360;
          const clone = JSON.parse(JSON.stringify(cab));
          clone.id = uid('cab');
          cab.width = half1;
          cab.doors = half1 > 640 ? 2 : 1;
          clone.width = half2;
          clone.doors = half2 > 640 ? 2 : 1;
          clone.name = `${cab.name} (2)`;
          if (rot === 90 || rot === 270) clone.z = num(cab.z, 0) + half1;
          else clone.x = num(cab.x, 0) + half1;
          st.cabinets.splice(idx + 1, 0, clone);
        } else if (code === 'rem_door' && cab) {
          cab.doors = Math.max(1, num(cab.doors, 2) - 1);
        } else if (code === 'set_hf_2_doors' && cab) {
          cab.doors = 2;
        } else if (code === 'fit_lift_1200' && cab) {
          cab.width = 1200;
        } else if (code === 'fit_in_wall' && cab && room) {
          const rot = ((num(cab.rotY, 0) % 360) + 360) % 360;
          const footW = (rot === 90 || rot === 270) ? num(cab.depth, 560) : num(cab.width, 600);
          if (footW > room.width) {
            cab.x = 0;
            if (rot !== 90 && rot !== 270) cab.width = room.width;
          } else {
            cab.x = Math.max(0, room.width - footW);
          }
        } else if (code === 'expand_wall' && cab && room) {
          const rot = ((num(cab.rotY, 0) % 360) + 360) % 360;
          const footW = (rot === 90 || rot === 270) ? num(cab.depth, 560) : num(cab.width, 600);
          room.width = Math.max(room.width, Math.ceil(num(cab.x, 0) + footW));
        } else if (code === 'fit_to_ceiling' && cab && room) {
          const leg = cab.type === 'wall' ? 0 : num(cab.legH, 0);
          const wt = cab.hasWorktop ? 38 : 0;
          const base = cab.type === 'wall' ? num(cab.mountY ?? cab.y, 1460) : 0;
          cab.height = Math.max(180, room.height - leg - base - wt);
        } else if (code === 'expand_ceiling' && cab && room) {
          const leg = cab.type === 'wall' ? 0 : num(cab.legH, 0);
          const wt = cab.hasWorktop ? 38 : 0;
          const base = cab.type === 'wall' ? num(cab.mountY ?? cab.y, 1460) : 0;
          room.height = Math.max(room.height, Math.ceil(base + leg + num(cab.height, 720) + wt));
        } else if (code === 'move_past_obstacle' && cab && room) {
          const obs = (room.obstacles || []).find(o => cab.x < o.x + o.width && cab.x + cab.width > o.x);
          if (obs) {
            const afterX = obs.x + obs.width;
            cab.x = (afterX + cab.width <= room.width) ? afterX : Math.max(0, obs.x - cab.width);
          }
        } else if (code === 'build_custom_box' && cab) {
          const tMm = 18, W = Math.max(120, num(cab.width, 800)), H = Math.max(120, num(cab.height, 800)), D = Math.max(120, num(cab.depth, 500));
          const m = cab.bodyMatId || st.settings.defaultBodyMatId;
          cab.freeParts = [
            { id: uid('fp'), name: 'Страница лява', matId: m, orientation: 'vertical-z', x: 0, y: 0, z: 0, len: H, wid: D, qty: 1 },
            { id: uid('fp'), name: 'Страница дясна', matId: m, orientation: 'vertical-z', x: W - tMm, y: 0, z: 0, len: H, wid: D, qty: 1 },
            { id: uid('fp'), name: 'Дъно', matId: m, orientation: 'horizontal', x: tMm, y: 0, z: 0, len: W - 2 * tMm, wid: D, qty: 1 },
            { id: uid('fp'), name: 'Таван', matId: m, orientation: 'horizontal', x: tMm, y: H - tMm, z: 0, len: W - 2 * tMm, wid: D, qty: 1 }
          ];
        } else if (code === 'fix_depth_550' && cab) {
          cab.depth = 550;
        } else if (code === 'fix_depth_620' && cab) {
          cab.depth = 620;
        } else if (code === 'fix_depth_350' && cab) {
          cab.depth = 350;
        } else if (code === 'fix_groove_8') {
          st.settings.grooveDepth = 8;
        } else if (code === 'fix_unplaced_part' || code === 'enable_rotate') {
          const partKey = meta?.partKey || '';
          const cachedPart = partKey ? (this.cache.parts || []).find(p => p.key === partKey) : null;
          const matId = meta?.matId || cachedPart?.matId || '';
          const mat = matId ? (st.materials || []).find(m => m.id === matId) : null;
          const cutL = Math.ceil(num(meta?.cutLen ?? cachedPart?.cutLen, 0));
          const cutW = Math.ceil(num(meta?.cutWid ?? cachedPart?.cutWid, 0));
          const trim = Math.max(0, Math.min(50, num(st.settings.trimMargin, 12)));
          const trimX = trim;
          const trimY = mat?.category === 'worktop' ? 0 : trim;
          const curSheetL = Math.max(400, num(mat?.sheetL ?? meta?.sheetL, 2800));
          const curSheetW = Math.max(300, num(mat?.sheetW ?? meta?.sheetW, 2070));
          const usableL = Math.max(100, curSheetL - 2 * trimX);
          const usableW = Math.max(100, curSheetW - 2 * trimY);

          // СТЪПКА А: Ако завъртането на 90° реално побира детайла в полезния размер на текущия лист -> завърти детайла устойчиво!
          const fitsRotated = cutW > 0 && cutL > 0 && cutW <= usableL && cutL <= usableW;
          if (fitsRotated) {
            st.settings.allowRotateNonGrain = true;
            if (partKey) {
              st.partOverrides = st.partOverrides || {};
              const curOv = Object.assign({}, st.partOverrides[partKey] || {});
              const curGrain = curOv.grainDir || cachedPart?.grainDir || 'length';
              curOv.grainDir = curGrain === 'width' ? 'length' : (curGrain === 'length' ? 'width' : 'none');
              st.partOverrides[partKey] = curOv;
            } else {
              st.settings.respectGrain = false;
            }
            return `завъртян на 90° (${cutW}×${cutL} мм ≤ ${usableL}×${usableW} мм)`;
          }

          // СТЪПКА Б: Само за материали тип плот / термогръб (worktop / mat_backsplash_ / mat_worktop_), които реално се произвеждат на 4100 мм — НЕ разтягаме ПДЧ/МДФ 2800×2070!
          const isLongFactoryMat = Boolean(
            mat && (
              mat.category === 'worktop' ||
              mat.id.startsWith('mat_backsplash_') ||
              mat.id.startsWith('mat_worktop_')
            )
          );
          const maxDim = Math.max(cutL, cutW);
          const minDim = Math.min(cutL, cutW);
          if (mat && isLongFactoryMat && maxDim <= 4100 - 2 * trimX) {
            mat.sheetL = Math.max(num(mat.sheetL, 2800), 4100);
            const neededW = minDim + 2 * trimY;
            if (neededW > num(mat.sheetW, 640)) {
              mat.sheetW = Math.max(640, Math.ceil(neededW / 10) * 10);
            }
            st.settings.allowRotateNonGrain = true;
            return `форматът на ${mat.name} е обновен на ${mat.sheetL}×${mat.sheetW} мм`;
          }

          // СТЪПКА В: Ако и след А/Б детайлът надвишава полезния размер -> раздели автоматично на равни части със снадка в state.splitPanels!
          const usableMax = Math.max(usableL, usableW);
          const usableMin = Math.min(usableL, usableW);
          if (partKey && maxDim > usableMax && minDim <= usableMin) {
            const curSplit = Math.max(1, Math.floor(num(st.splitPanels?.[partKey], 1)));
            const origLong = maxDim * curSplit;
            const targetParts = Math.max(curSplit + 1, Math.ceil(origLong / Math.max(200, usableMax)));
            st.splitPanels = st.splitPanels || {};
            st.splitPanels[partKey] = targetParts;
            st.settings.allowRotateNonGrain = true;
            const partLenEach = Math.round(origLong / targetParts);
            return `разделен на ${targetParts} равни части със снадка (${targetParts}×${partLenEach}×${minDim} мм)`;
          }

          // Краен резерв: ако детайлът надвишава листа и по двете страни (и няма partKey) -> уведоми ясно
          if (mat && maxDim > 0) {
            const needL = Math.ceil((maxDim + 2 * trimX + 4) / 10) * 10;
            const needW = Math.ceil((minDim + 2 * trimY + 4) / 10) * 10;
            mat.sheetL = Math.max(curSheetL, needL);
            mat.sheetW = Math.max(curSheetW, needW);
            st.settings.allowRotateNonGrain = true;
            return `листът е разширен до ${mat.sheetL}×${mat.sheetW} мм`;
          }
          return null;
        }
      };

      if (t.dataset.autofixAll) {
        const beforeCount = this.cache.validation?.issues?.length || 0;
        const issues = [...(this.cache.validation?.issues || [])];
        const fixNotes = [];
        this.store.mutate(st => {
          issues.forEach(it => {
            if (it.fixCode) {
              const note = applySingleAutoFix(st, it.fixCode, it.roomId || getActiveRoom(st)?.id, it.cabId || '', it.fixMeta || null);
              if (note) fixNotes.push(note);
            }
          });
        });
        const afterCount = this.cache.validation?.issues?.length || 0;
        if (afterCount === 0) {
          this.toast(fixNotes.length ? `⚡ Коригирани всички грешки (${fixNotes[0]}) → 0 грешки!` : '⚡ Всички грешки са коригирани автоматично → 0 грешки!');
        } else if (afterCount < beforeCount) {
          this.toast(`⚡ Коригирани ${beforeCount - afterCount} проблема (остават ${afterCount} за ръчна проверка).`);
        } else {
          this.toast(`⚠️ Остават ${afterCount} проблема — провери размерите на детайла или листа ръчно.`);
        }
        if (this._openValidatorModal) this._openValidatorModal();
        return;
      }

      if (t.dataset.autofix) {
        const code = t.dataset.autofix;
        const rid = t.dataset.fixRoom || getActiveRoom(this.store.state)?.id;
        const cid = t.dataset.fixCab || '';
        let meta = null;
        if (t.dataset.fixMeta) {
          try { meta = JSON.parse(t.dataset.fixMeta); } catch (e) {}
        }
        const beforeCount = this.cache.validation?.issues?.length || 0;
        let note = null;
        this.store.mutate(st => { note = applySingleAutoFix(st, code, rid, cid, meta); });
        const afterCount = this.cache.validation?.issues?.length || 0;
        if (afterCount < beforeCount) {
          this.toast(note ? `⚡ Поправено: ${note}` : '⚡ Грешката е коригирана автоматично!');
        } else if (note) {
          this.toast(`ℹ️ Приложено (${note}), но все още има ${afterCount} предупреждения.`);
        } else {
          this.toast('⚠️ Тази грешка изисква ръчна корекция на размерите или формата на плочата.');
        }
        if (this._openValidatorModal) this._openValidatorModal();
        return;
      }

      // Навигация и действия за таб „Договор, Анекс и Протокол“
      if (t.dataset.jumpTab) {
        this.store.mutate(st => { st.ui.activeTab = t.dataset.jumpTab; }, { recordHistory: false });
        return;
      }
      if (t.dataset.legalMode) {
        this.store.mutate(st => { st.legal.mode = t.dataset.legalMode; }, { recordHistory: false });
        return;
      }
      if (t.dataset.legalSub) {
        this.store.mutate(st => { st.legal.subTab = t.dataset.legalSub; }, { recordHistory: false });
        return;
      }
      if (t.dataset.printLegal) {
        printLegalDocument(t.dataset.printLegal, num(t.dataset.copies, 1), this.store.state, this.cache.pricing);
        return;
      }
      if (t.dataset.addAnnex) {
        const kind = t.dataset.addAnnex;
        const defName = kind === 'labor' ? 'Допълнителен монтаж / изработка' : (kind === 'material' ? 'Допълнителен материал / обков' : 'Допълнителна позиция');
        this.store.mutate(st => {
          st.legal.annex.items = st.legal.annex.items || [];
          st.legal.annex.items.push({
            id: uid('anx'),
            kind,
            name: defName,
            unit: 'бр.',
            qty: 1,
            basePrice: kind === 'labor' ? 50 : 30,
            applyHidden: kind === 'labor'
          });
        });
        return;
      }
      if (t.dataset.delAitem) {
        this.store.mutate(st => {
          st.legal.annex.items = (st.legal.annex.items || []).filter(x => x.id !== t.dataset.delAitem);
        });
        return;
      }

      // Бърза смяна на дръжките за ВСИЧКИ шкафове в активната стая (Вертикални / Хоризонтални / Авто / Без)
      if (t.dataset.bulkHandles) {
        const mode = t.dataset.bulkHandles;
        let changed = 0;
        this.store.mutate(st => {
          const ar = getActiveRoom(st);
          if (ar) ar.handleStyle = mode === 'none' ? 'none_gola' : 'standard';
          const rCabs = getRoomCabinets(st);
          const rCabIds = new Set(rCabs.map(c => c.id));
          rCabs.forEach(c => {
            if (c.type === 'custom') return;
            c.handleOrient = mode;
            c.handleStyle = mode === 'none' ? 'none_gola' : 'standard';
            if (mode === 'auto') c.handlePos = 'auto';
            if (c.frontOverrides && typeof c.frontOverrides === 'object') {
              Object.keys(c.frontOverrides).forEach(fk => {
                delete c.frontOverrides[fk].handleMode;
                delete c.frontOverrides[fk].handlePos;
                pruneFrontOv(c, fk);
              });
            }
            changed++;
          });
          // Изчистваме индивидуалните override-и за дръжки в тази стая, за да се приложи масовият избор чисто
          Object.keys(st.partOverrides || {}).forEach(k => {
            if ([...rCabIds].some(id => k.startsWith(id + '_')) && (st.partOverrides[k]?.handleMode || st.partOverrides[k]?.handlePos)) {
              delete st.partOverrides[k].handleMode;
              delete st.partOverrides[k].handlePos;
              if (Object.keys(st.partOverrides[k]).length === 0) delete st.partOverrides[k];
            }
          });
        });
        const lbl = mode === 'vertical'
          ? '║ ВЕРТИКАЛНИ дръжки'
          : (mode === 'horizontal' ? '═ ХОРИЗОНТАЛНИ дръжки' : (mode === 'none' ? '🚫 БЕЗ дръжки (Push / TIP-ON)' : '✨ Автоматични дръжки'));
        this.toast(`🧲 Всички ${changed} шкафа в стаята са с ${lbl}`);
        return;
      }

      // 1-клик превключвател „Подравняване на фронта: Равна линия (модерна) / С 20 мм козирка на плота“
      if (t.dataset.setFrontAlign) {
        const mode = t.dataset.setFrontAlign === 'overhang' ? 'overhang' : 'flush';
        this.store.mutate(st => {
          const ar = getActiveRoom(st);
          applyRoomFrontAlignment(ar, st, mode);
        });
        this.cad2d.fitToView();
        this.toast(
          mode === 'flush'
            ? '📏 Равна линия: долните шкафове (Z=20 мм), колоните, антресолът и цокълът са подравнени на 1 права линия!'
            : '📐 Класически режим: долните шкафове са на Z=0 мм с 20 мм козирка на плота.'
        );
        return;
      }

      // Избор към коя стена (Стена А или Стена Б) принадлежи горният / долният ъгъл на Г-образна кухня
      if (t.dataset.setCorner) {
        const [partKind, side] = t.dataset.setCorner.split(':');
        const overrides = {};
        if (partKind === 'upper') overrides.upperCornerSide = side;
        if (partKind === 'lower') overrides.lowerCornerSide = side;
        try {
          const result = sanitizeActiveRoomKitchen(this.store.state, overrides);
          this._applyAiKitchenResult(result);
          const partLbl = partKind === 'upper' ? 'Горният ъгъл' : 'Долният ъгъл';
          this.toast(`📐 ${partLbl} вече се усвоява изцяло от Стена ${side} (без загубено място!)`);
        } catch (err) {
          this.toast(`⚠️ ${err.message || String(err)}`);
        }
        return;
      }

      // Бърза смяна на канта на вратите за ВСИЧКИ шкафове в активната стая (Закрит / Полуоткрит / Открит)
      if (t.dataset.bulkDoorstyle) {
        const style = t.dataset.bulkDoorstyle;
        let changed = 0;
        this.store.mutate(st => {
          st.settings.doorStyle = style;
          const rc = getRoomCabinets(st);
          // Определяме основния цвят на корпуса в стаята — ако има 1–2 шкафа с различен корпус, уеднаквяваме ги, за да няма черен кант при Открит кант!
          const bCounts = new Map();
          const nonCustom = rc.filter(c => c.type !== 'custom');
          nonCustom.forEach(c => { if (c.bodyMatId) bCounts.set(c.bodyMatId, (bCounts.get(c.bodyMatId) || 0) + 1); });
          let domBody = null, domCnt = 0;
          bCounts.forEach((cnt, id) => { if (cnt > domCnt) { domCnt = cnt; domBody = id; } });
          const shouldUnifyOutlierBody = domBody && nonCustom.length >= 3 && (domCnt / nonCustom.length) >= 0.6;

          const roomCabIds = new Set();
          rc.forEach(c => {
            if (c.type === 'custom') return;
            roomCabIds.add(c.id);
            if (c.doorMaterialType === 'glass' && (c.glassHingeType || 'clamp') === 'clamp') return;
            c.doorStyle = style;
            if (c.doorMaterialType !== 'glass') {
              c.doorGapOuter = num(st.settings.doorGapOuter, 2);
              c.doorGapInner = num(st.settings.doorGapInner, 2);
            }
            if (shouldUnifyOutlierBody && c.bodyMatId !== domBody) {
              c.bodyMatId = domBody;
            }
            changed++;
          });
          // Изчистваме евентуални ръчни презаписвания на цвят на страници/дъно/царга в стаята
          if (shouldUnifyOutlierBody) {
            Object.keys(st.partOverrides || {}).forEach(k => {
              const isRoomCarcass = [...roomCabIds].some(id => k.startsWith(id + '_side') || k.startsWith(id + '_bottom') || k.startsWith(id + '_top') || k.startsWith(id + '_stretcher'));
              if (isRoomCarcass && st.partOverrides[k]?.matId) delete st.partOverrides[k].matId;
            });
          }
        });
        const lbl = style === 'inset'
          ? 'ОТКРИТ кант (вътрешни врати → Криви панти)'
          : (style === 'half_overlay' ? 'ПОЛУОТКРИТ кант (Полукриви панти)' : 'ЗАКРИТ кант (външни врати → Прави панти)');
        this.toast(`🚪 Всички ${changed} шкафа в стаята са с ${lbl}`);
        return;
      }

      // Бързи действия за вътрешността на избрания шкаф (Скрий вратичките, Вертикални/Хоризонтални, +Рафт, -Рафт, +Закачалка, Лост)
      if (t.dataset.quickDoororient || t.dataset.bulkWallDoors) {
        const applyOrient = (c, mode) => {
          if (!c || c.type === 'custom' || (c.type === 'wall' && c.doors === 0 && c.width <= 340)) return;
          if (mode === 'vertical') {
            c.doorOpenType = 'hinged';
            const blindW = (c.type === 'corner' || num(c.blindWidth, 0) > 0) ? num(c.blindWidth, 0) : 0;
            const openW = Math.max(180, num(c.width, 600) - blindW);
            if (c.type === 'tall') c.doors = openW <= 650 ? 1 : 2;
            else if (blindW > 0) c.doors = openW <= 600 ? 1 : 2;
            else c.doors = openW <= 580 ? 1 : (openW <= 1180 ? 2 : Math.ceil(openW / 550));
          } else {
            c.doorOpenType = 'lift';
            if (!c.liftMechanism) c.liftMechanism = num(c.height, 720) >= 640 ? 'aventos_hf' : 'gas';
            c.doors = c.liftMechanism === 'aventos_hf' ? 2 : Math.min(2, Math.max(1, num(c.doors, 1)));
          }
        };

        if (t.dataset.bulkWallDoors) {
          const mode = t.dataset.bulkWallDoors;
          let changed = 0;
          this.store.mutate(st => {
            const rc = getRoomCabinets(st);
            rc.forEach(c => {
              if (c.type === 'wall' && c.doors > 0) {
                applyOrient(c, mode);
                changed++;
              }
            });
          });
          this.toast(mode === 'vertical'
            ? `║ Всички ${changed} горни шкафа са с ВЕРТИКАЛНИ врати (настрани)`
            : `═ Всички ${changed} горни шкафа са с ХОРИЗОНТАЛНИ (вдигащи) врати`);
          return;
        }

        if (t.dataset.quickDoororient) {
          const mode = t.dataset.quickDoororient;
          const cabId = this.store.state.ui.selectedCabId;
          if (!cabId) return;
          this.store.mutate(st => {
            const c = st.cabinets.find(x => x.id === cabId);
            if (c) applyOrient(c, mode);
          });
          this.toast(mode === 'vertical' ? '║ Вратичките са сменени на ВЕРТИКАЛНИ (настрани)' : '═ Вратичките са сменени на ХОРИЗОНТАЛНИ (вдигащи нагоре)');
          return;
        }
      }

      // 1-клик превключване Единичен ↔ Двоен (врати / чекмеджета) за всеки избран шкаф
      if (t.dataset.cabFront) {
        const [kind, rawCnt] = String(t.dataset.cabFront).split(':');
        const cnt = Math.max(0, parseInt(rawCnt, 10) || 0);
        const cabId = this.store.state.ui.selectedCabId;
        if (!cabId) return;
        this.store.mutate(st => {
          const c = st.cabinets.find(x => x.id === cabId);
          if (!c) return;
          if (kind === 'doors') {
            c.doors = cnt;
            c.drawers = 0;
            if (cnt === 0) {
              // Отворен шкаф без врати
            } else if (c.doorOpenType === 'lift') {
              if (cnt === 1 && c.liftMechanism === 'aventos_hf') c.liftMechanism = 'gas';
              else if (cnt === 2 && num(c.height, 720) >= 540) c.liftMechanism = 'aventos_hf';
              else if (cnt >= 3) c.doorOpenType = 'hinged';
            }
          } else if (kind === 'drawers') {
            c.drawers = cnt;
            c.doors = 0;
            if (c.appliance === 'oven') c.appliance = '';
          }
        });
        this.toast(kind === 'doors'
          ? (cnt === 0 ? '⬜ Шкафът е превключен на отворен (без врати)' : `🚪 Зададени: ${cnt} ${cnt === 1 ? 'врата (единичен)' : 'врати (двоен/многокрилен)'}`)
          : `🗄️ Зададени: ${cnt} ${cnt === 1 ? 'чекмедже (единично)' : 'чекмеджета'}`);
        return;
      }

      if (t.dataset.cabAction) {
        const act = t.dataset.cabAction;
        const cabId = this.store.state.ui.selectedCabId;
        if (!cabId) return;
        this.store.mutate(st => {
          const c = st.cabinets.find(x => x.id === cabId);
          if (!c) return;
          if (act === 'toggle-hide-doors') c.hideDoorsVisual = !c.hideDoorsVisual;
          else if (act === 'inc-door') {
            c.doors = Math.min(12, Math.floor(num(c.doors, 0)) + 1);
            if (c.doorOpenType === 'lift' && c.doors >= 3) c.doorOpenType = 'hinged';
            else if (c.doorOpenType === 'lift' && c.doors === 2 && num(c.height, 720) >= 540) c.liftMechanism = 'aventos_hf';
          } else if (act === 'dec-door') {
            c.doors = Math.max(0, Math.floor(num(c.doors, 0)) - 1);
            if (c.doorOpenType === 'lift' && c.doors === 1 && c.liftMechanism === 'aventos_hf') c.liftMechanism = 'gas';
          } else if (act === 'inc-drawer') {
            c.drawers = Math.min(10, Math.floor(num(c.drawers, 0)) + 1);
          } else if (act === 'dec-drawer') {
            c.drawers = Math.max(0, Math.floor(num(c.drawers, 0)) - 1);
          } else if (act === 'split-cabinet') {
            const idx = st.cabinets.findIndex(x => x.id === c.id);
            const curW = Math.max(240, Math.round(num(c.width, 600)));
            const half1 = Math.max(120, Math.round(curW / 2));
            const half2 = Math.max(120, curW - half1);
            const rot = ((num(c.rotY, 0) % 360) + 360) % 360;
            const clone = JSON.parse(JSON.stringify(c));
            clone.id = uid('cab');
            c.width = half1;
            clone.width = half2;
            if (c.doors > 1 && c.doorOpenType !== 'lift') {
              const d1 = Math.max(1, Math.floor(c.doors / 2));
              const d2 = Math.max(1, c.doors - d1);
              c.doors = d1;
              clone.doors = d2;
            }
            clone.name = `${c.name} (2)`;
            if (rot === 90 || rot === 270) clone.z = num(c.z, 0) + half1;
            else clone.x = num(c.x, 0) + half1;
            st.cabinets.splice(idx + 1, 0, clone);
          } else if (act === 'set-doors-vertical') {
            c.doorOpenType = 'hinged';
            const blindW = (c.type === 'corner' || num(c.blindWidth, 0) > 0) ? num(c.blindWidth, 0) : 0;
            const openW = Math.max(180, num(c.width, 600) - blindW);
            if (c.type === 'tall') c.doors = openW <= 660 ? 1 : 2;
            else if (blindW > 0) c.doors = openW <= 640 ? 1 : 2;
            else c.doors = openW <= 640 ? 1 : (openW <= 1220 ? 2 : Math.ceil(openW / 580));
          } else if (act === 'set-doors-horizontal') {
            c.doorOpenType = 'lift';
            if (!c.liftMechanism) c.liftMechanism = num(c.height, 720) >= 640 ? 'aventos_hf' : 'gas';
            c.doors = c.liftMechanism === 'aventos_hf' ? 2 : Math.min(2, Math.max(1, num(c.doors, 1)));
          } else if (act === 'toggle-lift') {
            if (c.doorOpenType === 'lift') {
              c.doorOpenType = 'hinged';
              const openW = Math.max(180, num(c.width, 600) - num(c.blindWidth, 0));
              c.doors = openW <= 640 ? 1 : 2;
            } else {
              c.doorOpenType = 'lift';
              if (!c.liftMechanism) c.liftMechanism = num(c.height, 720) >= 640 ? 'aventos_hf' : 'gas';
              c.doors = c.liftMechanism === 'aventos_hf' ? 2 : Math.min(2, Math.max(1, num(c.doors, 1)));
            }
          }
          else if (act === 'add-shelf') c.shelves = Math.min(18, Math.floor(num(c.shelves, 0)) + 1);
          else if (act === 'rem-shelf') c.shelves = Math.max(0, Math.floor(num(c.shelves, 0)) - 1);
          else if (act === 'add-hook') c.hooks = Math.min(20, Math.floor(num(c.hooks, 0)) + 1);
          else if (act === 'rem-hook') c.hooks = Math.max(0, Math.floor(num(c.hooks, 0)) - 1);
          else if (act === 'toggle-rail') c.hasRail = !c.hasRail;
        }, { recordHistory: act !== 'toggle-hide-doors' });
        if (act === 'set-doors-vertical') this.toast('║ Вратичките са сменени на ВЕРТИКАЛНИ (настрани)');
        else if (act === 'set-doors-horizontal') this.toast('═ Вратичките са сменени на ХОРИЗОНТАЛНИ (вдигащи нагоре)');
        else if (act === 'split-cabinet') this.toast('✂️ Шкафът е разделен на 2 отделни шкафа (Ctrl+Z за отмяна)');
        else if (act === 'inc-door' || act === 'dec-door') this.toast('🚪 Броят врати е обновен');
        else if (act === 'inc-drawer' || act === 'dec-drawer') this.toast('🗄️ Броят чекмеджета е обновен');
        else if (act === 'toggle-lift') {
          const isNowLift = this.store.state.cabinets.find(x => x.id === cabId)?.doorOpenType === 'lift';
          this.toast(isNowLift ? '⬆️ Вратичките са превключени на вдигащи нагоре (клапа)' : '🚪 Вратичките са върнати на стандартно отваряне настрани');
        }
        else if (act === 'add-shelf') this.toast('+ Добавен рафт вътре в шкафа');
        else if (act === 'rem-shelf') this.toast('− Премахнат рафт');
        else if (act === 'add-hook') this.toast('🪝 + Добавена закачалка вътре в шкафа');
        else if (act === 'rem-hook') this.toast('🪝 − Премахната закачалка');
        else if (act === 'toggle-rail') this.toast('🧥 Лостът за дрехи е превключен');
        return;
      }

      // Стартиране на нов проект от модала
      if (t.dataset.startProject) {
        const mode = t.dataset.startProject;
        const projectName = document.getElementById('np-name')?.value || 'Нов проект';
        const clientName = document.getElementById('np-client')?.value || '';
        const roomW = num(document.getElementById('np-room-w')?.value, 3200);
        const roomH = num(document.getElementById('np-room-h')?.value, 2600);
        document.getElementById('new-project-modal').style.display = 'none';
        this.store.createNewProject({ projectName, clientName, roomW, roomH, startMode: mode });
        this.cad2d.fitToView();
        this.cad3d.setCameraPreset('iso', this.store.state);
        if (mode === 'blank') this.toast('✏️ Готово! Влачи с мишката в 2D, за да начертаеш първия шкаф (или избери шаблон вляво)');
        else if (mode === 'free_draw') this.toast('📏 Готово! Влачи с мишката в 2D, за да начертаеш първата плоскост');
        else this.toast('🗄️ Създаден е нов проект с примерна кухня');
        return;
      }

      // Отваряне / Изтриване на запазен проект от „Моите проекти“
      if (t.dataset.openSavedProj) {
        if (this.store.loadProjectFromLibrary(t.dataset.openSavedProj)) {
          document.getElementById('projects-modal').style.display = 'none';
          this.cad2d.fitToView();
          this.cad3d.setCameraPreset('iso', this.store.state);
          this.toast('📂 Проектът е отворен');
        }
        return;
      }
      if (t.dataset.delSavedProj) {
        if (!confirm('Да изтрия ли този запазен проект?')) return;
        this.store.deleteProjectFromLibrary(t.dataset.delSavedProj);
        this._renderProjectsModalList();
        this.toast('🗑️ Изтрит от „Моите проекти“');
        return;
      }

      if (t.dataset.jumpCab) {
        const modal = document.getElementById('validator-modal');
        if (modal) modal.style.display = 'none';
        this.inspTab = t.dataset.jumpPart ? 'part' : 'cabinet';
        this.store.mutate(st => {
          st.ui.activeTab = 'design';
          if (t.dataset.jumpRoom && (st.rooms || []).some(r => r.id === t.dataset.jumpRoom)) {
            st.ui.activeRoomId = t.dataset.jumpRoom;
            st.room = st.rooms.find(r => r.id === t.dataset.jumpRoom);
          }
          st.ui.selectedCabId = t.dataset.jumpCab;
          st.ui.selectedPartKey = t.dataset.jumpPart || null;
        }, { recordHistory: false });
        this.cad2d.fitToView();
        this.cad3d.setCameraPreset('iso', this.store.state);
        return;
      }

      if (t.dataset.exp) {
        const kind = t.dataset.exp;
        if (kind === 'labels-pdf') exportLabelsPdf(this.cache.parts, this.store.state);
        else if (kind === 'drilling-pdf') exportDrillingPdf(this.cache.parts, this.store.state);
        else if (kind === 'order-pdf') exportMaterialsOrderPdf(this.cache.nesting, this.cache.pricing, this.store.state);
        else if (kind === 'cnc-dxf') { exportCncDxf(this.cache.parts, this.store.state); this.toast('⚙️ DXF файлът за CNC е изтеглен'); }
        else if (kind === 'csv-cut') { exportCutlistCsv(this.cache.parts, this.store.state, 'cut'); this.toast('📊 CSV (приспаднати кантове) е изтеглен'); }
        else if (kind === 'csv-fin') { exportCutlistCsv(this.cache.parts, this.store.state, 'finished'); this.toast('📊 CSV (крайни размери) е изтеглен'); }
        else if (kind === 'csv-supplier') { exportCutlistCsv(this.cache.parts, this.store.state, 'supplier'); this.toast('📋 Бланка Стилекс/JAF/Димат е изтеглена'); }
        return;
      }

      // Добавяне на шаблон
      if (t.dataset.addTpl) {
        this._addCabinetFromTemplate(t.dataset.addTpl);
        return;
      }

      // Копиране / Изтриване на шкаф
      if (t.dataset.dupCab) {
        e.stopPropagation();
        this.store.mutate(st => {
          const src = st.cabinets.find(c => c.id === t.dataset.dupCab);
          if (!src) return;
          const copy = JSON.parse(JSON.stringify(src));
          copy.id = uid('cab');
          copy.name = src.name + ' (копие)';
          copy.x = num(src.x, 0) + num(src.width, 600);
          st.cabinets.push(copy);
          (st.customParts || []).filter(cp => cp.cabId === src.id).forEach(cp => {
            st.customParts.push(Object.assign({}, cp, { id: uid('cp'), cabId: copy.id }));
          });
          st.ui.selectedCabId = copy.id;
        });
        this.toast('📋 Шкафът е копиран');
        return;
      }
      if (t.dataset.delCab) {
        e.stopPropagation();
        this.store.mutate(st => {
          st.cabinets = st.cabinets.filter(c => c.id !== t.dataset.delCab);
          st.customParts = st.customParts.filter(cp => cp.cabId !== t.dataset.delCab);
          if (st.ui.selectedCabId === t.dataset.delCab) {
            st.ui.selectedCabId = st.cabinets[0]?.id || null;
          }
        });
        this.toast('🗑️ Шкафът е изтрит');
        return;
      }

      // Избор на шкаф от дървото -> винаги показва оразмеряването на шкафа!
      if (t.dataset.selectCab) {
        this.inspTab = 'cabinet';
        this.store.mutate(st => {
          st.ui.selectedCabId = t.dataset.selectCab;
          st.ui.selectedPartKey = null;
          st.ui.selectedFrontKey = null;
        }, { recordHistory: false });
        return;
      }

      // Бутони в инспектора за шкаф
      if (t.id === 'btn-cab-to-ceil' || t.id === 'btn-cab-below-ceil') {
        const offset = t.id === 'btn-cab-below-ceil' ? 120 : 0;
        this.store.mutate(st => {
          const cab = st.cabinets.find(c => c.id === st.ui.selectedCabId);
          if (!cab) return;
          const leg = cab.type === 'wall' ? 0 : num(cab.legH, 0);
          const base = cab.type === 'wall' ? num(cab.mountY ?? cab.y, 1460) : 0;
          cab.height = Math.max(180, st.room.height - leg - base - offset);
        });
        this.toast('⬆️ Височината е изчислена спрямо тавана');
        return;
      }
      if (t.id === 'btn-cab-snap-next') {
        this.store.mutate(st => {
          const idx = st.cabinets.findIndex(c => c.id === st.ui.selectedCabId);
          if (idx <= 0) return;
          const cur = st.cabinets[idx];
          const prevSame = [...st.cabinets.slice(0, idx)].reverse().find(c => (c.type === 'wall') === (cur.type === 'wall'));
          if (prevSame) cur.x = num(prevSame.x, 0) + num(prevSame.width, 0);
        });
        this.toast('🧲 Прилепено без луфт');
        return;
      }

      // Изтриване на свободна плоскост
      if (t.dataset.delFp) {
        this.store.mutate(st => {
          const cab = st.cabinets.find(c => c.id === st.ui.selectedCabId);
          if (cab?.freeParts) cab.freeParts = cab.freeParts.filter(f => f.id !== t.dataset.delFp);
        });
        return;
      }

      // Препятствия в стаята
      if (t.dataset.addObs) {
        const type = t.dataset.addObs;
        const defs = {
          window: { name: 'Прозорец', x: 1600, y: 1000, width: 1000, height: 1200, depth: 150 },
          door: { name: 'Врата', x: 2400, y: 0, width: 850, height: 2050, depth: 150 },
          column: { name: 'Колона', x: 0, y: 0, width: 300, height: this.store.state.room.height, depth: 300 }
        };
        this.store.mutate(st => {
          st.room.obstacles = st.room.obstacles || [];
          st.room.obstacles.push(Object.assign({ id: uid('obs'), type }, defs[type]));
        });
        return;
      }
      if (t.dataset.delObs) {
        this.store.mutate(st => {
          st.room.obstacles = (st.room.obstacles || []).filter(o => o.id !== t.dataset.delObs);
        });
        return;
      }

      // Циклично кантиране (Няма -> 0.8 мм -> 2 мм -> Няма)
      if (t.dataset.cycleEdge) {
        e.stopPropagation();
        const partKey = t.dataset.cycleEdge;
        const side = t.dataset.edgeSide;
        const part = this.cache.parts.find(p => p.key === partKey);
        if (!part) return;
        this.store.mutate(st => {
          const cur = Object.assign({ l1: 0, l2: 0, w1: 0, w2: 0 }, st.edgeOverrides[partKey] || part.edge);
          const v = num(cur[side], 0);
          cur[side] = v === 0 ? 0.8 : (v < 1.5 ? 2 : 0);
          st.edgeOverrides[partKey] = cur;
        });
        return;
      }

      // Бързи пресети за кант на избран детайл
      if (t.dataset.presetPartEdge) {
        const key = t.dataset.presetPartEdge;
        const p = t.dataset.presetVal;
        const map = {
          '4x2': { l1: 2, l2: 2, w1: 2, w2: 2 },
          '4x08': { l1: 0.8, l2: 0.8, w1: 0.8, w2: 0.8 },
          '1x08': { l1: 0.8, l2: 0, w1: 0, w2: 0 },
          'none': { l1: 0, l2: 0, w1: 0, w2: 0 }
        };
        this.store.mutate(st => { st.edgeOverrides[key] = map[p]; });
        return;
      }

      // Масово кантиране врати и чела = 4×2 мм (коректно хваща и „Чекмедже лице“!)
      if (t.id === 'btn-bulk-doors-2mm') {
        this.store.mutate(st => {
          this.cache.parts.forEach(p => {
            if (p.role === 'door' || p.role === 'drawer_front' || p.role === 'blind' || /врат|лице|чело/i.test(p.partName)) {
              st.edgeOverrides[p.key] = { l1: 2, l2: 2, w1: 2, w2: 2 };
            }
          });
        });
        this.toast('🚪 Всички врати и чела на чекмеджета са зададени на 4×2 мм');
        return;
      }

      // Задаване на 1/2/3/4 кантирани страни на РЕАЛНО избрания ред в таблицата
      if (t.dataset.selSides) {
        const cnt = num(t.dataset.selSides, 1);
        const selKey = this.store.state.ui.selectedPartKey;
        const part = this.cache.parts.find(p => p.key === selKey) || this.cache.parts.find(p => p.matCategory !== 'hdf');
        if (!part) return this.toast('Избери детайл от таблицата.');
        const order = ['l1', 'l2', 'w1', 'w2'];
        const obj = { l1: 0, l2: 0, w1: 0, w2: 0 };
        for (let i = 0; i < Math.min(4, cnt); i++) obj[order[i]] = 0.8;
        this.store.mutate(st => { st.edgeOverrides[part.key] = obj; });
        this.toast(`Зададени ${cnt} кантирани страни (0.8 мм) на „${part.partName}“`);
        return;
      }

      // Добавяне / Изтриване на свободен детайл
      if (t.id === 'btn-add-cp') {
        const name = document.getElementById('new-cp-name')?.value.trim();
        if (!name) return this.toast('Въведи име на детайла.');
        const cabId = document.getElementById('new-cp-cab')?.value || '';
        const matId = document.getElementById('new-cp-mat')?.value || this.store.state.settings.defaultBodyMatId;
        const len = Math.max(20, num(document.getElementById('new-cp-len')?.value, 600));
        const wid = Math.max(20, num(document.getElementById('new-cp-wid')?.value, 300));
        const qty = Math.max(1, Math.floor(num(document.getElementById('new-cp-qty')?.value, 1)));
        this.store.mutate(st => {
          st.customParts.push({ id: uid('cp'), cabId, name, matId, len, wid, qty });
        });
        this.toast(`+ Добавен детайл „${name}“`);
        return;
      }
      if (t.dataset.delCp) {
        e.stopPropagation();
        this.store.mutate(st => {
          st.customParts = st.customParts.filter(cp => cp.id !== t.dataset.delCp);
        });
        return;
      }

      // Избор на ред в таблицата Детайли
      if (t.dataset.selectPartRow) {
        this.store.mutate(st => {
          st.ui.selectedPartKey = t.dataset.selectPartRow;
          if (t.dataset.partCab) st.ui.selectedCabId = t.dataset.partCab;
        }, { recordHistory: false });
        return;
      }

      if (t.id === 'btn-max-optimize') {
        this.store.mutate(st => {
          st.settings.respectGrain = !st.settings.respectGrain;
          st.settings.allowRotateNonGrain = true;
          st.settings.cutStrategy = 'auto';
        });
        const r = this.cache.nesting;
        this.toast(this.store.state.settings.respectGrain
          ? `🪵 Фладерът е заключен — нужни са ${r.totalSheets} листа`
          : `🚀 Макс. оптимизация активна — нужни са ${r.totalSheets} листа (${r.overallUtilPct}% използваемост)`);
        return;
      }
      if (t.id === 'btn-nest-pdf-prod') {
        exportProductionPdf(this.cache.parts, this.cache.nesting, this.cache.pricing, this.store.state, this.store.state.ui.snapshot3dDataUrl);
        return;
      }

      // Добавяне на нов материал
      if (t.id === 'btn-add-material') {
        this.store.mutate(st => {
          st.materials.push({
            id: uid('mat'),
            name: `Нов декор ПДЧ #${st.materials.length + 1}`,
            roleNote: 'Врати / Корпус (надпиши)',
            category: 'pdch',
            thickness: 18,
            sheetL: 2800,
            sheetW: 2070,
            pricePerSheet: 75.0,
            color: '#94a3b8',
            secondaryColor: '#64748b',
            finish: 'matte',
            hasGrain: false
          });
        });
        this.toast('+ Добавен нов материал');
        return;
      }

      // Обков и оферта бутони
      if (t.id === 'btn-hw-recalc') {
        this.store.mutate(st => {
          st.hardware = generateAutoHardware(st);
        });
        this.toast('🪄 Обковът е преизчислен по Blum стандарти');
        return;
      }
      if (t.id === 'btn-hw-add') {
        this.store.mutate(st => {
          st.hardware.push({ id: uid('hw'), name: 'Нов обков / аксесоар', unit: 'бр.', qty: 1, price: 5.0, auto: false });
        });
        return;
      }
      if (t.dataset.delHw) {
        this.store.mutate(st => {
          st.hardwareAutoSync = false;
          st.hardware = st.hardware.filter(h => h.id !== t.dataset.delHw);
        });
        return;
      }
      if (t.dataset.pricingView) {
        this.store.mutate(st => { st.ui.pricingView = t.dataset.pricingView; }, { recordHistory: false });
        return;
      }
      if (t.id === 'btn-q-pdf-client') {
        exportClientPdf(this.store.state, this.cache.pricing, this.store.state.ui.snapshot3dDataUrl);
        return;
      }
      if (t.id === 'btn-q-pdf-prod') {
        exportProductionPdf(this.cache.parts, this.cache.nesting, this.cache.pricing, this.store.state, this.store.state.ui.snapshot3dDataUrl);
        return;
      }
      if (t.id === 'btn-q-viber') {
        copyClientQuoteViber(this.store.state, this.cache.pricing).then(() => this.toast('💜 Копирано за Viber (€)'));
        return;
      }
      if (t.id === 'btn-q-csv') {
        exportCutlistCsv(this.cache.parts, this.store.state);
        this.toast('📊 CSV файлът е изтеглен');
        return;
      }
    });

    // Обработка на всички промени по полета (change за стабилен фокус без замръзване!)
    document.body.addEventListener('change', (e) => {
      const el = e.target;

      if (el.dataset.frontFrameCab && el.dataset.frontFrameKey) {
        const cid = el.dataset.frontFrameCab;
        const rawKey = el.dataset.frontFrameKey;
        const fStyle = el.value;
        const targetKeys = rawKey === '__checked__' ? [...this._getCheckedFrontSet(cid)] : [rawKey];
        if (!targetKeys.length) return;
        this.store.mutate(st => {
          const cab = st.cabinets.find(c => c.id === cid);
          if (!cab) return;
          cab.frontOverrides = cab.frontOverrides || {};
          targetKeys.forEach(fk => {
            const cur = Object.assign({}, cab.frontOverrides[fk] || {});
            cur.frontType = 'glass';
            cur.frameStyle = fStyle;
            if (!cur.glassStyle) cur.glassStyle = cab.glassStyle || 'clear';
            cab.frontOverrides[fk] = cur;
          });
        });
        const fLbl = { alu_black: 'Алуминиева черна (20 мм)', alu_gold: 'Алуминиева златна (20 мм)', wood_mdf: 'Дървена / МДФ рамка (55 мм)' }[fStyle] || fStyle;
        this.toast(`🖼️ Рамка витрина: ${fLbl}`);
        return;
      }

      if (el.dataset.frontChkCab && el.dataset.frontChkKey) {
        const set = this._getCheckedFrontSet(el.dataset.frontChkCab);
        if (el.checked) set.add(el.dataset.frontChkKey);
        else set.delete(el.dataset.frontChkKey);
        this._renderInspector();
        return;
      }

      if (el.id === 'sel-parts-scope') {
        this.store.mutate(st => { st.ui.partsScope = el.value; }, { recordHistory: false });
        return;
      }
      if (el.id === 'chk-hw-autosync') {
        this.store.mutate(st => { st.hardwareAutoSync = el.checked; });
        return;
      }
      if (el.id === 'sel-sheet-preset' && el.value) {
        const preset = SHEET_PRESETS.find(p => p.id === el.value);
        if (preset) {
          this.store.mutate(st => {
            st.materials.forEach(m => {
              if (m.category === 'pdch' || m.category === 'mdf') {
                m.sheetL = preset.sheetL;
                m.sheetW = preset.sheetW;
              }
            });
          });
          this.toast(`Приложен формат ${preset.sheetL}×${preset.sheetW} мм`);
        }
        return;
      }

      // Полета на избрания шкаф
      if (el.dataset.cabField) {
        const f = el.dataset.cabField;
        this.store.mutate(st => {
          const cab = st.cabinets.find(c => c.id === st.ui.selectedCabId);
          if (!cab) return;
          const numeric = ['width', 'height', 'depth', 'x', 'y', 'mountY', 'z', 'rotY', 'shelves', 'dividers', 'doors', 'drawers', 'legH', 'cabQty', 'blindWidth', 'doorEdgeMm', 'doorGapInner', 'doorGapOuter', 'hingesPerDoor', 'hooks', 'railY', 'hooksY', 'cornerRadius', 'railLevels', 'tvSizeInch', 'openingHeight', 'slatStep', 'slatWidth', 'slatDepth', 'mirrorHeight', 'mirrorRadius', 'hutchHeight'];
          cab[f] = numeric.includes(f) ? Math.max(0, num(el.value, 0)) : el.value;
          if (f === 'cornerRadius' && cab.cornerRadius > 0 && (!cab.curvedEdges || cab.curvedEdges === 'none')) {
            cab.curvedEdges = cab.type === 'floating_cube' ? 'all' : 'both';
          }
          if (f === 'rotY') {
            cab.facing = cab.rotY === 90 ? 'right' : (cab.rotY === 270 ? 'left' : (cab.rotY === 0 ? 'front' : undefined));
          }
          if (f === 'handleOrient') {
            cab.handleStyle = cab.handleOrient === 'none' ? 'none_gola' : 'standard';
          }
          // Ако превключим към стъклени вратички -> по подразбиране шнаперни панти за открит кант (3 мм фуга)
          if (f === 'doorMaterialType' && cab.doorMaterialType === 'glass') {
            if (!cab.glassHingeType) cab.glassHingeType = 'clamp';
            if (cab.glassHingeType === 'clamp') cab.doorStyle = 'inset';
            cab.doorGapInner = Math.max(3, num(cab.doorGapInner, 3));
            cab.doorGapOuter = Math.max(3, num(cab.doorGapOuter, 3));
            delete st.edgeOverrides[`${cab.id}_door`];
          }
          if (f === 'glassHingeType' && cab.glassHingeType === 'clamp') {
            cab.doorStyle = 'inset';
          }
          // При превключване на вдигащи врати или AVENTOS HF задаваме подходящи стойности по подразбиране
          if (f === 'doorOpenType' && cab.doorOpenType === 'lift') {
            if (!cab.liftMechanism) cab.liftMechanism = 'gas';
            if (num(cab.doors, 0) < 1) cab.doors = 1;
          }
          if (f === 'liftMechanism' && cab.liftMechanism === 'aventos_hf') {
            cab.doors = 2;
          }
          // Ако променим дебелината на канта на вратите, чистим ръчното презаписване на вратата за да влезе новият кант
          if (f === 'doorEdgeMm' && st.edgeOverrides[`${cab.id}_door`]) {
            delete st.edgeOverrides[`${cab.id}_door`];
          }
          if (f === 'mountY') cab.y = cab.mountY;
          if (f === 'type' && cab.type === 'wall') {
            cab.legH = 0;
            cab.mountY = cab.mountY || 1460;
            cab.y = cab.mountY;
          }
        });
        return;
      }
      if (el.dataset.cabChk) {
        const f = el.dataset.cabChk;
        this.store.mutate(st => {
          const cab = st.cabinets.find(c => c.id === st.ui.selectedCabId);
          if (cab) {
            cab[f] = el.checked;
            if (f === 'flutedDoors') cab.fluted = el.checked;
          }
        });
        return;
      }

      if (el.dataset.accentBandChk) {
        this.store.mutate(st => {
          const cab = st.cabinets.find(c => c.id === st.ui.selectedCabId);
          if (!cab) return;
          cab.accentBand = Object.assign(
            { enabled: false, orientation: 'horizontal', heightMm: 220, posRatio: 0.5, materialId: cab.bodyMatId || 'mat_oak_18' },
            cab.accentBand || {}
          );
          cab.accentBand.enabled = el.checked;
        });
        return;
      }
      if (el.dataset.accentBandField) {
        const f = el.dataset.accentBandField;
        this.store.mutate(st => {
          const cab = st.cabinets.find(c => c.id === st.ui.selectedCabId);
          if (!cab) return;
          cab.accentBand = Object.assign(
            { enabled: true, orientation: 'horizontal', heightMm: 220, posRatio: 0.5, materialId: cab.bodyMatId || 'mat_oak_18' },
            cab.accentBand || {}
          );
          cab.accentBand[f] = f === 'heightMm' ? Math.max(100, Math.min(600, num(el.value, 220))) : el.value;
        });
        return;
      }

      // Свободни плоскости (Free Drawing)
      if (el.dataset.fpId && el.dataset.fpField) {
        this.store.mutate(st => {
          const cab = st.cabinets.find(c => c.id === st.ui.selectedCabId);
          const fp = cab?.freeParts?.find(x => x.id === el.dataset.fpId);
          if (!fp) return;
          const f = el.dataset.fpField;
          fp[f] = ['len', 'wid', 'qty', 'x', 'y', 'z'].includes(f) ? num(el.value, 0) : el.value;
        });
        return;
      }

      // Помещение и препятствия
      if (el.dataset.roomField) {
        const f = el.dataset.roomField;
        this.store.mutate(st => {
          const r = getActiveRoom(st);
          if (!r) return;
          r[f] = f === 'name' ? (el.value.trim() || 'Стая') : Math.max(400, num(el.value, 2600));
        });
        this.cad2d.fitToView();
        return;
      }
      if (el.dataset.obsId && el.dataset.obsField) {
        this.store.mutate(st => {
          const o = (st.room.obstacles || []).find(x => x.id === el.dataset.obsId);
          if (o) o[el.dataset.obsField] = Math.max(0, num(el.value, 0));
        });
        return;
      }

      // Инженерни и ценови настройки
      if (el.dataset.setField) {
        const f = el.dataset.setField;
        const stringFields = ['joinery', 'backType', 'doorStyle', 'cutStrategy'];
        this.store.mutate(st => {
          st.settings[f] = stringFields.includes(f) ? el.value : num(el.value, 0);
          if (f === 'backType') st.settings.backTypeUserSet = true;
        });
        return;
      }
      if (el.dataset.setChk) {
        this.store.mutate(st => { st.settings[el.dataset.setChk] = el.checked; });
        return;
      }

      // Материали
      if (el.dataset.matId && el.dataset.matField) {
        this.store.mutate(st => {
          const m = st.materials.find(x => x.id === el.dataset.matId);
          if (!m) return;
          const f = el.dataset.matField;
          m[f] = ['thickness', 'sheetL', 'sheetW', 'pricePerSheet'].includes(f) ? num(el.value, 0) : el.value;
        });
        return;
      }
      if (el.dataset.matId && el.dataset.matChk) {
        this.store.mutate(st => {
          const m = st.materials.find(x => x.id === el.dataset.matId);
          if (m) m[el.dataset.matChk] = el.checked;
        });
        return;
      }

      // Метаданни на проекта
      if (el.dataset.metaField) {
        this.store.mutate(st => {
          const f = el.dataset.metaField;
          if (f === 'offerValidityDays') st.meta[f] = Math.max(1, num(el.value, 14));
          else if (f === 'discountPct') st.meta[f] = Math.max(0, Math.min(50, num(el.value, 0)));
          else st.meta[f] = el.value;
        });
        return;
      }

      // Локални настройки за Gemini AI (само в localStorage, никога в JSON на проекта)
      if (el.dataset.aiCfg) {
        const patch = el.dataset.aiCfg === 'model'
          ? { model: el.value, modelUserSet: true }
          : { [el.dataset.aiCfg]: el.value };
        const saved = saveAiSettings(patch);
        const modalKey = document.getElementById('ai-api-key');
        const modalMod = document.getElementById('ai-api-model');
        if (modalKey && el.dataset.aiCfg === 'apiKey') modalKey.value = saved.apiKey;
        if (modalMod && el.dataset.aiCfg === 'model') modalMod.value = saved.model;
        this._populateAiModelLists?.(saved.model);
        this.toast('🤖 AI настройките са запазени локално');
        return;
      }

      // Фирмени настройки (запазени и в localStorage)
      if (el.dataset.compField) {
        const f = el.dataset.compField;
        this.store.mutate(st => {
          st.company = st.company || {};
          st.company[f] = ['monthlyOverhead', 'billableDays'].includes(f) ? Math.max(0, num(el.value, 0)) : el.value;
          if (f === 'name') st.meta.companyName = el.value;
        });
        return;
      }

      // Скрити фирмени разходи (двупосочна синхронизация на „Дни за обекта“ с Договора!)
      if (el.dataset.hcField) {
        const f = el.dataset.hcField;
        this.store.mutate(st => {
          st.hiddenCosts = st.hiddenCosts || {};
          const val = f === 'overheadMode' ? el.value : Math.max(0, num(el.value, 0));
          st.hiddenCosts[f] = val;
          if (f === 'companyDays' && st.hiddenCosts.companyDaysSync !== false) {
            st.legal = st.legal || {};
            st.legal.durationDays = Math.max(1, Math.floor(val));
          }
        });
        return;
      }

      // Индивидуална редакция на отделен детайл (размери / материал)
      if (el.dataset.povKey && el.dataset.povField) {
        const key = el.dataset.povKey;
        const f = el.dataset.povField;
        this.store.mutate(st => {
          st.partOverrides = st.partOverrides || {};
          const cur = Object.assign({}, st.partOverrides[key] || {});
          cur[f] = f === 'matId' ? el.value : Math.max(1, num(el.value, 100));
          st.partOverrides[key] = cur;
        });
        return;
      }

      // Общ кухненски плот и Кухненски гръб (от модала)
      if (el.dataset.wtField || el.dataset.wtChk || el.dataset.bsField || el.dataset.bsChk) {
        this.store.mutate(st => {
          const r = getActiveRoom(st);
          if (!r) return;
          const defExt = createDefaultRoomExtras();
          r.worktop = Object.assign({}, defExt.worktop, r.worktop || {});
          r.backsplash = Object.assign({}, defExt.backsplash, r.backsplash || {});
          if (el.dataset.wtChk) r.worktop[el.dataset.wtChk] = el.checked;
          if (el.dataset.wtField) {
            const f = el.dataset.wtField;
            r.worktop[f] = f === 'matId' ? el.value : Math.max(0, num(el.value, 0));
          }
          if (el.dataset.bsChk) r.backsplash[el.dataset.bsChk] = el.checked;
          if (el.dataset.bsField) {
            const f = el.dataset.bsField;
            r.backsplash[f] = f === 'matId' ? el.value : Math.max(0, num(el.value, 0));
          }
        });
        this._renderWorktopModalBody();
        return;
      }
      if (el.dataset.hcChk) {
        const f = el.dataset.hcChk;
        this.store.mutate(st => {
          st.hiddenCosts = st.hiddenCosts || {};
          st.hiddenCosts[f] = el.checked;
        });
        return;
      }

      // Договор / Анекс / Протокол полета
      if (el.dataset.legalField) {
        const f = el.dataset.legalField;
        this.store.mutate(st => {
          st.legal = st.legal || {};
          st.legal[f] = ['durationDays', 'warrantyMonths'].includes(f) ? Math.max(1, Math.floor(num(el.value, 1))) : el.value;
        });
        return;
      }
      if (el.dataset.stageIdx !== undefined && el.dataset.stageField) {
        const idx = num(el.dataset.stageIdx, 0);
        const f = el.dataset.stageField;
        this.store.mutate(st => {
          const item = st.legal?.customStages?.[idx];
          if (item) item[f] = f === 'pct' ? Math.max(0, Math.min(100, num(el.value, 0))) : el.value;
        });
        return;
      }
      if (el.dataset.annexField) {
        const f = el.dataset.annexField;
        this.store.mutate(st => {
          st.legal.annex[f] = ['number', 'extraDays'].includes(f) ? Math.max(0, Math.floor(num(el.value, 0))) : el.value;
        });
        return;
      }
      if (el.dataset.aitemId && el.dataset.aitemField) {
        const f = el.dataset.aitemField;
        this.store.mutate(st => {
          const it = (st.legal?.annex?.items || []).find(x => x.id === el.dataset.aitemId);
          if (it) it[f] = ['qty', 'basePrice'].includes(f) ? Math.max(0, num(el.value, 0)) : el.value;
        });
        return;
      }
      if (el.dataset.aitemId && el.dataset.aitemChk) {
        this.store.mutate(st => {
          const it = (st.legal?.annex?.items || []).find(x => x.id === el.dataset.aitemId);
          if (it) it[el.dataset.aitemChk] = el.checked;
        });
        return;
      }
      if (el.dataset.protoField) {
        const f = el.dataset.protoField;
        this.store.mutate(st => {
          st.legal.protocol = st.legal.protocol || {};
          st.legal.protocol[f] = el.value;
        });
        return;
      }

      // Редакция на обков
      if (el.dataset.hwId && el.dataset.hwField) {
        this.store.mutate(st => {
          const h = (st.hardware || []).find(x => x.id === el.dataset.hwId);
          if (!h) return;
          const f = el.dataset.hwField;
          if (f === 'qty') {
            h.qty = Math.max(0, num(el.value, 0));
            st.hardwareAutoSync = false;
          } else if (f === 'price') {
            h.price = Math.max(0, num(el.value, 0));
          } else {
            h[f] = el.value;
          }
        });
      }
    });
  }

  _bindAiKitchenModal() {
    const modal = document.getElementById('ai-kitchen-modal');
    if (!modal) return;

    const dropzone = document.getElementById('ai-dropzone');
    const fileInput = document.getElementById('ai-photo-input');
    const emptyEl = document.getElementById('ai-dropzone-empty');
    const prevWrap = document.getElementById('ai-photo-preview-wrap');
    const prevImg = document.getElementById('ai-photo-preview');
    const statusEl = document.getElementById('ai-modal-status');

    const setStatus = (msg, kind = 'info') => {
      if (!statusEl) return;
      if (!msg) { statusEl.innerHTML = ''; return; }
      const color = kind === 'err' ? 'var(--red)' : (kind === 'ok' ? 'var(--green)' : 'var(--blue)');
      const bg = kind === 'err' ? 'rgba(239,68,68,0.12)' : (kind === 'ok' ? 'rgba(34,197,94,0.12)' : 'rgba(56,189,248,0.12)');
      statusEl.innerHTML = `<div style="padding:8px 10px;border-radius:8px;border:1px solid ${color};background:${bg};color:var(--text);">${msg}</div>`;
    };

    const readParams = () => ({
      layout: document.getElementById('ai-layout')?.value || 'auto',
      wallA: num(document.getElementById('ai-wall-a')?.value, 3200),
      wallB: num(document.getElementById('ai-wall-b')?.value, 2400),
      wallC: num(document.getElementById('ai-wall-c')?.value, 2400),
      islandLen: num(document.getElementById('ai-island-len')?.value, 1800),
      islandDepth: num(document.getElementById('ai-island-depth')?.value, 900),
      islandAisle: num(document.getElementById('ai-island-aisle')?.value, 1100),
      ceilingH: num(document.getElementById('ai-ceiling-h')?.value, 2600),
      baseDepth: num(document.getElementById('ai-base-depth')?.value, 560),
      upperDoorStyle: document.getElementById('ai-upper-doors')?.value || 'auto',
      lockDimensions: Boolean(document.getElementById('ai-lock-dims')?.checked),
      notes: document.getElementById('ai-notes')?.value || ''
    });

    const loadPhotoFile = (file) => {
      if (!file || !file.type.startsWith('image/')) {
        setStatus('⚠️ Моля, избери изображение (JPG, PNG или WebP).', 'err');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        this._aiPhotoDataUrl = String(reader.result || '');
        this.lastClientPhotoBase64 = this._aiPhotoDataUrl;
        if (prevImg) prevImg.src = this._aiPhotoDataUrl;
        if (emptyEl) emptyEl.style.display = 'none';
        if (prevWrap) prevWrap.style.display = 'block';
        if (this._syncRefPhotoImages) this._syncRefPhotoImages();
        setStatus('✅ Снимката е заредена и готова за анализ.', 'ok');
      };
      reader.readAsDataURL(file);
    };

    const syncAccuracyToggle = (modelName) => {
      const fastBtn = document.getElementById('btn-ai-acc-fast');
      const highBtn = document.getElementById('btn-ai-acc-high');
      const isFast = isFastLiteModel(modelName || DEFAULT_GEMINI_MODEL);
      if (fastBtn) fastBtn.className = isFast ? 'btn btn-xs btn-gold' : 'btn btn-xs';
      if (highBtn) highBtn.className = !isFast ? 'btn btn-xs btn-blue' : 'btn btn-xs';
    };

    const populateAiModelLists = (selectedModel = null) => {
      const cfg = loadAiSettings();
      const active = String(selectedModel || cfg.model || DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL;
      const list = [];
      const seen = new Set();
      const pushUnique = (m, allowRawActive = false) => {
        const clean = String(m || '').trim().replace(/^models\//i, '');
        if (!clean || seen.has(clean)) return;
        if (!allowRawActive && !isAllowedGeminiModel(clean)) return;
        seen.add(clean);
        list.push(clean);
      };
      pushUnique(active, true);
      (cfg.availableModels || []).forEach(m => pushUnique(m, false));
      DEFAULT_GEMINI_MODELS.forEach(m => pushUnique(m, false));

      const dl = document.getElementById('ai-models-list');
      if (dl) {
        dl.innerHTML = list.map(m => `<option value="${escHtml(m)}"></option>`).join('');
      }
      const sel = document.getElementById('ai-api-model-select');
      if (sel) {
        sel.innerHTML = list.map(m => `<option value="${escHtml(m)}" ${m === active ? 'selected' : ''}>${escHtml(m)}</option>`).join('');
        sel.value = active;
      }
      syncAccuracyToggle(active);
    };
    this._populateAiModelLists = populateAiModelLists;

    const handleRefreshModels = async (triggerBtn = null, showInModal = true) => {
      const modalKeyEl = document.getElementById('ai-api-key');
      const inspKeyEl = document.querySelector('[data-ai-cfg="apiKey"]');
      const rawKey = (showInModal ? modalKeyEl?.value : inspKeyEl?.value) || modalKeyEl?.value || inspKeyEl?.value || loadAiSettings().apiKey;
      if (rawKey) saveAiSettings({ apiKey: rawKey });
      const origTxt = triggerBtn ? triggerBtn.textContent : '';
      if (triggerBtn) { triggerBtn.disabled = true; triggerBtn.textContent = '⏳ Зареждам...'; }
      if (showInModal) setStatus('⏳ Извикване на Google ListModels API...', 'info');
      try {
        const { models, total } = await fetchAvailableGeminiModels(rawKey);
        const curCfg = loadAiSettings();
        populateAiModelLists(curCfg.model);
        const msg = `✅ Заредени ${total} налични модела от Google ListModels (напр. ${models.slice(0, 3).join(', ')}).`;
        if (showInModal) setStatus(msg, 'ok');
        this.toast(`🔄 Заредени ${total} Gemini модела`);
      } catch (err) {
        const errMsg = err.message || String(err);
        if (showInModal) setStatus(`❌ ${escHtml(errMsg)}`, 'err');
        this.toast(`⚠️ ${errMsg}`);
      } finally {
        if (triggerBtn) { triggerBtn.disabled = false; triggerBtn.textContent = origTxt || '🔄 Обнови моделите'; }
      }
    };

    const openModal = () => {
      const ar = getActiveRoom(this.store.state);
      const aiCfg = loadAiSettings();
      const wa = document.getElementById('ai-wall-a');
      const ch = document.getElementById('ai-ceiling-h');
      const ak = document.getElementById('ai-api-key');
      const am = document.getElementById('ai-api-model');
      if (wa && ar?.width) wa.value = String(ar.width);
      if (ch && ar?.height) ch.value = String(ar.height);
      if (ak) ak.value = aiCfg.apiKey;
      if (am) am.value = aiCfg.model;
      populateAiModelLists(aiCfg.model);
      setStatus('');
      modal.style.display = 'flex';
    };

    populateAiModelLists();

    document.getElementById('btn-open-ai-kitchen')?.addEventListener('click', openModal);
    document.getElementById('btn-left-ai-kitchen')?.addEventListener('click', openModal);
    document.getElementById('btn-ai-banner-reopen')?.addEventListener('click', openModal);
    document.getElementById('btn-close-ai-kitchen')?.addEventListener('click', () => { modal.style.display = 'none'; });
    modal.addEventListener('click', (e) => { if (e.target === modal) modal.style.display = 'none'; });

    // Конфигурация: показваме крила/остров/горни кухненски врати само когато е Авто или Кухня!
    const syncLayoutFields = () => {
      const val = document.getElementById('ai-layout')?.value || 'auto';
      const kitchenOrAuto = val === 'auto' || isKitchenLayout(val);
      const showB = val === 'auto' || val === 'l_shape' || val === 'u_shape' || val === 'l_island';
      const showC = val === 'auto' || val === 'u_shape';
      const showIsland = val === 'island' || val === 'l_island';
      const wingsRow = document.getElementById('ai-wings-row');
      const wb = document.getElementById('ai-wall-b-wrap');
      const wc = document.getElementById('ai-wall-c-wrap');
      const islRow = document.getElementById('ai-island-row');
      const upperWrap = document.getElementById('ai-upper-doors-wrap');
      if (wingsRow) wingsRow.style.display = (showB || showC) ? 'grid' : 'none';
      if (wb) wb.style.display = showB ? 'flex' : 'none';
      if (wc) wc.style.display = showC ? 'flex' : 'none';
      if (islRow) islRow.style.display = showIsland ? 'grid' : 'none';
      if (upperWrap) upperWrap.style.opacity = kitchenOrAuto ? '1' : '0.45';
    };
    document.getElementById('ai-layout')?.addEventListener('change', syncLayoutFields);
    syncLayoutFields();

    // Запис на API ключа и модела само локално в localStorage (веднага при въвеждане и при промяна)
    const syncLocalAiCfg = (markModelUserSet = false) => {
      const keyVal = document.getElementById('ai-api-key')?.value || '';
      const modVal = document.getElementById('ai-api-model')?.value || DEFAULT_GEMINI_MODEL;
      const saved = saveAiSettings(
        markModelUserSet
          ? { apiKey: keyVal, model: modVal, modelUserSet: true }
          : { apiKey: keyVal, model: modVal }
      );
      populateAiModelLists(saved.model);
      const inspMod = document.querySelector('[data-ai-cfg="model"]');
      if (inspMod && inspMod.value !== saved.model) inspMod.value = saved.model;
    };
    document.getElementById('ai-api-key')?.addEventListener('input', () => saveAiSettings({ apiKey: document.getElementById('ai-api-key')?.value || '' }));
    document.getElementById('ai-api-key')?.addEventListener('change', () => syncLocalAiCfg(false));
    document.getElementById('ai-api-model')?.addEventListener('input', () => {
      const v = document.getElementById('ai-api-model')?.value?.trim();
      if (v) {
        saveAiSettings({ model: v, modelUserSet: true });
        syncAccuracyToggle(v);
      }
    });
    document.getElementById('ai-api-model')?.addEventListener('change', () => syncLocalAiCfg(true));
    document.getElementById('ai-api-model-select')?.addEventListener('change', (e) => {
      const chosen = e.target.value;
      const am = document.getElementById('ai-api-model');
      if (am && chosen) am.value = chosen;
      syncLocalAiCfg(true);
    });
    document.querySelectorAll('[data-ai-accuracy]').forEach(btn => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.aiAccuracy;
        const cfg = loadAiSettings();
        const chosen = mode === 'high'
          ? pickHighAccuracyModel(cfg.availableModels)
          : DEFAULT_FAST_MODEL;
        const am = document.getElementById('ai-api-model');
        if (am) am.value = chosen;
        syncLocalAiCfg(true);
        setStatus(
          mode === 'high'
            ? `🎯 Режим „Висока точност“: избран е ${escHtml(chosen)} за прецизно разпознаване на уреди, смесени вратички и ниша.`
            : `⚡ Режим „Бърз“: избран е ${escHtml(chosen)}.`,
          'info'
        );
      });
    });
    document.getElementById('btn-ai-refresh-models')?.addEventListener('click', (e) => {
      handleRefreshModels(e.currentTarget, true);
    });
    // Бутон „Обнови моделите“ и в десния инспектор (Стандарти)
    document.addEventListener('click', (e) => {
      const btn = e.target.closest?.('[data-ai-refresh-models]');
      if (!btn) return;
      handleRefreshModels(btn, false);
    });

    // Drag & Drop и избор на снимка
    dropzone?.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      fileInput?.click();
    });
    document.getElementById('btn-ai-change-photo')?.addEventListener('click', () => fileInput?.click());
    document.getElementById('btn-ai-clear-photo')?.addEventListener('click', () => {
      this._aiPhotoDataUrl = null;
      if (fileInput) fileInput.value = '';
      if (prevImg) prevImg.src = '';
      if (prevWrap) prevWrap.style.display = 'none';
      if (emptyEl) emptyEl.style.display = 'block';
      setStatus('');
    });
    fileInput?.addEventListener('change', (e) => {
      const f = e.target.files?.[0];
      if (f) loadPhotoFile(f);
    });
    dropzone?.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropzone.classList.add('dragover');
    });
    dropzone?.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
    dropzone?.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('dragover');
      const f = e.dataTransfer?.files?.[0];
      if (f) loadPhotoFile(f);
    });

    // РЕЖИМ А — Автоматично с 1 клик (Gemini Vision API с resize 1024px, retry и fallback)
    document.getElementById('btn-ai-run-api')?.addEventListener('click', async () => {
      const btn = document.getElementById('btn-ai-run-api');
      syncLocalAiCfg(false);
      const cfg = loadAiSettings();
      const params = readParams();
      if (!cfg.apiKey) {
        setStatus('⚠️ Въведи Gemini API ключ в полето по-горе (или използвай Режим Б без API ключ).', 'err');
        return;
      }
      if (!this._aiPhotoDataUrl) {
        setStatus('⚠️ Качи снимка на кухнята от клиента вляво, преди да пуснеш Gemini Vision.', 'err');
        return;
      }
      if (btn) { btn.disabled = true; btn.textContent = '⏳ Подготовка и анализ...'; }
      setStatus('⏳ Подготовка на снимката (макс. 1024 px, JPEG 85%)...', 'info');
      try {
        const { rawJsonText, result, usedModel, imageInfo } = await generateKitchenViaGeminiApi({
          apiKey: cfg.apiKey,
          model: cfg.model,
          imageDataUrl: this._aiPhotoDataUrl,
          params,
          state: this.store.state,
          onStatus: (msg) => {
            setStatus(msg, 'info');
            if (btn) btn.textContent = msg.length > 52 ? `${msg.slice(0, 50)}…` : msg;
          }
        });
        const jsonArea = document.getElementById('ai-json-input');
        if (jsonArea) jsonArea.value = rawJsonText;
        this._applyAiKitchenResult(result, usedModel);
        modal.style.display = 'none';
        if (usedModel) {
          this.toast(`✨ Кухнята е конструирана с ${usedModel} (${imageInfo?.width || 1024}×${imageInfo?.height || 0} px)`);
        }
      } catch (err) {
        setStatus(`❌ ${escHtml(err.message || String(err))}`, 'err');
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = '✨ Конструирай мебелта (1 клик)'; }
      }
    });

    // РЕЖИМ Б — Копирай AI задание за чат (Gemini / ChatGPT)
    document.getElementById('btn-ai-copy-prompt')?.addEventListener('click', async () => {
      const prompt = buildAiKitchenPrompt(readParams(), this.store.state);
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(prompt);
        } else {
          const ta = document.createElement('textarea');
          ta.value = prompt;
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          document.body.removeChild(ta);
        }
        setStatus('📋 AI заданието е копирано! Постави го заедно със снимката в Gemini или ChatGPT, после копирай върнатия JSON по-долу.', 'ok');
        this.toast('📋 AI заданието е копирано в клипборда');
      } catch (err) {
        setStatus('⚠️ Браузърът блокира автоматичното копиране — проверете разрешенията на клипборда.', 'err');
      }
    });

      // РЕЖИМ Б — Построй от JSON (при изрично зададен doorOpenType в JSON-а, спазваме дословно всеки модул!)
    document.getElementById('btn-ai-build-json')?.addEventListener('click', () => {
      const rawJson = document.getElementById('ai-json-input')?.value || '';
      try {
        const result = parseAndFitAiKitchen(rawJson, readParams(), this.store.state);
        this._applyAiKitchenResult(result);
        modal.style.display = 'none';
      } catch (err) {
        setStatus(`❌ Грешка в JSON: ${escHtml(err.message || String(err))}`, 'err');
      }
    });
  }

  _bindPhotoCompareAndSelfCheck() {
    this.photoCompareMode = 'off'; // 'off' | 'pip' | 'split'
    this.refPipLarge = false;
    this.refSplitZoomed = false;
    this._pendingAfterPhotoLoad = null;

    const stage3d = document.getElementById('stage-3d');
    const splitPane = document.getElementById('ref-photo-split-pane');
    const splitWrap = document.getElementById('ref-photo-split-wrap');
    const splitImg = document.getElementById('ref-photo-split-img');
    const pipEl = document.getElementById('ref-photo-pip');
    const pipImg = document.getElementById('ref-photo-pip-img');
    const quickInput = document.getElementById('ref-photo-quick-input');
    const compareBtn = document.getElementById('btn-toggle-photo-compare');

    const syncRefPhotoImages = () => {
      const src = this.lastClientPhotoBase64 || this._aiPhotoDataUrl || '';
      if (splitImg && src) splitImg.src = src;
      if (pipImg && src) pipImg.src = src;
    };
    this._syncRefPhotoImages = syncRefPhotoImages;

    const setPhotoCompareMode = (mode) => {
      const src = this.lastClientPhotoBase64 || this._aiPhotoDataUrl || '';
      if (mode !== 'off' && !src) {
        this._pendingAfterPhotoLoad = mode;
        quickInput?.click();
        return;
      }
      this.photoCompareMode = mode;
      syncRefPhotoImages();

      // Ако сме в само-2D режим и пускаме сравнение с 3D -> автоматично преминаваме към 3D!
      if (mode !== 'off' && this.store.state.ui.sceneMode === '2d') {
        this.store.mutate(st => { st.ui.sceneMode = '3d'; }, { recordHistory: false });
      } else if (mode === 'split' && this.store.state.ui.sceneMode === 'split') {
        // При 50/50 Снимка | 3D скриваме 2D за максимално чист 50/50 екран
        this.store.mutate(st => { st.ui.sceneMode = '3d'; }, { recordHistory: false });
      }

      if (stage3d) stage3d.classList.toggle('compare-split', mode === 'split');
      if (splitPane) splitPane.style.display = mode === 'split' ? 'flex' : 'none';
      if (pipEl) pipEl.style.display = mode === 'pip' ? 'block' : 'none';
      if (compareBtn) {
        compareBtn.classList.toggle('active', mode !== 'off');
        compareBtn.textContent = mode === 'split'
          ? '🖼️ Снимка: 50/50'
          : (mode === 'pip' ? '🖼️ Снимка: Мини' : '🖼️ Снимка за сравнение');
      }

      // Прецизно преоразмеряване на Three.js WebGL канваса без разтягане!
      this.cad3d.resize();
      requestAnimationFrame(() => this.cad3d.resize());
      setTimeout(() => this.cad3d.resize(), 80);
    };
    this._setPhotoCompareMode = setPhotoCompareMode;

    quickInput?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file || !file.type.startsWith('image/')) return;
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result || '');
        this.lastClientPhotoBase64 = dataUrl;
        this._aiPhotoDataUrl = dataUrl;
        // Синхронизираме и прегледа в AI модала
        const prevImg = document.getElementById('ai-photo-preview');
        const emptyEl = document.getElementById('ai-dropzone-empty');
        const prevWrap = document.getElementById('ai-photo-preview-wrap');
        if (prevImg) prevImg.src = dataUrl;
        if (emptyEl) emptyEl.style.display = 'none';
        if (prevWrap) prevWrap.style.display = 'block';
        syncRefPhotoImages();

        const nextAction = this._pendingAfterPhotoLoad;
        this._pendingAfterPhotoLoad = null;
        if (nextAction === 'selfcheck') {
          this._runAiSelfCheck();
        } else {
          setPhotoCompareMode(nextAction || (this.photoCompareMode === 'off' ? 'pip' : this.photoCompareMode));
        }
        this.toast('🖼️ Референтната снимка е заредена за сравнение на живо');
      };
      reader.readAsDataURL(file);
    });

    compareBtn?.addEventListener('click', () => {
      if (this.photoCompareMode === 'off') setPhotoCompareMode('pip');
      else if (this.photoCompareMode === 'pip') setPhotoCompareMode('split');
      else setPhotoCompareMode('off');
    });
    document.getElementById('btn-ref-mode-split')?.addEventListener('click', () => setPhotoCompareMode('split'));
    document.getElementById('btn-ref-mode-pip')?.addEventListener('click', () => setPhotoCompareMode('pip'));
    document.getElementById('btn-ref-close-pip')?.addEventListener('click', () => setPhotoCompareMode('off'));
    document.getElementById('btn-ref-close-split')?.addEventListener('click', () => setPhotoCompareMode('off'));
    document.getElementById('btn-ref-replace-pip')?.addEventListener('click', () => {
      this._pendingAfterPhotoLoad = 'pip';
      quickInput?.click();
    });
    document.getElementById('btn-ref-replace-split')?.addEventListener('click', () => {
      this._pendingAfterPhotoLoad = 'split';
      quickInput?.click();
    });

    document.getElementById('btn-ref-pip-size')?.addEventListener('click', () => {
      this.refPipLarge = !this.refPipLarge;
      if (pipEl) pipEl.classList.toggle('large', this.refPipLarge);
    });
    document.getElementById('ref-pip-opacity')?.addEventListener('input', (e) => {
      const val = Math.max(30, Math.min(100, num(e.target.value, 95)));
      if (pipEl) pipEl.style.opacity = String(val / 100);
    });

    const toggleSplitZoom = () => {
      this.refSplitZoomed = !this.refSplitZoomed;
      if (splitWrap) splitWrap.classList.toggle('zoomed', this.refSplitZoomed);
      const zBtn = document.getElementById('btn-ref-zoom-toggle');
      if (zBtn) zBtn.textContent = this.refSplitZoomed ? '🔍 1×' : '🔍 2×';
    };
    document.getElementById('btn-ref-zoom-toggle')?.addEventListener('click', toggleSplitZoom);
    splitWrap?.addEventListener('click', toggleSplitZoom);

    // AI Самопроверка със скрийншот (от банера или от 3D HUD бутона)
    const runAiSelfCheck = async () => {
      const clientPhoto = this.lastClientPhotoBase64 || this._aiPhotoDataUrl || '';
      if (!clientPhoto) {
        this._pendingAfterPhotoLoad = 'selfcheck';
        this.toast('📷 Избери оригиналната снимка на клиента, за да я сравня с 3D проекта...');
        quickInput?.click();
        return;
      }
      const cfg = loadAiSettings();
      if (!cfg.apiKey) {
        this.toast('⚠️ Въведи Gemini API ключ в „AI Кухня“, за да пуснеш AI самопроверката.');
        document.getElementById('btn-open-ai-kitchen')?.click();
        return;
      }

      // Ако 3D е скрит (само 2D), включваме 3D временно за чист WebGL скрийншот
      if (this.store.state.ui.sceneMode === '2d') {
        this.store.mutate(st => { st.ui.sceneMode = '3d'; }, { recordHistory: false });
      }

      const b1 = document.getElementById('btn-ai-banner-selfcheck');
      const b2 = document.getElementById('btn-ai-selfcheck-hud');
      const fixBar = document.getElementById('ai-selfcheck-fixes-bar');
      const setBusy = (busy, label) => {
        if (b1) { b1.disabled = busy; b1.textContent = busy ? label : '🔍 Сравни и доизкусури с AI'; }
        if (b2) { b2.disabled = busy; b2.textContent = busy ? '⏳ AI проверява...' : '🔍 Сравни с AI'; }
      };

      setBusy(true, '📸 Заснемане на 3D...');
      this.store.mutate(st => { st.ui.aiDraftBanner = true; }, { recordHistory: false });
      if (fixBar) {
        fixBar.style.display = 'block';
        fixBar.innerHTML = '📸 Заснемане на фронтален 3D кадър и сравнение с оригиналната снимка...';
      }

      try {
        const screenshotDataUrl = this.cad3d.captureJpegForAi(this.store.state, 0.85);
        this._lastSelfCheckScreenshot = screenshotDataUrl;
        const modelForReview = cfg.model || pickHighAccuracyModel(cfg.availableModels);

        const { rawJsonText, result, fixesApplied, usedModel } = await reviewAndFixKitchenWithAi({
          apiKey: cfg.apiKey,
          model: modelForReview,
          clientPhotoDataUrl: clientPhoto,
          screenshotDataUrl,
          state: this.store.state,
          onStatus: (msg) => {
            setBusy(true, msg.length > 36 ? `${msg.slice(0, 34)}…` : msg);
            if (fixBar) fixBar.innerHTML = `⏳ ${escHtml(msg)}`;
          }
        });

        const jsonArea = document.getElementById('ai-json-input');
        if (jsonArea) jsonArea.value = rawJsonText;

        this._applyAiKitchenResult(result, usedModel, { fromSelfCheck: true, fixesApplied });
      } catch (err) {
        const errMsg = err.message || String(err);
        if (fixBar) {
          fixBar.style.display = 'block';
          fixBar.innerHTML = `<span style="color:var(--red);">❌ ${escHtml(errMsg)}</span>`;
        }
        this.toast(`❌ ${errMsg}`);
      } finally {
        setBusy(false, '');
      }
    };
    this._runAiSelfCheck = runAiSelfCheck;
    document.getElementById('btn-ai-banner-selfcheck')?.addEventListener('click', runAiSelfCheck);
    document.getElementById('btn-ai-selfcheck-hud')?.addEventListener('click', runAiSelfCheck);
  }

  _applyAiKitchenResult(result, usedModel = '', meta = {}) {
    this.inspTab = 'cabinet';
    this.store.mutate(st => {
      if (usedModel) st.ui.aiDraftModel = usedModel;
      const activeRoom = getActiveRoom(st);
      const rid = activeRoom.id;
      activeRoom.width = result.roomPatch.width;
      activeRoom.height = result.roomPatch.height;
      activeRoom.depth = result.roomPatch.depth;
      if (result.roomPatch.upperCornerSide) activeRoom.upperCornerSide = result.roomPatch.upperCornerSide;
      if (result.roomPatch.lowerCornerSide) activeRoom.lowerCornerSide = result.roomPatch.lowerCornerSide;
      if (result.roomPatch.handleFinish) activeRoom.handleFinish = result.roomPatch.handleFinish;
      if (result.roomPatch.handleStyle) activeRoom.handleStyle = result.roomPatch.handleStyle;
      if (result.roomPatch.frontAlignment) activeRoom.frontAlignment = result.roomPatch.frontAlignment;
      const defExt = createDefaultRoomExtras();
      activeRoom.worktop = Object.assign({}, defExt.worktop, result.roomPatch.worktop || {});
      activeRoom.backsplash = Object.assign({}, defExt.backsplash, result.roomPatch.backsplash || {});
      activeRoom.nicheLining = Object.assign({}, defExt.nicheLining, result.roomPatch.nicheLining || {});

      // Запазваме модулите от останалите стаи и зареждаме конструираната кухня в активната стая
      const otherCabs = (st.cabinets || []).filter(c => c.roomId !== rid);
      const newCabs = result.cabinets.map(c => Object.assign({}, c, { roomId: rid }));
      st.cabinets = [...otherCabs, ...newCabs];

      if (result.projectName) st.meta.projectName = result.projectName;
      st.ui.activeTab = 'design';
      st.ui.selectedCabId = newCabs[0]?.id || null;
      st.ui.selectedPartKey = null;
      st.ui.selectedFrontKey = null;
      st.ui.openDoorsPct = 0;
      st.ui.explodePct = 0;
      st.ui.aiDraftBanner = true;
    });

    // Твърдо затворени врати по подразбиране при всяко AI генериране и самопроверка!
    this.cad3d.resetDoorAnimations();
    this.cad2d.fitToView();
    // Автоматичен „📷 Изглед клиент“ (студиен фронтално-перспективен кадър на височината на човешко око!)
    this.cad3d.setCameraPreset('client', this.store.state);

    const undoBtn = document.getElementById('btn-ai-undo-fix');
    const fixBar = document.getElementById('ai-selfcheck-fixes-bar');
    const contraBar = document.getElementById('ai-contradiction-banner');

    // Обновяваме полетата за ширина/височина в AI модала, ако чертежът е конвертиран автоматично (напр. см -> мм)
    if (result.detectedDimensionsMm) {
      const wa = document.getElementById('ai-wall-a');
      const ch = document.getElementById('ai-ceiling-h');
      if (wa && result.detectedDimensionsMm.width) wa.value = String(result.detectedDimensionsMm.width);
      if (ch && result.detectedDimensionsMm.height) ch.value = String(result.detectedDimensionsMm.height);
    }

    if (contraBar) {
      if (result.contradictionWarning) {
        contraBar.style.display = 'block';
        contraBar.textContent = `⚠️ ${result.contradictionWarning}`;
      } else {
        contraBar.style.display = 'none';
        contraBar.textContent = '';
      }
    }

    if (meta?.fromSelfCheck) {
      if (undoBtn) undoBtn.style.display = 'inline-flex';
      if (fixBar) {
        fixBar.style.display = 'block';
        const items = Array.isArray(meta.fixesApplied) && meta.fixesApplied.length
          ? meta.fixesApplied.map(f => `• ${escHtml(f)}`).join('<br>')
          : '• Модулите, елементите и симетрията са коригирани спрямо оригиналната снимка.';
        fixBar.innerHTML = `<strong>✅ AI Самопроверка приложи корекции (${escHtml(usedModel || 'Gemini Vision')}):</strong><br>${items}`;
      }
      this.toast(`🔍 AI самопроверката приложи ${(meta.fixesApplied || []).length || 1} корекции!`);
    } else {
      if (undoBtn) undoBtn.style.display = 'none';
      if (fixBar) fixBar.style.display = 'none';
      const adjNote = result.contradictionWarning
        ? ` (${result.contradictionWarning})`
        : (result.adjustmentsLog?.length ? ` (${result.adjustmentsLog[0]})` : '');
      this.toast(`🤖 Построени ${result.cabinets.length} модула по AI проект${adjNote}`);
    }
  }

  _bindDesignStudioModal() {
    const modal = document.getElementById('design-studio-modal');
    const grid = document.getElementById('design-palettes-grid');
    const aiIdeasList = document.getElementById('design-ai-ideas-list');
    const aiStatus = document.getElementById('design-ai-status');
    if (!modal || !grid) return;

    this._lastAiDesignIdeas = [];

    const applyPaletteLive = (pal) => {
      if (!pal) return;
      let count = 0;
      this.store.mutate(st => {
        count = applyDesignPaletteToRoom(st, pal);
      });
      this.toast(`🎨 Приложен стил „${pal.name}“ (${count} модула — размерите са запазени, Ctrl+Z за Undo)`);
    };

    const renderPalettes = () => {
      grid.innerHTML = DESIGN_PALETTES.map((p, idx) => `
        <div class="design-palette-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
            <strong style="font-size:12px;">${idx + 1}. ${escHtml(p.name)}</strong>
            <span class="badge badge-muted">${escHtml(p.tag)}</span>
          </div>
          <div style="font-size:11px;color:var(--muted);line-height:1.35;">${escHtml(p.desc)}</div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:auto;padding-top:4px;">
            <div class="design-swatches">
              ${(p.swatches || []).map(c => `<span class="design-swatch-dot" style="background:${c};"></span>`).join('')}
            </div>
            <button class="btn btn-xs btn-gold" data-apply-palette="${escHtml(p.id)}">🎨 Приложи</button>
          </div>
        </div>
      `).join('');
    };

    const renderAiIdeas = () => {
      if (!aiIdeasList) return;
      if (!this._lastAiDesignIdeas.length) {
        aiIdeasList.innerHTML = '';
        return;
      }
      aiIdeasList.innerHTML = this._lastAiDesignIdeas.map((idea, idx) => `
        <div class="design-palette-card" style="border-color:rgba(167,139,250,0.45);">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
            <strong style="font-size:12px;color:var(--purple);">✨ ${escHtml(idea.name)}</strong>
            <span class="badge">${escHtml(idea.tag || 'AI')}</span>
          </div>
          <div style="font-size:11px;color:var(--text-dim);line-height:1.35;">${escHtml(idea.desc)}</div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:auto;padding-top:5px;">
            <div class="design-swatches">
              ${(idea.swatches || []).map(c => `<span class="design-swatch-dot" style="background:${c};"></span>`).join('')}
            </div>
            <button class="btn btn-xs btn-green" data-apply-ai-idea="${idx}">✨ Приложи на живо</button>
          </div>
        </div>
      `).join('');
    };

    renderPalettes();

    const openDesignModal = () => {
      renderPalettes();
      renderAiIdeas();
      if (aiStatus) aiStatus.innerHTML = '';
      modal.style.display = 'flex';
    };

    document.getElementById('btn-open-design-studio')?.addEventListener('click', openDesignModal);
    document.getElementById('btn-ai-banner-design')?.addEventListener('click', openDesignModal);
    document.getElementById('btn-close-design-studio')?.addEventListener('click', () => { modal.style.display = 'none'; });
    modal.addEventListener('click', (e) => { if (e.target === modal) modal.style.display = 'none'; });

    document.getElementById('btn-design-undo')?.addEventListener('click', () => {
      this.store.undo();
      this.toast('↩ Върната е предишната цветова схема (Undo)');
    });

    grid.addEventListener('click', (e) => {
      const btn = e.target.closest?.('[data-apply-palette]');
      if (!btn) return;
      const pal = DESIGN_PALETTES.find(p => p.id === btn.dataset.applyPalette);
      applyPaletteLive(pal);
    });

    aiIdeasList?.addEventListener('click', (e) => {
      const btn = e.target.closest?.('[data-apply-ai-idea]');
      if (!btn) return;
      const idx = parseInt(btn.dataset.applyAiIdea, 10);
      const idea = this._lastAiDesignIdeas[idx];
      applyPaletteLive(idea);
    });

    document.getElementById('btn-design-ai-suggest')?.addEventListener('click', async () => {
      const btn = document.getElementById('btn-design-ai-suggest');
      const cfg = loadAiSettings();
      if (!cfg.apiKey) {
        if (aiStatus) aiStatus.innerHTML = '<span style="color:var(--red);">⚠️ Въведи Gemini API ключ в „✨ AI Мебел по снимка“, за да получиш 3 AI дизайн идеи.</span>';
        return;
      }
      if (this.store.state.ui.sceneMode === '2d') {
        this.store.mutate(st => { st.ui.sceneMode = '3d'; }, { recordHistory: false });
      }
      if (btn) { btn.disabled = true; btn.textContent = '⏳ AI дизайнерът мисли...'; }
      if (aiStatus) aiStatus.innerHTML = '<span style="color:var(--blue);">📸 Заснемане на 3D сцената и изпращане към Gemini...</span>';
      try {
        const shot = this.cad3d.captureJpegForAi(this.store.state, 0.85);
        const { ideas, usedModel } = await generateAiDesignIdeas({
          apiKey: cfg.apiKey,
          model: cfg.model || pickHighAccuracyModel(cfg.availableModels),
          screenshotDataUrl: shot,
          clientPhotoDataUrl: this.lastClientPhotoBase64 || this._aiPhotoDataUrl || '',
          state: this.store.state,
          onStatus: (m) => { if (aiStatus) aiStatus.innerHTML = `<span style="color:var(--blue);">⏳ ${escHtml(m)}</span>`; }
        });
        this._lastAiDesignIdeas = ideas;
        renderAiIdeas();
        if (aiStatus) aiStatus.innerHTML = `<span style="color:var(--green);">✅ Готови са 3 AI дизайн предложения (${escHtml(usedModel)}) — кликни „Приложи на живо“ на което пожелаеш!</span>`;
      } catch (err) {
        if (aiStatus) aiStatus.innerHTML = `<span style="color:var(--red);">❌ ${escHtml(err.message || String(err))}</span>`;
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = '✨ Предложи 3 дизайн идеи с AI'; }
      }
    });
  }
}
