import {
  INBOX_PROJECT_ID,
  STORAGE_KEYS,
} from "./lib/constants.js";
import {
  allDayIso,
  getIsoWeekInfo,
  toLocalIsoWithOffset,
  todayKey,
} from "./lib/date-utils.js";
import {
  createApiClient,
  fetchCompletedTasksForIsoWeek,
  fetchCompletedTasksForRange,
  getApiToken,
  getTaskFileLinks,
  readCache,
  resolveProjectId,
  setApiToken,
  setTaskFileLink,
  syncAllTasks,
} from "./lib/store.js";
import {
  filterTasks,
  renderTodayTasksMarkdown,
  renderWeeklyCompletedBody,
  updateWeeklyReportBlock,
} from "./lib/task-utils.js";

const handledRpcIds = new Set();

function recordHandledRpcId(id) {
  handledRpcIds.add(id);
  if (handledRpcIds.size > 200) {
    const oldest = handledRpcIds.values().next().value;
    handledRpcIds.delete(oldest);
  }
}

function getPublicSettings() {
  const all = typora.settings.get() || {};
  return {
    region: all.region === "ticktick" ? "ticktick" : "dida365",
    autoSyncMinutes: Number(all.autoSyncMinutes ?? 15),
    weekStart: all.weekStart === "sunday" ? "sunday" : "monday",
    showLunar: all.showLunar !== false,
    weeklyReportHeading: typeof all.weeklyReportHeading === "string"
      ? all.weeklyReportHeading
      : "## 本周完成任务",
  };
}

async function ensureCache({ forceSync = false } = {}) {
  const cache = await readCache(typora);
  if (!forceSync && cache.syncedAt > 0) {
    return cache;
  }
  const token = await getApiToken(typora);
  if (!token) return cache;
  return syncAllTasks(typora);
}

async function insertOrUpdateWeeklyReportInActiveDoc(weekYear, weekNo) {
  const report = await fetchCompletedTasksForIsoWeek(typora, weekYear, weekNo);
  const block = renderWeeklyCompletedBody(report.tasks, {
    weekYear: report.weekYear,
    weekNo: report.weekNo,
  });

  let currentMarkdown = "";
  try {
    currentMarkdown = String((await typora.editor.getMarkdown()) ?? "");
  } catch {
    throw new Error("请先打开一篇可编辑的 Markdown 文档再插入周报。");
  }

  const check = updateWeeklyReportBlock(currentMarkdown, block);
  if (check.error) {
    throw new Error(check.error);
  }
  if (check.updated) {
    await typora.editor.replaceDocument(check.markdown);
    return { mode: "updated", count: report.tasks.length, report };
  }

  const heading = (getPublicSettings().weeklyReportHeading || "").trim();
  const toInsert = heading ? `${heading}\n\n${block}\n` : `${block}\n`;
  await typora.editor.insertMarkdown(toInsert);
  return { mode: "inserted", count: report.tasks.length, report };
}

