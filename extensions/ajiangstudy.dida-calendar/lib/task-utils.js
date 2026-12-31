import { DEFAULT_PROJECT_COLOR, PRIORITY_META, WEEKLY_MARKERS } from "./constants.js";
import {
  formatRepeatRule,
  getIsoWeekBounds,
  getIsoWeekInfo,
  getTaskDateRange,
  getTaskPrimaryDateKey,
  taskLocalParts,
  todayKey,
} from "./date-utils.js";

/**
 * Sorts tasks: uncompleted first, then higher priority, then earlier start/due time, then title.
 */
export function sortTasks(tasks) {
  return [...tasks].sort((a, b) => {
    const aDone = a.status === 2 ? 1 : 0;
    const bDone = b.status === 2 ? 1 : 0;
    if (aDone !== bDone) return aDone - bDone;

    const pDiff = (Number(b.priority) || 0) - (Number(a.priority) || 0);
    if (pDiff !== 0) return pDiff;

    const aDate = getTaskPrimaryDateKey(a) || "9999-99-99";
    const bDate = getTaskPrimaryDateKey(b) || "9999-99-99";
    if (aDate !== bDate) return aDate.localeCompare(bDate);

    const aTime = taskLocalParts(a.startDate || a.dueDate, a.isAllDay)?.minutes ?? 9999;
    const bTime = taskLocalParts(b.startDate || b.dueDate, b.isAllDay)?.minutes ?? 9999;
    if (aTime !== bTime) return aTime - bTime;

    return String(a.title || "").localeCompare(String(b.title || ""), "zh-CN");
  });
}

export function isTaskOverdue(task, refDateKey = todayKey()) {
  if (!task || task.status === 2) return false;
  const range = getTaskDateRange(task);
  if (!range) return false;
  return range[1] < refDateKey;
}

export function taskCoversDate(task, dateKey) {
  const range = getTaskDateRange(task);
  if (!range) return false;
  return range[0] <= dateKey && dateKey <= range[1];
}

export function getTasksForDate(tasks, dateKey, { includeOverdueOnToday = false } = {}) {
  const today = todayKey();
  const out = [];
  for (const t of tasks) {
    if (taskCoversDate(t, dateKey)) {
      out.push(t);
    } else if (includeOverdueOnToday && dateKey === today && isTaskOverdue(t, today)) {
      out.push(t);
    }
  }
  return sortTasks(out);
}

/**
 * Filters tasks for Summary View & Custom Views.
 */
