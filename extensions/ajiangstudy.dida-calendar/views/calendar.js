import {
  DEFAULT_PROJECT_COLOR,
  INBOX_PROJECT_ID,
  PRIORITY_META,
  REPEAT_PRESETS,
  STORAGE_KEYS,
  TOKEN_PAGE_URLS,
} from "../lib/constants.js";
import {
  addDays,
  addDaysKey,
  allDayIso,
  diffDays,
  formatDateHeading,
  formatMinutes,
  formatRepeatRule,
  formatWeekdayShort,
  getIsoWeekBounds,
  getIsoWeekInfo,
  getMonthGridWeeks,
  getTaskDateRange,
  getTaskPrimaryDateKey,
  getWeekDates,
  pad2,
  parseDateKey,
  taskLocalParts,
  toDateKey,
  toLocalIsoWithOffset,
  todayKey,
} from "../lib/date-utils.js";
import { lunarDayLabel } from "../lib/lunar.js";
import {
  filterTasks,
  getTasksForDate,
  groupTasks,
  isTaskOverdue,
  renderSummaryMarkdown,
  sortTasks,
  taskCoversDate,
} from "../lib/task-utils.js";

const view = window.typora?.view;

// Inline SVG strings conforming strictly to Typora 2.0's toolbar SVG sanitizer
const SVG_ICONS = {
  expand: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>',
  shrink: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><polyline points="3 3 3 8 8 8"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><polyline points="16 16 21 16 21 21"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',
  filter: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>',
  report: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>',
  prev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>',
  next: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
  link: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>',
  selection: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>',
};

const svgParser = new DOMParser();

function createSvgNode(svgMarkup) {
  if (!svgMarkup) return null;
  const doc = svgParser.parseFromString(svgMarkup, "image/svg+xml");
  const root = doc.documentElement;
  if (!root || root.localName !== "svg" || doc.querySelector("parsererror")) return null;
  return document.importNode(root, true);
}

const appEl = document.getElementById("app");
const modalRoot = document.getElementById("modal-root");
const toastRoot = document.getElementById("toast-root");

const state = {
  ready: false,
  hasToken: false,
  syncing: false,
  fullsize: Boolean(view?.fullsize),
  activeView: "day", // narrow: day | list | summary | custom:<id>; fullsize adds: week | month
  lastNarrowView: "day",
  lastFullsizeView: "month",
  selectedDate: todayKey(),
  activeFile: null, // { path, name, dirty, folder }
  settings: {
    region: "dida365",
    weekStart: "monday",
    showLunar: true,
  },
  projects: [],
  tasks: [],
  syncedAt: 0,
  lastError: "",
  taskFileLinks: {},
  customViews: [],
  // Filters & UI state
  filterBarOpen: false,
  selectedProjectIds: [], // empty = all
  listGroupBy: "time", // time | project
  collapsedGroups: new Set(),
  summary: {
    preset: "week", // today | week | last7 | month | custom
    startDate: "",
    endDate: "",
    projectIds: [],
    tags: [],
    priorities: [],
    status: "all", // open | completed | all
    groupBy: "project",
    query: "",
    completedCacheKey: "",
    completedTasks: [],
    loadingCompleted: false,
  },
  lastStateVersion: 0,
};

// Initialize summary date range to current ISO week
{
  const info = getIsoWeekInfo(todayKey());
  const bounds = getIsoWeekBounds(info.weekYear, info.weekNo);
  state.summary.startDate = bounds.startKey;
  state.summary.endDate = bounds.endKey;
}

// ---------- RPC Bridge (view.postMessage -> main.js Worker -> shared storage reply) ----------
let rpcQueue = Promise.resolve();
let rpcSeq = 0;

function rpc(action, payload = {}, timeoutMs = 25000) {
  const run = async () => {
    if (!view) throw new Error("未检测到 Typora View SDK。");
    const id = `${Date.now()}-${++rpcSeq}-${Math.random().toString(36).slice(2, 7)}`;
    // Directly send RPC request to main.js Worker (wakes Worker if stopped and never writes secrets to storage.json)
    await view.postMessage({ type: "dida:rpc", id, action, payload });

    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const res = await view.storage.get(STORAGE_KEYS.rpcRes);
      if (res && res.id === id) {
        if (!res.ok) {
          throw new Error(res.error || "操作失败");
        }
        return res.data;
      }
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error(`请求超时：${action}`);
  };
  const next = rpcQueue.then(run, run);
  rpcQueue = next.catch(() => {});
  return next;
}

// ---------- DOM Helpers ----------
function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = String(v);
    else if (k === "icon") {
      const svg = createSvgNode(v);
      if (svg) node.appendChild(svg);
    } else if (k === "style" && typeof v === "object") {
      for (const [sk, sv] of Object.entries(v)) {
        if (sk.startsWith("--")) node.style.setProperty(sk, sv);
        else node.style[sk] = sv;
      }
    } else if (k.startsWith("on") && typeof v === "function") {
      node.addEventListener(k.slice(2).toLowerCase(), v);
    } else if (k === "dataset" && typeof v === "object") {
      for (const [dk, dv] of Object.entries(v)) node.dataset[dk] = String(dv);
    } else if (v === true) {
      node.setAttribute(k, "");
    } else {
      node.setAttribute(k, String(v));
    }
  }
  for (const child of Array.isArray(children) ? children : [children]) {
    if (child === undefined || child === null || child === false) continue;
    if (typeof child === "string" || typeof child === "number") {
      node.appendChild(document.createTextNode(String(child)));
    } else {
      node.appendChild(child);
    }
  }
  return node;
}

function showToast(message, { error = false, duration = 2600 } = {}) {
  const item = el("div", {
    class: `dida-toast${error ? " is-error" : ""}`,
    text: message,
  });
  toastRoot.appendChild(item);
  setTimeout(() => item.remove(), duration);
}

function getAllTags() {
  const set = new Set();
  for (const t of state.tasks) {
    for (const tag of t.tags || []) set.add(tag);
  }
  return [...set].sort((a, b) => a.localeCompare(b, "zh-CN"));
}

function getFilteredOpenTasks() {
  if (!state.selectedProjectIds.length) return state.tasks;
  const set = new Set(state.selectedProjectIds);
  return state.tasks.filter((t) => set.has(t.projectId));
}

function applyCache(cache) {
  if (!cache) return;
  state.projects = Array.isArray(cache.projects) ? cache.projects : [];
  state.tasks = Array.isArray(cache.tasks) ? cache.tasks : [];
  state.syncedAt = Number(cache.syncedAt || 0);
  state.lastError = String(cache.lastError || "");
}

// ---------- Actions ----------
async function doSync({ silent = false } = {}) {
  if (state.syncing) return;
  state.syncing = true;
  render();
  try {
    const res = await rpc("sync");
    applyCache(res.cache);
    if (res.settings) state.settings = res.settings;
    state.summary.completedCacheKey = "";
    if (!silent) showToast(`已同步 ${state.tasks.length} 条任务`);
  } catch (err) {
    if (!silent) showToast(err.message || "同步失败", { error: true });
  } finally {
    state.syncing = false;
    render();
    if (isSummaryLikeView()) void ensureSummaryCompletedLoaded();
  }
}

async function doCompleteTask(task) {
  try {
    const res = await rpc("completeTask", {
      taskId: task.id,
      projectId: task.projectId,
    });
    applyCache(res.cache);
    state.summary.completedCacheKey = "";
    showToast(task.repeatFlag ? `已完成并刷新至下一周期：${task.title}` : `已完成：${task.title}`);
    render();
    if (isSummaryLikeView()) void ensureSummaryCompletedLoaded();
  } catch (err) {
    showToast(err.message || "完成任务失败", { error: true });
  }
}

async function doQuickAdd(title, dateKey = todayKey()) {
  const clean = String(title || "").trim();
  if (!clean) return;
  const projectId = state.selectedProjectIds.length === 1
    ? state.selectedProjectIds[0]
    : (state.projects[0]?.id || INBOX_PROJECT_ID);
  try {
    const res = await rpc("createTask", {
      task: {
        title: clean,
        projectId,
        startDate: dateKey ? allDayIso(dateKey) : undefined,
        isAllDay: true,
        priority: 0,
      },
    });
    applyCache(res.cache);
    if (res.taskFileLinks) state.taskFileLinks = res.taskFileLinks;
    showToast(`已新建：${clean}`);
    render();
  } catch (err) {
    showToast(err.message || "新建失败", { error: true });
  }
}

async function doRescheduleTask(task, { targetDateKey, targetStartMin = null, forceAllDay = null }) {
  const wasAllDay = Boolean(task.isAllDay);
  const nextAllDay = forceAllDay !== null ? forceAllDay : (targetStartMin === null ? wasAllDay : false);
  const range = getTaskDateRange(task);
  const spanDays = range ? Math.max(0, diffDays(range[0], range[1])) : 0;

  let nextStart;
  let nextDue;

  if (nextAllDay) {
    nextStart = allDayIso(targetDateKey);
    nextDue = spanDays > 0 ? allDayIso(addDaysKey(targetDateKey, spanDays)) : allDayIso(targetDateKey);
  } else {
    const oldStart = taskLocalParts(task.startDate || task.dueDate, false);
    const oldEnd = taskLocalParts(task.dueDate || task.startDate, false);
    const durationMin = oldStart && oldEnd && oldStart.minutes !== null && oldEnd.minutes !== null
      ? Math.max(30, oldEnd.minutes - oldStart.minutes)
      : 60;
    const startMin = targetStartMin !== null ? targetStartMin : (oldStart?.minutes ?? 9 * 60);
    const endMin = Math.min(23 * 60 + 55, startMin + durationMin);
    nextStart = toLocalIsoWithOffset(targetDateKey, formatMinutes(startMin));
    nextDue = toLocalIsoWithOffset(targetDateKey, formatMinutes(endMin));
  }

  try {
    const res = await rpc("updateTask", {
      taskId: task.id,
      changes: {
        projectId: task.projectId,
        title: task.title,
        isAllDay: nextAllDay,
        startDate: nextStart,
        dueDate: nextDue,
      },
    });
    applyCache(res.cache);
    showToast(`已改期至 ${targetDateKey}${nextAllDay ? "" : ` ${formatMinutes(targetStartMin ?? 540)}`}`);
    render();
  } catch (err) {
    showToast(err.message || "改期失败", { error: true });
  }
}

async function openLinkedFile(task) {
  const link = state.taskFileLinks[task.id];
  if (!link?.path) return;
  try {
    await view.openFile(link.path);
  } catch (err) {
    showToast(`无法打开「${link.name || link.path}」（文件可能已移动或不在当前目录），请在任务详情中重新关联。`, {
      error: true,
      duration: 4200,
    });
    openTaskModal(task);
  }
}

// ---------- View Switching & Narrow/Fullsize Contract ----------
function isSummaryLikeView() {
  return state.activeView === "summary" || state.activeView.startsWith("custom:");
}

