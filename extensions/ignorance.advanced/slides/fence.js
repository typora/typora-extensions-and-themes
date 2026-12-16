import { parseChart } from "./chart-source.js";
import { renderChartSvg } from "./charts.js";
import { renderMermaidSvg } from "./diagrams.js";

export function resolveFence(language, source, theme) {
  try {
    if (language === "chart") {
      return { className: "chart", svg: renderChartSvg(parseChart(source), theme, { width: 960, height: 460 }) };
    }
    if (language === "mermaid") {
      return { className: "diagram", svg: renderMermaidSvg(source, theme) };
    }
  } catch (error) {
    return { source, message: String(error?.message || error).split("\n")[0] };
  }
  return { source };
}
