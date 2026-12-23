import { indexWarning } from "./index-warning.js";
import { createSearchIndex, parseSearch, searchNotes } from "./search.js";

const MAX_RESULTS = 30;
const EXPIRY = 20_000;

export function registerSearch(api, index, subscriptions) {
  let cached;
  let warning;
  let cachedScope;
  let cachedRevision;
  let invalidated = true;
  let refreshAt = 0;
  let polling = false;
  let path;
  let context;
  let handled;
  let disposed = false;

  async function getSearchIndex() {
    if (!invalidated && Date.now() < refreshAt) return cached;
    const state = await index.state();
    if (state.status === "error") throw new Error(state.message);
    if (state.status !== "ready") return undefined;
    if (!cached || cachedScope !== state.scope || cachedRevision !== state.revision) {
      cached = createSearchIndex(state.records);
      cachedScope = state.scope;
      cachedRevision = state.revision;
    }
    warning = indexWarning(state);
    invalidated = false;
    refreshAt = Date.now() + 5000;
    return cached;
  }

  async function run(source) {
    if (!source.trim()) return { message: "请输入关键词" };
    try {
      const parsed = parseSearch(source);
      const searchIndex = await getSearchIndex();
      return searchIndex
        ? { results: searchNotes(searchIndex, parsed, MAX_RESULTS), indexWarning: warning }
        : { message: "正在建立索引" };
    } catch (error) {
      return { message: error.message };
    }
  }

  async function poll() {
    if (disposed || polling) return;
    polling = true;
    try {
      const info = await api.document.info();
      const nextPath = info?.path ?? "";
      if (nextPath !== path || !context || !nextPath) {
        path = nextPath;
        context = (await api.document.getBlocks())[0]?.id;
      }
      if (!context) return;
      const request = await api.storage.get("search-request-" + context);
      if (!request || request.id === handled) return;
      if (Date.now() - request.at > EXPIRY) {
        await api.storage.remove("search-request-" + context);
        await api.storage.remove("search-response-" + context);
        return;
      }
      const response = await run(request.query);
      if (response.message !== "正在建立索引") handled = request.id;
      const key = "search-response-" + context;
      const previous = await api.storage.get(key);
      if (previous?.id !== request.id || previous.message !== response.message) {
        await api.storage.set(key, { ...response, id: request.id, at: Date.now() });
      }
    } finally {
      polling = false;
    }
  }

  async function purgeExpired() {
    const keys = (await api.storage.keys()).filter((key) => /^search-(?:request|response)-/.test(key));
    await Promise.all(keys.map(async (key) => {
      const entry = await api.storage.get(key);
      if (entry && Date.now() - entry.at > EXPIRY) await api.storage.remove(key);
    }));
  }
  const timer = setInterval(() => { void poll().catch(() => {}); }, 90);
  const cleanup = setInterval(() => { void purgeExpired().catch(() => {}); }, 60_000);
  subscriptions.push(
    index.onChange(() => { invalidated = true; context = undefined; }),
    { dispose() { disposed = true; clearInterval(timer); clearInterval(cleanup); } },
    api.commands.register("search-workspace", async () => {
      const query = await api.ui.input({ prompt: "搜索工作区", placeholder: "关键词" });
      if (query == null) return;
      const result = await run(query);
      if (result.message) return api.ui.toast(result.message);
      if (!result.results.length) return api.ui.toast("没有匹配的文件");
      const target = await api.ui.quickPick(result.results.map((item) => ({
        label: item.name, description: item.heading || item.path, value: item.path,
      })), { placeholder: "工作区搜索结果" });
      if (target) await api.ui.input({ prompt: "相对路径", value: target });
    }),
  );
}
