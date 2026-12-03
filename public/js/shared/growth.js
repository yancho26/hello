/* Оценка на растежа по стандартите на СЗО (метод LMS).
 *
 * z = ((X/M)^L − 1) / (L·S),  а при L = 0:  z = ln(X/M) / S
 * Обратно:  X = M·(1 + L·S·z)^(1/L)
 *
 * За индикаторите, базирани на тегло, СЗО прилага корекция извън ±3 SD,
 * защото разпределението там е силно скосено — реализирана е в zScore(). */

import { WHO_TABLES } from './who-data.js';
import { ageInMonthsExact, DAYS_PER_MONTH } from './dates.js';
import { assessBloodPressure } from './bp.js';
import { table } from './table.js';

/* ------------------------ коригирана възраст при недоносеност ------------------------
 *
 * При родено преди срок дете растежът се оценява по коригирана възраст —
 * хронологичната възраст минус седмиците, недостигащи до 40-а гестационна
 * седмица. Практиката е на Американската академия по педиатрия и на
 * европейските дружества: корекция до навършени 24 месеца (при много
 * недоносени — до 36).
 *
 * Имунизациите, обратно, се прилагат по ХРОНОЛОГИЧНА възраст — недоносеното
 * дете получава ваксините си на същата календарна възраст като доносеното.
 * Смесването на двете е класическа грешка, затова корекцията тук се прилага
 * само към растежа. */

export const PRETERM_WEEKS = 37;
export const CORRECT_UNTIL_MONTHS = 24;

export function isPreterm(gestWeeks) {
  return Number.isFinite(gestWeeks) && gestWeeks > 0 && gestWeeks < PRETERM_WEEKS;
}

/** Колко месеца се изваждат от хронологичната възраст. */
export function correctionMonths(gestWeeks) {
  if (!isPreterm(gestWeeks)) return 0;
  return ((40 - gestWeeks) * 7) / DAYS_PER_MONTH;
}

/**
 * Коригирана възраст за оценка на растежа.
 * @returns {{months, corrected, beforeTerm}} — `corrected` показва дали е приложена
 *   корекция; `beforeTerm` е вярно, ако детето още не е достигнало term-еквивалент,
 *   когато стандартите на СЗО не са приложими.
 */
export function growthAge(chronologicalMonths, gestWeeks) {
  if (!isPreterm(gestWeeks) || chronologicalMonths > CORRECT_UNTIL_MONTHS) {
    return { months: chronologicalMonths, corrected: false, beforeTerm: false };
  }
  const months = chronologicalMonths - correctionMonths(gestWeeks);
  return { months: Math.max(0, months), corrected: true, beforeTerm: months < 0 };
}

/* Границите на таблиците в месеци. Стандартите 0–5 г. на СЗО са по дни до 1856-ия ден;
 * на 731-ия ден дължината (легнало) се сменя с ръст (изправено) — и за ИТМ. */
export const END_0_5 = 1856 / DAYS_PER_MONTH;
export const LENGTH_TO_HEIGHT = 730.5 / DAYS_PER_MONTH;

/** Дефиниция на показателите, които приложението следи. */
export const INDICATORS = table({
  weight: {
    key: 'weight', label: 'Тегло за възраст', short: 'Тегло', unit: 'кг', decimals: 3,
    sets: [{ table: 'wfa', from: 0, to: END_0_5 }],
    weightBased: true, maxAgeMonths: 60,
    hint: 'Стандартът на СЗО за тегло е до 5-годишна възраст. След това се следи ИТМ.',
  },
  height: {
    key: 'height', label: 'Дължина / ръст за възраст', short: 'Ръст', unit: 'см', decimals: 1,
    sets: [{ table: 'lfa', from: 0, to: LENGTH_TO_HEIGHT }, { table: 'hfa', from: LENGTH_TO_HEIGHT, to: END_0_5 }, { table: 'hfa5', from: END_0_5, to: 228 }],
    weightBased: false, maxAgeMonths: 228,
  },
  bmi: {
    key: 'bmi', label: 'Индекс на телесна маса за възраст', short: 'ИТМ', unit: 'кг/м²', decimals: 2,
    sets: [{ table: 'bfal', from: 0, to: LENGTH_TO_HEIGHT }, { table: 'bfah', from: LENGTH_TO_HEIGHT, to: END_0_5 }, { table: 'bfa5', from: END_0_5, to: 228 }],
    weightBased: true, maxAgeMonths: 228, derived: true,
  },
  head: {
    key: 'head', label: 'Обиколка на главата за възраст', short: 'Глава', unit: 'см', decimals: 1,
    sets: [{ table: 'hcfa', from: 0, to: END_0_5 }],
    weightBased: false, maxAgeMonths: 60,
    hint: 'Стандартът на СЗО за обиколка на главата е до 5-годишна възраст.',
  },
});

