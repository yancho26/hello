/* PDF с растежните графики по образеца на СЗО (версия 5.1): по една графика на страница A4
 * хоризонтално, с измерванията на детето върху кривите, и накрая таблица с измерванията.
 * Графиките се рисуват от същата сцена като на екрана (shared/who-charts.js). */

import { PDFDocument, A4 } from './pdf.js';
import { formatDate, today } from '../dates.js';
import { percentileText, zText } from '../growth.js';
import { CHART_KINDS, SEX_WORDS, ageText, autoRange, buildChartScene, chartPoints, chartSubtitle, chartTitle } from '../who-charts.js';

const LANDSCAPE = { w: A4.h, h: A4.w };
const ALIGN = { start: 'left', middle: 'center', end: 'right' };

/** Нанася сцената върху страница на PDF; dx, dy — отместване (графика в каре). */
export function drawScene(page, scene, dx = 0, dy = 0) {
  const ops = dx || dy ? scene.ops.map(op => shift(op, dx, dy)) : scene.ops;
  for (const op of ops) {
    switch (op.t) {
      case 'rect':
        page.rect(op.x, op.y, op.w, op.h, { fill: op.fill || null, stroke: op.stroke || null, lineWidth: op.sw || 0.75, radius: op.r || 0 });
        break;
      case 'line':
        page.line(op.x1, op.y1, op.x2, op.y2, { color: op.stroke, width: op.w, cap: 1 });
        break;
      case 'lines':
        page.lines(op.segs, { color: op.stroke, width: op.w });
        break;
      case 'poly':
        page.poly(op.pts, { stroke: op.stroke, width: op.w, close: false, dash: op.dash || null });
        break;
      case 'dot':
        page.circle(op.x, op.y, op.r, { fill: op.fill, stroke: op.stroke, lineWidth: op.sw });
        break;
      case 'text':
        page.text(op.s, op.x, op.y, { font: op.weight || 'regular', size: op.size, color: op.fill, align: ALIGN[op.anchor || 'start'], rotate: op.rot || 0 });
        break;
      default: break;
    }
  }
}

function shift(op, dx, dy) {
  const o = { ...op };
  if ('x' in o) { o.x += dx; o.y += dy; }
  if ('x1' in o) { o.x1 += dx; o.x2 += dx; o.y1 += dy; o.y2 += dy; }
  if (o.pts) o.pts = o.pts.map(([x, y]) => [x + dx, y + dy]);
  if (o.segs) o.segs = o.segs.map(([a, b, c, d]) => [a + dx, b + dy, c + dx, d + dy]);
  return o;
}

const dec = (v, d = 1) => Number(v).toFixed(d).replace('.', ',');

/**
 * PDF (Uint8Array).
 * patient — { name, sex, birthDate, birth: { gestWeeks } };
 * rows — анализираните измервания (analyseMeasurements);
 * charts — [{ kind, range, display }]; blank — бланки без точките на детето;
 * fonts — { regular, semibold, bold, symbols }; practice — { name }.
 */
export async function growthReport({ patient = {}, rows = [], charts = [], blank = false, fonts, practice = {}, doctor = null, version = '', date = today() }) {
  const sex = patient.sex === 'f' ? 'f' : 'm';
  const doc = new PDFDocument({
    title: `Растежни графики — ${patient.name || ''}`.trim(),
    author: doctor?.name || practice.name || 'DocUp',
    subject: 'Растежни графики по стандартите на СЗО',
    creator: 'DocUp', producer: `DocUp ${version}`.trim(), lang: 'bg-BG',
  });
  doc.addFont('symbols', fonts.symbols).setFallback('symbols');
  doc.addFont('regular', fonts.regular).addFont('semibold', fonts.semibold).addFont('bold', fonts.bold);
  const measure = (text, size, weight = 'regular') => doc.width(text, weight, size);

  const gest = Number(patient.birth?.gestWeeks);
  const header = [];
  if (patient.name) header.push({ s: patient.name, size: 12, weight: 'bold' });
  if (patient.birthDate) {
    header.push({ s: `Дата на раждане: ${formatDate(patient.birthDate)}${gest > 0 && gest < 37 ? ` · родено в ${gest} г.с.` : ''}`, size: 9.5 });
  }
  header.push({ s: `Отпечатано на ${formatDate(date)}${practice.name ? ` · ${practice.name}` : ''}`, size: 8.5, color: '#666666' });

  for (const c of charts) {
    const points = blank ? [] : chartPoints(c.kind, c.range, sex, rows);
    const corrected = points.some(p => p.row?.ageCorrected);
    const scene = buildChartScene({
      kind: c.kind, range: c.range, sex, display: c.display, points, mode: 'pdf', measure, header,
      legend: corrected ? 'Измервания на детето (до 24 месеца по коригирана възраст)' : 'Измервания на детето',
    });
    const page = doc.addPage(LANDSCAPE.w, LANDSCAPE.h);
    drawScene(page, scene);
    doc.bookmark(`${chartTitle(c.kind, c.range)} ${SEX_WORDS[sex]} · ${chartSubtitle(c.kind, c.range, c.display)}`, page, 30);
  }

  if (!blank && rows.some(r => r.weight > 0 || r.height > 0 || r.head > 0)) measurementPages(doc, { patient, rows, header, date });
  return doc.bytes();
}

