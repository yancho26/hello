/* Версия 5.1: растежните графики по образеца на СЗО, начертани от пълните таблици на СЗО. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';

import { WHO_TABLES } from '../public/js/shared/who-data.js';
import {
  END_0_5, LENGTH_TO_HEIGHT, analyseMeasurements, lmsAt, lmsFromTable, tableKeyFor, valueAtZ, zFromLms, zScore,
} from '../public/js/shared/growth.js';
import {
  CHART_KINDS, CURVE_COLORS, KIND_ORDER, RANGES, SEX_COLORS, ageText, autoRange, buildChartScene, chartCurves, chartPoints,
  chartSegments, chartSource, chartSubtitle, chartTitle, curvePaths, pointText, sceneToSvg, valueText,
} from '../public/js/shared/who-charts.js';
import { chartsWithData, growthReport } from '../public/js/shared/pdf/growth-report.js';
import { PDFDocument } from '../public/js/shared/pdf/pdf.js';
import { parseTTF } from '../public/js/shared/pdf/ttf.js';

const F = new URL('../public/fonts/', import.meta.url);
const read = (f) => new Uint8Array(fs.readFileSync(new URL(f, F)));
const fonts = () => ({ regular: read('NotoSans-Regular.ttf'), semibold: read('NotoSans-SemiBold.ttf'), bold: read('NotoSans-Bold.ttf'), symbols: read('DejaVuSans-Symbols.ttf') });
const REF = JSON.parse(fs.readFileSync(new URL('./fixtures/who-reference.json', import.meta.url), 'utf8'));
const Z = [-3, -2, 0, 2, 3];

test('кривите съвпадат с официалните таблици на СЗО: всички таблици, двата пола, z от −3 до +3', () => {
  let checked = 0;
  for (const [key, t] of Object.entries(REF.tables)) {
    for (const sex of ['m', 'f']) {
      for (const row of t[sex]) {
        const lms = lmsFromTable(key, sex, row[0]);
        Z.forEach((z, i) => {
          const want = row[i + 1];
          const got = valueAtZ(lms, z);
          // Таблиците на СЗО са закръглени до 3 знака; отклонението е под 0,03 %.
          assert.ok(Math.abs(got - want) <= Math.max(0.0012, want * 3e-4), `${key}/${sex} x=${row[0]} z=${z}: ${got} ≠ ${want}`);
          checked++;
        });
      }
    }
  }
  assert.ok(checked > 2500, `проверени ${checked} стойности`);
});

test('разширените таблици: по дни до 5 г., по 0,1 см за тегло за дължина/ръст, по месеци за 5–19 г.', () => {
  const span = (key) => [WHO_TABLES[key].m[0][0], WHO_TABLES[key].m.at(-1)[0]];
  assert.deepEqual(span('wfa'), [0, 1856]);
  assert.deepEqual(span('lfa'), [0, 730]);
  assert.deepEqual(span('hfa'), [731, 1856]);
  assert.deepEqual(span('hcfa'), [0, 1856]);
  assert.deepEqual(span('bfal'), [0, 730]);
  assert.deepEqual(span('bfah'), [731, 1856]);
  assert.deepEqual(span('wfl'), [45, 110]);
  assert.deepEqual(span('wfh'), [65, 120]);
  assert.deepEqual(span('hfa5'), [61, 228]);
  assert.deepEqual(span('bfa5'), [61, 228]);
  assert.deepEqual(span('wfa5'), [61, 120]);
  for (const t of Object.values(WHO_TABLES)) {
    for (const sex of ['m', 'f']) {
      const xs = t[sex].map(r => r[0]);
      assert.ok(xs.every((x, i) => i === 0 || x > xs[i - 1]), 'оста x расте');
      assert.ok(t[sex].every(r => r.length === 4 && r.every(Number.isFinite)), 'L, M, S');
    }
  }
});

test('смяната дължина → ръст е на навършени 24 месеца, а стандартите 0–5 г. стигат до 1856-ия ден', () => {
  assert.equal(tableKeyFor('height', 23.99), 'lfa');
  assert.equal(tableKeyFor('height', 24), 'hfa');
  assert.equal(tableKeyFor('height', 60.9), 'hfa');
  assert.equal(tableKeyFor('height', 61), 'hfa5');
  assert.equal(tableKeyFor('bmi', 23.9), 'bfal');
  assert.equal(tableKeyFor('bmi', 24.1), 'bfah');
  assert.equal(tableKeyFor('height', -0.1), null);
  assert.ok(Math.abs(END_0_5 * 30.4375 - 1856) < 1e-9);
  assert.ok(Math.abs(LENGTH_TO_HEIGHT * 30.4375 - 730.5) < 1e-9);
  // Теглото се оценява до края на таблицата на СЗО (1856 дни), не повече.
  assert.ok(zScore('weight', 'm', 60.5, 18.4) !== null);
  assert.equal(zScore('weight', 'm', 61.5, 18.4), null);
  // Медианата на ръста пада с около 0,7 см на 24 месеца: легнало → изправено.
  const drop = lmsAt('height', 'm', 23.999).M - lmsAt('height', 'm', 24).M;
  assert.ok(drop > 0.6 && drop < 0.8, `стъпало ${drop}`);
});

test('z-скорът по L, M, S: границите на СЗО дават точно ±2 и ±3, корекцията извън ±3 е само при теглото', () => {
  const lms = lmsFromTable('wfa', 'f', 365);
  for (const z of [-3, -2, 2, 3]) assert.ok(Math.abs(zFromLms(lms, valueAtZ(lms, z), true) - z) < 1e-9);
  const sd3 = valueAtZ(lms, 3), sd2 = valueAtZ(lms, 2);
  // Над +3 SD при тегло: разстоянието между +2 и +3 SD е мярката (метод на СЗО).
  assert.ok(Math.abs(zFromLms(lms, sd3 + (sd3 - sd2), true) - 4) < 1e-9);
  const plain = zFromLms(lms, sd3 + (sd3 - sd2), false);
  assert.ok(plain > 3 && Math.abs(plain - 4) > 0.05, 'без корекция — чистият LMS');
});

test('видовете графики и обхватите са като при СЗО', () => {
  assert.deepEqual(KIND_ORDER, ['wfa', 'lhfa', 'wflh', 'bfa', 'hcfa']);
  assert.deepEqual(CHART_KINDS.wfa.ranges, ['0-13w', '0-6m', '0-2y', '6m-2y', '2-5y', '0-5y', '5-10y']);
  assert.deepEqual(CHART_KINDS.lhfa.ranges, ['0-13w', '0-6m', '0-2y', '6m-2y', '2-5y', '0-5y', '5-19y']);
  assert.deepEqual(CHART_KINDS.wflh.ranges, ['0-2y', '2-5y']);
  assert.deepEqual(CHART_KINDS.bfa.ranges, ['0-13w', '0-2y', '2-5y', '0-5y', '5-19y']);
  assert.deepEqual(CHART_KINDS.hcfa.ranges, ['0-13w', '0-2y', '0-5y']);
  assert.equal(chartTitle('lhfa', '0-2y'), 'Дължина за възраст');
  assert.equal(chartTitle('lhfa', '2-5y'), 'Ръст за възраст');
  assert.equal(chartTitle('lhfa', '0-5y'), 'Дължина/ръст за възраст');
  assert.equal(chartTitle('wflh', '0-2y'), 'Тегло за дължина');
  assert.equal(chartTitle('wflh', '2-5y'), 'Тегло за ръст');
  assert.equal(chartSubtitle('wfa', '0-2y', 'z'), 'От раждането до 2 години (z-скорове)');
  assert.equal(chartSubtitle('bfa', '5-19y', 'p'), 'От 5 до 19 години (перцентили)');
  assert.equal(chartSource('0-5y'), 'Стандарти за растеж на детето на СЗО (2006)');
  assert.equal(chartSource('5-19y'), 'Референтни стойности на СЗО (2007)');
  assert.deepEqual(SEX_COLORS, { m: '#3098dc', f: '#e860b8' });
});

test('кривите: номерата и цветовете на СЗО; ±1 при теглото за ръст, ИТМ и от 5 години', () => {
  const ids = (k, r, d) => chartCurves(k, r, d).map(c => c.label);
  assert.deepEqual(ids('wfa', '0-2y', 'z'), ['3', '2', '0', '−2', '−3']);
  assert.deepEqual(ids('hcfa', '0-5y', 'z'), ['3', '2', '0', '−2', '−3']);
  assert.deepEqual(ids('wflh', '0-2y', 'z'), ['3', '2', '1', '0', '−1', '−2', '−3']);
  assert.deepEqual(ids('bfa', '0-2y', 'z'), ['3', '2', '1', '0', '−1', '−2', '−3']);
  assert.deepEqual(ids('lhfa', '5-19y', 'z'), ['3', '2', '1', '0', '−1', '−2', '−3']);
  assert.deepEqual(ids('wfa', '0-2y', 'p'), ['97‑ми', '85‑и', '50‑и', '15‑и', '3‑ти']);
  const color = Object.fromEntries(chartCurves('bfa', '0-5y', 'z').map(c => [c.label, c.color]));
  assert.equal(color['0'], CURVE_COLORS[0]);
  assert.equal(color['−1'], CURVE_COLORS[1]);
  assert.equal(color['2'], CURVE_COLORS[2]);
  assert.equal(color['−3'], CURVE_COLORS[3]);
  const pc = Object.fromEntries(chartCurves('wfa', '0-2y', 'p').map(c => [c.id, c.color]));
  assert.equal(pc.p97, CURVE_COLORS[2]);
  assert.equal(pc.p85, CURVE_COLORS[1]);
  assert.equal(pc.p50, CURVE_COLORS[0]);
});

test('ръстът и ИТМ 0–5 г. имат стъпало на 2 години; графиките 5–19 г. започват от 5 г. и 1 месец', () => {
  assert.deepEqual(chartSegments('lhfa', '0-5y').map(s => s.table), ['lfa', 'hfa']);
  assert.deepEqual(chartSegments('lhfa', '0-2y').map(s => s.table), ['lfa']);
  assert.deepEqual(chartSegments('lhfa', '2-5y').map(s => s.table), ['hfa']);
  assert.deepEqual(chartSegments('bfa', '0-5y').map(s => s.table), ['bfal', 'bfah']);
  assert.deepEqual(chartSegments('lhfa', '5-19y'), [{ table: 'hfa5', from: 61, to: 228 }]);
  assert.deepEqual(chartSegments('wfa', '5-10y'), [{ table: 'wfa5', from: 61, to: 120 }]);
  const median = curvePaths('lhfa', '0-5y', 'm', 'z').find(c => c.z === 0);
  assert.equal(median.segments.length, 2);
  const endLength = median.segments[0].at(-1);
  const startHeight = median.segments[1][0];
  assert.equal(endLength[0], startHeight[0]);
  assert.ok(endLength[1] - startHeight[1] > 0.6, 'дължината е по-голяма от ръста на 24 месеца');
  // Точките на кривите минават през всеки ред на таблицата (никакво заглаждане).
  const wfa = curvePaths('wfa', '0-2y', 'f', 'z').find(c => c.z === 2).segments[0];
  for (const row of WHO_TABLES.wfa.f.filter(r => r[0] <= 730)) {
    const x = row[0] / 30.4375;
    const pt = wfa.find(([px]) => Math.abs(px - x) < 1e-9);
    assert.ok(pt, `ред ${row[0]}`);
    assert.ok(Math.abs(pt[1] - valueAtZ({ L: row[1], M: row[2], S: row[3] }, 2)) < 1e-9);
  }
});

/* --------------------------------- точките на детето --------------------------------- */

