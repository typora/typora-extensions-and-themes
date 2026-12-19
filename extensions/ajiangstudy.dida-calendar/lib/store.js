import {
  CACHE_FILE_PATH,
  INBOX_PROJECT_ID,
  SECRET_KEYS,
  STORAGE_KEYS,
} from "./constants.js";
import { DidaApiClient, compactTask } from "./dida-api.js";
import {
  dateToLocalIsoWithOffset,
  getIsoWeekBounds,
  getIsoWeekInfo,
  parseDateKey,
  todayKey,
} from "./date-utils.js";

const EMPTY_CACHE = {
  projects: [],
  allProjects: [],
  tasks: [],
  syncedAt: 0,
  region: "dida365",
  lastError: "",
};

export async function readCache(typora) {
  try {
    const raw = await typora.storage.files.readText(CACHE_FILE_PATH);
    const parsed = JSON.parse(raw);
    return { ...EMPTY_CACHE, ...parsed };
  } catch {
    // Fallback to KV snapshot if private file doesn't exist yet
    const kv = await typora.storage.get("cache:snapshot");
    if (kv && typeof kv === "object") {
      return { ...EMPTY_CACHE, ...kv };
    }
    return { ...EMPTY_CACHE };
  }
}

export async function writeCache(typora, cache) {
  const payload = {
    projects: Array.isArray(cache.projects) ? cache.projects : [],
    allProjects: Array.isArray(cache.allProjects) ? cache.allProjects : [],
    tasks: Array.isArray(cache.tasks) ? cache.tasks : [],
    syncedAt: Number(cache.syncedAt || Date.now()),
    region: cache.region || "dida365",
    lastError: String(cache.lastError || ""),
  };
  await typora.storage.files.write(CACHE_FILE_PATH, JSON.stringify(payload));
  // Keep a mirrored copy in storage KV so detailView iframe (which only has view.storage, not storage.files) can read instantaneously.
  await typora.storage.set("cache:snapshot", payload);
  await bumpStateVersion(typora);
  return payload;
}

export async function bumpStateVersion(typora) {
  const v = Date.now();
  await typora.storage.set(STORAGE_KEYS.stateVersion, v);
  return v;
}

export async function getApiToken(typora) {
  const token = await typora.secrets.get(SECRET_KEYS.apiToken);
  return String(token || "").trim();
}

export async function setApiToken(typora, token) {
  const clean = String(token || "").trim();
  if (!clean) {
    await typora.secrets.delete(SECRET_KEYS.apiToken);
  } else {
    await typora.secrets.set(SECRET_KEYS.apiToken, clean);
  }
  await typora.storage.set("auth:hasToken", Boolean(clean));
  await bumpStateVersion(typora);
  return Boolean(clean);
}

export async function createApiClient(typora) {
  const region = typora.settings.get("region") || "dida365";
  const token = await getApiToken(typora);
  return new DidaApiClient({
    region,
    token,
    fetcher: (url, init) => typora.net.fetch(url, init),
  });
}

export async function syncAllTasks(typora) {
  return typora.runtime.lock("dida-sync", async () => {
    const region = typora.settings.get("region") || "dida365";
    const token = await getApiToken(typora);
    await typora.storage.set("auth:hasToken", Boolean(token));
    if (!token) {
      throw new Error("未配置滴答 API Token。");
    }
    const client = new DidaApiClient({
      region,
      token,
      fetcher: (url, init) => typora.net.fetch(url, init),
    });
    const data = await client.loadAllTasks();
    return writeCache(typora, {
      ...data,
      region,
      lastError: "",
    });
  });
}

export async function fetchCompletedTasksForRange(typora, { startDate, endDate, projectIds = [] } = {}) {
  const client = await createApiClient(typora);
  let cache = await readCache(typora);
  if (!cache.allProjects?.length && !cache.projects?.length) {
    try {
      const projects = await client.getProjects();
      cache = { ...cache, allProjects: projects, projects };
    } catch {
      // proceed even if project metadata lookup fails
    }
  }
  const projectMap = new Map();
  for (const p of cache.allProjects?.length ? cache.allProjects : cache.projects) {
    projectMap.set(p.id, p);
  }

  const startDt = parseDateKey(startDate) || new Date();
  startDt.setHours(0, 0, 0, 0);
  const endDt = parseDateKey(endDate) || new Date();
  endDt.setHours(23, 59, 59, 999);

  const rawList = await client.getCompletedTasks({
    startDate: dateToLocalIsoWithOffset(startDt),
    endDate: dateToLocalIsoWithOffset(endDt),
    projectIds,
  });

  return rawList.map((item) => compactTask({ ...item, status: 2 }, projectMap));
}

export async function fetchCompletedTasksForIsoWeek(typora, weekYear, weekNo) {
  const info = weekYear && weekNo ? { weekYear, weekNo } : getIsoWeekInfo(todayKey());
  const bounds = getIsoWeekBounds(info.weekYear, info.weekNo);
  const tasks = await fetchCompletedTasksForRange(typora, {
    startDate: bounds.startKey,
    endDate: bounds.endKey,
  });
  return {
    weekYear: info.weekYear,
    weekNo: info.weekNo,
    startKey: bounds.startKey,
    endKey: bounds.endKey,
    tasks,
  };
}

export async function getTaskFileLinks(typora) {
  const links = await typora.storage.get(STORAGE_KEYS.taskFileLinks);
  return links && typeof links === "object" ? links : {};
}

export async function setTaskFileLink(typora, taskId, fileInfo) {
  const id = String(taskId || "");
  if (!id) return {};
  const next = await typora.storage.update(STORAGE_KEYS.taskFileLinks, (curr) => {
    const map = curr && typeof curr === "object" ? { ...curr } : {};
    if (!fileInfo || !fileInfo.path) {
      delete map[id];
    } else {
      map[id] = {
        path: String(fileInfo.path),
        name: String(fileInfo.name || fileInfo.path.split(/[\\/]/).pop() || ""),
        linkedAt: Date.now(),
      };
    }
    return map;
  });
  await bumpStateVersion(typora);
  return next;
}

export function resolveProjectId(cache, projectHint) {
  const projects = cache.projects || [];
  if (!projectHint) {
    return projects[0]?.id || INBOX_PROJECT_ID;
  }
  const needle = String(projectHint).trim().toLowerCase();
  const byId = projects.find((p) => p.id.toLowerCase() === needle);
  if (byId) return byId.id;
  const byName = projects.find((p) => p.name.toLowerCase() === needle);
  if (byName) return byName.id;
  const fuzzy = projects.find((p) => p.name.toLowerCase().includes(needle));
  return fuzzy ? fuzzy.id : INBOX_PROJECT_ID;
}
