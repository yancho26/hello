/* Досие на пациент. При дете: обзор, имунизации, прегледи, растеж, развитие.
 * При възрастен: разделите от adult-patient.js. Общи са прегледите и напомнянията. */

import { api } from '../api.js';
import { state } from '../app.js';
import {
  badge, card, confirmDialog, coverageRing, decimalFields, dossierNav, empty, field, h, icon, initials, input, modal, mount,
  numberInput, segmented, select, statusBadge, table, toast,
} from '../ui/components.js';
import { rememberPatient } from '../ui/palette.js';
import { whoChart } from '../ui/who-chart.js';
import { ageInMonthsExact, formatAge, formatDate, formatDateShort, relativeDays, today } from '../shared/dates.js';
import { CORRECT_UNTIL_MONTHS, growthAge, isPreterm, percentileText, zText } from '../shared/growth.js';
import { CHART_KINDS, KIND_ORDER, RANGES, autoRange, chartPoints, kindCovers } from '../shared/who-charts.js';
import { chartsWithData } from '../shared/pdf/growth-report.js';
import { busy, downloadGrowthPdf } from './pdf-export.js';
import { ACTIONABLE } from '../shared/schedule.js';
import { OPT_IN_GROUPS } from '../shared/calendar.js';
import { openPatientForm } from './patients.js';
import { visitDialog } from './visit-dialog.js';
import { historyDialog } from './history-dialog.js';
import { printImmunisationCard } from './print.js';
import { developmentTab } from './development.js';
import { planRow } from './plan-row.js';
import { ADULT_VIEWS, adultHeaderAlerts, adultTabCount, adultTabs } from './adult-patient.js';
import { nutritionTab } from './nutrition-view.js';
import { infantFeedingTab } from './infant-feeding-view.js';
import { childNutritionTab } from './child-nutrition-view.js';
import { dosingTab } from './dosing.js';
import { printAdultSummary, printMedList } from './adult-print.js';
import { assistantOverviewCard, assistantTab } from './assistant-panel.js';

let activeTab = 'overview';
let activeFor = null;

const TABS = [
  { id: 'overview', label: 'Обзор' },
  { id: 'assistant', label: 'Асистент' },
  { id: 'vaccines', label: 'Имунизации' },
  { id: 'checkups', label: 'Профилактични прегледи' },
  { id: 'growth', label: 'Растеж' },
  { id: 'development', label: 'Развитие' },
  { id: 'visits', label: 'Прегледи' },
  { id: 'dosing', label: 'Дозировки' },
  { id: 'reminders', label: 'Напомняния' },
];

export async function renderPatient(host, id, params = new URLSearchParams()) {
  // В практиката за СИМП досието е друго — прегледи, направления, протоколи, график.
  if (state.kind === 'simp') {
    const { renderSimpPatient } = await import('./simp-patient.js');
    await renderSimpPatient(host, id, params);
    return;
  }
  const data = await api.patient(id);
  const p = data.patient;
  rememberPatient(state.kind, p);
  const reload = () => renderPatient(host, id);
  // Всяко досие се отваря на обзора; презареждането на същото запазва раздела.
  if (activeFor !== id) { activeTab = 'overview'; activeFor = id; }
  // Отваряне направо на раздел — например от списъка на асистента.
  if (params.get('tab')) {
    activeTab = params.get('tab');
    history.replaceState(null, '', '#/patient/' + id);
  }

  const isAdult = !!data.isAdult;
  const actionable = data.plan.filter(e => ACTIONABLE.has(e.status));
  const vaccines = data.plan.filter(e => e.group === 'vaccine');
  const checkups = data.plan.filter(e => e.group === 'checkup' || e.group === 'screening');

  const ctx = {
    p, data, reload, actionable, vaccines, checkups, isAdult, a: data.adult,
    openTab: (tab) => { activeTab = tab; renderTab(); },
    addVisit: (type) => addVisitDialog(ctx, type),
  };
  // Хранене: до 1 г. — планът за кърмачето (версия 4.10); от 1 до 17 г. — хранене и движение (версия 4.16).
  const infant = !isAdult && ageInMonthsExact(p.birthDate, today()) < 12;
  const tabs = isAdult ? adultTabs(p) : [...TABS.slice(0, 5), { id: 'feeding', label: 'Хранене' }, ...TABS.slice(5)];
  if (!tabs.some(t => t.id === activeTab)) activeTab = 'overview';

  const tabBar = h('div.tabs.no-print', null, tabs.map(t => {
    const n = isAdult ? adultTabCount(t.id, ctx)
      : t.id === 'assistant' ? data.assistant?.active || 0
      : t.id === 'vaccines' ? vaccines.filter(e => ACTIONABLE.has(e.status)).length
      : t.id === 'checkups' ? checkups.filter(e => ACTIONABLE.has(e.status)).length
        : t.id === 'reminders' ? (p.reminders || []).filter(r => !r.done).length
          : t.id === 'development'
            ? (data.development && data.development.dueCheckpoint && !data.development.dueDone ? 1 : 0)
              + (data.development ? data.development.concerns.filter(c => c.severity >= 2).length : 0)
            : 0;
    return h('button' + (activeTab === t.id ? '.active' : ''), {
      onclick: () => { activeTab = t.id; renderTab(); },
    }, t.label, n ? h('span.n', null, n) : null);
  }));

  const content = h('div#tabContent');
  const renderTab = () => {
    for (const [i, btn] of [...tabBar.children].entries()) {
      btn.classList.toggle('active', tabs[i].id === activeTab);
    }
    const views = isAdult
      ? { ...ADULT_VIEWS, nutrition: nutritionTab, visits: visitsTab, reminders: remindersTab }
      : {
        overview: overviewTab, assistant: assistantTab, vaccines: vaccinesTab, checkups: checkupsTab,
        growth: growthTab, feeding: infant ? infantFeedingTab : childNutritionTab, development: developmentTab, visits: visitsTab, dosing: dosingTab, reminders: remindersTab,
      };
    mount(content, (views[activeTab] || views.overview)(ctx));
  };

  mount(host, patientHeader(ctx),
    dossierNav({
      name: p.name, age: formatAge(p.birthDate),
      alert: p.allergies && p.allergies.length ? '⚠ Алергии: ' + p.allergies.join(', ') : '',
    }, tabBar),
    content);
  renderTab();
}