/** Таблиците, при които стойността зависи от теглото — за тях важи корекцията на СЗО извън ±3 SD. */
export const WEIGHT_BASED_TABLES = new Set(['wfa', 'wfa5', 'bfal', 'bfah', 'bfa5', 'wfl', 'wfh']);

/** Възрастта в месеци → стойността по оста x на таблицата (дни или месеци). */
export function tableX(tableKey, ageMonths) {
  const t = WHO_TABLES[tableKey];
  return t && t.x === 'day' ? ageMonths * DAYS_PER_MONTH : ageMonths;
}

/** Обхватът на таблица по нейната ос x: [първи ред, последен ред]. */
export function tableDomain(tableKey, sex) {
  const rows = WHO_TABLES[tableKey]?.[sex === 'f' ? 'f' : 'm'];
  return rows && rows.length ? [rows[0][0], rows[rows.length - 1][0]] : null;
}

/**
 * L, M, S от таблица на СЗО при стойност x по нейната ос (ден, месец или см) — линейна
 * интерполация между съседните редове; извън таблицата се взима крайният ред.
 */
export function lmsFromTable(tableKey, sex, x) {
  const rows = WHO_TABLES[tableKey]?.[sex === 'f' ? 'f' : 'm'];
  if (!rows || !rows.length || !Number.isFinite(x)) return null;
  const first = rows[0], last = rows[rows.length - 1];
  if (x <= first[0]) return { L: first[1], M: first[2], S: first[3] };
  if (x >= last[0]) return { L: last[1], M: last[2], S: last[3] };
  let lo = 0, hi = rows.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (rows[mid][0] <= x) lo = mid; else hi = mid;
  }
  const a = rows[lo], b = rows[hi];
  const t = (x - a[0]) / (b[0] - a[0]);
  return {
    L: a[1] + (b[1] - a[1]) * t,
    M: a[2] + (b[2] - a[2]) * t,
    S: a[3] + (b[3] - a[3]) * t,
  };
}

/**
 * Коя таблица важи за показател на дадена възраст (в месеци); null — извън стандарта.
 * Интервалите са [от, до), а последният включва и горната граница: на навършени 24 месеца
 * вече се мери ръст (изправено), както в таблиците на СЗО.
 */
export function tableKeyFor(indicatorKey, ageMonths) {
  const ind = INDICATORS[indicatorKey];
  if (!ind || !Number.isFinite(ageMonths) || ageMonths < 0) return null;
  const sets = ind.sets;
  for (let i = 0; i < sets.length; i++) {
    const set = sets[i];
    const last = i === sets.length - 1;
    if (ageMonths >= set.from - 1e-9 && (ageMonths < set.to - 1e-9 || (last && ageMonths <= set.to + 0.001))) return set.table;
  }
  return null;
}

/** L, M, S на точна възраст в месеци. */
export function lmsAt(indicatorKey, sex, ageMonths) {
  const key = tableKeyFor(indicatorKey, ageMonths);
  return key ? lmsFromTable(key, sex, tableX(key, ageMonths)) : null;
}

/** Стойността на измерването при даден z-скор. */
export function valueAtZ(lms, z) {
  const { L, M, S } = lms;
  if (Math.abs(L) < 1e-7) return M * Math.exp(S * z);
  return M * Math.pow(1 + L * S * z, 1 / L);
}

/**
 * z-скор при дадени L, M, S. При показателите, базирани на тегло, СЗО прилага корекция извън
 * ±3 SD, защото разпределението там е силно скосено.
 */