const boy = { sex: 'm', birthDate: '2022-03-10', birth: { gestWeeks: 39 } };
const boyRows = analyseMeasurements(boy, [
  { date: '2022-03-10', weight: 3.4, height: 50.5, head: 34.5 },
  { date: '2022-09-12', weight: 8.1, height: 68, head: 43.2 },
  { date: '2023-09-11', weight: 11, height: 82.8, head: 47.2 },
  { date: '2024-09-11', weight: 13.2, height: 92.4, head: 48.6 },
  { date: '2026-03-10', weight: 16, height: 104, head: 50.1 },
]);
const preterm = { sex: 'f', birthDate: '2026-08-01', birth: { gestWeeks: 32 } };
const pretermRows = analyseMeasurements(preterm, [
  { date: '2026-08-20', weight: 1.9, height: 43 },
  { date: '2026-10-20', weight: 3.3, height: 49.6 },
  { date: '2026-11-20', weight: 4.2, height: 53 },
]);

test('точките на детето: по възрастта от досието, със z по същите таблици като кривите', () => {
  const pts = chartPoints('wfa', '0-5y', 'm', boyRows);
  assert.equal(pts.length, 5);
  pts.forEach((p, i) => {
    assert.equal(p.x, boyRows[i].ageMonths);
    assert.equal(p.y, boyRows[i].weight);
    assert.ok(Math.abs(p.z - boyRows[i].assessments.weight.z) < 1e-9, 'същият z като в таблицата с измерванията');
  });
  // Извън обхвата на графиката точките не се нанасят.
  assert.equal(chartPoints('wfa', '0-2y', 'm', boyRows).length, 3);
  assert.equal(chartPoints('wfa', '2-5y', 'm', boyRows).length, 2);
  // ИТМ се изчислява от теглото и ръста.
  const bmi = chartPoints('bfa', '0-5y', 'm', boyRows);
  assert.ok(Math.abs(bmi[4].y - 16 / 1.04 ** 2) < 1e-9);
});

