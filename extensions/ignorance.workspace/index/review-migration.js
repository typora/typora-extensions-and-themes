import { calendarDate } from "./query.js";

export const BACKUP_FORMAT = "ignorance-review-backup";
export const BACKUP_VERSION = 1;
const HISTORY_DAYS = 366;

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function validateRecord(id, entry) {
  if (!id || typeof id !== "string") throw new Error("排期记录缺少有效的卡片标识");
  if (!isPlainObject(entry)) throw new Error(`卡片 ${id} 的排期格式无效`);
  const { ease, repetitions, interval, due, reviewed, version } = entry;
  if (typeof ease !== "number" || !Number.isFinite(ease) || ease < 1.3) {
    throw new Error(`卡片 ${id} 的易度系数无效`);
  }
  if (!Number.isInteger(repetitions) || repetitions < 0) {
    throw new Error(`卡片 ${id} 的复习次数无效`);
  }
  if (!Number.isInteger(interval) || interval < 1) {
    throw new Error(`卡片 ${id} 的复习间隔无效`);
  }
  const normalizedDue = calendarDate(due);
  if (!normalizedDue) throw new Error(`卡片 ${id} 的到期日期无效`);
  const normalizedReviewed = reviewed === undefined ? undefined : calendarDate(reviewed);
  if (reviewed !== undefined && !normalizedReviewed) throw new Error(`卡片 ${id} 的最近复习日期无效`);
  if (!Number.isInteger(version) || version < 0) {
    throw new Error(`卡片 ${id} 的版本号无效`);
  }
  const clean = { ease: Number(ease.toFixed(2)), repetitions, interval, due: normalizedDue, version };
  if (normalizedReviewed) clean.reviewed = normalizedReviewed;
  return clean;
}

function validateHistory(history) {
  if (history === undefined) return {};
  if (!isPlainObject(history)) throw new Error("复习历史格式无效");
  const clean = {};
  for (const [day, count] of Object.entries(history)) {
    const normalized = calendarDate(day);
    if (!normalized) throw new Error(`复习历史日期无效：${day}`);
    if (!Number.isInteger(count) || count < 0) throw new Error(`复习历史计数无效：${day}`);
    if (count > 0) clean[normalized] = count;
  }
  return clean;
}

function validatePayload(payload) {
  if (!isPlainObject(payload)) throw new Error("排期数据必须是 JSON 对象");
  if (!isPlainObject(payload.records)) throw new Error("排期数据缺少 records 对象");
  const records = {};
  for (const [id, entry] of Object.entries(payload.records)) {
    records[id] = validateRecord(id, entry);
  }
  const history = validateHistory(payload.history);
  const reminded = payload.reminded === undefined ? undefined : calendarDate(payload.reminded);
  if (payload.reminded !== undefined && !reminded) throw new Error("提醒日期格式无效");
  return reminded ? { records, history, reminded } : { records, history };
}

function sameRecord(left, right) {
  return left.ease === right.ease
    && left.repetitions === right.repetitions
    && left.interval === right.interval
    && left.due === right.due
    && (left.reviewed ?? "") === (right.reviewed ?? "")
    && left.version === right.version;
}

export function exportReviewBackup(scope, stored, now = new Date()) {
  if (!scope || typeof scope !== "string") throw new Error("请先打开工作区文件夹");
  const safe = isPlainObject(stored) ? stored : {};
  const records = isPlainObject(safe.records) ? safe.records : {};
  const history = isPlainObject(safe.history) ? safe.history : {};
  const data = { records, history };
  if (typeof safe.reminded === "string" && calendarDate(safe.reminded)) data.reminded = safe.reminded;
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    source: "ignorance.workspace",
    scope,
    exportedAt: now.toISOString(),
    recordCount: Object.keys(records).length,
    data,
  };
}