export function zFromLms(lms, value, weightBased = false) {
  if (!lms || !(value > 0)) return null;
  const { L, M, S } = lms;
  let z = Math.abs(L) < 1e-7
    ? Math.log(value / M) / S
    : (Math.pow(value / M, L) - 1) / (L * S);
  if (weightBased) {
    if (z > 3) {
      const sd3 = valueAtZ(lms, 3), sd2 = valueAtZ(lms, 2);
      z = 3 + (value - sd3) / (sd3 - sd2);
    } else if (z < -3) {
      const sd3 = valueAtZ(lms, -3), sd2 = valueAtZ(lms, -2);
      z = -3 + (value - sd3) / (sd2 - sd3);
    }
  }
  return z;
}

/** z-скор на измерена стойност. Връща null при липса на стандарт за възрастта. */
export function zScore(indicatorKey, sex, ageMonths, value) {
  const lms = lmsAt(indicatorKey, sex, ageMonths);
  if (!lms || !(value > 0)) return null;
  return zFromLms(lms, value, INDICATORS[indicatorKey].weightBased);
}

/** Функция на стандартното нормално разпределение — приближение на Abramowitz–Stegun. */
export function normalCdf(z) {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989422804014327 * Math.exp(-z * z / 2);
  let p = d * t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z > 0 ? 1 - p : p;
}

export function percentileFromZ(z) {
  return normalCdf(z) * 100;
}

/** „72‑ри“: българско поредно число, с неразделящо тире (U+2011) — да не се пренася (версия 4.16). */
export function ordinalBg(n) {
  const v = Math.round(n);
  const t = v % 100;
  const d = v % 10;
  const end = t >= 11 && t <= 19 ? 'и' : d === 1 ? 'ви' : d === 2 ? 'ри' : d === 3 || d === 4 ? 'ти' : d === 7 || d === 8 ? 'ми' : 'и';
  return `${v}‑${end}`;
}

/** Перцентилът като текст: „под 1‑ви“, „над 99‑и“, „72‑ри“. */
export function percentileText(p) {
  if (p === null || p === undefined) return '';
  if (p < 1) return 'под 1‑ви';
  if (p > 99) return 'над 99‑и';
  return ordinalBg(p);
}

/** z със знак и запетая: „+1,5“, „−0,7“, „0“. */
export function zText(z) {
  if (z === null || z === undefined) return '';
  if (Math.abs(z) < 0.05) return '0';
  return `${z > 0 ? '+' : '−'}${Math.abs(z).toFixed(1).replace('.', ',')}`;
}

/** Пълна оценка на едно измерване. */
export function assess(indicatorKey, sex, ageMonths, value) {
  const z = zScore(indicatorKey, sex, ageMonths, value);
  if (z === null) return null;
  return {
    z,
    percentile: percentileFromZ(z),
    label: interpret(indicatorKey, z, ageMonths),
    severity: severity(indicatorKey, z, ageMonths),
  };
}

/* Праговете на СЗО за ИТМ се различават по възраст: до 5 години наднорменото
 * тегло започва при +2 SD, а затлъстяването при +3 SD; от 5 години нагоре —
 * съответно при +1 SD и +2 SD. */

/** Клинично тълкуване по праговете на СЗО. */
export function interpret(indicatorKey, z, ageMonths = 0) {
  if (indicatorKey === 'weight') {
    if (z < -3) return 'тежко поднормено тегло';
    if (z < -2) return 'поднормено тегло';
    if (z > 2) return 'тегло над стандарта — оценете ИТМ';
    return 'в норма';
  }
  if (indicatorKey === 'height') {
    if (z < -3) return 'тежко изоставане в растежа';
    if (z < -2) return 'нисък ръст за възрастта';
    if (z > 3) return 'висок ръст за възрастта';
    return 'в норма';
  }
  if (indicatorKey === 'bmi') {
    const under5 = ageMonths <= 60;
    if (z < -3) return under5 ? 'тежко изтощение' : 'тежко поднормено хранене';
    if (z < -2) return under5 ? 'изтощение' : 'поднормено хранене';
    if (under5) {
      if (z > 3) return 'затлъстяване';
      if (z > 2) return 'наднормено тегло';
      if (z > 1) return 'риск от наднормено тегло';
    } else {
      if (z > 2) return 'затлъстяване';
      if (z > 1) return 'наднормено тегло';
    }
    return 'в норма';
  }
  if (indicatorKey === 'head') {
    if (z < -2) return 'микроцефалия — изисква оценка';
    if (z > 2) return 'макроцефалия — изисква оценка';
    return 'в норма';
  }
  return '';
}