test('тегло за дължина до 2 г. и тегло за ръст 2–5 г.: оста x е дължината, възрастта избира графиката', () => {
  const wfl = chartPoints('wflh', '0-2y', 'm', boyRows);
  const wfh = chartPoints('wflh', '2-5y', 'm', boyRows);
  assert.deepEqual(wfl.map(p => p.x), [50.5, 68, 82.8]);
  assert.deepEqual(wfh.map(p => p.x), [92.4, 104]);
  const lms = lmsFromTable('wfh', 'm', 104);
  assert.ok(Math.abs(wfh[1].z - zFromLms(lms, 16, true)) < 1e-9);
});

test('недоносено: измерванията преди термин не се нанасят, след това — по коригирана възраст', () => {
  const pts = chartPoints('wfa', '0-13w', 'f', pretermRows);
  assert.equal(pts.length, 2);
  assert.ok(pts.every(p => p.row.ageCorrected));
  assert.ok(pts[0].x < pts[0].row.chronologicalMonths);
  assert.match(pointText('wfa', pts[0]), /коригирана/);
});

test('обхватът по подразбиране е най-подробният, който събира всички измервания', () => {
  assert.equal(autoRange('wfa', boyRows, 48), '0-5y');
  assert.equal(autoRange('wfa', boyRows.slice(0, 2), 6.1), '0-2y');
  assert.equal(autoRange('wfa', boyRows.slice(3), 48), '2-5y');
  assert.equal(autoRange('wfa', pretermRows, 2), '0-13w');
  assert.equal(autoRange('lhfa', [], 4), '0-6m');
  assert.equal(autoRange('lhfa', [], 12 * 9), '5-19y');
  assert.equal(autoRange('wfa', [], 12 * 9), '5-10y');
  assert.equal(autoRange('bfa', [], 2), '0-13w');
  assert.equal(autoRange('hcfa', [], 30), '0-5y');
  assert.equal(autoRange('wflh', boyRows, 48), '2-5y');
  assert.equal(autoRange('wflh', boyRows.slice(0, 3), 20), '0-2y');
});

