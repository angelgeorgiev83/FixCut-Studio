/**
 * FixCut Studio v4.0 — Договор, Анекс и Приемо-предавателен протокол (1:1 с FixBuild v4.8.6)
 * Режими: „Мебели и монтаж“ (по подразбиране) и „СМР (ремонти)“ (дословен текст).
 * Печат / PDF A4 в 1 екземпляр („ЕЛЕКТРОНЕН ЕКЗЕМПЛЯР“) или 2 екземпляра (Възложител / Изпълнител).
 */

import { fmtEur, escHtml, num, round2 } from '../core/store.js';

export const MATERIALS_CLAUSES = {
  opt1: 'Изпълнителят осигурява и доставя описаните в Офертата материали, а финалните облицовъчни и санитарни изделия (плочки, санитария, врати, ламинат) се осигуряват от Възложителя.',
  opt2: 'Всички материали, включени в Офертата (Приложение №1), се осигуряват и доставят от Изпълнителя.',
  opt3: 'Всички строителни и довършителни материали се осигуряват и доставят на обекта от Възложителя.'
};

export function formatBgDate(isoDate) {
  if (!isoDate) return new Date().toLocaleDateString('bg-BG');
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(isoDate));
  if (!m) return String(isoDate);
  return `${m[3]}.${m[2]}.${m[1]}`;
}

export function getPaymentStages(legal, totalEur) {
  const plan = legal.paymentPlan || 'plan1';
  let defs;
  if (plan === 'plan2') {
    defs = [
      { label: 'Етап 1 — Аванс и материали', pct: 50 },
      { label: 'Етап 2 — Междинно плащане', pct: 40 },
      { label: 'Етап 3 — Финално при приемане', pct: 10 }
    ];
  } else if (plan === 'custom') {
    const cs = Array.isArray(legal.customStages) && legal.customStages.length
      ? legal.customStages
      : [
          { label: 'Аванс при подписване', pct: 40 },
          { label: 'Междинно плащане', pct: 40 },
          { label: 'Финално при приемане', pct: 20 }
        ];
    defs = cs.map((st, idx) => ({
      label: `Етап ${idx + 1} — ${st.label || 'Плащане'}`,
      pct: Math.max(0, num(st.pct, 0))
    }));
  } else {
    defs = [
      { label: 'Етап 1 — Аванс при подписване', pct: 30 },
      { label: 'Етап 2 — Междинно 1', pct: 30 },
      { label: 'Етап 3 — Междинно 2', pct: 30 },
      { label: 'Етап 4 — Финално при приемане', pct: 10 }
    ];
  }

  let running = 0;
  return defs.map((d, idx) => {
    const isLast = idx === defs.length - 1;
    const pctSum = defs.reduce((a, x) => a + x.pct, 0);
    const amount = isLast && Math.abs(pctSum - 100) < 0.01
      ? round2(Math.max(0, totalEur - running))
      : round2(totalEur * (d.pct / 100));
    running = round2(running + amount);
    return { label: d.label, pct: d.pct, amount };
  });
}

function commonFields(state) {
  const comp = state.company || {};
  const meta = state.meta || {};
  const legal = state.legal || {};
  return {
    city: comp.city || 'гр. Пловдив',
    compName: comp.name || meta.companyName || 'ФИКСБИЛД ГРУП ЕООД',
    compEik: comp.eik || '________________________',
    compManager: comp.manager || 'Ангел Георгиев',
    compPhone: comp.phone || '0886 321 665',
    compEmail: comp.email || '',
    clientName: meta.clientName || '________________________',
    clientEgn: meta.clientEgn || '________________________',
    clientPhone: meta.clientPhone || '________________________',
    siteAddress: meta.siteAddress || '________________________________________',
    offerNumber: meta.offerNumber || 'FC-001',
    offerDate: formatBgDate(meta.offerDate),
    contractDate: formatBgDate(legal.contractDate),
    vatLabel: state.settings?.vatEnabled ? 'с включен ДДС' : 'без ДДС',
    warrantyMonths: Math.max(1, Math.floor(num(legal.warrantyMonths, 24))),
    durationDays: Math.max(1, Math.floor(num(legal.durationDays, 15))),
    durationUnit: legal.durationUnit || 'работни дни',
    isSmr: legal.mode === 'smr'
  };
}

