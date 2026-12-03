/* Растежни графики по образеца на СЗО (версия 5.1).
 *
 * Тук е само геометрията. От таблиците на СЗО и измерванията на детето се получава „сцена“:
 * списък от прости елементи (правоъгълници, линии, криви, текст, точки) в координати с начало
 * горе вляво. Същата сцена се рисува като SVG на екрана (ui/who-chart.js) и като страница A4
 * в PDF (pdf/growth-report.js), затова екранът и разпечатката не могат да се разминат.
 *
 * Оформлението следва официалните графики на СЗО: цветна рамка (синя за момчета, розова за
 * момичета), бяло поле с мрежа, удебелени линии на годините, номерата на кривите вдясно,
 * възрастта на два реда (месеци и години) и същите цветове на кривите (0 — зелено, ±1 —
 * оранжево, ±2 — червено, ±3 — черно). Кривите се чертаят от таблиците на СЗО, а не от
 * сканирани изображения: така точките на детето падат точно там, където трябва. */

import { WHO_TABLES } from './who-data.js';
import { DAYS_PER_MONTH } from './dates.js';
import {
  END_0_5, LENGTH_TO_HEIGHT, WEIGHT_BASED_TABLES,
  lmsFromTable, ordinalBg, percentileFromZ, percentileText, valueAtZ, zFromLms, zText,
} from './growth.js';

const DPM = DAYS_PER_MONTH;
const SPLIT = LENGTH_TO_HEIGHT; // 24 месеца: дължина легнало → ръст изправено
const W13 = 91 / DPM;           // 13 седмици в месеци

export const SEX_COLORS = { m: '#3098dc', f: '#e860b8' };
export const SEX_WORDS = { m: 'МОМЧЕТА', f: 'МОМИЧЕТА' };
/** Цветовете на кривите в графиките на СЗО: по абсолютната стойност на z. */
export const CURVE_COLORS = { 0: '#0c8038', 1: '#f46018', 2: '#e41838', 3: '#242020' };
/** Точките на детето: цвят, който го няма сред кривите на СЗО. */
export const CHILD_COLOR = '#3b2a9e';
const GRID = { minor: '#c4c4c4', major: '#8c8c8c', strong: '#575757' };
const INK = '#1f1f1f';

/** z на перцентилите, които СЗО чертае: 3, 15, 50, 85, 97. */
const PCT_Z = { 97: 1.880794, 85: 1.036433, 50: 0, 15: -1.036433, 3: -1.880794 };

/* ------------------------------- видове и обхвати ------------------------------- */

export const RANGES = {
  '0-13w': { from: 0, to: W13, axis: 'weeks', label: '0–13 седмици', span: 'От раждането до 13 седмици' },
  '0-6m': { from: 0, to: 6, axis: 'months6', label: '0–6 месеца', span: 'От раждането до 6 месеца' },
  '0-1y': { from: 0, to: 12, axis: 'months', label: '0–1 година', span: 'От раждането до 1 година' },
  '0-2y': { from: 0, to: 24, axis: 'months', label: '0–2 години', span: 'От раждането до 2 години' },
  '6m-2y': { from: 6, to: 24, axis: 'months', label: '6 месеца – 2 години', span: 'От 6 месеца до 2 години' },
  '2-5y': { from: 24, to: 60, axis: 'months2', label: '2–5 години', span: 'От 2 до 5 години' },
  '0-5y': { from: 0, to: 60, axis: 'months2', label: '0–5 години', span: 'От раждането до 5 години' },
  '5-10y': { from: 60, to: 120, axis: 'quarters', label: '5–10 години', span: 'От 5 до 10 години' },
  '5-19y': { from: 60, to: 228, axis: 'quarters', label: '5–19 години', span: 'От 5 до 19 години' },
};

export const CHART_KINDS = {
  wfa: {
    key: 'wfa', short: 'Тегло', field: 'weight', unit: 'кг', decimals: 2,
    ranges: ['0-13w', '0-6m', '0-2y', '6m-2y', '2-5y', '0-5y', '5-10y'], maxMonths: 120,
  },
  lhfa: {
    key: 'lhfa', short: 'Ръст', field: 'height', unit: 'см', decimals: 1,
    ranges: ['0-13w', '0-6m', '0-2y', '6m-2y', '2-5y', '0-5y', '5-19y'], maxMonths: 228,
  },
  wflh: {
    key: 'wflh', short: 'Тегло за ръст', field: 'weight', xField: 'height', unit: 'кг', decimals: 2,
    ranges: ['0-2y', '2-5y'], maxMonths: 60,
  },
  bfa: {
    key: 'bfa', short: 'ИТМ', field: 'bmi', unit: 'кг/м²', decimals: 1,
    ranges: ['0-13w', '0-2y', '2-5y', '0-5y', '5-19y'], maxMonths: 228,
  },
  hcfa: {
    key: 'hcfa', short: 'Глава', field: 'head', unit: 'см', decimals: 1,
    ranges: ['0-13w', '0-2y', '0-5y'], maxMonths: 60,
  },
};
export const KIND_ORDER = ['wfa', 'lhfa', 'wflh', 'bfa', 'hcfa'];

const isLate = (range) => RANGES[range].from >= 60;

/** Заглавието на графиката, както е при СЗО (без пола). */
export function chartTitle(kind, range) {
  switch (kind) {
    case 'wfa': return 'Тегло за възраст';
    case 'lhfa': return range === '2-5y' || range === '5-19y' ? 'Ръст за възраст' : range === '0-5y' ? 'Дължина/ръст за възраст' : 'Дължина за възраст';
    case 'wflh': return range === '0-2y' ? 'Тегло за дължина' : 'Тегло за ръст';
    case 'bfa': return 'ИТМ за възраст';
    case 'hcfa': return 'Обиколка на главата за възраст';
    default: return '';
  }
}