test('текстовете за подсказките: дата, възраст, стойност, z и перцентил', () => {
  assert.equal(ageText(0), 'при раждане');
  assert.equal(ageText(10 / 30.4375), '10 дни');
  assert.equal(ageText(36 / 30.4375), '5 седм.');
  assert.equal(ageText(7.5), '7 мес.');
  assert.equal(ageText(30), '2 г. 6 мес.');
  assert.equal(valueText('wfa', 3.45), '3,45 кг');
  assert.equal(valueText('wfa', 16), '16 кг');
  assert.equal(valueText('lhfa', 61.25), '61,3 см');
  assert.equal(valueText('bfa', 16.44), '16,4 кг/м²');
  const p = chartPoints('wfa', '0-5y', 'm', boyRows)[4];
  assert.match(pointText('wfa', p), /^10\.03\.2026 · 4 г\. · 16 кг · z [+−]\d,\d · \d+‑\S+ перцентил$/);
});

/* ----------------------------------------- сцена ----------------------------------------- */

function sceneSanity(scene, label) {
  assert.ok(scene.width > 0 && scene.height > 0, label);
  for (const op of scene.ops) {
    const nums = [op.x, op.y, op.w, op.h, op.x1, op.y1, op.x2, op.y2, op.r, op.size]
      .concat((op.pts || []).flat(), (op.segs || []).flat()).filter(v => v !== undefined);
    assert.ok(nums.every(Number.isFinite), `${label}: ${op.t} с нечислова координата`);
  }
}