function getActiveCustomView() {
  if (!state.activeView.startsWith("custom:")) return null;
  const id = state.activeView.slice("custom:".length);
  return state.customViews.find((v) => v.id === id) || null;
}

function setActiveView(viewId) {
  if (!state.fullsize && (viewId === "week" || viewId === "month")) {
    showToast("周视图 / 月视图需点击底部全屏按钮展开使用");
    return;
  }
  state.activeView = viewId;
  if (viewId === "week" || viewId === "month") {
    state.lastFullsizeView = viewId;
  } else if (viewId === "day" || viewId === "list" || viewId === "summary" || viewId.startsWith("custom:")) {
    state.lastNarrowView = viewId;
  }
  if (viewId.startsWith("custom:")) {
    const cv = getActiveCustomView();
    if (cv) applyCustomViewToSummary(cv);
  }
  render();
  if (isSummaryLikeView()) {
    void ensureSummaryCompletedLoaded();
  }
}

function applyCustomViewToSummary(cv) {
  const f = cv.filters || {};
  state.summary.preset = f.preset || "week";
  if (f.preset === "today") {
    state.summary.startDate = todayKey();
    state.summary.endDate = todayKey();
  } else if (f.preset === "week") {
    const info = getIsoWeekInfo(todayKey());
    const b = getIsoWeekBounds(info.weekYear, info.weekNo);
    state.summary.startDate = b.startKey;
    state.summary.endDate = b.endKey;
  } else if (f.preset === "last7") {
    state.summary.endDate = todayKey();
    state.summary.startDate = addDaysKey(todayKey(), -6);
  } else if (f.preset === "month") {
    const now = new Date();
    state.summary.startDate = toDateKey(new Date(now.getFullYear(), now.getMonth(), 1));
    state.summary.endDate = toDateKey(new Date(now.getFullYear(), now.getMonth() + 1, 0));
  } else {
    state.summary.startDate = f.startDate || state.summary.startDate;
    state.summary.endDate = f.endDate || state.summary.endDate;
  }
  state.summary.projectIds = Array.isArray(f.projectIds) ? [...f.projectIds] : [];
  state.summary.tags = Array.isArray(f.tags) ? [...f.tags] : [];
  state.summary.priorities = Array.isArray(f.priorities) ? [...f.priorities] : [];
  state.summary.status = f.status || "all";
  state.summary.groupBy = f.groupBy || "project";
  state.summary.query = f.query || "";
}

async function ensureSummaryCompletedLoaded() {
  const s = state.summary;
  if (s.status === "open" || !state.hasToken) return;
  const key = `${s.startDate}|${s.endDate}|${s.projectIds.join(",")}`;
  if (s.completedCacheKey === key || s.loadingCompleted) return;
  s.loadingCompleted = true;
  render();
  try {
    const res = await rpc("fetchCompleted", {
      startDate: s.startDate || todayKey(),
      endDate: s.endDate || todayKey(),
      projectIds: s.projectIds,
    });
    s.completedTasks = Array.isArray(res.tasks) ? res.tasks : [];
    s.completedCacheKey = key;
  } catch (err) {
    showToast(`拉取已完成任务失败：${err.message}`, { error: true });
  } finally {
    s.loadingCompleted = false;
    render();
  }
}

// ---------- Header & Filter Bar ----------
function renderHeader() {
  const builtInTabs = state.fullsize
    ? [
        { id: "day", label: "日" },
        { id: "week", label: "周" },
        { id: "month", label: "月" },
        { id: "list", label: "清单" },
        { id: "summary", label: "汇总" },
      ]
    : [
        { id: "day", label: "日" },
        { id: "list", label: "清单" },
        { id: "summary", label: "汇总" },
      ];

  const tabNodes = builtInTabs.map((tab) =>
    el("button", {
      type: "button",
      class: `dida-tab${state.activeView === tab.id ? " is-active" : ""}`,
      text: tab.label,
      onClick: () => setActiveView(tab.id),
    })
  );

  for (const cv of state.customViews) {
    const tabId = `custom:${cv.id}`;
    tabNodes.push(
      el("button", {
        type: "button",
        class: `dida-tab${state.activeView === tabId ? " is-active" : ""}`,
        text: cv.name,
        title: `自定义视图：${cv.name}`,
        onClick: () => setActiveView(tabId),
      })
    );
  }

  const filterActive = state.selectedProjectIds.length > 0;
  const headerTop = el("div", { class: "dida-header-top" }, [
    el("div", { class: "dida-tabs" }, tabNodes),
    el("div", { class: "dida-actions" }, [
      el("button", {
        type: "button",
        class: `dida-icon-btn${state.filterBarOpen || filterActive ? " is-active" : ""}`,
        title: filterActive ? `清单筛选（已选 ${state.selectedProjectIds.length}）` : "清单筛选",
        icon: SVG_ICONS.filter,
        onClick: () => {
          state.filterBarOpen = !state.filterBarOpen;
          render();
        },
      }),
      el("button", {
        type: "button",
        class: "dida-icon-btn",
        title: "周报归档",
        icon: SVG_ICONS.report,
        onClick: () => {
          const info = getIsoWeekInfo(state.selectedDate);
          openWeeklyReportModal(info.weekYear, info.weekNo);
        },
      }),
      el("button", {
        type: "button",
        class: "dida-icon-btn",
        title: "从当前文档选中文本创建任务 (Ctrl+Shift+D)",
        icon: SVG_ICONS.selection,
        onClick: () => void openTaskFromSelection(),
      }),
      el("button", {
        type: "button",
        class: "dida-icon-btn",
        title: "新建任务",
        icon: SVG_ICONS.plus,
        onClick: () => openTaskModal(null, { defaultDate: state.selectedDate }),
      }),
      el("button", {
        type: "button",
        class: `dida-icon-btn${state.syncing ? " is-spinning" : ""}`,
        title: state.syncedAt ? `上次同步：${new Date(state.syncedAt).toLocaleTimeString()}` : "同步滴答任务",
        icon: SVG_ICONS.refresh,
        disabled: state.syncing,
        onClick: () => void doSync(),
      }),
    ]),
  ]);

  const children = [headerTop];

  // Date nav sub-bar for Day / Week / Month views
  if (["day", "week", "month"].includes(state.activeView)) {
    children.push(renderDateSubbar());
  }

  // Collapsible project filter pills
  if (state.filterBarOpen && state.projects.length) {
    const selectedSet = new Set(state.selectedProjectIds);
    const pills = [
      el("button", {
        type: "button",
        class: `dida-pill${state.selectedProjectIds.length === 0 ? " is-selected" : ""}`,
        text: "全部清单",
        onClick: () => {
          state.selectedProjectIds = [];
          render();
        },
      }),
      ...state.projects.map((p) =>
        el("button", {
          type: "button",
          class: `dida-pill${selectedSet.has(p.id) ? " is-selected" : ""}`,
          onClick: () => {
            if (selectedSet.has(p.id)) {
              state.selectedProjectIds = state.selectedProjectIds.filter((id) => id !== p.id);
            } else {
              state.selectedProjectIds = [...state.selectedProjectIds, p.id];
            }
            render();
          },
        }, [
          el("span", { class: "dida-dot", style: { background: p.color || DEFAULT_PROJECT_COLOR } }),
          el("span", { text: p.name }),
        ])
      ),
    ];
    children.push(el("div", { class: "dida-filter-bar" }, pills));
  }

  return el("header", { class: "dida-header" }, children);
}

function renderDateSubbar() {
  const cur = parseDateKey(state.selectedDate) || new Date();
  const weekInfo = getIsoWeekInfo(cur);

  let titleText = "";
  let onPrev;
  let onNext;

  if (state.activeView === "day") {
    titleText = formatDateHeading(state.selectedDate);
    onPrev = () => { state.selectedDate = addDaysKey(state.selectedDate, -1); render(); };
    onNext = () => { state.selectedDate = addDaysKey(state.selectedDate, 1); render(); };
  } else if (state.activeView === "week") {
    const days = getWeekDates(state.selectedDate, state.settings.weekStart);
    const first = days[0];
    const last = days[6];
    titleText = `${first.getFullYear()}年${first.getMonth() + 1}月${first.getDate()}日 – ${last.getMonth() + 1}月${last.getDate()}日`;
    onPrev = () => { state.selectedDate = addDaysKey(state.selectedDate, -7); render(); };
    onNext = () => { state.selectedDate = addDaysKey(state.selectedDate, 7); render(); };
  } else {
    titleText = `${cur.getFullYear()}年${cur.getMonth() + 1}月`;
    onPrev = () => {
      const prev = new Date(cur.getFullYear(), cur.getMonth() - 1, 1);
      state.selectedDate = toDateKey(prev);
      render();
    };
    onNext = () => {
      const next = new Date(cur.getFullYear(), cur.getMonth() + 1, 1);
      state.selectedDate = toDateKey(next);
      render();
    };
  }

  const left = el("div", { class: "dida-nav-group" }, [
    el("button", { type: "button", class: "dida-icon-btn", title: "上一周期", icon: SVG_ICONS.prev, onClick: onPrev }),
    el("span", { class: "dida-date-title", text: titleText }),
    el("button", { type: "button", class: "dida-icon-btn", title: "下一周期", icon: SVG_ICONS.next, onClick: onNext }),
  ]);

  const rightItems = [
    el("button", {
      type: "button",
      class: "dida-week-pill",
      text: `W${pad2(weekInfo.weekNo)}`,
      title: `打开 ${weekInfo.label} 周报归档`,
      onClick: () => openWeeklyReportModal(weekInfo.weekYear, weekInfo.weekNo),
    }),
  ];

  if (state.activeView === "day" && state.settings.showLunar) {
    const lunar = lunarDayLabel(cur);
    if (lunar.text) {
      rightItems.push(
        el("span", {
          class: `dida-lunar-badge${lunar.type === "festival" ? " is-festival" : lunar.type === "term" ? " is-term" : ""}`,
          text: lunar.text,
        })
      );
    }
  }

  rightItems.push(
    el("button", {
      type: "button",
      class: "dida-btn dida-btn-sm",
      text: "今天",
      onClick: () => {
        state.selectedDate = todayKey();
        render();
      },
    })
  );

  return el("div", { class: "dida-subbar" }, [
    left,
    el("div", { class: "dida-nav-group" }, rightItems),
  ]);
}