/** Подзаглавието: обхватът и видът на кривите. */
export function chartSubtitle(kind, range, display) {
  const what = display === 'p' ? 'перцентили' : 'z-скорове';
  return `${RANGES[range].span} (${what})`;
}

/** Източникът под графиката. */
export function chartSource(range) {
  return isLate(range) ? 'Референтни стойности на СЗО (2007)' : 'Стандарти за растеж на детето на СЗО (2006)';
}

function yTitle(kind, range) {
  switch (kind) {
    case 'wfa': case 'wflh': return 'Тегло (кг)';
    case 'lhfa': return range === '2-5y' || range === '5-19y' ? 'Ръст (см)' : range === '0-5y' ? 'Дължина/ръст (см)' : 'Дължина (см)';
    case 'bfa': return 'ИТМ (кг/м²)';
    case 'hcfa': return 'Обиколка на главата (см)';
    default: return '';
  }
}

function xTitle(kind, range) {
  if (kind === 'wflh') return range === '0-2y' ? 'Дължина (см)' : 'Ръст (см)';
  return RANGES[range].axis === 'weeks' ? 'Възраст (навършени седмици)' : 'Възраст (навършени месеци и години)';
}

/** Кривите на графиката: z-скорове или перцентили, с цветовете на СЗО. */
export function chartCurves(kind, range, display) {
  if (display === 'p') {
    return [97, 85, 50, 15, 3].map(p => {
      const level = p === 50 ? 0 : p === 85 || p === 15 ? 1 : 2;
      return { id: `p${p}`, z: PCT_Z[p], label: ordinalBg(p), level, color: CURVE_COLORS[level] };
    });
  }
  const withOne = kind === 'wflh' || kind === 'bfa' || isLate(range);
  const zs = withOne ? [3, 2, 1, 0, -1, -2, -3] : [3, 2, 0, -2, -3];
  return zs.map(z => ({ id: `z${z}`, z, label: z < 0 ? `−${-z}` : String(z), level: Math.abs(z), color: CURVE_COLORS[Math.abs(z)] }));
}

/** Оста x на графиката: месеци (възраст) или сантиметри (тегло за дължина/ръст). */
export function chartDomain(kind, range) {
  if (kind === 'wflh') return range === '0-2y' ? { from: 45, to: 110, unit: 'cm' } : { from: 65, to: 120, unit: 'cm' };
  const r = RANGES[range];
  return { from: r.from, to: r.to, unit: 'months' };
}

/**
 * Таблиците на СЗО по участъци на оста x. На 24 месеца дължината (легнало) се сменя с ръст
 * (изправено) и кривите на ръста и ИТМ имат стъпало, както в графиките на СЗО.
 */
export function chartSegments(kind, range) {
  const r = RANGES[range];
  const late = isLate(range);
  const cut = (a, b) => {
    const out = [];
    if (r.from < SPLIT) out.push({ table: a, from: r.from, to: Math.min(r.to, SPLIT) });
    if (r.to > SPLIT) out.push({ table: b, from: Math.max(r.from, SPLIT), to: r.to });
    return out;
  };
  switch (kind) {
    case 'wfa': return late ? [{ table: 'wfa5', from: 61, to: 120 }] : [{ table: 'wfa', from: r.from, to: r.to }];
    case 'lhfa': return late ? [{ table: 'hfa5', from: 61, to: 228 }] : cut('lfa', 'hfa');
    case 'bfa': return late ? [{ table: 'bfa5', from: 61, to: 228 }] : cut('bfal', 'bfah');
    case 'hcfa': return [{ table: 'hcfa', from: r.from, to: r.to }];
    case 'wflh': return range === '0-2y' ? [{ table: 'wfl', from: 45, to: 110 }] : [{ table: 'wfh', from: 65, to: 120 }];
    default: return [];
  }
}

const toTableX = (table, x) => (WHO_TABLES[table].x === 'day' ? x * DPM : x);
const fromTableX = (table, tx) => (WHO_TABLES[table].x === 'day' ? tx / DPM : tx);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** Участъкът за стойност x; близо до празнина (5 г. → 5 г. 1 м.) — най-близкият. */
function segmentAt(segs, x) {
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    const last = i === segs.length - 1;
    if (x >= s.from - 1e-9 && (x < s.to - 1e-9 || (last && x <= s.to + 1e-9))) return s;
  }
  let best = null, dist = Infinity;
  for (const s of segs) {
    const d = x < s.from ? s.from - x : x - s.to;
    if (d < dist) { dist = d; best = s; }
  }
  return dist <= 1 ? best : null;
}

/** L, M, S за вида графика при стойност x по оста (месеци или см). */
export function chartLms(kind, range, sex, x) {
  const seg = segmentAt(chartSegments(kind, range), x);
  if (!seg) return null;
  const lms = lmsFromTable(seg.table, sex, toTableX(seg.table, clamp(x, seg.from, seg.to)));
  return lms ? { ...lms, table: seg.table } : null;
}

/** Точки на кривите: за всеки участък — редовете на таблицата плюс равномерна мрежа. */
export function curvePaths(kind, range, sex, display, samples = 240) {
  const s = sex === 'f' ? 'f' : 'm';
  const domain = chartDomain(kind, range);
  const curves = chartCurves(kind, range, display);
  const segs = chartSegments(kind, range);
  const step = (domain.to - domain.from) / samples;
  for (const c of curves) c.segments = [];
  for (const seg of segs) {
    const xs = new Set([seg.from, seg.to]);
    for (const row of WHO_TABLES[seg.table][s]) {
      const x = fromTableX(seg.table, row[0]);
      if (x > seg.from && x < seg.to) xs.add(x);
    }
    for (let x = Math.ceil(seg.from / step) * step; x < seg.to; x += step) if (x > seg.from) xs.add(x);
    const sorted = [...xs].sort((a, b) => a - b);
    const lmsList = sorted.map(x => lmsFromTable(seg.table, s, toTableX(seg.table, x)));
    for (const c of curves) c.segments.push(sorted.map((x, i) => [x, valueAtZ(lmsList[i], c.z)]));
  }
  return curves;
}