test('сцената се строи за всеки вид, обхват, пол и вид криви — на екран и за PDF', () => {
  let n = 0;
  for (const kind of KIND_ORDER) {
    for (const range of CHART_KINDS[kind].ranges) {
      for (const sex of ['m', 'f']) {
        for (const display of ['z', 'p']) {
          for (const opts of [{ mode: 'pdf' }, { mode: 'screen', width: 1100 }, { mode: 'screen', width: 340 }]) {
            const scene = buildChartScene({ kind, range, sex, display, points: chartPoints(kind, range, sex, boyRows), ...opts });
            sceneSanity(scene, `${kind} ${range} ${sex} ${display} ${opts.mode}${opts.width || ''}`);
            n++;
          }
        }
      }
    }
  }
  assert.equal(n, 24 * 2 * 2 * 3, "24 графики на СЗО × пол × вид криви × 3 размера");
});

test('сцената: цветна рамка по пола, бяло поле, номерата на кривите не се застъпват', () => {
  const scene = buildChartScene({ kind: 'bfa', range: '0-5y', sex: 'f', display: 'z', points: [], mode: 'pdf' });
  const panel = scene.ops.find(o => o.t === 'rect' && /wc-panel/.test(o.cls));
  assert.equal(panel.fill, SEX_COLORS.f);
  assert.equal(scene.ops.find(o => /wc-plot/.test(o.cls || '')).fill, '#ffffff');
  const labels = scene.ops.filter(o => o.t === 'text' && /wc-curve-label/.test(o.cls)).map(o => o.y).sort((a, b) => a - b);
  assert.equal(labels.length, 7);
  for (let i = 1; i < labels.length; i++) assert.ok(labels[i] - labels[i - 1] >= 10.5 * 1.04, 'разстояние между номерата');
  const title = scene.ops.find(o => /wc-title/.test(o.cls || ''));
  assert.equal(title.s, 'ИТМ за възраст МОМИЧЕТА');
  assert.ok(scene.ops.some(o => o.t === 'text' && o.rot === -90 && o.s === 'ИТМ (кг/м²)'), 'надписът на оста y е завъртян');
  assert.ok(scene.ops.some(o => o.t === 'text' && o.s === 'Стандарти за растеж на детето на СЗО (2006)'));
});

test('сцената обхваща точките на детето, дори да са далеч от кривите', () => {
  const rows = analyseMeasurements({ sex: 'm', birthDate: '2020-01-01', birth: {} }, [{ date: '2026-01-01', weight: 60, height: 130 }]);
  const pts = chartPoints('bfa', '5-19y', 'm', rows);
  assert.equal(pts.length, 1);
  assert.ok(pts[0].z > 3);
  const scene = buildChartScene({ kind: 'bfa', range: '5-19y', sex: 'm', display: 'z', points: pts, mode: 'screen', width: 800 });
  assert.equal(scene.dots.length, 1);
  const d = scene.dots[0];
  assert.ok(d.y >= scene.plot.y && d.y <= scene.plot.y + scene.plot.h, 'точката е в полето');
});

