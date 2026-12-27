/**
 * FixCut Studio v4.0 — Експорти: PDF Клиентска оферта (€), PDF Производствен пакет, CSV, Viber, JSON
 */

import { fmtEur, escHtml, num } from '../core/store.js';
import { renderSheetSvg } from '../nesting/guillotine.js';
import { computePartMachining, generateProjectDxf } from '../core/drilling.js';

function downloadFile(content, filename, mime) {
  const blob = new Blob([content], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}

function dateStamp() {
  return new Date().toISOString().slice(0, 10);
}

function formatEdgeCode(e) {
  const f = (v) => (v >= 1.5 ? '2' : (v > 0 ? '0.8' : '0'));
  return `${f(e.l1)}/${f(e.l2)}/${f(e.w1)}/${f(e.w2)}`;
}

/**
 * CSV експорт за разкрой центрове (Excel / български регионални настройки със `;` и UTF-8 BOM)
 * mode: 'cut' (приспаднати кантове), 'finished' (крайни размери), 'supplier' (Стилекс / JAF / Димат)
 */
export function exportCutlistCsv(parts, state, mode = 'cut') {
  const safeProj = (state.meta.projectName || 'FixCut_v4').replace(/[^\w\u0400-\u04FF-]+/g, '_');

  if (mode === 'supplier') {
    const rows = [[
      '№', 'Материал / Декор', 'Дебелина (мм)', 'Дължина (мм)', 'Ширина (мм)', 'Брой',
      'Фладер (ДА/НЕ)', 'Кант Д1', 'Кант Д2', 'Кант Ш1', 'Кант Ш2', 'Забележка (Модул / Детайл)'
    ]];
    parts.forEach((p, i) => {
      const e = p.edge || {};
      rows.push([
        i + 1, p.matName, p.thickness,
        String(p.cutLen).replace('.', ','), String(p.cutWid).replace('.', ','),
        p.qty, p.grainLocked ? 'ДА' : 'НЕ',
        e.l1 || 0, e.l2 || 0, e.w1 || 0, e.w2 || 0,
        `${p.cabName} — ${p.partName}`
      ]);
    });
    const csv = '\uFEFF' + rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n');
    downloadFile(csv, `${safeProj}_Stilex_JAF_Dimat_${dateStamp()}.csv`, 'text/csv;charset=utf-8');
    return;
  }

  const useFinished = mode === 'finished';
  const rows = [[
    '№', 'Материал', 'Дебелина (мм)', 'Модул', 'Детайл',
    useFinished ? 'Краен Д (мм)' : 'Разкрой Д (мм)',
    useFinished ? 'Краен Ш (мм)' : 'Разкрой Ш (мм)',
    useFinished ? 'Разкрой Д (мм)' : 'Готов Д (мм)',
    useFinished ? 'Разкрой Ш (мм)' : 'Готов Ш (мм)',
    'Бр.', 'Фладер', 'Кант Д1', 'Кант Д2', 'Кант Ш1', 'Кант Ш2',
    'Кант 0.8мм (м)', 'Кант 2мм (м)'
  ]];

  parts.forEach((p, i) => {
    const e = p.edge || {};
    rows.push([
      i + 1,
      p.matName,
      p.thickness,
      p.cabName,
      p.partName,
      String(useFinished ? p.finLen : p.cutLen).replace('.', ','),
      String(useFinished ? p.finWid : p.cutWid).replace('.', ','),
      String(useFinished ? p.cutLen : p.finLen).replace('.', ','),
      String(useFinished ? p.cutWid : p.finWid).replace('.', ','),
      p.qty,
      p.grainLocked ? 'ДА' : 'НЕ',
      e.l1 || 0,
      e.l2 || 0,
      e.w1 || 0,
      e.w2 || 0,
      p.edge08Lm.toFixed(2).replace('.', ','),
      p.edge20Lm.toFixed(2).replace('.', ',')
    ]);
  });

  const csv = '\uFEFF' + rows
    .map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';'))
    .join('\r\n');

  const suffix = useFinished ? 'kraini_razmeri' : 'prispadnati_kantove';
  downloadFile(csv, `${safeProj}_${suffix}_${dateStamp()}.csv`, 'text/csv;charset=utf-8');
}

export function exportCncDxf(parts, state) {
  const dxf = generateProjectDxf(parts, state);
  const safeProj = (state.meta.projectName || 'FixCut_v4').replace(/[^\w\u0400-\u04FF-]+/g, '_');
  downloadFile(dxf, `${safeProj}_CNC_${dateStamp()}.dxf`, 'application/dxf;charset=utf-8');
}

export function exportProjectJson(state) {
  const clean = JSON.parse(JSON.stringify(state));
  if (clean.ui) clean.ui.snapshot3dDataUrl = null;
  const safeProj = (state.meta.projectName || 'FixCut_v4').replace(/[^\w\u0400-\u04FF-]+/g, '_');
  downloadFile(JSON.stringify(clean, null, 2), `${safeProj}_${dateStamp()}.json`, 'application/json;charset=utf-8');
}

