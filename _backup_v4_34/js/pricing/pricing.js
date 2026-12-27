/**
 * FixCut Studio v4.0 — Автоматичен обков (Blum стандарти), себестойност и клиентска оферта (€)
 */

import { num, round2, uid } from '../core/store.js';
import { computeDoorSpecs } from '../core/geometry.js';

export function generateAutoHardware(state) {
  let hingesOverlay = 0;       // Прави панти (закрит кант)
  let hingesHalf = 0;          // Полукриви панти (полуоткрит кант)
  let hingesInset = 0;         // Криви панти (открит кант)
  let hingesGlassClamp = 0;    // Шнаперни панти за стъкло (без пробиване, открит кант)
  let hingesGlass26 = 0;       // Панти за стъкло с отвор Ø26 мм
  let hingesGlassCristallo = 0;// Blum CRISTALLO UV панти за стъкло
  let liftGas = 0;             // Газови амортисьори за вдигащи врати (2 бр./врата)
  let liftAventosHk = 0;       // Повдигащи механизми тип AVENTOS HK (к-т)
  let liftAventosHf = 0;       // Сгъваеми механизми тип AVENTOS HF (к-т)
  let hingesMidFold = 0;       // Средни сгъваеми панти за AVENTOS HF
  let glassHandles = 0;
  let pushOpeners = 0;
  let slidingDoors = 0;
  let drawersPdch = 0;
  let drawersMetal = 0;
  let handles = 0;
  let shelfPins = 0;
  let legs = 0;
  let plinthClips = 0;
  let wallHangers = 0;
  let rails = 0;
  let hooks = 0;
  let fasteners = 0;

  state.cabinets.forEach(c => {
    const q = Math.max(1, Math.floor(num(c.cabQty, 1)));
    if (c.type === 'custom') {
      fasteners += Math.max(8, (c.freeParts?.length || 4) * 3) * q;
      return;
    }

    const doors = Math.max(0, Math.floor(num(c.doors, 0)));
    const drawers = Math.max(0, Math.floor(num(c.drawers, 0)));
    const shelves = Math.max(0, Math.floor(num(c.shelves, 0)));
    const w = num(c.width, 600);

    if (doors > 0) {
      if (c.doorOpenType === 'sliding') {
        slidingDoors += doors * q;
        handles += doors * q;
      } else {
        const spec = computeDoorSpecs(c, state);
        const hCount = spec.totalHinges * q;
        if (spec.isLift) {
          const lm = spec.liftMech;
          if (lm.code === 'aventos_hk') {
            liftAventosHk += doors * q;
          } else if (lm.code === 'aventos_hf') {
            liftAventosHf += q;
            if (doors >= 2) hingesMidFold += spec.perDoorHinges * q;
          } else {
            liftGas += doors * 2 * q;
          }
        }
        if (hCount > 0) {
          if (spec.isGlass) {
            if (spec.glassHinge.code === 'drill26') hingesGlass26 += hCount;
            else if (spec.glassHinge.code === 'cristallo') hingesGlassCristallo += hCount;
            else hingesGlassClamp += hCount;
          } else {
            if (spec.style === 'inset') hingesInset += hCount;
            else if (spec.style === 'half_overlay') hingesHalf += hCount;
            else hingesOverlay += hCount;
          }
        }
        // При AVENTOS HF с 2 сгъваеми врати се слага 1 обща дръжка на долната врата; при „Без дръжки“ -> пуш механизми (TIP-ON)
        const handleCount = (spec.isLift && spec.liftMech?.isBiFold && doors === 2) ? q : (doors * q);
        if (c.handleOrient === 'none') pushOpeners += handleCount;
        else if (spec.isGlass) glassHandles += handleCount;
        else handles += handleCount;
      }
    }

    if (drawers > 0) {
      if (c.drawerBoxType === 'metal') drawersMetal += drawers * q;
      else drawersPdch += drawers * q;
      if (c.handleOrient === 'none') pushOpeners += drawers * q;
      else handles += drawers * q;
    }

    if (shelves > 0) shelfPins += shelves * 4 * q;

    if (c.type !== 'wall' && num(c.legH, 0) > 0) {
      const legsPerCab = w > 850 ? 6 : 4;
      legs += legsPerCab * q;
      if (c.hasPlinth) plinthClips += (w > 850 ? 3 : 2) * q;
    }

    if (c.type === 'wall') {
      wallHangers += 2 * q;
    }

    if (c.hasRail) {
      rails += q;
    }
    if (num(c.hooks, 0) > 0) {
      hooks += Math.floor(num(c.hooks, 0)) * q;
    }

    fasteners += (16 + num(c.dividers, 0) * 6) * q;
  });

  // Запазваме потребителските цени, ако позицията вече е била редактирана
  const prevByCode = new Map();
  (state.hardware || []).forEach(h => {
    if (h.code) prevByCode.set(h.code, h);
  });

  const makeItem = (code, name, unit, qty, defaultPrice) => {
    const prev = prevByCode.get(code);
    return {
      id: prev?.id || uid('hw'),
      code,
      name: prev?.name || name,
      unit,
      qty,
      price: prev ? num(prev.price, defaultPrice) : defaultPrice,
      auto: true
    };
  };

  const autoList = [];
  if (hingesOverlay > 0) autoList.push(makeItem('hinges_overlay', 'Прави панти с плавно (Закрит кант / външни врати)', 'бр.', hingesOverlay, 2.85));
  if (hingesHalf > 0) autoList.push(makeItem('hinges_half', 'Полукриви панти с плавно (Полуоткрит кант)', 'бр.', hingesHalf, 3.05));
  if (hingesInset > 0) autoList.push(makeItem('hinges_inset', 'Криви панти с плавно (Открит кант / вътрешни врати)', 'бр.', hingesInset, 3.20));
  if (hingesGlassClamp > 0) autoList.push(makeItem('hinges_glass_clamp', 'Шнаперни панти за стъкло (без пробиване, открит кант)', 'бр.', hingesGlassClamp, 4.90));
  if (hingesGlass26 > 0) autoList.push(makeItem('hinges_glass_26', 'Панти за стъкло с отвор Ø26 мм + капачка', 'бр.', hingesGlass26, 4.20));
  if (hingesGlassCristallo > 0) autoList.push(makeItem('hinges_glass_cristallo', 'Панти Blum CRISTALLO за стъкло (с UV планка)', 'бр.', hingesGlassCristallo, 12.50));
  if (liftGas > 0) autoList.push(makeItem('lift_gas', 'Газови амортисьори за вдигаща врата (80–120N)', 'бр.', liftGas, 4.50));
  if (liftAventosHk > 0) autoList.push(makeItem('lift_aventos_hk', 'Повдигащ механизъм тип Blum AVENTOS HK (ляв+десен)', 'к-т', liftAventosHk, 48.00));
  if (liftAventosHf > 0) autoList.push(makeItem('lift_aventos_hf', 'Сгъваем повдигащ механизъм тип Blum AVENTOS HF', 'к-т', liftAventosHf, 92.00));
  if (hingesMidFold > 0) autoList.push(makeItem('hinges_mid_fold', 'Средни панти за сгъваема врата (AVENTOS HF)', 'бр.', hingesMidFold, 4.20));
  if (slidingDoors > 0) autoList.push(makeItem('sliding', 'Механизъм за плъзгаща врата + релси', 'к-т', slidingDoors, 34.00));
  if (drawersPdch > 0) autoList.push(makeItem('runners_std', 'Водачи телескопични/скрити с плавно (чифт)', 'чифт', drawersPdch, 14.50));
  if (drawersMetal > 0) autoList.push(makeItem('runners_metal', 'Метална чекмедже система (Tandembox/екв.)', 'к-т', drawersMetal, 38.00));
  if (handles > 0) autoList.push(makeItem('handles', 'Дръжки мебелни (алуминий / инокс)', 'бр.', handles, 3.60));
  if (glassHandles > 0) autoList.push(makeItem('glass_handles', 'Дръжки за стъклени врати (щипка / с отвор)', 'бр.', glassHandles, 4.50));
  if (pushOpeners > 0) autoList.push(makeItem('push_openers', 'Пуш механизъм (Push-to-open / TIP-ON без дръжка)', 'бр.', pushOpeners, 4.80));
  if (shelfPins > 0) autoList.push(makeItem('shelf_pins', 'Рафтоносачи метални (5 мм)', 'бр.', shelfPins, 0.12));
  if (legs > 0) autoList.push(makeItem('legs', 'Крачета регулируеми PVC/метал', 'бр.', legs, 0.85));
  if (plinthClips > 0) autoList.push(makeItem('plinth_clips', 'Щипки за цокъл + уплътнител', 'бр.', plinthClips, 0.55));
  if (wallHangers > 0) autoList.push(makeItem('wall_hangers', 'Окачвачи за горен шкаф + планка', 'бр.', wallHangers, 2.20));
  if (rails > 0) autoList.push(makeItem('rails', 'Гардеробен лост + конзоли', 'к-т', rails, 7.50));
  if (hooks > 0) autoList.push(makeItem('hooks', 'Закачалки / кукички за дрехи (метални)', 'бр.', hooks, 2.40));
  if (fasteners > 0) autoList.push(makeItem('fasteners', 'Крепежи (минификсове, конфирмати, дибли)', 'бр.', fasteners, 0.22));

  // Запазваме ръчно добавените от потребителя позиции
  const manualItems = (state.hardware || []).filter(h => !h.auto);
  return [...autoList, ...manualItems];
}