/* --------------------------------- точките на детето --------------------------------- */

function valueOf(row, field) {
  if (field === 'bmi') {
    if (row.bmi > 0) return Number(row.bmi);
    const w = Number(row.weight), h = Number(row.height);
    return w > 0 && h > 0 ? w / Math.pow(h / 100, 2) : null;
  }
  const v = Number(row[field]);
  return v > 0 ? v : null;
}

/**
 * Измерванията на детето, които попадат в графиката, с z и перцентил по същите таблици.
 * rows — резултатът от analyseMeasurements (възрастта вече е коригирана при недоносеност).
 * Измерванията преди термин не се нанасят: стандартите на СЗО важат от термин нататък.
 */
export function chartPoints(kind, range, sex, rows) {
  const s = sex === 'f' ? 'f' : 'm';
  const k = CHART_KINDS[kind];
  const domain = chartDomain(kind, range);
  const out = [];
  for (const row of rows || []) {
    if (!row || row.beforeTerm) continue;
    const y = valueOf(row, k.field);
    if (!(y > 0)) continue;
    let x;
    if (kind === 'wflh') {
      x = Number(row.height);
      if (!(x > 0)) continue;
      const age = Number(row.ageMonths);
      if (range === '0-2y' ? !(age < SPLIT) : !(age >= SPLIT && age <= END_0_5)) continue;
    } else {
      x = Number(row.ageMonths);
    }
    if (!(x >= domain.from - 1e-9 && x <= domain.to + 1e-9)) continue;
    const lms = chartLms(kind, range, s, x);
    const z = lms ? zFromLms(lms, y, WEIGHT_BASED_TABLES.has(lms.table)) : null;
    out.push({ x, y, z, p: z === null ? null : percentileFromZ(z), row });
  }
  return out;
}

/** Може ли графиката да се използва за дете на тази възраст (в месеци). */
export function kindCovers(kind, ageMonths) {
  return ageMonths <= CHART_KINDS[kind].maxMonths + 1e-9;
}

/** Обхватът по подразбиране: най-подробната графика, която събира всички измервания. */
export function autoRange(kind, rows, ageNowMonths) {
  const k = CHART_KINDS[kind];
  const ages = (rows || [])
    .filter(r => r && !r.beforeTerm && valueOf(r, k.field) > 0 && (kind !== 'wflh' || Number(r.height) > 0))
    .map(r => Number(r.ageMonths))
    .filter(a => a <= k.maxMonths + 1);
  const now = Number.isFinite(ageNowMonths) ? Math.max(0, ageNowMonths) : 0;
  const lo = ages.length ? Math.min(...ages) : now;
  const hi = ages.length ? Math.max(...ages) : now;
  const has = (r) => k.ranges.includes(r);
  if (kind === 'wflh') return hi < SPLIT ? '0-2y' : '2-5y';
  if (hi <= W13 && has('0-13w')) return '0-13w';
  if (hi <= 6 && has('0-6m')) return '0-6m';
  if (hi <= 24) return lo >= 6 && has('6m-2y') ? '6m-2y' : '0-2y';
  if (hi <= 60) return lo >= 24 && has('2-5y') ? '2-5y' : '0-5y';
  if (has('5-19y')) return '5-19y';
  if (has('5-10y')) return '5-10y';
  return k.ranges[k.ranges.length - 1];
}

/* ----------------------------------- текстове ----------------------------------- */

const comma = (v, d) => v.toFixed(d).replace('.', ',');

/** Стойност с мерната единица: 3,45 кг; 61,2 см; 16,4 кг/м². */
export function valueText(kind, v) {
  const k = CHART_KINDS[kind];
  const d = k.decimals;
  let s = comma(v, d);
  if (d > 1) s = s.replace(/,?0+$/, '') || '0';
  return `${s} ${k.unit}`;
}

/** Възраст за подсказките: седмици до 3 месеца, после месеци и години. */
export function ageText(months) {
  const m = Math.max(0, months);
  if (m < W13) {
    const days = Math.round(m * DPM);
    if (days === 0) return 'при раждане';
    if (days < 14) return `${days} ${days === 1 ? 'ден' : 'дни'}`;
    return `${Math.floor(days / 7)} седм.`;
  }
  const whole = Math.floor(m + 1e-6);
  if (whole < 24) return `${whole} мес.`;
  const y = Math.floor(whole / 12), r = whole % 12;
  return r ? `${y} г. ${r} мес.` : `${y} г.`;
}

/** Описание на точка за подсказка и за списъка под графиката. */
export function pointText(kind, point) {
  const { row } = point;
  const parts = [];
  if (row.date) {
    const [y, m, d] = String(row.date).split('-');
    parts.push(`${d}.${m}.${y}`);
  }
  let age = ageText(Number(row.chronologicalMonths ?? row.ageMonths));
  if (row.ageCorrected) age += ` (коригирана ${ageText(Number(row.ageMonths))})`;
  parts.push(age);
  if (kind === 'wflh') parts.push(`${valueText('wfa', point.y)} при ${valueText('lhfa', point.x)}`);
  else parts.push(valueText(kind, point.y));
  if (point.z !== null) parts.push(`z ${zText(point.z)}`, `${percentileText(point.p)} перцентил`);
  return parts.join(' · ');
}

/* ----------------------------------- оформление ----------------------------------- */