export function parseReviewImport(rawText, targetScope) {
  if (!targetScope || typeof targetScope !== "string") throw new Error("请先打开工作区文件夹");
  if (typeof rawText !== "string" || !rawText.trim()) throw new Error("导入内容为空");
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error("导入文件不是有效的 JSON");
  }
  if (!isPlainObject(parsed)) throw new Error("导入内容必须是 JSON 对象");

  // 1. 标准备份格式
  if (parsed.format === BACKUP_FORMAT) {
    if (parsed.version !== BACKUP_VERSION) throw new Error(`不支持的备份版本：${parsed.version}`);
    if (typeof parsed.scope !== "string" || !parsed.scope) throw new Error("备份缺少工作区标识");
    if (parsed.scope !== targetScope) {
      throw new Error("备份属于其他工作区，已拒绝导入以免混入错位排期");
    }
    const data = validatePayload(parsed.data);
    return {
      kind: "backup",
      source: typeof parsed.source === "string" ? parsed.source : "backup",
      scope: parsed.scope,
      data,
    };
  }

  // 2. 旧扩展 storage.json 原文件（如 ignorance.flashcards 或 ignorance.vault）
  const reviewKey = targetScope + "-review";
  if (Object.hasOwn(parsed, reviewKey)) {
    const data = validatePayload(parsed[reviewKey]);
    return {
      kind: "legacy-storage",
      source: "legacy-storage.json",
      scope: targetScope,
      data,
    };
  }
  const otherScopes = Object.keys(parsed).filter((key) => /^index-[0-9a-f]+\.json-review$/i.test(key));
  if (otherScopes.length > 0) {
    throw new Error("该 storage.json 中没有当前工作区的复习排期，请确认打开了同一工作区目录");
  }

  // 3. 单个 <scope>-review 对象
  if (Object.hasOwn(parsed, "records")) {
    const data = validatePayload(parsed);
    return {
      kind: "raw-review",
      source: "review-object",
      scope: targetScope,
      data,
    };
  }

  throw new Error("无法识别的复习排期格式，请使用备份文件或旧扩展的 storage.json");
}

export function planReviewMerge(currentStored, importedData) {
  const currentRecords = isPlainObject(currentStored?.records) ? currentStored.records : {};
  const currentHistory = isPlainObject(currentStored?.history) ? currentStored.history : {};
  let added = 0;
  let unchanged = 0;
  const conflicts = [];
  for (const [id, incoming] of Object.entries(importedData.records)) {
    if (!Object.hasOwn(currentRecords, id)) {
      added++;
      continue;
    }
    const existing = currentRecords[id];
    if (sameRecord(existing, incoming)) {
      unchanged++;
    } else {
      conflicts.push({
        id,
        existing: { due: existing.due, interval: existing.interval, repetitions: existing.repetitions, version: existing.version },
        incoming: { due: incoming.due, interval: incoming.interval, repetitions: incoming.repetitions, version: incoming.version },
      });
    }
  }
  let historyUpdated = 0;
  for (const [day, count] of Object.entries(importedData.history ?? {})) {
    if (count > (currentHistory[day] ?? 0)) historyUpdated++;
  }
  return {
    recordCount: Object.keys(importedData.records).length,
    existingCount: Object.keys(currentRecords).length,
    added,
    unchanged,
    conflictCount: conflicts.length,
    conflicts,
    historyUpdated,
  };
}

export function applyReviewMerge(currentStored, importedData, { strategy = "keep-existing" } = {}) {
  if (!["keep-existing", "prefer-imported"].includes(strategy)) {
    throw new Error(`不支持的冲突处理策略：${strategy}`);
  }
  const safe = isPlainObject(currentStored) ? currentStored : {};
  const currentRecords = isPlainObject(safe.records) ? safe.records : {};
  const currentHistory = isPlainObject(safe.history) ? safe.history : {};
  const mergedRecords = { ...currentRecords };
  let added = 0;
  let unchanged = 0;
  let overwritten = 0;
  let keptExisting = 0;

  for (const [id, incoming] of Object.entries(importedData.records)) {
    if (!Object.hasOwn(currentRecords, id)) {
      mergedRecords[id] = { ...incoming };
      added++;
    } else if (sameRecord(currentRecords[id], incoming)) {
      unchanged++;
    } else if (strategy === "prefer-imported") {
      const nextVersion = Math.max(currentRecords[id].version ?? 0, incoming.version ?? 0) + 1;
      mergedRecords[id] = { ...incoming, version: nextVersion };
      overwritten++;
    } else {
      keptExisting++;
    }
  }

  const mergedHistory = { ...currentHistory };
  for (const [day, count] of Object.entries(importedData.history ?? {})) {
    mergedHistory[day] = Math.max(mergedHistory[day] ?? 0, count);
  }
  const recentHistory = Object.fromEntries(
    Object.entries(mergedHistory)
      .sort(([a], [b]) => b.localeCompare(a))
      .slice(0, HISTORY_DAYS),
  );

  const next = { ...safe, records: mergedRecords, history: recentHistory };
  if (!next.reminded && importedData.reminded) next.reminded = importedData.reminded;
  return {
    next,
    summary: {
      added,
      unchanged,
      overwritten,
      keptExisting,
      total: Object.keys(mergedRecords).length,
    },
  };
}