/**
 * А. ДОГОВОР (Режим Мебели и монтаж / Режим СМР — дословен текст от FixBuild v4.8.6)
 */
export function buildContractHtml(state, pricing, copyBadge = '') {
  const f = commonFields(state);
  const legal = state.legal || {};
  const stages = getPaymentStages(legal, pricing.clientTotal);
  const matText = MATERIALS_CLAUSES[legal.materialsClause] || MATERIALS_CLAUSES.opt2;
  const extraClauses = (legal.extraClauses || '').trim();

  const title = f.isSmr
    ? 'ДОГОВОР ЗА ИЗВЪРШВАНЕ НА СМР'
    : 'ДОГОВОР ЗА ИЗРАБОТКА И МОНТАЖ НА МЕБЕЛИ';
  const subtitle = f.isSmr
    ? `Вътрешни и довършителни ремонтни дейности • по Оферта № ${escHtml(f.offerNumber)}`
    : `Изработка, доставка и монтаж на корпусна мебел по проект • по Оферта № ${escHtml(f.offerNumber)}`;

  const ch1Text = f.isSmr
    ? `ВЪЗЛОЖИТЕЛЯТ възлага, а ИЗПЪЛНИТЕЛЯТ приема да извърши строително-монтажни и довършителни ремонтни дейности (СМР) в обект, находящ се на адрес: <strong>${escHtml(f.siteAddress)}</strong>, подробно описани по видове, количества и единични цени в одобрената Оферта № <strong>${escHtml(f.offerNumber)}</strong>, която е неразделна част от настоящия договор (Приложение №1).`
    : `ВЪЗЛОЖИТЕЛЯТ възлага, а ИЗПЪЛНИТЕЛЯТ приема да изработи, достави и монтира мебели по индивидуален проект в обект, находящ се на адрес: <strong>${escHtml(f.siteAddress)}</strong>, подробно описани по модули, размери, материали и цени в одобрената Оферта № <strong>${escHtml(f.offerNumber)}</strong>, която е неразделна част от настоящия договор (Приложение №1).`;

  const ch4Subject = f.isSmr ? 'договорените СМР' : 'договорената изработка и монтаж на мебелите';
  const ch6Subject = f.isSmr ? 'строително-ремонтни дейности' : 'мебелни и монтажни дейности';
  const ch6During = f.isSmr ? 'в хода на ремонта' : 'в хода на изработката и монтажа';
  const ch7Period = f.isSmr ? 'за периода на ремонта' : 'за периода на доставката и монтажа';
  const ch8Subject = f.isSmr ? 'извършените СМР' : 'изработените и монтирани мебели';

  const discPart = pricing.discountAmount > 0
    ? `, отстъпка (${pricing.discountPct}%): <strong>-${fmtEur(pricing.discountAmount)}</strong>`
    : '';

  const stageRows = stages.map(st => `
    <tr>
      <td>${escHtml(st.label)}</td>
      <td class="num"><strong>${st.pct}%</strong></td>
      <td class="num"><strong>${fmtEur(st.amount)}</strong></td>
    </tr>
  `).join('');

  return `
    <div class="legal-doc">
      ${copyBadge ? `<div class="copy-badge">${escHtml(copyBadge)}</div>` : ''}
      <div class="doc-title-block">
        <h1>${title}</h1>
        <div class="doc-subtitle">${subtitle}</div>
      </div>

      <p class="clause">Днес, <strong>${escHtml(f.contractDate)} г.</strong>, в <strong>${escHtml(f.city)}</strong>, между:</p>
      <p class="clause"><strong>1. ${escHtml(f.clientName)}</strong>, ЕГН/ЛК: ${escHtml(f.clientEgn)}, тел.: ${escHtml(f.clientPhone)}, наричан по-долу <strong>ВЪЗЛОЖИТЕЛ</strong>, от една страна, и</p>
      <p class="clause"><strong>2. ${escHtml(f.compName)}</strong>, ЕИК: ${escHtml(f.compEik)}, представлявано от ${escHtml(f.compManager)}, ${escHtml(f.city)}, тел.: ${escHtml(f.compPhone)}, наричано по-долу <strong>ИЗПЪЛНИТЕЛ</strong>, от друга страна, се сключи настоящият договор за следното:</p>

      <div class="sec-block">
        <h2>I. Предмет на договора</h2>
        <p class="clause"><strong>Чл. 1.</strong> ${ch1Text}</p>
      </div>

      <div class="sec-block">
        <h2>II. Цена и схема на плащане</h2>
        <p class="clause"><strong>Чл. 2.</strong> Общата договорена стойност на дейностите по Приложение №1 възлиза на <strong>${fmtEur(pricing.clientTotal)}</strong> (${f.vatLabel}), от които Труд: <strong>${fmtEur(pricing.clientLabor)}</strong>, Материали: <strong>${fmtEur(pricing.clientMaterials)}</strong>${discPart}.</p>
        <p class="clause"><strong>Чл. 3.</strong> Заплащането на сумата се извършва поетапно по избраната от страните схема:</p>
        <table class="legal-table">
          <thead>
            <tr><th>Етап на плащане</th><th class="num">Дял (%)</th><th class="num">Сума (€)</th></tr>
          </thead>
          <tbody>${stageRows}</tbody>
        </table>
      </div>

      <div class="sec-block">
        <h2>III. Срок за изпълнение и материали</h2>
        <p class="clause"><strong>Чл. 4.</strong> Срокът за изпълнение на ${ch4Subject} е <strong>${f.durationDays} ${escHtml(f.durationUnit)}</strong>, считано от датата на получаване на авансовото плащане по Етап 1 и осигуряване на свободен достъп до обекта. Срокът се удължава автоматично при забавяне на доставки от страна на Възложителя, при възлагане на допълнителни дейности, при възпрепятстване от други изпълнители/бригади на обекта, както и при внезапна временна неработоспособност (заболяване или злополука) на Изпълнителя след незабавно уведомяване на Възложителя.</p>
        <p class="clause"><strong>Чл. 5.</strong> ${escHtml(matText)}</p>
      </div>

      <div class="sec-block">
        <h2>IV. Допълнителни дейности, приемане, гаранция и прекратяване</h2>
        <p class="clause"><strong>Чл. 6.</strong> Всички допълнителни или скрити ${ch6Subject}, които не са включени в Оферта № <strong>${escHtml(f.offerNumber)}</strong> и възникнат ${ch6During}, се уточняват предварително между страните — включително писмено по имейл, SMS или Viber — и се оформят с Анекс към договора / заплащат се отделно по актуалния ценоразпис на Изпълнителя.</p>
        <p class="clause"><strong>Чл. 7.</strong> ВЪЗЛОЖИТЕЛЯТ се задължава да осигури свободен достъп до обекта (вкл. ключове с отбелязване), електрическо захранване и вода ${ch7Period}, както и своевременно да приема завършените етапи с приемо-предавателен протокол. Ако в 5-дневен срок от поканата за приемане Възложителят не се яви или неоснователно откаже да подпише протокол, работата се счита за приета и съответното плащане е дължимо.</p>
        <p class="clause"><strong>Чл. 8.</strong> ИЗПЪЛНИТЕЛЯТ предоставя гаранция за качеството на ${ch8Subject} за срок от <strong>${f.warrantyMonths} месеца</strong> от датата на окончателното предаване на обекта. Гаранцията не покрива механични повреди, наводнения от трети лица, слягане/пукнатини от конструкцията на сградата и дефекти в материали, доставени от Възложителя. При откриване на недостатък Възложителят уведомява Изпълнителя писмено (вкл. по имейл/Viber) в 7-дневен срок и му осигурява достъп и разумен срок за отстраняване.</p>
        <p class="clause"><strong>Чл. 9.</strong> При прекратяване на договора от Възложителя без вина на Изпълнителя, Възложителят заплаща всички извършени до момента дейности и доставени/поръчани материали, като платените до момента суми не подлежат на връщане. При обективна невъзможност (вкл. продължително заболяване или злополука) страните могат да прекратят договора по взаимно съгласие, като се разплаща само реално извършеното и приетото до момента.</p>
        ${extraClauses ? `<p class="clause"><strong>Чл. 10. Допълнителни уговорки:</strong> ${escHtml(extraClauses)}</p>` : ''}
      </div>

      <div class="sig-block">
        <p class="clause" style="margin-top:12px;">Настоящият договор се състави и подписа в два еднообразни екземпляра — по един за всяка от страните, неразделна част от който е Оферта № <strong>${escHtml(f.offerNumber)}</strong>.</p>
        <div class="sig-grid">
          <div>
            <div class="sig-role">ЗА ВЪЗЛОЖИТЕЛЯ:</div>
            <div class="sig-name">${escHtml(f.clientName)}</div>
            <div class="sig-line">Подпис: _______________________</div>
          </div>
          <div>
            <div class="sig-role">ЗА ИЗПЪЛНИТЕЛЯ:</div>
            <div class="sig-name">${escHtml(f.compName)} — ${escHtml(f.compManager)}</div>
            <div class="sig-line">Подпис и печат: _______________________</div>
          </div>
        </div>
      </div>
    </div>
  `;
}

