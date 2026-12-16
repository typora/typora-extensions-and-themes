import { protectedLines } from "./rules/protected-blocks.js";

const ATX_HEADING = /^(\uFEFF? {0,3})(#{1,6})(?=[ \t]|$)(.*)$/;

function planHeadingChanges(markdown) {
  const parts = markdown.split(/(\r\n|\r|\n)/);
  const lines = parts.filter((_, index) => index % 2 === 0);
  const protectedRows = protectedLines(lines);
  const changes = [];
  let previousLevel = 0;
  let seenH1 = false;

  for (const [index, line] of lines.entries()) {
    if (protectedRows.has(index)) continue;
    const heading = ATX_HEADING.exec(line);
    if (!heading) continue;
    const [, prefix, marker, rest] = heading;
    let level = marker.length;
    if (level === 1 && seenH1) level = 2;
    if (previousLevel) level = Math.min(level, previousLevel + 1);
    if (level === 1) seenH1 = true;
    previousLevel = level;
    if (level === marker.length) continue;

    const title = rest.trim().replace(/(?:^|[ \t])#+$/, "").trimEnd();
    changes.push(`第 ${index + 1} 行 · H${marker.length} → H${level} · ${title || "空标题"}`);
    parts[index * 2] = prefix + "#".repeat(level) + rest;
  }

  return { changes, markdown: parts.join("") };
}

export function registerHeadingCommands(api, subscriptions) {
  subscriptions.push(api.commands.register("heading-adjust-levels", async () => {
    const original = await api.editor.getMarkdown();
    const plan = planHeadingChanges(original);
    if (!plan.changes.length) return api.ui.toast("标题层级无需调整");

    const apply = `应用 ${plan.changes.length} 处标题层级调整`;
    const choice = await api.ui.quickPick([apply, ...plan.changes], {
      placeholder: "预览标题变化，选择「应用」写入",
    });
    if (choice !== apply) return;
    if (await api.editor.getMarkdown() !== original) return api.ui.toast("文档已变化，请重新执行");
    await api.editor.replaceDocument(plan.markdown);
  }));
}