export function copyClientQuoteViber(state, pricing) {
  const mods = state.cabinets.map((c, idx) => {
    const q = Math.max(1, Math.floor(num(c.cabQty, 1)));
    return `  ${idx + 1}. ${c.name}${q > 1 ? ` (×${q})` : ''} — ${c.width}×${c.height}×${c.depth} мм`;
  });

  const compName = state.company?.name || state.meta.companyName || 'ФИКСБИЛД ГРУП ЕООД';
  const lines = [
    `📐 *ОФЕРТА № ${state.meta.offerNumber || 'FC-001'} — ${state.meta.projectName || 'Проект'}*`,
    state.meta.clientName ? `👤 Клиент: ${state.meta.clientName}` : null,
    `🏢 Изпълнител: ${compName}${state.company?.phone ? ' • тел. ' + state.company.phone : ''}`,
    '',
    `📦 *Включени модули (${state.cabinets.length} бр.):*`,
    ...(mods.length ? mods : ['  • Индивидуални детайли по проект']),
    '',
    `🪵 Корпуси, фасади и кантиране: ${fmtEur(pricing.clientBreakdown.furniture)}`,
    `🔩 Обков и механизми: ${fmtEur(pricing.clientBreakdown.hardware)}`,
    `🛠️ Изработка, доставка и монтаж: ${fmtEur(pricing.clientBreakdown.install)}`,
    state.settings.vatEnabled ? `🧾 ДДС (20%): ${fmtEur(pricing.vatAmount)}` : null,
    '',
    `✅ *ОБЩА ЦЕНА: ${fmtEur(pricing.clientTotal)}*${state.settings.vatEnabled ? ' (с ДДС)' : ''}`,
    state.meta.notes ? `\nℹ️ ${state.meta.notes}` : null
  ].filter(Boolean);

  const text = lines.join('\n');
  if (navigator.clipboard?.writeText) {
    return navigator.clipboard.writeText(text).then(() => true).catch(() => fallbackCopy(text));
  }
  return Promise.resolve(fallbackCopy(text));
}

function fallbackCopy(text) {
  const ta = document.createElement('textarea');
  ta.value = text;
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand('copy'); } catch (e) {}
  ta.remove();
  return true;
}

function openPrintDocument(title, bodyHtml) {
  const win = window.open('', '_blank', 'width=980,height=780');
  if (!win) {
    // Резервен вариант, ако pop-up е блокиран: печатаме през скрит iframe
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);
    const doc = iframe.contentWindow.document;
    doc.open();
    doc.write(buildPrintableHtml(title, bodyHtml));
    doc.close();
    setTimeout(() => {
      iframe.contentWindow.focus();
      iframe.contentWindow.print();
      setTimeout(() => iframe.remove(), 2000);
    }, 300);
    return;
  }
  win.document.open();
  win.document.write(buildPrintableHtml(title, bodyHtml));
  win.document.close();
  setTimeout(() => {
    win.focus();
    win.print();
  }, 350);
}

function buildPrintableHtml(title, bodyHtml) {
  return `<!DOCTYPE html>
<html lang="bg">
<head>
<meta charset="UTF-8" />
<title>${escHtml(title)}</title>
<style>
  @page { size: A4; margin: 12mm; }
  * { box-sizing: border-box; }
  body { font-family: "Segoe UI", Roboto, Arial, sans-serif; color: #0f172a; background: #fff; margin: 0; font-size: 11.5px; line-height: 1.45; }
  h1 { font-size: 20px; margin: 0 0 4px 0; color: #0f172a; }
  h2 { font-size: 13.5px; margin: 14px 0 6px 0; padding-bottom: 4px; border-bottom: 1.5px solid #e2e8f0; color: #1e293b; }
  .hdr { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2.5px solid #f59e0b; padding-bottom: 10px; margin-bottom: 14px; }
  .brand-pill { display: inline-block; background: #0f172a; color: #f59e0b; font-weight: 800; padding: 3px 8px; border-radius: 5px; font-size: 11px; margin-bottom: 4px; }
  .meta-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px; margin-bottom: 12px; }
  .render-box { text-align: center; border: 1px solid #e2e8f0; border-radius: 8px; padding: 8px; margin: 10px 0 14px 0; background: #f8fafc; }
  .render-box img { max-width: 100%; max-height: 290px; object-fit: contain; border-radius: 5px; }
  table { width: 100%; border-collapse: collapse; margin-top: 6px; font-size: 11px; }
  th, td { border-bottom: 1px solid #e2e8f0; padding: 5px 6px; text-align: left; }
  th { background: #f1f5f9; color: #334155; font-size: 10px; text-transform: uppercase; }
  .num { text-align: right; white-space: nowrap; }
  .total-box { margin-top: 14px; border: 2px solid #f59e0b; background: #fffbeb; border-radius: 8px; padding: 12px; }
  .total-row { display: flex; justify-content: space-between; margin: 4px 0; font-size: 12px; }
  .total-grand { display: flex; justify-content: space-between; border-top: 1.5px solid #f59e0b; padding-top: 8px; margin-top: 8px; font-size: 17px; font-weight: 800; color: #0f172a; }
  .sheet-block { page-break-inside: avoid; border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px; margin-bottom: 12px; }
  .sheet-hdr { display: flex; justify-content: space-between; font-weight: 700; margin-bottom: 6px; font-size: 11.5px; }
  .sheet-svg { width: 100%; height: auto; display: block; }
  .page-break { page-break-before: always; }
  .notes { margin-top: 12px; padding: 9px; background: #f8fafc; border-left: 3px solid #f59e0b; font-size: 11px; color: #334155; }
  .footer { margin-top: 18px; font-size: 9.5px; color: #64748b; display: flex; justify-content: space-between; border-top: 1px solid #e2e8f0; padding-top: 6px; }
</style>
</head>
<body>${bodyHtml}</body>
</html>`;
}

