/**
 * FixCut Studio v4.0 — Система 32 мм: генератор на отвори за разпробиване и CNC DXF
 * Изчислява точни координати (X, Y), диаметри (Ø35, Ø8, Ø5, Ø2.5) и дълбочини за всеки детайл.
 */

import { num } from './store.js';

function hingePositionsY(heightMm) {
  if (heightMm <= 900) return [100, heightMm - 100];
  if (heightMm <= 1500) return [100, Math.round(heightMm / 2), heightMm - 100];
  if (heightMm <= 2000) {
    const step = (heightMm - 200) / 3;
    return [100, Math.round(100 + step), Math.round(100 + 2 * step), heightMm - 100];
  }
  const step = (heightMm - 200) / 4;
  return [100, Math.round(100 + step), Math.round(100 + 2 * step), Math.round(100 + 3 * step), heightMm - 100];
}

/**
 * Генерира технологична карта на отворите и нутовете за даден детайл
 * Координатна система на детайла: X = по дължина (0..cutLen), Y = по ширина (0..cutWid)
 */
export function computePartMachining(part, state) {
  const s = state.settings;
  const L = part.cutLen;
  const W = part.cutWid;
  const t = part.thickness || 18;
  const holes = [];
  const grooves = [];

  // 1. Вратичка (отваряема или вдигаща с панти) -> ПДЧ: Ø35 мм (дълб. 13 мм); Стъкло с отвор Ø26 мм: проходен Ø26 мм
  // При AVENTOS HK няма чашки Ø35 мм (закрепва се с предни планки).
  if (part.role === 'door' && !/плъзгащ/i.test(part.partName)) {
    const cab = state.cabinets.find(c => c.id === part.cabId);
    const isLiftNoCup = cab?.doorOpenType === 'lift' && cab?.liftMechanism === 'aventos_hk';
    if (!isLiftNoCup) {
      const ys = hingePositionsY(L);
      if (part.matCategory === 'glass') {
        if (cab?.glassHingeType === 'drill26') {
          ys.forEach((hx, idx) => {
            holes.push({ x: hx, y: 21, dia: 26, depth: t, note: `Отвор стъкло Ø26 (Панта #${idx + 1})` });
          });
        }
      } else {
        const edgeNote = cab?.doorOpenType === 'lift' ? ' (горен кант клапа)' : ' (чашка)';
        ys.forEach((hx, idx) => {
          holes.push({ x: hx, y: 22.5, dia: 35, depth: 13, note: `Панта #${idx + 1}${edgeNote}` });
          holes.push({ x: hx - 22.5, y: 32, dia: 2.5, depth: 10, note: 'Винт панта' });
          holes.push({ x: hx + 22.5, y: 32, dia: 2.5, depth: 10, note: 'Винт панта' });
        });
      }
    }
  }

  // 2. Страница на корпус -> сглобка (конфирмат/минификс Ø8), рафтоносачи (Система 32 мм, Ø5), нут за гръб
  if (part.role === 'side') {
    const edgeOff = Math.round(t / 2); // 9 мм от края за 18 мм плоча
    // Сглобка дъно / таван (отстояние 50 мм от преден и заден ръб)
    const yFront = 50;
    const yBack = Math.max(90, W - 50);
    [edgeOff, L - edgeOff].forEach((xPos, endIdx) => {
      const label = endIdx === 0 ? 'Сглобка долу' : 'Сглобка горе';
      holes.push({ x: xPos, y: yFront, dia: 8, depth: 14, note: label });
      holes.push({ x: xPos, y: yBack, dia: 8, depth: 14, note: label });
      if (W >= 420) {
        holes.push({ x: xPos, y: Math.round(W / 2), dia: 8, depth: 14, note: `${label} (среда)` });
      }
    });

    // Редове отвори Система 32 мм за рафтоносачи (Ø5 мм, дълбочина 12 мм, на 37 мм отпред и отзад)
    const shelfY1 = 37;
    const shelfY2 = Math.max(74, W - (s.backType === 'grooved' ? num(s.backInset, 16) + 37 : 37));
    const startX = Math.max(128, Math.round((L * 0.22) / 32) * 32);
    const endX = Math.min(L - 128, Math.round((L * 0.78) / 32) * 32);
    let count32 = 0;
    for (let x = startX; x <= endX && count32 < 14; x += 32) {
      holes.push({ x, y: shelfY1, dia: 5, depth: 12, note: 'Рафтоносач (Сис.32)' });
      holes.push({ x, y: shelfY2, dia: 5, depth: 12, note: 'Рафтоносач (Сис.32)' });
      count32++;
    }

    // Монтажни планки за панти (37 мм от предния ръб, Ø5 мм през 32 мм)
    hingePositionsY(L).forEach((hx, idx) => {
      holes.push({ x: Math.max(32, hx - 16), y: 37, dia: 5, depth: 12, note: `Планка панта #${idx + 1}` });
      holes.push({ x: Math.min(L - 32, hx + 16), y: 37, dia: 5, depth: 12, note: `Планка панта #${idx + 1}` });
    });

    // Нут за HDF гръб (ако backType === 'grooved')
    if (s.backType === 'grooved') {
      const gInset = num(s.backInset, 16);
      const gDepth = num(s.grooveDepth, 8);
      grooves.push({
        x1: 0, y1: W - gInset - 2,
        x2: L, y2: W - gInset - 2,
        width: 4, depth: gDepth,
        note: `Нут HDF 4×${gDepth} мм на ${gInset} мм отзад`
      });
    }
  }

  // 3. Дъно / Таван -> нут за HDF гръб + челни отвори за минификс/дибли
  if ((part.role === 'bottom' || part.role === 'top') && s.backType === 'grooved') {
    const gInset = num(s.backInset, 16);
    const gDepth = num(s.grooveDepth, 8);
    grooves.push({
      x1: 0, y1: W - gInset - 2,
      x2: L, y2: W - gInset - 2,
      width: 4, depth: gDepth,
      note: `Нут HDF 4×${gDepth} мм на ${gInset} мм отзад`
    });
  }

  return { part, holes, grooves };
}

