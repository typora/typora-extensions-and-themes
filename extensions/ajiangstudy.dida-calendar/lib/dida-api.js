import { API_BASES, DEFAULT_PROJECT_COLOR, INBOX_PROJECT_ID } from "./constants.js";
import { allDayIso, getLocalTimeZone, toLocalIsoWithOffset } from "./date-utils.js";

export class DidaApiError extends Error {
  constructor(message, status = 0, body = "") {
    super(message);
    this.name = "DidaApiError";
    this.status = status;
    this.body = body;
  }
}

function normalizeTags(tags) {
  if (!Array.isArray(tags)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of tags) {
    const t = String(raw ?? "").trim().replace(/^#+/, "");
    if (t && !seen.has(t)) {
      seen.add(t);
      out.push(t);
    }
  }
  return out;
}

export function isNoteProject(project) {
  if (!project) return false;
  const kind = String(project.kind ?? "").toUpperCase();
  const viewMode = String(project.viewMode ?? "").toLowerCase();
  return kind === "NOTE" || viewMode === "note";
}

export function isNoteTask(task) {
  return String(task?.kind ?? "").toUpperCase() === "NOTE";
}

export function compactTask(task, projectMap = new Map()) {
  const projectId = String(task?.projectId || INBOX_PROJECT_ID);
  const project = projectMap.get(projectId);
  return {
    id: String(task?.id ?? ""),
    projectId,
    projectName: project?.name || (projectId === INBOX_PROJECT_ID ? "收集箱" : "未分组"),
    projectColor: project?.color || DEFAULT_PROJECT_COLOR,
    title: String(task?.title ?? "").trim(),
    content: String(task?.content ?? task?.desc ?? ""),
    desc: String(task?.desc ?? task?.content ?? ""),
    status: Number(task?.status ?? 0),
    priority: Number(task?.priority ?? 0),
    isAllDay: Boolean(task?.isAllDay),
    startDate: task?.startDate || "",
    dueDate: task?.dueDate || "",
    completedTime: task?.completedTime || "",
    timeZone: task?.timeZone || "",
    repeatFlag: task?.repeatFlag || "",
    tags: normalizeTags(task?.tags),
    sortOrder: Number(task?.sortOrder ?? 0),
    kind: task?.kind || "TEXT",
  };
}

export function buildTaskPayload(input, { isUpdate = false } = {}) {
  const payload = {};
  if (isUpdate) {
    payload.id = String(input.id);
  }
  if (input.projectId) {
    payload.projectId = String(input.projectId);
  }
  if (input.title !== undefined) {
    payload.title = String(input.title).trim();
  }
  if (input.priority !== undefined) {
    payload.priority = Number(input.priority) || 0;
  }
  if (input.content !== undefined || input.desc !== undefined) {
    const text = String(input.content ?? input.desc ?? "");
    payload.content = text;
    payload.desc = text;
  }
  if (input.tags !== undefined) {
    payload.tags = normalizeTags(input.tags);
  }
  if (input.repeatFlag !== undefined) {
    payload.repeatFlag = String(input.repeatFlag || "").trim();
  }

  const isAllDay = input.isAllDay !== undefined ? Boolean(input.isAllDay) : true;
  const formatDateValue = (val, allDay) => {
    if (!val) return "";
    const str = String(val).trim();
    if (!str) return "";
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
      return allDay ? allDayIso(str) : toLocalIsoWithOffset(str, "09:00");
    }
    const dtMatch = /^(\d{4}-\d{2}-\d{2})[T ](\d{1,2}:\d{2})$/.exec(str);
    if (dtMatch) {
      return allDay ? allDayIso(dtMatch[1]) : toLocalIsoWithOffset(dtMatch[1], dtMatch[2]);
    }
    return str;
  };

  if (input.startDate !== undefined) {
    payload.startDate = formatDateValue(input.startDate, isAllDay);
  }
  if (input.dueDate !== undefined) {
    payload.dueDate = formatDateValue(input.dueDate, isAllDay);
  }

  if (payload.startDate || payload.dueDate) {
    payload.isAllDay = isAllDay;
    payload.timeZone = input.timeZone || getLocalTimeZone();
  } else if (input.isAllDay !== undefined) {
    payload.isAllDay = isAllDay;
  }

  return payload;
}

export class DidaApiClient {
  constructor({ region = "dida365", token = "", fetcher = globalThis.fetch } = {}) {
    this.region = region === "ticktick" ? "ticktick" : "dida365";
    this.token = String(token || "").trim();
    this.fetcher = fetcher;
  }

  get baseUrl() {
    return API_BASES[this.region] || API_BASES.dida365;
  }

