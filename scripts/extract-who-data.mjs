#!/usr/bin/env node
/* Извлича таблиците на СЗО за растежа (L, M, S) от официалните xlsx файлове и записва
 * public/js/shared/who-data.js. Използва се при разработка; резултатът се пази в хранилището.
 *
 *   node scripts/extract-who-data.mjs <папка> [--download]
 *
 * С --download първо изтегля файловете от cdn.who.int в <папка>. Без него очаква да са там,
 * под имената от FILES по-долу. Файловете не се добавят в хранилището.
 *
 * Използват се „разширените“ таблици на СЗО — по дни за стандартите 0–5 г. (2006), по 0,1 см
 * за тегло за дължина и ръст и по месеци за референтните стойности 5–19 г. (2007). Дневните
 * таблици се прореждат: остава всеки ред, без който линейната интерполация между съседните би
 * дала стойност, различаваща се с повече от TOLERANCE от таблицата при z от −3 до +3. Така
 * данните са около 30 KB, а всяка стойност в таблицата на СЗО се възпроизвежда до 0,01 %.
 *
 * Пише и test/fixtures/who-reference.json — стойности при z = −3, −2, 0, +2, +3, взети направо
 * от колоните SD на СЗО, с които тестовете сверяват кривите и z-скоровете. */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const OUT = path.join(ROOT, 'public/js/shared/who-data.js');
const FIXTURE = path.join(ROOT, 'test/fixtures/who-reference.json');
const TOLERANCE = 1e-4;

const CDN = 'https://cdn.who.int/media/docs/default-source/child-growth/';
const STD = CDN + 'child-growth-standards/indicators/';
const REF = CDN + 'growth-reference-5-19-years/';

/* Ключ → файл в папката и адресът на СЗО ({s} е boys или girls). */
const FILES = {
  wfa: ['wfa-{s}.xlsx', STD + 'weight-for-age/expanded-tables/wfa-{s}-zscore-expanded-tables.xlsx'],
  lhfa: ['lhfa-{s}.xlsx', STD + 'length-height-for-age/expandable-tables/lhfa-{s}-zscore-expanded-tables.xlsx'],
  hcfa: ['hcfa-{s}.xlsx', STD + 'head-circumference-for-age/expanded-tables/hcfa-{s}-zscore-expanded-tables.xlsx'],
  bfa: ['bfa-{s}.xlsx', STD + 'body-mass-index-for-age/expanded-tables/bfa-{s}-zscore-expanded-tables.xlsx'],
  wfl: ['wfl-{s}.xlsx', STD + 'weight-for-length-height/expanded-tables/wfl-{s}-zscore-expanded-table.xlsx'],
  wfh: ['wfh-{s}.xlsx', STD + 'weight-for-length-height/expanded-tables/wfh-{s}-zscore-expanded-tables.xlsx'],
  hfa5: ['hfa5-{s}.xlsx', REF + 'height-for-age-(5-19-years)/hfa-{s}-z-who-2007-exp.xlsx'],
  bfa5: ['bfa5-{s}.xlsx', REF + 'bmi-for-age-(5-19-years)/bmi-{s}-z-who-2007-exp.xlsx'],
  // На страницата на СЗО файловете за тегло 5–10 г. са с имена „hfa-…“, но съдържат тегло.
  wfa5: ['wfa5-{s}.xlsx', {
    boys: REF + 'weight-for-age-(5-10-years)/hfa-boys-z-who-2007-exp_0ff9c43c-8cc0-4c23-9fc6-81290675e08b.xlsx',
    girls: REF + 'weight-for-age-(5-10-years)/hfa-girls-z-who-2007-exp_7ea58763-36a2-436d-bef0-7fcfbadd2820.xlsx',
  }],
};

/* Таблиците в who-data.js. Дължината и ИТМ при СЗО сменят таблицата на 731-ия ден: до 2 години
 * детето се мери легнало (дължина), след това — изправено (ръст), с разлика около 0,7 см. */