/**
 * Б. АНЕКС № {num} КЪМ ДОГОВОР
 */
export function buildAnnexHtml(state, pricing, copyBadge = '') {
  const f = commonFields(state);
  const annex = state.legal?.annex || {};
  const aNum = Math.max(1, Math.floor(num(annex.number, 1)));
  const aDate = formatBgDate(annex.date);
  const extraDays = Math.max(0, Math.floor(num(annex.extraDays, 0)));
  const payTerms = annex.paymentTerms || '100% при завършване на допълнителните дейности';
  const aCalc = pricing.annex || { items: [], laborTotal: 0, materialTotal: 0, totalNet: 0, vat: 0, grandTotal: 0 };

  const kindLbl = (k) => k === 'material' ? 'Материал / обков' : (k === 'custom' ? 'Допълнителна позиция' : 'Труд / монтаж');

  const rows = aCalc.items.map((it, idx) => `
    <tr>
      <td>${idx + 1}</td>
      <td><strong>${escHtml(it.name || 'Допълнителна дейност')}</strong></td>
      <td>${kindLbl(it.kind)}</td>
      <td class="num">${it.qty} ${escHtml(it.unit || 'бр.')}</td>
      <td class="num">${fmtEur(it.effPrice)}</td>
      <td class="num"><strong>${fmtEur(it.lineTotal)}</strong></td>
    </tr>
  `).join('');

  return `
    <div class="legal-doc">
      ${copyBadge ? `<div class="copy-badge">${escHtml(copyBadge)}</div>` : ''}
      <div class="doc-title-block">
        <h1>АНЕКС № ${aNum} КЪМ ДОГОВОР</h1>
        <div class="doc-subtitle">от ${escHtml(f.contractDate)} г. • по Оферта № ${escHtml(f.offerNumber)}</div>
      </div>

      <p class="clause">Днес, <strong>${escHtml(aDate)} г.</strong>, в <strong>${escHtml(f.city)}</strong>, между:</p>
      <p class="clause"><strong>ВЪЗЛОЖИТЕЛ:</strong> ${escHtml(f.clientName)}, ЕГН/ЛК: ${escHtml(f.clientEgn)}, тел.: ${escHtml(f.clientPhone)}, обект: <strong>${escHtml(f.siteAddress)}</strong></p>
      <p class="clause"><strong>ИЗПЪЛНИТЕЛ:</strong> ${escHtml(f.compName)}, ЕИК: ${escHtml(f.compEik)}, представлявано от ${escHtml(f.compManager)}, тел.: ${escHtml(f.compPhone)}</p>
      <p class="clause">се договориха към основния договор от <strong>${escHtml(f.contractDate)} г.</strong> да бъдат добавени следните допълнителни дейности и/или материали:</p>

      <table class="legal-table">
        <thead>
          <tr><th>№</th><th>Описание на допълнителна дейност / материал</th><th>Тип</th><th class="num">Кол.</th><th class="num">Ед. цена (€)</th><th class="num">Сума (€)</th></tr>
        </thead>
        <tbody>
          ${rows || '<tr><td colspan="6" style="text-align:center;color:#64748b;">Няма добавени редове в анекса.</td></tr>'}
        </tbody>
      </table>

      <div class="summary-box">
        <div class="sum-row"><span>Допълнителен труд / монтаж:</span><strong>${fmtEur(aCalc.laborTotal)}</strong></div>
        <div class="sum-row"><span>Допълнителни материали / обков:</span><strong>${fmtEur(aCalc.materialTotal)}</strong></div>
        ${state.settings?.vatEnabled ? `<div class="sum-row"><span>ДДС (20%):</span><strong>${fmtEur(aCalc.vat)}</strong></div>` : ''}
        <div class="sum-grand"><span>ОБЩА СУМА ПО АНЕКС № ${aNum} (${f.vatLabel}):</span><span>${fmtEur(aCalc.grandTotal)}</span></div>
      </div>

      <p class="clause"><strong>Удължаване на срока:</strong> Срокът за изпълнение по основния договор се удължава с <strong>${extraDays} работни дни</strong>.</p>
      <p class="clause"><strong>Начин на плащане:</strong> ${escHtml(payTerms)}.</p>
      <p class="clause"><strong>Всички останали клаузи по основния договор остават непроменени.</strong></p>

      <div class="sig-block">
        <div class="sig-grid">
          <div>
            <div class="sig-role">ЗА ВЪЗЛОЖИТЕЛЯ:</div>
            <div class="sig-name">${escHtml(f.clientName)}</div>
            <div class="sig-line">Подпис: _______________________</div>
          </div>
          <div>
            <div class="sig-role">ЗА ИЗПЪЛНИТЕЛЯ:</div>
            <div class="sig-name">${escHtml(f.compName)} — ${escHtml(f.compManager)}</div>
            <div class="sig-line">Подпис и печат: _______________________</div>
          </div>
        </div>
      </div>
    </div>
  `;
}

