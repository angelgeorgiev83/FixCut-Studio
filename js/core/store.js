/**
 * FixCut Studio v4.0 — Централно управление на състоянието + Undo/Redo + Автозапис
 */

import { createDefaultMaterials } from './materials.js';
import { CABINET_TEMPLATES } from './templates.js';

export const LS_KEY = 'fixcut_studio_v4_state';
export const LS_PROJECTS_KEY = 'fixcut_studio_v4_projects';
export const LS_COMPANY_KEY = 'fixcut_studio_v4_company';
const MAX_HISTORY = 60;

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

export function createDefaultCompany() {
  return {
    name: 'ФИКСБИЛД ГРУП ЕООД',
    city: 'гр. Пловдив',
    manager: 'Ангел Георгиев',
    phone: '0886 321 665',
    eik: '',
    email: '',
    monthlyOverhead: 250,
    billableDays: 20
  };
}

export function createDefaultHiddenCosts() {
  return {
    weekendEnabled: false,
    weekendPct: 0,
    unforeseenEnabled: false,
    unforeseenPct: 10,
    generalEnabled: false,
    generalEur: 0,
    fuelEnabled: false,
    fuelEur: 0,
    overheadEnabled: false,
    overheadMode: 'days',       // 'days' | 'months' | 'manual'
    companyDaysSync: true,
    companyDays: 15,
    companyMonths: 1,
    companyManualEur: 0
  };
}

export function createDefaultLegal() {
  const today = todayIso();
  return {
    mode: 'furniture',          // 'furniture' | 'smr'
    subTab: 'contract',         // 'contract' | 'annex' | 'protocol'
    contractDate: today,
    paymentPlan: 'plan1',       // 'plan1' (30/30/30/10) | 'plan2' (50/40/10) | 'custom' (40/40/20)
    customStages: [
      { label: 'Аванс при подписване', pct: 40 },
      { label: 'Междинно плащане', pct: 40 },
      { label: 'Финално при приемане', pct: 20 }
    ],
    durationDays: 15,
    durationUnit: 'работни дни', // 'работни дни' | 'календарни дни'
    materialsClause: 'opt2',     // 'opt1' | 'opt2' | 'opt3'
    warrantyMonths: 24,
    extraClauses: '',
    annex: {
      number: 1,
      date: today,
      extraDays: 3,
      paymentTerms: '100% при завършване на допълнителните дейности',
      items: []
    },
    protocol: {
      date: today,
      notes: ''
    }
  };
}

function loadSavedCompany() {
  try {
    const raw = localStorage.getItem(LS_COMPANY_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      if (p && typeof p === 'object') return Object.assign(createDefaultCompany(), p);
    }
  } catch (e) {}
  return createDefaultCompany();
}