test('SVG: класове за тъмната тема, точките са достъпни с клавиатура и имат описание', () => {
  const pts = chartPoints('wfa', '0-2y', 'm', boyRows);
  const scene = buildChartScene({ kind: 'wfa', range: '0-2y', sex: 'm', display: 'p', points: pts, mode: 'screen', width: 720 });
  for (const op of scene.ops) if (op.t === 'dot' && op.idx !== undefined) op.title = pointText('wfa', scene.dots[op.idx].point);
  const svg = sceneToSvg(scene, { label: 'Тегло за възраст' });
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" class="who-chart" viewBox="0 0 720 \d+(\.\d+)?"/);
  assert.equal((svg.match(/data-idx="/g) || []).length, 3);
  assert.equal((svg.match(/tabindex="0"/g) || []).length, 3);
  assert.equal((svg.match(/<title>/g) || []).length, 3);
  for (const cls of ['wc-panel wc-m', 'wc-plot', 'wc-grid-minor', 'wc-grid-major', 'wc-grid-strong', 'wc-curve wc-c2', 'wc-child-line']) assert.ok(svg.includes(`class="${cls}"`), cls);
  assert.ok(!/NaN|undefined/.test(svg));
});

test('пунктир за очаквания път (храненето до 1 година) и обхват 0–1 година', () => {
  assert.equal(RANGES['0-1y'].to, 12);
  const scene = buildChartScene({ kind: 'wfa', range: '0-1y', sex: 'f', display: 'p', points: [], track: [[0, 3.3], [6, 7.3], [12, 8.9]], mode: 'screen', width: 400 });
  const track = scene.ops.find(o => o.cls === 'wc-track');
  assert.ok(track && track.dash && track.pts.length === 3);
  assert.ok(!CHART_KINDS.wfa.ranges.includes('0-1y'), 'не е сред обхватите за избор в „Растеж“');
});

/* ------------------------------------------- PDF ------------------------------------------- */

const inflate = (bytes) => {
  const s = Buffer.from(bytes).toString('latin1');
  return [...s.matchAll(/stream\n([\s\S]*?)\nendstream/g)].map(m => { try { return zlib.inflateSync(Buffer.from(m[1], 'latin1')).toString('latin1'); } catch { return ''; } }).join('\n');
};
const hexOf = (ttf, text) => [...text].map(ch => ttf.glyph(ch.codePointAt(0)).toString(16).padStart(4, '0')).join('');

test('PDF: по една графика на страница A4 хоризонтално и таблица с измерванията', async () => {
  const f = fonts();
  const charts = chartsWithData(boyRows, 'm', 48, 'z');
  assert.deepEqual(charts.map(c => `${c.kind}:${c.range}`), ['wfa:0-5y', 'lhfa:0-5y', 'wflh:0-2y', 'wflh:2-5y', 'bfa:0-5y', 'hcfa:0-5y']);
  const patient = { name: 'Иван Тестов', ...boy };
  const bytes = await growthReport({ patient, rows: boyRows, charts, fonts: f, practice: { name: 'Практика' }, version: '5.1.0', date: '2026-12-03' });
  const s = Buffer.from(bytes).toString('latin1');
  assert.ok(s.startsWith('%PDF-'));
  assert.equal((s.match(/\/Type \/Page\b/g) || []).length, charts.length + 1);
  assert.ok(s.includes('/MediaBox [0 0 841.89 595.28]'), 'хоризонтално');
  const content = inflate(bytes);
  const b = parseTTF(f.bold);
  assert.ok(content.includes(hexOf(b, 'Тегло за възраст МОМЧЕТА')));
  assert.ok(content.includes(hexOf(b, 'Записани измервания')));
  assert.ok(content.includes(hexOf(b, 'Иван Тестов')));
  assert.ok(/\n?0 1 -1 0 [\d.]+ [\d.]+ Tm/.test(content), 'завъртян надпис на оста y');
  assert.ok((s.match(/\/Title <FEFF/g) || []).length >= charts.length + 1, 'отметка за всяка страница');
});

test('PDF: бланката е без точки и без таблица', async () => {
  const f = fonts();
  const patient = { name: 'Иван Тестов', ...boy };
  const one = [{ kind: 'lhfa', range: '0-2y', display: 'p' }];
  const full = inflate(await growthReport({ patient, rows: boyRows, charts: one, fonts: f }));
  const blank = await growthReport({ patient, rows: boyRows, charts: one, blank: true, fonts: f });
  assert.equal((Buffer.from(blank).toString('latin1').match(/\/Type \/Page\b/g) || []).length, 1);
  const r = parseTTF(f.regular);
  assert.ok(full.includes(hexOf(r, 'Измервания на детето')));
  assert.ok(!inflate(blank).includes(hexOf(r, 'Измервания на детето')));
});

test('PDF: текст, завъртян на −90°, се чете отдолу нагоре', () => {
  const doc = new PDFDocument();
  doc.addFont('regular', read('NotoSans-Regular.ttf'));
  const page = doc.addPage(200, 100);
  page.text('Тегло', 50, 60, { rotate: -90, align: 'center' });
  const op = page.ops.find(o => / Tm$/.test(o));
  const [a, b, c, d] = op.split(' ').map(Number);
  assert.deepEqual([a, b, c, d], [0, 1, -1, 0]);
  page.lines([[0, 0, 10, 10], [5, 5, 20, 5]], { color: '#000000', width: 0.5 });
  assert.ok(page.ops.some(o => /m [\d.]+ [\d.]+ l [\d.]+ [\d.]+ m .* l S$/.test(o)), 'много отсечки в един ход');
});
