// Charts — a static fence renderer (docs/extensions.md §6.3): Typora sends
// the fence source, this returns SVG, Typora sanitizes and inlines it.
//
//   ```chart
//   type: bar | line | pie | area | stacked | donut | scatter | radar
//   title: Optional title
//   label, value[, value2 …]
//
// type is case-insensitive; an unknown type draws bars. Scatter rows are
// "label, x, y"; radar rows are one axis each (at least 3).
//   ```

const PALETTE = ["#4e79a7", "#f28e2b", "#e15759", "#76b7b2", "#59a14f", "#edc948", "#b07aa1", "#ff9da7"];

function parse(source) {
  const options = { type: "bar", title: "" };
  const rows = [];
  for (const raw of source.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const option = /^(type|title|series)\s*:\s*(.*)$/i.exec(line);
    if (option) {
      options[option[1].toLowerCase()] = option[2].trim();
      continue;
    }
    const cells = line.split(/\s*[,\t|]\s*/);
    const values = cells.slice(1).map(Number);
    if (cells.length < 2 || values.some((v) => !Number.isFinite(v))) throw new Error(`Cannot read "${line}": expected "label, number".`);
    rows.push({ label: cells[0], values });
  }
  if (!rows.length) throw new Error("No data rows.");
  options.type = options.type.toLowerCase();
  options.series = options.series ? options.series.split(/\s*,\s*/) : [];
  if (options.type === "scatter" && rows.some((r) => r.values.length < 2)) throw new Error("Scatter rows need \"label, x, y\".");
  if (options.type === "radar" && rows.length < 3) throw new Error("Radar needs at least 3 rows, one per axis.");
  return { options, rows };
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

function axisChart({ options, rows }, theme) {
  // A legend row sits between the title and the plot, so it never covers data.
  const W = 640, H = 360, L = 48, R = 16, B = 40;
  const T = (options.title ? 40 : 16) + (options.series.length ? 20 : 0);
  const series = Math.max(...rows.map((r) => r.values.length));
  const stacked = options.type === "stacked";
  // Stacked bars: positive and negative values pile up separately from zero.
  const ends = stacked ? rows.flatMap((r) => [r.values.reduce((a, v) => a + Math.max(0, v), 0), r.values.reduce((a, v) => a + Math.min(0, v), 0)]) : rows.flatMap((r) => r.values);
  const max = Math.max(0, ...ends);
  const min = Math.min(0, ...ends);
  const span = max - min || 1;
  const y = (v) => T + (H - T - B) * (1 - (v - min) / span);
  const slot = (W - L - R) / rows.length;
  const fg = theme.foreground;
  let out = "";
  for (let i = 0; i <= 4; i++) {
    const v = min + (span * i) / 4;
    out += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="${theme.border}" stroke-width="1"/>`;
    out += `<text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="${fg}">${+v.toFixed(2)}</text>`;
  }
  rows.forEach((row, i) => {
    out += `<text x="${L + slot * (i + 0.5)}" y="${H - B + 16}" text-anchor="middle" font-size="11" fill="${fg}">${esc(row.label)}</text>`;
  });
  for (let s = 0; s < series; s++) {
    const color = PALETTE[s % PALETTE.length];
    if (options.type === "line" || options.type === "area") {
      const points = rows.map((row, i) => `${L + slot * (i + 0.5)},${y(row.values[s] ?? 0)}`).join(" ");
      if (options.type === "area") out += `<polygon points="${L + slot * 0.5},${y(0)} ${points} ${L + slot * (rows.length - 0.5)},${y(0)}" fill="${color}" fill-opacity="0.2"/>`;
      out += `<polyline points="${points}" fill="none" stroke="${color}" stroke-width="2"/>`;
      rows.forEach((row, i) => (out += `<circle cx="${L + slot * (i + 0.5)}" cy="${y(row.values[s] ?? 0)}" r="3" fill="${color}"/>`));
    } else if (stacked) {
      rows.forEach((row, i) => {
        const v = row.values[s] ?? 0;
        const base = row.values.slice(0, s).reduce((a, u) => a + (Math.sign(u) === Math.sign(v) ? u : 0), 0);
        out += `<rect x="${L + slot * i + slot * 0.2}" y="${Math.min(y(base), y(base + v))}" width="${slot * 0.6}" height="${Math.abs(y(base + v) - y(base))}" fill="${color}"><title>${esc(row.label)}: ${v}</title></rect>`;
      });
    } else {
      const bar = (slot * 0.7) / series;
      rows.forEach((row, i) => {
        const v = row.values[s] ?? 0;
        const x = L + slot * i + slot * 0.15 + bar * s;
        out += `<rect x="${x}" y="${Math.min(y(v), y(0))}" width="${bar}" height="${Math.abs(y(v) - y(0))}" fill="${color}"><title>${esc(row.label)}: ${v}</title></rect>`;
      });
    }
  }
  out += legend(options.series, L, T - 20, fg);
  return frame(W, H, options.title, theme, out);
}

function pieChart({ options, rows }, theme) {
  const W = 480, H = 320, cx = 160, cy = options.title ? 180 : 160, r = 120;
  const total = rows.reduce((sum, row) => sum + Math.max(0, row.values[0]), 0) || 1;
  let angle = -Math.PI / 2;
  let out = "";
  rows.forEach((row, i) => {
    const value = Math.max(0, row.values[0]);
    const sweep = (value / total) * Math.PI * 2;
    const x1 = cx + r * Math.cos(angle), y1 = cy + r * Math.sin(angle);
    angle += sweep;
    const x2 = cx + r * Math.cos(angle), y2 = cy + r * Math.sin(angle);
    const color = PALETTE[i % PALETTE.length];
    out += `<path d="M${cx},${cy} L${x1},${y1} A${r},${r} 0 ${sweep > Math.PI ? 1 : 0} 1 ${x2},${y2} Z" fill="${color}" stroke="${theme.background}" stroke-width="${options.type === "donut" ? 2 : 0}"><title>${esc(row.label)}: ${value}</title></path>`;
    out += `<rect x="310" y="${60 + i * 20}" width="12" height="12" fill="${color}"/>`;
    out += `<text x="328" y="${71 + i * 20}" font-size="12" fill="${theme.foreground}">${esc(row.label)} (${Math.round((value / total) * 100)}%)</text>`;
  });
  if (options.type === "donut") out += `<circle cx="${cx}" cy="${cy}" r="${r * 0.55}" fill="${theme.background}"/>`;
  return frame(W, H, options.title, theme, out);
}

function scatterChart({ options, rows }, theme) {
  const W = 640, H = 360, L = 48, R = 16, T = options.title ? 40 : 16, B = 40;
  const xs = rows.map((r) => r.values[0]), ys = rows.map((r) => r.values[1]);
  const x0 = Math.min(0, ...xs), x1 = Math.max(0, ...xs), y0 = Math.min(0, ...ys), y1 = Math.max(0, ...ys);
  const x = (v) => L + (W - L - R - 8) * ((v - x0) / (x1 - x0 || 1));
  const y = (v) => T + (H - T - B) * (1 - (v - y0) / (y1 - y0 || 1));
  const fg = theme.foreground;
  let out = "";
  for (let i = 0; i <= 4; i++) {
    const vy = y0 + ((y1 - y0) * i) / 4, vx = x0 + ((x1 - x0) * i) / 4;
    out += `<line x1="${L}" x2="${W - R}" y1="${y(vy)}" y2="${y(vy)}" stroke="${theme.border}" stroke-width="1"/>`;
    out += `<text x="${L - 6}" y="${y(vy) + 4}" text-anchor="end" font-size="11" fill="${fg}">${+vy.toFixed(2)}</text>`;
    out += `<text x="${x(vx)}" y="${H - B + 16}" text-anchor="middle" font-size="11" fill="${fg}">${+vx.toFixed(2)}</text>`;
  }
  rows.forEach((row) => (out += `<circle cx="${x(row.values[0])}" cy="${y(row.values[1])}" r="4" fill="${PALETTE[0]}" fill-opacity="0.85"><title>${esc(row.label)}: ${row.values[0]}, ${row.values[1]}</title></circle>`));
  return frame(W, H, options.title, theme, out);
}

function radarChart({ options, rows }, theme) {
  const top = (options.title ? 40 : 16) + (options.series.length ? 20 : 0);
  const W = 480, H = 320 + top, cx = W / 2, cy = top + 160, r = 120;
  const series = Math.max(...rows.map((row) => row.values.length));
  const max = Math.max(...rows.flatMap((row) => row.values)) || 1;
  const at = (i, v) => {
    const a = -Math.PI / 2 + (i / rows.length) * Math.PI * 2;
    return [cx + r * v * Math.cos(a), cy + r * v * Math.sin(a)];
  };
  const fg = theme.foreground;
  let out = "";
  for (let ring = 1; ring <= 4; ring++) out += `<polygon points="${rows.map((_, i) => at(i, ring / 4).join(",")).join(" ")}" fill="none" stroke="${theme.border}" stroke-width="1"/>`;
  rows.forEach((row, i) => {
    const [x, y] = at(i, 1), [lx, ly] = at(i, 1.15);
    out += `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" stroke="${theme.border}" stroke-width="1"/>`;
    out += `<text x="${lx}" y="${ly + 4}" text-anchor="${Math.abs(lx - cx) < 4 ? "middle" : lx > cx ? "start" : "end"}" font-size="11" fill="${fg}">${esc(row.label)}</text>`;
  });
  for (let s = 0; s < series; s++) {
    const color = PALETTE[s % PALETTE.length];
    out += `<polygon points="${rows.map((row, i) => at(i, Math.max(0, row.values[s] ?? 0) / max).join(",")).join(" ")}" fill="${color}" fill-opacity="0.2" stroke="${color}" stroke-width="2"/>`;
  }
  out += legend(options.series, 16, top - 20, fg);
  return frame(W, H, options.title, theme, out);
}

function legend(names, x, y, fg) {
  let out = "";
  for (const [s, name] of names.entries()) {
    out += `<rect x="${x}" y="${y}" width="10" height="10" fill="${PALETTE[s % PALETTE.length]}"/>`;
    out += `<text x="${x + 15}" y="${y + 9}" font-size="11" fill="${fg}">${esc(name)}</text>`;
    x += 15 + [...String(name)].reduce((w, ch) => w + (ch.codePointAt(0) > 255 ? 11 : 7), 0) + 16;
  }
  return out;
}

function frame(W, H, title, theme, body) {
  const heading = title ? `<text x="${W / 2}" y="24" text-anchor="middle" font-size="15" font-weight="600" fill="${theme.foreground}">${esc(title)}</text>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="-apple-system, Segoe UI, sans-serif">${heading}${body}</svg>`;
}

window.typora.view.onRender(({ source, theme }) => {
  const chart = parse(source);
  const draw = { pie: pieChart, donut: pieChart, scatter: scatterChart, radar: radarChart }[chart.options.type] || axisChart;
  return { svg: draw(chart, theme) };
});