// ---------- Task Card Component ----------
function renderTaskCard(task, { showDate = true, showProject = true } = {}) {
  const done = task.status === 2;
  const prio = PRIORITY_META[Number(task.priority) || 0] || PRIORITY_META[0];
  const overdue = isTaskOverdue(task);
  const link = state.taskFileLinks[task.id];
  const primaryDate = getTaskPrimaryDateKey(task);
  const startParts = taskLocalParts(task.startDate || task.dueDate, task.isAllDay);

  const metaItems = [];
  if (showProject && task.projectName) {
    metaItems.push(
      el("span", { class: "dida-badge" }, [
        el("span", { class: "dida-dot", style: { background: task.projectColor || DEFAULT_PROJECT_COLOR } }),
        el("span", { text: task.projectName }),
      ])
    );
  }
  if (showDate && primaryDate) {
    const timeText = !task.isAllDay && startParts?.timeStr ? ` ${startParts.timeStr}` : "";
    metaItems.push(
      el("span", {
        class: `dida-badge${overdue ? " is-overdue" : ""}`,
        text: `${primaryDate}${timeText}`,
      })
    );
  } else if (!task.isAllDay && startParts?.timeStr) {
    metaItems.push(el("span", { class: "dida-badge", text: startParts.timeStr }));
  }
  if (task.repeatFlag) {
    metaItems.push(el("span", { class: "dida-badge", text: `↻ ${formatRepeatRule(task.repeatFlag)}` }));
  }
  for (const tag of task.tags || []) {
    metaItems.push(el("span", { class: "dida-badge", text: `#${tag}` }));
  }
  if (link?.path) {
    metaItems.push(
      el("button", {
        type: "button",
        class: "dida-badge is-link",
        title: `打开关联文档：${link.path}`,
        onClick: (e) => {
          e.stopPropagation();
          void openLinkedFile(task);
        },
      }, [
        el("span", { icon: SVG_ICONS.link, style: { width: "11px", height: "11px", display: "inline-flex" } }),
        el("span", { text: link.name || "关联文档" }),
      ])
    );
  }

  return el("div", {
    class: `dida-task-card${done ? " is-done" : ""}`,
    style: { "--task-color": task.projectColor || DEFAULT_PROJECT_COLOR },
  }, [
    el("button", {
      type: "button",
      class: `dida-check${done ? " is-checked" : ""}`,
      style: { "--prio-color": prio.color },
      title: done ? "已完成" : "勾选完成",
      disabled: done,
      icon: done ? SVG_ICONS.check : "",
      onClick: (e) => {
        e.stopPropagation();
        if (!done) void doCompleteTask(task);
      },
    }),
    el("div", {
      class: "dida-task-main",
      onClick: () => openTaskModal(task),
    }, [
      el("div", { class: "dida-task-title", text: task.title || "(无标题)" }),
      task.content ? el("div", { class: "dida-task-desc", text: task.content }) : null,
      metaItems.length ? el("div", { class: "dida-task-meta" }, metaItems) : null,
    ]),
  ]);
}

// ---------- View 1: Day View (Narrow Agenda / Fullsize Interactive Timeline) ----------
function renderDayView() {
  const tasks = getFilteredOpenTasks();
  const dateKey = state.selectedDate;
  const isToday = dateKey === todayKey();
  const dayTasks = getTasksForDate(tasks, dateKey, { includeOverdueOnToday: isToday });

  const overdueTasks = isToday ? dayTasks.filter((t) => isTaskOverdue(t, dateKey)) : [];
  const currentDayTasks = dayTasks.filter((t) => !isTaskOverdue(t, dateKey));
  const allDayTasks = currentDayTasks.filter((t) => t.isAllDay || !taskLocalParts(t.startDate || t.dueDate, false)?.timeStr);
  const timedTasks = currentDayTasks.filter((t) => !t.isAllDay && taskLocalParts(t.startDate || t.dueDate, false)?.timeStr);

  // Fullsize Day View: full interactive timeline with drag-to-create & drag-to-reschedule
  if (state.fullsize) {
    return renderFullsizeDayTimeline({ dateKey, overdueTasks, allDayTasks, timedTasks });
  }

  // Narrow Sidebar Day View: crisp quick-add + overdue + timed + all-day cards
  const inputEl = el("input", {
    class: "dida-input",
    type: "text",
    placeholder: `快速添加到 ${dateKey}（回车创建）…`,
    onKeydown: (e) => {
      if (e.key === "Enter" && inputEl.value.trim()) {
        const val = inputEl.value;
        inputEl.value = "";
        void doQuickAdd(val, dateKey);
      }
    },
  });

  const sections = [
    el("div", { class: "dida-quick-add" }, [
      inputEl,
      el("button", {
        type: "button",
        class: "dida-btn dida-btn-primary",
        text: "添加",
        onClick: () => {
          if (inputEl.value.trim()) {
            const val = inputEl.value;
            inputEl.value = "";
            void doQuickAdd(val, dateKey);
          } else {
            openTaskModal(null, { defaultDate: dateKey });
          }
        },
      }),
    ]),
  ];

  if (overdueTasks.length) {
    sections.push(
      el("section", { class: "dida-section" }, [
        el("div", { class: "dida-section-header", style: { color: "var(--dida-danger)" } }, [
          el("span", { text: `已逾期 (${overdueTasks.length})` }),
        ]),
        el("div", { class: "dida-task-list" }, overdueTasks.map((t) => renderTaskCard(t, { showDate: true }))),
      ])
    );
  }

  if (timedTasks.length) {
    sections.push(
      el("section", { class: "dida-section" }, [
        el("div", { class: "dida-section-header" }, [el("span", { text: `定时日程 (${timedTasks.length})` })]),
        el("div", { class: "dida-task-list" }, timedTasks.map((t) => renderTaskCard(t, { showDate: false }))),
      ])
    );
  }

  if (allDayTasks.length) {
    sections.push(
      el("section", { class: "dida-section" }, [
        el("div", { class: "dida-section-header" }, [el("span", { text: `全天任务 (${allDayTasks.length})` })]),
        el("div", { class: "dida-task-list" }, allDayTasks.map((t) => renderTaskCard(t, { showDate: false }))),
      ])
    );
  }

  if (!overdueTasks.length && !timedTasks.length && !allDayTasks.length) {
    sections.push(el("div", { class: "dida-empty", text: `${dateKey} 暂无安排的任务` }));
  }

  return el("div", { class: "dida-body" }, sections);
}

function computeTimelineHourRange(timedTasks) {
  let minHour = 8;
  let maxHour = 21;
  for (const t of timedTasks) {
    const sp = taskLocalParts(t.startDate || t.dueDate, false);
    const ep = taskLocalParts(t.dueDate || t.startDate, false);
    if (sp?.minutes !== null && sp?.minutes !== undefined) {
      minHour = Math.min(minHour, Math.floor(sp.minutes / 60));
    }
    if (ep?.minutes !== null && ep?.minutes !== undefined) {
      maxHour = Math.max(maxHour, Math.min(23, Math.ceil(ep.minutes / 60)));
    }
  }
  return { startHour: Math.max(0, minHour), endHour: Math.min(23, Math.max(minHour + 1, maxHour)) };
}

function renderFullsizeDayTimeline({ dateKey, overdueTasks, allDayTasks, timedTasks }) {
  const wrap = el("div", { class: "dida-body no-pad" });
  const topChips = [...overdueTasks, ...allDayTasks];

  const allDayBar = el("div", {
    class: "dida-allday-bar",
    onDragover: (e) => {
      e.preventDefault();
      allDayBar.classList.add("is-drop-over");
    },
    onDragleave: () => allDayBar.classList.remove("is-drop-over"),
    onDrop: (e) => {
      e.preventDefault();
      allDayBar.classList.remove("is-drop-over");
      const taskId = e.dataTransfer?.getData("text/plain");
      const task = state.tasks.find((t) => t.id === taskId);
      if (task) void doRescheduleTask(task, { targetDateKey: dateKey, forceAllDay: true });
    },
  }, [
    el("div", { class: "dida-allday-label", text: `全天 / 逾期 (${topChips.length})` }),
    el("div", { class: "dida-allday-chips" }, topChips.length
      ? topChips.map((t) => renderDraggableChip(t))
      : [el("span", { style: { fontSize: "11px", color: "var(--dida-muted)" }, text: "无全天任务（拖拽任务到此处可转为全天）" })]),
  ]);

  wrap.appendChild(allDayBar);

  const { startHour, endHour } = computeTimelineHourRange(timedTasks);
  const timelineWrap = el("div", { class: "dida-timeline-wrap" });
  const grid = el("div", { class: "dida-time-grid is-day" });

  const axis = el("div", { class: "dida-time-axis" });
  for (let h = startHour; h <= endHour; h++) {
    axis.appendChild(el("div", { class: "dida-hour-label", text: `${pad2(h)}:00` }));
  }
  grid.appendChild(axis);

  const col = buildTimelineDayColumn({ dateKey, timedTasks, startHour, endHour });
  grid.appendChild(col);
  timelineWrap.appendChild(grid);
  wrap.appendChild(timelineWrap);

  scrollTimelineToNow(timelineWrap, startHour);
  return wrap;
}

function renderDraggableChip(task) {
  return el("div", {
    class: "dida-chip",
    draggable: "true",
    style: { "--task-color": task.projectColor || DEFAULT_PROJECT_COLOR },
    title: task.title,
    onClick: (e) => {
      e.stopPropagation();
      openTaskModal(task);
    },
    onDragstart: (e) => {
      e.dataTransfer?.setData("text/plain", task.id);
    },
  }, [
    el("span", { text: task.title || "(无标题)" }),
  ]);
}