/* --------------------------------- заглавие ---------------------------------- */

function patientHeader(ctx) {
  const { p, data, reload, isAdult } = ctx;
  const doctor = state.doctors.find(d => d.id === p.doctorId);
  const alerts = [];
  if (p.allergies && p.allergies.length) {
    alerts.push(h('div.alert-strip', null, '⚠ Алергии: ', h('strong', null, p.allergies.join(', '))));
  }
  if (isAdult) alerts.push(...adultHeaderAlerts(ctx));
  if (p.conditions && p.conditions.length) {
    alerts.push(h('div.alert-strip.info', null, isAdult ? 'Други заболявания: ' : 'Диспансерно наблюдение: ',
      h('strong', null, p.conditions.join(', '))));
  }
  if (p.archived) {
    alerts.push(h('div.alert-strip.warn', null, 'Досието е в архив.',
      p.archivedReason ? ' ' + p.archivedReason : ''));
  }
  const severe = (data.concerns || []).filter(c => c.severity >= 2);
  if (severe.length) {
    alerts.push(h('div.alert-strip', null,
      h('div', null,
        h('strong', null, 'Растеж: ' + severe.map(c => c.title).join('; ')),
        h('div.small', { style: { fontWeight: '400' } }, 'Подробности в раздел „Растеж“.'))));
  }
  const devSevere = data.development
    ? data.development.concerns.filter(c => c.severity >= 2) : [];
  if (devSevere.length) {
    alerts.push(h('div.alert-strip', null,
      h('div', null,
        h('strong', null, devSevere.map(c => c.title).join('; ')),
        h('div.small', { style: { fontWeight: '400' } }, 'Подробности в раздел „Развитие“.'))));
  }

  return h('div', null,
    h('nav.crumbs.no-print', { 'aria-label': 'Къде сте' },
      h('a', { href: '#/patients', title: 'Към списъка с пациенти' }, icon('back', { size: 15 }), 'Пациенти'),
      h('span.sep', null, '/'),
      h('span.here', null, p.name)),
    h('div.card', null, h('div.body', null,
      h('div.patient-head', null,
        h('div.p-avatar', { 'aria-hidden': 'true' }, initials(p.name)),
        h('div.who', null,
          h('h1', null, p.name,
            h('span.dim', { style: { fontSize: '18px' } }, p.sex === 'f' ? '♀' : p.sex === 'm' ? '♂' : '')),
          h('div.facts', null,
            fact('Възраст', formatAge(p.birthDate)),
            fact(p.sex === 'f' ? 'Родена' : 'Роден', formatDate(p.birthDate)),
            fact('ЕГН', p.egn || '—'),
            fact('Телефон', p.phone || '—'),
            fact('Личен лекар', doctor ? doctor.name : '—'),
            p.birth && isPreterm(Number(p.birth.gestWeeks))
              ? fact('Гестационна възраст', p.birth.gestWeeks + ' с.') : null)),
        h('div.ring-box', { title: isAdult ? 'Изпълнени задължителни профилактични дейности (преглед, скрининги, Td)' : 'Поставени задължителни имунизации' },
          coverageRing(data.summary.coverage, 62, isAdult ? 'профилактика' : 'обхват')),
        h('div.row.tight.no-print', null,
          h('button.btn.sm.primary', {
            onclick: () => visitDialog({ patientId: p.id, patientName: p.name, onDone: reload }),
          }, '✓ Отбележи посещение'),
          h('button.btn.sm', { onclick: () => openPatientForm(p, reload) }, '✎ Редакция'),
          isAdult
            ? [
              h('button.btn.sm', { onclick: () => printMedList(p, data) }, '🖨 Лекарства'),
              h('button.btn.sm', { onclick: () => printAdultSummary(p, data) }, '🖨 Обобщение'),
            ]
            : h('button.btn.sm', { onclick: () => printImmunisationCard(p, data) }, '🖨 Имунизационен паспорт'),
          h('button.btn.sm.danger', {
            onclick: async () => {
              const ok = await confirmDialog({
                title: p.archived ? 'Връщане от архив' : 'Архивиране на досието',
                message: p.archived
                  ? `Досието на ${p.name} ще се върне в активния списък.`
                  : `Досието на ${p.name} ще бъде преместено в архива и няма да излиза в напомнянията. Данните се запазват.`,
                confirmLabel: p.archived ? 'Върни' : 'Архивирай',
                danger: !p.archived,
              });
              if (!ok) return;
              await api.archivePatient(p.id, !p.archived, '');
              toast(p.archived ? 'Досието е върнато.' : 'Досието е архивирано.', 'ok');
              reload();
            },
          }, p.archived ? 'Върни от архив' : 'Архивирай'))),
      alerts.length ? h('div.stack', { style: { marginTop: '12px' } }, alerts) : null,
      p.notes ? h('p.small.muted', { style: { marginTop: '10px', marginBottom: 0 } },
        h('strong', null, 'Бележки: '), p.notes) : null)));
}

