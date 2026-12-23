import { calculateTable, canSortWithFormula } from "./table-formula.js";
import { appendTotal, csvToTable, findTables, parseTable, renderTable, sortRows, transposeTable } from "./table-tools.js";

const FORMULA = /^(?:\r\n|\r|\n)[ \t\r\n]*<!--\s*tblfm\s*:\s*([^\r\n]*?)\s*-->/;
const FORMULA_START = /^(?:\r\n|\r|\n)[ \t\r\n]*<!--\s*tblfm\s*:/;
const TOTAL_MARKER = /^(?:\r\n|\r|\n)[ \t\r\n]*<!-- ignorance-advanced-total: ([^\r\n]*?) -->/;
const ACTIONS = ["table-sort-asc", "table-sort-desc", "table-recalculate", "table-total", "table-transpose"];

function selectionTable(blocks, anchor) {
  const byId = new Map(blocks.map((block) => [block.id, block]));
  let column;
  let block = byId.get(anchor.blockId);
  while (block && block.type !== "table") {
    if (block.type === "table_cell") {
      column = blocks.filter((cell) => cell.type === "table_cell" && cell.parent === block.parent)
        .findIndex((cell) => cell.id === block.id);
    } else if (Number.isInteger(block.attrs?.columnIndex)) {
      column = block.attrs.columnIndex;
    }
    block = byId.get(block.parent);
  }
  return { block, column };
}

function sameCells(source, host) {
  return source.length === host.length && source.every((cell, index) => cell === host[index]);
}

function locateTable(markdown, blocks, target) {
  const candidates = findTables(markdown);
  const tables = blocks.filter((block) => block.type === "table");
  if (tables.length !== candidates.length) return null;
  const index = tables.indexOf(target);
  const location = candidates[index];
  if (!location) return null;
  if (target.text) return target.text.trimEnd() === location.source ? location : null;
  const rows = blocks.filter((block) => block.type === "table_row" && block.parent === target.id);
  const cells = [location.table.header, ...location.table.rows];
  const match = rows.length === cells.length && rows.every((row, index) => {
    const host = blocks.filter((cell) => cell.type === "table_cell" && cell.parent === row.id).map((cell) => cell.text ?? "");
    return sameCells(cells[index], host);
  });
  return match ? location : null;
}

function totalSignature(row) {
  return encodeURIComponent(JSON.stringify(row));
}

function totalMarker(ending, row) {
  return ending + ending + `<!-- ignorance-advanced-total: ${totalSignature(row)} -->`;
}

async function applyTable(api, action) {
  const selection = await api.editor.getSelection();
  if (!selection?.anchor) return api.ui.toast("请将光标放在表格内");
  const blocks = await api.document.getBlocks();
  const { block, column } = selectionTable(blocks, selection.anchor);
  if (!block) return api.ui.toast("请将光标放在表格内");
  const markdown = await api.editor.getMarkdown();
  const location = locateTable(markdown, blocks, block);
  if (!location) return api.ui.toast("无法唯一定位当前表格");
  const { start, end, source, table } = location;
  const afterTable = markdown.slice(end);
  const formulaMatch = FORMULA.exec(afterTable);
  const formula = formulaMatch?.[1];
  const markerStart = formulaMatch?.[0].length ?? 0;
  const marker = TOTAL_MARKER.exec(afterTable.slice(markerStart));
  const lastRow = table.rows.at(-1);
  const hasTotal = Boolean(marker && lastRow && marker[1] === totalSignature(lastRow));
  let suffix = afterTable;
  const hasFormula = FORMULA_START.test(afterTable);
  let replacement;
  let errors = [];
  let sortMessage;
  if (action === "table-recalculate") {
    if (!formula) return api.ui.toast("表格下方没有 tblfm 公式");
    const result = calculateTable(table.rows, formula);
    errors = result.errors;
    replacement = renderTable(table, result.rows);
    if (hasTotal) {
      suffix = afterTable.slice(0, markerStart) + totalMarker(table.ending, result.rows.at(-1))
        + afterTable.slice(markerStart + marker[0].length);
    }
  } else if (action === "table-total") {
    if (marker && !hasTotal) return api.ui.toast("无法确认合计行，请检查表格下方的合计标记");
    const data = hasTotal ? { ...table, rows: table.rows.slice(0, -1), bodyLines: table.bodyLines.slice(0, -1) } : table;
    replacement = appendTotal(data);
    suffix = afterTable.slice(0, markerStart) + totalMarker(table.ending, parseTable(replacement).rows.at(-1))
      + afterTable.slice(markerStart + (marker?.[0].length ?? 0));
  } else if (action === "table-transpose") {
    if (hasFormula) return api.ui.toast("带 tblfm 公式的表格不能转置");
    replacement = transposeTable(table);
    if (marker) suffix = afterTable.slice(marker[0].length);
  } else {
    if (hasFormula && (formula === undefined || !canSortWithFormula(formula, table.header.length))) {
      return api.ui.toast("无法确认排序后公式仍有效，请检查 tblfm 公式");
    }
    if (marker && !hasTotal) return api.ui.toast("无法确认合计行，请检查表格下方的合计标记");
    const descending = action === "table-sort-desc";
    const direction = descending ? "降序" : "升序";
    let sortColumn = column;
    if (sortColumn === undefined) {
      const input = await api.ui.input({
        prompt: `选择${direction}排序列（1–${table.header.length}）`,
        placeholder: table.header.map((heading, index) => `${index + 1} ${heading}`).join("、"),
      });
      if (input == null) return;
      sortColumn = /^\d+$/.test(input.trim()) ? Number(input) - 1 : -1;
    }
    if (sortColumn < 0 || sortColumn >= table.header.length) return api.ui.toast("排序列不存在");
    const rows = sortRows(hasTotal ? table.rows.slice(0, -1) : table.rows, sortColumn, descending ? "desc" : "asc");
    if (hasTotal) rows.push(lastRow);
    replacement = renderTable(table, rows);
    const name = table.header[sortColumn] || `第 ${sortColumn + 1} 列`;
    sortMessage = replacement === source ? `「${name}」已是${direction}，未改动表格` : `已按「${name}」${direction}排序`;
  }
  if (replacement !== source || suffix !== afterTable) {
    if (await api.editor.getMarkdown() !== markdown) return api.ui.toast("文档已变化，请重新执行");
    await api.editor.replaceDocument(markdown.slice(0, start) + replacement + suffix);
  }
  if (sortMessage) await api.ui.toast(sortMessage);
  if (errors.length) await api.ui.toast(errors.join("\n"));
}

export function registerTableCommands(api, subscriptions) {
  for (const action of ACTIONS) {
    subscriptions.push(api.commands.register(action, () => applyTable(api, action)));
  }
  subscriptions.push(api.commands.register("table-csv-convert", async () => {
    const selection = await api.editor.getSelection();
    if (!selection?.markdown?.trim()) return api.ui.toast("请先选中 CSV 文本");
    let table;
    try {
      table = csvToTable(selection.markdown);
    } catch (error) {
      return api.ui.toast(error.message);
    }
    await api.editor.replaceRange({ anchor: selection.anchor, focus: selection.focus }, table);
  }));
}
