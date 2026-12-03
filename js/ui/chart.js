// رسم بياني SVG خفيف بلا مكتبات: أعمدة للمبيعات + خط للربح، مع تلميح تفاعلي (ماوس/لمس).
// بلا CDN = أسرع وأبسط وأمان أعلى (CSP) ويعمل دون إنترنت.
const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, text) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (text != null) n.textContent = text;
  return n;
};

function niceTicks(min, max, count = 4) {
  if (max === min) max = min + 1;
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
  return { ticks, lo: ticks[0], hi: ticks[ticks.length - 1] };
}

// points: [{ label, sales, profit, purchases }]
// opts: { fmt(n) => string, compact(n) => string, names: { sales, profit, purchases } }
export function drawChart(container, points, opts) {
  container.replaceChildren();
  container.classList.add('chart');
  const W = Math.max(container.clientWidth || 320, 260);
  const H = 250;
  const m = { l: 46, r: 10, t: 12, b: 28 };
  const pw = W - m.l - m.r; const ph = H - m.t - m.b;
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', direction: 'ltr',
    'aria-label': `${opts.names.sales} / ${opts.names.profit}` });

  const vals = points.flatMap((p) => [p.sales, p.profit, 0]);
  const { ticks, lo, hi } = niceTicks(Math.min(...vals), Math.max(...vals));
  const y = (v) => m.t + ph - ((v - lo) / (hi - lo)) * ph;
  const n = points.length;
  const slot = pw / n;
  const x = (i) => m.l + slot * i + slot / 2;

  for (const tv of ticks) {
    svg.append(el('line', { x1: m.l, x2: W - m.r, y1: y(tv), y2: y(tv), class: tv === 0 ? 'ch-zero' : 'ch-grid' }));
    svg.append(el('text', { x: m.l - 6, y: y(tv) + 4, 'text-anchor': 'end', class: 'ch-tick' }, opts.compact(tv)));
  }
  const bw = Math.max(2, Math.min(28, slot * 0.62));
  points.forEach((p, i) => {
    const top = y(Math.max(p.sales, 0)); const base = y(0);
    svg.append(el('rect', { x: x(i) - bw / 2, y: Math.min(top, base), width: bw, height: Math.max(Math.abs(base - top), p.sales ? 1 : 0), rx: Math.min(3, bw / 3), class: 'ch-bar' }));
  });
  if (n > 1) svg.append(el('polyline', { points: points.map((p, i) => `${x(i)},${y(p.profit)}`).join(' '), class: 'ch-line', fill: 'none' }));
  if (n <= 45) points.forEach((p, i) => svg.append(el('circle', { cx: x(i), cy: y(p.profit), r: 3, class: 'ch-dot' })));

  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(pw / 64))));
  points.forEach((p, i) => { if ((n - 1 - i) % every === 0) svg.append(el('text', { x: x(i), y: H - 8, 'text-anchor': 'middle', class: 'ch-tick' }, p.label)); });

  const hl = el('rect', { y: m.t, width: slot, height: ph, class: 'ch-hl', visibility: 'hidden' });
  svg.insertBefore(hl, svg.firstChild);
  const tip = document.createElement('div');
  tip.className = 'ch-tip'; tip.hidden = true;
  const overlay = el('rect', { x: m.l, y: m.t, width: pw, height: ph, fill: 'transparent' });
  svg.append(overlay);

  const show = (ev) => {
    const r = svg.getBoundingClientRect();
    const px = (ev.clientX - r.left) * (W / r.width);
    const i = Math.min(n - 1, Math.max(0, Math.floor((px - m.l) / slot)));
    const p = points[i];
    hl.setAttribute('x', m.l + slot * i); hl.setAttribute('visibility', 'visible');
    tip.replaceChildren();
    const row = (cls, name, v) => { const d = document.createElement('div'); d.className = cls; d.textContent = `${name}: ${opts.fmt(v)}`; return d; };
    const head = document.createElement('strong'); head.textContent = p.fullLabel ?? p.label;
    tip.append(head, row('t-s', opts.names.sales, p.sales), row('t-p', opts.names.profit, p.profit), row('t-b', opts.names.purchases, p.purchases));
    tip.hidden = false;
    const cx = x(i) * (r.width / W);
    const tw = tip.offsetWidth || 150;
    tip.style.left = `${Math.min(Math.max(cx - tw / 2, 0), r.width - tw)}px`;
  };
  const hide = () => { tip.hidden = true; hl.setAttribute('visibility', 'hidden'); };
  overlay.addEventListener('pointermove', show);
  overlay.addEventListener('pointerdown', show);
  overlay.addEventListener('pointerleave', hide);

  container.append(svg, tip);
}
