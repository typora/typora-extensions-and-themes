// Built-in chart renderer for slides: draws an option object (bar, stacked bar,
// line, area, pie, donut, scatter and radar; see chart-source.js for the fence format) as an SVG string. No chart
// library is bundled.
import { palette, esc, textWidth } from "./colors.js";

const one = (v) => (Array.isArray(v) ? v[0] : v) || {};
const list = (v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
const num = (v) => {
  const raw = Array.isArray(v) ? v[v.length - 1] : v && typeof v === "object" ? v.value : v;
  const n = Number(raw);
  return Number.isFinite(n) ? n : 0;
};
const fmt = (n) => (Math.abs(n) >= 1e4 ? String(Math.round(n * 10) / 10).replace(/\B(?=(\d{3})+(?!\d))/g, ",") : String(Math.round(n * 100) / 100));
const f = (n) => Math.round(n * 10) / 10;

function niceScale(min, max, count = 5) {
  if (min === max) max = min + 1;
  const span = max - min;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || 10 * mag;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = lo; v <= hi + step / 1000; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
  return { lo, hi, ticks };
}

function smoothPath(points) {
  if (points.length < 3) return "M" + points.map((p) => `${f(p[0])},${f(p[1])}`).join("L");
  let d = `M${f(points[0][0])},${f(points[0][1])}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] || points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] || p2;
    d += `C${f(p1[0] + (p2[0] - p0[0]) / 6)},${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)},${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])},${f(p2[1])}`;
  }
  return d;
}

// Bar with a rounded outer end; (x, y) is the top-left of the box.
function barPath(x, y, w, h, r, end) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  if (!r) return `M${f(x)},${f(y)}h${f(w)}v${f(h)}h${f(-w)}z`;
  if (end === "top") return `M${f(x)},${f(y + h)}V${f(y + r)}Q${f(x)},${f(y)} ${f(x + r)},${f(y)}H${f(x + w - r)}Q${f(x + w)},${f(y)} ${f(x + w)},${f(y + r)}V${f(y + h)}z`;
  return `M${f(x)},${f(y)}H${f(x + w)}V${f(y + h - r)}Q${f(x + w)},${f(y + h)} ${f(x + w - r)},${f(y + h)}H${f(x + r)}Q${f(x)},${f(y + h)} ${f(x)},${f(y + h - r)}z`;
}

function arcPath(cx, cy, r0, r1, a0, a1) {
  const pt = (r, a) => `${f(cx + r * Math.cos(a))},${f(cy + r * Math.sin(a))}`;
  if (a1 - a0 >= Math.PI * 2 - 1e-4) {
    const ring = (r, sweep) => `M${f(cx - r)},${f(cy)}A${r},${r} 0 1 ${sweep} ${f(cx + r)},${f(cy)}A${r},${r} 0 1 ${sweep} ${f(cx - r)},${f(cy)}z`;
    return ring(r1, 1) + (r0 > 0 ? ring(r0, 0) : "");
  }
  const large = a1 - a0 > Math.PI ? 1 : 0;
  let d = `M${pt(r1, a0)}A${r1},${r1} 0 ${large} 1 ${pt(r1, a1)}`;
  d += r0 > 0 ? `L${pt(r0, a1)}A${r0},${r0} 0 ${large} 0 ${pt(r0, a0)}z` : `L${f(cx)},${f(cy)}z`;
  return d;
}

export function renderChartSvg(option, theme, size = {}) {
  const c = palette(theme);
  const width = size.width || 960;
  const height = size.height || option.height || 460;
  const colors = Array.isArray(option.color) && option.color.length ? option.color : c.series;
  const series = list(option.series);
  if (!series.length) throw new Error("没有 series，无法画图。");
  const text = (x, y, s, o = {}) =>
    `<text x="${f(x)}" y="${f(y)}" font-size="${o.size || 18}" fill="${o.fill || c.muted}" text-anchor="${o.anchor || "middle"}"${o.weight ? ` font-weight="${o.weight}"` : ""}>${esc(s)}</text>`;
  const out = [];
  let top = 16;

  const title = one(option.title);
  if (title.text) {
    out.push(text(8, top + 24, title.text, { size: 28, fill: c.fg, anchor: "start", weight: 500 }));
    top += 36;
    if (title.subtext) {
      out.push(text(8, top + 14, title.subtext, { size: 18, anchor: "start" }));
      top += 26;
    }
  }

  const isPie = series.every((s) => s.type === "pie");
  if (!isPie && series.some((s) => s.type === "pie")) throw new Error("pie 不能与 bar、line 画在同一张图里。");
  for (const solo of ["scatter", "radar"]) {
    if (series.some((s) => s.type === solo) && !series.every((s) => s.type === solo)) throw new Error(`${solo} 不能与其他类型画在同一张图里。`);
  }
  const isRadar = series[0].type === "radar";
  const isScatter = series[0].type === "scatter";

  const catAxis = one(option.xAxis);
  const valAxis = one(option.yAxis);
  const dataLen = Math.max(...series.map((s) => list(s.data).length));
  const categories = isPie || isRadar || isScatter ? [] : list(catAxis.data).length ? list(catAxis.data).map((d) => (d && typeof d === "object" ? d.value : d)) : Array.from({ length: dataLen }, (_, i) => String(i + 1));

  // Legend: series names, or slice names for a pie.
  const names = isPie || isRadar ? list(series[0].data).map((d, i) => String(d?.name ?? i + 1)) : series.map((s, i) => String(s.name ?? `系列 ${i + 1}`));
  const showLegend = option.legend !== undefined ? option.legend?.show !== false : isPie || isScatter ? false : names.length > 1;
  if (showLegend) {
    const items = names.map((n) => ({ n, w: 12 + 8 + textWidth(n, 18) + 28 }));
    const total = items.reduce((a, b) => a + b.w, 0) - 28;
    let x = (width - total) / 2;
    const y = top + 14;
    items.forEach((it, i) => {
      out.push(`<circle cx="${f(x + 6)}" cy="${f(y - 6)}" r="6" fill="${colors[i % colors.length]}"/>`);
      out.push(text(x + 20, y, it.n, { anchor: "start" }));
      x += it.w;
    });
    top += 40;
  }

  if (isPie) {
    const s = series[0];
    const data = list(s.data).map((d, i) => ({ name: names[i], value: Math.max(0, num(d)) }));
    const sum = data.reduce((a, d) => a + d.value, 0);
    if (!sum) throw new Error("饼图的数据合计为 0。");
    const radius = list(s.radius);
    const pct = (v, base, fallback) => (typeof v === "string" && v.endsWith("%") ? (parseFloat(v) / 100) * base : Number.isFinite(Number(v)) && v !== undefined ? Number(v) : fallback);
    const area = { x: 0, y: top, w: width, h: height - top - 12 };
    const base = Math.min(area.w * 0.5, area.h) / 2;
    const r1 = pct(radius.length > 1 ? radius[1] : radius[0], base, base * 0.75);
    const r0 = radius.length > 1 ? pct(radius[0], base, 0) : 0;
    const cx = width / 2;
    const cy = area.y + area.h / 2;
    let a = -Math.PI / 2;
    data.forEach((d, i) => {
      const a1 = a + (d.value / sum) * Math.PI * 2;
      out.push(`<path d="${arcPath(cx, cy, r0, r1, a, a1)}" fill="${colors[i % colors.length]}" stroke="${c.bg}" stroke-width="3" stroke-linejoin="round"/>`);
      const mid = (a + a1) / 2;
      const right = Math.cos(mid) >= 0;
      const lx = cx + (r1 + 18) * Math.cos(mid);
      const ly = cy + (r1 + 18) * Math.sin(mid);
      if (d.value / sum > 0.015) {
        out.push(`<polyline points="${f(cx + (r1 + 2) * Math.cos(mid))},${f(cy + (r1 + 2) * Math.sin(mid))} ${f(lx)},${f(ly)}" fill="none" stroke="${c.line}" stroke-width="1.5"/>`);
        out.push(text(lx + (right ? 6 : -6), ly + 6, `${d.name} ${Math.round((d.value / sum) * 1000) / 10}%`, { anchor: right ? "start" : "end", fill: c.fg }));
      }
      a = a1;
    });
    return wrap(out, width, height, c);
  }

  if (isRadar) {
    const axes = list(one(option.radar).indicator).map((d) => String(d?.name ?? ""));
    const data = list(series[0].data).map((d) => list(d?.value ?? d).map(num));
    const max = niceScale(0, Math.max(...data.flat(), ...list(one(option.radar).indicator).map((d) => num(d?.max)))).hi;
    const cx = width / 2;
    const cy = top + (height - top) / 2;
    const r = Math.min(width * 0.32, (height - top) / 2 - 40);
    const at = (k, v) => {
      const a = -Math.PI / 2 + (k / axes.length) * Math.PI * 2;
      return [cx + r * v * Math.cos(a), cy + r * v * Math.sin(a)];
    };
    for (let ring = 1; ring <= 4; ring++) out.push(`<polygon points="${axes.map((_, k) => at(k, ring / 4).map(f).join(",")).join(" ")}" fill="none" stroke="${c.grid}" stroke-width="1.5"/>`);
    axes.forEach((name, k) => {
      const [x, y] = at(k, 1);
      out.push(`<line data-spoke x1="${f(cx)}" y1="${f(cy)}" x2="${f(x)}" y2="${f(y)}" stroke="${c.grid}" stroke-width="1.5"/>`);
      const [lx, ly] = at(k, 1.12);
      out.push(text(lx, ly + 6, name, { anchor: Math.abs(lx - cx) < 4 ? "middle" : lx > cx ? "start" : "end", fill: c.fg }));
    });
    data.forEach((vals, i) => {
      const color = colors[i % colors.length];
      const pts = axes.map((_, k) => at(k, Math.max(0, vals[k] ?? 0) / max));
      out.push(`<polygon points="${pts.map((p) => p.map(f).join(",")).join(" ")}" fill="${color}" fill-opacity="0.18" stroke="${color}" stroke-width="3" stroke-linejoin="round"/>`);
      pts.forEach((p) => out.push(`<circle cx="${f(p[0])}" cy="${f(p[1])}" r="4.5" fill="${c.bg}" stroke="${color}" stroke-width="2.5"/>`));
    });
    return wrap(out, width, height, c);
  }

  if (isScatter) {
    const pts = series.flatMap((s, i) => list(s.data).map((d) => ({ i, xy: list(d?.value ?? d).map(num) })));
    const sx = niceScale(Math.min(0, ...pts.map((p) => p.xy[0])), Math.max(...pts.map((p) => p.xy[0])));
    const sy = niceScale(Math.min(0, ...pts.map((p) => p.xy[1])), Math.max(...pts.map((p) => p.xy[1])));
    const yl = sy.ticks.map(fmt);
    const x0 = 8 + Math.max(...yl.map((t) => textWidth(t, 18))) + 16;
    const x1 = width - 24;
    const y0 = top + 12;
    const y1 = height - 44;
    const px = (v) => x0 + ((v - sx.lo) / (sx.hi - sx.lo)) * (x1 - x0);
    const py = (v) => y1 - ((v - sy.lo) / (sy.hi - sy.lo)) * (y1 - y0);
    sy.ticks.forEach((t, k) => {
      out.push(`<line x1="${x0}" y1="${f(py(t))}" x2="${x1}" y2="${f(py(t))}" stroke="${c.grid}" stroke-width="1.5"/>`);
      out.push(text(x0 - 14, py(t) + 6, yl[k], { anchor: "end" }));
    });
    sx.ticks.forEach((t) => out.push(text(px(t), y1 + 28, fmt(t))));
    pts.forEach((p) => out.push(`<circle cx="${f(px(p.xy[0]))}" cy="${f(py(p.xy[1]))}" r="7" fill="${colors[p.i % colors.length]}" fill-opacity="0.85"/>`));
    return wrap(out, width, height, c);
  }

  // Cartesian geometry: categories along x, values along y.
  const values = series.map((s) => categories.map((_, k) => num(list(s.data)[k])));
  // Stacked bars: each series starts where the previous one in its stack ended.
  const base = values.map((row) => row.map(() => 0));
  const sums = {};
  series.forEach((s, i) => {
    if (s.type !== "bar" || s.stack === undefined) return;
    const acc = (sums[s.stack] ||= { pos: categories.map(() => 0), neg: categories.map(() => 0) });
    values[i].forEach((v, k) => {
      const side = v >= 0 ? acc.pos : acc.neg;
      base[i][k] = side[k];
      side[k] += v;
    });
  });
  const ends = values.flatMap((row, i) => row.map((v, k) => base[i][k] + v));
  let lo = Math.min(0, ...ends);
  let hi = Math.max(0, ...ends);
  if (Number.isFinite(valAxis.min)) lo = valAxis.min;
  if (Number.isFinite(valAxis.max)) hi = valAxis.max;
  const scale = niceScale(lo, hi === lo ? lo + 1 : hi);
  const tickLabels = scale.ticks.map(fmt);
  const yLabelW = Math.max(...tickLabels.map((t) => textWidth(t, 18)));
  const x0 = 8 + yLabelW + 16;
  const x1 = width - 24;
  const y0 = top + 12;
  const y1 = height - 44;
  const band = (x1 - x0) / categories.length;
  const along = (v) => y1 - ((v - scale.lo) / (scale.hi - scale.lo)) * (y1 - y0);

  scale.ticks.forEach((t, i) => {
    const p = along(t);
    out.push(`<line x1="${x0}" y1="${f(p)}" x2="${x1}" y2="${f(p)}" stroke="${c.grid}" stroke-width="1.5"/>`);
    out.push(text(x0 - 14, p + 6, tickLabels[i], { anchor: "end" }));
  });
  const zero = along(0);
  out.push(`<line x1="${x0}" y1="${f(zero)}" x2="${x1}" y2="${f(zero)}" stroke="${c.border}" stroke-width="1.5"/>`);
  categories.forEach((k, i) => out.push(text(x0 + band * (i + 0.5), y1 + 28, k)));

  // Bars: one slot per unstacked series or per stack, side by side.
  const groups = [];
  const slotOf = new Map();
  series.forEach((s, i) => {
    if (s.type !== "bar") return;
    const key = s.stack === undefined ? `#${i}` : `stack:${s.stack}`;
    let gi = groups.indexOf(key);
    if (gi < 0) gi = groups.push(key) - 1;
    slotOf.set(s, gi);
  });
  const bars = series.map((s, i) => ({ s, i })).filter((e) => e.s.type === "bar");
  const slot = Math.min(56, (band * 0.64) / Math.max(1, groups.length));
  const gap = 6;
  bars.forEach(({ s, i }) => {
    const g = slotOf.get(s);
    const color = colors[i % colors.length];
    const stacked = s.stack !== undefined;
    categories.forEach((_, k) => {
      const v = values[i][k];
      if (!v) return;
      const a = along(base[i][k]);
      const b = along(base[i][k] + v);
      const m = x0 + band * (k + 0.5) - (groups.length * (slot + gap) - gap) / 2 + g * (slot + gap);
      const outer = !stacked || !series.some((t, j) => j > i && t.stack === s.stack && Math.sign(values[j][k]) === Math.sign(v));
      out.push(`<path d="${barPath(m, Math.min(a, b), slot, Math.abs(b - a), outer ? 6 : 0, v >= 0 ? "top" : "bottom")}" fill="${color}"/>`);
    });
  });

  // Lines draw above the bars.
  series.forEach((s, i) => {
    if (s.type !== "line") return;
    const color = colors[i % colors.length];
    const pts = categories.map((_, k) => [x0 + band * (k + 0.5), along(values[i][k])]);
    const d = s.smooth ? smoothPath(pts) : "M" + pts.map((p) => `${f(p[0])},${f(p[1])}`).join("L");
    if (s.areaStyle) out.push(`<path d="${d}L${f(pts[pts.length - 1][0])},${f(zero)}L${f(pts[0][0])},${f(zero)}z" fill="${color}" fill-opacity="0.14"/>`);
    out.push(`<path d="${d}" fill="none" stroke="${color}" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>`);
    pts.forEach((p) => out.push(`<circle cx="${f(p[0])}" cy="${f(p[1])}" r="5.5" fill="${c.bg}" stroke="${color}" stroke-width="3"/>`));
  });

  return wrap(out, width, height, c);
}

function wrap(parts, width, height, c) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" font-family='${c.font.replace(/'/g, "")}'>${parts.join("")}</svg>`;
}