/** Приблизителна ширина на текст, когато няма точно измерване (екран). */
export function approxWidth(text, size, weight = 'regular') {
  let w = 0;
  for (const ch of String(text)) {
    if (/[0-9]/.test(ch)) w += 0.56;
    else if (ch === ' ') w += 0.26;
    else if (/[.,:;·()\-‑−/]/.test(ch)) w += 0.32;
    else if (/[А-ЯA-Z]/.test(ch)) w += 0.68;
    else w += 0.56;
  }
  return w * size * (weight === 'bold' ? 1.06 : weight === 'semibold' ? 1.03 : 1);
}

/**
 * Размерите на графиката. PDF: страница A4 хоризонтално, както графиките на СЗО.
 * Екран: по ширината в пиксели; по желание с дадена височина (height), умален шрифт
 * (fontScale) и без заглавие (showTitle: false) — за графики в каре, например в PDF за родителя.
 */
function geometry(mode, width, { height = 0, fontScale = 1, showTitle = true } = {}) {
  if (mode === 'pdf') {
    return {
      mode, W: 841.89, H: 595.28, unit: 'pt',
      title: { x: 110, y: 62, size: 24 }, sub: { x: 110, y: 90, size: 12.5 }, ruleX: 28, ruleY: 72,
      panel: { x: 57, y: 101, w: 728, h: 454, r: 0 },
      plot: { x: 111, y: 117, w: 598, h: 386 },
      labelCol: 32, rightNums: true,
      sizes: { num: 8, row1: 7.5, row2: 9, axisTitle: 11.5, label: 10.5, caption: 7.5 },
      rows: { row1: 10, row2: 23, title: 40 },
      yTitleX: 22,
      lineW: { minor: 0.3, major: 0.55, strong: 1.1, curve: 1.15, child: 1.35, dot: 2.7, dotStroke: 0.7 },
      footer: { y: 573, size: 9.5 },
      minMajor: 18, minMinor: 3,
    };
  }
  const k = fontScale;
  const compact = width < 600;
  const wide = width >= 780;
  const titleY = showTitle ? (compact ? 20 : 27) * k : 0;
  const subY = showTitle ? titleY + (compact ? 18 : 22) * k : 0;
  const panelY = showTitle ? subY + (compact ? 10 : 12) * k : 0;
  const gutter = (compact ? 42 : 60) * k;
  const labelCol = (compact ? 28 : 34) * k;
  const rightNums = wide ? 36 * k : 6;
  const plotW = Math.max(140, width - gutter - labelCol - rightNums);
  const top = (compact ? 10 : 14) * k;
  const bottom = (compact ? 46 : 54) * k;
  const footerGap = (compact ? 16 : 18) * k;
  const plotH = height
    ? Math.max(120, height - panelY - top - bottom - footerGap - 6)
    : Math.round(compact ? clamp(plotW * 0.95, 230, 380) : clamp(plotW * 0.6, 260, 470));
  const panelH = top + plotH + bottom;
  const footerY = panelY + panelH + footerGap;
  const size = (v) => v * k;
  return {
    mode, W: width, H: footerY + 6, unit: 'px', compact,
    title: { x: 2, y: titleY, size: size(compact ? 16 : 21) }, sub: { x: 2, y: subY, size: size(compact ? 12 : 13.5) }, ruleX: 0, ruleY: titleY + 7 * k,
    panel: { x: 0, y: panelY, w: width, h: panelH, r: 10 * k },
    plot: { x: gutter, y: panelY + top, w: plotW, h: plotH },
    labelCol, rightNums: wide,
    sizes: compact
      ? { num: size(10), row1: size(9.5), row2: size(10.5), axisTitle: size(11), label: size(11), caption: size(9) }
      : { num: size(11), row1: size(10), row2: size(11.5), axisTitle: size(12.5), label: size(12.5), caption: size(10) },
    rows: compact ? { row1: size(12), row2: size(25), title: size(40) } : { row1: size(13), row2: size(28), title: size(46) },
    yTitleX: size(compact ? 11 : 16),
    lineW: { minor: 0.6 * k, major: 1 * k, strong: 1.7 * k, curve: 1.9 * k, child: 2 * k, dot: (compact ? 3.6 : 4) * k, dotStroke: 1.2 * k },
    footer: { y: footerY, size: size(compact ? 10.5 : 11.5) },
    minMajor: (compact ? 26 : 30) * k, minMinor: 4 * k,
  };
}

/** Стъпки на вертикалната скала: надписи и гъста мрежа, както в графиките на СЗО. */
function yTicks(lo0, hi0, plotH, g, late) {
  const span = Math.max(hi0 - lo0, 1e-6);
  const steps = [0.5, 1, 2, 5, 10, 20, 50];
  const major = steps.find(s => plotH * s / span >= g.minMajor) || 50;
  const subdiv = { 0.5: 5, 1: 5, 2: 4, 5: late ? 2 : 5, 10: late ? 2 : 5, 20: 4, 50: 5 }[major];
  let minor = major / subdiv;
  if (plotH * minor / span < g.minMinor) minor = major / 2;
  if (plotH * minor / span < g.minMinor) minor = major;
  const pad = span * 0.02;
  const lo = Math.floor((lo0 - pad) / minor + 1e-9) * minor;
  const hi = Math.ceil((hi0 + pad) / minor - 1e-9) * minor;
  return { lo: Math.max(0, lo), hi, major, minor };
}

const yearWord = (n) => (n === 0 ? 'Раждане' : n === 1 ? '1 година' : `${n} години`);

/**
 * Вертикалните линии и надписите по оста x.
 * Връща { lines: [{x, level}], row1: [{x, s, v}], row2: [{x, s, short}], cap1, cap2 } в единиците на оста.
 */