/** 0 — норма, 1 — за наблюдение, 2 — изисква действие. */
export function severity(indicatorKey, z, ageMonths = 0) {
  const a = Math.abs(z);
  if (indicatorKey === 'bmi') {
    const overweightAt = ageMonths <= 60 ? 2 : 1;
    if (z > overweightAt + 1 || z < -3) return 2;
    if (z > overweightAt || z < -2) return 2;
    if (z > overweightAt - 1 || z < -1.5) return 1;
    return 0;
  }
  // Висок ръст до +3 SD е в нормата на СЗО — само за наблюдение; над +3 SD изисква оценка.
  if (indicatorKey === 'height' && z > 0) {
    if (z > 3) return 2;
    if (z > 2) return 1;
    return 0;
  }
  if (a > 2) return 2;
  if (a > 1.5) return 1;
  return 0;
}

/** ИТМ от тегло (кг) и ръст (см). */
export function bmi(weightKg, heightCm) {
  if (!(weightKg > 0) || !(heightCm > 0)) return null;
  const m = heightCm / 100;
  return weightKg / (m * m);
}

/** Обработва списък с измервания и добавя възраст, ИТМ, налягане и оценки. */
export function analyseMeasurements(patient, measurements) {
  const sex = patient.sex === 'f' ? 'f' : 'm';
  const gestWeeks = patient.birth ? Number(patient.birth.gestWeeks) : null;

  return (measurements || [])
    .slice()
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .map(m => {
      const chronological = ageInMonthsExact(patient.birthDate, m.date);
      const age = growthAge(chronological, gestWeeks);
      const ageMonths = age.months;

      const row = {
        ...m,
        ageMonths,
        chronologicalMonths: chronological,
        ageCorrected: age.corrected,
        beforeTerm: age.beforeTerm,
        assessments: {},
      };

      // Преди достигане на термин стандартите на СЗО не важат — за тези
      // измервания се показват само стойностите, без перцентили.
      if (age.beforeTerm) return row;

      if (m.weight > 0) row.assessments.weight = assess('weight', sex, ageMonths, m.weight);
      if (m.height > 0) row.assessments.height = assess('height', sex, ageMonths, m.height);
      if (m.head > 0) row.assessments.head = assess('head', sex, ageMonths, m.head);
      if (m.weight > 0 && m.height > 0) {
        row.bmi = bmi(m.weight, m.height);
        row.assessments.bmi = assess('bmi', sex, ageMonths, row.bmi);
      }
      if (m.systolic > 0 && m.diastolic > 0) {
        row.assessments.bp = assessBloodPressure(sex, chronological / 12, m.systolic, m.diastolic);
      }
      return row;
    });
}

/* ------------------------- изоставане в растежа ---------------------------
 *
 * Праговете следват указанието на NICE „Faltering growth: recognition and
 * management“ (NG75). Един „перцентилен интервал“ на растежните карти
 * съответства на две трети от стандартното отклонение (0.67 z), затова
 * спадът се измерва директно в z-единици.
 *
 * Колко интервала будят тревога зависи от теглото при раждане:
 *   под 9-и перцентил      → спад с 1 интервал
 *   между 9-и и 91-ви      → спад с 2 интервала
 *   над 91-ви перцентил    → спад с 3 интервала
 * Отделен повод за оценка е тегло под 2-ри перцентил за възрастта.
 */

export const CENTILE_SPACE_Z = 2 / 3;
const Z_9TH = -1.3408;
const Z_91ST = 1.3408;
const Z_2ND = -2.0537;

/** Колко перцентилни интервала спад са повод за тревога при това тегло при раждане. */
export function falteringThresholdSpaces(birthWeightZ) {
  if (birthWeightZ === null || birthWeightZ === undefined || !Number.isFinite(birthWeightZ)) return 2;
  if (birthWeightZ < Z_9TH) return 1;
  if (birthWeightZ > Z_91ST) return 3;
  return 2;
}

