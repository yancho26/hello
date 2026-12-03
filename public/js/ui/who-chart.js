/* Растежна графика по образеца на СЗО на екрана (версия 5.1).
 *
 * Сцената идва от shared/who-charts.js — същата, от която се прави и PDF. Графиката се
 * преначертава при промяна на ширината, за да са надписите четливи и на телефон, и на голям
 * екран. Точките на детето показват подробностите при посочване, докосване или с клавиатурата. */

import { h } from './dom.js';
import { SEX_WORDS, buildChartScene, chartSubtitle, chartTitle, pointText, sceneToSvg } from '../shared/who-charts.js';

/**
 * opts: { kind, range, sex, display ('z' | 'p'), points (от chartPoints), track: [[месец, стойност]…] — пунктир,
 *         empty — текст, когато няма точки в обхвата }
 */
export function whoChart(opts) {
  const host = h('div.who-chart-host');
  const info = h('div.who-chart-info', { 'aria-live': 'polite' });
  const wrap = h('div.who-chart-wrap', null, host, info);
  const points = opts.points || [];
  const hint = points.length
    ? 'Посочете или докоснете точка, за да видите измерването.'
    : (opts.empty || 'Няма измервания в този обхват: графиката е празна бланка.');
  info.textContent = hint;

  let width = 0;
  let scene = null;
  let active = -1;

  const render = () => {
    const w = Math.floor(host.clientWidth);
    if (!w || Math.abs(w - width) < 2) return;
    width = w;
    scene = buildChartScene({ ...opts, points, mode: 'screen', width: w });
    for (const op of scene.ops) if (op.t === 'dot' && op.idx !== undefined) op.title = pointText(opts.kind, scene.dots[op.idx].point);
    const label = `${chartTitle(opts.kind, opts.range)} ${SEX_WORDS[opts.sex === 'f' ? 'f' : 'm']}. ${chartSubtitle(opts.kind, opts.range, opts.display)}.`;
    host.innerHTML = sceneToSvg(scene, { label });
    if (active >= 0) mark(active);
  };

  const mark = (idx) => {
    for (const c of host.querySelectorAll('circle.on')) c.classList.remove('on');
    const c = host.querySelector(`circle[data-idx="${idx}"]`);
    if (c) c.classList.add('on');
  };

  const show = (target) => {
    const t = target && target.closest ? target.closest('[data-idx]') : null;
    if (!t || !scene) return;
    const idx = Number(t.dataset.idx);
    const d = scene.dots[idx];
    if (!d) return;
    active = idx;
    mark(idx);
    info.textContent = pointText(opts.kind, d.point);
  };
  host.addEventListener('pointerover', (e) => show(e.target));
  host.addEventListener('click', (e) => show(e.target));
  host.addEventListener('focusin', (e) => show(e.target));

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => {
      if (!host.isConnected) { if (width) ro.disconnect(); return; }
      render();
    });
    ro.observe(host);
  } else {
    requestAnimationFrame(render);
    window.addEventListener('resize', render);
  }
  return wrap;
}