function buildTimelineDayColumn({ dateKey, timedTasks, startHour, endHour }) {
  const slotHeight = 24; // 30 min = 24px, 1h = 48px
  const col = el("div", { class: "dida-day-col" });
  const totalSlots = (endHour - startHour + 1) * 2;

  for (let i = 0; i < totalSlots; i++) {
    col.appendChild(el("div", {
      class: `dida-slot${i % 2 === 0 ? " is-half" : ""}`,
    }));
  }

  // Drag-to-create timed task on empty slots
  let dragStartSlot = null;
  let dragEndSlot = null;
  let previewEl = null;

  const updatePreview = () => {
    if (dragStartSlot === null || dragEndSlot === null) return;
    const lo = Math.min(dragStartSlot, dragEndSlot);
    const hi = Math.max(dragStartSlot, dragEndSlot);
    const startMin = startHour * 60 + lo * 30;
    const endMin = startHour * 60 + (hi + 1) * 30;
    if (!previewEl) {
      previewEl = el("div", { class: "dida-drag-preview" });
      col.appendChild(previewEl);
    }
    previewEl.style.top = `${lo * slotHeight}px`;
    previewEl.style.height = `${(hi - lo + 1) * slotHeight}px`;
    previewEl.textContent = `${formatMinutes(startMin)} - ${formatMinutes(endMin)}`;
  };

  col.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || e.target.closest(".dida-event-block")) return;
    const rect = col.getBoundingClientRect();
    const slot = Math.max(0, Math.min(totalSlots - 1, Math.floor((e.clientY - rect.top) / slotHeight)));
    dragStartSlot = slot;
    dragEndSlot = slot;
    updatePreview();

    const onMove = (ev) => {
      const s = Math.max(0, Math.min(totalSlots - 1, Math.floor((ev.clientY - rect.top) / slotHeight)));
      dragEndSlot = s;
      updatePreview();
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      if (previewEl) {
        previewEl.remove();
        previewEl = null;
      }
      if (dragStartSlot !== null && dragEndSlot !== null) {
        const lo = Math.min(dragStartSlot, dragEndSlot);
        const hi = Math.max(dragStartSlot, dragEndSlot);
        const startMin = startHour * 60 + lo * 30;
        const endMin = Math.min(23 * 60 + 55, startHour * 60 + (hi + 1) * 30);
        openTaskModal(null, {
          defaultDate: dateKey,
          defaultAllDay: false,
          defaultStartTime: formatMinutes(startMin),
          defaultEndTime: formatMinutes(endMin),
        });
      }
      dragStartSlot = null;
      dragEndSlot = null;
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  });

  // HTML5 drop to reschedule task onto this day + time slot
  col.addEventListener("dragover", (e) => {
    e.preventDefault();
    col.classList.add("is-drop-over");
  });
  col.addEventListener("dragleave", () => col.classList.remove("is-drop-over"));
  col.addEventListener("drop", (e) => {
    e.preventDefault();
    col.classList.remove("is-drop-over");
    const taskId = e.dataTransfer?.getData("text/plain");
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task) return;
    const rect = col.getBoundingClientRect();
    const slot = Math.max(0, Math.min(totalSlots - 1, Math.floor((e.clientY - rect.top) / slotHeight)));
    const targetStartMin = startHour * 60 + slot * 30;
    void doRescheduleTask(task, { targetDateKey: dateKey, targetStartMin, forceAllDay: false });
  });

  // Current time red line
  if (dateKey === todayKey()) {
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    if (nowMin >= startHour * 60 && nowMin <= (endHour + 1) * 60) {
      const top = ((nowMin - startHour * 60) / 30) * slotHeight;
      col.appendChild(el("div", { class: "dida-now-line", style: { top: `${top}px` } }));
    }
  }

  // Place timed tasks with overlap column packing
  const placed = timedTasks
    .map((task) => {
      const sp = taskLocalParts(task.startDate || task.dueDate, false);
      const ep = taskLocalParts(task.dueDate || task.startDate, false);
      const startMin = sp?.minutes ?? startHour * 60;
      let endMin = ep?.minutes ?? startMin + 30;
      if (endMin <= startMin) endMin = startMin + 30;
      return { task, startMin, endMin };
    })
    .sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);

  const lanes = [];
  for (const item of placed) {
    let laneIdx = lanes.findIndex((end) => end <= item.startMin);
    if (laneIdx === -1) {
      laneIdx = lanes.length;
      lanes.push(item.endMin);
    } else {
      lanes[laneIdx] = item.endMin;
    }
    item.lane = laneIdx;
  }
  const laneCount = Math.max(1, lanes.length);

  for (const item of placed) {
    const topPx = Math.max(0, ((item.startMin - startHour * 60) / 30) * slotHeight);
    const heightPx = Math.max(22, ((item.endMin - item.startMin) / 30) * slotHeight - 2);
    const widthPct = 100 / laneCount;
    const leftPct = item.lane * widthPct;

    col.appendChild(
      el("div", {
        class: "dida-event-block",
        draggable: "true",
        style: {
          top: `${topPx}px`,
          height: `${heightPx}px`,
          left: `calc(${leftPct}% + 2px)`,
          width: `calc(${widthPct}% - 4px)`,
          "--task-color": item.task.projectColor || DEFAULT_PROJECT_COLOR,
        },
        title: `${formatMinutes(item.startMin)} ${item.task.title}`,
        onClick: (e) => {
          e.stopPropagation();
          openTaskModal(item.task);
        },
        onDragstart: (e) => {
          e.stopPropagation();
          e.dataTransfer?.setData("text/plain", item.task.id);
        },
      }, [
        el("div", { class: "dida-event-time", text: formatMinutes(item.startMin) }),
        el("div", { class: "dida-event-title", text: item.task.title || "(无标题)" }),
      ])
    );
  }

  return col;
}

function scrollTimelineToNow(timelineWrap, startHour) {
  requestAnimationFrame(() => {
    const now = new Date();
    const targetHour = Math.max(startHour, now.getHours() - 1);
    timelineWrap.scrollTop = Math.max(0, (targetHour - startHour) * 48);
  });
}

// ---------- View 2: Week View (Fullsize Only) ----------
function renderWeekView() {
  const tasks = getFilteredOpenTasks();
  const days = getWeekDates(state.selectedDate, state.settings.weekStart);
  const dayKeys = days.map((d) => toDateKey(d));
  const today = todayKey();
  const weekInfo = getIsoWeekInfo(days[0]);

  const allDayByDay = dayKeys.map((dk) =>
    getTasksForDate(tasks, dk).filter((t) => t.isAllDay || !taskLocalParts(t.startDate || t.dueDate, false)?.timeStr)
  );
  const timedByDay = dayKeys.map((dk) =>
    getTasksForDate(tasks, dk).filter((t) => !t.isAllDay && taskLocalParts(t.startDate || t.dueDate, false)?.timeStr)
  );

  const { startHour, endHour } = computeTimelineHourRange(timedByDay.flat());
  const wrap = el("div", { class: "dida-body no-pad" });

  // Week header row
  const headerRow = el("div", { class: "dida-week-header" }, [
    el("div", { class: "dida-week-corner" }, [
      el("button", {
        type: "button",
        class: "dida-week-pill",
        text: `W${pad2(weekInfo.weekNo)}`,
        title: `打开 ${weekInfo.label} 周报归档`,
        onClick: () => openWeeklyReportModal(weekInfo.weekYear, weekInfo.weekNo),
      }),
    ]),
    ...days.map((d, idx) => {
      const dk = dayKeys[idx];
      return el("div", {
        class: `dida-week-dayhead${dk === today ? " is-today" : ""}`,
      }, [
        el("span", { style: { color: "var(--dida-muted)", fontSize: "11px" }, text: `周${formatWeekdayShort(d)}` }),
        el("span", { class: "dida-week-daynum", text: String(d.getDate()) }),
      ]);
    }),
  ]);

  // Compact all-day row with +N overflow
  const allDayRow = el("div", { class: "dida-week-allday-row" }, [
    el("div", {
      class: "dida-week-corner",
      style: { fontSize: "10.5px", color: "var(--dida-muted)" },
      text: "全天",
    }),
    ...dayKeys.map((dk, idx) => {
      const list = allDayByDay[idx];
      const maxVisible = 3;
      const cell = el("div", {
        class: "dida-week-allday-cell",
        onDragover: (e) => {
          e.preventDefault();
          cell.classList.add("is-drop-over");
        },
        onDragleave: () => cell.classList.remove("is-drop-over"),
        onDrop: (e) => {
          e.preventDefault();
          cell.classList.remove("is-drop-over");
          const taskId = e.dataTransfer?.getData("text/plain");
          const task = state.tasks.find((t) => t.id === taskId);
          if (task) void doRescheduleTask(task, { targetDateKey: dk, forceAllDay: true });
        },
      });
      for (const t of list.slice(0, maxVisible)) {
        cell.appendChild(renderDraggableChip(t));
      }
      if (list.length > maxVisible) {
        cell.appendChild(
          el("button", {
            type: "button",
            class: "dida-overflow-btn",
            text: `+${list.length - maxVisible}`,
            onClick: () => openDayTasksModal(dk, getTasksForDate(tasks, dk)),
          })
        );
      }
      return cell;
    }),
  ]);

  const timelineWrap = el("div", { class: "dida-timeline-wrap" });
  const grid = el("div", { class: "dida-time-grid is-week" });
  const axis = el("div", { class: "dida-time-axis" });
  for (let h = startHour; h <= endHour; h++) {
    axis.appendChild(el("div", { class: "dida-hour-label", text: `${pad2(h)}:00` }));
  }
  grid.appendChild(axis);

  for (let i = 0; i < 7; i++) {
    grid.appendChild(
      buildTimelineDayColumn({
        dateKey: dayKeys[i],
        timedTasks: timedByDay[i],
        startHour,
        endHour,
      })
    );
  }

  timelineWrap.appendChild(grid);
  wrap.append(headerRow, allDayRow, timelineWrap);
  scrollTimelineToNow(timelineWrap, startHour);
  return wrap;
}