/**
 * Генерира реален ASCII AutoCAD DXF файл (R12) за CNC / VCarve / Aspire:
 * Слоеве: CUT (външен контур), GROOVE (нут за гръб), DRILL_35, DRILL_8, DRILL_5, DRILL_2_5, LABELS
 */
export function generateProjectDxf(parts, state) {
  const lines = [];
  const emit = (code, val) => { lines.push(String(code), String(val)); };

  // HEADER
  emit(0, 'SECTION'); emit(2, 'HEADER');
  emit(9, '$INSUNITS'); emit(70, 4); // 4 = милиметри
  emit(0, 'ENDSEC');

  // ENTITIES
  emit(0, 'SECTION'); emit(2, 'ENTITIES');

  const drawRect = (layer, x, y, w, h) => {
    const pts = [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]];
    for (let i = 0; i < 4; i++) {
      emit(0, 'LINE'); emit(8, layer);
      emit(10, pts[i][0].toFixed(2)); emit(20, pts[i][1].toFixed(2)); emit(30, '0.0');
      emit(11, pts[i + 1][0].toFixed(2)); emit(21, pts[i + 1][1].toFixed(2)); emit(31, '0.0');
    }
  };

  const drawCircle = (layer, cx, cy, radius) => {
    emit(0, 'CIRCLE'); emit(8, layer);
    emit(10, cx.toFixed(2)); emit(20, cy.toFixed(2)); emit(30, '0.0');
    emit(40, radius.toFixed(2));
  };

  const drawText = (layer, x, y, height, text) => {
    // Премахваме не-ASCII символи само за R12 DXF съвместимост на стари CNC контролери, или транслитерираме
    const safe = translitBg(text);
    emit(0, 'TEXT'); emit(8, layer);
    emit(10, x.toFixed(2)); emit(20, y.toFixed(2)); emit(30, '0.0');
    emit(40, height.toFixed(1));
    emit(1, safe);
  };

  let cursorX = 0;
  let cursorY = 0;
  let rowMaxH = 0;
  const maxRowW = 4200;
  const gap = 80;

  parts.forEach((p, idx) => {
    const mach = computePartMachining(p, state);
    const w = p.cutLen;
    const h = p.cutWid;

    if (cursorX > 0 && cursorX + w > maxRowW) {
      cursorX = 0;
      cursorY += rowMaxH + gap;
      rowMaxH = 0;
    }

    drawRect('CUT', cursorX, cursorY, w, h);
    drawText('LABELS', cursorX + 12, cursorY + h / 2, 18, `#${idx + 1} ${p.partName} (${w}x${h}) x${p.qty}`);

    mach.grooves.forEach(g => {
      drawRect('GROOVE', cursorX + g.x1, cursorY + g.y1 - g.width / 2, g.x2 - g.x1, g.width);
    });

    mach.holes.forEach(ho => {
      const layer = `DRILL_${String(ho.dia).replace('.', '_')}_D${ho.depth}`;
      drawCircle(layer, cursorX + ho.x, cursorY + ho.y, ho.dia / 2);
    });

    cursorX += w + gap;
    rowMaxH = Math.max(rowMaxH, h);
  });

  emit(0, 'ENDSEC');
  emit(0, 'EOF');
  return lines.join('\r\n');
}

function translitBg(str) {
  const map = {
    'а':'a','б':'b','в':'v','г':'g','д':'d','е':'e','ж':'zh','з':'z','и':'i','й':'y','к':'k','л':'l','м':'m','н':'n','о':'o','п':'p','р':'r','с':'s','т':'t','у':'u','ф':'f','х':'h','ц':'ts','ч':'ch','ш':'sh','щ':'sht','ъ':'a','ь':'y','ю':'yu','я':'ya',
    'А':'A','Б':'B','В':'V','Г':'G','Д':'D','Е':'E','Ж':'Zh','З':'Z','И':'I','Й':'Y','К':'K','Л':'L','М':'M','Н':'N','О':'O','П':'P','Р':'R','С':'S','Т':'T','У':'U','Ф':'F','Х':'H','Ц':'Ts','Ч':'Ch','Ш':'Sh','Щ':'Sht','Ъ':'A','Ь':'Y','Ю':'Yu','Я':'Ya'
  };
  return String(str || '').replace(/[а-яА-Я]/g, ch => map[ch] || ch).replace(/[^\x20-\x7E]/g, ' ');
}