function fact(k, v) {
  return h('div.fact', null, h('div.k', null, k), h('div.v', null, v));
}

/* ---------------------------------- обзор ------------------------------------ */

function overviewTab(ctx) {
  const { p, data, actionable, reload } = ctx;
  const growth = data.growth || [];
  const last = growth[growth.length - 1];

  const next = data.plan.filter(e => e.status === 'soon').slice(0, 5);

  const overdueVaccines = actionable.filter(e => e.group === 'vaccine' && e.status === 'overdue');
  const historyHint = overdueVaccines.length >= 3
    ? h('div.hint-strip', null,
      h('div', null,
        h('strong', null, 'Детето идва от друга практика?'),
        h('div.small', null, 'Въведете наведнъж поставените досега ваксини от имунизационния паспорт, всяка със своята дата.')),
      h('button.btn.sm', { onclick: () => historyDialog(ctx) }, '📋 Въведи минали имунизации'))
    : null;

  return h('div.overview-grid', null, h('div.col', null,
    assistantOverviewCard(ctx),
    card(actionable.length ? `За извършване (${actionable.length})` : 'За извършване',
      { icon: '📌', tight: true },
      historyHint,
      actionable.length
        ? table(['Дейност', 'Срок', 'Състояние', ''],
          actionable.slice(0, 12).map(e => planRow(e, ctx, true)))
        : empty('Всичко по календара е изпълнено.', '✓'),
      actionable.length > 12
        ? h('div.body.small.muted', null, `Показани са първите 12. Всички са в разделите „Имунизации“ и „Профилактични прегледи“.`)
        : null),

    card('Предстоящи', { icon: '📅', tight: true },
      next.length
        ? table(['Дейност', 'Срок', 'Състояние', ''], next.map(e => planRow(e, ctx, true)))
        : empty('Няма предстоящи дейности в близките дни.', null))), h('div.col', null,

    card('Растеж', {
      icon: '📈',
      actions: h('button.btn.sm', { onclick: () => { activeTab = 'growth'; renderTabFromOverview(ctx); } }, 'Подробно'),
    },
      last
        ? h('div', null,
          h('div.muted.small', null, 'Последно измерване: ' + formatDate(last.date),
            ' · ', formatAge(p.birthDate, last.date)),
          h('div.grid.cols-3', { style: { marginTop: '10px' } },
            measureTile('Тегло', last.weight, 'кг', last.assessments.weight),
            measureTile('Ръст', last.height, 'см', last.assessments.height),
            last.head ? measureTile('Глава', last.head, 'см', last.assessments.head) : null,
            last.bmi ? measureTile('ИТМ', last.bmi.toFixed(1), 'кг/м²', last.assessments.bmi) : null))
        : h('div', null,
          h('p.muted.small', null, 'Още няма записани измервания.'),
          h('button.btn.sm.primary', { onclick: () => addMeasurementDialog(ctx) }, '＋ Добави измерване'))),

    card('Нервно-психическо развитие', {
      icon: '🧠',
      actions: h('button.btn.sm', {
        onclick: () => { activeTab = 'development'; renderTabFromOverview(ctx); },
      }, 'Подробно'),
    }, developmentOverview(ctx)),

    card('Последни прегледи', { icon: '🩺', tight: true },
      (p.visits || []).length
        ? h('div.body', null, h('div.timeline', null,
          [...p.visits].sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 4).map(v =>
            h('div.entry', null,
              h('div.small', null, h('strong', null, formatDate(v.date)), ' · ', v.type),
              v.diagnosis ? h('div.small', null, v.diagnosis, v.icd ? ` (${v.icd})` : '') : null))))
        : empty('Няма записани прегледи.', null))));
}