// ---------- View 3: Month View (Fullsize Only, Lunar + Multi-day Lanes + Drag Reschedule) ----------
function renderMonthView() {
  const tasks = getFilteredOpenTasks();
  const cur = parseDateKey(state.selectedDate) || new Date();
  const year = cur.getFullYear();
  const monthIndex = cur.getMonth();
  const today = todayKey();
  const weeks = getMonthGridWeeks(year, monthIndex, state.settings.weekStart);

  const weekdayLabels = state.settings.weekStart === "sunday"
    ? ["周日", "周一", "周二", "周三", "周四", "周五", "周六"]
    : ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];

  const wrap = el("div", { class: "dida-month-wrap" });
  wrap.appendChild(
    el("div", { class: "dida-month-weekdays" }, [
      el("div", { text: "周" }),
      ...weekdayLabels.map((w) => el("div", { text: w })),
    ])
  );

  for (const weekDays of weeks) {
    const dayKeys = weekDays.map((d) => toDateKey(d));
    const weekStartKey = dayKeys[0];
    const weekEndKey = dayKeys[6];
    const isoInfo = getIsoWeekInfo(weekDays[3]); // Thursday always belongs to ISO week

    // Split multi-day tasks (horizontal span lanes) vs single-day tasks
    const multiDayTasks = [];
    for (const t of tasks) {
      const range = getTaskDateRange(t);
      if (!range) continue;
      if (range[0] === range[1]) continue;
      if (range[1] < weekStartKey || range[0] > weekEndKey) continue;
      const startCol = Math.max(0, diffDays(weekStartKey, range[0]));
      const endCol = Math.min(6, diffDays(weekStartKey, range[1]));
      multiDayTasks.push({ task: t, startCol, endCol });
    }

    const weekRow = el("div", { class: "dida-month-week" });

    // ISO week clickable column
    weekRow.appendChild(
      el("div", { class: "dida-month-weekno" }, [
        el("button", {
          type: "button",
          class: "dida-week-pill",
          text: `W${pad2(isoInfo.weekNo)}`,
          title: `打开 ${isoInfo.label} 周报归档`,
          onClick: () => openWeeklyReportModal(isoInfo.weekYear, isoInfo.weekNo),
        }),
      ])
    );

    const daysArea = el("div", { class: "dida-month-days-area" });

    // Multi-day horizontal swimlane bars (up to 2 lanes so cells stay readable)
    if (multiDayTasks.length) {
      const laneGrid = el("div", { class: "dida-month-span-lanes" });
      for (const item of multiDayTasks.slice(0, 3)) {
        laneGrid.appendChild(
          el("div", {
            class: "dida-span-bar",
            draggable: "true",
            style: {
              gridColumn: `${item.startCol + 1} / ${item.endCol + 2}`,
              "--task-color": item.task.projectColor || DEFAULT_PROJECT_COLOR,
            },
            title: item.task.title,
            onClick: () => openTaskModal(item.task),
            onDragstart: (e) => {
              e.dataTransfer?.setData("text/plain", item.task.id);
            },
          }, [item.task.title || "(无标题)"])
        );
      }
      daysArea.appendChild(laneGrid);
    }

    // 7 day cells
    const bgRow = el("div", { class: "dida-month-day-bg" });
    for (let i = 0; i < 7; i++) {
      const d = weekDays[i];
      const dk = dayKeys[i];
      const isOther = d.getMonth() !== monthIndex;
      const allForDay = getTasksForDate(tasks, dk);
      const singleDayTasks = allForDay.filter((t) => {
        const range = getTaskDateRange(t);
        return !range || range[0] === range[1];
      });
      const lunar = state.settings.showLunar ? lunarDayLabel(d) : { text: "", type: "day" };

      const cell = el("div", {
        class: `dida-month-cell${isOther ? " is-other" : ""}${dk === today ? " is-today" : ""}`,
        onDblclick: () => openTaskModal(null, { defaultDate: dk }),
        onDragover: (e) => {
          e.preventDefault();
          cell.classList.add("is-drop-over");
        },
        onDragleave: () => cell.classList.remove("is-drop-over"),
        onDrop: (e) => {
          e.preventDefault();
          cell.classList.remove("is-drop-over");
          const taskId = e.dataTransfer?.getData("text/plain");
          const task = state.tasks.find((t) => t.id === taskId);
          if (task) void doRescheduleTask(task, { targetDateKey: dk });
        },
      }, [
        el("div", { class: "dida-month-cell-head" }, [
          el("span", { class: "dida-month-daynum", text: String(d.getDate()) }),
          lunar.text
            ? el("span", {
                class: `dida-lunar-badge${lunar.type === "festival" ? " is-festival" : lunar.type === "term" ? " is-term" : ""}`,
                text: lunar.text,
              })
            : null,
        ]),
      ]);

      const maxChips = 3;
      for (const t of singleDayTasks.slice(0, maxChips)) {
        cell.appendChild(renderDraggableChip(t));
      }
      if (singleDayTasks.length > maxChips) {
        cell.appendChild(
          el("button", {
            type: "button",
            class: "dida-overflow-btn",
            text: `+${singleDayTasks.length - maxChips}`,
            onClick: () => openDayTasksModal(dk, allForDay),
          })
        );
      }

      bgRow.appendChild(cell);
    }

    daysArea.appendChild(bgRow);
    weekRow.appendChild(daysArea);
    wrap.appendChild(weekRow);
  }

  return wrap;
}

// ---------- View 4: List View (Narrow & Fullsize) ----------
function renderListView() {
  const tasks = sortTasks(getFilteredOpenTasks());
  const today = todayKey();
  const tomorrow = addDaysKey(today, 1);
  const next7 = addDaysKey(today, 7);

  const quickInput = el("input", {
    class: "dida-input",
    type: "text",
    placeholder: "快速新建任务（回车加入今日）…",
    onKeydown: (e) => {
      if (e.key === "Enter" && quickInput.value.trim()) {
        const val = quickInput.value;
        quickInput.value = "";
        void doQuickAdd(val, today);
      }
    },
  });

  const controls = el("div", { class: "dida-subbar", style: { marginBottom: "8px" } }, [
    el("span", { style: { fontSize: "12px", color: "var(--dida-muted)" }, text: `共 ${tasks.length} 条未完成任务` }),
    el("div", { class: "dida-row" }, [
      el("button", {
        type: "button",
        class: `dida-btn dida-btn-sm${state.listGroupBy === "time" ? " dida-btn-primary" : ""}`,
        text: "按时间",
        onClick: () => { state.listGroupBy = "time"; render(); },
      }),
      el("button", {
        type: "button",
        class: `dida-btn dida-btn-sm${state.listGroupBy === "project" ? " dida-btn-primary" : ""}`,
        text: "按清单",
        onClick: () => { state.listGroupBy = "project"; render(); },
      }),
    ]),
  ]);

  let groups = [];
  if (state.listGroupBy === "project") {
    groups = groupTasks(tasks, "project");
  } else {
    const buckets = [
      { key: "overdue", label: "已逾期", color: "#ef4444", tasks: [] },
      { key: "today", label: "今天", color: "#4772fa", tasks: [] },
      { key: "tomorrow", label: "明天", color: "#0ea5e9", tasks: [] },
      { key: "week", label: "未来 7 天", color: "#14b8a6", tasks: [] },
      { key: "later", label: "更晚", color: "#8b5cf6", tasks: [] },
      { key: "nodate", label: "无日期", color: "#94a3b8", tasks: [] },
    ];
    for (const t of tasks) {
      const range = getTaskDateRange(t);
      if (!range) buckets[5].tasks.push(t);
      else if (range[1] < today) buckets[0].tasks.push(t);
      else if (range[0] <= today && today <= range[1]) buckets[1].tasks.push(t);
      else if (range[0] === tomorrow) buckets[2].tasks.push(t);
      else if (range[0] <= next7) buckets[3].tasks.push(t);
      else buckets[4].tasks.push(t);
    }
    groups = buckets.filter((b) => b.tasks.length > 0);
  }

  const children = [
    el("div", { class: "dida-quick-add" }, [
      quickInput,
      el("button", {
        type: "button",
        class: "dida-btn dida-btn-primary",
        text: "添加",
        onClick: () => {
          if (quickInput.value.trim()) {
            const val = quickInput.value;
            quickInput.value = "";
            void doQuickAdd(val, today);
          } else {
            openTaskModal(null, { defaultDate: today });
          }
        },
      }),
    ]),
    controls,
  ];

  if (!groups.length) {
    children.push(el("div", { class: "dida-empty", text: "暂无未完成任务" }));
  } else {
    for (const g of groups) {
      children.push(renderCollapsibleGroup(`list:${g.key}`, g, { showProject: state.listGroupBy !== "project" }));
    }
  }

  return el("div", { class: "dida-body" }, children);
}

function renderCollapsibleGroup(groupId, group, cardOpts = {}) {
  const collapsed = state.collapsedGroups.has(groupId);
  return el("section", { class: "dida-section" }, [
    el("div", { class: "dida-section-header" }, [
      el("button", {
        type: "button",
        class: "dida-section-toggle",
        onClick: () => {
          if (collapsed) state.collapsedGroups.delete(groupId);
          else state.collapsedGroups.add(groupId);
          render();
        },
      }, [
        el("span", { text: collapsed ? "▸" : "▾" }),
        el("span", { class: "dida-dot", style: { background: group.color || DEFAULT_PROJECT_COLOR } }),
        el("span", { text: `${group.label} (${group.tasks.length})` }),
      ]),
    ]),
    collapsed
      ? null
      : el("div", { class: "dida-task-list" }, group.tasks.map((t) => renderTaskCard(t, cardOpts))),
  ]);
}