export function uid(prefix = 'id') {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-3)}`;
}

export function num(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export function round2(v) {
  return Math.round((num(v, 0) + Number.EPSILON) * 100) / 100;
}

export function fmtEur(v) {
  return round2(v).toFixed(2).replace('.', ',') + ' €';
}

export function escHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, m => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[m]));
}

export function getActiveRoom(state) {
  if (Array.isArray(state.rooms) && state.rooms.length) {
    const found = state.rooms.find(r => r.id === state.ui?.activeRoomId) || state.rooms[0];
    state.room = found;
    return found;
  }
  return state.room;
}

export function getRoomCabinets(state, roomId = null) {
  const rid = roomId || getActiveRoom(state)?.id;
  if (!rid) return state.cabinets || [];
  return (state.cabinets || []).filter(c => c.roomId === rid);
}

export function createDefaultRoomExtras() {
  return {
    worktop: {
      enabled: false,
      autoSize: true,
      x: 0,
      y: 820,
      length: 2400,
      depth: 600,
      matId: 'mat_worktop_38'
    },
    backsplash: {
      enabled: false,
      sameAsWorktop: true,
      x: 0,
      y: 858,
      length: 2400,
      height: 600,
      matId: 'mat_backsplash_18'
    },
    nicheLining: {
      enabled: false,
      matId: 'mat_backsplash_18',
      frameThick: 36,
      wrapRight: true
    },
    frontAlignment: 'flush' // 'flush' (равна линия: колони 580 + долни 560 на Z=20) | 'overhang' (20 мм козирка на плота)
  };
}

export function createDefaultState() {
  const materials = createDefaultMaterials();
  const baseTpl = CABINET_TEMPLATES.find(t => t.key === 'base_doors');
  const drawTpl = CABINET_TEMPLATES.find(t => t.key === 'drawers');
  const wallTpl = CABINET_TEMPLATES.find(t => t.key === 'wall');
  const defaults = {
    bodyMatId: 'mat_oak_18',
    frontMatId: 'mat_anthracite_18',
    backMatId: 'mat_hdf_3',
    worktopMatId: 'mat_worktop_38'
  };

  const room1Id = uid('room');
  const c1 = Object.assign({ id: uid('cab'), roomId: room1Id, x: 0, y: 0, z: 0 }, baseTpl.create(1, defaults, 2600));
  const c2 = Object.assign({ id: uid('cab'), roomId: room1Id, x: 800, y: 0, z: 0 }, drawTpl.create(2, defaults, 2600));
  const c3 = Object.assign({ id: uid('cab'), roomId: room1Id, x: 0, y: 1460, z: 0 }, wallTpl.create(3, defaults, 2600));

  const savedCompany = loadSavedCompany();
  const today = todayIso();
  const defaultRoom = Object.assign({
    id: room1Id,
    name: 'Кухня',
    width: 3200,
    height: 2600,
    depth: 2600,
    obstacles: [
      { id: uid('obs'), type: 'window', name: 'Прозорец', x: 2100, y: 1000, width: 900, height: 1200, depth: 150 }
    ]
  }, createDefaultRoomExtras());
  return {
    version: '4.0',
    projectId: uid('proj'),
    company: savedCompany,
    meta: {
      projectName: 'Кухня Модерн — Демо проект',
      clientName: 'Иван Петров',
      clientEgn: '',
      clientPhone: '',
      siteAddress: '',
      offerNumber: `FC-${today.slice(0, 4)}-001`,
      offerDate: today,
      companyName: savedCompany.name,
      notes: 'Срок за изработка: 25 работни дни. Включен монтаж и нивелация.',
      offerValidityDays: 14,
      discountPct: 0
    },
    hiddenCosts: createDefaultHiddenCosts(),
    legal: createDefaultLegal(),
    rooms: [defaultRoom],
    room: defaultRoom,
    settings: {
      defaultBodyMatId: 'mat_oak_18',
      defaultFrontMatId: 'mat_anthracite_18',
      defaultBackMatId: 'mat_hdf_3',
      defaultWorktopMatId: 'mat_worktop_38',
      joinery: 'sides_on_bottom', // 'sides_on_bottom' | 'between_sides'
      backType: 'nailed_half',    // 'nailed_half' (полузакрит кант -9мм) | 'nailed' (-2мм) | 'grooved' (в нут)
      backTypeUserSet: false,
      backInset: 16,
      grooveDepth: 8,
      doorStyle: 'overlay',       // 'overlay' | 'inset'
      frontAlignment: 'flush',    // 'flush' | 'overhang'
      doorGapOuter: 2,
      doorGapInner: 2,
      drawerGap: 3,
      deductEdgeFromCut: true,
      deductMinEdgeMm: 1.5,       // Приспадане на 2 мм кант (или 0.5 за всички кантове)
      edgeWastePct: 12,
      system32: true,
      kerf: 4,
      trimMargin: 12,
      allowRotateNonGrain: true,
      respectGrain: true,
      cutStrategy: 'auto',        // 'auto' | 'length' | 'width'
      offcutMinW: 300,
      offcutMinH: 300,
      edge08Price: 0.65,
      edge20Price: 1.35,
      cutServicePerSheet: 16.0,
      transportCost: 45.0,
      laborPct: 35,
      marginPct: 15,
      vatEnabled: false
    },
    materials,
    cabinets: [c1, c2, c3],
    customParts: [],
    edgeOverrides: {},
    partOverrides: {},
    splitPanels: {},
    hardware: [],
    hardwareAutoSync: true,
    ui: {
      activeTab: 'design',        // 'design' | 'parts' | 'nesting' | 'quote'
      theme: 'dark',              // 'dark' | 'light'
      view2d: 'wall',             // 'wall' | 'front' | 'top' | 'side'
      sceneMode: 'split',         // 'split' | '2d' | '3d'
      drawTool: 'select',         // 'select' | 'draw-cab' | 'draw-board'
      openDoorsPct: 0,
      explodePct: 0,
      explodeScope: 'all',        // 'all' | 'selected'
      showPartNumbers3d: false,
      aiDraftBanner: false,
      xray: false,
      showDimensions: true,
      snapEnabled: true,
      selectedCabId: c1.id,
      selectedPartKey: null,
      selectedFrontKey: null,
      activeRoomId: room1Id,
      roomFilterId: 'all',        // 'all' (общ разкрой от всички стаи) или конкретно roomId
      partsScope: 'all',          // 'all' | 'active'
      pricingView: 'internal',    // 'internal' | 'client'
      snapshot3dDataUrl: null
    }
  };
}

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function stripTransientForHistory(st) {
  const copy = deepClone(st);
  if (copy.ui) {
    copy.ui.snapshot3dDataUrl = null;
  }
  return copy;
}

class Store {
  constructor() {
    this.state = createDefaultState();
    this.undoStack = [];
    this.redoStack = [];
    this.listeners = new Set();
    this._saveTimer = null;
    this.load();
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(scope = 'all') {
    for (const fn of this.listeners) {
      try { fn(this.state, scope); } catch (err) { console.error('Store listener error:', err); }
    }
  }

  pushHistory() {
    this.undoStack.push(stripTransientForHistory(this.state));
    if (this.undoStack.length > MAX_HISTORY) this.undoStack.shift();
    this.redoStack.length = 0;
  }

  mutate(mutator, { recordHistory = true, scope = 'all' } = {}) {
    if (recordHistory) this.pushHistory();
    mutator(this.state);
    this.scheduleSave();
    this.emit(scope);
  }

  canUndo() { return this.undoStack.length > 0; }
  canRedo() { return this.redoStack.length > 0; }

  undo() {
    if (!this.canUndo()) return false;
    this.redoStack.push(stripTransientForHistory(this.state));
    const prev = this.undoStack.pop();
    const keepSnap = this.state.ui.snapshot3dDataUrl;
    this.state = prev;
    this.state.ui.snapshot3dDataUrl = keepSnap;
    this.scheduleSave();
    this.emit('all');
    return true;
  }

  redo() {
    if (!this.canRedo()) return false;
    this.undoStack.push(stripTransientForHistory(this.state));
    const next = this.redoStack.pop();
    const keepSnap = this.state.ui.snapshot3dDataUrl;
    this.state = next;
    this.state.ui.snapshot3dDataUrl = keepSnap;
    this.scheduleSave();
    this.emit('all');
    return true;
  }

  scheduleSave() {
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => this.saveNow(), 220);
  }

  saveNow() {
    try {
      const toStore = stripTransientForHistory(this.state);
      localStorage.setItem(LS_KEY, JSON.stringify(toStore));
      if (this.state.company) {
        localStorage.setItem(LS_COMPANY_KEY, JSON.stringify(this.state.company));
      }
    } catch (e) {
      console.warn('localStorage save skipped:', e);
    }
  }

  load() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        this.state = this.migrateState(parsed);
      }
    } catch (e) {
      console.warn('Could not load saved state:', e);
    }
  }

  migrateState(raw) {
    const def = createDefaultState();

    // Поддръжка за импорт от FixCut Studio v3.0 JSON!
    if (!raw.version || String(raw.version).startsWith('3')) {
      const migrated = createDefaultState();
      migrated.cabinets = [];
      migrated.customParts = [];
      migrated.room.width = num(raw.system?.maxW, 3200);
      migrated.room.height = num(raw.system?.ceilingH, 2600);
      migrated.room.depth = Math.max(2000, num(raw.system?.maxD, 600) * 3);

      const cfg = raw.config || {};
      const boardThick = num(cfg.boardThick, 18);
      const hdfThick = num(cfg.hdfThick, 3);

      // Обновяване на базовите материали от v3.0
      const bodyMat = migrated.materials.find(m => m.id === 'mat_oak_18');
      const frontMat = migrated.materials.find(m => m.id === 'mat_anthracite_18');
      const hdfMat = migrated.materials.find(m => m.id === 'mat_hdf_3');
      if (bodyMat) {
        bodyMat.thickness = boardThick;
        bodyMat.sheetL = num(cfg.sheetL, 2800);
        bodyMat.sheetW = num(cfg.sheetW, 2070);
        bodyMat.pricePerSheet = num(cfg.sheetPrice, 68);
        if (cfg.colBody) bodyMat.color = cfg.colBody;
      }
      if (frontMat && cfg.colDoor) {
        frontMat.color = cfg.colDoor;
        frontMat.thickness = boardThick;
      }
      if (hdfMat) {
        hdfMat.thickness = hdfThick;
        hdfMat.pricePerSheet = num(cfg.hdfPrice, 18);
      }

      migrated.settings.kerf = num(cfg.kerf, 4);
      migrated.settings.trimMargin = num(cfg.trimMargin, 10);
      migrated.settings.edge08Price = num(cfg.edge1Price, 0.55);
      migrated.settings.edge20Price = num(cfg.edge2Price, 1.15);
      migrated.settings.cutServicePerSheet = num(cfg.cutServicePerSheet, 14);
      migrated.settings.laborPct = num(cfg.laborPct, 45);
      migrated.settings.allowRotateNonGrain = cfg.allowRotate !== false;

      let cursorBaseX = 0;
      let cursorWallX = 0;
      (raw.cabinets || []).forEach(c => {
        const isWall = c.type === 'wall';
        const w = num(c.width, 600);
        const x = isWall ? cursorWallX : cursorBaseX;
        if (isWall) cursorWallX += w; else cursorBaseX += w;
        migrated.cabinets.push({
          id: c.id || uid('cab'),
          name: c.name || 'Шкаф',
          type: c.type || 'base',
          x,
          y: isWall ? 1460 : 0,
          z: 0,
          width: w,
          height: num(c.height, 720),
          depth: num(c.depth, isWall ? 320 : 560),
          legH: isWall ? 0 : num(c.legH, 100),
          mountY: isWall ? 1460 : 0,
          hasPlinth: !isWall && num(c.legH, 0) > 0,
          hasWorktop: c.type === 'base',
          worktopOverhang: 40,
          topConstruction: c.type === 'base' ? 'stretchers' : 'full',
          shelves: num(c.shelves, 0),
          dividers: 0,
          doors: num(c.doors, 0),
          doorOpenType: 'hinged',
          drawers: num(c.drawers, 0),
          drawerBoxType: 'pdch',
          hasBack: !!c.hasBack,
          hasRail: false,
          cabQty: Math.max(1, Math.floor(num(c.cabQty, 1))),
          bodyMatId: 'mat_oak_18',
          frontMatId: 'mat_anthracite_18',
          backMatId: 'mat_hdf_3',
          worktopMatId: 'mat_worktop_38',
          freeParts: []
        });
      });

      (raw.customParts || []).forEach(cp => {
        migrated.customParts.push({
          id: cp.id || uid('cp'),
          cabId: cp.cabId || '',
          name: cp.name || 'Свободен детайл',
          matId: cp.mat === 'hdf' ? 'mat_hdf_3' : 'mat_oak_18',
          len: num(cp.len, 500),
          wid: num(cp.wid, 200),
          qty: Math.max(1, Math.floor(num(cp.qty, 1)))
        });
      });

      // Конвертиране на edgeOverrides (1 -> 0.8, 2 -> 2)
      const eo = {};
      for (const [k, v] of Object.entries(raw.edgeOverrides || {})) {
        if (v && typeof v === 'object') {
          eo[k] = {
            l1: v.l1 === 1 ? 0.8 : (v.l1 === 2 ? 2 : 0),
            l2: v.l2 === 1 ? 0.8 : (v.l2 === 2 ? 2 : 0),
            w1: v.w1 === 1 ? 0.8 : (v.w1 === 2 ? 2 : 0),
            w2: v.w2 === 1 ? 0.8 : (v.w2 === 2 ? 2 : 0)
          };
        }
      }
      migrated.edgeOverrides = eo;
      migrated.hardware = (raw.hardware || []).map(h => ({
        id: h.id || uid('hw'),
        name: h.name || 'Обков',
        unit: 'бр.',
        qty: num(h.qty, 1),
        price: num(h.price, 0),
        auto: false
      }));
      migrated.hardwareAutoSync = migrated.hardware.length === 0;
      migrated.ui.selectedCabId = migrated.cabinets[0]?.id || null;
      return migrated;
    }

    // Сливане на v4.0 състояние
    const defCompany = loadSavedCompany();
    const mergedCompany = Object.assign({}, defCompany, raw.company || {});
    const defLegal = createDefaultLegal();
    const rawLegal = raw.legal || {};
    const mergedLegal = Object.assign({}, defLegal, rawLegal, {
      customStages: Array.isArray(rawLegal.customStages) && rawLegal.customStages.length ? rawLegal.customStages : defLegal.customStages,
      annex: Object.assign({}, defLegal.annex, rawLegal.annex || {}, {
        items: Array.isArray(rawLegal.annex?.items) ? rawLegal.annex.items : []
      }),
      protocol: Object.assign({}, defLegal.protocol, rawLegal.protocol || {})
    });

    // Синхронизиране на многостайна структура (rooms[] <-> state.room)
    let rooms = [];
    if (Array.isArray(raw.rooms) && raw.rooms.length) {
      rooms = raw.rooms.map((r, i) => {
        const ext = createDefaultRoomExtras();
        return {
          id: r.id || uid('room'),
          name: r.name || `Стая ${i + 1}`,
          width: Math.max(600, num(r.width, 3200)),
          height: Math.max(800, num(r.height, 2600)),
          depth: Math.max(800, num(r.depth, 2600)),
          obstacles: Array.isArray(r.obstacles) ? r.obstacles : [],
          upperCornerSide: r.upperCornerSide === 'B' ? 'B' : 'A',
          lowerCornerSide: r.lowerCornerSide === 'B' ? 'B' : 'A',
          handleFinish: ['gold', 'black', 'silver', 'wood'].includes(r.handleFinish) ? r.handleFinish : 'silver',
          handleStyle: ['none_gola', 'minimal_edge', 'standard'].includes(r.handleStyle) ? r.handleStyle : undefined,
          frontAlignment: r.frontAlignment === 'overhang' ? 'overhang' : 'flush',
          worktop: Object.assign({}, ext.worktop, r.worktop || {}),
          backsplash: Object.assign({}, ext.backsplash, r.backsplash || {}),
          nicheLining: Object.assign({}, ext.nicheLining, r.nicheLining || {})
        };
      });
    } else {
      const ext = createDefaultRoomExtras();
      const legacyRoom = Object.assign({}, def.room, raw.room || {}, {
        id: raw.room?.id || uid('room'),
        name: raw.room?.name || 'Стая 1',
        obstacles: Array.isArray(raw.room?.obstacles) ? raw.room.obstacles : def.room.obstacles,
        worktop: Object.assign({}, ext.worktop, raw.room?.worktop || {}),
        backsplash: Object.assign({}, ext.backsplash, raw.room?.backsplash || {})
      });
      rooms = [legacyRoom];
    }

    const activeRoomId = rooms.some(r => r.id === raw.ui?.activeRoomId)
      ? raw.ui.activeRoomId
      : rooms[0].id;
    const activeRoom = rooms.find(r => r.id === activeRoomId) || rooms[0];

    const cabins = (Array.isArray(raw.cabinets) ? raw.cabinets : []).map(c => ({
      ...c,
      frontOverrides: c.frontOverrides && typeof c.frontOverrides === 'object' ? c.frontOverrides : {},
      roomId: rooms.some(r => r.id === c.roomId) ? c.roomId : rooms[0].id
    }));

    let mergedMaterials = Array.isArray(raw.materials) && raw.materials.length ? [...raw.materials] : def.materials;
    def.materials.forEach(dm => {
      const existing = mergedMaterials.find(m => m.id === dm.id);
      if (!existing) {
        mergedMaterials.push(dm);
      } else if (dm.id.startsWith('mat_backsplash_') && (
        (num(existing.sheetW, 0) === 600 && num(dm.sheetW, 0) > 600) ||
        (num(existing.sheetL, 0) === 2800 && num(existing.sheetW, 0) === 2070 && num(dm.sheetL, 0) === 4100)
      )) {
        // Обновяване на стария формат за кухненски гръб към реалния фабричен 4100×640 мм, за да се побира чисто 2800×600 мм!
        existing.sheetL = dm.sheetL;
        existing.sheetW = dm.sheetW;
      } else if ((dm.id === 'mat_glass_4' && num(existing.sheetL, 0) === 2000 && num(existing.sheetW, 0) === 1000) ||
                 (dm.id === 'mat_mirror_4' && num(existing.sheetL, 0) === 2400 && num(existing.sheetW, 0) === 1600)) {
        // Обновяване на фабричния формат на стъкло/огледало към 3210×2250 мм за високи гардеробни витрини
        existing.sheetL = dm.sheetL;
        existing.sheetW = dm.sheetW;
      }
    });

    const merged = {
      version: '4.0',
      projectId: raw.projectId || uid('proj'),
      company: mergedCompany,
      meta: Object.assign({}, def.meta, raw.meta || {}, {
        companyName: raw.company?.name || raw.meta?.companyName || mergedCompany.name
      }),
      hiddenCosts: Object.assign({}, createDefaultHiddenCosts(), raw.hiddenCosts || {}),
      legal: mergedLegal,
      rooms,
      room: activeRoom,
      settings: Object.assign({}, def.settings, raw.settings || {}),
      materials: mergedMaterials,
      cabinets: cabins,
      customParts: Array.isArray(raw.customParts) ? raw.customParts : [],
      edgeOverrides: raw.edgeOverrides && typeof raw.edgeOverrides === 'object' ? raw.edgeOverrides : {},
      partOverrides: raw.partOverrides && typeof raw.partOverrides === 'object' ? raw.partOverrides : {},
      splitPanels: raw.splitPanels && typeof raw.splitPanels === 'object' ? raw.splitPanels : {},
      hardware: Array.isArray(raw.hardware) ? raw.hardware : [],
      hardwareAutoSync: raw.hardwareAutoSync !== false,
      ui: Object.assign({}, def.ui, raw.ui || {}, { activeRoomId })
    };

    if (!merged.settings.backTypeUserSet && merged.settings.backType === 'grooved') {
      merged.settings.backType = 'nailed_half';
    }
    const activeRoomCabs = merged.cabinets.filter(c => c.roomId === activeRoomId);
    if (!activeRoomCabs.some(c => c.id === merged.ui.selectedCabId)) {
      merged.ui.selectedCabId = activeRoomCabs[0]?.id || null;
    }
    return merged;
  }

  importJsonData(raw) {
    this.pushHistory();
    this.state = this.migrateState(raw);
    this.scheduleSave();
    this.emit('all');
  }

  resetBlank() {
    this.pushHistory();
    const blank = createDefaultState();
    blank.projectId = uid('proj');
    blank.meta.projectName = 'Нов проект';
    blank.meta.clientName = '';
    blank.cabinets = [];
    blank.customParts = [];
    blank.edgeOverrides = {};
    blank.partOverrides = {};
    blank.splitPanels = {};
    blank.hardware = [];
    blank.room.obstacles = [];
    blank.ui.selectedCabId = null;
    blank.ui.selectedPartKey = null;
    blank.ui.selectedFrontKey = null;
    blank.ui.drawTool = 'draw-cab';
    this.state = blank;
    this.scheduleSave();
    this.emit('all');
  }

  createNewProject({ projectName, clientName, roomW, roomH, startMode = 'blank' } = {}) {
    this.pushHistory();
    const fresh = createDefaultState();
    fresh.projectId = uid('proj');
    fresh.meta.projectName = (projectName || '').trim() || 'Нов проект';
    fresh.meta.clientName = (clientName || '').trim();
    fresh.room.width = Math.max(600, num(roomW, 3200));
    fresh.room.height = Math.max(800, num(roomH, 2600));

    if (startMode === 'blank') {
      fresh.cabinets = [];
      fresh.customParts = [];
      fresh.edgeOverrides = {};
      fresh.hardware = [];
      fresh.room.obstacles = [];
      fresh.ui.selectedCabId = null;
      fresh.ui.selectedPartKey = null;
      fresh.ui.view2d = 'wall';
      fresh.ui.drawTool = 'draw-cab';
    } else if (startMode === 'free_draw') {
      fresh.cabinets = [{
        id: uid('cab'),
        roomId: fresh.rooms[0].id,
        name: 'Моят чертеж #1',
        type: 'custom',
        x: 0, y: 0, z: 0, rotY: 0,
        width: Math.min(1200, fresh.room.width),
        height: Math.min(900, fresh.room.height),
        depth: 500,
        legH: 0, mountY: 0,
        hasPlinth: false, hasWorktop: false, worktopOverhang: 0,
        topConstruction: 'full', shelves: 0, dividers: 0, doors: 0,
        doorOpenType: 'hinged', drawers: 0, drawerBoxType: 'pdch',
        hasBack: false, hasRail: false, cabQty: 1,
        bodyMatId: fresh.settings.defaultBodyMatId,
        frontMatId: fresh.settings.defaultFrontMatId,
        backMatId: fresh.settings.defaultBackMatId,
        worktopMatId: fresh.settings.defaultWorktopMatId,
        freeParts: []
      }];
      fresh.customParts = [];
      fresh.edgeOverrides = {};
      fresh.hardware = [];
      fresh.room.obstacles = [];
      fresh.ui.selectedCabId = fresh.cabinets[0].id;
      fresh.ui.selectedPartKey = null;
      fresh.ui.view2d = 'front';
      fresh.ui.drawTool = 'draw-board';
    } else {
      // 'demo_kitchen' — стартира с готовите 3 модула
      fresh.ui.drawTool = 'select';
    }

    this.state = fresh;
    this.saveNow();
    this.emit('all');
  }

  listSavedProjects() {
    try {
      const raw = localStorage.getItem(LS_PROJECTS_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (e) {
      return [];
    }
  }

  saveCurrentToLibrary(totalEur = 0) {
    try {
      const list = this.listSavedProjects();
      const pid = this.state.projectId || uid('proj');
      this.state.projectId = pid;
      const entry = {
        id: pid,
        projectName: this.state.meta.projectName || 'Без име',
        clientName: this.state.meta.clientName || '',
        cabCount: this.state.cabinets.length,
        totalEur: round2(totalEur),
        updatedAt: new Date().toISOString(),
        data: stripTransientForHistory(this.state)
      };
      const idx = list.findIndex(x => x.id === pid);
      if (idx >= 0) list[idx] = entry;
      else list.unshift(entry);
      localStorage.setItem(LS_PROJECTS_KEY, JSON.stringify(list.slice(0, 30)));
      this.saveNow();
      return entry;
    } catch (e) {
      console.warn('Could not save project to library:', e);
      return null;
    }
  }

  loadProjectFromLibrary(projId) {
    const list = this.listSavedProjects();
    const found = list.find(x => x.id === projId);
    if (!found?.data) return false;
    this.pushHistory();
    this.state = this.migrateState(found.data);
    this.state.projectId = found.id;
    this.saveNow();
    this.emit('all');
    return true;
  }

  deleteProjectFromLibrary(projId) {
    const list = this.listSavedProjects().filter(x => x.id !== projId);
    try { localStorage.setItem(LS_PROJECTS_KEY, JSON.stringify(list)); } catch (e) {}
  }

  loadDemo() {
    this.pushHistory();
    this.state = createDefaultState();
    this.scheduleSave();
    this.emit('all');
  }
}

export const store = new Store();
