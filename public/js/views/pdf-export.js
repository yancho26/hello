/* PDF отчетът за хранене и тренировки: изготвя се в браузъра и се изтегля като файл. */

import { state } from '../app.js';
import { toast } from '../ui/components.js';
import { formatDate, today } from '../shared/dates.js';
import { nutritionReport } from '../shared/pdf/nutrition-report.js';
import { infantReport } from '../shared/pdf/infant-report.js';
import { growthReport } from '../shared/pdf/growth-report.js';
import { translatePlan } from '../shared/i18n/plan-en.js';

const FONTS = { regular: 'NotoSans-Regular.ttf', semibold: 'NotoSans-SemiBold.ttf', bold: 'NotoSans-Bold.ttf', symbols: 'DejaVuSans-Symbols.ttf' };
let fontsPromise = null;

/** Шрифтовете се зареждат веднъж (около 260 KB от самата програма). */
function loadFonts() {
  fontsPromise ||= Promise.all(Object.entries(FONTS).map(async ([key, file]) => {
    const res = await fetch(`/fonts/${file}`);
    if (!res.ok) throw new Error(`Шрифтът ${file} не се зареди.`);
    return [key, new Uint8Array(await res.arrayBuffer())];
  })).then(Object.fromEntries).catch((err) => { fontsPromise = null; throw err; });
  return fontsPromise;
}

const safeName = (s) => String(s || '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Изготвя и изтегля PDF. person — { name, birthDate, age, sex }; only: 'shopping' — само пазаруването, 'diary' — само дневникът;
 *  lang: 'en' — същият режим на английски, без да се изготвя наново (версия 4.15.1). */
export async function downloadNutritionPdf(person, source, { only = null, lang = null } = {}) {
  if (typeof CompressionStream === 'undefined') {
    toast('Браузърът е твърде стар за PDF. Обновете Chrome, Edge или Firefox.', 'error');
    return;
  }
  try {
    const plan = lang === 'en' && source.lang !== 'en' ? translatePlan(source) : source;
    const bytes = await nutritionReport({
      plan, person, only, fonts: await loadFonts(),
      practice: { name: state.practice?.name || '', phone: state.practice?.phone || '' },
      doctor: state.doctor ? { name: state.doctor.name } : null,
      version: state.server?.version || '', date: today(),
    });
    const kind = plan.lang === 'en'
      ? (only === 'shopping' ? 'Shopping' : only === 'diary' ? 'Diary' : plan.training ? 'Nutrition and training' : plan.child ? 'Nutrition and activity' : 'Nutrition plan')
      : (only === 'shopping' ? 'Пазаруване' : only === 'diary' ? 'Дневник' : plan.training ? 'Хранене и тренировки' : plan.child ? 'Хранене и движение' : 'Хранителен режим');
    const name = `${safeName(`${kind} - ${person.name || ''} - ${formatDate(today()).replace(/ г\.$/, '')}`)}.pdf`;
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    toast(`PDF файлът е изтеглен: ${name}`, 'ok');
  } catch (err) {
    toast('PDF не можа да се изготви: ' + err.message, 'error');
  }
}

/** Бутонът показва, че се изготвя, докато файлът стане готов. */
export function busy(fn) {
  return async (e) => {
    const b = e.currentTarget;
    const kids = [...b.childNodes];
    b.disabled = true;
    b.textContent = '⏳ Изготвя се…';
    try { await fn(); } finally { b.disabled = false; b.replaceChildren(...kids); }
  };
}

/** PDF за храненето на кърмачето — за родителя. */
export async function downloadInfantPdf(p, plan) {
  if (typeof CompressionStream === 'undefined') {
    toast('Браузърът е твърде стар за PDF. Обновете Chrome, Edge или Firefox.', 'error');
    return;
  }
  try {
    const bytes = await infantReport({
      plan, fonts: await loadFonts(),
      person: { name: p.name, birthDate: p.birthDate, sex: p.sex, birth: p.birth || {}, measurements: p.measurements || [] },
      practice: { name: state.practice?.name || '', phone: state.practice?.phone || '' },
      doctor: state.doctor ? { name: state.doctor.name } : null,
      version: state.server?.version || '', date: today(),
    });
    save(bytes, `${safeName(`Хранене до 1 година - ${p.name || ''} - ${formatDate(today()).replace(/ г\.$/, '')}`)}.pdf`);
  } catch (err) {
    toast('PDF не можа да се изготви: ' + err.message, 'error');
  }
}

/** PDF с растежните графики по образеца на СЗО (версия 5.1): по една на страница A4 хоризонтално. */
export async function downloadGrowthPdf(p, rows, charts, { blank = false } = {}) {
  if (typeof CompressionStream === 'undefined') {
    toast('Браузърът е твърде стар за PDF. Обновете Chrome, Edge или Firefox.', 'error');
    return;
  }
  try {
    const bytes = await growthReport({
      patient: { name: p.name, sex: p.sex, birthDate: p.birthDate, birth: p.birth || {} },
      rows, charts, blank, fonts: await loadFonts(),
      practice: { name: state.practice?.name || '' },
      doctor: state.doctor ? { name: state.doctor.name } : null,
      version: state.server?.version || '', date: today(),
    });
    const what = blank ? 'Бланка растежна графика' : charts.length > 1 ? 'Растежни графики' : 'Растежна графика';
    save(bytes, `${safeName(`${what} - ${p.name || ''} - ${formatDate(today()).replace(/ г\.$/, '')}`)}.pdf`);
  } catch (err) {
    toast('PDF не можа да се изготви: ' + err.message, 'error');
  }
}

function save(bytes, name) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  toast(`PDF файлът е изтеглен: ${name}`, 'ok');
}
