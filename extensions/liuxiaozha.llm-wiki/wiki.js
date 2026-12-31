// Pure-JS read-only scanner, link resolver, context loader, and template
// generator for the LLM Wiki extension. Uses only typora.workspace (read-only).

const IGNORE_DIRS = new Set([".git", ".wiki-history", ".obsidian", ".trash", "node_modules", "__pycache__"]);
const TEXT_EXTS = new Set([
  ".md", ".markdown", ".txt", ".csv", ".json", ".yaml", ".yml",
  ".toml", ".html", ".htm", ".xml", ".rst", ".org", ".tex",
]);

const FENCE_RE = /^(```|~~~)/;
const INLINE_CODE_RE = /`[^`\n]+`/g;
const WIKILINK_RE = /\[\[([^\[\]\n]+)\]\]/g;
const MDLINK_RE = /(?<!!)\[([^\[\]]*)\]\(([^)\n]+)\)/g;
const FRONTMATTER_RE = /^---\s*\r?\n([\s\S]*?)\r?\n---\s*(?:\r?\n|$)/;
const H1_RE = /^#\s+(.+?)\s*$/m;
const LOG_HEADING_RE = /^##\s+\[(.+?)\]\s*(.*)$/gm;
const EXTERNAL_SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

export function toPosix(p) {
  return String(p || "").replace(/\\/g, "/");
}

export function cleanDirName(name, fallback) {
  if (typeof name !== "string") return fallback;
  const s = toPosix(name).trim().replace(/^\/+|\/+$/g, "");
  if (!s || s === "." || s === ".." || s.split("/").includes("..")) return fallback;
  return s;
}

export function resolveLang(setting, locale) {
  if (setting === "en" || setting === "zh-CN") return setting;
  return String(locale || "").toLowerCase().startsWith("zh") ? "zh-CN" : "en";
}

export function nowStamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function todayDate() {
  return nowStamp().slice(0, 10);
}

export function getConfig(rawSettings, locale) {
  const all = rawSettings || {};
  return {
    rawDir: cleanDirName(all.rawDir, "raw"),
    wikiDir: cleanDirName(all.wikiDir, "wiki"),
    schemaFile: cleanDirName(all.schemaFile, "WIKI.md"),
    language: resolveLang(all.language, locale),
    autoConfirmWrite: all.autoConfirmWrite === true,
  };
}

function extname(p) {
  const base = p.split("/").pop() || "";
  const idx = base.lastIndexOf(".");
  return idx >= 0 ? base.slice(idx).toLowerCase() : "";
}

function stemOf(p) {
  const base = p.split("/").pop() || "";
  const idx = base.lastIndexOf(".");
  return idx > 0 ? base.slice(0, idx) : base;
}

function dirnamePosix(p) {
  const idx = p.lastIndexOf("/");
  return idx >= 0 ? p.slice(0, idx) : "";
}

function basenamePosix(p) {
  const idx = p.lastIndexOf("/");
  return idx >= 0 ? p.slice(idx + 1) : p;
}

function normPosixPath(p) {
  const parts = [];
  for (const seg of toPosix(p).split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") parts.pop();
    else parts.push(seg);
  }
  return parts.join("/");
}

function safeDecode(s) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function hasPathToken(haystackLower, tokenLower) {
  if (!tokenLower) return false;
  const re = new RegExp(`(?<![a-z0-9._/-])${escapeRegExp(tokenLower)}(?![a-z0-9._-])`);
  return re.test(haystackLower);
}

function hasFilenameToken(haystackLower, baseLower) {
  if (!baseLower) return false;
  const re = new RegExp(`(?<![a-z0-9_-])${escapeRegExp(baseLower)}(?![a-z0-9._-])`);
  return re.test(haystackLower);
}

export function isPageCited(answerText, relPath) {
  const ansLower = String(answerText || "").toLowerCase();
  if (!ansLower || !relPath) return false;
  const relLower = toPosix(relPath).toLowerCase();
  const encLower = encodeURI(relLower).toLowerCase();
  const baseLower = basenamePosix(relLower);
  const stemLower = stemOf(relLower);
  return (
    hasPathToken(ansLower, relLower) ||
    hasPathToken(ansLower, encLower) ||
    hasPathToken(ansLower, baseLower) ||
    (stemLower.length >= 2 &&
      (ansLower.includes(`[[${stemLower}]]`) ||
        ansLower.includes(`[[${stemLower}|`) ||
        ansLower.includes(`[[${stemLower}#`)))
  );
}

function toRelPath(wsNorm, absPath) {
  const norm = toPosix(absPath);
  if (!norm.startsWith(wsNorm + "/")) return null;
  const rel = norm.slice(wsNorm.length + 1);
  if (!rel || rel.split("/").some((seg) => seg === ".." || seg.startsWith(".") || IGNORE_DIRS.has(seg))) {
    return null;
  }
  return rel;
}

function parseFrontmatter(text) {
  const clean = text.replace(/^\uFEFF/, "");
  const m = FRONTMATTER_RE.exec(clean);
  if (!m) return { meta: {}, body: clean };
  const body = clean.slice(m[0].length);
  const meta = {};
  let listKey = null;
  for (const line of m[1].split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    const itemMatch = /^\s+-\s+(.*)$/.exec(line);
    if (itemMatch && listKey) {
      meta[listKey].push(itemMatch[1].trim().replace(/^["']|["']$/g, ""));
      continue;
    }
    const kv = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (!kv) {
      listKey = null;
      continue;
    }
    const key = kv[1].trim();
    const val = kv[2].trim();
    if (!val) {
      meta[key] = [];
      listKey = key;
    } else if (val.startsWith("[") && val.endsWith("]")) {
      const inner = val.slice(1, -1).trim();
      meta[key] = inner ? inner.split(",").map((x) => x.trim().replace(/^["']|["']$/g, "")).filter(Boolean) : [];
      listKey = null;
    } else {
      meta[key] = val.replace(/^["']|["']$/g, "");
      listKey = null;
    }
  }
  return { meta, body };
}

function stripCode(text) {
  const out = [];
  let inFence = false;
  let fence = "";
  for (const line of text.split(/\r?\n/)) {
    const m = FENCE_RE.exec(line.trimStart());
    if (m) {
      if (!inFence) {
        inFence = true;
        fence = m[1];
      } else if (m[1] === fence) {
        inFence = false;
        fence = "";
      }
      out.push("");
      continue;
    }
    out.push(inFence ? "" : line.replace(INLINE_CODE_RE, ""));
  }
  return out.join("\n");
}

function extractLinks(textWithoutFm) {
  const cleaned = stripCode(textWithoutFm);
  const links = [];
  for (const m of cleaned.matchAll(WIKILINK_RE)) {
    const inner = m[1].trim();
    if (!inner) continue;
    const target = inner.split("|")[0].split("#")[0].trim();
    if (target) links.push({ kind: "wiki", target, raw: m[0] });
  }
  for (const m of cleaned.matchAll(MDLINK_RE)) {
    let href = m[2].trim();
    if (!href) continue;
    href = href.split(/\s+["']/)[0].trim().replace(/^<|>$/g, "");
    if (!href || href.startsWith("#") || EXTERNAL_SCHEME_RE.test(href)) continue;
    const target = safeDecode(href.split("#")[0].split("?")[0].trim());
    if (target) links.push({ kind: "md", target, raw: m[0] });
  }
  return links;
}

function parseRecentLogs(logText, limit = 10) {
  const clean = logText.replace(/^\uFEFF/, "");
  const matches = [...clean.matchAll(LOG_HEADING_RE)];
  const entries = [];
  for (let i = 0; i < matches.length; i++) {
    const m = matches[i];
    const start = m.index + m[0].length;
    const end = i + 1 < matches.length ? matches[i + 1].index : clean.length;
    entries.push({
      timestamp: m[1].trim(),
      title: m[2].trim(),
      body: clean.slice(start, end).trim().slice(0, 400),
    });
  }
  entries.reverse();
  return entries.slice(0, limit);
}

function buildResolver(wikiPages, allRelPaths) {
  const relLower = new Map();
  for (const rp of allRelPaths) relLower.set(rp.toLowerCase(), rp);
  const stemMap = new Map();
  const baseMap = new Map();
  for (const p of wikiPages) {
    const s = stemOf(p.relPath).toLowerCase();
    const b = basenamePosix(p.relPath).toLowerCase();
    if (!stemMap.has(s)) stemMap.set(s, []);
    stemMap.get(s).push(p.relPath);
    if (!baseMap.has(b)) baseMap.set(b, []);
    baseMap.get(b).push(p.relPath);
  }
  return (fromRel, kind, target) => {
    const t = toPosix(target).trim();
    if (!t) return null;
    const fromDir = dirnamePosix(fromRel);
    const candidates = t.startsWith("/")
      ? [normPosixPath(t.slice(1))]
      : [normPosixPath(fromDir ? `${fromDir}/${t}` : t), normPosixPath(t)];
    for (const c of [...candidates]) {
      if (!/\.(md|markdown)$/i.test(c)) candidates.push(`${c}.md`);
    }
    for (const c of candidates) {
      const hit = relLower.get(c.toLowerCase());
      if (hit) return hit;
    }
    if (kind === "wiki" || !t.includes("/")) {
      const tl = basenamePosix(t).toLowerCase();
      if (baseMap.has(tl)) return baseMap.get(tl)[0];
      const ts = stemOf(t).toLowerCase();
      if (stemMap.has(ts)) return stemMap.get(ts)[0];
      if (stemMap.has(tl)) return stemMap.get(tl)[0];
    }
    return null;
  };
}

export async function scanWorkspace(workspaceApi, folder, cfg, activeFile = "") {
  const wsNorm = toPosix(folder).replace(/\/+$/, "");
  const allAbs = await workspaceApi.listFiles(folder);
  const relToAbs = new Map();
  for (const abs of allAbs) {
    const rel = toRelPath(wsNorm, abs);
    if (rel) relToAbs.set(rel, abs);
  }

  const rawPrefix = `${cfg.rawDir}/`;
  const wikiPrefix = `${cfg.wikiDir}/`;
  const schemaAbs = relToAbs.get(cfg.schemaFile) || "";
  const indexAbs = relToAbs.get("index.md") || "";
  const logAbs = relToAbs.get("log.md") || "";

  const wikiRelList = [];
  const rawRelList = [];
  for (const rel of relToAbs.keys()) {
    if (rel.startsWith(wikiPrefix) && /\.(md|markdown)$/i.test(rel)) wikiRelList.push(rel);
    else if (rel.startsWith(rawPrefix)) rawRelList.push(rel);
  }
  wikiRelList.sort();
  rawRelList.sort();

  const initialized = Boolean(indexAbs && (wikiRelList.length || rawRelList.length || schemaAbs));
  const readSafe = async (abs) => {
    if (!abs) return "";
    try {
      return await workspaceApi.readFile(abs);
    } catch {
      return "";
    }
  };

  const logText = await readSafe(logAbs);
  const indexText = await readSafe(indexAbs);
  const pageTexts = new Map();
  const sourceExact = new Set();
  const sourceBare = new Set();
  const wikiPages = [];

  for (const rel of wikiRelList) {
    const abs = relToAbs.get(rel);
    const text = await readSafe(abs);
    pageTexts.set(rel, text);
    const { meta, body } = parseFrontmatter(text);
    const h1 = H1_RE.exec(body);
    const title = typeof meta.title === "string" && meta.title.trim() ? meta.title.trim() : h1 ? h1[1].trim() : stemOf(rel);
    const tags = Array.isArray(meta.tags) ? meta.tags.map(String) : meta.tags ? [String(meta.tags)] : [];
    const sources = Array.isArray(meta.sources) ? meta.sources.map(String) : meta.sources ? [String(meta.sources)] : [];
    for (const s of sources) {
      const sn = toPosix(s).trim().replace(/^\.\//, "").toLowerCase();
      if (!sn) continue;
      sourceExact.add(sn);
      if (!sn.includes("/")) sourceBare.add(sn);
    }
    const wordCount = body.replace(/\s+/g, "").length;
    wikiPages.push({
      relPath: rel,
      absPath: abs,
      title,
      tags,
      sources,
      wordCount,
      outgoingRaw: extractLinks(body),
      outgoingLinks: [],
    });
  }

  const resolve = buildResolver(wikiPages, new Set(relToAbs.keys()));
  const wikiRelSet = new Set(wikiRelList);
  const incomingWiki = new Map(wikiRelList.map((r) => [r, new Set()]));
  const incomingAny = new Map();
  const brokenLinks = [];

  for (const page of wikiPages) {
    const out = new Set();
    for (const lnk of page.outgoingRaw) {
      const target = resolve(page.relPath, lnk.kind, lnk.target);
      if (!target) {
        brokenLinks.push({ fromRel: page.relPath, fromAbs: page.absPath, target: lnk.target, raw: lnk.raw });
        continue;
      }
      out.add(target);
      if (target !== page.relPath) {
        if (wikiRelSet.has(target)) incomingWiki.get(target).add(page.relPath);
        if (!incomingAny.has(target)) incomingAny.set(target, []);
        incomingAny.get(target).push({ fromRel: page.relPath, fromAbs: page.absPath, title: page.title, raw: lnk.raw });
      }
    }
    page.outgoingLinks = [...out].sort();
    delete page.outgoingRaw;
  }

  const indexLinks = new Set();
  const indexLower = indexText.replace(/^\uFEFF/, "").toLowerCase();
  if (indexText) {
    for (const lnk of extractLinks(indexText)) {
      const target = resolve("index.md", lnk.kind, lnk.target);
      if (target) indexLinks.add(target);
    }
  }

  const orphanPages = [];
  const unindexedPages = [];
  const stubPages = [];
  for (const page of wikiPages) {
    const rp = page.relPath;
    const rpLower = rp.toLowerCase();
    const rpEnc = encodeURI(rp).toLowerCase();
    const baseLower = basenamePosix(rp).toLowerCase();
    const stemLower = stemOf(rp).toLowerCase();
    if ((incomingWiki.get(rp)?.size ?? 0) === 0) {
      orphanPages.push({ relPath: rp, absPath: page.absPath, title: page.title });
    }
    const inIndex =
      indexLinks.has(rp) ||
      hasPathToken(indexLower, rpLower) ||
      hasPathToken(indexLower, rpEnc) ||
      hasFilenameToken(indexLower, baseLower) ||
      (stemLower.length >= 2 && (indexLower.includes(`[[${stemLower}]]`) || indexLower.includes(`[[${stemLower}|`)));
    if (!inIndex) unindexedPages.push({ relPath: rp, absPath: page.absPath, title: page.title });
    if (page.wordCount < 60) {
      stubPages.push({ relPath: rp, absPath: page.absPath, title: page.title, wordCount: page.wordCount });
    }
  }

  const logLower = logText.replace(/^\uFEFF/, "").toLowerCase();
  const rawFiles = rawRelList.map((rel) => {
    const name = basenamePosix(rel);
    const relLower = rel.toLowerCase();
    const relEnc = encodeURI(rel).toLowerCase();
    const nameLower = name.toLowerCase();
    const ingested =
      sourceExact.has(relLower) ||
      sourceBare.has(nameLower) ||
      hasPathToken(logLower, relLower) ||
      hasPathToken(logLower, relEnc) ||
      (nameLower.length >= 4 && hasFilenameToken(logLower, nameLower));
    return {
      relPath: rel,
      absPath: relToAbs.get(rel),
      name,
      isText: TEXT_EXTS.has(extname(rel)),
      ingested,
    };
  });
  const pendingRaw = rawFiles.filter((f) => f.isText && !f.ingested);

  const activeRel = activeFile ? toRelPath(wsNorm, activeFile) || "" : "";
  const backlinks = [];
  if (activeRel) {
    const seen = new Set();
    for (const item of incomingAny.get(activeRel) || []) {
      if (!seen.has(item.fromRel)) {
        seen.add(item.fromRel);
        backlinks.push(item);
      }
    }
    const baseLower = basenamePosix(activeRel).toLowerCase();
    const stemLower = stemOf(activeRel).toLowerCase();
    if (baseLower && stemLower) {
      for (const page of wikiPages) {
        if (page.relPath === activeRel || seen.has(page.relPath)) continue;
        const txt = (pageTexts.get(page.relPath) || "").toLowerCase();
        if (hasFilenameToken(txt, baseLower) || txt.includes(`[[${stemLower}]]`) || txt.includes(`[[${stemLower}|`)) {
          seen.add(page.relPath);
          backlinks.push({ fromRel: page.relPath, fromAbs: page.absPath, title: page.title, raw: baseLower });
        }
      }
    }
  }

  return {
    workspace: folder,
    rawDir: cfg.rawDir,
    wikiDir: cfg.wikiDir,
    schemaFile: cfg.schemaFile,
    uiLang: cfg.language,
    initialized,
    schemaPath: schemaAbs,
    indexPath: indexAbs,
    logPath: logAbs,
    rawFiles,
    wikiPages,
    activeRel,
    backlinks,
    lint: { brokenLinks, orphanPages, unindexedPages, stubPages, pendingRaw },
    recentLogs: parseRecentLogs(logText, 10),
    updatedAt: Date.now(),
  };
}

export async function readContextFiles(workspaceApi, folder, relPaths, maxChars = 85000) {
  const wsNorm = toPosix(folder).replace(/\/+$/, "");
  const files = [];
  let total = 0;
  for (const rp of relPaths) {
    const clean = toPosix(rp).trim().replace(/^\.\//, "");
    if (!clean || clean.startsWith("/") || clean.split("/").includes("..")) continue;
    const ext = extname(clean);
    if (ext && !TEXT_EXTS.has(ext)) continue;
    const remaining = maxChars - total;
    if (remaining <= 0) break;
    try {
      const abs = `${wsNorm}/${clean}`;
      let content = await workspaceApi.readFile(abs);
      let truncated = false;
      if (content.length > remaining) {
        content = content.slice(0, remaining);
        truncated = true;
      }
      total += content.length;
      files.push({ path: clean, content, truncated });
    } catch {
      // Missing or unreadable file; skip.
    }
  }
  return { files, totalChars: total };
}

export function rankWikiPages(wikiPages, queryText, limit = 10) {
  if (wikiPages.length <= limit) return wikiPages;
  const words = new Set();
  const s = String(queryText || "").toLowerCase();
  for (const m of s.matchAll(/[a-z0-9][a-z0-9_-]{1,}/g)) words.add(m[0]);
  for (const m of s.matchAll(/[\u4e00-\u9fff]{2,}/g)) {
    const seg = m[0];
    if (seg.length <= 4) words.add(seg);
    for (let i = 0; i < seg.length - 1 && words.size < 200; i++) words.add(seg.slice(i, i + 2));
  }
  return wikiPages
    .map((page) => {
      const hay = `${page.title} ${page.relPath} ${page.tags.join(" ")} ${page.sources.join(" ")}`.toLowerCase();
      let score = 0;
      for (const tok of words) if (hay.includes(tok)) score += tok.length >= 3 ? 3 : 1;
      return { page, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.page);
}

export function defaultTemplates(lang, rawDir, wikiDir, schemaFile) {
  const today = todayDate();
  const stamp = nowStamp();
  if (lang === "zh-CN") {
    return {
      schema: [
        `# LLM Wiki 规范 (${schemaFile})`,
        "",
        "本目录采用卡帕西（Andrej Karpathy）提出的 **LLM Wiki** 模式：由 LLM 持续编译维护一张互联的 Markdown 知识网络。",
        "",
        "## 三层结构",
        `1. \`${rawDir}/\` — 只读原始资料层。收录时绝不修改原始文件。`,
        `2. \`${wikiDir}/\` — 维基知识层（概念页、实体页、综述与对比）。`,
        `3. \`${schemaFile}\` + \`index.md\` + \`log.md\` — 规范、索引与变更日志。`,
        "",
        "## 页面格式",
        "```yaml",
        "---",
        "title: 页面标题",
        "tags: [概念]",
        `sources: [${rawDir}/example.md]`,
        `updated: ${today}`,
        "---",
        "```",
        "",
      ].join("\n"),
      index: [
        "# Wiki 目录索引",
        "",
        `> 收录 \`${wikiDir}/\` 下所有已编译页面的目录，由 Ingest / 问答沉淀 / Lint 维护。`,
        "",
        "## 核心入口",
        `- [规范文档 (${schemaFile})](${schemaFile})`,
        "- [变更日志 (log.md)](log.md)",
        "",
        "## 知识页面",
        "<!-- LLM Wiki entries live below -->",
        "",
      ].join("\n"),
      log: [
        "# Wiki 变更日志",
        "",
        `## [${stamp}] init | 初始化 LLM Wiki`,
        `- 创建 \`${rawDir}/\`、\`${wikiDir}/\`、\`${schemaFile}\`、\`index.md\`、\`log.md\`。`,
        "",
      ].join("\n"),
    };
  }
  return {
    schema: [
      `# LLM Wiki Schema (${schemaFile})`,
      "",
      "This workspace follows Andrej Karpathy's **LLM Wiki** pattern: a living network of Markdown pages compiled and maintained by an LLM.",
      "",
      "## Three Layers",
      `1. \`${rawDir}/\` — Immutable raw sources. Never modify or delete source files during Ingest.`,
      `2. \`${wikiDir}/\` — LLM-maintained wiki pages (concepts, entities, syntheses, comparisons).`,
      `3. \`${schemaFile}\` + \`index.md\` + \`log.md\` — Schema rules, catalog, and chronological log.`,
      "",
      "## Page Format",
      "```yaml",
      "---",
      "title: Page Title",
      "tags: [concept]",
      `sources: [${rawDir}/example.md]`,
      `updated: ${today}`,
      "---",
      "```",
      "",
    ].join("\n"),
    index: [
      "# Wiki Index",
      "",
      `> Catalog of all compiled pages in \`${wikiDir}/\`. Updated by Ingest, Query Compound, and Lint.`,
      "",
      "## Overview",
      `- [Schema (${schemaFile})](${schemaFile})`,
      "- [Change Log (log.md)](log.md)",
      "",
      "## Pages",
      "<!-- LLM Wiki entries live below -->",
      "",
    ].join("\n"),
    log: [
      "# Wiki Change Log",
      "",
      `## [${stamp}] init | Initialized LLM Wiki`,
      `- Created \`${rawDir}/\`, \`${wikiDir}/\`, \`${schemaFile}\`, \`index.md\`, and \`log.md\`.`,
      "",
    ].join("\n"),
  };
}

export function buildRebuildIndexOp(scan, existingIndexText, lang) {
  const unindexed = scan.lint?.unindexedPages || [];
  if (!unindexed.length) return null;
  const lines = unindexed.map((p) => `- [${p.title}](${encodeURI(p.relPath)})`);
  const base = existingIndexText || (lang === "zh-CN" ? "# Wiki 目录索引\n\n## 知识页面\n" : "# Wiki Index\n\n## Pages\n");
  const sep = base.endsWith("\n") ? "" : "\n";
  const header = base.includes("## Pages") || base.includes("## 知识页面")
    ? ""
    : lang === "zh-CN" ? "\n## 知识页面\n" : "\n## Pages\n";
  const content = `${base}${sep}${header}${lines.join("\n")}\n`;
  const stamp = nowStamp();
  const list = unindexed.map((p) => p.relPath).join(", ");
  const logEntry = lang === "zh-CN"
    ? `## [${stamp}] lint | 补全 index.md\n- 自动添加 ${unindexed.length} 篇未索引页面：${list}`
    : `## [${stamp}] lint | Rebuild index.md\n- Added ${unindexed.length} unindexed page(s): ${list}`;
  return {
    added: unindexed.map((p) => p.relPath),
    operations: [{ op: "write", path: "index.md", content }],
    logEntry,
  };
}