const TABLES = [
  { key: 'wfa', file: 'wfa', x: 'day', label: 'Тегло за възраст, 0–5 г.' },
  { key: 'lfa', file: 'lhfa', x: 'day', to: 730, label: 'Дължина за възраст, 0–2 г.' },
  { key: 'hfa', file: 'lhfa', x: 'day', from: 731, label: 'Ръст за възраст, 2–5 г.' },
  { key: 'hcfa', file: 'hcfa', x: 'day', label: 'Обиколка на главата за възраст, 0–5 г.' },
  { key: 'bfal', file: 'bfa', x: 'day', to: 730, label: 'ИТМ за възраст (по дължина), 0–2 г.' },
  { key: 'bfah', file: 'bfa', x: 'day', from: 731, label: 'ИТМ за възраст (по ръст), 2–5 г.' },
  { key: 'wfl', file: 'wfl', x: 'cm', label: 'Тегло за дължина, 45–110 см' },
  { key: 'wfh', file: 'wfh', x: 'cm', label: 'Тегло за ръст, 65–120 см' },
  { key: 'hfa5', file: 'hfa5', x: 'month', label: 'Ръст за възраст, 5–19 г. (2007)' },
  { key: 'bfa5', file: 'bfa5', x: 'month', label: 'ИТМ за възраст, 5–19 г. (2007)' },
  { key: 'wfa5', file: 'wfa5', x: 'month', label: 'Тегло за възраст, 5–10 г. (2007)' },
];

/* ------------------------------- xlsx ------------------------------- */

