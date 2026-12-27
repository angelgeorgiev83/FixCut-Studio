/**
 * FixCut Studio v4.0 — Конструктивен одитор с 1-клик опции за отстраняване на ВСЯКА грешка
 */

import { num } from './store.js';

function getCabAABB(cab) {
  const rot = cab.facing === 'right'
    ? 90
    : (cab.facing === 'left'
      ? 270
      : (cab.facing === 'front' ? 0 : (((num(cab.rotY, 0) % 360) + 360) % 360)));
  const swapped = rot === 90 || rot === 270;
  const w = swapped ? num(cab.depth, 560) : num(cab.width, 600);
  const d = swapped ? num(cab.width, 600) : num(cab.depth, 560);
  const x = num(cab.x, 0);
  const z = num(cab.z, 0);
  const y = cab.type === 'wall' ? num(cab.mountY ?? cab.y, 1460) : num(cab.y, 0);
  const legH = cab.type === 'wall' || cab.type === 'custom' ? 0 : num(cab.legH, 0);
  const h = legH + num(cab.height, 720) + (cab.hasWorktop ? 38 : 0);
  return { x1: x, x2: x + w, y1: y, y2: y + h, z1: z, z2: z + d, w, h, d };
}

function boxesOverlap(a, b, eps = 2) {
  return (
    a.x1 < b.x2 - eps && a.x2 > b.x1 + eps &&
    a.y1 < b.y2 - eps && a.y2 > b.y1 + eps &&
    a.z1 < b.z2 - eps && a.z2 > b.z1 + eps
  );
}

/**
 * Връща списък с { severity, code, title, detail, roomId?, cabId?, partKey?, fixCode, fixLabel }
 * ВСЯКА грешка/предупреждение има директен бутон за отстраняване (fixCode + fixLabel)!
 */