/**
 * 1. PDF Клиентска оферта (€) — чиста, без вътрешни разходи, с 3D визуализация
 */
export function exportClientPdf(state, pricing, snapshot3dUrl) {
  const imgSrc = snapshot3dUrl || state.ui.snapshot3dDataUrl;
  const cabRows = state.cabinets.map((c, i) => {
    const q = Math.max(1, Math.floor(num(c.cabQty, 1)));
    const bodyMat = state.materials.find(m => m.id === c.bodyMatId)?.name || 'ПДЧ';
    const frontMat = state.materials.find(m => m.id === c.frontMatId)?.name || 'ПДЧ';
    const details = [];
    if (c.doors) details.push(`${c.doors} врати${c.doorOpenType === 'sliding' ? ' (плъзгащи)' : ''}`);
    if (c.drawers) details.push(`${c.drawers} чекмеджета`);
    if (c.shelves) details.push(`${c.shelves} рафта`);
    if (c.hasWorktop) details.push('плот');
    return `<tr>
      <td>${i + 1}</td>
      <td><strong>${escHtml(c.name)}</strong></td>
      <td class="num">${c.width} × ${c.height} × ${c.depth} мм</td>
      <td>${escHtml(bodyMat)} / ${escHtml(frontMat)}</td>
      <td>${escHtml(details.join(', ') || 'По проект')}</td>
      <td class="num"><strong>${q}</strong></td>
    </tr>`;
  }).join('');

  const body = `
    <div class="hdr">
      <div>
        <div class="brand-pill">FIXCUT STUDIO v4.0</div>
        <h1>КЛИЕНТСКА ОФЕРТА ЗА МЕБЕЛИ</h1>
        <div>Проект: <strong>${escHtml(state.meta.projectName || 'Индивидуален проект')}</strong></div>
      </div>
      <div style="text-align:right;">
        <div><strong>${escHtml(state.meta.companyName || 'Мебелно студио')}</strong></div>
        <div>Дата: ${new Date().toLocaleDateString('bg-BG')}</div>
        <div>Валидност: ${num(state.meta.offerValidityDays, 14)} дни</div>
      </div>
    </div>

    <div class="meta-grid">
      <div>
        <div><strong>Клиент:</strong> ${escHtml(state.meta.clientName || '—')}</div>
        <div><strong>Телефон:</strong> ${escHtml(state.meta.clientPhone || '—')}</div>
      </div>
      <div>
        <div><strong>Помещение / Ниша:</strong> Ш ${state.room.width} × В ${state.room.height} мм</div>
        <div><strong>Валута:</strong> Евро (€)</div>
      </div>
    </div>

    ${imgSrc ? `<div class="render-box"><img src="${imgSrc}" alt="3D Визуализация" /><div style="font-size:10px;color:#64748b;margin-top:4px;">3D визуализация на проекта</div></div>` : ''}

    <h2>Спецификация на модулите</h2>
    <table>
      <thead>
        <tr><th>№</th><th>Модул</th><th class="num">Габарити (Ш×В×Д)</th><th>Материали (Корпус / Лице)</th><th>Оборудване</th><th class="num">Бр.</th></tr>
      </thead>
      <tbody>${cabRows || '<tr><td colspan="6">Индивидуални детайли по спецификация</td></tr>'}</tbody>
    </table>

    <div class="total-box">
      <div class="total-row"><span>Изработка на корпуси, фасади и кантиране:</span><strong>${fmtEur(pricing.clientBreakdown.furniture)}</strong></div>
      <div class="total-row"><span>Обков, механизми с плавно затваряне и аксесоари:</span><strong>${fmtEur(pricing.clientBreakdown.hardware)}</strong></div>
      <div class="total-row"><span>Производство, доставка и професионален монтаж:</span><strong>${fmtEur(pricing.clientBreakdown.install)}</strong></div>
      ${state.settings.vatEnabled ? `<div class="total-row"><span>ДДС (20%):</span><strong>${fmtEur(pricing.vatAmount)}</strong></div>` : ''}
      <div class="total-grand">
        <span>ОБЩА СТОЙНОСТ НА ОФЕРТАТА${state.settings.vatEnabled ? ' (С ДДС)' : ''}:</span>
        <span>${fmtEur(pricing.clientTotal)}</span>
      </div>
    </div>

    ${state.meta.notes ? `<div class="notes"><strong>Условия и бележки:</strong> ${escHtml(state.meta.notes)}</div>` : ''}

    <div class="footer">
      <span>Генерирано с FixCut Studio v4.0</span>
      <span>Подпис клиент: _____________________ &nbsp;&nbsp; Изпълнител: _____________________</span>
    </div>
  `;

  openPrintDocument(`Оферта — ${state.meta.projectName || 'FixCut'}`, body);
}

/**
 * 2. PDF Производствен пакет (списък детайли, карти на разкроя, остатъци и обков)
 */
