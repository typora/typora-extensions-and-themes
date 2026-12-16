import { cacheFile } from "../core/store.js";
import { buildCards, recordRating, reviewQueue } from "./review.js";
import { applyReviewMerge, exportReviewBackup, parseReviewImport, planReviewMerge } from "./review-migration.js";
import { localToday } from "./query.js";

const SCORE_PREFIX = "review-request-";
const EXPORT_PREFIX = "review-export-request-";
const IMPORT_PREFIX = "review-import-request-";
const RESPONSE_KEY = "review-responses";
const ALARM = "review-reminder";
const TIMEOUT = 60_000;
const REQUESTS_PER_TICK = 16;
const HISTORY_DAYS = 366;

export function createReview(api, index, subscriptions) {
  let prepared;
  let polling = false;
  let disposed = false;

  function withReviewLock(scope, work) {
    const key = scope + "-review";
    return api.runtime?.lock ? api.runtime.lock(key, work) : work();
  }

  async function currentScope() {
    if (api.workspace?.folders) {
      const root = (await api.workspace.folders())[0];
      return root ? cacheFile(root) : undefined;
    }
    const state = await index.state({ start: false });
    return state.scope;
  }

  async function prepare(state) {
    if (prepared && prepared.revision === state.revision && prepared.scope === state.scope) return prepared.promise;
    const promise = buildCards(state.records).then((cards) => ({ cards, byId: new Map(cards.map((card) => [card.id, card])) }));
    prepared = { scope: state.scope, revision: state.revision, promise };
    return promise;
  }

  async function model(state) {
    const { cards } = await prepare(state);
    const stored = (await api.storage.get(state.scope + "-review")) ?? {};
    const today = localToday();
    const queue = reviewQueue(cards, stored.records ?? {}, today, Object.keys(stored.history ?? {}));
    return { ...queue, conflictCount: cards.filter((card) => card.answerConflict).length, reviewedToday: stored.history?.[today] ?? queue.reviewedToday, scope: state.scope };
  }

  async function score(state, request) {
    const { byId } = await prepare(state);
    const today = localToday();
    if (!byId.has(request.card) || ![0, 2, 4, 5].includes(request.quality)) return "卡片已更新";
    let changed = false;
    await withReviewLock(state.scope, () => api.storage.update(state.scope + "-review", (current) => {
      const safe = current ?? {};
      const result = recordRating(safe.records ?? {}, request.card, request.version, request.quality, today);
      changed = result.updated;
      if (!changed) return safe;
      const history = { ...safe.history, [today]: (safe.history?.[today] ?? 0) + 1 };
      const recent = Object.entries(history).sort(([a], [b]) => b.localeCompare(a)).slice(0, HISTORY_DAYS);
      return { ...safe, records: result.records, history: Object.fromEntries(recent) };
    }));
    return changed ? "" : "这张卡片已在其他窗口复习";
  }

  async function exportBackup(scope) {
    const target = scope ?? await currentScope();
    if (!target) throw new Error("请先打开工作区文件夹");
    const stored = (await api.storage.get(target + "-review")) ?? {};
    return exportReviewBackup(target, stored);
  }

  async function previewImport(rawText, scope) {
    const target = scope ?? await currentScope();
    if (!target) throw new Error("请先打开工作区文件夹");
    const parsed = parseReviewImport(rawText, target);
    const current = (await api.storage.get(target + "-review")) ?? {};
    return { source: parsed.source, scope: target, ...planReviewMerge(current, parsed.data) };
  }

  async function applyImport(rawText, { scope, strategy = "keep-existing" } = {}) {
    const target = scope ?? await currentScope();
    if (!target) throw new Error("请先打开工作区文件夹");
    const parsed = parseReviewImport(rawText, target);
    let summary;
    await withReviewLock(target, () => api.storage.update(target + "-review", (current) => {
      const merged = applyReviewMerge(current, parsed.data, { strategy });
      summary = merged.summary;
      return merged.next;
    }));
    return summary;
  }

  async function writeResponse(key, payload) {
    await api.storage.update(RESPONSE_KEY, (previous) => {
      const active = Object.entries(previous ?? {}).filter(([id, item]) => id !== key && Date.now() - item.at < TIMEOUT).slice(-15);
      return Object.fromEntries([...active, [key, { ...payload, at: Date.now() }]]);
    });
  }

  async function handleRequest(key, statePromise) {
    const queued = await api.storage.get(key);
    if (!queued) return false;
    const isScore = key.startsWith(SCORE_PREFIX);
    const isExport = key.startsWith(EXPORT_PREFIX);
    const isImport = key.startsWith(IMPORT_PREFIX);
    if (!isScore && !isExport && !isImport) return false;

    let state;
    let scope;
    if (isScore) {
      state = await statePromise();
      scope = state.status === "ready" ? state.scope : undefined;
    } else {
      scope = await currentScope();
    }
    if (Date.now() - queued.at <= TIMEOUT && (!scope || scope !== queued.scope)) return false;

    const runLocked = async () => {
      const request = await api.storage.get(key);
      if (!request || Date.now() - request.at > TIMEOUT) {
        await api.storage.remove(key);
        return false;
      }
      if (!scope || scope !== request.scope) return false;
      if (isScore) {
        const error = await score(state, request);
        await writeResponse(key, { error });
      } else if (isExport) {
        try {
          const backup = await exportBackup(scope);
          await writeResponse(key, { error: "", backup });
        } catch (error) {
          await writeResponse(key, { error: error.message });
        }
      } else if (isImport) {
        try {
          if (request.mode === "apply") {
            const applied = await applyImport(request.rawText, { scope, strategy: request.strategy });
            await writeResponse(key, { error: "", applied });
          } else {
            const preview = await previewImport(request.rawText, scope);
            await writeResponse(key, { error: "", preview });
          }
        } catch (error) {
          await writeResponse(key, { error: error.message });
        }
      }
      await api.storage.remove(key);
      return true;
    };
    return api.runtime?.lock ? api.runtime.lock(key, runLocked) : runLocked();
  }

  async function poll() {
    if (polling || disposed) return;
    polling = true;
    try {
      const keys = (await api.storage.keys()).filter((key) =>
        key.startsWith(SCORE_PREFIX) || key.startsWith(EXPORT_PREFIX) || key.startsWith(IMPORT_PREFIX));
      if (!keys.length) return;
      let cachedState;
      const getState = () => {
        if (!cachedState) cachedState = index.state();
        return cachedState;
      };
      let handled = 0;
      for (const key of keys) {
        if (handled >= REQUESTS_PER_TICK) break;
        if (await handleRequest(key, getState)) handled++;
      }
    } finally {
      polling = false;
    }
  }

  async function remind() {
    if (api.settings.get("reviewReminders") === false) return;
    const state = await index.state({ start: false });
    if (state.status !== "ready") return;
    const queue = await model(state);
    if (!queue.due) return;
    const today = localToday();
    let show = false;
    await withReviewLock(state.scope, () => api.storage.update(state.scope + "-review", (previous) => {
      show = previous?.reminded !== today;
      return show ? { ...previous, reminded: today } : previous;
    }));
    if (show) await api.ui.toast(`今天有 ${queue.due} 张卡片到期`);
  }

  async function exportCommand() {
    try {
      const backup = await exportBackup();
      await api.ui.input({ prompt: `复习排期备份（${backup.recordCount} 条）`, value: JSON.stringify(backup) });
    } catch (error) {
      await api.ui.toast(`导出失败：${error.message}`);
    }
  }

  async function importCommand() {
    try {
      const scope = await currentScope();
      if (!scope) return api.ui.toast("请先打开工作区文件夹");
      const rawText = await api.ui.input({ prompt: "粘贴备份或旧扩展 storage.json 内容", placeholder: "{ ... }" });
      if (rawText == null || !rawText.trim()) return;
      const preview = await previewImport(rawText, scope);
      const options = preview.conflictCount > 0
        ? [
          { label: `保留当前排期并导入（新增 ${preview.added} · 相同 ${preview.unchanged} · 保留冲突 ${preview.conflictCount}）`, value: "keep-existing" },
          { label: `用导入排期覆盖冲突（新增 ${preview.added} · 相同 ${preview.unchanged} · 覆盖冲突 ${preview.conflictCount}）`, value: "prefer-imported" },
        ]
        : [{ label: `确认导入（新增 ${preview.added} · 相同 ${preview.unchanged}）`, value: "keep-existing" }];
      const chosen = await api.ui.quickPick(options, { placeholder: `核对导入（共 ${preview.recordCount} 条）` });
      if (!chosen) return;
      const result = await applyImport(rawText, { scope, strategy: chosen });
      await api.ui.toast(`已导入排期：新增 ${result.added} · 相同 ${result.unchanged} · 覆盖 ${result.overwritten}`);
    } catch (error) {
      await api.ui.toast(`导入失败：${error.message}`);
    }
  }

  const report = (error) => api.ui.toast(`复习数据更新失败：${error.message}`);
  if (api.alarms?.onAlarm) {
    subscriptions.push(api.alarms.onAlarm(({ name }) => {
      if (name === ALARM) void remind().catch(report);
    }));
    void api.alarms.create(ALARM, { periodInMinutes: 60 }).catch(report);
  }
  const timer = setInterval(() => void poll().catch(report), 400);
  subscriptions.push({ dispose() { disposed = true; clearInterval(timer); } });
  return { model, exportBackup, previewImport, applyImport, exportCommand, importCommand };
}