export function validateProject(state, parts, nesting) {
  const issues = [];
  const s = state.settings;
  const rooms = Array.isArray(state.rooms) && state.rooms.length ? state.rooms : [state.room];

  // 1. Детайли, които не се побират на плочата (показваме точния полезен размер след обрязване!)
  (nesting?.unplaced || []).forEach(u => {
    const usableL = Math.round(num(u.usableL, num(u.sheetL, 2800) - 24));
    const usableW = Math.round(num(u.usableW, num(u.sheetW, 2070) - 24));
    issues.push({
      severity: 'error',
      code: 'UNPLACED',
      roomId: u.roomId || '',
      cabId: u.cabId || '',
      partKey: u.key || '',
      fixCode: 'fix_unplaced_part',
      fixLabel: '⚡ Поправи формат / завърти 90°',
      fixMeta: {
        partKey: u.key || '',
        matId: u.matId || '',
        matCategory: u.matCategory || '',
        role: u.role || '',
        roomId: u.roomId || '',
        cabId: u.cabId || '',
        cutLen: Math.ceil(num(u.cutLen, 0)),
        cutWid: Math.ceil(num(u.cutWid, 0)),
        finLen: Math.ceil(num(u.finLen, 0)),
        finWid: Math.ceil(num(u.finWid, 0)),
        usableL,
        usableW,
        sheetL: Math.round(num(u.sheetL, 2800)),
        sheetW: Math.round(num(u.sheetW, 2070))
      },
      title: `Непобиращ се детайл: ${u.partName}`,
      detail: `${u.cabName} — ${u.cutLen}×${u.cutWid} мм надвишава полезния размер ${usableL}×${usableW} мм на ${u.matName} (лист ${u.sheetL}×${u.sheetW} мм с обрязване).`
    });
  });

  // 2. Проверки по СТАИ и ШКАФОВЕ
  rooms.forEach(room => {
    const rName = room.name || 'Стая';
    const roomCabs = (state.cabinets || []).filter(c => (c.roomId || rooms[0].id) === room.id);
    const boxes = roomCabs.map(c => ({ cab: c, box: getCabAABB(c) }));

    boxes.forEach(({ cab, box }) => {
      const prefix = rooms.length > 1 ? `[${rName}] ` : '';

      // Излизане извън стената
      if (box.x2 > room.width + 1) {
        issues.push({
          severity: 'error',
          code: 'OUT_OF_WALL',
          roomId: room.id,
          roomName: rName,
          cabId: cab.id,
          fixCode: 'fit_in_wall',
          fixLabel: '⚡ Вмести в стената',
          altFixCode: 'expand_wall',
          altFixLabel: `📏 Разшири стената (${Math.ceil(box.x2)} мм)`,
          title: `${prefix}${cab.name} излиза извън ширината на стената`,
          detail: `Десен ръб ${Math.round(box.x2)} мм > стена „${rName}“ ${room.width} мм (с +${Math.round(box.x2 - room.width)} мм).`
        });
      }

      // Излизане над тавана
      if (box.y2 > room.height + 1) {
        issues.push({
          severity: 'error',
          code: 'OUT_OF_CEILING',
          roomId: room.id,
          roomName: rName,
          cabId: cab.id,
          fixCode: 'fit_to_ceiling',
          fixLabel: '⚡ Нагласи до тавана',
          altFixCode: 'expand_ceiling',
          altFixLabel: `📏 Увеличи тавана (${Math.ceil(box.y2)} мм)`,
          title: `${prefix}${cab.name} надвишава височината до тавана`,
          detail: `Горен ръб ${Math.round(box.y2)} мм > таван ${room.height} мм.`
        });
      }

      // Колизии с прозорци / врати / колони
      (room.obstacles || []).forEach(obs => {
        const obsBox = {
          x1: num(obs.x, 0),
          x2: num(obs.x, 0) + num(obs.width, 0),
          y1: num(obs.y, 0),
          y2: num(obs.y, 0) + num(obs.height, 0),
          z1: 0,
          z2: Math.max(200, num(obs.depth, 150))
        };
        if (boxesOverlap(box, obsBox, 5)) {
          issues.push({
            severity: obs.type === 'column' ? 'error' : 'warn',
            code: 'OBSTACLE_HIT',
            roomId: room.id,
            roomName: rName,
            cabId: cab.id,
            fixCode: 'move_past_obstacle',
            fixLabel: '⚡ Премести встрани',
            title: `${prefix}${cab.name} засича „${obs.name}“`,
            detail: `Позиция X:${cab.x} мм засича „${obs.name}“ (${obs.x}..${obs.x + obs.width} мм).`
          });
        }
      });

      // Празен свободен чертеж
      if (cab.type === 'custom' && (!cab.freeParts || cab.freeParts.length === 0)) {
        issues.push({
          severity: 'warn',
          code: 'EMPTY_CUSTOM',
          roomId: room.id,
          roomName: rName,
          cabId: cab.id,
          fixCode: 'build_custom_box',
          fixLabel: '🧱 Изгради кутия (4 пл.)',
          title: `${prefix}${cab.name} няма добавени плоскости`,
          detail: 'Изгради автоматично външната кутия (2 страници + дъно + таван) или изтрий празния модул.'
        });
      }

      // Реална ширина/височина на вратичките от генерираните детайли
      if (cab.type !== 'custom' && cab.doors > 0 && cab.doorOpenType !== 'sliding') {
        const doorPart = parts.find(p => p.cabId === cab.id && p.role === 'door');
        if (cab.doorOpenType === 'lift') {
          const liftW = doorPart ? Math.round(doorPart.finLen) : Math.round(cab.width);
          const liftH = doorPart ? Math.round(doorPart.finWid) : Math.round(cab.height / cab.doors);
          if (cab.liftMechanism === 'aventos_hf' && cab.doors !== 2) {
            issues.push({
              severity: 'warn',
              code: 'HF_NEEDS_2_DOORS',
              roomId: room.id,
              roomName: rName,
              cabId: cab.id,
              fixCode: 'set_hf_2_doors',
              fixLabel: '⚡ Задай 2 сгъваеми врати',
              title: `${prefix}AVENTOS HF на ${cab.name} изисква точно 2 хоризонтални врати`,
              detail: 'Сгъваемият механизъм AVENTOS HF работи с двойна сгъваема фасада (долна + горна врата).'
            });
          } else if (liftW > 1200) {
            issues.push({
              severity: 'warn',
              code: 'WIDE_LIFT_DOOR',
              roomId: room.id,
              roomName: rName,
              cabId: cab.id,
              fixCode: 'fit_lift_1200',
              fixLabel: '⚡ Намали ширината на 1200 мм',
              title: `${prefix}Твърде широка вдигаща врата на ${cab.name} (${liftW} мм)`,
              detail: 'Препоръчителната максимална ширина за вдигаща врата (амортисьори / AVENTOS) е до 1200 мм.'
            });
          } else if (liftH < 180) {
            issues.push({
              severity: 'warn',
              code: 'LOW_LIFT_DOOR',
              roomId: room.id,
              roomName: rName,
              cabId: cab.id,
              fixCode: 'rem_door',
              fixLabel: `⚡ Намали вратите (${cab.doors} → ${Math.max(1, cab.doors - 1)})`,
              title: `${prefix}Твърде ниска вдигаща врата на ${cab.name} (${liftH} мм)`,
              detail: 'Вдигащи врати под 180 мм височина затрудняват монтажа на газови амортисьори и механизми.'
            });
          }
        } else {
          const realDoorW = doorPart ? Math.round(doorPart.finWid) : Math.round(cab.width / cab.doors);
          const maxHingedDoorW = cab.isTopBridge ? 1050 : 800;
          if (realDoorW > maxHingedDoorW) {
            issues.push({
              severity: 'warn',
              code: 'WIDE_DOOR',
              roomId: room.id,
              roomName: rName,
              cabId: cab.id,
              fixCode: 'add_door',
              fixLabel: `⚡ Увеличи вратите (${cab.doors} → ${Math.max(cab.doors + 1, Math.ceil(cab.width / 600))})`,
              altFixCode: 'split_cab',
              altFixLabel: '✂️ Раздели на 2 шкафа',
              title: `${prefix}Твърде широка врата на ${cab.name} (${realDoorW} мм)`,
              detail: 'Препоръчителната макс. ширина за единична отваряема врата е до 800 мм (над 800 мм пантите се претоварват).'
            });
          } else if (realDoorW < 180) {
            issues.push({
              severity: 'warn',
              code: 'NARROW_DOOR',
              roomId: room.id,
              roomName: rName,
              cabId: cab.id,
              fixCode: 'rem_door',
              fixLabel: `⚡ Намали вратите (${cab.doors} → ${Math.max(1, cab.doors - 1)})`,
              title: `${prefix}Твърде тясна врата на ${cab.name} (${realDoorW} мм)`,
              detail: 'Вратички под 180 мм затрудняват монтажа на стандартни панти и дръжки.'
            });
          }
        }
      }

      if (cab.type !== 'custom') {
        if (cab.hasRail && cab.depth < 480) {
          issues.push({
            severity: 'warn',
            code: 'SHALLOW_RAIL',
            roomId: room.id,
            roomName: rName,
            cabId: cab.id,
            fixCode: 'fix_depth_550',
            fixLabel: '⚡ Задай дълбочина 550 мм',
            title: `${prefix}Плитък шкаф за стандартен лост (${cab.name}: Д=${cab.depth} мм)`,
            detail: 'За напречен гардеробен лост е нужна дълбочина поне 520–550 мм.'
          });
        }

        if (cab.doorOpenType === 'sliding' && cab.doors > 0 && cab.depth < 520) {
          issues.push({
            severity: 'warn',
            code: 'SHALLOW_SLIDING',
            roomId: room.id,
            roomName: rName,
            cabId: cab.id,
            fixCode: 'fix_depth_620',
            fixLabel: '⚡ Задай дълбочина 620 мм',
            title: `${prefix}Плитък плъзгащ гардероб (${cab.name}: Д=${cab.depth} мм)`,
            detail: 'Плъзгащите релси отнемат ~80 мм — препоръчителна дълбочина поне 600–650 мм.'
          });
        }

        if (cab.drawers > 0 && cab.depth < 300) {
          issues.push({
            severity: 'warn',
            code: 'SHALLOW_DRAWER',
            roomId: room.id,
            roomName: rName,
            cabId: cab.id,
            fixCode: 'fix_depth_350',
            fixLabel: '⚡ Задай дълбочина 350 мм',
            title: `${prefix}Малка дълбочина за чекмеджета (${cab.name}: Д=${cab.depth} мм)`,
            detail: 'Минималната дълбочина за стандартни водачи 250 мм е поне 300–350 мм.'
          });
        }
      }
    });

    // Колизии между двойки шкафове в стаята
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        if (boxesOverlap(boxes[i].box, boxes[j].box, 4)) {
          const prefix = rooms.length > 1 ? `[${rName}] ` : '';
          issues.push({
            severity: 'error',
            code: 'CAB_OVERLAP',
            roomId: room.id,
            roomName: rName,
            cabId: boxes[j].cab.id,
            fixCode: 'auto_arrange',
            fixLabel: '⚡ Подреди без застъпване',
            title: `${prefix}Припокриване: ${boxes[i].cab.name} ↔ ${boxes[j].cab.name}`,
            detail: 'Двата модула се застъпват.'
          });
        }
      }
    }
  });

  // 3. Некантирани видими фасади (само за ПДЧ/МДФ)
  parts.forEach(p => {
    if (p.matCategory !== 'glass' && (p.role === 'door' || p.role === 'drawer_front' || p.role === 'blind')) {
      const e = p.edge || {};
      if (!e.l1 || !e.l2 || !e.w1 || !e.w2) {
        issues.push({
          severity: 'warn',
          code: 'UNEDGED_FRONT',
          roomId: p.roomId,
          cabId: p.cabId,
          partKey: p.key,
          fixCode: 'fix_edges',
          fixLabel: '⚡ Кантирай 4×2 мм',
          title: `Непълен кант на фасада: ${p.partName} (${p.cabName})`,
          detail: 'Вратите и челата обикновено се кантират от 4 страни с 2 мм ABS кант.'
        });
      }
    }
  });

  // 4. Прекалено дълбок нут
  if (s.backType === 'grooved' && num(s.grooveDepth, 8) >= 12) {
    issues.push({
      severity: 'warn',
      code: 'DEEP_GROOVE',
      fixCode: 'fix_groove_8',
      fixLabel: '⚡ Задай нут 8 мм',
      title: `Прекалено дълбок нут (${s.grooveDepth} мм)`,
      detail: 'При 18 мм ПДЧ стандартната дълбочина на нута е 7–9 мм.'
    });
  }

  const errors = issues.filter(i => i.severity === 'error').length;
  const warnings = issues.filter(i => i.severity === 'warn').length;
  return { issues, errors, warnings, ok: errors === 0 && warnings === 0 };
}
