// LLM Wiki main worker for Typora 2.
// Read-only scanning, backlinks, lint, and AI context loading run purely in JS
// via typora.workspace. Multi-file disk writes delegate to writer.js (Python 3).

import {
  buildRebuildIndexOp,
  defaultTemplates,
  getConfig,
  isPageCited,
  nowStamp,
  rankWikiPages,
  readContextFiles,
  scanWorkspace,
  todayDate,
  toPosix,
} from "./wiki.js";
import { applyWorkspaceWrites } from "./writer.js";

const REQ_KEY = "wiki.req";
const RES_KEY = "wiki.res";
const SCAN_KEY = "wiki.scan";
const OPEN_KEY = "wiki.open";
const MAX_CONTEXT_CHARS = 85000;

let pollTimer = null;
let lastHandledReqId = "";
let activeReqPromise = null;
let lastActiveFile = "";

function cfg() {
  return getConfig(typora.settings.get(), typora.env?.locale);
}

function platform() {
  return typora.env?.platform || "mac";
}

function msg(lang, en, zh) {
  return lang === "zh-CN" ? zh : en;
}

async function openFolder() {
  const folders = await typora.workspace.folders();
  return folders && folders.length ? folders[0] : "";
}

async function requireFolder(lang) {
  const folder = await openFolder();
  if (!folder) {
    throw new Error(msg(lang, "Open a folder in Typora first to use LLM Wiki.", "请先在 Typora 中打开一个笔记文件夹作为 LLM Wiki 工作区。"));
  }
  return folder;
}

async function requireAiReady(lang) {
  const status = await typora.ai.status();
  if (!status?.ready) {
    throw new Error(status?.problem || msg(lang, "Configure an AI model in Settings ▸ Intelligence first.", "请先在「设置 ▸ 智能」中启用 AI 并配置可用模型。"));
  }
  return status;
}

function extractJson(rawText, lang) {
  if (typeof rawText !== "string" || !rawText.trim()) {
    throw new Error(msg(lang, "The AI model returned an empty response.", "AI 返回内容为空。"));
  }
  let text = rawText.trim();
  const fence = /```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```/i.exec(text);
  if (fence) text = fence[1].trim();
  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(text.slice(start, end + 1));
      } catch (err) {
        throw new Error(msg(lang, `Could not parse AI JSON: ${err.message}`, `无法解析 AI 返回的 JSON：${err.message}`));
      }
    }
    throw new Error(msg(lang, "No JSON object found in AI response.", "AI 返回中未找到有效 JSON 对象。"));
  }
}