export function exportProductionPdf(parts, nesting, pricing, state, snapshot3dUrl) {
  const imgSrc = snapshot3dUrl || state.ui.snapshot3dDataUrl;

  const partsRows = parts.map((p, i) => `
    <tr>
      <td>${i + 1}</td>
      <td>${escHtml(p.cabName)}</td>
      <td><strong>${escHtml(p.partName)}</strong></td>
      <td>${escHtml(p.matName)}</td>
      <td class="num"><strong>${p.cutLen} × ${p.cutWid}</strong></td>
      <td class="num">${p.finLen} × ${p.finWid}</td>
      <td class="num"><strong>${p.qty}</strong></td>
      <td>${formatEdgeCode(p.edge)}</td>
      <td>${p.grainLocked ? '→ Да' : 'Не'}</td>
    </tr>
  `).join('');

  const sheetBlocks = nesting.groups.map(g => g.sheets.map(sh => `
    <div class="sheet-block">
      <div class="sheet-hdr">
        <span>${escHtml(g.mat.name)} (${g.mat.thickness} мм) — Лист № ${sh.index} / ${g.sheetCount} (${sh.sheetL}×${sh.sheetW} мм)</span>
        <span>Използваемост: ${sh.utilPct}% • Фира: ${sh.wastePct}% • Ряз: ${sh.kerf} мм • Обрязване: ${sh.trim} мм</span>
      </div>
      ${renderSheetSvg(sh, g.mat, { widthPx: 820, heightPx: 330, printMode: true })}
    </div>
  `).join('')).join('');

  const offcutRows = nesting.offcuts.map((o, i) => `
    <tr>
      <td>${i + 1}</td>
      <td>${escHtml(o.matName)}</td>
      <td class="num">Лист № ${o.sheetIndex}</td>
      <td class="num"><strong>${o.w} × ${o.h} мм</strong></td>
      <td class="num">${o.areaM2} м²</td>
    </tr>
  `).join('');

  const hwRows = (state.hardware || []).map((h, i) => `
    <tr>
      <td>${i + 1}</td>
      <td>${escHtml(h.name)}</td>
      <td class="num"><strong>${h.qty}</strong> ${escHtml(h.unit || 'бр.')}</td>
      <td class="num">${fmtEur(h.price)}</td>
      <td class="num"><strong>${fmtEur(num(h.qty) * num(h.price))}</strong></td>
    </tr>
  `).join('');

  const body = `
    <div class="hdr">
      <div>
        <div class="brand-pill">ПРОИЗВОДСТВЕН ПАКЕТ • FIXCUT v4.0</div>
        <h1>${escHtml(state.meta.projectName || 'Производствена карта')}</h1>
        <div>Сглобка: <strong>${state.settings.joinery === 'sides_on_bottom' ? 'Страници върху дъното' : 'Дъно/Таван между страниците'}</strong> • Гръб: <strong>${state.settings.backType === 'grooved' ? 'В нут/фалц' : 'Набит отзад'}</strong> • Корекция кант: <strong>${state.settings.deductEdgeFromCut ? 'ДА' : 'НЕ'}</strong></div>
      </div>
      <div style="text-align:right;">
        <div>Дата: ${new Date().toLocaleDateString('bg-BG')}</div>
        <div>Общо листове: <strong>${nesting.totalSheets} бр.</strong></div>
        <div>Кант 0.8 мм: <strong>${pricing.edge08Lm} м</strong> • 2 мм: <strong>${pricing.edge20Lm} м</strong></div>
      </div>
    </div>

    ${imgSrc ? `<div class="render-box"><img src="${imgSrc}" style="max-height:210px;" alt="3D схема" /></div>` : ''}

    <h2>1. Списък детайли за разкрой (Кант формат: Д1/Д2/Ш1/Ш2 мм)</h2>
    <table>
      <thead>
        <tr><th>№</th><th>Модул</th><th>Детайл</th><th>Материал</th><th class="num">Разкрой (мм)</th><th class="num">Готов (мм)</th><th class="num">Бр.</th><th>Кант</th><th>Фладер</th></tr>
      </thead>
      <tbody>${partsRows}</tbody>
    </table>

    <div class="page-break"></div>
    <h2>2. Карти за гилотинен разкрой (${nesting.totalSheets} листа • Средна използваемост ${nesting.overallUtilPct}%)</h2>
    ${sheetBlocks || '<p>Няма разкроени плочи.</p>'}

    ${nesting.offcuts.length ? `
      <h2>3. Годни остатъци за склад (≥ ${state.settings.offcutMinW}×${state.settings.offcutMinH} мм)</h2>
      <table>
        <thead><tr><th>№</th><th>Материал</th><th class="num">От лист</th><th class="num">Размер</th><th class="num">Площ</th></tr></thead>
        <tbody>${offcutRows}</tbody>
      </table>
    ` : ''}

    <h2>4. Списък обков и крепежи</h2>
    <table>
      <thead><tr><th>№</th><th>Позиция</th><th class="num">Количество</th><th class="num">Ед. цена (€)</th><th class="num">Сума (€)</th></tr></thead>
      <tbody>${hwRows || '<tr><td colspan="5">Няма добавен обков.</td></tr>'}</tbody>
    </table>

    <div class="footer">
      <span>FixCut Studio v4.0 — Производствена документация</span>
      <span>Използваемост: ${nesting.overallUtilPct}% | Фира: ${nesting.overallWastePct}%</span>
    </div>
  `;

  openPrintDocument(`Производствен пакет — ${state.meta.projectName || 'FixCut'}`, body);
}