// ---------- View 5: Summary View + Custom Views ----------
function renderSummaryView() {
  const s = state.summary;
  const activeCustom = getActiveCustomView();
  const pool = [];
  if (s.status === "open" || s.status === "all") {
    pool.push(...state.tasks);
  }
  if (s.status === "completed" || s.status === "all") {
    const seen = new Set(pool.map((t) => t.id));
    for (const c of s.completedTasks) {
      if (!seen.has(c.id)) pool.push(c);
    }
  }

  const effectiveProjectIds = s.projectIds.length ? s.projectIds : state.selectedProjectIds;
  const filtered = filterTasks(pool, {
    startDate: s.startDate,
    endDate: s.endDate,
    projectIds: effectiveProjectIds,
    tags: s.tags,
    priorities: s.priorities,
    status: s.status,
    query: s.query,
  });

  const doneCount = filtered.filter((t) => t.status === 2).length;
  const pct = filtered.length ? Math.round((doneCount / filtered.length) * 100) : 0;
  const groups = groupTasks(filtered, s.groupBy);

  const setPreset = (preset) => {
    s.preset = preset;
    if (preset === "today") {
      s.startDate = todayKey();
      s.endDate = todayKey();
    } else if (preset === "week") {
      const info = getIsoWeekInfo(todayKey());
      const b = getIsoWeekBounds(info.weekYear, info.weekNo);
      s.startDate = b.startKey;
      s.endDate = b.endKey;
    } else if (preset === "last7") {
      s.endDate = todayKey();
      s.startDate = addDaysKey(todayKey(), -6);
    } else if (preset === "month") {
      const now = new Date();
      s.startDate = toDateKey(new Date(now.getFullYear(), now.getMonth(), 1));
      s.endDate = toDateKey(new Date(now.getFullYear(), now.getMonth() + 1, 0));
    }
    s.completedCacheKey = "";
    render();
    void ensureSummaryCompletedLoaded();
  };

  const presetBtns = [
    { id: "today", label: "今天" },
    { id: "week", label: "本周" },
    { id: "last7", label: "近7天" },
    { id: "month", label: "本月" },
  ].map((p) =>
    el("button", {
      type: "button",
      class: `dida-btn dida-btn-sm${s.preset === p.id ? " dida-btn-primary" : ""}`,
      text: p.label,
      onClick: () => setPreset(p.id),
    })
  );

  const allTags = getAllTags();
  const statusSelect = el("select", {
    class: "dida-select",
    onChange: (e) => {
      s.status = e.target.value;
      render();
      void ensureSummaryCompletedLoaded();
    },
  }, [
    el("option", { value: "all", selected: s.status === "all", text: "全部状态" }),
    el("option", { value: "open", selected: s.status === "open", text: "仅未完成" }),
    el("option", { value: "completed", selected: s.status === "completed", text: "仅已完成" }),
  ]);

  const groupSelect = el("select", {
    class: "dida-select",
    onChange: (e) => { s.groupBy = e.target.value; render(); },
  }, [
    el("option", { value: "project", selected: s.groupBy === "project", text: "按清单分组" }),
    el("option", { value: "date", selected: s.groupBy === "date", text: "按日期分组" }),
    el("option", { value: "priority", selected: s.groupBy === "priority", text: "按优先级分组" }),
    el("option", { value: "tag", selected: s.groupBy === "tag", text: "按标签分组" }),
    el("option", { value: "none", selected: s.groupBy === "none", text: "不分组" }),
  ]);

  const prioSelect = el("select", {
    class: "dida-select",
    onChange: (e) => {
      s.priorities = e.target.value === "" ? [] : [Number(e.target.value)];
      render();
    },
  }, [
    el("option", { value: "", selected: !s.priorities.length, text: "全部优先级" }),
    el("option", { value: "5", selected: s.priorities[0] === 5, text: "高优先级" }),
    el("option", { value: "3", selected: s.priorities[0] === 3, text: "中优先级" }),
    el("option", { value: "1", selected: s.priorities[0] === 1, text: "低优先级" }),
    el("option", { value: "0", selected: s.priorities[0] === 0, text: "无优先级" }),
  ]);

  const tagSelect = el("select", {
    class: "dida-select",
    onChange: (e) => {
      s.tags = e.target.value ? [e.target.value] : [];
      render();
    },
  }, [
    el("option", { value: "", selected: !s.tags.length, text: "全部标签" }),
    ...allTags.map((t) => el("option", { value: t, selected: s.tags[0] === t, text: `#${t}` })),
  ]);

  const controls = el("div", { class: "dida-summary-controls" }, [
    el("div", { class: "dida-row" }, presetBtns),
    el("div", { class: "dida-row" }, [
      el("div", { class: "dida-field" }, [
        el("input", {
          type: "date",
          class: "dida-input",
          value: s.startDate,
          onChange: (e) => {
            s.preset = "custom";
            s.startDate = e.target.value;
            s.completedCacheKey = "";
            render();
            void ensureSummaryCompletedLoaded();
          },
        }),
      ]),
      el("span", { style: { color: "var(--dida-muted)" }, text: "~" }),
      el("div", { class: "dida-field" }, [
        el("input", {
          type: "date",
          class: "dida-input",
          value: s.endDate,
          onChange: (e) => {
            s.preset = "custom";
            s.endDate = e.target.value;
            s.completedCacheKey = "";
            render();
            void ensureSummaryCompletedLoaded();
          },
        }),
      ]),
    ]),
    el("div", { class: "dida-row" }, [
      el("div", { class: "dida-field" }, [statusSelect]),
      el("div", { class: "dida-field" }, [groupSelect]),
    ]),
    el("div", { class: "dida-row" }, [
      el("div", { class: "dida-field" }, [prioSelect]),
      el("div", { class: "dida-field" }, [tagSelect]),
    ]),
    el("input", {
      type: "search",
      class: "dida-input",
      placeholder: "搜索标题、描述或标签…",
      value: s.query,
      onInput: (e) => { s.query = e.target.value; render(); },
    }),
    el("div", { class: "dida-row" }, [
      el("button", {
        type: "button",
        class: "dida-btn dida-btn-sm dida-btn-primary",
        text: "插入当前文档",
        onClick: async () => {
          const md = renderSummaryMarkdown(filtered, {
            title: activeCustom ? activeCustom.name : `任务汇总 (${s.startDate} ~ ${s.endDate})`,
            groupBy: s.groupBy,
          });
          try {
            await view.insertMarkdown(`${md}\n`);
            showToast("已将汇总插入当前文档");
          } catch (err) {
            showToast(err.message || "插入失败（请先打开可编辑文档）", { error: true });
          }
        },
      }),
      el("button", {
        type: "button",
        class: "dida-btn dida-btn-sm",
        text: "复制 Markdown",
        onClick: async () => {
          const md = renderSummaryMarkdown(filtered, {
            title: activeCustom ? activeCustom.name : `任务汇总 (${s.startDate} ~ ${s.endDate})`,
            groupBy: s.groupBy,
          });
          try {
            await rpc("copyMarkdown", { markdown: md, toast: "已复制汇总 Markdown" });
            showToast("已复制 Markdown");
          } catch (err) {
            showToast(err.message || "复制失败", { error: true });
          }
        },
      }),
      activeCustom
        ? el("button", {
            type: "button",
            class: "dida-btn dida-btn-sm dida-btn-danger",
            text: "取消置顶视图",
            onClick: async () => {
              state.customViews = state.customViews.filter((v) => v.id !== activeCustom.id);
              await rpc("saveCustomViews", { customViews: state.customViews });
              state.activeView = "summary";
              showToast(`已移除自定义视图：${activeCustom.name}`);
              render();
            },
          })
        : el("button", {
            type: "button",
            class: "dida-btn dida-btn-sm",
            text: "存为自定义视图",
            onClick: () => openSaveCustomViewModal(),
          }),
    ]),
  ]);

  const progressCard = el("div", { class: "dida-progress-card" }, [
    el("div", { class: "dida-subbar" }, [
      el("span", { style: { fontWeight: "600" }, text: `已完成 ${doneCount} / ${filtered.length}（${pct}%）` }),
      s.loadingCompleted ? el("span", { style: { fontSize: "11px", color: "var(--dida-muted)" }, text: "拉取已完成中…" }) : null,
    ]),
    el("div", { class: "dida-progress-track" }, [
      el("div", { class: "dida-progress-fill", style: { width: `${pct}%` } }),
    ]),
  ]);

  const bodyChildren = [controls, progressCard];
  if (!filtered.length) {
    bodyChildren.push(el("div", { class: "dida-empty", text: s.loadingCompleted ? "正在加载已完成任务…" : "当前筛选条件下暂无任务" }));
  } else {
    for (const g of groups) {
      bodyChildren.push(renderCollapsibleGroup(`summary:${g.key}`, g, { showProject: s.groupBy !== "project" }));
    }
  }

  return el("div", { class: "dida-body" }, bodyChildren);
}

// ---------- Modals ----------
function closeModal() {
  modalRoot.hidden = true;
  modalRoot.replaceChildren();
}

function showModal(title, bodyNodes, footerNodes) {
  modalRoot.replaceChildren(
    el("div", {
      class: "dida-modal",
      onClick: (e) => e.stopPropagation(),
    }, [
      el("div", { class: "dida-modal-header" }, [
        el("span", { text: title }),
        el("button", {
          type: "button",
          class: "dida-icon-btn",
          icon: SVG_ICONS.close,
          onClick: closeModal,
        }),
      ]),
      el("div", { class: "dida-modal-body" }, bodyNodes),
      footerNodes ? el("div", { class: "dida-modal-footer" }, footerNodes) : null,
    ])
  );
  modalRoot.onclick = (e) => {
    if (e.target === modalRoot) closeModal();
  };
  modalRoot.hidden = false;
}

function openDayTasksModal(dateKey, tasks) {
  const sorted = sortTasks(tasks);
  showModal(
    `${formatDateHeading(dateKey)}（${sorted.length}）`,
    sorted.length
      ? [el("div", { class: "dida-task-list" }, sorted.map((t) => renderTaskCard(t, { showDate: false })))]
      : [el("div", { class: "dida-empty", text: "当日暂无任务" })],
    [
      el("button", {
        type: "button",
        class: "dida-btn dida-btn-primary",
        text: "在当天新建任务",
        onClick: () => {
          closeModal();
          openTaskModal(null, { defaultDate: dateKey });
        },
      }),
      el("button", { type: "button", class: "dida-btn", text: "关闭", onClick: closeModal }),
    ]
  );
}

async function openTaskFromSelection() {
  try {
    const sel = await rpc("getSelection");
    const lines = String(sel?.markdown || "")
      .split(/\r?\n/)
      .map((line) => line.replace(/^\s*([-*+>]+|\d+\.)\s*(\[[ xX]\]\s*)?/, "").trim())
      .filter(Boolean);
    if (!lines.length) {
      showToast("请先在文档中选中一段文字（或按 Ctrl+Shift+D）", { error: true });
      return;
    }
    const descParts = [];
    if (lines.length > 1) descParts.push(lines.slice(1).join("\n"));
    if (sel?.docInfo?.filename || sel?.docInfo?.path) {
      descParts.push(`来源文档：${sel.docInfo.filename || sel.docInfo.path}`);
    }
    openTaskModal(null, {
      defaultDate: state.selectedDate,
      defaultTitle: lines[0],
      defaultContent: descParts.join("\n\n"),
      defaultLinkFile: sel?.docInfo?.path
        ? {
            path: sel.docInfo.path,
            name: sel.docInfo.filename || sel.docInfo.path.split(/[\\/]/).pop(),
          }
        : null,
    });
  } catch (err) {
    showToast(err.message || "读取选中文本失败", { error: true });
  }
}