function normalizeRelPath(p) {
  return toPosix(p).trim().replace(/^\.\//, "").replace(/\/+/g, "/");
}

function validatePlanOperations(operations, config, allowCore = true) {
  if (!Array.isArray(operations)) {
    throw new Error(msg(config.language, "AI returned invalid operations.", "AI 返回的 operations 不是数组。"));
  }
  const clean = [];
  // Keep allowlist prefixes strictly case-sensitive to avoid sibling dir mismatches on Linux,
  // while blocking protected dirs case-insensitively to prevent bypasses on macOS/Windows.
  const rawLower = config.rawDir.toLowerCase();
  const rawPrefixLower = `${rawLower}/`;
  const wikiPrefix = `${config.wikiDir}/`;
  const coreSet = new Set(["index.md", "log.md", config.schemaFile]);

  for (const item of operations) {
    if (!item || typeof item !== "object") continue;
    const op = item.op === "append" ? "append" : "write";
    const relPath = normalizeRelPath(item.path);
    const content = typeof item.content === "string" ? item.content : "";
    if (!relPath || relPath.startsWith("/") || /^[A-Za-z]:\//.test(relPath)) {
      throw new Error(msg(config.language, `Invalid target path: ${item.path}`, `无效的目标路径：${item.path}`));
    }
    const lower = relPath.toLowerCase();
    if (relPath.split("/").includes("..") || lower.startsWith(".git/") || lower.startsWith(".wiki-history/")) {
      throw new Error(msg(config.language, `Forbidden path: ${relPath}`, `禁止写入受保护路径：${relPath}`));
    }
    if (lower === rawLower || lower.startsWith(rawPrefixLower)) {
      throw new Error(msg(config.language, `Refusing to modify read-only raw folder: ${relPath}`, `拒绝修改只读原始资料目录：${relPath}`));
    }
    const inWiki = relPath.startsWith(wikiPrefix);
    const isCore = allowCore && coreSet.has(relPath);
    if (!inWiki && !isCore) {
      throw new Error(msg(config.language, `Writes must stay inside ${config.wikiDir}/ or core files: ${relPath}`, `写入路径必须位于 ${config.wikiDir}/ 或核心文件内：${relPath}`));
    }
    clean.push({
      op,
      path: relPath,
      reason: typeof item.reason === "string" ? item.reason.trim() : "",
      content,
    });
  }
  return clean;
}

function formatContext(files) {
  return files
    .map((f) => `=== FILE: ${f.path}${f.truncated ? " (TRUNCATED)" : ""} ===\n${f.content}`)
    .join("\n\n");
}

function existingPathsOf(scan) {
  const s = new Set(scan.wikiPages.map((p) => p.relPath));
  if (scan.indexPath) s.add("index.md");
  if (scan.logPath) s.add("log.md");
  if (scan.schemaPath) s.add(scan.schemaFile);
  return s;
}

async function publishScan(activeFile = lastActiveFile) {
  const config = cfg();
  const folder = await openFolder();
  if (!folder) {
    const empty = { workspace: "", uiLang: config.language, initialized: false, updatedAt: Date.now() };
    await typora.storage.set(SCAN_KEY, empty);
    return empty;
  }
  const scan = await scanWorkspace(typora.workspace, folder, config, activeFile);
  await typora.storage.set(SCAN_KEY, scan);
  return scan;
}

async function doInit(folder) {
  const config = cfg();
  const templates = defaultTemplates(config.language, config.rawDir, config.wikiDir, config.schemaFile);
  const res = await applyWorkspaceWrites(typora.process, platform(), {
    workspace: folder,
    rawDir: config.rawDir,
    createDirs: [config.rawDir, config.wikiDir],
    skipExisting: true,
    operations: [
      { op: "write", path: config.schemaFile, content: templates.schema },
      { op: "write", path: "index.md", content: templates.index },
      { op: "write", path: "log.md", content: templates.log },
    ],
  });
  const created = res.applied.filter((x) => x.op !== "skip").map((x) => x.path);
  await publishScan();
  return { created, applied: res.applied };
}

async function doApplyPlan(folder, { operations, logEntry }) {
  const config = cfg();
  const safeOps = validatePlanOperations(operations, config, true);
  const res = await applyWorkspaceWrites(typora.process, platform(), {
    workspace: folder,
    rawDir: config.rawDir,
    lang: config.language,
    operations: safeOps.map(({ op, path, content }) => ({ op, path, content })),
    logEntry: typeof logEntry === "string" ? logEntry : "",
  });
  await publishScan();
  return res;
}

async function doRebuildIndex(folder) {
  const config = cfg();
  const scan = await scanWorkspace(typora.workspace, folder, config, lastActiveFile);
  let indexText = "";
  if (scan.indexPath) {
    try {
      indexText = await typora.workspace.readFile(scan.indexPath);
    } catch {
      indexText = "";
    }
  }
  const op = buildRebuildIndexOp(scan, indexText, config.language);
  if (!op) return { added: [], backupDir: "" };
  const res = await applyWorkspaceWrites(typora.process, platform(), {
    workspace: folder,
    rawDir: config.rawDir,
    lang: config.language,
    operations: op.operations,
    logEntry: op.logEntry,
  });
  await publishScan();
  return { added: op.added, backupDir: res.backupDir };
}

async function doIngest(folder, { rawRelPath, useActiveDoc, instructions, autoApply } = {}, report = () => {}) {
  const config = cfg();
  await requireAiReady(config.language);

  report(msg(config.language, "Scanning wiki structure…", "扫描知识库结构…"));
  let scan = await scanWorkspace(typora.workspace, folder, config, lastActiveFile);
  if (!scan.initialized) {
    await doInit(folder);
    scan = await scanWorkspace(typora.workspace, folder, config, lastActiveFile);
  }

  let sourceLabel = "";
  let sourceContent = "";
  if (useActiveDoc) {
    const info = await typora.document.info().catch(() => null);
    const md = await typora.editor.getMarkdown().catch(() => "");
    if (!md || !md.trim()) {
      throw new Error(msg(config.language, "The active document is empty.", "当前打开的文档内容为空。"));
    }
    const wsNorm = toPosix(folder).replace(/\/+$/, "");
    const absNorm = toPosix(info?.path || "");
    sourceLabel = absNorm.startsWith(`${wsNorm}/`)
      ? absNorm.slice(wsNorm.length + 1)
      : info?.name || "active-document.md";
    sourceContent = md.slice(0, 45000);
  } else {
    const targetRel = normalizeRelPath(rawRelPath);
    if (!targetRel) {
      throw new Error(msg(config.language, "Select a raw source file to ingest.", "请选择要收录的原始资料文件。"));
    }
    const rawPrefix = `${config.rawDir}/`;
    if (
      targetRel.startsWith("/") ||
      /^[A-Za-z]:\//.test(targetRel) ||
      targetRel.split("/").includes("..") ||
      !targetRel.startsWith(rawPrefix)
    ) {
      throw new Error(
        msg(
          config.language,
          `Only files inside ${config.rawDir}/ can be ingested: ${targetRel}`,
          `只能收录 ${config.rawDir}/ 目录下的原始资料：${targetRel}`,
        ),
      );
    }
    report(msg(config.language, `Reading ${targetRel}…`, `读取原始资料：${targetRel}…`));
    const srcCtx = await readContextFiles(typora.workspace, folder, [targetRel], 45000);
    if (!srcCtx.files.length) {
      throw new Error(msg(config.language, `Cannot read text from ${targetRel}.`, `无法读取文本内容：${targetRel}`));
    }
    sourceLabel = srcCtx.files[0].path;
    sourceContent = srcCtx.files[0].content;
  }

  const ranked = rankWikiPages(scan.wikiPages, `${sourceLabel}\n${sourceContent.slice(0, 3000)}`, 10);
  const ctxPaths = [config.schemaFile, "index.md", ...ranked.map((p) => p.relPath)];
  report(msg(config.language, "Loading related wiki context…", "读取相关 Wiki 上下文…"));
  const ctx = await readContextFiles(typora.workspace, folder, ctxPaths, Math.max(25000, MAX_CONTEXT_CHARS - sourceContent.length));
  const catalog = scan.wikiPages.map((p) => `- ${p.relPath} | ${p.title} | tags: [${p.tags.join(", ")}]`).join("\n") || "(empty)";
  const langLabel = config.language === "zh-CN" ? "Simplified Chinese (简体中文)" : "English";

  const system = [
    "You compile sources into an Andrej Karpathy-style LLM Wiki inside Typora.",
    `Write prose/titles/summaries in ${langLabel}. Return STRICT JSON ONLY.`,
    `Rules: follow ${config.schemaFile}; update existing pages under ${config.wikiDir}/ instead of duplicating;`,
    `include YAML frontmatter (title, tags, sources including "${sourceLabel}", updated: "${todayDate()}");`,
    `use relative Markdown links; flag contradictions; never touch ${config.rawDir}/;`,
    `update index.md keeping existing entries; include logEntry starting with "## [${nowStamp()}] ingest | ...".`,
    `Schema: {"summary":"...","operations":[{"op":"write","path":"${config.wikiDir}/topic.md","reason":"...","content":"..."}],"logEntry":"..."}`,
  ].join("\n");

  const prompt = [
    `Source: ${sourceLabel}`,
    instructions ? `User focus: ${instructions}` : "",
    `Existing catalog (${scan.wikiPages.length} pages):\n${catalog}`,
    `=== CONTEXT ===\n${formatContext(ctx.files)}`,
    `=== SOURCE: ${sourceLabel} ===\n${sourceContent}`,
  ].filter(Boolean).join("\n\n");

  report(msg(config.language, "Compiling wiki pages with AI…", "AI 正在编译知识页面…"));
  const parsed = extractJson(await typora.ai.complete({ system, prompt, maxTokens: 8192 }), config.language);
  const operations = validatePlanOperations(parsed.operations || [], config, true);
  if (!operations.length) {
    throw new Error(msg(config.language, "AI proposed no file changes.", "AI 没有生成任何需要写入的变更。"));
  }
  const existing = existingPathsOf(scan);
  const plan = {
    kind: "ingest",
    sourceLabel,
    summary: typeof parsed.summary === "string" ? parsed.summary : `Compiled ${sourceLabel}`,
    operations,
    logEntry: typeof parsed.logEntry === "string" ? parsed.logEntry : `## [${nowStamp()}] ingest | ${sourceLabel}\n- Updated ${operations.length} file(s).`,
    existingPaths: operations.filter((o) => existing.has(o.path)).map((o) => o.path),
  };

  if (autoApply ?? config.autoConfirmWrite) {
    report(msg(config.language, "Writing wiki files…", "正在写入工作区文件…"));
    const applied = await doApplyPlan(folder, plan);
    return { status: "done", plan, applied };
  }
  return { status: "preview", plan };
}

async function doQuery(folder, { question } = {}, report = () => {}) {
  const config = cfg();
  await requireAiReady(config.language);
  const q = String(question || "").trim();
  if (!q) throw new Error(msg(config.language, "Enter a question.", "请输入要提问的内容。"));

  report(msg(config.language, "Searching wiki pages…", "检索相关 Wiki 页面…"));
  const scan = await scanWorkspace(typora.workspace, folder, config, lastActiveFile);
  const ranked = rankWikiPages(scan.wikiPages, q, 12);
  const ctx = await readContextFiles(typora.workspace, folder, [config.schemaFile, "index.md", ...ranked.map((p) => p.relPath)], 80000);
  const langLabel = config.language === "zh-CN" ? "Simplified Chinese (简体中文)" : "English";

  const system = [
    `Answer the user's question from their LLM Wiki in ${langLabel}.`,
    `Cite exact relative paths (e.g. \`${config.wikiDir}/topic.md\`) and note gaps or contradictions.`,
  ].join("\n");
  const prompt = [
    `Question: ${q}`,
    `Catalog:\n${scan.wikiPages.map((p) => `- ${p.relPath}: ${p.title}`).join("\n") || "(empty)"}`,
    `=== WIKI CONTEXT ===\n${formatContext(ctx.files)}`,
  ].join("\n\n");

  report(msg(config.language, "Synthesizing answer…", "AI 正在综合回答…"));
  const answer = await typora.ai.complete({ system, prompt, maxTokens: 4096 });
  const citedPages = scan.wikiPages
    .filter((p) => isPageCited(answer, p.relPath))
    .map((p) => ({ relPath: p.relPath, absPath: p.absPath, title: p.title }));
  return { question: q, answer, citedPages };
}

async function doCompound(folder, { question, answer, autoApply } = {}, report = () => {}) {
  const config = cfg();
  await requireAiReady(config.language);
  const q = String(question || "").trim();
  const a = String(answer || "").trim();
  if (!q || !a) throw new Error(msg(config.language, "Missing Q&A content to compound.", "缺少要沉淀的问答内容。"));

  report(msg(config.language, "Reading wiki catalog…", "读取 Wiki 索引准备沉淀…"));
  const scan = await scanWorkspace(typora.workspace, folder, config, lastActiveFile);
  const ranked = rankWikiPages(scan.wikiPages, `${q}\n${a}`, 8);
  const ctx = await readContextFiles(typora.workspace, folder, [config.schemaFile, "index.md", ...ranked.map((p) => p.relPath)], 65000);
  const langLabel = config.language === "zh-CN" ? "Simplified Chinese (简体中文)" : "English";

  const system = [
    `Compound this Q&A into the user's LLM Wiki in ${langLabel}. Return STRICT JSON ONLY.`,
    `Schema: {"summary":"...","operations":[{"op":"write","path":"${config.wikiDir}/...","reason":"...","content":"..."}],"logEntry":"## [${nowStamp()}] query | ..."}`,
    `Include YAML frontmatter (title, tags, sources, updated: "${todayDate()}"). Update index.md if adding a page. Never touch ${config.rawDir}/.`,
  ].join("\n");
  const prompt = `Question: ${q}\n\nAnswer:\n${a}\n\n=== CONTEXT ===\n${formatContext(ctx.files)}`;

  report(msg(config.language, "Drafting wiki update…", "AI 正在整理沉淀方案…"));
  const parsed = extractJson(await typora.ai.complete({ system, prompt, maxTokens: 6144 }), config.language);
  const operations = validatePlanOperations(parsed.operations || [], config, true);
  if (!operations.length) throw new Error(msg(config.language, "AI proposed no changes.", "AI 未生成可写入的变更。"));
  const existing = existingPathsOf(scan);
  const plan = {
    kind: "compound",
    summary: typeof parsed.summary === "string" ? parsed.summary : "Compound Q&A into wiki",
    operations,
    logEntry: typeof parsed.logEntry === "string" ? parsed.logEntry : `## [${nowStamp()}] query | ${q.slice(0, 40)}`,
    existingPaths: operations.filter((o) => existing.has(o.path)).map((o) => o.path),
  };

  if (autoApply ?? config.autoConfirmWrite) {
    const applied = await doApplyPlan(folder, plan);
    return { status: "done", plan, applied };
  }
  return { status: "preview", plan };
}

async function doAiLint(folder, report = () => {}) {
  const config = cfg();
  await requireAiReady(config.language);

  report(msg(config.language, "Running static health scan…", "执行静态体检…"));
  const scan = await scanWorkspace(typora.workspace, folder, config, lastActiveFile);
  const ctx = await readContextFiles(
    typora.workspace,
    folder,
    [config.schemaFile, "index.md", ...scan.wikiPages.slice(0, 20).map((p) => p.relPath)],
    80000,
  );
  const stats = {
    wikiCount: scan.wikiPages.length,
    pendingRaw: scan.lint.pendingRaw.map((f) => f.relPath),
    brokenLinks: scan.lint.brokenLinks,
    orphanPages: scan.lint.orphanPages.map((p) => p.relPath),
    unindexedPages: scan.lint.unindexedPages.map((p) => p.relPath),
    stubPages: scan.lint.stubPages.map((p) => p.relPath),
  };
  const langLabel = config.language === "zh-CN" ? "Simplified Chinese (简体中文)" : "English";

  const system = [
    `Audit this LLM Wiki for contradictions, duplicate/thin pages, stale facts, and missing cross-links in ${langLabel}.`,
    "Return STRICT JSON ONLY:",
    `{"summary":"...","reportMarkdown":"...","operations":[],"logEntry":"## [${nowStamp()}] lint | AI Health Audit"}`,
    `Only include high-confidence fixes in operations (or leave []). Never touch ${config.rawDir}/.`,
  ].join("\n");
  const prompt = `Static findings:\n${JSON.stringify(stats, null, 2)}\n\n=== FILES ===\n${formatContext(ctx.files)}`;

  report(msg(config.language, "Running AI semantic audit…", "AI 正在进行深度语义体检…"));
  const parsed = extractJson(await typora.ai.complete({ system, prompt, maxTokens: 6144 }), config.language);
  const operations = Array.isArray(parsed.operations) && parsed.operations.length
    ? validatePlanOperations(parsed.operations, config, true)
    : [];
  const existing = existingPathsOf(scan);
  return {
    summary: typeof parsed.summary === "string" ? parsed.summary : "AI audit complete",
    reportMarkdown: typeof parsed.reportMarkdown === "string" ? parsed.reportMarkdown : "",
    plan: operations.length
      ? {
          kind: "lint",
          summary: typeof parsed.summary === "string" ? parsed.summary : "AI lint fixes",
          operations,
          logEntry: typeof parsed.logEntry === "string" ? parsed.logEntry : `## [${nowStamp()}] lint | AI Health Audit`,
          existingPaths: operations.filter((o) => existing.has(o.path)).map((o) => o.path),
        }
      : null,
  };
}

async function handleBridgeRequest(req) {
  if (!req || typeof req !== "object" || !req.id || !req.action) return;
  if (req.id === lastHandledReqId) return;
  const prev = await typora.storage.get(RES_KEY).catch(() => null);
  if (prev && prev.id === req.id && prev.status !== "running") {
    lastHandledReqId = req.id;
    return;
  }
  lastHandledReqId = req.id;

  const config = cfg();
  const setProgress = (stage) =>
    typora.storage.set(RES_KEY, { id: req.id, action: req.action, status: "running", stage, updatedAt: Date.now() });

  try {
    if (req.action === "scan") {
      if (typeof req.payload?.activeFile === "string") lastActiveFile = req.payload.activeFile;
      const data = await publishScan(lastActiveFile);
      await typora.storage.set(RES_KEY, { id: req.id, action: "scan", status: "done", data, updatedAt: Date.now() });
      return;
    }

    await setProgress(msg(config.language, "Working…", "处理中…"));
    const folder = await requireFolder(config.language);
    if (req.workspace && req.workspace !== folder) {
      throw new Error(msg(config.language, "Workspace changed; refresh the panel and try again.", "当前工作区已变更，请刷新面板后重试。"));
    }

    let data;
    if (req.action === "init") data = await doInit(folder);
    else if (req.action === "rebuild_index") data = await doRebuildIndex(folder);
    else if (req.action === "apply_plan") data = await doApplyPlan(folder, req.payload || {});
    else if (req.action === "ingest") data = await doIngest(folder, req.payload || {}, setProgress);
    else if (req.action === "query") data = await doQuery(folder, req.payload || {}, setProgress);
    else if (req.action === "compound") data = await doCompound(folder, req.payload || {}, setProgress);
    else if (req.action === "ai_lint") data = await doAiLint(folder, setProgress);
    else throw new Error(msg(config.language, `Unknown action: ${req.action}`, `未知操作：${req.action}`));

    await typora.storage.set(RES_KEY, { id: req.id, action: req.action, status: "done", data, updatedAt: Date.now() });
  } catch (err) {
    await typora.storage.set(RES_KEY, {
      id: req.id,
      action: req.action,
      status: "error",
      error: err?.message || String(err),
      updatedAt: Date.now(),
    });
  }
}

function checkPendingRequest() {
  if (activeReqPromise) return;
  activeReqPromise = (async () => {
    try {
      const req = await typora.storage.get(REQ_KEY);
      if (req) await handleBridgeRequest(req);
    } catch (err) {
      console.error("LLM Wiki poll error:", err);
    } finally {
      activeReqPromise = null;
    }
  })();
}

async function confirmAndApply(folder, plan, lang) {
  const lines = plan.operations.map((o) => {
    const tag = plan.existingPaths.includes(o.path) ? msg(lang, "update", "更新") : msg(lang, "new", "新建");
    return `• [${tag}] ${o.path}${o.reason ? ` — ${o.reason}` : ""}`;
  });
  const ok = await typora.ui.confirm(
    `${plan.summary}\n\n${msg(lang, "Files to write (backups saved to .wiki-history/):", "即将写入以下文件（旧版本备份到 .wiki-history/）：")}\n${lines.join("\n")}`,
  );
  if (!ok) {
    await typora.ui.toast(msg(lang, "Cancelled.", "已取消写入。"));
    return null;
  }
  const applied = await doApplyPlan(folder, plan);
  await typora.ui.toast(msg(lang, `Wrote ${applied.applied.length} file(s).`, `已写入 ${applied.applied.length} 个文件。`));
  return applied;
}

const COMMANDS = {
  async init() {
    const config = cfg();
    const folder = await requireFolder(config.language);
    const res = await doInit(folder);
    await typora.ui.toast(
      res.created.length
        ? msg(config.language, `Initialized: ${res.created.join(", ")}`, `已初始化：${res.created.join(", ")}`)
        : msg(config.language, "LLM Wiki is already initialized.", "LLM Wiki 已初始化。"),
    );
  },

  async ingest() {
    const config = cfg();
    const folder = await requireFolder(config.language);
    const scan = await scanWorkspace(typora.workspace, folder, config, lastActiveFile);
    const items = [
      { label: msg(config.language, "Active document", "当前打开的文档"), value: "__ACTIVE__" },
      ...scan.rawFiles
        .filter((f) => f.isText)
        .map((f) => ({
          label: f.relPath,
          description: f.ingested ? msg(config.language, "ingested", "已收录") : msg(config.language, "pending", "待收录"),
          value: f.relPath,
        })),
    ];
    const picked = await typora.ui.quickPick(items, {
      placeholder: msg(config.language, "Choose a source to ingest", "选择要收录编译的资料"),
    });
    if (!picked) return;
    const choice = typeof picked === "string" ? picked : picked.value;
    const instructions = await typora.ui.input({
      prompt: msg(config.language, "Focus instructions (optional)", "补充编译重点（可选）"),
      placeholder: msg(config.language, "Leave blank to compile everything", "留空则按默认规则全量编译"),
    });
    await typora.ui.toast(msg(config.language, "Compiling source with AI…", "正在调用 AI 编译资料…"));
    const res = await doIngest(folder, {
      useActiveDoc: choice === "__ACTIVE__",
      rawRelPath: choice === "__ACTIVE__" ? "" : choice,
      instructions: typeof instructions === "string" ? instructions : "",
    });
    if (res.status === "preview") {
      await confirmAndApply(folder, res.plan, config.language);
    } else {
      await typora.ui.toast(msg(config.language, `Wrote ${res.applied.applied.length} file(s).`, `已写入 ${res.applied.applied.length} 个文件。`));
    }
  },

  async query() {
    const config = cfg();
    const folder = await requireFolder(config.language);
    const question = await typora.ui.input({
      prompt: msg(config.language, "Ask your LLM Wiki", "向 LLM Wiki 提问"),
      placeholder: msg(config.language, "Type a question…", "输入你的问题…"),
    });
    if (!question?.trim()) return;
    await typora.ui.toast(msg(config.language, "Querying wiki…", "正在检索 Wiki…"));
    const res = await doQuery(folder, { question: question.trim() });
    const save = await typora.ui.confirm(
      `${res.answer.slice(0, 700)}${res.answer.length > 700 ? "\n…" : ""}\n\n${msg(config.language, "Compound this answer back into the wiki?", "是否将此回答沉淀写回 Wiki？")}`,
    );
    if (save) {
      const comp = await doCompound(folder, { question: res.question, answer: res.answer });
      if (comp.status === "preview") {
        await confirmAndApply(folder, comp.plan, config.language);
      } else {
        await typora.ui.toast(msg(config.language, `Wrote ${comp.applied.applied.length} file(s).`, `已写入 ${comp.applied.applied.length} 个文件。`));
      }
    }
  },

  async lint() {
    const config = cfg();
    const folder = await requireFolder(config.language);
    const scan = await publishScan(lastActiveFile);
    const l = scan.lint;
    const summary = msg(
      config.language,
      `${scan.wikiPages.length} pages | ${l.pendingRaw.length} pending | ${l.brokenLinks.length} broken | ${l.orphanPages.length} orphans | ${l.unindexedPages.length} unindexed`,
      `Wiki ${scan.wikiPages.length} 页 | 待收录 ${l.pendingRaw.length} | 断链 ${l.brokenLinks.length} | 孤立 ${l.orphanPages.length} | 未索引 ${l.unindexedPages.length}`,
    );
    const runAi = await typora.ui.confirm(
      `${summary}\n\n${msg(
        config.language,
        "Run an AI semantic audit (contradictions, thin pages, missing cross-links) with your configured model?",
        "是否调用已配置的 AI 模型进行深度语义体检（矛盾、内容单薄、缺失交叉链接）？",
      )}`,
    );
    if (!runAi) return;
    await typora.ui.toast(msg(config.language, "Running AI semantic audit…", "AI 正在进行深度语义体检…"));
    const res = await doAiLint(folder);
    if (res.plan) await confirmAndApply(folder, res.plan, config.language);
    else await typora.ui.toast(res.summary || msg(config.language, "AI audit complete.", "AI 体检完成。"));
  },

  async rebuildIndex() {
    const config = cfg();
    const folder = await requireFolder(config.language);
    const res = await doRebuildIndex(folder);
    await typora.ui.toast(
      res.added.length
        ? msg(config.language, `Added ${res.added.length} page(s) to index.md.`, `已补充 ${res.added.length} 篇页面到 index.md。`)
        : msg(config.language, "index.md is already up to date.", "index.md 已包含全部页面。"),
    );
    if (res.added.length) {
      await typora.storage.set(OPEN_KEY, { id: String(Date.now()), path: `${toPosix(folder).replace(/\/+$/, "")}/index.md` });
    }
  },
};

export function activate(ctx) {
  for (const [id, fn] of Object.entries(COMMANDS)) {
    const d = typora.commands.register(id, async () => {
      try {
        await fn();
      } catch (err) {
        await typora.ui.toast(err?.message || String(err));
      }
    });
    if (d) ctx.subscriptions.push(d);
  }

  const storageSub = typora.storage.onDidChange((changed) => {
    const keys = Array.isArray(changed) ? changed : changed?.keys;
    if (!keys || keys.includes(REQ_KEY)) checkPendingRequest();
  });
  if (storageSub) ctx.subscriptions.push(storageSub);

  const settingsSub = typora.settings.onDidChange(() => {
    publishScan().catch(() => {});
  });
  if (settingsSub) ctx.subscriptions.push(settingsSub);

  // Typora 2.0 beta does not always push storage.changed into running workers.
  pollTimer = setInterval(checkPendingRequest, 350);
  ctx.subscriptions.push({
    dispose() {
      if (pollTimer !== null) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    },
  });

  publishScan().catch(() => {});
  checkPendingRequest();
}

export function deactivate() {
  if (pollTimer !== null) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}