/**
 * 3. PDF Етикети за детайли (A4 лист 3×7 = 21 самозалепващи етикета с мини-схема на канта и фладера)
 */
export function exportLabelsPdf(parts, state) {
  const labels = [];
  parts.forEach((p, idx) => {
    const partNo = p.partNo || (idx + 1);
    const q = Math.max(1, Math.floor(num(p.qty, 1)));
    for (let i = 1; i <= q; i++) {
      labels.push({ seq: partNo, idxInPart: i, totalInPart: q, part: p });
    }
  });

  const miniEdgeSvg = (p) => {
    const e = p.edge || {};
    const strokeOf = (v) => v >= 1.5 ? '#0284c7' : (v > 0 ? '#d97706' : '#cbd5e1');
    const widthOf = (v) => v >= 1.5 ? 3.5 : (v > 0 ? 2.2 : 1);
    const dashOf = (v) => v > 0 ? '' : 'stroke-dasharray="3 2"';
    return `<svg viewBox="0 0 88 46" width="76" height="40" xmlns="http://www.w3.org/2000/svg">
      <rect x="6" y="6" width="76" height="34" fill="#f8fafc" />
      <line x1="6" y1="6" x2="82" y2="6" stroke="${strokeOf(e.l1)}" stroke-width="${widthOf(e.l1)}" ${dashOf(e.l1)} />
      <line x1="6" y1="40" x2="82" y2="40" stroke="${strokeOf(e.l2)}" stroke-width="${widthOf(e.l2)}" ${dashOf(e.l2)} />
      <line x1="6" y1="6" x2="6" y2="40" stroke="${strokeOf(e.w1)}" stroke-width="${widthOf(e.w1)}" ${dashOf(e.w1)} />
      <line x1="82" y1="6" x2="82" y2="40" stroke="${strokeOf(e.w2)}" stroke-width="${widthOf(e.w2)}" ${dashOf(e.w2)} />
      <text x="44" y="26" font-size="9" font-weight="700" fill="#334155" text-anchor="middle">${p.grainLocked ? '→ ФЛАДЕР' : '↻ СВОБ.'}</text>
    </svg>`;
  };

  const cards = labels.map(({ seq: n, idxInPart, totalInPart, part: p }) => `
    <div style="border:1px solid #94a3b8;border-radius:6px;padding:6px 7px;page-break-inside:avoid;display:flex;justify-content:space-between;gap:6px;background:#fff;">
      <div style="flex:1;min-width:0;">
        <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #e2e8f0;padding-bottom:2px;margin-bottom:3px;">
          <strong style="font-size:12px;">#${n} ${escHtml(p.partName)}</strong>
          <span style="font-size:9.5px;color:#475569;">${idxInPart}/${totalInPart}</span>
        </div>
        <div style="font-size:10px;color:#334155;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"><strong>${escHtml(p.cabName)}</strong> • ${escHtml(state.meta.projectName || 'Поръчка')}</div>
        <div style="font-size:12px;font-weight:800;margin:3px 0;color:#0f172a;">Разкрой: ${p.cutLen} × ${p.cutWid} мм <span style="font-size:9.5px;font-weight:600;color:#64748b;">(${p.thickness}мм)</span></div>
        <div style="font-size:9.5px;color:#475569;">${escHtml(p.matName)} • Кант: ${formatEdgeCode(p.edge)}</div>
      </div>
      <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;">
        ${miniEdgeSvg(p)}
      </div>
    </div>
  `).join('');

  const body = `
    <div class="hdr" style="margin-bottom:10px;padding-bottom:6px;">
      <div>
        <div class="brand-pill">ЕТИКЕТИ ЗА ЦЕХА • FIXCUT v4.0</div>
        <h1 style="font-size:16px;">Етикети за идентификация на детайли (${labels.length} бр.)</h1>
      </div>
      <div style="text-align:right;font-size:10.5px;">
        <div>Поръчка: <strong>${escHtml(state.meta.projectName || 'Проект')}</strong></div>
        <div>Легенда: 🟠 0.8 мм • 🔵 2 мм кант</div>
      </div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:7px;">
      ${cards || '<p>Няма детайли за етикетиране.</p>'}
    </div>
  `;

  openPrintDocument(`Етикети — ${state.meta.projectName || 'FixCut'}`, body);
}

/**
 * 4. PDF Чертежи на отвори (Система 32 мм — координати, диаметри и дълбочини)
 */