export function filterTasks(tasks, filters = {}) {
  const {
    startDate = "",
    endDate = "",
    projectIds = [],
    tags = [],
    priorities = [],
    status = "all", // "open" | "completed" | "all"
    query = "",
  } = filters;

  const projectSet = Array.isArray(projectIds) && projectIds.length ? new Set(projectIds) : null;
  const tagSet = Array.isArray(tags) && tags.length ? new Set(tags.map((t) => String(t).toLowerCase())) : null;
  const prioSet = Array.isArray(priorities) && priorities.length ? new Set(priorities.map(Number)) : null;
  const q = String(query || "").trim().toLowerCase();

  return sortTasks(
    tasks.filter((task) => {
      const done = task.status === 2;
      if (status === "open" && done) return false;
      if (status === "completed" && !done) return false;

      if (projectSet && !projectSet.has(task.projectId)) return false;

      if (prioSet && !prioSet.has(Number(task.priority) || 0)) return false;

      if (tagSet) {
        const taskTags = (task.tags || []).map((t) => String(t).toLowerCase());
        if (!taskTags.some((t) => tagSet.has(t))) return false;
      }

      if (startDate || endDate) {
        const completedKey = done && task.completedTime
          ? taskLocalParts(task.completedTime, false)?.dateKey || ""
          : "";
        const range = getTaskDateRange(task);
        const taskStart = done && completedKey ? completedKey : (range ? range[0] : "");
        const taskEnd = done && completedKey ? completedKey : (range ? range[1] : "");
        if (!taskStart && !taskEnd) return false;
        if (startDate && taskEnd < startDate) return false;
        if (endDate && taskStart > endDate) return false;
      }

      if (q) {
        const hay = `${task.title || ""}\n${task.content || ""}\n${(task.tags || []).join(" ")}\n${task.projectName || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    })
  );
}

/**
 * Groups tasks by project | date | tag | priority | none.
 */
export function groupTasks(tasks, groupBy = "project") {
  if (groupBy === "none") {
    return [{ key: "all", label: "全部任务", color: DEFAULT_PROJECT_COLOR, tasks }];
  }

  const map = new Map();
  const push = (key, label, color, task) => {
    let bucket = map.get(key);
    if (!bucket) {
      bucket = { key, label, color: color || DEFAULT_PROJECT_COLOR, tasks: [] };
      map.set(key, bucket);
    }
    bucket.tasks.push(task);
  };

  for (const task of tasks) {
    if (groupBy === "project") {
      push(task.projectId, task.projectName || "收集箱", task.projectColor, task);
    } else if (groupBy === "date") {
      const dateKey = task.status === 2 && task.completedTime
        ? (taskLocalParts(task.completedTime, false)?.dateKey || getTaskPrimaryDateKey(task) || "无日期")
        : (getTaskPrimaryDateKey(task) || "无日期");
      push(dateKey, dateKey, "#64748b", task);
    } else if (groupBy === "priority") {
      const p = Number(task.priority) || 0;
      const meta = PRIORITY_META[p] || PRIORITY_META[0];
      push(String(p), `优先级：${meta.label}`, meta.color, task);
    } else if (groupBy === "tag") {
      const tags = task.tags?.length ? task.tags : ["无标签"];
      for (const tag of tags) {
        push(tag, tag === "无标签" ? "无标签" : `#${tag}`, "#6366f1", task);
      }
    }
  }

  const groups = [...map.values()];
  if (groupBy === "date") {
    groups.sort((a, b) => (a.key === "无日期" ? 1 : b.key === "无日期" ? -1 : a.key.localeCompare(b.key)));
  } else if (groupBy === "priority") {
    groups.sort((a, b) => Number(b.key) - Number(a.key));
  }
  return groups;
}

export function formatTaskMarkdownLine(task, { showProject = false, showDate = true } = {}) {
  const checkbox = task.status === 2 ? "[x]" : "[ ]";
  const parts = [`- ${checkbox} ${task.title || "(无标题)"}`];
  const meta = [];

  if (showProject && task.projectName) {
    meta.push(task.projectName);
  }
  if (showDate) {
    const dk = getTaskPrimaryDateKey(task);
    if (dk) {
      const tm = !task.isAllDay ? taskLocalParts(task.startDate || task.dueDate, false)?.timeStr : "";
      meta.push(tm ? `${dk} ${tm}` : dk);
    }
  }
  const prio = PRIORITY_META[Number(task.priority) || 0];
  if (prio && prio.value > 0) {
    meta.push(`${prio.short}优先级`);
  }
  if (task.repeatFlag) {
    meta.push(`↻ ${formatRepeatRule(task.repeatFlag)}`);
  }
  if (task.tags?.length) {
    meta.push(task.tags.map((t) => `#${t}`).join(" "));
  }
  if (meta.length) {
    parts.push(`*(${meta.join(" · ")})*`);
  }
  return parts.join(" ");
}

export function renderSummaryMarkdown(tasks, { title = "滴答任务汇总", groupBy = "project" } = {}) {
  const groups = groupTasks(tasks, groupBy);
  const doneCount = tasks.filter((t) => t.status === 2).length;
  const lines = [
    `## ${title}`,
    "",
    `> 共 ${tasks.length} 项任务，已完成 ${doneCount} 项`,
    "",
  ];
  if (!tasks.length) {
    lines.push("- 暂无符合条件的任务");
    return lines.join("\n");
  }
  for (const g of groups) {
    if (groupBy !== "none") {
      lines.push(`### ${g.label} (${g.tasks.length})`);
      lines.push("");
    }
    for (const t of g.tasks) {
      lines.push(formatTaskMarkdownLine(t, { showProject: groupBy !== "project", showDate: true }));
    }
    lines.push("");
  }
  return lines.join("\n").trim();
}

export function renderTodayTasksMarkdown(tasks, dateKey = todayKey()) {
  const todayTasks = getTasksForDate(tasks, dateKey, { includeOverdueOnToday: true });
  const overdue = todayTasks.filter((t) => isTaskOverdue(t, dateKey));
  const current = todayTasks.filter((t) => !isTaskOverdue(t, dateKey));

  const lines = [`## 今日待办 (${dateKey})`, ""];
  if (!todayTasks.length) {
    lines.push("- 今天暂无安排的滴答任务");
    return lines.join("\n");
  }
  if (overdue.length) {
    lines.push("### 已逾期");
    lines.push("");
    for (const t of overdue) {
      lines.push(formatTaskMarkdownLine(t, { showProject: true, showDate: true }));
    }
    lines.push("");
  }
  if (current.length) {
    if (overdue.length) {
      lines.push("### 今日安排");
      lines.push("");
    }
    for (const t of current) {
      lines.push(formatTaskMarkdownLine(t, { showProject: true, showDate: false }));
    }
  }
  return lines.join("\n").trim();
}

/**
 * Generates the body inside <!-- dida:weekly-completed:start --> ... <!-- dida:weekly-completed:end -->.
 */
export function renderWeeklyCompletedBody(completedTasks, { weekYear, weekNo } = {}) {
  const info = weekYear && weekNo ? { weekYear, weekNo, label: `${weekYear}W${String(weekNo).padStart(2, "0")}` } : getIsoWeekInfo(todayKey());
  const bounds = getIsoWeekBounds(info.weekYear, info.weekNo);
  const groups = groupTasks(sortTasks(completedTasks), "project");

  const lines = [
    `> 周期：${info.label}（${bounds.startKey} ~ ${bounds.endKey}） · 共完成 ${completedTasks.length} 项`,
    "",
  ];

  if (!completedTasks.length) {
    lines.push("- 本周暂无已完成任务");
  } else {
    for (const g of groups) {
      lines.push(`### ${g.label} (${g.tasks.length})`);
      lines.push("");
      for (const t of g.tasks) {
        const compDate = t.completedTime ? taskLocalParts(t.completedTime, false)?.dateKey : "";
        const suffix = compDate ? ` *(${compDate})*` : "";
        lines.push(`- [x] ${t.title || "(无标题)"}${suffix}`);
      }
      lines.push("");
    }
  }

  return `${WEEKLY_MARKERS.start}\n${lines.join("\n").trim()}\n${WEEKLY_MARKERS.end}`;
}

/**
 * Non-destructively updates an existing weekly report marker block in Markdown text.
 * Returns { updated: true, markdown } if markers found cleanly,
 * { updated: false, error } if markers are incomplete/corrupted,
 * or { updated: false, found: false } if no markers exist.
 */
export function updateWeeklyReportBlock(markdown, blockContent) {
  const text = String(markdown ?? "");
  const startIdx = text.indexOf(WEEKLY_MARKERS.start);
  const endIdx = text.indexOf(WEEKLY_MARKERS.end);

  if (startIdx === -1 && endIdx === -1) {
    return { updated: false, found: false, markdown: text };
  }
  if (startIdx === -1 || endIdx === -1 || endIdx < startIdx) {
    return {
      updated: false,
      found: true,
      error: "检测到不完整的周报标记（缺少开始或结束注释），已中止自动替换以避免破坏内容。",
    };
  }
  const before = text.slice(0, startIdx);
  const after = text.slice(endIdx + WEEKLY_MARKERS.end.length);
  return {
    updated: true,
    found: true,
    markdown: `${before}${blockContent}${after}`,
  };
}
