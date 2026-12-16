import { formatNaturalDate, parseNaturalDate } from "./natural-date.js";

const HISTORY_KEY = "recent-date-expressions";
const HISTORY_LIMIT = 5;
const NEW_EXPRESSION = "new-expression";

function historyEntries(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((item) => typeof item === "string" && item.trim()))].slice(0, HISTORY_LIMIT);
}

function tryDate(api, text) {
  try {
    return parseNaturalDate(text, new Date(), { weekStart: api.settings.get().dateWeekStart });
  } catch (error) {
    api.ui.toast(error.message);
    return undefined;
  }
}

async function pickExpression(api) {
  let recent;
  try {
    recent = historyEntries(await api.storage?.get(HISTORY_KEY));
  } catch {
    recent = [];
  }
  if (recent.length) {
    const choice = await api.ui.quickPick([
      { label: "输入新表达式", value: NEW_EXPRESSION },
      ...recent.map((text) => ({ label: text, value: text })),
    ], { placeholder: "选择日期表达式" });
    if (choice !== NEW_EXPRESSION) return choice;
  }
  return api.ui.input({ prompt: "插入日期", placeholder: "下周一" });
}

export function registerDateCommands(api, subscriptions) {
  subscriptions.push(
    api.commands.register("date-insert", async () => {
      const text = await pickExpression(api);
      if (text == null) return;
      const date = tryDate(api, text);
      if (!date) return;
      const expression = text.trim();
      const value = formatNaturalDate(date, api.settings.get().dateFormat);
      const choice = await api.ui.quickPick([
        { label: formatNaturalDate(date, "weekday"), value },
      ], { placeholder: "确认插入日期" });
      if (choice == null) return;
      if (!(await api.editor.getSelection())) {
        return api.ui.toast("请先在正文中放置光标");
      }
      await api.editor.insertMarkdown(value);
      try {
        await api.storage?.update(HISTORY_KEY, (previous) => historyEntries([expression, ...historyEntries(previous)]));
      } catch {
        await api.ui.toast("日期已插入，未能保存最近表达式");
      }
    }),
    api.commands.register("date-convert", async () => {
      const selection = await api.editor.getSelection();
      if (!selection?.markdown?.trim()) return api.ui.toast("请先选中日期文字");
      const date = tryDate(api, selection.markdown);
      if (date) {
        const value = formatNaturalDate(date, api.settings.get().dateFormat);
        await api.editor.replaceRange({ anchor: selection.anchor, focus: selection.focus }, value);
      }
    }),
  );
}