function xAxis(kind, range) {
  const lines = [], row1 = [], row2 = [];
  let cap1 = 'Месеци', cap2 = '';
  if (kind === 'wflh') {
    const { from, to } = chartDomain(kind, range);
    for (let cm = from; cm <= to + 1e-9; cm++) {
      lines.push({ x: cm, level: cm === from || cm === to ? 'strong' : cm % 5 === 0 ? 'major' : 'minor' });
      if (cm % 5 === 0) row1.push({ x: cm, s: String(cm), v: cm });
    }
    return { lines, row1, row2, cap1: '', cap2: '' };
  }
  const r = RANGES[range];
  switch (r.axis) {
    case 'weeks': {
      cap1 = 'Седмици';
      for (let d = 0; d <= 91; d++) {
        const m = d / DPM;
        const wk = d % 7 === 0;
        lines.push({ x: m, level: d === 0 || d === 91 ? 'strong' : wk ? 'major' : 'minor' });
        if (wk && d > 0) row1.push({ x: m, s: String(d / 7), v: d / 7 });
      }
      row2.push({ x: 0, s: 'Раждане', short: '0' });
      break;
    }
    case 'months6': {
      for (let w = 1; w * 7 / DPM < 6 - 0.05; w++) lines.push({ x: w * 7 / DPM, level: 'minor' });
      for (let m = 0; m <= 6; m++) {
        lines.push({ x: m, level: m === 0 || m === 6 ? 'strong' : 'major' });
        if (m > 0 && m < 6) row1.push({ x: m, s: String(m), v: m });
      }
      row2.push({ x: 0, s: 'Раждане', short: '0' }, { x: 6, s: '6 месеца', short: '6 м.' });
      break;
    }
    case 'months':
    case 'months2': {
      const every = r.axis === 'months2' ? 2 : 1;
      for (let m = Math.ceil(r.from); m <= r.to; m++) {
        const inYear = m % 12;
        const edge = m === r.from || m === r.to;
        lines.push({ x: m, level: inYear === 0 || edge ? 'strong' : r.axis === 'months2' ? 'minor' : 'major' });
        if (inYear && inYear % every === 0) row1.push({ x: m, s: String(inYear), v: inYear });
        if (!inYear) row2.push({ x: m, s: yearWord(m / 12), short: m ? `${m / 12} г.` : '0' });
      }
      break;
    }
    case 'quarters': {
      cap2 = 'Години';
      const monthly = r.to - r.from <= 72;
      for (let m = r.from; m <= r.to; m++) {
        const inYear = m % 12;
        if (!inYear) {
          lines.push({ x: m, level: 'strong' });
          row2.push({ x: m, s: String(m / 12), short: String(m / 12) });
        } else if (inYear % 3 === 0) {
          lines.push({ x: m, level: monthly ? 'major' : 'minor' });
          row1.push({ x: m, s: String(inYear), v: inYear });
        } else if (monthly) {
          lines.push({ x: m, level: 'minor' });
        }
      }
      break;
    }
    default: break;
  }
  return { lines, row1, row2, cap1, cap2 };
}

/** Раздалечава надписите на кривите вдясно, без да излизат от полето. */
function spreadLabels(items, gap, top, bottom) {
  const list = items.slice().sort((a, b) => a.y - b.y);
  for (const it of list) it.ly = clamp(it.y, top + gap / 2, bottom - gap / 2);
  for (let i = 1; i < list.length; i++) if (list[i].ly - list[i - 1].ly < gap) list[i].ly = list[i - 1].ly + gap;
  const over = list.length ? list[list.length - 1].ly - (bottom - gap / 2) : 0;
  if (over > 0) {
    list[list.length - 1].ly -= over;
    for (let i = list.length - 2; i >= 0; i--) if (list[i + 1].ly - list[i].ly < gap) list[i].ly = list[i + 1].ly - gap;
  }
  return list;
}

/**
 * Сцената на една графика.
 * opts: {
 *   kind, range, sex, display ('z' | 'p'),
 *   points — от chartPoints (празно за бланка),
 *   mode — 'pdf' (A4 хоризонтално) или 'screen' (ширина в пиксели: width),
 *   measure(text, size, weight) — точна ширина на текст (PDF); иначе приблизителна,
 *   header — редове горе вдясно (PDF): [{ s, size, weight, color }],
 *   legend — текст до знака за точките на детето,
 *   showTitle — заглавие и подзаглавие (по подразбиране да),
 *   height, fontScale — за екранния вид: дадена височина и умален шрифт (графика в каре),
 *   track — очакваният път [[x, стойност]…], пунктир,
 * }
 * Връща { width, height, ops, dots, plot }.
 */