async function handleRpc(req) {
  const { action, payload = {} } = req;

  switch (action) {
    case "init": {
      const token = await getApiToken(typora);
      const hasToken = Boolean(token);
      await typora.storage.set("auth:hasToken", hasToken);
      let cache = await readCache(typora);
      if (hasToken && cache.syncedAt === 0) {
        try {
          cache = await syncAllTasks(typora);
        } catch (err) {
          cache = { ...cache, lastError: err?.message || String(err) };
        }
      }
      const [taskFileLinks, customViews, uiPrefs] = await Promise.all([
        getTaskFileLinks(typora),
        typora.storage.get(STORAGE_KEYS.customViews),
        typora.storage.get(STORAGE_KEYS.uiPrefs),
      ]);
      return {
        hasToken,
        settings: getPublicSettings(),
        cache,
        taskFileLinks,
        customViews: Array.isArray(customViews) ? customViews : [],
        uiPrefs: uiPrefs && typeof uiPrefs === "object" ? uiPrefs : {},
      };
    }

    case "saveToken": {
      const token = String(payload.token || "").trim();
      if (!token) throw new Error("请输入有效的滴答 API Token（以 dp_ 开头）。");
      await setApiToken(typora, token);
      const cache = await syncAllTasks(typora);
      return { hasToken: true, cache };
    }

    case "clearToken": {
      await setApiToken(typora, "");
      return { hasToken: false };
    }

    case "sync": {
      const cache = await syncAllTasks(typora);
      return { cache, settings: getPublicSettings() };
    }

    case "createTask": {
      const client = await createApiClient(typora);
      const created = await client.createTask(payload.task || {});
      if (created?.id && payload.linkFile?.path) {
        await setTaskFileLink(typora, created.id, payload.linkFile);
      }
      const cache = await syncAllTasks(typora);
      const taskFileLinks = await getTaskFileLinks(typora);
      return { task: created, cache, taskFileLinks };
    }

    case "updateTask": {
      const client = await createApiClient(typora);
      const updated = await client.updateTask(payload.taskId, payload.changes || {});
      if (payload.linkFile !== undefined) {
        await setTaskFileLink(typora, payload.taskId, payload.linkFile);
      }
      const cache = await syncAllTasks(typora);
      const taskFileLinks = await getTaskFileLinks(typora);
      return { task: updated, cache, taskFileLinks };
    }

    case "completeTask": {
      const client = await createApiClient(typora);
      await client.completeTask(payload.projectId || INBOX_PROJECT_ID, payload.taskId);
      const cache = await syncAllTasks(typora);
      return { cache };
    }

    case "fetchCompleted": {
      const tasks = await fetchCompletedTasksForRange(typora, {
        startDate: payload.startDate,
        endDate: payload.endDate,
        projectIds: payload.projectIds || [],
      });
      return { tasks };
    }

    case "fetchWeeklyReport": {
      const report = await fetchCompletedTasksForIsoWeek(typora, payload.weekYear, payload.weekNo);
      const markdown = renderWeeklyCompletedBody(report.tasks, {
        weekYear: report.weekYear,
        weekNo: report.weekNo,
      });
      return { ...report, markdown };
    }

    case "insertWeeklyReport": {
      const result = await insertOrUpdateWeeklyReportInActiveDoc(payload.weekYear, payload.weekNo);
      const msg = result.mode === "updated"
        ? typora.l10n.t("weekly.updated", result.count)
        : typora.l10n.t("weekly.inserted", result.count);
      await typora.ui.toast(msg);
      return result;
    }

    case "copyMarkdown": {
      await typora.clipboard.writeText(String(payload.markdown || ""));
      await typora.ui.toast(payload.toast || "已复制到剪贴板");
      return { copied: true };
    }

    case "insertMarkdown": {
      await typora.editor.insertMarkdown(String(payload.markdown || ""));
      await typora.ui.toast(payload.toast || "已插入到当前文档");
      return { inserted: true };
    }

    case "getSelection": {
      const sel = await typora.editor.getSelection();
      let docInfo = null;
      try {
        docInfo = await typora.document.info();
      } catch {
        docInfo = null;
      }
      return {
        markdown: String(sel?.markdown || ""),
        docInfo,
      };
    }

    case "linkTaskFile": {
      const taskFileLinks = await setTaskFileLink(typora, payload.taskId, payload.fileInfo || null);
      return { taskFileLinks };
    }

    case "saveCustomViews": {
      const list = Array.isArray(payload.customViews) ? payload.customViews : [];
      await typora.storage.set(STORAGE_KEYS.customViews, list);
      return { customViews: list };
    }

    case "saveUiPrefs": {
      const next = payload.uiPrefs && typeof payload.uiPrefs === "object" ? payload.uiPrefs : {};
      await typora.storage.set(STORAGE_KEYS.uiPrefs, next);
      return { uiPrefs: next };
    }

    default:
      throw new Error(`未知操作：${action}`);
  }
}

async function processRpcMessage(req) {
  if (!req || !req.id || handledRpcIds.has(req.id)) return;
  recordHandledRpcId(req.id);

  try {
    const data = await handleRpc(req);
    await typora.storage.set(STORAGE_KEYS.rpcRes, {
      id: req.id,
      ok: true,
      data,
    });
  } catch (err) {
    await typora.storage.set(STORAGE_KEYS.rpcRes, {
      id: req.id,
      ok: false,
      error: err?.message || String(err),
    });
  }
}