/**
 * Търси изоставане в растежа и други находки в поредицата измервания.
 * @returns {Array<{type, severity, title, detail}>}
 */
export function growthConcerns(patient, analysed) {
  const findings = [];
  const rows = (analysed || []).filter(r => !r.beforeTerm);
  if (!rows.length) return findings;

  const sex = patient.sex === 'f' ? 'f' : 'm';
  const birth = patient.birth || {};

  // Тегло при раждане — определя прага за спад.
  let birthWeightZ = null;
  if (birth.weight > 0) {
    const gestWeeks = Number(birth.gestWeeks);
    // При недоносено тегло при раждане не се сравнява със стандарта за термин.
    if (!isPreterm(gestWeeks)) birthWeightZ = zScore('weight', sex, 0, Number(birth.weight));
  }
  const thresholdSpaces = falteringThresholdSpaces(birthWeightZ);

  const weights = rows.filter(r => r.assessments.weight);
  if (weights.length >= 2) {
    const latest = weights[weights.length - 1];
    let peak = weights[0];
    for (const r of weights.slice(0, -1)) {
      if (r.assessments.weight.z > peak.assessments.weight.z) peak = r;
    }
    const drop = peak.assessments.weight.z - latest.assessments.weight.z;
    const spaces = drop / CENTILE_SPACE_Z;
    if (spaces >= thresholdSpaces) {
      findings.push({
        type: 'weight_faltering',
        severity: 2,
        title: 'Изоставане в наддаването на тегло',
        detail: `Теглото е паднало с ${spaces.toFixed(1)} перцентилни интервала спрямо `
          + `най-високата стойност (${formatDateLike(peak.date)}). При тегло при раждане `
          + `${birthWeightZ === null ? 'извън обхвата на сравнение' : describeCentile(birthWeightZ)} `
          + `прагът за оценка е ${thresholdSpaces} ${thresholdSpaces === 1 ? 'интервал' : 'интервала'} (NICE NG75).`,
        spaces, from: peak.date, to: latest.date,
      });
    }
  }

  // Текущо тегло под 2-ри перцентил.
  const last = weights[weights.length - 1];
  if (last && last.assessments.weight.z < Z_2ND) {
    findings.push({
      type: 'weight_below_2nd',
      severity: 2,
      title: 'Тегло под 2-ри перцентил',
      detail: `Последното измерване е на ${Math.round(last.assessments.weight.percentile * 10) / 10}-и `
        + 'перцентил за възрастта — повод за клинична оценка независимо от динамиката.',
    });
  }

  // Обиколка на главата — рязко пресичане на перцентили и в двете посоки.
  const heads = rows.filter(r => r.assessments.head);
  if (heads.length >= 2) {
    const first = heads[0].assessments.head.z;
    const lastHead = heads[heads.length - 1].assessments.head.z;
    const change = lastHead - first;
    if (Math.abs(change) >= 2 * CENTILE_SPACE_Z) {
      findings.push({
        type: 'head_crossing',
        severity: 2,
        title: change > 0 ? 'Ускорен растеж на обиколката на главата' : 'Изоставане в обиколката на главата',
        detail: `Пресечени са ${(Math.abs(change) / CENTILE_SPACE_Z).toFixed(1)} перцентилни интервала `
          + 'между първото и последното измерване — изисква оценка.',
      });
    }
  }

  // Бързо покачване на ИТМ — ранен белег за наднормено тегло.
  const bmis = rows.filter(r => r.assessments.bmi);
  if (bmis.length >= 2) {
    const lastBmi = bmis[bmis.length - 1];
    const yearAgo = bmis.filter(r => lastBmi.ageMonths - r.ageMonths >= 9);
    if (yearAgo.length) {
      const ref = yearAgo[yearAgo.length - 1];
      const rise = lastBmi.assessments.bmi.z - ref.assessments.bmi.z;
      if (rise >= 2 * CENTILE_SPACE_Z && lastBmi.assessments.bmi.z > 0) {
        findings.push({
          type: 'bmi_rise',
          severity: 1,
          title: 'Бързо покачване на индекса на телесна маса',
          detail: `ИТМ се е покачил с ${(rise / CENTILE_SPACE_Z).toFixed(1)} перцентилни интервала `
            + 'от предходната година — повод за разговор за хранене и движение.',
        });
      }
    }
  }

  // Отклонения в последното измерване по стандартните прагове на СЗО.
  const lastRow = rows[rows.length - 1];
  for (const [key, a] of Object.entries(lastRow.assessments)) {
    if (!a || key === 'bp' || a.severity < 2) continue;
    findings.push({
      type: 'indicator_' + key,
      severity: 2,
      title: `${INDICATORS[key] ? INDICATORS[key].short : key}: ${a.label}`,
      detail: `Последно измерване — ${percentileText(a.percentile)} перцентил (z ${zText(a.z)}).`,
    });
  }
  if (lastRow.assessments.bp && lastRow.assessments.bp.severity >= 1) {
    findings.push({
      type: 'blood_pressure',
      severity: lastRow.assessments.bp.severity,
      title: 'Артериално налягане — ' + lastRow.assessments.bp.label,
      detail: `Измерено ${lastRow.systolic}/${lastRow.diastolic} mmHg при скринингов праг `
        + `${lastRow.assessments.bp.threshold.systolic}/${lastRow.assessments.bp.threshold.diastolic} mmHg`
        + (lastRow.assessments.bp.which ? ` — над прага е ${lastRow.assessments.bp.which}` : '')
        + '. Единично измерване не поставя диагноза: потвърдете с повторни измервания '
        + 'в поне два отделни дни и сверете с пълните перцентилни таблици, които отчитат и ръста.',
    });
  }

  return findings;
}