function developmentOverview({ data }) {
  const dev = data.development;
  if (!dev) return h('p.muted.small', null, 'Няма данни.');
  const latest = dev.latest;
  return h('div', null,
    latest
      ? h('div', null,
        h('div.muted.small', null,
          `Последна оценка: ${formatDate(latest.record.date)} · лист за ${devAgeLabel(latest.record.checkpoint)}`),
        h('div.row.tight', { style: { marginTop: '6px' } },
          badge(latest.action.severity >= 2 ? 'overdue' : latest.action.severity === 1 ? 'due' : 'done',
            latest.action.label),
          h('span.small.muted', null, `${latest.met} от ${latest.total} етапа`)))
      : h('p.muted.small', { style: { marginBottom: '6px' } }, 'Още няма попълнен контролен лист.'),
    dev.dueCheckpoint && !dev.dueDone
      ? h('div.small', { style: { marginTop: '8px' } },
        '📋 Предстои листът за ', h('strong', null, devAgeLabel(dev.dueCheckpoint.ageMonths)))
      : null);
}

function devAgeLabel(months) {
  if (months < 12) return months + ' мес.';
  const y = Math.floor(months / 12), rest = months % 12;
  return rest ? `${y} г. ${rest} мес.` : `${y} г.`;
}

function renderTabFromOverview(ctx) {
  // Превключването от обзора минава през пълно преизчертаване, за да се
  // обновят и броячите по разделите.
  ctx.reload();
}

function measureTile(label, value, unit, assessment) {
  if (value === null || value === undefined) return null;
  const sev = assessment ? assessment.severity : 0;
  return h('div', null,
    h('div.tiny.dim', null, label),
    h('div', { style: { fontSize: '18px', fontWeight: '650' } }, value, h('span.small.dim', null, ' ' + unit)),
    assessment
      ? h('div.tiny', null,
        h('span.z-pill.s' + sev, null, 'П' + Math.round(assessment.percentile)),
        ' · ', assessment.label)
      : null);
}

/* ------------------------------- имунизации ---------------------------------- */

function vaccinesTab(ctx) {
  const { p, vaccines, reload } = ctx;
  const optIn = new Set(p.optIn || []);
  const recommended = state.schedule.filter(i => i.optIn);

  const mandatory = vaccines.filter(e => !e.optIn);
  const chosen = vaccines.filter(e => e.optIn);

  // Препоръчителните ваксини се включват по серии, а не доза по доза:
  // лекарят решава „това дете ще се ваксинира срещу ротавирус“, а не
  // отделно за всеки прием.
  const groups = new Map();
  for (const item of recommended) {
    const key = item.optInGroup || item.id;
    if (!groups.has(key)) groups.set(key, { key, items: [], meta: OPT_IN_GROUPS[key] });
    groups.get(key).items.push(item);
  }

  const toggle = async (group, on, checkbox) => {
    const set = new Set(p.optIn || []);
    for (const item of group.items) {
      if (on) set.add(item.id); else set.delete(item.id);
    }
    try {
      await api.setOptIn(p.id, [...set]);
      await reload();
    } catch (err) {
      toast(err.message, 'error');
      checkbox.checked = !on;
    }
  };

  return h('div.stack', null,
    card('Задължителни имунизации', {
      icon: '💉', tight: true,
      actions: [
        h('span.small.muted', null,
          `${mandatory.filter(e => e.status === 'done').length} от ${mandatory.length} поставени`),
        h('button.btn.sm.no-print', {
          onclick: () => historyDialog(ctx),
          title: 'Въвеждане наведнъж на ваксини, поставени в друга практика',
        }, '📋 Минали имунизации'),
      ],
    }, table(['Ваксина', 'Възраст', 'Срок', 'Състояние', 'Партида', ''],
      mandatory.map(e => planRow(e, ctx)))),

    chosen.length
      ? card('Препоръчителни имунизации', { icon: '➕', tight: true },
        table(['Ваксина', 'Възраст', 'Срок', 'Състояние', 'Партида', ''], chosen.map(e => planRow(e, ctx))))
      : null,

    card('Избор на препоръчителни имунизации', { icon: '☑' },
      h('p.small.muted', null,
        'Отбележете кои препоръчителни ваксини се прилагат на това дете. '
        + 'Само отбелязаните влизат в напомнянията. Отметката включва цялата серия.'),
      h('div.grid.cols-2', null, [...groups.values()].map(group => {
        const on = group.items.every(i => optIn.has(i.id));
        const box = h('input', { type: 'checkbox', checked: on });
        box.addEventListener('change', () => toggle(group, box.checked, box));
        const label = group.meta ? group.meta.label : group.items[0].name;
        const protects = group.items[0].protects;
        return h('label.check', null, box,
          h('span', null,
            h('strong', null, label),
            h('span.tiny.dim', null, group.items.length > 1 ? ` · ${group.items.length} приема` : ''),
            protects ? h('div.tiny.dim', null, protects) : null,
            group.meta && group.meta.note ? h('div.tiny.dim', null, group.meta.note) : null));
      }))));
}

/* --------------------------- прегледи по календар ---------------------------- */