  async request(path, { method = "GET", body = undefined, timeoutMs = 20000 } = {}) {
    if (!this.token) {
      throw new DidaApiError("未配置滴答 API Token，请先在设置或面板中粘贴 dp_ Token。", 401);
    }
    const url = `${this.baseUrl}${path}`;
    const headers = {
      Authorization: `Bearer ${this.token}`,
      "Content-Type": "application/json",
    };
    const init = {
      method,
      headers,
      timeoutMs,
    };
    if (body !== undefined) {
      init.body = JSON.stringify(body);
    }

    const res = await this.fetcher(url, init);
    const text = await res.text();
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        throw new DidaApiError("滴答 API Token 无效或已过期，请检查区域设置并重新生成 Token。", res.status, text);
      }
      throw new DidaApiError(`滴答 API 请求失败 (HTTP ${res.status}): ${text || res.statusText}`, res.status, text);
    }
    if (!text || !text.trim()) {
      return null;
    }
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }

  async getProjects() {
    const raw = await this.request("/project");
    if (!Array.isArray(raw)) return [];
    return raw.map((p) => ({
      id: String(p.id),
      name: String(p.name || "未命名清单"),
      color: p.color || DEFAULT_PROJECT_COLOR,
      kind: p.kind || "TASK",
      viewMode: p.viewMode || "list",
      closed: Boolean(p.closed),
      sortOrder: Number(p.sortOrder ?? 0),
    }));
  }

  async getProjectData(projectId) {
    return this.request(`/project/${encodeURIComponent(projectId)}/data`);
  }

  /**
   * Loads all non-NOTE projects and open tasks in batches of 6.
   */
  async loadAllTasks() {
    const allProjects = await this.getProjects();
    const taskProjects = allProjects.filter((p) => !isNoteProject(p));
    const activeProjects = taskProjects.filter((p) => !p.closed);

    const projectMap = new Map();
    for (const p of taskProjects) {
      projectMap.set(p.id, p);
    }
    if (!projectMap.has(INBOX_PROJECT_ID)) {
      projectMap.set(INBOX_PROJECT_ID, {
        id: INBOX_PROJECT_ID,
        name: "收集箱",
        color: "#64748b",
        kind: "TASK",
        viewMode: "list",
        closed: false,
        sortOrder: -999999,
      });
    }

    const targets = [INBOX_PROJECT_ID, ...activeProjects.map((p) => p.id)];
    const uniqueTargets = [...new Set(targets)];
    const tasks = [];
    const seenTaskIds = new Set();

    const batchSize = 6;
    let resolvedInboxId = INBOX_PROJECT_ID;
    for (let i = 0; i < uniqueTargets.length; i += batchSize) {
      const slice = uniqueTargets.slice(i, i + batchSize);
      const settled = await Promise.allSettled(slice.map((pid) => this.getProjectData(pid)));
      for (let j = 0; j < settled.length; j++) {
        const item = settled[j];
        const targetId = slice[j];
        if (item.status !== "fulfilled" || !item.value) continue;
        // Dida365 returns real inbox project id like "inbox123456" inside project/inbox/data
        if (targetId === INBOX_PROJECT_ID && item.value.project?.id) {
          resolvedInboxId = String(item.value.project.id);
          projectMap.set(resolvedInboxId, {
            id: resolvedInboxId,
            name: "收集箱",
            color: "#64748b",
            kind: "TASK",
            viewMode: "list",
            closed: false,
            sortOrder: -999999,
          });
        }
        const list = Array.isArray(item.value.tasks) ? item.value.tasks : [];
        for (const rawTask of list) {
          if (!rawTask || !rawTask.id || isNoteTask(rawTask)) continue;
          const id = String(rawTask.id);
          if (seenTaskIds.has(id)) continue;
          seenTaskIds.add(id);
          if (targetId === INBOX_PROJECT_ID && rawTask.projectId && !projectMap.has(String(rawTask.projectId))) {
            resolvedInboxId = String(rawTask.projectId);
            projectMap.set(resolvedInboxId, {
              id: resolvedInboxId,
              name: "收集箱",
              color: "#64748b",
              kind: "TASK",
              viewMode: "list",
              closed: false,
              sortOrder: -999999,
            });
          }
          tasks.push(compactTask(rawTask, projectMap));
        }
      }
    }

    const inboxProject = projectMap.get(resolvedInboxId) || projectMap.get(INBOX_PROJECT_ID);
    const projectsOut = [
      inboxProject,
      ...activeProjects.filter((p) => p.id !== inboxProject.id),
    ];

    return {
      projects: projectsOut,
      allProjects: [inboxProject, ...taskProjects.filter((p) => p.id !== inboxProject.id)],
      tasks,
      syncedAt: Date.now(),
    };
  }

  async createTask(input) {
    const payload = buildTaskPayload(input, { isUpdate: false });
    if (!payload.title) {
      throw new DidaApiError("任务标题不能为空。", 400);
    }
    return this.request("/task", { method: "POST", body: payload });
  }

  async updateTask(taskId, input) {
    const payload = buildTaskPayload({ ...input, id: taskId }, { isUpdate: true });
    return this.request(`/task/${encodeURIComponent(taskId)}`, { method: "POST", body: payload });
  }

  async completeTask(projectId, taskId) {
    return this.request(
      `/project/${encodeURIComponent(projectId)}/task/${encodeURIComponent(taskId)}/complete`,
      { method: "POST" }
    );
  }

  async getCompletedTasks({ startDate, endDate, projectIds = [] } = {}) {
    const body = { startDate, endDate };
    if (Array.isArray(projectIds) && projectIds.length > 0) {
      body.projectIds = projectIds;
    }
    const raw = await this.request("/task/completed", { method: "POST", body });
    const list = Array.isArray(raw) ? raw : Array.isArray(raw?.tasks) ? raw.tasks : [];
    return list.filter((t) => t && !isNoteTask(t));
  }
}