/* При недоносено дете теглото при раждане не се сравнява със стандарта за
 * доносени, затова прагът остава по подразбиране — два перцентилни интервала. */
function describeCentile(z) {
  if (z < Z_9TH) return 'под 9-и перцентил';
  if (z > Z_91ST) return 'над 91-ви перцентил';
  return 'между 9-и и 91-ви перцентил';
}

function formatDateLike(iso) {
  if (!iso) return '';
  const [y, m, d] = String(iso).split('-');
  return `${d}.${m}.${y}`;
}

/* --------------------------- прогнозен ръст --------------------------------
 *
 * Целеви (средно родителски) ръст по класическата формула на Tanner:
 * при момче — средното от ръстовете на родителите плюс 6.5 см, при момиче —
 * минус 6.5 см. Границите ±8.5 см покриват около 95% от децата. */
export function midParentalHeight(sex, motherCm, fatherCm) {
  const m = Number(motherCm), f = Number(fatherCm);
  if (!(m > 100) || !(f > 100)) return null;
  const mid = (m + f) / 2 + (sex === 'f' ? -6.5 : 6.5);
  return { target: mid, low: mid - 8.5, high: mid + 8.5 };
}

/** Перцентилни криви за графика: за всеки перцентил — точки по възраст. */
export const CHART_PERCENTILES = [
  { p: 3, z: -1.8807936081512509, major: false },
  { p: 15, z: -1.0364333894937898, major: false },
  { p: 50, z: 0, major: true },
  { p: 85, z: 1.0364333894937898, major: false },
  { p: 97, z: 1.8807936081512509, major: false },
];

/**
 * Точки за перцентилните криви на показател в даден възрастов диапазон.
 * @returns {Array<{p:number, z:number, points:Array<[ageMonths, value]>}>}
 */
export function percentileCurves(indicatorKey, sex, fromMonths, toMonths, steps = 60) {
  const ind = INDICATORS[indicatorKey];
  if (!ind) return [];
  const lo = Math.max(0, fromMonths);
  const hi = Math.min(ind.maxAgeMonths, toMonths);
  if (hi <= lo) return [];
  const step = (hi - lo) / steps;

  return CHART_PERCENTILES.map(({ p, z, major }) => {
    const points = [];
    for (let i = 0; i <= steps; i++) {
      const age = lo + step * i;
      const lms = lmsAt(indicatorKey, sex, age);
      if (!lms) continue;
      points.push([age, valueAtZ(lms, z)]);
    }
    return { p, z, major, points };
  }).filter(c => c.points.length > 1);
}
