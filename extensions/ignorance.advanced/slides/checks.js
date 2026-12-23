import { presentationImageUrl } from "./remote-images.js";
import { headingText, parseInline, safeUrl } from "./core.js";
import { CHART_TYPES, parseChart, requestedChartType } from "./chart-source.js";
import { mermaidKind } from "./diagrams.js";

const INLINE_BLOCKS = new Set(["heading", "paragraph", "table_cell"]);

export function scanSlides(slides, imageResults = new Map(), customOrigin) {
  const checks = [];
  for (const [index, slide] of slides.entries()) {
    function add(blockId, kind, severity, message) {
      checks.push({ page: index + 1, title: slide.title || "无标题", blockId, kind, severity, message });
    }

    function scanInline(nodes, blockId) {
      for (const node of nodes) {
        if (node.children) scanInline(node.children, blockId);
        if (node.type !== "image") continue;
        const src = safeUrl(node.src, { image: true });
        const label = node.alt ? `「${node.alt}」` : "";
        const host = /^https?:\/\/([^/?#]+)/i.exec(String(node.src).trim())?.[1];
        const remote = presentationImageUrl(node.src, customOrigin);
        if (remote) {
          if (imageResults.get(remote) === "failed") {
            add(blockId, "image-remote", "error", `外链图片加载失败（${new URL(remote).hostname}）`);
          }
        } else if (host) {
          // Typora's extension frame blocks remote image requests.
          const domain = URL.canParse(node.src) ? new URL(node.src).hostname : "";
          const source = domain ? `（${domain}）` : "";
          add(blockId, "image-remote", "warning", `演示无法加载外链图片${source}`);
        } else if (!src) {
          add(blockId, "image-path", "error", `当前演示不支持此图片路径${label}`);
        } else if (imageResults.get(src) === "failed") {
          add(blockId, "image-embedded", "error", `内嵌图片加载失败${label}`);
        }
      }
    }

    function scanBlocks(nodes) {
      for (const node of nodes) {
        if (node.type === "table") {
          const rows = node.children.length;
          const columns = node.children.reduce((max, row) => Math.max(max, row.children.length), 0);
          if (columns > 8 || rows > 14) {
            add(node.id, "table", "warning", `表格含 ${columns} 列、${rows} 行，建议拆页`);
          }
        }
        if (node.type === "fences") {
          const lang = String(node.attrs?.lang || "").toLowerCase();
          const text = node.text || "";
          if (lang === "chart") {
            try {
              parseChart(text);
              const type = requestedChartType(text);
              if (type && !CHART_TYPES.includes(type.toLowerCase())) add(node.id, "chart", "warning", `不支持的图表类型「${type}」，已按柱状图显示`);
            } catch (error) {
              add(node.id, "chart", "error", `图表格式错误：${error.message}`);
            }
          } else if (lang === "mermaid") {
            if (!mermaidKind(text)) add(node.id, "mermaid", "error", "不支持的 Mermaid 类型，将显示源码");
          } else {
            const lines = text.trimEnd().split(/\r\n|\r|\n/).length;
            if (lines > 20) add(node.id, "code", "warning", `代码块有 ${lines} 行，建议拆页`);
          }
          continue;
        }
        if (INLINE_BLOCKS.has(node.type) && node.text?.includes("![")) {
          scanInline(parseInline(node.type === "heading" ? headingText(node) : node.text), node.id);
        }
        scanBlocks(node.children || []);
      }
    }

    scanBlocks(slide.nodes);
  }
  return checks;
}