/** Таблицата с измерванията: дата, възраст и стойностите със z и перцентил. */
function measurementPages(doc, { patient, rows, header }) {
  const cols = [
    { key: 'date', label: 'Дата', w: 74 },
    { key: 'age', label: 'Възраст', w: 128 },
    { key: 'weight', label: 'Тегло', unit: 'кг', d: 2, w: 132 },
    { key: 'height', label: 'Дължина/ръст', unit: 'см', d: 1, w: 132 },
    { key: 'head', label: 'Обиколка на главата', unit: 'см', d: 1, w: 132 },
    { key: 'bmi', label: 'ИТМ', unit: 'кг/м²', d: 1, w: 132 },
  ];
  const x0 = 57;
  const rowH = 26;
  let page = null, y = 0, marked = false;
  const newPage = () => {
    page = doc.addPage(LANDSCAPE.w, LANDSCAPE.h);
    page.text('Записани измервания', x0, 62, { font: 'bold', size: 22, color: '#1f1f1f' });
    page.line(28, 72, x0 + 260, 72, { color: '#8c8c8c', width: 0.8 });
    page.text('Стойностите се сравняват със стандартите на СЗО; при недоносеност до 24 месеца — по коригирана възраст.', x0, 90, { size: 9.5, color: '#333333' });
    let hy = 40;
    for (const l of header) {
      page.text(l.s, 785, hy, { font: l.weight || 'regular', size: l.size || 9.5, color: l.color || '#1f1f1f', align: 'right' });
      hy += (l.size || 9.5) * 1.45;
    }
    y = 112;
    page.rect(x0, y, 728, 22, { fill: '#eef1f4' });
    let x = x0;
    for (const c of cols) {
      page.text(c.label, x + 8, y + 14.5, { font: 'semibold', size: 8.5, color: '#333333' });
      x += c.w;
    }
    y += 22;
    if (!marked) { doc.bookmark('Записани измервания', page, 30); marked = true; }
  };
  newPage();
  const list = rows.slice().reverse();
  list.forEach((r, i) => {
    if (y + rowH > 560) newPage();
    if (i % 2) page.rect(x0, y, 728, rowH, { fill: '#f7f8fa' });
    let x = x0;
    for (const c of cols) {
      if (c.key === 'date') {
        page.text(formatDate(r.date).replace(/ г\.$/, ''), x + 8, y + 16.5, { size: 9, color: '#1f1f1f' });
      } else if (c.key === 'age') {
        page.text(ageText(Number(r.chronologicalMonths ?? r.ageMonths)), x + 8, y + (r.ageCorrected ? 11.5 : 16.5), { size: 9, color: '#1f1f1f' });
        if (r.ageCorrected) page.text(`коригирана ${ageText(Number(r.ageMonths))}`, x + 8, y + 21.5, { size: 7.5, color: '#2a6fb0' });
      } else {
        const v = c.key === 'bmi' ? r.bmi : r[c.key];
        if (v > 0) {
          page.text(`${dec(v, c.d)} ${c.unit}`, x + 8, y + 11.5, { font: 'semibold', size: 9, color: '#1f1f1f' });
          const a = r.assessments?.[c.key];
          const note = r.beforeTerm ? 'преди термин' : a ? `z ${zText(a.z)} · ${percentileText(a.percentile)} перц.` : '';
          if (note) page.text(note, x + 8, y + 21.5, { size: 7.5, color: a && a.severity >= 2 ? '#c0182f' : a && a.severity === 1 ? '#b85a00' : '#555555' });
        } else {
          page.text('—', x + 8, y + 16.5, { size: 9, color: '#999999' });
        }
      }
      x += c.w;
    }
    y += rowH;
  });
  page.line(x0, y, x0 + 728, y, { color: '#c4c4c4', width: 0.5 });
}

/** Кои графики влизат в „всички графики“: всеки вид с поне едно измерване, в обхвата по подразбиране. */
export function chartsWithData(rows, sex, ageNowMonths, display) {
  const out = [];
  for (const kind of Object.keys(CHART_KINDS)) {
    // Тегло за дължина (до 2 г.) и тегло за ръст (2–5 г.) са отделни графики: влизат и двете, ако има данни.
    const ranges = kind === 'wflh' ? ['0-2y', '2-5y'] : [autoRange(kind, rows, ageNowMonths)];
    for (const range of ranges) {
      if (range && chartPoints(kind, range, sex, rows).length) out.push({ kind, range, display });
    }
  }
  return out;
}