export function exportDrillingPdf(parts, state) {
  const machined = parts
    .map(p => computePartMachining(p, state))
    .filter(m => m.holes.length > 0 || m.grooves.length > 0);

  const renderMachSvg = ({ part: p, holes, grooves }) => {
    const W = 380, H = 200, pad = 26;
    const sc = Math.min((W - pad * 2) / p.cutLen, (H - pad * 2) / p.cutWid);
    const rw = p.cutLen * sc, rh = p.cutWid * sc;
    const ox = (W - rw) / 2, oy = (H - rh) / 2;

    let svg = `<svg viewBox="0 0 ${W} ${H}" width="380" height="200" style="border:1px solid #cbd5e1;border-radius:6px;background:#f8fafc;" xmlns="http://www.w3.org/2000/svg">`;
    svg += `<rect x="${ox.toFixed(1)}" y="${oy.toFixed(1)}" width="${rw.toFixed(1)}" height="${rh.toFixed(1)}" fill="#fffbeb" stroke="#0f172a" stroke-width="1.4" />`;

    grooves.forEach(g => {
      svg += `<line x1="${(ox + g.x1 * sc).toFixed(1)}" y1="${(oy + g.y1 * sc).toFixed(1)}" x2="${(ox + g.x2 * sc).toFixed(1)}" y2="${(oy + g.y2 * sc).toFixed(1)}" stroke="#dc2626" stroke-width="2.6" stroke-dasharray="5 3" />`;
    });

    holes.forEach(h => {
      const cx = ox + h.x * sc;
      const cy = oy + h.y * sc;
      const r = Math.max(2.2, (h.dia / 2) * sc);
      const col = h.dia >= 30 ? '#0284c7' : (h.dia >= 8 ? '#d97706' : '#16a34a');
      svg += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="${col}" fill-opacity="0.25" stroke="${col}" stroke-width="1.2" />`;
    });

    svg += `<text x="${(ox + rw / 2).toFixed(1)}" y="${(oy - 7).toFixed(1)}" font-size="10" font-weight="700" fill="#0f172a" text-anchor="middle">X = ${p.cutLen} мм</text>`;
    svg += `<text x="${(ox - 7).toFixed(1)}" y="${(oy + rh / 2).toFixed(1)}" font-size="10" font-weight="700" fill="#0f172a" text-anchor="end" transform="rotate(-90 ${(ox - 7).toFixed(1)} ${(oy + rh / 2).toFixed(1)})">Y = ${p.cutWid} мм</text>`;
    svg += `</svg>`;
    return svg;
  };

  const blocks = machined.map((m, idx) => {
    const p = m.part;
    const summaryHoles = m.holes.slice(0, 14).map(h =>
      `<tr><td>${h.x}</td><td>${h.y}</td><td><strong>Ø${h.dia}</strong></td><td>${h.depth} мм</td><td>${escHtml(h.note)}</td></tr>`
    ).join('');
    const moreNote = m.holes.length > 14 ? `<tr><td colspan="5" style="color:#64748b;">... и още ${m.holes.length - 14} отвора през 32 мм (виж DXF файла за CNC)</td></tr>` : '';

    return `
      <div class="sheet-block" style="margin-bottom:14px;">
        <div class="sheet-hdr">
          <span>#${idx + 1} ${escHtml(p.cabName)} — ${escHtml(p.partName)} (×${p.qty} бр.)</span>
          <span>Размер: ${p.cutLen} × ${p.cutWid} × ${p.thickness} мм</span>
        </div>
        <div style="display:grid;grid-template-columns:390px 1fr;gap:10px;align-items:start;">
          <div>
            ${renderMachSvg(m)}
            ${m.grooves.map(g => `<div style="font-size:10px;color:#b91c1c;margin-top:4px;">━ ${escHtml(g.note)}</div>`).join('')}
          </div>
          <table>
            <thead><tr><th>X (мм)</th><th>Y (мм)</th><th>Диаметър</th><th>Дълбочина</th><th>Предназначение</th></tr></thead>
            <tbody>${summaryHoles || '<tr><td colspan="5">Само нут за гръб</td></tr>'}${moreNote}</tbody>
          </table>
        </div>
      </div>
    `;
  }).join('');

  const body = `
    <div class="hdr">
      <div>
        <div class="brand-pill">ДЕТАЙЛИ — ОТВОРИ (СИСТЕМА 32 ММ)</div>
        <h1>Карти за разпробиване и фрезоване</h1>
        <div>Проект: <strong>${escHtml(state.meta.projectName || 'Поръчка')}</strong> • Сглобка: ${state.settings.joinery === 'sides_on_bottom' ? 'Страници върху дъното' : 'Между страниците'}</div>
      </div>
      <div style="text-align:right;">
        <div>Дата: ${new Date().toLocaleDateString('bg-BG')}</div>
        <div>Детайли с обработки: <strong>${machined.length} вида</strong></div>
      </div>
    </div>
    ${blocks || '<p>Няма детайли с автоматични отвори.</p>'}
    <div class="footer"><span>FixCut Studio v4.0 — Система 32 мм (Blum стандарти)</span><span>Легенда: 🔵 Ø35 панти • 🟠 Ø8 сглобка • 🟢 Ø5 рафтоносачи • 🔴 Нут гръб</span></div>
  `;

  openPrintDocument(`Отвори Система 32 — ${state.meta.projectName || 'FixCut'}`, body);
}

/**
 * 5. PDF Заявка за материали и обков (готова поръчка към доставчици: JAF, Стилекс, Димат, Роси)
 */
export function exportMaterialsOrderPdf(nesting, pricing, state) {
  const boardRows = pricing.materialLines.map((ml, i) => {
    const g = nesting.groups.find(x => x.matId === ml.matId);
    return `<tr>
      <td>${i + 1}</td>
      <td><strong>${escHtml(ml.name)}</strong></td>
      <td class="num">${ml.thickness} мм</td>
      <td class="num">${g?.mat.sheetL || 2800} × ${g?.mat.sheetW || 2070} мм</td>
      <td class="num"><strong>${ml.sheets} листа</strong></td>
      <td class="num">${fmtEur(ml.unitPrice)}</td>
      <td class="num"><strong>${fmtEur(ml.total)}</strong></td>
    </tr>`;
  }).join('');

  const hwRows = (state.hardware || []).map((h, i) => `
    <tr>
      <td>${i + 1}</td>
      <td><strong>${escHtml(h.name)}</strong></td>
      <td class="num"><strong>${h.qty}</strong> ${escHtml(h.unit || 'бр.')}</td>
      <td class="num">${fmtEur(h.price)}</td>
      <td class="num"><strong>${fmtEur(num(h.qty) * num(h.price))}</strong></td>
    </tr>
  `).join('');

  const body = `
    <div class="hdr">
      <div>
        <div class="brand-pill">ЗАЯВКА ЗА МАТЕРИАЛИ • FIXCUT v4.0</div>
        <h1>Заявка към доставчици (Плочи, Кантове, Обков)</h1>
        <div>Поръчка: <strong>${escHtml(state.meta.projectName || 'Проект')}</strong> • Възложител: ${escHtml(state.meta.companyName || '—')}</div>
      </div>
      <div style="text-align:right;">
        <div>Дата: ${new Date().toLocaleDateString('bg-BG')}</div>
        <div>Общо плочи: <strong>${nesting.totalSheets} бр.</strong></div>
      </div>
    </div>

    <h2>1. Плоскости и плотове (за JAF / Стилекс / Димат / Салекс)</h2>
    <table>
      <thead><tr><th>№</th><th>Декор / Материал</th><th class="num">Дебелина</th><th class="num">Формат лист</th><th class="num">Количество</th><th class="num">Ед. цена (€)</th><th class="num">Сума (€)</th></tr></thead>
      <tbody>${boardRows || '<tr><td colspan="7">Няма плоскости</td></tr>'}</tbody>
    </table>

    <h2>2. ABS Кантове (включен +${state.settings.edgeWastePct}% технологичен резерв)</h2>
    <table>
      <thead><tr><th>Вид кант</th><th class="num">Нето метраж</th><th class="num">За поръчка (+резерв)</th><th class="num">Цена (€/м)</th><th class="num">Сума (€)</th></tr></thead>
      <tbody>
        <tr><td><strong>ABS Кант 0.8 мм</strong></td><td class="num">${pricing.edge08Net} м</td><td class="num"><strong>${pricing.edge08Lm} м</strong></td><td class="num">${fmtEur(state.settings.edge08Price)}</td><td class="num"><strong>${fmtEur(pricing.costEdge08)}</strong></td></tr>
        <tr><td><strong>ABS Кант 2.0 мм</strong></td><td class="num">${pricing.edge20Net} м</td><td class="num"><strong>${pricing.edge20Lm} м</strong></td><td class="num">${fmtEur(state.settings.edge20Price)}</td><td class="num"><strong>${fmtEur(pricing.costEdge20)}</strong></td></tr>
      </tbody>
    </table>

    <h2>3. Обков, механизми и крепежи</h2>
    <table>
      <thead><tr><th>№</th><th>Артикул</th><th class="num">Количество</th><th class="num">Ед. цена (€)</th><th class="num">Сума (€)</th></tr></thead>
      <tbody>${hwRows || '<tr><td colspan="5">Няма обков</td></tr>'}</tbody>
    </table>

    <div class="total-box">
      <div class="total-row"><span>Плоскости (${nesting.totalSheets} листа):</span><strong>${fmtEur(pricing.costBoards)}</strong></div>
      <div class="total-row"><span>Кантове (0.8 мм + 2.0 мм):</span><strong>${fmtEur(pricing.costEdging)}</strong></div>
      <div class="total-row"><span>Услуга разкрой:</span><strong>${fmtEur(pricing.costCutting)}</strong></div>
      <div class="total-row"><span>Обков и крепежи:</span><strong>${fmtEur(pricing.costHardware)}</strong></div>
      <div class="total-grand"><span>ОБЩО МАТЕРИАЛИ И ОБКОВ (СЕБЕСТОЙНОСТ):</span><span>${fmtEur(pricing.costBoards + pricing.costEdging + pricing.costCutting + pricing.costHardware)}</span></div>
    </div>
  `;

  openPrintDocument(`Заявка материали — ${state.meta.projectName || 'FixCut'}`, body);
}

/**
 * 6. Отделен PDF разкрой САМО за един конкретен материал / цвят (напр. „Врати Хол“, „Врати Коридор“, „Корпус“)
 */
export function exportSingleMaterialPdf(group, allParts, state) {
  const mat = group.mat;
  const matParts = allParts.filter(p => p.matId === mat.id);
  const roomsUsed = [...new Set(matParts.map(p => p.roomName).filter(Boolean))];
  const e08Total = matParts.reduce((a, p) => a + num(p.edge08Lm, 0), 0);
  const e20Total = matParts.reduce((a, p) => a + num(p.edge20Lm, 0), 0);
  const totalPcs = matParts.reduce((a, p) => a + num(p.qty, 0), 0);

  const rows = matParts.map((p, i) => `
    <tr>
      <td>${i + 1}</td>
      <td>${escHtml(p.roomName || '—')}</td>
      <td>${escHtml(p.cabName)}</td>
      <td><strong>${escHtml(p.partName)}</strong></td>
      <td class="num"><strong>${p.cutLen} × ${p.cutWid} мм</strong></td>
      <td class="num">${p.finLen} × ${p.finWid}</td>
      <td class="num"><strong>${p.qty}</strong></td>
      <td>${formatEdgeCode(p.edge)}</td>
      <td class="num">${p.edge08Lm > 0 ? p.edge08Lm.toFixed(2) + ' м' : '—'}</td>
      <td class="num">${p.edge20Lm > 0 ? p.edge20Lm.toFixed(2) + ' м' : '—'}</td>
    </tr>
  `).join('');

  const sheetBlocks = group.sheets.map(sh => `
    <div class="sheet-block">
      <div class="sheet-hdr">
        <span>${escHtml(mat.name)} (${mat.thickness} мм) — Лист № ${sh.index} / ${group.sheetCount} (${sh.sheetL}×${sh.sheetW} мм)</span>
        <span>Използваемост: ${sh.utilPct}% • Фира: ${sh.wastePct}% • Ряз: ${sh.kerf} мм • Обрязване: ${sh.trim} мм</span>
      </div>
      ${renderSheetSvg(sh, mat, { widthPx: 820, heightPx: 330, printMode: true })}
    </div>
  `).join('');

  const offcutRows = (group.offcuts || []).map((o, i) => `
    <tr><td>${i + 1}</td><td class="num">Лист № ${o.sheetIndex}</td><td class="num"><strong>${o.w} × ${o.h} мм</strong></td><td class="num">${o.areaM2} м²</td></tr>
  `).join('');

  const body = `
    <div class="hdr">
      <div>
        <div class="brand-pill">РАЗКРОЙ ПО МАТЕРИАЛ • FIXCUT v4.0</div>
        <h1><span style="display:inline-block;width:16px;height:16px;border-radius:4px;background:${mat.color};border:1px solid #334155;vertical-align:middle;margin-right:6px;"></span>${escHtml(mat.name)} (${mat.thickness} мм)</h1>
        <div style="font-size:12.5px;margin-top:3px;">
          Предназначение: <strong>${escHtml(mat.roleNote || 'По спецификация')}</strong>
          ${roomsUsed.length ? ` • Помещения: <strong>${escHtml(roomsUsed.join(', '))}</strong>` : ''}
        </div>
        <div style="font-size:11px;color:#475569;margin-top:2px;">Проект: ${escHtml(state.meta.projectName || 'Проект')} • Оферта № ${escHtml(state.meta.offerNumber || '—')}</div>
      </div>
      <div style="text-align:right;">
        <div>Дата: ${new Date().toLocaleDateString('bg-BG')}</div>
        <div>Нужни плочи: <strong>${group.sheetCount} листа</strong> (${mat.sheetL}×${mat.sheetW} мм)</div>
        <div>Използваемост: <strong>${group.avgUtilPct}%</strong> • Детайли: <strong>${totalPcs} бр.</strong></div>
        <div>Кант 0.8 мм: <strong>${e08Total.toFixed(2)} м</strong> • 2 мм: <strong>${e20Total.toFixed(2)} м</strong></div>
      </div>
    </div>

    <h2>1. Списък детайли за рязане — ${escHtml(mat.name)}${mat.roleNote ? ` (${escHtml(mat.roleNote)})` : ''}</h2>
    <table>
      <thead>
        <tr><th>№</th><th>Стая</th><th>Модул</th><th>Детайл</th><th class="num">Разкрой (мм)</th><th class="num">Готов (мм)</th><th class="num">Бр.</th><th>Кант (Д1/Д2/Ш1/Ш2)</th><th class="num">0.8 мм</th><th class="num">2 мм</th></tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>

    <h2>2. Карти за гилотинен разкрой (${group.sheetCount} листа • Фладер: ${mat.hasGrain ? 'ЗАКЛЮЧЕН' : 'Свободен'})</h2>
    ${sheetBlocks}

    ${group.offcuts?.length ? `
      <h2>3. Годни остатъци от ${escHtml(mat.name)}</h2>
      <table>
        <thead><tr><th>№</th><th class="num">От лист</th><th class="num">Размер</th><th class="num">Площ</th></tr></thead>
        <tbody>${offcutRows}</tbody>
      </table>
    ` : ''}

    <div class="footer">
      <span>FixCut Studio v4.0 — ${escHtml(mat.name)} (${escHtml(mat.roleNote || '')})</span>
      <span>Плочи: ${group.sheetCount} бр. | Кант 0.8мм: ${e08Total.toFixed(2)}м | Кант 2мм: ${e20Total.toFixed(2)}м</span>
    </div>
  `;

  const titleLabel = `${mat.name}${mat.roleNote ? ' — ' + mat.roleNote : ''}`;
  openPrintDocument(`Разкрой ${titleLabel}`, body);
}