function registerCommands(ctx) {
  ctx.subscriptions.push(
    // Invoked by Typora Settings ▸ Extensions when saving format: "secret" fields
    typora.commands.register("dida.saveSecrets", async (values) => {
      if (values && Object.prototype.hasOwnProperty.call(values, "apiToken")) {
        const has = await setApiToken(typora, values.apiToken);
        try {
          await typora.ui.toast(typora.l10n.t(has ? "token.saved" : "token.cleared"));
        } catch {
          // Settings temporary worker has no UI window; ignore toast error
        }
      }
    }),

    typora.commands.register("dida.setToken", async () => {
      const value = await typora.ui.input({
        title: "配置滴答清单 API Token",
        prompt: "粘贴在网页版「账户与安全 → API Token」生成的 dp_ 令牌（留空可清除）",
        placeholder: "dp_...",
        password: true,
      });
      if (value === null || value === undefined) return;
      const has = await setApiToken(typora, value);
      if (!has) {
        await typora.ui.toast(typora.l10n.t("token.cleared"));
        return;
      }
      try {
        const cache = await syncAllTasks(typora);
        await typora.ui.toast(`Token 已保存，${typora.l10n.t("sync.done", cache.tasks.length)}`);
      } catch (err) {
        await typora.ui.toast(typora.l10n.t("sync.failed", err?.message || err));
      }
    }),

    typora.commands.register("dida.sync", async () => {
      try {
        const cache = await syncAllTasks(typora);
        await typora.ui.toast(typora.l10n.t("sync.done", cache.tasks.length));
      } catch (err) {
        await typora.ui.toast(typora.l10n.t("sync.failed", err?.message || err));
      }
    }),

    typora.commands.register("dida.addTask", async () => {
      const title = await typora.ui.input({
        title: "新建滴答任务",
        prompt: "输入任务标题",
        placeholder: "例如：整理本周复盘文档",
      });
      if (!title || !String(title).trim()) return;

      const cache = await readCache(typora);
      let projectId = INBOX_PROJECT_ID;
      if (cache.projects?.length > 1) {
        const picked = await typora.ui.quickPick(
          cache.projects.map((p) => ({ label: p.name, detail: p.id === INBOX_PROJECT_ID ? "默认" : "", value: p.id })),
          { placeholder: "选择目标清单（Esc 默认加入收集箱）" }
        );
        if (picked?.value) {
          projectId = picked.value;
        } else if (typeof picked === "string") {
          projectId = picked;
        }
      }

      try {
        const client = await createApiClient(typora);
        const created = await client.createTask({
          title: String(title).trim(),
          projectId,
          startDate: allDayIso(todayKey()),
          isAllDay: true,
          priority: 0,
        });
        await syncAllTasks(typora);
        await typora.ui.toast(typora.l10n.t("task.created", created?.title || title));
      } catch (err) {
        await typora.ui.toast(`创建任务失败：${err?.message || err}`);
      }
    }),

    typora.commands.register("dida.addTaskFromSelection", async () => {
      const sel = await typora.editor.getSelection();
      const rawText = String(sel?.markdown || "").trim();
      const lines = rawText
        .split(/\r?\n/)
        .map((line) => line.replace(/^\s*([-*+]|\d+\.)\s*(\[[ xX]\]\s*)?/, "").trim())
        .filter(Boolean);

      const defaultTitle = lines[0] || "";
      const title = await typora.ui.input({
        title: "从选中文本创建滴答任务",
        prompt: "确认或修改任务标题",
        value: defaultTitle,
        placeholder: "输入任务标题",
      });
      if (!title || !String(title).trim()) return;

      const cache = await readCache(typora);
      let projectId = cache.projects?.[0]?.id || INBOX_PROJECT_ID;
      if (cache.projects?.length > 1) {
        const picked = await typora.ui.quickPick(
          cache.projects.map((p, idx) => ({
            label: p.name,
            detail: idx === 0 ? "默认" : "",
            value: p.id,
          })),
          { placeholder: "选择目标清单（按 Esc 默认加入收集箱）" }
        );
        if (picked?.value) {
          projectId = picked.value;
        } else if (typeof picked === "string") {
          projectId = picked;
        }
      }

      let docInfo = null;
      try {
        docInfo = await typora.document.info();
      } catch {
        docInfo = null;
      }

      const descParts = [];
      if (lines.length > 1) {
        descParts.push(lines.slice(1).join("\n"));
      }
      if (docInfo?.filename || docInfo?.path) {
        descParts.push(`来源文档：${docInfo.filename || docInfo.path}`);
      }

      try {
        const client = await createApiClient(typora);
        const created = await client.createTask({
          title: String(title).trim(),
          content: descParts.join("\n\n"),
          projectId,
          startDate: allDayIso(todayKey()),
          isAllDay: true,
          priority: 0,
        });
        if (created?.id && docInfo?.path) {
          await setTaskFileLink(typora, created.id, {
            path: docInfo.path,
            name: docInfo.filename || docInfo.path.split(/[\\/]/).pop(),
          });
        }
        await syncAllTasks(typora);
        await typora.ui.toast(typora.l10n.t("task.created", created?.title || title));
      } catch (err) {
        await typora.ui.toast(`创建任务失败：${err?.message || err}`);
      }
    }),

    typora.commands.register("dida.insertTodayTasks", async () => {
      try {
        const cache = await ensureCache();
        const md = renderTodayTasksMarkdown(cache.tasks || [], todayKey());
        await typora.editor.insertMarkdown(`${md}\n`);
        await typora.ui.toast("已插入今日滴答待办");
      } catch (err) {
        await typora.ui.toast(`插入失败：${err?.message || err}`);
      }
    }),

    typora.commands.register("dida.insertWeeklyReport", async (weekYear, weekNo) => {
      try {
        const res = await insertOrUpdateWeeklyReportInActiveDoc(weekYear, weekNo);
        const msg = res.mode === "updated"
          ? typora.l10n.t("weekly.updated", res.count)
          : typora.l10n.t("weekly.inserted", res.count);
        await typora.ui.toast(msg);
      } catch (err) {
        await typora.ui.toast(`周报插入失败：${err?.message || err}`);
      }
    })
  );
}