function openTaskModal(task, opts = {}) {
  const isEdit = Boolean(task && task.id);
  const startParts = task ? taskLocalParts(task.startDate, task.isAllDay) : null;
  const dueParts = task ? taskLocalParts(task.dueDate, task.isAllDay) : null;

  const form = {
    title: task?.title || opts.defaultTitle || "",
    projectId: task?.projectId || (state.selectedProjectIds[0] || state.projects[0]?.id || INBOX_PROJECT_ID),
    priority: Number(task?.priority ?? 0),
    isAllDay: task ? Boolean(task.isAllDay) : (opts.defaultAllDay !== undefined ? opts.defaultAllDay : true),
    startDate: startParts?.dateKey || opts.defaultDate || "",
    startTime: startParts?.timeStr || opts.defaultStartTime || "09:00",
    dueDate: dueParts?.dateKey || (opts.defaultEndTime ? (opts.defaultDate || "") : ""),
    dueTime: dueParts?.timeStr || opts.defaultEndTime || "10:00",
    repeatFlag: task?.repeatFlag || "",
    tagsText: (task?.tags || []).join(", "),
    content: task?.content || opts.defaultContent || "",
    linkFile: isEdit ? (state.taskFileLinks[task.id] || null) : (opts.defaultLinkFile || null),
  };

  const renderForm = () => {
    const titleInput = el("input", {
      class: "dida-input",
      type: "text",
      placeholder: "输入任务标题…",
      value: form.title,
      onInput: (e) => { form.title = e.target.value; },
    });

    const projectSelect = el("select", {
      class: "dida-select",
      onChange: (e) => { form.projectId = e.target.value; },
    }, state.projects.map((p) =>
      el("option", { value: p.id, selected: p.id === form.projectId, text: p.name })
    ));

    const prioBtns = [0, 1, 3, 5].map((val) => {
      const m = PRIORITY_META[val];
      return el("button", {
        type: "button",
        class: `dida-prio-btn${form.priority === val ? " is-active" : ""}`,
        style: { "--prio-color": m.color },
        text: m.label,
        onClick: () => { form.priority = val; renderForm(); },
      });
    });

    const allDayCheckbox = el("input", {
      type: "checkbox",
      checked: form.isAllDay,
      onChange: (e) => { form.isAllDay = e.target.checked; renderForm(); },
    });

    const repeatPresetMatch = REPEAT_PRESETS.some((p) => p.value === form.repeatFlag);
    const repeatSelect = el("select", {
      class: "dida-select",
      onChange: (e) => { form.repeatFlag = e.target.value; renderForm(); },
    }, [
      ...REPEAT_PRESETS.map((p) =>
        el("option", { value: p.value, selected: form.repeatFlag === p.value, text: p.label })
      ),
      !repeatPresetMatch && form.repeatFlag
        ? el("option", { value: form.repeatFlag, selected: true, text: `自定义 (${formatRepeatRule(form.repeatFlag)})` })
        : null,
    ]);

    const existingTags = getAllTags();
    const quickTagBar = existingTags.length
      ? el("div", { class: "dida-row", style: { marginTop: "4px" } }, existingTags.slice(0, 10).map((t) =>
          el("button", {
            type: "button",
            class: "dida-pill",
            text: `#${t}`,
            onClick: () => {
              const curr = form.tagsText.split(/[,\s]+/).map((x) => x.trim()).filter(Boolean);
              if (!curr.includes(t)) {
                curr.push(t);
                form.tagsText = curr.join(", ");
                renderForm();
              }
            },
          })
        ))
      : null;

    // Document Link section
    const linkChildren = [];
    if (form.linkFile?.path) {
      linkChildren.push(
        el("div", { class: "dida-subbar" }, [
          el("span", { style: { fontSize: "12px", wordBreak: "break-all" }, text: `📄 ${form.linkFile.name || form.linkFile.path}` }),
          el("div", { class: "dida-row" }, [
            el("button", {
              type: "button",
              class: "dida-btn dida-btn-sm",
              text: "打开",
              onClick: async () => {
                try {
                  await view.openFile(form.linkFile.path);
                  closeModal();
                } catch (err) {
                  showToast("无法打开该文件（可能已移动或不在当前工作区）", { error: true });
                }
              },
            }),
            el("button", {
              type: "button",
              class: "dida-btn dida-btn-sm dida-btn-danger",
              text: "解绑",
              onClick: () => { form.linkFile = null; renderForm(); },
            }),
          ]),
        ])
      );
    }

    if (state.activeFile?.path) {
      linkChildren.push(
        el("div", { class: "dida-row" }, [
          el("button", {
            type: "button",
            class: "dida-btn dida-btn-sm",
            text: `关联当前文档 (${state.activeFile.name || "未命名"})`,
            onClick: () => {
              form.linkFile = { path: state.activeFile.path, name: state.activeFile.name };
              renderForm();
            },
          }),
        ])
      );
    } else if (!form.linkFile?.path) {
      linkChildren.push(
        el("div", {
          style: { fontSize: "11.5px", color: "var(--dida-muted)" },
          text: "打开一篇已保存的本地文档后，可一键关联到此任务。",
        })
      );
    }

    const bodyNodes = [
      el("div", { class: "dida-form-group" }, [
        el("label", { class: "dida-form-label", text: "标题" }),
        titleInput,
      ]),
      el("div", { class: "dida-row" }, [
        el("div", { class: "dida-field dida-form-group" }, [
          el("label", { class: "dida-form-label", text: "清单" }),
          projectSelect,
        ]),
        el("div", { class: "dida-field dida-form-group" }, [
          el("label", { class: "dida-form-label", text: "优先级" }),
          el("div", { class: "dida-prio-group" }, prioBtns),
        ]),
      ]),
      el("label", { class: "dida-row", style: { cursor: "pointer", fontSize: "12px" } }, [
        allDayCheckbox,
        el("span", { text: "全天任务" }),
      ]),
      el("div", { class: "dida-row" }, [
        el("div", { class: "dida-field dida-form-group" }, [
          el("label", { class: "dida-form-label", text: "开始日期" }),
          el("input", {
            type: "date",
            class: "dida-input",
            value: form.startDate,
            onChange: (e) => { form.startDate = e.target.value; },
          }),
        ]),
        !form.isAllDay
          ? el("div", { class: "dida-field dida-form-group" }, [
              el("label", { class: "dida-form-label", text: "开始时间" }),
              el("input", {
                type: "time",
                class: "dida-input",
                value: form.startTime,
                onChange: (e) => { form.startTime = e.target.value; },
              }),
            ])
          : null,
      ]),
      el("div", { class: "dida-row" }, [
        el("div", { class: "dida-field dida-form-group" }, [
          el("label", { class: "dida-form-label", text: "截止日期" }),
          el("input", {
            type: "date",
            class: "dida-input",
            value: form.dueDate,
            onChange: (e) => { form.dueDate = e.target.value; },
          }),
        ]),
        !form.isAllDay
          ? el("div", { class: "dida-field dida-form-group" }, [
              el("label", { class: "dida-form-label", text: "截止时间" }),
              el("input", {
                type: "time",
                class: "dida-input",
                value: form.dueTime,
                onChange: (e) => { form.dueTime = e.target.value; },
              }),
            ])
          : null,
      ]),
      el("div", { class: "dida-form-group" }, [
        el("label", { class: "dida-form-label", text: "重复规则" }),
        repeatSelect,
      ]),
      el("div", { class: "dida-form-group" }, [
        el("label", { class: "dida-form-label", text: "标签（用逗号或空格分隔）" }),
        el("input", {
          type: "text",
          class: "dida-input",
          placeholder: "工作, 复盘",
          value: form.tagsText,
          onInput: (e) => { form.tagsText = e.target.value; },
        }),
        quickTagBar,
      ]),
      el("div", { class: "dida-form-group" }, [
        el("label", { class: "dida-form-label", text: "描述" }),
        el("textarea", {
          class: "dida-textarea",
          placeholder: "补充备注…",
          onInput: (e) => { form.content = e.target.value; },
        }, [form.content]),
      ]),
      el("div", { class: "dida-form-group" }, [
        el("label", { class: "dida-form-label", text: "关联本地文档" }),
        ...linkChildren,
      ]),
    ];

    const leftFooter = isEdit && task.status !== 2
      ? el("button", {
          type: "button",
          class: "dida-btn",
          text: "✓ 标记完成",
          onClick: async () => {
            closeModal();
            await doCompleteTask(task);
          },
        })
      : !isEdit
        ? el("button", {
            type: "button",
            class: "dida-btn dida-btn-sm",
            text: "从文档选区填充",
            title: "读取当前编辑器选中的文本作为标题和备注，并自动关联当前文档",
            onClick: async () => {
              try {
                const sel = await rpc("getSelection");
                const lines = String(sel?.markdown || "")
                  .split(/\r?\n/)
                  .map((line) => line.replace(/^\s*([-*+]|\d+\.)\s*(\[[ xX]\]\s*)?/, "").trim())
                  .filter(Boolean);
                if (!lines.length) {
                  showToast("当前文档没有选中文本", { error: true });
                  return;
                }
                form.title = lines[0];
                if (lines.length > 1) {
                  form.content = form.content ? `${form.content}\n${lines.slice(1).join("\n")}` : lines.slice(1).join("\n");
                }
                if (sel?.docInfo?.path) {
                  form.linkFile = {
                    path: sel.docInfo.path,
                    name: sel.docInfo.filename || sel.docInfo.path.split(/[\\/]/).pop(),
                  };
                }
                renderForm();
                showToast("已填充当前选中文本");
              } catch (err) {
                showToast(err.message || "读取选区失败", { error: true });
              }
            },
          })
        : el("span");

    const saveBtn = el("button", {
      type: "button",
      class: "dida-btn dida-btn-primary",
      text: isEdit ? "保存修改" : "创建任务",
      onClick: async () => {
        if (!form.title.trim()) {
          showToast("请输入任务标题", { error: true });
          return;
        }
        saveBtn.disabled = true;
        const tags = form.tagsText.split(/[,\s]+/).map((t) => t.replace(/^#+/, "").trim()).filter(Boolean);
        const startDateIso = form.startDate
          ? (form.isAllDay ? allDayIso(form.startDate) : toLocalIsoWithOffset(form.startDate, form.startTime))
          : "";
        const dueDateIso = form.dueDate
          ? (form.isAllDay ? allDayIso(form.dueDate) : toLocalIsoWithOffset(form.dueDate, form.dueTime))
          : "";

        const taskPayload = {
          title: form.title.trim(),
          projectId: form.projectId,
          priority: form.priority,
          isAllDay: form.isAllDay,
          startDate: startDateIso || undefined,
          dueDate: dueDateIso || undefined,
          repeatFlag: form.repeatFlag || "",
          tags,
          content: form.content,
        };

        try {
          if (isEdit) {
            const res = await rpc("updateTask", {
              taskId: task.id,
              changes: taskPayload,
              linkFile: form.linkFile,
            });
            applyCache(res.cache);
            if (res.taskFileLinks) state.taskFileLinks = res.taskFileLinks;
            showToast("任务已更新");
          } else {
            const res = await rpc("createTask", {
              task: taskPayload,
              linkFile: form.linkFile,
            });
            applyCache(res.cache);
            if (res.taskFileLinks) state.taskFileLinks = res.taskFileLinks;
            showToast("任务已创建");
          }
          closeModal();
          render();
        } catch (err) {
          saveBtn.disabled = false;
          showToast(err.message || "保存失败", { error: true });
        }
      },
    });

    showModal(isEdit ? "编辑任务" : "新建任务", bodyNodes, [
      leftFooter,
      el("div", { class: "dida-row" }, [
        el("button", { type: "button", class: "dida-btn", text: "取消", onClick: closeModal }),
        saveBtn,
      ]),
    ]);
  };

  renderForm();
}

function openWeeklyReportModal(weekYear, weekNo) {
  let currYear = weekYear;
  let currWeek = weekNo;
  let loading = true;
  let reportData = null;
  let errorMsg = "";

  const shiftWeek = (delta) => {
    const b = getIsoWeekBounds(currYear, currWeek);
    const shifted = addDays(b.start, delta * 7);
    const info = getIsoWeekInfo(shifted);
    currYear = info.weekYear;
    currWeek = info.weekNo;
    void load();
  };

  const renderModal = () => {
    const bounds = getIsoWeekBounds(currYear, currWeek);
    const label = `${currYear}W${pad2(currWeek)}`;

    const navBar = el("div", { class: "dida-subbar" }, [
      el("div", { class: "dida-nav-group" }, [
        el("button", { type: "button", class: "dida-icon-btn", icon: SVG_ICONS.prev, onClick: () => shiftWeek(-1) }),
        el("span", { class: "dida-date-title", text: `${label} (${bounds.startKey} ~ ${bounds.endKey})` }),
        el("button", { type: "button", class: "dida-icon-btn", icon: SVG_ICONS.next, onClick: () => shiftWeek(1) }),
      ]),
    ]);

    const bodyNodes = [navBar];
    if (loading) {
      bodyNodes.push(el("div", { class: "dida-empty", text: "正在拉取该周已完成任务…" }));
    } else if (errorMsg) {
      bodyNodes.push(el("div", { class: "dida-empty", style: { color: "var(--dida-danger)" }, text: errorMsg }));
    } else if (reportData) {
      bodyNodes.push(
        el("div", { style: { fontSize: "12px", color: "var(--dida-muted)" }, text: `共找到 ${reportData.tasks.length} 条已完成任务。若当前文档包含 <!-- dida:weekly-completed:start/end --> 标记块，将原地无损更新。` })
      );
      bodyNodes.push(el("div", { class: "dida-code-preview", text: reportData.markdown }));
    }

    const writeBtn = el("button", {
      type: "button",
      class: "dida-btn dida-btn-primary",
      text: "写入 / 更新当前文档",
      disabled: loading || !reportData,
      onClick: async () => {
        writeBtn.disabled = true;
        try {
          const res = await rpc("insertWeeklyReport", { weekYear: currYear, weekNo: currWeek });
          showToast(res.mode === "updated" ? `已原地更新周报区块（${res.count} 项）` : `已插入本周周报（${res.count} 项）`);
          closeModal();
        } catch (err) {
          writeBtn.disabled = false;
          showToast(err.message || "写入失败", { error: true });
        }
      },
    });

    const copyBtn = el("button", {
      type: "button",
      class: "dida-btn",
      text: "复制 Markdown",
      disabled: loading || !reportData,
      onClick: async () => {
        try {
          await rpc("copyMarkdown", { markdown: reportData.markdown, toast: "已复制周报 Markdown" });
          showToast("已复制周报 Markdown");
        } catch (err) {
          showToast(err.message || "复制失败", { error: true });
        }
      },
    });

    showModal("ISO 周报归档", bodyNodes, [
      copyBtn,
      el("div", { class: "dida-row" }, [
        el("button", { type: "button", class: "dida-btn", text: "关闭", onClick: closeModal }),
        writeBtn,
      ]),
    ]);
  };

  const load = async () => {
    loading = true;
    errorMsg = "";
    renderModal();
    try {
      reportData = await rpc("fetchWeeklyReport", { weekYear: currYear, weekNo: currWeek });
    } catch (err) {
      errorMsg = err.message || "拉取失败";
    } finally {
      loading = false;
      renderModal();
    }
  };

  void load();
}

function openSaveCustomViewModal() {
  let name = "";
  const input = el("input", {
    class: "dida-input",
    type: "text",
    placeholder: "例如：本周高优工作",
    onInput: (e) => { name = e.target.value; },
  });
  showModal(
    "保存为自定义视图",
    [
      el("div", { class: "dida-form-group" }, [
        el("label", { class: "dida-form-label", text: "视图名称（将置顶显示在顶部切换栏）" }),
        input,
      ]),
    ],
    [
      el("span"),
      el("div", { class: "dida-row" }, [
        el("button", { type: "button", class: "dida-btn", text: "取消", onClick: closeModal }),
        el("button", {
          type: "button",
          class: "dida-btn dida-btn-primary",
          text: "保存并置顶",
          onClick: async () => {
            const clean = name.trim();
            if (!clean) {
              showToast("请输入视图名称", { error: true });
              return;
            }
            const s = state.summary;
            const entry = {
              id: `cv-${Date.now().toString(36)}`,
              name: clean,
              filters: {
                preset: s.preset,
                startDate: s.startDate,
                endDate: s.endDate,
                projectIds: [...(s.projectIds.length ? s.projectIds : state.selectedProjectIds)],
                tags: [...s.tags],
                priorities: [...s.priorities],
                status: s.status,
                groupBy: s.groupBy,
                query: s.query,
              },
            };
            state.customViews = [...state.customViews, entry];
            await rpc("saveCustomViews", { customViews: state.customViews });
            state.activeView = `custom:${entry.id}`;
            closeModal();
            showToast(`已置顶自定义视图：${clean}`);
            render();
          },
        }),
      ]),
    ]
  );
  setTimeout(() => input.focus(), 20);
}

// ---------- Onboarding Card ----------
function renderOnboarding() {
  const regionName = state.settings.region === "ticktick" ? "TickTick (ticktick.com)" : "滴答清单 (dida365.com)";
  const tokenUrl = TOKEN_PAGE_URLS[state.settings.region] || TOKEN_PAGE_URLS.dida365;
  let tokenValue = "";

  const input = el("input", {
    class: "dida-input",
    type: "password",
    placeholder: "粘贴 dp_ 开头的 API Token…",
    onInput: (e) => { tokenValue = e.target.value; },
  });

  const connectBtn = el("button", {
    type: "button",
    class: "dida-btn dida-btn-primary",
    text: "保存并连接滴答清单",
    onClick: async () => {
      if (!tokenValue.trim()) {
        showToast("请粘贴 API Token", { error: true });
        return;
      }
      connectBtn.disabled = true;
      connectBtn.textContent = "正在验证并同步…";
      try {
        const res = await rpc("saveToken", { token: tokenValue.trim() });
        state.hasToken = true;
        applyCache(res.cache);
        showToast(`连接成功，已同步 ${state.tasks.length} 条任务`);
        render();
      } catch (err) {
        connectBtn.disabled = false;
        connectBtn.textContent = "保存并连接滴答清单";
        showToast(err.message || "连接失败", { error: true });
      }
    },
  });

  return el("div", { class: "dida-body" }, [
    el("div", { class: "dida-onboarding" }, [
      el("h2", { text: "连接滴答清单 / TickTick" }),
      el("p", { text: `当前区域：${regionName}（可在 Typora「设置 ▸ 扩展 ▸ Dida Calendar」切换中国区或国际版）。` }),
      el("ol", {}, [
        el("li", { text: `打开网页版「账户与安全 → API Token」(${tokenUrl})` }),
        el("li", { text: "生成一个以 dp_ 开头的 API Token" }),
        el("li", { text: "粘贴到下方输入框，令牌将安全存入系统钥匙串（不写入明文配置）" }),
      ]),
      input,
      connectBtn,
    ]),
  ]);
}

// ---------- Root Render ----------
function render() {
  appEl.classList.toggle("is-fullsize", state.fullsize);

  if (!state.ready) {
    appEl.replaceChildren(el("div", { class: "dida-loading-screen", text: "正在加载滴答日历…" }));
    return;
  }

  if (!state.hasToken) {
    appEl.replaceChildren(renderOnboarding());
    return;
  }

  const children = [renderHeader()];

  if (!state.fullsize) {
    children.push(
      el("div", { class: "dida-fullsize-hint" }, [
        el("span", { text: "侧栏模式：日 / 清单 / 汇总" }),
        el("span", { text: "点底部 ⤢ 全屏解锁 周 / 月视图" }),
      ])
    );
  }

  if (state.activeView === "day") {
    children.push(renderDayView());
  } else if (state.activeView === "week" && state.fullsize) {
    children.push(renderWeekView());
  } else if (state.activeView === "month" && state.fullsize) {
    children.push(renderMonthView());
  } else if (state.activeView === "list") {
    children.push(renderListView());
  } else {
    children.push(renderSummaryView());
  }

  appEl.replaceChildren(...children);
}

// ---------- Typora 2.0 Native Toolbar & Lifecycle ----------
let toolbarInitialized = false;

function setupTyporaToolbar() {
  if (toolbarInitialized || !view?.capabilities?.toolbar) return;
  try {
    view.Toolbar({
      label: "滴答日历工具栏",
      buttons: [
        view.Button({
          id: "dida-fullsize",
          role: "fullsize",
          tooltip: "全屏展开周 / 月视图",
          icon: SVG_ICONS.expand,
          activeIcon: SVG_ICONS.shrink,
        }),
        view.Button({
          id: "dida-from-selection",
          tooltip: "从文档选中文本创建任务",
          icon: SVG_ICONS.selection,
          onClick: () => {
            if (state.hasToken) void openTaskFromSelection();
          },
        }),
        view.Button({
          id: "dida-quick-add",
          tooltip: "新建滴答任务",
          icon: SVG_ICONS.plus,
          onClick: () => {
            if (state.hasToken) openTaskModal(null, { defaultDate: state.selectedDate });
          },
        }),
        view.Button({
          id: "dida-quick-sync",
          tooltip: "同步滴答任务",
          icon: SVG_ICONS.refresh,
          onClick: () => {
            if (state.hasToken) void doSync();
          },
        }),
      ],
    });
    toolbarInitialized = true;
  } catch (err) {
    view.log?.("Toolbar init skipped:", err?.message || err);
  }
}

async function refreshFromSharedStorageIfChanged() {
  if (!view || !state.ready) return;
  try {
    const version = Number((await view.storage.get(STORAGE_KEYS.stateVersion)) || 0);
    if (version && version !== state.lastStateVersion) {
      state.lastStateVersion = version;
      const [hasToken, cache, links, settings] = await Promise.all([
        view.storage.get("auth:hasToken"),
        view.storage.get("cache:snapshot"),
        view.storage.get(STORAGE_KEYS.taskFileLinks),
        view.settings?.().catch(() => null),
      ]);
      const hadToken = state.hasToken;
      if (typeof hasToken === "boolean") state.hasToken = hasToken;
      if (cache) applyCache(cache);
      if (links && typeof links === "object") state.taskFileLinks = links;
      if (settings && typeof settings === "object") {
        state.settings = { ...state.settings, ...settings };
      }
      render();
      if (!hadToken && state.hasToken && state.syncedAt === 0) {
        void doSync();
      }
    }
  } catch {
    // ignore transient poll failures
  }
}

async function bootstrap() {
  // Typora populates view.capabilities after the parent "connect" MessagePort handshake;
  // retry toolbar registration once connected and on theme events.
  setupTyporaToolbar();
  view?.onTheme?.(() => setupTyporaToolbar());

  view?.onActiveFile?.((info) => {
    state.activeFile = info || null;
  });

  view?.onFullsize?.((payload) => {
    const next = Boolean(payload?.fullsize);
    if (next === state.fullsize) return;
    state.fullsize = next;
    if (next) {
      // Entering fullsize: jump straight to user's preferred week/month calendar view
      if (state.activeView !== "week" && state.activeView !== "month") {
        state.activeView = state.lastFullsizeView || "month";
      }
    } else {
      // Exiting fullsize: narrow sidebar only shows Day / List / Summary (+ custom views)
      if (state.activeView === "week" || state.activeView === "month") {
        state.activeView = state.lastNarrowView || "day";
      }
    }
    render();
  });

  try {
    const data = await rpc("init");
    // By now the "connect" handshake has definitely completed, so view.capabilities.toolbar is ready
    setupTyporaToolbar();
    state.hasToken = Boolean(data.hasToken);
    if (data.settings) state.settings = { ...state.settings, ...data.settings };
    applyCache(data.cache);
    state.taskFileLinks = data.taskFileLinks || {};
    state.customViews = Array.isArray(data.customViews) ? data.customViews : [];
    state.lastStateVersion = Number((await view.storage.get(STORAGE_KEYS.stateVersion)) || 0);
  } catch (err) {
    setupTyporaToolbar();
    showToast(`初始化失败：${err.message}`, { error: true, duration: 4000 });
  } finally {
    state.ready = true;
    render();
  }

  window.addEventListener("focus", () => void refreshFromSharedStorageIfChanged());
  setInterval(() => {
    if (!document.hidden) void refreshFromSharedStorageIfChanged();
  }, 2500);
}

void bootstrap();