/**
 * В. ПРИЕМО-ПРЕДАВАТЕЛЕН ПРОТОКОЛ
 */
export function buildProtocolHtml(state, pricing, copyBadge = '') {
  const f = commonFields(state);
  const proto = state.legal?.protocol || {};
  const pDate = formatBgDate(proto.date);
  const aCalc = pricing.annex || { grandTotal: 0, items: [] };
  const grandCombined = round2(pricing.clientTotal + (aCalc.items.length ? aCalc.grandTotal : 0));

  const cabRows = state.cabinets.map((c, idx) => {
    const q = Math.max(1, Math.floor(num(c.cabQty, 1)));
    return `
      <tr>
        <td>${idx + 1}</td>
        <td><strong>${escHtml(c.name)}</strong></td>
        <td class="num">${c.width} × ${c.height} × ${c.depth} мм</td>
        <td class="num">${q} бр.</td>
        <td>Изпълнено и монтирано</td>
      </tr>
    `;
  }).join('');

  return `
    <div class="legal-doc">
      ${copyBadge ? `<div class="copy-badge">${escHtml(copyBadge)}</div>` : ''}
      <div class="doc-title-block">
        <h1>ПРИЕМО-ПРЕДАВАТЕЛЕН ПРОТОКОЛ</h1>
        <div class="doc-subtitle">за окончателно приемане на извършени дейности • по Оферта № ${escHtml(f.offerNumber)}</div>
      </div>

      <p class="clause">Днес, <strong>${escHtml(pDate)} г.</strong>, в <strong>${escHtml(f.city)}</strong>, на обект с адрес: <strong>${escHtml(f.siteAddress)}</strong>, долуподписаните:</p>
      <p class="clause"><strong>ВЪЗЛОЖИТЕЛ:</strong> ${escHtml(f.clientName)}, ЕГН/ЛК: ${escHtml(f.clientEgn)}, тел.: ${escHtml(f.clientPhone)}</p>
      <p class="clause"><strong>ИЗПЪЛНИТЕЛ:</strong> ${escHtml(f.compName)}, ЕИК: ${escHtml(f.compEik)}, представлявано от ${escHtml(f.compManager)}, тел.: ${escHtml(f.compPhone)}</p>

      <h2>Изпълнени модули / дейности по проекта</h2>
      <table class="legal-table">
        <thead>
          <tr><th>№</th><th>Модул / Дейност</th><th class="num">Габарити</th><th class="num">Кол.</th><th>Статус</th></tr>
        </thead>
        <tbody>
          ${cabRows || `<tr><td>1</td><td colspan="3">Изпълнени дейности съгласно Оферта № ${escHtml(f.offerNumber)}</td><td>Изпълнено</td></tr>`}
          ${aCalc.items.length ? `<tr><td>+</td><td colspan="2"><strong>Допълнителни дейности по Анекс № ${num(state.legal?.annex?.number, 1)}</strong></td><td class="num">${aCalc.items.length} поз.</td><td>${fmtEur(aCalc.grandTotal)}</td></tr>` : ''}
        </tbody>
      </table>

      <div class="sec-block">
        <h2>Констатации на страните</h2>
        <p class="clause"><strong>1.</strong> Изпълнителят предаде, а Възложителят огледа и <strong>ПРИЕМА ИЗЦЯЛО И БЕЗ ЗАБЕЛЕЖКИ</strong> извършените дейности по обем, вид и качество съгласно Оферта № <strong>${escHtml(f.offerNumber)}</strong>.</p>
        <p class="clause"><strong>2.</strong> Окончателната стойност на приетите дейности възлиза на <strong>${fmtEur(grandCombined)}</strong> (${f.vatLabel}), като страните потвърждават, че финансовите им взаимоотношения са напълно уредени съгласно договора.</p>
        <p class="clause"><strong>3.</strong> От датата на подписване на настоящия протокол (<strong>${escHtml(pDate)} г.</strong>) започва да тече договореният гаранционен срок от <strong>${f.warrantyMonths} месеца</strong>.</p>
      </div>

      <div class="sec-block">
        <h2>Забележки на страните (ако има)</h2>
        ${proto.notes ? `<p class="clause">${escHtml(proto.notes)}</p>` : `
          <div class="hand-line"></div>
          <div class="hand-line"></div>
          <div class="hand-line"></div>
        `}
      </div>

      <div class="sig-block">
        <div class="sig-grid">
          <div>
            <div class="sig-role">ПРИЕЛ (ВЪЗЛОЖИТЕЛ):</div>
            <div class="sig-name">${escHtml(f.clientName)}</div>
            <div class="sig-line">Подпис: _______________________</div>
          </div>
          <div>
            <div class="sig-role">ПРЕДАЛ (ИЗПЪЛНИТЕЛ):</div>
            <div class="sig-name">${escHtml(f.compName)} — ${escHtml(f.compManager)}</div>
            <div class="sig-line">Подпис и печат: _______________________</div>
          </div>
        </div>
      </div>
    </div>
  `;
}