export function buildChartScene(opts) {
  const kind = opts.kind;
  const range = opts.range;
  const sex = opts.sex === 'f' ? 'f' : 'm';
  const display = opts.display === 'p' ? 'p' : 'z';
  const mode = opts.mode === 'pdf' ? 'pdf' : 'screen';
  const measure = opts.measure || approxWidth;
  const showTitle = opts.showTitle !== false;
  const g = geometry(mode, Math.round(opts.width || 800), { height: opts.height, fontScale: opts.fontScale, showTitle });
  const late = isLate(range);
  const color = SEX_COLORS[sex];
  const ops = [];
  const add = (op) => { ops.push(op); return op; };

  const domain = chartDomain(kind, range);
  const curves = curvePaths(kind, range, sex, display, mode === 'pdf' ? 300 : Math.max(120, Math.round(g.plot.w / 2.5)));
  // Колоната с номерата на кривите е толкова широка, колкото най-дългия номер (97‑ми).
  const labelW = Math.max(...curves.map(c => measure(c.label, g.sizes.label, 'bold')));
  const needCol = Math.ceil(labelW + (mode === 'pdf' ? 8 : 10));
  if (needCol > g.labelCol) { g.plot.w -= needCol - g.labelCol; g.labelCol = needCol; }
  const points = (opts.points || []).filter(p => p.x >= domain.from - 1e-9 && p.x <= domain.to + 1e-9);
  const track = (opts.track || []).filter(([x, v]) => x >= domain.from - 1e-9 && x <= domain.to + 1e-9 && v > 0);

  // Вертикалната скала покрива кривите и точките на детето.
  let lo = Infinity, hi = -Infinity;
  for (const c of curves) for (const seg of c.segments) for (const [, v] of seg) { if (v < lo) lo = v; if (v > hi) hi = v; }
  for (const p of points) { if (p.y < lo) lo = p.y; if (p.y > hi) hi = p.y; }
  for (const [, v] of track) { if (v < lo) lo = v; if (v > hi) hi = v; }
  const ticks = yTicks(lo, hi, g.plot.h, g, late);

  const P = g.plot;
  const right = P.x + P.w;
  const X = (x) => P.x + ((x - domain.from) / (domain.to - domain.from)) * P.w;
  const Y = (v) => P.y + P.h - ((v - ticks.lo) / (ticks.hi - ticks.lo)) * P.h;
  const r2 = (v) => Math.round(v * 100) / 100;

  /* --- заглавие, както при СЗО: голямо, в цвета на пола, с линия отдолу --- */
  if (showTitle) {
    const text = `${chartTitle(kind, range)} ${SEX_WORDS[sex]}`;
    let size = g.title.size;
    const headerW = (opts.header || []).reduce((w, l) => Math.max(w, measure(l.s, l.size || 9.5, l.weight || 'regular')), 0);
    const room = (mode === 'pdf' ? g.panel.x + g.panel.w - (headerW ? headerW + 24 : 0) : g.W) - g.title.x - 4;
    const tw = measure(text, size, 'bold');
    if (tw > room) size = Math.max(mode === 'pdf' ? 15 : 13, size * room / tw);
    const w = measure(text, size, 'bold');
    add({ t: 'text', x: g.title.x, y: g.title.y, s: text, size, weight: 'bold', fill: color, cls: `wc-title wc-${sex}` });
    add({ t: 'line', x1: g.ruleX, y1: g.ruleY, x2: g.title.x + w + 6, y2: g.ruleY, stroke: color, w: mode === 'pdf' ? 0.8 : 1.2, cls: `wc-rule wc-${sex}` });
    add({ t: 'text', x: g.title.x, y: g.sub.y, s: chartSubtitle(kind, range, display), size: g.sub.size, weight: 'regular', fill: INK, cls: 'wc-ink' });
  }
  if (mode === 'pdf' && opts.header && opts.header.length) {
    let y = 40;
    for (const l of opts.header) {
      const size = l.size || 9.5;
      add({ t: 'text', x: g.panel.x + g.panel.w, y, s: l.s, size, weight: l.weight || 'regular', fill: l.color || INK, anchor: 'end' });
      y += size * 1.45;
    }
  }

  /* --- цветната рамка и бялото поле --- */
  add({ t: 'rect', x: g.panel.x, y: g.panel.y, w: g.panel.w, h: g.panel.h, fill: color, r: g.panel.r, cls: `wc-panel wc-${sex}` });
  add({ t: 'rect', x: P.x, y: P.y, w: P.w + g.labelCol, h: P.h, fill: '#ffffff', cls: 'wc-plot' });

  /* --- мрежата --- */
  const ax = xAxis(kind, range);
  const segsBy = { minor: [], major: [], strong: [] };
  // хоризонтални
  const nMinor = Math.round((ticks.hi - ticks.lo) / ticks.minor);
  for (let i = 0; i <= nMinor; i++) {
    const v = ticks.lo + i * ticks.minor;
    const y = r2(Y(v));
    const isMajor = Math.abs(v / ticks.major - Math.round(v / ticks.major)) < 1e-6;
    if (isMajor) segsBy.major.push([P.x, y, right + g.labelCol, y]);
    else segsBy.minor.push([P.x, y, right, y]);
  }
  // вертикални
  for (const l of ax.lines) {
    if (l.x < domain.from - 1e-9 || l.x > domain.to + 1e-9) continue;
    const x = r2(X(l.x));
    segsBy[l.level].push([x, P.y, x, P.y + P.h]);
  }
  // Твърде гъсти тънки линии (тесен екран) се пропускат.
  const minorV = ax.lines.filter(l => l.level === 'minor');
  if (minorV.length > 1) {
    const dx = Math.abs(X(minorV[1].x) - X(minorV[0].x));
    if (dx < 3.2) segsBy.minor = segsBy.minor.filter(s => s[1] === s[3]);
  }
  add({ t: 'lines', segs: segsBy.minor, stroke: GRID.minor, w: g.lineW.minor, cls: 'wc-grid-minor' });
  add({ t: 'lines', segs: segsBy.major, stroke: GRID.major, w: g.lineW.major, cls: 'wc-grid-major' });
  add({ t: 'lines', segs: [...segsBy.strong, [P.x, P.y, right, P.y], [P.x, P.y + P.h, right, P.y + P.h], [P.x, P.y, P.x, P.y + P.h], [right, P.y, right, P.y + P.h]], stroke: GRID.strong, w: g.lineW.strong, cls: 'wc-grid-strong' });
  add({ t: 'rect', x: P.x, y: P.y, w: P.w + g.labelCol, h: P.h, stroke: GRID.strong, sw: g.lineW.major, cls: 'wc-frame' });

  /* --- кривите на СЗО --- */
  for (const c of curves.slice().sort((a, b) => b.level - a.level)) {
    for (const seg of c.segments) {
      add({ t: 'poly', pts: seg.map(([x, v]) => [r2(X(x)), r2(Y(v))]), stroke: c.color, w: g.lineW.curve, cls: `wc-curve wc-c${c.level}` });
    }
  }

  /* --- номерата на кривите вдясно --- */
  const labelSize = g.sizes.label;
  const ends = curves.map(c => {
    const last = c.segments[c.segments.length - 1];
    const [x, v] = last[last.length - 1];
    return { c, x: X(x), y: Y(v) };
  });
  for (const it of spreadLabels(ends, labelSize * 1.05, P.y, P.y + P.h)) {
    const lx = right + 4;
    if (Math.abs(it.ly - it.y) > 1.5) {
      add({ t: 'line', x1: r2(it.x), y1: r2(it.y), x2: r2(lx - 1), y2: r2(it.ly), stroke: it.c.color, w: g.lineW.minor * 1.5, cls: `wc-leader wc-c${it.c.level}` });
    }
    add({ t: 'text', x: lx, y: r2(it.ly + labelSize * 0.36), s: it.c.label, size: labelSize, weight: 'bold', fill: it.c.color, cls: `wc-curve-label wc-c${it.c.level}` });
  }

  /* --- скалата вляво и вдясно --- */
  const numSize = g.sizes.num;
  const nMajor = Math.round((ticks.hi - ticks.lo) / ticks.major) + 2;
  const first = Math.ceil(ticks.lo / ticks.major - 1e-9) * ticks.major;
  for (let i = 0; i < nMajor; i++) {
    const v = first + i * ticks.major;
    if (v > ticks.hi + 1e-9) break;
    const y = r2(Y(v) + numSize * 0.35);
    const s = ticks.major < 1 ? comma(v, 1) : String(Math.round(v));
    add({ t: 'text', x: P.x - 6, y, s, size: numSize, weight: 'semibold', fill: '#ffffff', anchor: 'end', cls: 'wc-num' });
    if (g.rightNums) add({ t: 'text', x: right + g.labelCol + 7, y, s, size: numSize, weight: 'semibold', fill: '#ffffff', cls: 'wc-num' });
  }
  add({ t: 'text', x: g.panel.x + g.yTitleX, y: r2(P.y + P.h / 2), s: yTitle(kind, range), size: g.sizes.axisTitle, weight: 'regular', fill: '#ffffff', anchor: 'middle', rot: -90, cls: 'wc-axis-title' });

  /* --- оста x: месеци/седмици/см на първия ред, години на втория --- */
  const y1 = P.y + P.h + g.rows.row1;
  const y2 = P.y + P.h + g.rows.row2;
  const s1 = g.sizes.row1, s2 = g.sizes.row2;
  // Надписите на първия ред се разреждат (през 2, 3, 4… стойности), докато престанат да се застъпват.
  const all1 = ax.row1.filter(l => l.x >= domain.from - 1e-9 && l.x <= domain.to + 1e-9);
  const need = Math.max(0, ...all1.map(l => measure(l.s, s1, 'semibold'))) + (mode === 'pdf' ? 3 : 6);
  let row1 = [];
  for (const k of kind === 'wflh' ? [5, 10, 20] : [1, 2, 3, 4, 6, 12]) {
    const list = all1.filter(l => l.v % k === 0);
    const gap = Math.min(Infinity, ...list.slice(1).map((l, i) => Math.abs(X(l.x) - X(list[i].x))));
    if (gap >= need) { row1 = list; break; }
  }
  // Надпис вляво от полето се показва само ако се събира в рамката.
  const caption = (s, y) => {
    const x = P.x - 6;
    if (x - measure(s, g.sizes.caption, 'semibold') < g.panel.x + 2) return;
    add({ t: 'text', x: r2(x), y: r2(y), s, size: g.sizes.caption, weight: 'semibold', fill: '#ffffff', anchor: 'end', cls: 'wc-num' });
  };
  for (const l of row1) add({ t: 'text', x: r2(X(l.x)), y: r2(y1), s: l.s, size: s1, weight: 'semibold', fill: '#ffffff', anchor: 'middle', cls: 'wc-num' });
  if (ax.cap1 && row1.length) caption(ax.cap1, y1);
  const row2 = ax.row2.filter(l => l.x >= domain.from - 1e-9 && l.x <= domain.to + 1e-9);
  if (row2.length) {
    const gap = row2.length > 1 ? Math.min(...row2.slice(1).map((l, i) => X(l.x) - X(row2[i].x))) : P.w;
    const long = Math.max(...row2.map(l => measure(l.s, s2, 'bold')));
    const useShort = gap < long * 1.25 + 8;
    row2.forEach((l, i) => {
      const s = useShort ? l.short : l.s;
      // Крайните надписи не излизат извън полето.
      let anchor = 'middle', x = X(l.x);
      if (i === 0 && l.x <= domain.from + 1e-9 && !late) { anchor = 'start'; x = P.x - (mode === 'pdf' ? 3 : 4); }
      add({ t: 'text', x: r2(x), y: r2(y2), s, size: s2, weight: 'bold', fill: '#ffffff', anchor, cls: 'wc-num' });
    });
    if (ax.cap2) {
      // Първата година е точно на левия край: надписът „Години“ се отмества, за да не се слепват.
      const firstAtEdge = row2[0].x <= domain.from + 1e-9;
      const shift = firstAtEdge ? measure(useShort ? row2[0].short : row2[0].s, s2, 'bold') / 2 + 4 : 0;
      const x = P.x - 6 - shift;
      if (x - measure(ax.cap2, g.sizes.caption, 'semibold') >= g.panel.x + 2) {
        add({ t: 'text', x: r2(x), y: r2(y2), s: ax.cap2, size: g.sizes.caption, weight: 'semibold', fill: '#ffffff', anchor: 'end', cls: 'wc-num' });
      }
    }
  }
  add({ t: 'text', x: r2(P.x + P.w / 2), y: r2(P.y + P.h + g.rows.title), s: xTitle(kind, range), size: g.sizes.axisTitle, weight: 'regular', fill: '#ffffff', anchor: 'middle', cls: 'wc-axis-title' });

  /* --- очакваният път (пунктир), ако е подаден --- */
  if (track.length > 1) {
    add({ t: 'poly', pts: track.map(([x, v]) => [r2(X(x)), r2(Y(v))]), stroke: CHILD_COLOR, w: g.lineW.child, dash: mode === 'pdf' ? [3, 2.4] : [6, 5], cls: 'wc-track' });
  }

  /* --- измерванията на детето --- */
  const dots = [];
  if (points.length) {
    const pts = points.map(p => [r2(X(p.x)), r2(Y(p.y))]);
    if (pts.length > 1) add({ t: 'poly', pts, stroke: '#ffffff', w: g.lineW.child + (mode === 'pdf' ? 1.4 : 2.4), cls: 'wc-child-halo' });
    if (pts.length > 1) add({ t: 'poly', pts, stroke: CHILD_COLOR, w: g.lineW.child, cls: 'wc-child-line' });
    points.forEach((p, i) => {
      const op = add({ t: 'dot', x: pts[i][0], y: pts[i][1], r: g.lineW.dot, fill: CHILD_COLOR, stroke: '#ffffff', sw: g.lineW.dotStroke, cls: 'wc-child-dot', idx: i });
      dots.push({ x: op.x, y: op.y, point: p });
    });
  }

  /* --- източник и знак за точките --- */
  const fy = g.footer.y;
  add({ t: 'text', x: g.panel.x + g.panel.w, y: fy, s: chartSource(range), size: g.footer.size, weight: 'regular', fill: INK, anchor: 'end', cls: 'wc-ink' });
  if (opts.legend && points.length) {
    const r = g.lineW.dot;
    add({ t: 'dot', x: g.panel.x + r + 1, y: fy - g.footer.size * 0.33, r, fill: CHILD_COLOR, stroke: '#ffffff', sw: g.lineW.dotStroke, cls: 'wc-child-dot' });
    add({ t: 'text', x: g.panel.x + 2 * r + 6, y: fy, s: opts.legend, size: g.footer.size, weight: 'regular', fill: INK, cls: 'wc-ink' });
  }

  return { width: g.W, height: g.H, ops, dots, plot: { ...P, labelCol: g.labelCol }, ticks, compact: !!g.compact };
}