function registerAiTools(ctx) {
  ctx.subscriptions.push(
    typora.ai.registerTool("dida_list_tasks", async (args = {}) => {
      const status = args.status || "open";
      const cache = await ensureCache();
      let pool = [];

      if (status === "open" || status === "all") {
        pool.push(...(cache.tasks || []));
      }
      if (status === "completed" || status === "all") {
        const startDate = args.startDate || todayKey();
        const endDate = args.endDate || startDate;
        const completed = await fetchCompletedTasksForRange(typora, { startDate, endDate });
        const seen = new Set(pool.map((t) => t.id));
        for (const c of completed) {
          if (!seen.has(c.id)) pool.push(c);
        }
      }

      let projectIds = [];
      if (args.project) {
        const resolved = resolveProjectId(cache, args.project);
        if (resolved) projectIds = [resolved];
      }

      const filtered = filterTasks(pool, {
        status,
        startDate: args.startDate || "",
        endDate: args.endDate || "",
        projectIds,
        query: args.query || "",
      });

      return JSON.stringify({
        total: filtered.length,
        tasks: filtered.slice(0, 100).map((t) => ({
          id: t.id,
          title: t.title,
          project: t.projectName,
          status: t.status === 2 ? "completed" : "open",
          priority: t.priority,
          isAllDay: t.isAllDay,
          startDate: t.startDate,
          dueDate: t.dueDate,
          completedTime: t.completedTime,
          tags: t.tags,
          content: t.content,
        })),
      });
    }),

    typora.ai.registerTool("dida_weekly_completed", async (args = {}) => {
      const info = args.weekYear && args.weekNo
        ? { weekYear: Number(args.weekYear), weekNo: Number(args.weekNo) }
        : getIsoWeekInfo(todayKey());
      const report = await fetchCompletedTasksForIsoWeek(typora, info.weekYear, info.weekNo);
      const markdown = renderWeeklyCompletedBody(report.tasks, {
        weekYear: report.weekYear,
        weekNo: report.weekNo,
      });
      return JSON.stringify({
        week: `${report.weekYear}W${String(report.weekNo).padStart(2, "0")}`,
        startDate: report.startKey,
        endDate: report.endKey,
        count: report.tasks.length,
        markdown,
        tasks: report.tasks.map((t) => ({
          title: t.title,
          project: t.projectName,
          completedTime: t.completedTime,
          tags: t.tags,
        })),
      });
    }),

    typora.ai.registerTool("dida_create_task", async (args = {}) => {
      const title = String(args.title || "").trim();
      if (!title) throw new Error("title is required.");
      const cache = await ensureCache();
      const projectId = args.project ? resolveProjectId(cache, args.project) : INBOX_PROJECT_ID;
      const client = await createApiClient(typora);

      const hasTime = (s) => typeof s === "string" && /\d{2}:\d{2}/.test(s);
      const inferredAllDay = args.isAllDay !== undefined
        ? Boolean(args.isAllDay)
        : !(hasTime(args.startDate) || hasTime(args.dueDate));

      const formatArgDate = (s) => {
        if (!s) return undefined;
        if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
          return inferredAllDay ? allDayIso(s) : toLocalIsoWithOffset(s, "09:00");
        }
        return s;
      };

      const created = await client.createTask({
        title,
        content: args.content || "",
        projectId,
        startDate: formatArgDate(args.startDate),
        dueDate: formatArgDate(args.dueDate),
        isAllDay: inferredAllDay,
        priority: Number(args.priority) || 0,
        tags: Array.isArray(args.tags) ? args.tags : [],
      });

      await syncAllTasks(typora);
      return JSON.stringify({
        created: true,
        id: created?.id || "",
        title: created?.title || title,
        projectId,
      });
    })
  );
}

export async function activate(ctx) {
  registerCommands(ctx);
  registerAiTools(ctx);

  // Receive RPC messages sent directly from the L1 Detail View via view.postMessage()
  // (Typora 2.0 delivers them to the Worker as { t: "event", type: "panel.message", payload: { panelId, message } })
  const onWorkerMessage = (event) => {
    const data = event?.data;
    if (!data || data.t !== "event" || data.type !== "panel.message") return;
    const msg = data.payload?.message;
    if (msg && msg.type === "dida:rpc") {
      void processRpcMessage(msg);
    }
  };
  self.addEventListener("message", onWorkerMessage);

  ctx.subscriptions.push(
    () => self.removeEventListener("message", onWorkerMessage),
    typora.settings.onDidChange(() => {
      void typora.storage.set(STORAGE_KEYS.stateVersion, Date.now());
    })
  );
}

export function deactivate() {}