function checkupsTab(ctx) {
  const { checkups } = ctx;
  const upcoming = checkups.filter(e =>
    e.status !== 'done' && e.status !== 'skipped' && e.status !== 'missed');
  const done = checkups.filter(e => e.status === 'done');
  const missed = checkups.filter(e => e.status === 'missed');

  return h('div.stack', null,
    card('Предстоящи и дължими', { icon: '🩺', tight: true },
      upcoming.length
        ? table(['Дейност', 'Възраст', 'Срок', 'Състояние', '', ''],
          upcoming.slice(0, 40).map(e => planRow(e, ctx)))
        : empty('Няма предстоящи прегледи.', '✓')),
    done.length
      ? card(`Извършени (${done.length})`, { icon: '✓', tight: true },
        table(['Дейност', 'Възраст', 'Извършен на', '', '', ''], done.map(e => planRow(e, ctx))))
      : null,
    missed.length
      ? card(`Пропуснати (${missed.length})`, { icon: '·', tight: true },
        h('div.body', null, h('p.small.muted', { style: { margin: 0 } },
          'Възрастовият период на тези дейности е отминал — те не се броят за просрочени '
          + 'и не влизат в списъка със задачи. Остават тук за пълнота на досието.')),
        table(['Дейност', 'Възраст', 'Падеж', 'Състояние', '', ''], missed.map(e => planRow(e, ctx))))
      : null);
}

/* ---------------------------------- растеж ----------------------------------- */

/* Изборът на графика се помни, докато досието е отворено; видът на кривите — и след това. */
const GROWTH_DISPLAY_KEY = 'docup.growth.display';
let growthView = { patientId: null, kind: null, range: null };

function growthDisplay() {
  try { return localStorage.getItem(GROWTH_DISPLAY_KEY) === 'z' ? 'z' : 'p'; } catch { return 'p'; }
}
function setGrowthDisplay(d) {
  try { localStorage.setItem(GROWTH_DISPLAY_KEY, d); } catch { /* браузърът не пази: важи до затваряне */ }
}

