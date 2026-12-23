function indexWarningNode({ indexed, limit, depthLimit, unreadable }) {
  const details = document.createElement("details");
  const summary = document.createElement("summary");
  summary.textContent = "索引不完整";
  const count = document.createElement("p");
  count.textContent = `已索引 ${indexed} 篇笔记`;
  details.append(summary, count);
  const reasons = document.createElement("ul");
  function addReason(text) {
    const item = document.createElement("li");
    item.textContent = text;
    reasons.append(item);
    return item;
  }
  if (limit) addReason("达到 5,000 个文件的扫描上限");
  if (depthLimit) addReason("达到 8 层目录的扫描范围，更深的文件可能未列出");
  if (unreadable?.length) {
    const failed = addReason(`读取失败 · ${unreadable.length} 个文件`);
    const paths = document.createElement("ul");
    for (const path of unreadable) {
      const item = document.createElement("li");
      item.textContent = path;
      paths.append(item);
    }
    failed.append(paths);
  }
  if (reasons.childElementCount) details.append(reasons);
  details.addEventListener("toggle", () => window.typora.view.autoHeight?.());
  return details;
}