/**
 * Печат / PDF (A4) в 1 екземпляр („ЕЛЕКТРОНЕН ЕКЗЕМПЛЯР“) или 2 екземпляра (Възложител + Изпълнител)
 */
export function printLegalDocument(docType, copies, state, pricing) {
  const builder = docType === 'annex'
    ? buildAnnexHtml
    : (docType === 'protocol' ? buildProtocolHtml : buildContractHtml);

  const titleMap = {
    contract: `Договор — ${state.meta?.offerNumber || 'FixCut'}`,
    annex: `Анекс №${state.legal?.annex?.number || 1} — ${state.meta?.offerNumber || 'FixCut'}`,
    protocol: `Приемо-предавателен протокол — ${state.meta?.offerNumber || 'FixCut'}`
  };

  let bodyHtml = '';
  if (copies === 2) {
    bodyHtml =
      builder(state, pricing, 'ЕКЗЕМПЛЯР № 1 — ЗА ВЪЗЛОЖИТЕЛЯ') +
      '<div class="copy-break"></div>' +
      builder(state, pricing, 'ЕКЗЕМПЛЯР № 2 — ЗА ИЗПЪЛНИТЕЛЯ');
  } else {
    bodyHtml = builder(state, pricing, 'ЕЛЕКТРОНЕН ЕКЗЕМПЛЯР');
  }

  const fullHtml = `<!DOCTYPE html>
<html lang="bg">
<head>
<meta charset="UTF-8" />
<title>${escHtml(titleMap[docType] || 'Документ')}</title>
<style>
  @page { size: A4; margin: 14mm 15mm; }
  * { box-sizing: border-box; }
  body { font-family: "Segoe UI", Roboto, Arial, sans-serif; color: #0f172a; background: #fff; margin: 0; font-size: 11.2px; line-height: 1.48; }
  .legal-doc { position: relative; }
  .copy-badge { display: inline-block; float: right; border: 1.5px solid #0f172a; padding: 3px 9px; font-size: 9.5px; font-weight: 800; letter-spacing: 0.04em; border-radius: 4px; background: #f8fafc; }
  .doc-title-block { clear: both; text-align: center; border-bottom: 2px solid #0f172a; padding: 8px 0 9px 0; margin-bottom: 12px; }
  h1 { margin: 0 0 3px 0; font-size: 16.5px; letter-spacing: 0.03em; }
  .doc-subtitle { font-size: 11px; color: #475569; font-weight: 600; }
  h2 { font-size: 12px; margin: 11px 0 5px 0; text-transform: uppercase; letter-spacing: 0.02em; border-bottom: 1px solid #cbd5e1; padding-bottom: 2px; color: #1e293b; }
  .sec-block { break-inside: avoid; page-break-inside: avoid; }
  .clause { margin: 4.5px 0; text-align: justify; break-inside: avoid; page-break-inside: avoid; }
  .legal-table { width: 100%; border-collapse: collapse; margin: 7px 0 10px 0; font-size: 10.8px; break-inside: avoid; page-break-inside: avoid; }
  .legal-table th, .legal-table td { border: 1px solid #cbd5e1; padding: 5px 7px; text-align: left; }
  .legal-table th { background: #f1f5f9; font-weight: 700; font-size: 10px; text-transform: uppercase; }
  .legal-table .num { text-align: right; white-space: nowrap; }
  .summary-box { border: 1.5px solid #0f172a; border-radius: 6px; padding: 9px 11px; margin: 10px 0; background: #f8fafc; break-inside: avoid; }
  .sum-row { display: flex; justify-content: space-between; margin: 3px 0; }
  .sum-grand { display: flex; justify-content: space-between; border-top: 1.5px solid #0f172a; padding-top: 6px; margin-top: 6px; font-size: 13px; font-weight: 800; }
  .hand-line { border-bottom: 1px dotted #64748b; height: 22px; margin: 2px 0; }
  .sig-block { margin-top: 16px; break-inside: avoid; page-break-inside: avoid; }
  .sig-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 28px; margin-top: 16px; }
  .sig-role { font-weight: 800; font-size: 10.5px; text-transform: uppercase; color: #334155; }
  .sig-name { margin: 4px 0 22px 0; font-size: 11px; }
  .sig-line { font-size: 11px; }
  .copy-break { page-break-before: always; break-before: page; }
</style>
</head>
<body>${bodyHtml}</body>
</html>`;

  const win = window.open('', '_blank', 'width=940,height=780');
  if (!win) {
    const iframe = document.createElement('iframe');
    iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
    document.body.appendChild(iframe);
    const doc = iframe.contentWindow.document;
    doc.open(); doc.write(fullHtml); doc.close();
    setTimeout(() => {
      iframe.contentWindow.focus();
      iframe.contentWindow.print();
      setTimeout(() => iframe.remove(), 2000);
    }, 300);
    return;
  }
  win.document.open();
  win.document.write(fullHtml);
  win.document.close();
  setTimeout(() => { win.focus(); win.print(); }, 350);
}