export function growthTab(ctx) {
  const { p, data, reload } = ctx;
  const growth = data.growth || [];
  const concerns = data.concerns || [];
  const gest = p.birth ? Number(p.birth.gestWeeks) : null;
  const preterm = p.birth && isPreterm(gest);
  const target = data.targetHeight;
  const sex = p.sex === 'f' ? 'f' : 'm';
  const ageNow = growthAge(ageInMonthsExact(p.birthDate, today()), gest).months;

  if (growthView.patientId !== p.id || !CHART_KINDS[growthView.kind]) {
    const kind = ageNow <= CHART_KINDS.wfa.maxMonths ? 'wfa' : 'lhfa';
    growthView = { patientId: p.id, kind, range: autoRange(kind, growth, ageNow) };
  }
  const view = growthView;
  let display = growthDisplay();

  /* --- графиката по образеца на СЗО --- */
  const chartBox = h('div.who-chart-box');
  const rangeSel = h('select.growth-range', {
    'aria-label': 'Възрастов обхват',
    onchange: (e) => { view.range = e.target.value; draw(); },
  });
  const fillRanges = () => rangeSel.replaceChildren(...CHART_KINDS[view.kind].ranges.map(r =>
    h('option', { value: r, selected: r === view.range }, RANGES[r].label)));
  const sourceNote = h('p.tiny.muted.who-source');
  const draw = () => {
    const points = chartPoints(view.kind, view.range, sex, growth);
    const beyond = !kindCovers(view.kind, ageNow);
    const emptyText = beyond
      ? 'СЗО няма тази графика за сегашната възраст на детето; показва се последната налична като бланка.'
      : growth.length ? 'Няма измервания в този обхват: графиката е празна бланка. Изберете друг обхват.' : 'Още няма измервания: графиката е празна бланка.';
    chartBox.replaceChildren(whoChart({ kind: view.kind, range: view.range, sex, display, points, empty: emptyText }));
    const r = RANGES[view.range];
    const step = (view.kind === 'lhfa' || view.kind === 'bfa') && r.from < 24 && r.to > 24;
    sourceNote.textContent = ['Кривите са начертани от официалните таблици на СЗО.',
      preterm ? 'Точките до 24 месеца са по коригирана възраст.' : '',
      step ? 'До 2 години се мери дължина легнало, след това ръст изправено: затова на 2 години кривите имат малко стъпало.' : '',
    ].filter(Boolean).join(' ');
  };
  const kindSeg = segmented(KIND_ORDER.map(k => ({ id: k, label: CHART_KINDS[k].short })), view.kind, (k) => {
    view.kind = k;
    view.range = autoRange(k, growth, ageNow);
    fillRanges();
    draw();
  }, { 'aria-label': 'Вид графика' });
  const dispSeg = segmented([{ id: 'p', label: 'Перцентили' }, { id: 'z', label: 'z-скорове' }], display, (d) => {
    display = d;
    setGrowthDisplay(d);
    draw();
  }, { 'aria-label': 'Вид на кривите' });
  fillRanges();
  draw();

  const pdfActions = [
    h('button.btn.sm', {
      type: 'button', title: 'Тази графика с измерванията на детето, A4',
      onclick: busy(() => downloadGrowthPdf(p, growth, [{ kind: view.kind, range: view.range, display }])),
    }, icon('download', { size: 15 }), 'PDF'),
    growth.length ? h('button.btn.sm', {
      type: 'button', title: 'Всички графики, в които има измервания, и таблица с измерванията',
      onclick: busy(() => {
        const charts = chartsWithData(growth, sex, ageNow, display);
        return downloadGrowthPdf(p, growth, charts.length ? charts : [{ kind: view.kind, range: view.range, display }]);
      }),
    }, icon('file', { size: 15 }), 'Всички графики') : null,
    h('button.btn.sm.ghost', {
      type: 'button', title: 'Празна графика за попълване на ръка',
      onclick: busy(() => downloadGrowthPdf(p, growth, [{ kind: view.kind, range: view.range, display }], { blank: true })),
    }, icon('printer', { size: 15 }), 'Бланка'),
  ];

  const chartCard = card('Растежни криви по СЗО', { actions: pdfActions },
    h('div.growth-controls', null, kindSeg, h('div.row.tight.wrap', null, rangeSel, dispSeg)),
    chartBox,
    sourceNote);

  /* --- последните стойности --- */
  const latest = (key) => {
    for (let i = growth.length - 1; i >= 0; i--) {
      const r = growth[i];
      const v = key === 'bmi' ? r.bmi : r[key];
      if (v > 0) return { r, v: Number(v), a: r.assessments ? r.assessments[key] : null };
    }
    return null;
  };
  const tiles = [
    ['weight', 'Тегло', 'кг'], ['height', 'Дължина/ръст', 'см'], ['head', 'Обиколка на главата', 'см'], ['bmi', 'ИТМ', 'кг/м²'],
  ].map(([key, label, unit]) => {
    const l = latest(key);
    if (!l) return null;
    return h('div.g-tile', { title: l.a ? l.a.label : '' },
      h('div.k', null, label),
      h('div.v', null, fmtNum(key === 'bmi' ? Math.round(l.v * 10) / 10 : l.v), h('small', null, ' ' + unit)),
      h('div.s', null,
        l.a ? h('span.z-pill.s' + l.a.severity, null, `${percentileText(l.a.percentile)} перц. · z ${zText(l.a.z)}`) : h('span.dim', null, 'без оценка'),
        h('span.dim', null, ' ' + formatDateShort(l.r.date))),
      l.a && l.a.label ? h('div.tiny.muted', null, l.a.label) : null);
  }).filter(Boolean);

  const rows = [...growth].reverse().map(m => h('tr', null,
    h('td.nowrap', null,
      h('div', null, formatDate(m.date)),
      h('div.tiny.dim', null, formatAge(p.birthDate, m.date)),
      m.ageCorrected
        ? h('div.tiny', { style: { color: 'var(--brand)' } },
          'коригирана: ' + fmtNum(Math.round(m.ageMonths * 10) / 10) + ' мес.')
        : null),
    valueCell(m.weight, 'кг', m.assessments.weight),
    valueCell(m.height, 'см', m.assessments.height),
    valueCell(m.head, 'см', m.assessments.head),
    valueCell(m.bmi ? +m.bmi.toFixed(1) : null, '', m.assessments.bmi),
    bpCell(m),
    h('td.small.muted', null, m.note || ''),
    h('td.actions.no-print', null, h('button.btn.xs.danger', {
      onclick: async () => {
        const ok = await confirmDialog({
          title: 'Изтриване на измерване',
          message: `Измерването от ${formatDate(m.date)} ще бъде изтрито.`,
          confirmLabel: 'Изтрий', danger: true,
        });
        if (!ok) return;
        await api.deleteMeasurement(p.id, m.id);
        toast('Измерването е изтрито.');
        reload();
      },
    }, '✕'))));

  return h('div.stack', null,
    h('div.row.no-print', null,
      h('button.btn.primary', { onclick: () => addMeasurementDialog(ctx) }, '＋ Ново измерване'),
      h('div.grow'),
      h('span.small.muted', null, 'Графиките са по образеца на СЗО и се чертаят от официалните ѝ таблици.')),

    tiles.length ? h('div.growth-tiles', null, tiles) : null,

    concerns.length ? h('div.stack', null, concerns.map(c =>
      h('div.alert-strip' + (c.severity >= 2 ? '' : '.warn'), null,
        h('div', null,
          h('strong', null, c.title),
          h('div.small', { style: { fontWeight: '400' } }, c.detail))))) : null,

    preterm ? h('div.alert-strip.info', null,
      h('div', null,
        h('strong', null, `Родено на ${p.birth.gestWeeks} гестационна седмица. `),
        'Растежът се оценява по ',
        h('strong', null, 'коригирана възраст'),
        ` до навършени ${CORRECT_UNTIL_MONTHS} месеца. `,
        'Имунизациите обаче се прилагат по хронологична възраст — недоносеното дете '
        + 'получава ваксините си на същата календарна възраст като доносеното.')) : null,

    target ? h('div.alert-strip.info', null,
      h('div', null,
        h('strong', null, 'Целеви (средно родителски) ръст: '),
        `${target.target.toFixed(0)} см `,
        h('span.small', { style: { fontWeight: '400' } },
          `(очакван диапазон ${target.low.toFixed(0)}–${target.high.toFixed(0)} см)`))) : null,

    chartCard,

    growth.length
      ? card('Записани измервания', { tight: true },
        table(['Дата', 'Тегло', 'Ръст', 'Глава', 'ИТМ', 'Налягане', 'Бележка', ''], rows))
      : card(null, {}, empty('Добавете измерване, за да се нанесе върху кривите.', '📈')),

    growth.length ? h('p.tiny.muted', null,
      'Стойностите за тегло и обиколка на главата се оценяват до 5-годишна възраст, '
      + 'ръстът и ИТМ — до 19 години. От 24-месечна възраст ръстът се измерва в изправено положение. '
      + 'Артериалното налягане се сравнява със скрининговата таблица на Американската академия '
      + 'по педиатрия (2017); стойност над прага изисква повторни измервания в различни дни.') : null);
}