function readSheet(file) {
  const unzip = (entry) => execFileSync('unzip', ['-p', file, entry], { maxBuffer: 1 << 28 }).toString('utf8');
  let shared = [];
  try {
    shared = [...unzip('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)]
      .map(m => [...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(t => t[1]).join('').trim());
  } catch { /* таблица без текстови клетки */ }
  const rows = [];
  for (const rm of unzip('xl/worksheets/sheet1.xml').matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells = {};
    for (const cm of rm[1].matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const v = (cm[3] || '').match(/<v>([\s\S]*?)<\/v>/);
      if (v) cells[cm[1]] = / t="s"/.test(cm[2]) ? shared[+v[1]] : Number(v[1]);
    }
    rows.push(cells);
  }
  return rows;
}

/** Редовете като { x, L, M, S, sd: { '-3': …, … } }, по заглавията на колоните. */
function parseTable(file) {
  const [header, ...body] = readSheet(file);
  const col = {};
  for (const [c, name] of Object.entries(header)) col[String(name).trim().toLowerCase()] = c;
  const xCol = col.day || col.length || col.height || col.month;
  if (!xCol || !col.l || !col.m || !col.s) throw new Error(`${path.basename(file)}: липсват колони — ${JSON.stringify(header)}`);
  const sdCols = { '-3': col.sd3neg, '-2': col.sd2neg, 0: col.sd0, 2: col.sd2, 3: col.sd3 };
  return body.map(r => ({
    x: Math.round(r[xCol] * 10) / 10, L: r[col.l], M: r[col.m], S: r[col.s],
    sd: Object.fromEntries(Object.entries(sdCols).map(([z, c]) => [z, c ? r[c] : null])),
  })).filter(r => [r.x, r.L, r.M, r.S].every(Number.isFinite));
}

/* ----------------------------- прореждане ----------------------------- */

const valueAt = (L, M, S, z) => (Math.abs(L) < 1e-7 ? M * Math.exp(S * z) : M * Math.pow(1 + L * S * z, 1 / L));
const ZS = [-3, -2, -1, 0, 1, 2, 3];

/** Пазят се само редовете, без които линейната интерполация би се отклонила над допуска. */
function thin(rows) {
  const keep = [0];
  let a = 0;
  while (a < rows.length - 1) {
    let b = a + 1;
    for (let c = a + 2; c < rows.length; c++) {
      let ok = true;
      for (let k = a + 1; k < c && ok; k++) {
        const t = (rows[k].x - rows[a].x) / (rows[c].x - rows[a].x);
        const L = rows[a].L + (rows[c].L - rows[a].L) * t;
        const M = rows[a].M + (rows[c].M - rows[a].M) * t;
        const S = rows[a].S + (rows[c].S - rows[a].S) * t;
        for (const z of ZS) {
          const exact = valueAt(rows[k].L, rows[k].M, rows[k].S, z);
          if (Math.abs(valueAt(L, M, S, z) - exact) / exact > TOLERANCE) { ok = false; break; }
        }
      }
      if (!ok) break;
      b = c;
    }
    keep.push(b);
    a = b;
  }
  return keep.map(i => rows[i]);
}

/* ------------------------------- изпълнение ------------------------------- */

const args = process.argv.slice(2);
const dir = args.find(a => !a.startsWith('--'));
if (!dir) {
  console.error('Употреба: node scripts/extract-who-data.mjs <папка с xlsx файловете на СЗО> [--download]');
  process.exit(2);
}
fs.mkdirSync(dir, { recursive: true });

if (args.includes('--download')) {
  for (const [, [name, url]] of Object.entries(FILES)) {
    for (const sex of ['boys', 'girls']) {
      const src = typeof url === 'string' ? url.replaceAll('{s}', sex) : url[sex];
      const res = await fetch(src);
      if (!res.ok) throw new Error(`${src}: ${res.status}`);
      fs.writeFileSync(path.join(dir, name.replace('{s}', sex)), Buffer.from(await res.arrayBuffer()));
      console.log('изтеглен', name.replace('{s}', sex));
    }
  }
}

const out = {};
const fixture = {};
const round = (v, n) => +v.toFixed(n);
for (const t of TABLES) {
  out[t.key] = { x: t.x, label: t.label };
  fixture[t.key] = {};
  for (const sex of ['boys', 'girls']) {
    const file = path.join(dir, FILES[t.file][0].replace('{s}', sex));
    const all = parseTable(file).filter(r => (t.from === undefined || r.x >= t.from) && (t.to === undefined || r.x <= t.to));
    const kept = thin(all);
    const s = sex === 'boys' ? 'm' : 'f';
    out[t.key][s] = kept.map(r => [r.x, round(r.L, 4), round(r.M, 5), round(r.S, 5)]);
    // Контролни стойности за тестовете: около 25 реда на таблица, равномерно, плюс първия и последния.
    const step = Math.max(1, Math.floor(all.length / 24));
    fixture[t.key][s] = all.filter((r, i) => i % step === 0 || i === all.length - 1)
      .map(r => [r.x, ...[-3, -2, 0, 2, 3].map(z => r.sd[z])]);
    console.log(`${t.key}/${s}: ${all.length} реда → ${kept.length} (${all[0].x}…${all.at(-1).x} ${t.x})`);
  }
}

const header = `/* Растежни стандарти на СЗО — параметри L, M, S.
 *
 * Източници (официалните „разширени“ таблици на СЗО, cdn.who.int):
 *   WHO Child Growth Standards (2006), 0–5 години — по дни; тегло за дължина и ръст — по 0,1 см;
 *   WHO Growth Reference (2007), 5–19 години — по месеци.
 *
 * Формат на всяка таблица: { x: 'day' | 'cm' | 'month', label, m: [[x, L, M, S], …], f: […] }.
 * Дневните таблици са проредени: пазят се редовете, без които линейната интерполация би се
 * отклонила от таблицата на СЗО с повече от ${TOLERANCE * 100} % при z от −3 до +3.
 * Дължината и ИТМ сменят таблицата на 731-ия ден (24 месеца): до тогава детето се мери
 * легнало (дължина), след това — изправено (ръст), с разлика около 0,7 см.
 *
 * Генерирано от scripts/extract-who-data.mjs — не се редактира ръчно.
 */
`;
fs.writeFileSync(OUT, header + `export const WHO_TABLES = ${JSON.stringify(out)};\n`);
fs.mkdirSync(path.dirname(FIXTURE), { recursive: true });
fs.writeFileSync(FIXTURE, JSON.stringify({
  note: 'Стойности при z = −3, −2, 0, +2, +3 от колоните SD3neg, SD2neg, SD0, SD2, SD3 на разширените таблици на СЗО. Генерирано от scripts/extract-who-data.mjs.',
  columns: ['x', '-3', '-2', '0', '2', '3'],
  tables: fixture,
}) + '\n');
console.log(`\nЗаписан ${path.relative(ROOT, OUT)}: ${(fs.statSync(OUT).size / 1024).toFixed(1)} KB`);
console.log(`Записан ${path.relative(ROOT, FIXTURE)}: ${(fs.statSync(FIXTURE).size / 1024).toFixed(1)} KB`);