/* ----------------------------------- SVG ----------------------------------- */

const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const WEIGHTS = { regular: 400, semibold: 600, bold: 700 };

/**
 * Сцената като SVG текст. Цветовете са атрибути, а класовете (wc-…) позволяват на стиловете
 * на приложението да ги сменят за тъмната тема. Точките на детето имат data-idx и tabindex,
 * за да се показват подробностите при посочване, докосване или с клавиатурата.
 */
export function sceneToSvg(scene, { className = 'who-chart', label = '' } = {}) {
  const out = [];
  for (const op of scene.ops) {
    const cls = op.cls ? ` class="${op.cls}"` : '';
    switch (op.t) {
      case 'rect':
        out.push(`<rect${cls} x="${op.x}" y="${op.y}" width="${op.w}" height="${op.h}"${op.r ? ` rx="${op.r}"` : ''} fill="${op.fill || 'none'}"${op.stroke ? ` stroke="${op.stroke}" stroke-width="${op.sw || 1}"` : ''}/>`);
        break;
      case 'line':
        out.push(`<line${cls} x1="${op.x1}" y1="${op.y1}" x2="${op.x2}" y2="${op.y2}" stroke="${op.stroke}" stroke-width="${op.w}"/>`);
        break;
      case 'lines':
        if (op.segs.length) out.push(`<path${cls} d="${op.segs.map(s => `M${s[0]} ${s[1]}L${s[2]} ${s[3]}`).join('')}" stroke="${op.stroke}" stroke-width="${op.w}" fill="none" shape-rendering="crispEdges"/>`);
        break;
      case 'poly': {
        const dash = op.dash ? ` stroke-dasharray="${op.dash.join(' ')}"` : '';
        out.push(`<path${cls} d="M${op.pts.map(p => `${p[0]} ${p[1]}`).join('L')}" stroke="${op.stroke}" stroke-width="${op.w}"${dash} fill="none" stroke-linejoin="round" stroke-linecap="round"/>`);
        break;
      }
      case 'dot': {
        const data = op.idx === undefined ? '' : ` data-idx="${op.idx}" tabindex="0"${op.title ? ` aria-label="${esc(op.title)}"` : ''}`;
        const title = op.title ? `<title>${esc(op.title)}</title>` : '';
        out.push(`<circle${cls}${data} cx="${op.x}" cy="${op.y}" r="${op.r}" fill="${op.fill}" stroke="${op.stroke}" stroke-width="${op.sw}">${title}</circle>`);
        break;
      }
      case 'text': {
        const anchor = op.anchor && op.anchor !== 'start' ? ` text-anchor="${op.anchor}"` : '';
        const rot = op.rot ? ` transform="rotate(${op.rot} ${op.x} ${op.y})"` : '';
        out.push(`<text${cls} x="${op.x}" y="${op.y}" font-size="${op.size}" font-weight="${WEIGHTS[op.weight] || 400}" fill="${op.fill}"${anchor}${rot}>${esc(op.s)}</text>`);
        break;
      }
      default: break;
    }
  }
  const aria = label ? ` role="img" aria-label="${esc(label)}"` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" class="${className}" viewBox="0 0 ${scene.width} ${scene.height}" width="${scene.width}" height="${scene.height}"${aria}>${out.join('')}</svg>`;
}