function valueCell(value, unit, assessment) {
  if (value === null || value === undefined) return h('td.dim', null, '—');
  return h('td.nowrap', null,
    h('span.mono', { style: { fontWeight: '600' } }, fmtNum(value)),
    unit ? h('span.tiny.dim', null, ' ' + unit) : null,
    assessment
      ? h('div.tiny', null,
        h('span.z-pill.s' + assessment.severity, null,
          'П' + Math.round(assessment.percentile), ' · z ', zText(assessment.z)))
      : null);
}

function bpCell(m) {
  if (!(m.systolic > 0) || !(m.diastolic > 0)) return h('td.dim', null, '—');
  const a = m.assessments.bp;
  return h('td.nowrap', null,
    h('span.mono', { style: { fontWeight: '600' } }, `${m.systolic}/${m.diastolic}`),
    a ? h('div.tiny', null, h('span.z-pill.s' + a.severity, null, a.label)) : null);
}

const fmtNum = (v) => (Math.round(v * 100) / 100).toString().replace('.', ',');

function addMeasurementDialog(ctx) {
  const { p, reload } = ctx;
  let form;
  const submit = async (close) => {
    const data = decimalFields(Object.fromEntries(new FormData(form)),
      ['weight', 'height', 'head', 'systolic', 'diastolic']);
    try {
      await api.addMeasurement(p.id, data);
      toast('Измерването е записано.', 'ok');
      close();
      await reload();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  modal({
    title: 'Ново измерване — ' + p.name,
    body: (close) => {
      form = h('form.form-grid', { onsubmit: (e) => { e.preventDefault(); submit(close); } },
        h('div.full', null, field('Дата', input({ name: 'date', type: 'date', value: today(), max: today(), required: true }))),
        h('div', null, field('Тегло (кг)', numberInput({ name: 'weight', min: 0.3, max: 200, placeholder: 'напр. 8,4' }))),
        h('div', null, field('Ръст / дължина (см)', numberInput({ name: 'height', min: 20, max: 230, placeholder: 'напр. 68,5' }))),
        h('div', null, field('Обиколка на главата (см)', numberInput({ name: 'head', min: 20, max: 70 }))),
        h('div', null, field('Систолно налягане', numberInput({ name: 'systolic', min: 50, max: 250, placeholder: 'mmHg' }),
          'От 3-годишна възраст — ежегодно.')),
        h('div', null, field('Диастолно налягане', numberInput({ name: 'diastolic', min: 20, max: 160, placeholder: 'mmHg' }))),
        h('div.full', null, field('Бележка', input({ name: 'note' }))));
      return form;
    },
    actions: (close) => [
      h('button.btn', { type: 'button', onclick: () => close() }, 'Отказ'),
      h('button.btn.primary', { type: 'button', onclick: () => submit(close) }, 'Запиши'),
    ],
  });
}

/* ---------------------------------- визити ----------------------------------- */

function visitsTab(ctx) {
  const { p, reload } = ctx;
  const visits = [...(p.visits || [])].sort((a, b) => (a.date < b.date ? 1 : -1));

  return h('div.stack', null,
    h('div.row.no-print', null,
      h('button.btn.primary', { onclick: () => addVisitDialog(ctx) }, '＋ Нов преглед'),
      h('div.grow'),
      h('span.small.muted', null, `${visits.length} записани прегледа`)),

    visits.length
      ? card(null, {}, h('div.timeline', null, visits.map(v =>
        h('div.entry', null,
          h('div.row', null,
            h('strong', null, formatDate(v.date)),
            badge('', v.type),
            v.icd ? badge('', v.icd) : null,
            h('div.grow'),
            h('button.btn.xs.danger.no-print', {
              onclick: async () => {
                const ok = await confirmDialog({
                  title: 'Изтриване на преглед',
                  message: `Прегледът от ${formatDate(v.date)} ще бъде изтрит.`,
                  confirmLabel: 'Изтрий', danger: true,
                });
                if (!ok) return;
                await api.deleteVisit(p.id, v.id);
                toast('Прегледът е изтрит.');
                reload();
              },
            }, '✕')),
          v.diagnosis ? h('div', { style: { fontWeight: '600', marginTop: '2px' } }, v.diagnosis) : null,
          v.complaint ? h('div.small', null, h('span.dim', null, 'Оплаквания: '), v.complaint) : null,
          v.findings ? h('div.small', null, h('span.dim', null, 'Обективно: '), v.findings) : null,
          v.treatment ? h('div.small', null, h('span.dim', null, 'Терапия: '), v.treatment) : null,
          v.note ? h('div.small.muted', null, v.note) : null))))
      : card(null, {}, empty('Няма записани прегледи.', '🩺')));
}

const VISIT_TYPES = [
  'Амбулаторен преглед', 'Профилактичен преглед', 'Вторичен преглед', 'Диспансерен преглед',
  'Домашно посещение', 'Консултация по телефон', 'Издаване на документ',
];

function addVisitDialog(ctx, defaultType = '') {
  const { p, reload } = ctx;
  let form;
  const submit = async (close) => {
    const data = Object.fromEntries(new FormData(form));
    try {
      await api.addVisit(p.id, data);
      toast('Прегледът е записан.', 'ok');
      close();
      await reload();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  modal({
    title: 'Нов преглед — ' + p.name,
    wide: true,
    body: (close) => {
      form = h('form.form-grid', { onsubmit: (e) => { e.preventDefault(); submit(close); } },
        h('div', null, field('Дата', input({ name: 'date', type: 'date', value: today(), max: today(), required: true }))),
        h('div', null, field('Вид', select(VISIT_TYPES
          .filter(v => ctx.isAdult || v !== 'Диспансерен преглед' || (p.conditions || []).length)
          .map(v => ({ value: v, label: v, selected: v === defaultType })), { name: 'type' }),
        ctx.isAdult && (p.chronic || []).length ? '„Диспансерен преглед“ отбелязва контролния преглед по хроничните заболявания.' : null)),
        h('div.full', null, field('Оплаквания', h('textarea', { name: 'complaint', rows: 2 }))),
        h('div.full', null, field('Обективно състояние', h('textarea', { name: 'findings', rows: 3 }))),
        h('div', null, field('Диагноза', input({ name: 'diagnosis', placeholder: 'напр. Остър фарингит' }))),
        h('div', null, field('Код по МКБ-10', input({ name: 'icd', placeholder: 'J02.9', maxlength: 10 }))),
        h('div.full', null, field('Терапия', h('textarea', { name: 'treatment', rows: 2 }))),
        h('div.full', null, field('Бележка', input({ name: 'note' }))));
      return form;
    },
    actions: (close) => [
      h('button.btn', { type: 'button', onclick: () => close() }, 'Отказ'),
      h('button.btn.primary', { type: 'button', onclick: () => submit(close) }, 'Запиши'),
    ],
  });
}

/* -------------------------------- напомняния --------------------------------- */

function remindersTab(ctx) {
  const { p, reload } = ctx;
  const reminders = [...(p.reminders || [])].sort((a, b) => (a.date < b.date ? -1 : 1));
  const open = reminders.filter(r => !r.done);
  const done = reminders.filter(r => r.done);

  const row = (r) => h('li', null, h('div.row', null,
    h('input', {
      type: 'checkbox', checked: r.done,
      onchange: async (e) => {
        try {
          await api.updateReminder(p.id, r.id, { done: e.target.checked });
          await reload();
        } catch (err) { toast(err.message, 'error'); }
      },
    }),
    h('div.grow', null,
      h('div', { style: { textDecoration: r.done ? 'line-through' : 'none' } }, r.text),
      h('div.tiny.dim', null, formatDate(r.date), ' · ',
        r.done ? 'изпълнено ' + formatDate(r.doneDate) : relativeDays(r.date))),
    !r.done && r.date < today() ? badge('overdue', 'просрочено') : null,
    h('button.btn.xs.danger.no-print', {
      onclick: async () => {
        await api.deleteReminder(p.id, r.id);
        toast('Напомнянето е изтрито.');
        reload();
      },
    }, '✕')));

  return h('div.stack', null,
    h('div.row.no-print', null,
      h('button.btn.primary', { onclick: () => addReminderDialog(ctx) }, '＋ Ново напомняне'),
      h('div.grow'),
      h('span.small.muted', null, 'Свободни напомняния извън календара — контролен преглед, изследване, документ.')),
    card('Активни', { icon: '🔔' },
      open.length ? h('ul.list-plain', null, open.map(row)) : empty('Няма активни напомняния.', null)),
    done.length ? card('Изпълнени', { icon: '✓' }, h('ul.list-plain', null, done.map(row))) : null);
}

function addReminderDialog(ctx) {
  const { p, reload } = ctx;
  let form;
  const submit = async (close) => {
    const data = Object.fromEntries(new FormData(form));
    try {
      await api.addReminder(p.id, data);
      toast('Напомнянето е добавено.', 'ok');
      close();
      await reload();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  modal({
    title: 'Ново напомняне — ' + p.name,
    body: (close) => {
      form = h('form.form-grid', { onsubmit: (e) => { e.preventDefault(); submit(close); } },
        h('div.full', null, field('Какво да се направи',
          input({ name: 'text', required: true, placeholder: 'напр. Контролен преглед след отит' }))),
        h('div.full', null, field('Дата', input({ name: 'date', type: 'date', value: today(), required: true }))));
      return form;
    },
    actions: (close) => [
      h('button.btn', { type: 'button', onclick: () => close() }, 'Отказ'),
      h('button.btn.primary', { type: 'button', onclick: () => submit(close) }, 'Добави'),
    ],
  });
}
