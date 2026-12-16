// Reads a ```chart fence in the format of Typora's official Charts extension
// (typora.chart) and turns it into the option object slides/charts.js draws:
//
//   type: bar | line | pie | area | stacked | donut | scatter | radar
//         (case-insensitive; any other value draws bars)
//   scatter rows: label, x, y   radar rows: axis name, value per series
//   title: Optional title
//   series: Name A, Name B        (optional, one name per value column)
//   label, value[, value2 ...]
export const CHART_TYPES = ["bar", "line", "pie", "area", "stacked", "donut", "scatter", "radar"];

// The `type:` value as written (last one wins, like parseChart), or "" when absent.
export function requestedChartType(source) {
  let type = "";
  for (const raw of String(source).split("\n")) {
    const match = /^type\s*:\s*(.*)$/i.exec(raw.trim());
    if (match) type = match[1].trim();
  }
  return type;
}

export function parseChart(source) {
  const meta = { type: "bar", title: "", series: "" };
  const rows = [];
  for (const raw of String(source).split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const option = /^(type|title|series)\s*:\s*(.*)$/i.exec(line);
    if (option) {
      meta[option[1].toLowerCase()] = option[2].trim();
      continue;
    }
    const cells = line.split(/\s*[,\t|]\s*/);
    const values = cells.slice(1).map(Number);
    if (cells.length < 2 || values.some((v) => !Number.isFinite(v))) throw new Error(`无法读取「${line}」，应为「名称, 数字」。`);
    rows.push({ label: cells[0], values });
  }
  if (!rows.length) throw new Error("图表没有数据行。");
  // Like the official Charts extension: an unknown type draws bars.
  const requested = meta.type.toLowerCase();
  const type = CHART_TYPES.includes(requested) ? requested : "bar";
  const option = {};
  if (meta.title) option.title = { text: meta.title };
  const names = meta.series ? meta.series.split(/\s*,\s*/) : [];
  if (type === "pie" || type === "donut") {
    option.series = [{ type: "pie", data: rows.map((r) => ({ name: r.label, value: r.values[0] })), ...(type === "donut" ? { radius: ["50%", "75%"] } : {}) }];
    return option;
  }
  if (type === "scatter") {
    if (rows.some((r) => r.values.length < 2)) throw new Error("散点图每行需要「名称, x, y」。");
    option.xAxis = { type: "value" };
    option.yAxis = { type: "value" };
    option.series = [{ type: "scatter", ...(names[0] ? { name: names[0] } : {}), data: rows.map((r) => ({ name: r.label, value: [r.values[0], r.values[1]] })) }];
    return option;
  }
  const count = Math.max(...rows.map((r) => r.values.length));
  if (type === "radar") {
    if (rows.length < 3) throw new Error("雷达图至少需要 3 行（3 个维度）。");
    option.radar = { indicator: rows.map((r) => ({ name: r.label })) };
    option.series = [{ type: "radar", data: Array.from({ length: count }, (_, i) => ({ name: names[i] || `系列 ${i + 1}`, value: rows.map((r) => r.values[i] ?? 0) })) }];
    if (count > 1 || names.length) option.legend = {};
    return option;
  }
  const kind = type === "stacked" ? "bar" : type === "area" ? "line" : type;
  const extra = type === "stacked" ? { stack: "total" } : type === "area" ? { areaStyle: {} } : {};
  option.xAxis = { type: "category", data: rows.map((r) => r.label) };
  option.yAxis = { type: "value" };
  option.series = Array.from({ length: count }, (_, i) => ({ type: kind, ...extra, ...(names[i] ? { name: names[i] } : {}), data: rows.map((r) => r.values[i] ?? 0) }));
  if (names.length) option.legend = {};
  return option;
}