export function calculatePricing(parts, nesting, state) {
  const s = state.settings;

  // 1. Плочи по материали
  const materialLines = nesting.groups.map(g => {
    const unitPrice = num(g.mat.pricePerSheet, 68);
    const total = round2(g.sheetCount * unitPrice);
    return {
      matId: g.matId,
      name: g.mat.name,
      thickness: g.mat.thickness,
      sheets: g.sheetCount,
      unitPrice,
      total
    };
  });
  const costBoards = round2(materialLines.reduce((a, l) => a + l.total, 0));

  // 2. Рязане (разкрой)
  const totalSheets = nesting.totalSheets;
  const costCutting = round2(totalSheets * num(s.cutServicePerSheet, 16));

  // 3. Кантиране (0.8 мм и 2.0 мм с резерв)
  const edge08Lm = round2(parts.reduce((a, p) => a + num(p.edge08Lm, 0), 0));
  const edge20Lm = round2(parts.reduce((a, p) => a + num(p.edge20Lm, 0), 0));
  const edge08Net = round2(parts.reduce((a, p) => a + num(p.edge08Net, 0), 0));
  const edge20Net = round2(parts.reduce((a, p) => a + num(p.edge20Net, 0), 0));
  const costEdge08 = round2(edge08Lm * num(s.edge08Price, 0.65));
  const costEdge20 = round2(edge20Lm * num(s.edge20Price, 1.35));
  const costEdging = round2(costEdge08 + costEdge20);

  // 4. Обков
  const hwList = state.hardware || [];
  const costHardware = round2(hwList.reduce((a, h) => a + num(h.qty, 0) * num(h.price, 0), 0));

  // 5. Преки разходи материали + услуги (остават НЕПРОМЕНЕНИ от скритите фирмени разходи!)
  const hasWork = parts.length > 0 || hwList.length > 0;
  const costTransport = hasWork ? round2(num(s.transportCost, 0)) : 0;
  const costMaterialsDirect = round2(costBoards + costCutting + costEdging + costHardware);

  // 6. Базов труд (изработка и монтаж) + Скрито процентно разпределение САМО в труда (1:1 с FixBuild v4.8.6)
  const rawLabor = round2(costMaterialsDirect * (num(s.laborPct, 35) / 100));
  const hc = state.hiddenCosts || {};
  const comp = state.company || {};

  const weekendPct = (hc.weekendEnabled && hasWork) ? Math.max(0, num(hc.weekendPct, 0)) : 0;
  const weekendMult = 1 + weekendPct / 100;
  const baseLabor = round2(rawLabor * weekendMult);

  const unforeseen = (hc.unforeseenEnabled && hasWork) ? round2(baseLabor * (Math.max(0, num(hc.unforeseenPct, 0)) / 100)) : 0;
  const generalEur = (hc.generalEnabled && hasWork) ? Math.max(0, round2(num(hc.generalEur, 0))) : 0;
  const fuelEur = (hc.fuelEnabled && hasWork) ? Math.max(0, round2(num(hc.fuelEur, 0))) : 0;

  const billableDays = Math.max(1, num(comp.billableDays, 20));
  const monthlyOverhead = Math.max(0, num(comp.monthlyOverhead, 250));
  const dailyOverhead = monthlyOverhead / billableDays;
  const syncedDays = hc.companyDaysSync !== false
    ? Math.max(1, num(state.legal?.durationDays, 15))
    : Math.max(0, num(hc.companyDays, 15));

  let companyOverhead = 0;
  if (hc.overheadEnabled && hasWork) {
    if (hc.overheadMode === 'months') {
      companyOverhead = round2(Math.max(0, num(hc.companyMonths, 1)) * monthlyOverhead);
    } else if (hc.overheadMode === 'manual') {
      companyOverhead = round2(Math.max(0, num(hc.companyManualEur, 0)));
    } else {
      companyOverhead = round2(syncedDays * dailyOverhead);
    }
  }

  const hiddenSum = round2(unforeseen + generalEur + fuelEur + companyOverhead);
  const laborMult = baseLabor > 0
    ? ((baseLabor + hiddenSum) / baseLabor) * weekendMult
    : weekendMult;

  // Ефективен труд: rawLabor * laborMult == baseLabor + hiddenSum (материалите остават без промяна!)
  const effLabor = baseLabor > 0 ? round2(rawLabor * laborMult) : round2(hiddenSum);
  const laborMultPct = round2((laborMult - 1) * 100);

  // Търговска надценка (ако е зададена > 0) се добавя към труда/изработката, за да останат плочите и обковът чисти
  const directCost = round2(costMaterialsDirect + costTransport);
  const subtotalBeforeMargin = round2(directCost + effLabor);
  const marginAmount = hasWork ? round2(subtotalBeforeMargin * (Math.max(0, num(s.marginPct, 0)) / 100)) : 0;

  // Клиентски суми: Материали vs Труд (използват се и в Чл. 2 на Договора!)
  const clientMaterials = round2(costMaterialsDirect);
  const clientLabor = round2(effLabor + costTransport + marginAmount);
  const subtotalBeforeDiscount = round2(clientMaterials + clientLabor);

  const discountPct = Math.max(0, Math.min(50, num(state.meta?.discountPct, 0)));
  const discountAmount = hasWork && discountPct > 0 ? round2(subtotalBeforeDiscount * (discountPct / 100)) : 0;
  const clientNet = round2(Math.max(0, subtotalBeforeDiscount - discountAmount));
  const vatAmount = s.vatEnabled ? round2(clientNet * 0.2) : 0;
  const clientTotal = round2(clientNet + vatAmount);

  // Частен панел „Моята чиста печалба и надник“ (след приспадане на всички преки и фирмени разходи)
  const realExpensesTotal = round2(costMaterialsDirect + costTransport + generalEur + fuelEur + companyOverhead);
  const netProfitEur = hasWork ? round2(clientNet - realExpensesTotal) : 0;
  const workDays = Math.max(1, num(state.legal?.durationDays, 15));
  const netDailyWageEur = hasWork ? round2(netProfitEur / workDays) : 0;

  // Клиентска разбивка (чисти редове без скрити фирмени пера или печалба!)
  const discFactor = subtotalBeforeDiscount > 0 ? (clientNet / subtotalBeforeDiscount) : 1;
  const clientFurniture = round2((costBoards + costCutting + costEdging) * discFactor);
  const clientHardware = round2(costHardware * discFactor);
  const clientInstall = round2(Math.max(0, clientNet - clientFurniture - clientHardware));

  // Изчисляване на Анекс редове с laborMult (само за труд и маркираните свободни позиции)
  const annexItemsRaw = state.legal?.annex?.items || [];
  let annexLaborTotal = 0;
  let annexMaterialTotal = 0;
  const annexItems = annexItemsRaw.map(it => {
    const qty = Math.max(0, num(it.qty, 1));
    const basePrice = Math.max(0, num(it.basePrice, 0));
    const usesMult = it.kind === 'labor' || (it.kind === 'custom' && !!it.applyHidden);
    const effPrice = usesMult ? round2(basePrice * laborMult) : round2(basePrice);
    const lineTotal = round2(qty * effPrice);
    if (it.kind === 'material') annexMaterialTotal = round2(annexMaterialTotal + lineTotal);
    else annexLaborTotal = round2(annexLaborTotal + lineTotal);
    return Object.assign({}, it, { qty, basePrice, effPrice, lineTotal, usesMult });
  });
  const annexTotalNet = round2(annexLaborTotal + annexMaterialTotal);
  const annexVat = s.vatEnabled ? round2(annexTotalNet * 0.2) : 0;
  const annexGrandTotal = round2(annexTotalNet + annexVat);

  return {
    materialLines,
    totalSheets,
    edge08Lm,
    edge20Lm,
    edge08Net,
    edge20Net,
    costBoards,
    costCutting,
    costEdge08,
    costEdge20,
    costEdging,
    costHardware,
    costTransport,
    costMaterialsDirect,
    directCost,
    rawLabor,
    weekendPct,
    weekendMult,
    baseLabor,
    unforeseen,
    generalEur,
    fuelEur,
    dailyOverhead: round2(dailyOverhead),
    syncedDays,
    companyOverhead,
    hiddenSum,
    laborMult,
    laborMultPct,
    laborCost: effLabor,
    subtotalWithLabor: subtotalBeforeMargin,
    marginAmount,
    clientMaterials,
    clientLabor,
    discountPct,
    discountAmount,
    clientNet,
    vatAmount,
    clientTotal,
    realExpensesTotal,
    netProfitEur,
    workDays,
    netDailyWageEur,
    clientBreakdown: {
      furniture: clientFurniture,
      hardware: clientHardware,
      install: clientInstall
    },
    annex: {
      items: annexItems,
      laborTotal: annexLaborTotal,
      materialTotal: annexMaterialTotal,
      totalNet: annexTotalNet,
      vat: annexVat,
      grandTotal: annexGrandTotal
    }
  };
}
