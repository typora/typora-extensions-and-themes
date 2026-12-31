// Detail panel UI for LLM Wiki. Communicates strictly through typora.view
// storage and openFile; scanning and AI jobs execute in main.js.

(() => {
  const view = window.typora?.view;
  const REQ_KEY = "wiki.req";
  const RES_KEY = "wiki.res";
  const SCAN_KEY = "wiki.scan";
  const OPEN_KEY = "wiki.open";

  const I18N = {
    en: {
      tabOverview: "Overview",
      tabIngest: "Ingest",
      tabQuery: "Query",
      tabLint: "Lint",
      openFolderHint: "Open a folder in Typora (File → Open Folder) to start using LLM Wiki.",
      waitingScan: "Scanning workspace…",
      clickRefresh: "Click ↻ to scan workspace.",
      welcomeTitle: "Welcome to LLM Wiki",
      welcomeRaw: "immutable raw sources",
      welcomeWiki: "LLM-compiled wiki pages",
      initBtn: "Initialize LLM Wiki",
      statPages: "Pages",
      statPending: "Pending",
      statBroken: "Broken",
      statOrphan: "Orphans",
      backlinksTitle: "Backlinks",
      noBacklinks: "No wiki pages link here yet.",
      openDocForBacklinks: "Open a note to see its backlinks.",
      logsTitle: "Recent Log",
      noLogs: "No changes recorded yet.",
      sourcesTitle: "Sources",
      useActive: "Active Doc",
      untitled: "Untitled",
      unsavedDoc: "Unsaved active document",
      emptyRaw: "folder is empty. Drop Markdown/text files here or ingest the active document.",
      ingested: "ingested",
      pending: "pending",
      nonText: "binary",
      nonTextErr: "Only plain-text files (Markdown, TXT, etc.) can be ingested directly.",
      notesTitle: "Focus Instructions (optional)",
      notesPlaceholder: "e.g., highlight architecture trade-offs and link existing concepts",
      ingestBtn: "Compile into Wiki",
      queryTitle: "Ask Your Wiki",
      queryPlaceholder: "Ask a question across your compiled pages…",
      queryBtn: "Ask Wiki",
      queryEmpty: "Enter a question first.",
      answerTitle: "Answer",
      citedTitle: "Cited pages:",
      compoundBtn: "Compound into Wiki",
      rebuildIndexBtn: "Rebuild index.md",
      aiLintBtn: "AI Health Audit",
      aiReportTitle: "AI Audit Report",
      brokenTitle: "Broken Links",
      noBroken: "No broken links found.",
      missing: "missing",
      unindexedTitle: "Unindexed Pages",
      noUnindexed: "All pages are listed in index.md.",
      unindexed: "unindexed",
      orphanTitle: "Orphan Pages",
      noOrphan: "No orphan pages.",
      stubTitle: "Short Stubs (<60 chars)",
      noStub: "No short stubs.",
      previewTitle: "Change Preview",
      update: "update",
      create: "new",
      confirmWrite: "Apply Changes",
      cancel: "Cancel",
      logAppend: "Append to log.md:",
      working: "Working…",
      busy: "Another job is running:",
      workerTimeout: "Background worker did not respond. Reopen Typora and try again.",
      aiTimeout: "AI request timed out after 180 seconds.",
      initDone: "Initialized:",
      initExists: "LLM Wiki is already initialized.",
      rebuilt: "Added {n} page(s) to index.md.",
      indexOk: "index.md already lists all pages.",
      previewReady: "Generated {n} proposed change(s). Review and apply below.",
      wrote: "Wrote {n} file(s).",
      backupAt: " Backup:",
      answerReady: "Answer ready.",
      auditReady: "AI audit complete.",
      openFail: "Could not open file:",
    },
    "zh-CN": {
      tabOverview: "总览",
      tabIngest: "收录",
      tabQuery: "问答",
      tabLint: "体检",
      openFolderHint: "请先在 Typora 中打开一个文件夹（文件 → 打开文件夹），再使用 LLM Wiki。",
      waitingScan: "正在扫描工作区…",
      clickRefresh: "点击右上角 ↻ 扫描工作区。",
      welcomeTitle: "欢迎使用 LLM Wiki",
      welcomeRaw: "只读原始资料",
      welcomeWiki: "LLM 编译维护的维基页面",
      initBtn: "一键初始化 LLM Wiki",
      statPages: "Wiki 页",
      statPending: "待收录",
      statBroken: "断链",
      statOrphan: "孤立页",
      backlinksTitle: "当前文档反链",
      noBacklinks: "暂无 Wiki 页面引用当前文档。",
      openDocForBacklinks: "打开一篇文档以查看反向链接。",
      logsTitle: "最近变更日志",
      noLogs: "暂无变更记录。",
      sourcesTitle: "选择原始资料",
      useActive: "使用当前文档",
      untitled: "未命名",
      unsavedDoc: "当前未保存文档",
      emptyRaw: "目录为空。放入 Markdown/文本资料后刷新，或直接收录当前文档。",
      ingested: "已收录",
      pending: "待收录",
      nonText: "非文本",
      nonTextErr: "该文件不是纯文本格式（如 PDF/图片），请先转为 Markdown 或 TXT 后再收录。",
      notesTitle: "编译指示（可选）",
      notesPlaceholder: "例如：重点提炼架构设计与争议观点，合并到已有页面",
      ingestBtn: "AI 编译收录",
      queryTitle: "向 LLM Wiki 提问",
      queryPlaceholder: "输入你想综合检索或追问的问题…",
      queryBtn: "向 Wiki 提问",
      queryEmpty: "请输入要提问的内容。",
      answerTitle: "回答结果",
      citedTitle: "引用页面：",
      compoundBtn: "将此回答沉淀写回 Wiki",
      rebuildIndexBtn: "一键补全 index.md",
      aiLintBtn: "AI 深度体检",
      aiReportTitle: "AI 深度体检报告",
      brokenTitle: "断链",
      noBroken: "未发现断链。",
      missing: "缺失",
      unindexedTitle: "未索引页",
      noUnindexed: "所有页面均已收录至 index.md。",
      unindexed: "未索引",
      orphanTitle: "孤立页",
      noOrphan: "无孤立页面。",
      stubTitle: "过短占位页 (<60 字)",
      noStub: "无过短占位页。",
      previewTitle: "变更预览",
      update: "更新",
      create: "新建",
      confirmWrite: "确认写入",
      cancel: "取消",
      logAppend: "log.md 追加：",
      working: "处理中…",
      busy: "已有任务执行中：",
      workerTimeout: "后台扩展进程未响应，请重启 Typora 后重试。",
      aiTimeout: "AI 响应超时（超过 180 秒）。",
      initDone: "初始化完成：",
      initExists: "知识库已初始化。",
      rebuilt: "已补全 {n} 篇页面到 index.md。",
      indexOk: "index.md 已包含全部页面。",
      previewReady: "已生成 {n} 项变更预览，请确认后写入。",
      wrote: "已写入 {n} 个文件。",
      backupAt: " 备份于：",
      answerReady: "已根据 Wiki 生成回答。",
      auditReady: "已完成 AI 深度体检。",
      openFail: "打开文件失败：",
    },
  };

  const state = {
    lang: String(navigator.language || "").toLowerCase().startsWith("zh") ? "zh-CN" : "en",
    tab: "overview",
    activeFile: null,
    folder: "",
    scan: null,
    job: null,
    banner: null,
    selectedRaw: "",
    useActiveDoc: false,
    ingestNote: "",
    previewPlan: null,
    expandedOps: new Set(),
    question: "",
    queryResult: null,
    aiLintResult: null,
  };

  let pollTimer = null;
  let pollEpoch = 0;
  let lastOpenId = "";
  let lastScanUpdated = 0;
  let syncInFlight = false;

  const t = (key, vars = {}) => {
    const table = I18N[state.lang] || I18N.en;
    let out = table[key] ?? I18N.en[key] ?? key;
    for (const [k, v] of Object.entries(vars)) out = out.replace(`{${k}}`, String(v));
    return out;
  };

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function applyStaticLabels() {
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      el.textContent = t(el.dataset.i18n);
    });
  }

  function renderMarkdown(md) {
    const src = String(md ?? "").replace(/\u0000/g, "\uFFFD");
    const blocks = [];
    const fenced = src.replace(/```[^\n]*\n([\s\S]*?)```/g, (_, code) => {
      const idx = blocks.push(`<pre><code>${esc(code)}</code></pre>`) - 1;
      return `\u0000BLOCK${idx}\u0000`;
    });
    const inline = (s) => {
      const codes = [];
      const protectedText = String(s).replace(/`([^`\n]+)`/g, (_, code) => {
        const idx = codes.push(`<code>${esc(code)}</code>`) - 1;
        return `\u0000CODE${idx}\u0000`;
      });
      return esc(protectedText)
        .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
        .replace(/\*([^*\n]+)\*/g, "<em>$1</em>")
        .replace(/\u0000CODE(\d+)\u0000/g, (_, i) => codes[Number(i)]);
    };

    const lines = fenced.split(/\r?\n/);
    let html = "";
    let inUl = false;
    const closeUl = () => {
      if (inUl) {
        html += "</ul>";
        inUl = false;
      }
    };
    for (const rawLine of lines) {
      const line = rawLine.trim();
      const bm = /^\u0000BLOCK(\d+)\u0000$/.exec(line);
      if (bm) {
        closeUl();
        html += blocks[Number(bm[1])];
        continue;
      }
      if (!line) {
        closeUl();
        continue;
      }
      if (line.startsWith("### ")) { closeUl(); html += `<h3>${inline(line.slice(4))}</h3>`; }
      else if (line.startsWith("## ")) { closeUl(); html += `<h2>${inline(line.slice(3))}</h2>`; }
      else if (line.startsWith("# ")) { closeUl(); html += `<h1>${inline(line.slice(2))}</h1>`; }
      else if (/^[-*+]\s+/.test(line)) {
        if (!inUl) {
          html += "<ul>";
          inUl = true;
        }
        html += `<li>${inline(line.replace(/^[-*+]\s+/, ""))}</li>`;
      } else {
        closeUl();
        html += `<p>${inline(line)}</p>`;
      }
    }
    closeUl();
    return html;
  }

  function setBanner(kind, text) {
    state.banner = text ? { kind, text } : null;
    const slot = document.getElementById("bannerSlot");
    if (!state.banner) {
      slot.hidden = true;
      slot.innerHTML = "";
      return;
    }
    slot.hidden = false;
    const spin = kind === "running" ? '<span class="spinner"></span>' : "";
    slot.innerHTML = `<div class="banner ${esc(kind)}">${spin}${esc(text)}</div>`;
  }

  async function openPath(absPath) {
    if (!absPath || !view?.openFile) return;
    try {
      await view.openFile(absPath);
    } catch (err) {
      setBanner("error", `${t("openFail")} ${err?.message || err}`);
    }
  }

  function ingestScan(scan) {
    if (!scan || typeof scan !== "object") return;
    if (scan.uiLang === "en" || scan.uiLang === "zh-CN") state.lang = scan.uiLang;
    if (scan.workspace && scan.workspace !== state.folder) {
      state.folder = scan.workspace;
      state.previewPlan = null;
      state.queryResult = null;
      state.aiLintResult = null;
      state.selectedRaw = "";
      state.useActiveDoc = false;
    } else if (!scan.workspace && !state.activeFile?.folder) {
      state.folder = "";
      state.scan = null;
      render();
      return;
    }
    state.scan = scan;
    lastScanUpdated = scan.updatedAt || Date.now();
    if (!state.selectedRaw && !state.useActiveDoc) {
      const firstPending = (scan.lint?.pendingRaw || [])[0];
      if (firstPending) state.selectedRaw = firstPending.relPath;
    }
    render();
  }

  async function syncFromStorage() {
    if (syncInFlight || !view?.storage) return;
    syncInFlight = true;
    try {
      const scan = await view.storage.get(SCAN_KEY);
      if (scan && scan.updatedAt && scan.updatedAt !== lastScanUpdated) ingestScan(scan);
      const openReq = await view.storage.get(OPEN_KEY);
      if (openReq && openReq.id && openReq.id !== lastOpenId && openReq.path) {
        const first = lastOpenId === "";
        lastOpenId = openReq.id;
        if (!first) await openPath(openReq.path);
      }
    } catch {
      // Ignore transient storage reads.
    } finally {
      syncInFlight = false;
    }
  }

  function stopPolling() {
    pollEpoch++;
    if (pollTimer) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
  }

  async function dispatchJob(action, payload = {}) {
    if (state.job) {
      setBanner("running", `${t("busy")} ${state.job.stage || action}`);
      return;
    }
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    state.job = { id, action, stage: t("working") };
    if (action !== "scan") setBanner("running", state.job.stage);
    render();

    try {
      await view.storage.set(REQ_KEY, {
        id,
        action,
        workspace: state.folder,
        payload,
        createdAt: Date.now(),
      });
      Promise.resolve(view?.postMessage?.({ wakeup: true, id })).catch(() => {});
    } catch (err) {
      state.job = null;
      setBanner("error", err?.message || String(err));
      render();
      return;
    }

    stopPolling();
    const epoch = pollEpoch;
    const startedAt = Date.now();
    let ack = false;
    const pollOnce = async () => {
      if (epoch !== pollEpoch || state.job?.id !== id) return;
      try {
        const res = await view.storage.get(RES_KEY);
        if (epoch !== pollEpoch || state.job?.id !== id) return;
        if (!res || res.id !== id) {
          if (!ack && Date.now() - startedAt > 8000) {
            stopPolling();
            state.job = null;
            setBanner("error", t("workerTimeout"));
            render();
            return;
          }
          pollTimer = setTimeout(pollOnce, 250);
          return;
        }
        ack = true;
        if (res.status === "running") {
          state.job.stage = res.stage || t("working");
          if (action !== "scan") setBanner("running", state.job.stage);
          if (Date.now() - startedAt > 180000) {
            stopPolling();
            state.job = null;
            setBanner("error", t("aiTimeout"));
            render();
            return;
          }
          pollTimer = setTimeout(pollOnce, 250);
          return;
        }
        stopPolling();
        state.job = null;
        if (res.status === "error") {
          setBanner("error", res.error || "Error");
          render();
          return;
        }
        handleJobDone(action, res.data);
      } catch (err) {
        if (epoch !== pollEpoch || state.job?.id !== id) return;
        stopPolling();
        state.job = null;
        setBanner("error", err?.message || String(err));
        render();
      }
    };
    pollTimer = setTimeout(pollOnce, 250);
  }

  function handleJobDone(action, data) {
    if (action === "scan") {
      ingestScan(data);
    } else if (action === "init") {
      const created = data?.created || [];
      setBanner("ok", created.length ? `${t("initDone")} ${created.join(", ")}` : t("initExists"));
      syncFromStorage();
    } else if (action === "rebuild_index") {
      const added = data?.added || [];
      setBanner("ok", added.length ? t("rebuilt", { n: added.length }) : t("indexOk"));
      syncFromStorage();
    } else if (action === "ingest" || action === "compound") {
      if (data?.status === "preview" && data.plan) {
        state.previewPlan = data.plan;
        state.expandedOps = new Set(data.plan.operations.slice(0, 1).map((o) => o.path));
        setBanner("ok", t("previewReady", { n: data.plan.operations.length }));
      } else {
        state.previewPlan = null;
        setBanner("ok", t("wrote", { n: data?.applied?.applied?.length || 0 }));
        syncFromStorage();
      }
      render();
    } else if (action === "apply_plan") {
      state.previewPlan = null;
      state.expandedOps.clear();
      const bkp = data?.backupDir ? `${t("backupAt")} ${data.backupDir}` : "";
      setBanner("ok", `${t("wrote", { n: data?.applied?.length || 0 })}${bkp}`);
      syncFromStorage();
    } else if (action === "query") {
      state.queryResult = data;
      setBanner("ok", t("answerReady"));
      render();
    } else if (action === "ai_lint") {
      state.aiLintResult = data;
      if (data?.plan) {
        state.previewPlan = data.plan;
        state.expandedOps = new Set();
      }
      setBanner("ok", data?.summary || t("auditReady"));
      render();
    }
  }

  function renderPreviewDrawer() {
    const plan = state.previewPlan;
    if (!plan) return "";
    const existing = new Set(plan.existingPaths || []);
    const opsHtml = plan.operations
      .map((op) => {
        const isOpen = state.expandedOps.has(op.path);
        const isExisting = existing.has(op.path);
        return `
          <div class="op-item">
            <div class="op-head" data-toggle-op="${esc(op.path)}">
              <span class="op-path">${isOpen ? "▾" : "▸"} <strong>${esc(op.path)}</strong></span>
              <span class="pill ${isExisting ? "pending" : "new"}">${isExisting ? t("update") : t("create")}</span>
            </div>
            ${op.reason ? `<div class="op-reason">${esc(op.reason)}</div>` : ""}
            ${isOpen ? `<pre class="op-code">${esc(op.content)}</pre>` : ""}
          </div>`;
      })
      .join("");
    return `
      <div class="preview-box section-gap">
        <div class="preview-heading">${esc(t("previewTitle"))}</div>
        <div class="preview-summary">${esc(plan.summary)}</div>
        <div>${opsHtml}</div>
        ${plan.logEntry ? `<div class="preview-log">${esc(t("logAppend"))}\n${esc(plan.logEntry)}</div>` : ""}
        <div class="btn-row">
          <button class="btn btn-primary" data-act="confirm-apply" ${state.job ? "disabled" : ""}>${esc(t("confirmWrite"))} (${plan.operations.length})</button>
          <button class="btn" data-act="cancel-apply" ${state.job ? "disabled" : ""}>${esc(t("cancel"))}</button>
        </div>
      </div>`;
  }

  function renderOverview(scan) {
    if (!scan.initialized) {
      return `
        <div class="card section-gap">
          <div class="card-title">${esc(t("welcomeTitle"))}</div>
          <div class="welcome-body">
            • <code>${esc(scan.rawDir)}/</code> — ${esc(t("welcomeRaw"))}<br/>
            • <code>${esc(scan.wikiDir)}/</code> — ${esc(t("welcomeWiki"))}<br/>
            • <code>${esc(scan.schemaFile)}</code> / <code>index.md</code> / <code>log.md</code>
          </div>
          <button class="btn btn-primary btn-block" data-act="init" ${state.job ? "disabled" : ""}>${esc(t("initBtn"))}</button>
        </div>`;
    }
    const l = scan.lint || { brokenLinks: [], orphanPages: [], pendingRaw: [] };
    const backlinks = scan.backlinks || [];
    const logs = scan.recentLogs || [];
    const backlinksHtml = backlinks.length
      ? `<div class="list">${backlinks.map((b) => `<div class="item" data-open="${esc(b.fromAbs)}"><div class="item-main"><div class="item-title">${esc(b.title)}</div><div class="item-sub">${esc(b.fromRel)}</div></div></div>`).join("")}</div>`
      : `<div class="empty">${esc(scan.activeRel ? t("noBacklinks") : t("openDocForBacklinks"))}</div>`;
    const logsHtml = logs.length
      ? logs.slice(0, 6).map((e) => `<div class="log-entry"><div class="log-ts">${esc(e.timestamp)}</div><div class="log-title">${esc(e.title)}</div>${e.body ? `<div class="log-body">${esc(e.body)}</div>` : ""}</div>`).join("")
      : `<div class="empty">${esc(t("noLogs"))}</div>`;

    return `
      <div class="stats">
        <div class="stat" data-go="overview"><div class="stat-num">${scan.wikiPages.length}</div><div class="stat-lbl">${esc(t("statPages"))}</div></div>
        <div class="stat" data-go="ingest"><div class="stat-num ${l.pendingRaw.length ? "warn" : "ok"}">${l.pendingRaw.length}</div><div class="stat-lbl">${esc(t("statPending"))}</div></div>
        <div class="stat" data-go="lint"><div class="stat-num ${l.brokenLinks.length ? "err" : "ok"}">${l.brokenLinks.length}</div><div class="stat-lbl">${esc(t("statBroken"))}</div></div>
        <div class="stat" data-go="lint"><div class="stat-num ${l.orphanPages.length ? "warn" : "ok"}">${l.orphanPages.length}</div><div class="stat-lbl">${esc(t("statOrphan"))}</div></div>
      </div>
      <div class="quick-links">
        <button class="btn btn-sm" data-open="${esc(scan.indexPath)}" ${scan.indexPath ? "" : "disabled"}>index.md</button>
        <button class="btn btn-sm" data-open="${esc(scan.logPath)}" ${scan.logPath ? "" : "disabled"}>log.md</button>
        <button class="btn btn-sm" data-open="${esc(scan.schemaPath)}" ${scan.schemaPath ? "" : "disabled"}>${esc(scan.schemaFile)}</button>
      </div>
      <div class="card">
        <div class="card-title"><span>${esc(t("backlinksTitle"))} (${backlinks.length})</span>${scan.activeRel ? `<span class="card-title-sub">${esc(scan.activeRel.split("/").pop())}</span>` : ""}</div>
        ${backlinksHtml}
      </div>
      <div class="card"><div class="card-title">${esc(t("logsTitle"))}</div>${logsHtml}</div>`;
  }

  function renderIngest(scan) {
    const rawFiles = scan.rawFiles || [];
    const activeOk = Boolean(state.activeFile);
    const activeLabel = state.activeFile?.name || t("untitled");
    const activeSub = state.activeFile?.path || t("unsavedDoc");
    const listHtml = rawFiles.length
      ? `<div class="list">${rawFiles.map((f) => {
          const sel = !state.useActiveDoc && state.selectedRaw === f.relPath;
          const cls = !f.isText ? "" : f.ingested ? "ok" : "pending";
          const lbl = !f.isText ? t("nonText") : f.ingested ? t("ingested") : t("pending");
          return `<div class="item ${sel ? "selected" : ""}" data-select-raw="${esc(f.relPath)}" data-is-text="${f.isText ? "1" : "0"}"><div class="item-main"><div class="item-title">${esc(f.name)}</div><div class="item-sub">${esc(f.relPath)}</div></div><span class="pill ${cls}">${esc(lbl)}</span></div>`;
        }).join("")}</div>`
      : `<div class="empty"><code>${esc(scan.rawDir)}/</code> ${esc(t("emptyRaw"))}</div>`;
    const targetOk = state.useActiveDoc ? activeOk : Boolean(state.selectedRaw);
    return `
      ${renderPreviewDrawer()}
      <div class="card section-gap">
        <div class="card-title"><span>${esc(t("sourcesTitle"))} (${rawFiles.length})</span><button class="btn btn-sm" data-act="pick-active" ${activeOk ? "" : "disabled"}>${esc(t("useActive"))}</button></div>
        ${state.useActiveDoc && activeOk ? `<div class="item selected"><div class="item-main"><div class="item-title">${esc(activeLabel)}</div><div class="item-sub">${esc(activeSub)}</div></div><span class="pill new">${esc(t("useActive"))}</span></div>` : ""}
        ${listHtml}
      </div>
      <div class="card section-gap">
        <div class="card-title">${esc(t("notesTitle"))}</div>
        <textarea id="ingestNote" rows="2" placeholder="${esc(t("notesPlaceholder"))}">${esc(state.ingestNote)}</textarea>
        <button class="btn btn-primary btn-block" data-act="run-ingest" ${!targetOk || state.job ? "disabled" : ""}>${esc(t("ingestBtn"))}</button>
      </div>`;
  }

  function renderQuery() {
    const res = state.queryResult;
    const resultHtml = res
      ? `<div class="card section-gap">
          <div class="card-title">${esc(t("answerTitle"))}</div>
          <div class="md">${renderMarkdown(res.answer)}</div>
          ${res.citedPages?.length ? `<div><div class="cited-label">${esc(t("citedTitle"))}</div><div class="chips">${res.citedPages.map((p) => `<span class="chip" data-open="${esc(p.absPath)}">${esc(p.title || p.relPath)}</span>`).join("")}</div></div>` : ""}
          <button class="btn btn-primary btn-block" data-act="compound" ${state.job ? "disabled" : ""}>${esc(t("compoundBtn"))}</button>
        </div>`
      : "";
    return `
      ${renderPreviewDrawer()}
      <div class="card section-gap">
        <div class="card-title">${esc(t("queryTitle"))}</div>
        <textarea id="queryInput" rows="3" placeholder="${esc(t("queryPlaceholder"))}">${esc(state.question)}</textarea>
        <button class="btn btn-primary btn-block" data-act="run-query" ${state.job ? "disabled" : ""}>${esc(t("queryBtn"))}</button>
      </div>
      ${resultHtml}`;
  }

  function renderLint(scan) {
    const l = scan.lint || { brokenLinks: [], orphanPages: [], unindexedPages: [], stubPages: [] };
    const group = (title, items, fn, empty) =>
      `<div class="card"><div class="card-title">${esc(title)} (${items.length})</div>${items.length ? `<div class="list">${items.map(fn).join("")}</div>` : `<div class="empty">${esc(empty)}</div>`}</div>`;
    const aiReport = state.aiLintResult
      ? `<div class="card section-gap"><div class="card-title">${esc(t("aiReportTitle"))}</div><div class="md">${renderMarkdown(state.aiLintResult.reportMarkdown || state.aiLintResult.summary)}</div></div>`
      : "";
    return `
      ${renderPreviewDrawer()}
      <div class="btn-row">
        <button class="btn" data-act="rebuild-index" ${!l.unindexedPages.length || state.job ? "disabled" : ""}>${esc(t("rebuildIndexBtn"))}</button>
        <button class="btn btn-primary" data-act="run-ai-lint" ${state.job ? "disabled" : ""}>${esc(t("aiLintBtn"))}</button>
      </div>
      ${aiReport}
      ${group(t("brokenTitle"), l.brokenLinks, (b) => `<div class="item" data-open="${esc(b.fromAbs)}"><div class="item-main"><div class="item-title">${esc(b.raw)}</div><div class="item-sub">${esc(b.fromRel)} → ${esc(b.target)}</div></div><span class="pill err">${esc(t("missing"))}</span></div>`, t("noBroken"))}
      ${group(t("unindexedTitle"), l.unindexedPages, (p) => `<div class="item" data-open="${esc(p.absPath)}"><div class="item-main"><div class="item-title">${esc(p.title)}</div><div class="item-sub">${esc(p.relPath)}</div></div><span class="pill pending">${esc(t("unindexed"))}</span></div>`, t("noUnindexed"))}
      ${group(t("orphanTitle"), l.orphanPages, (p) => `<div class="item" data-open="${esc(p.absPath)}"><div class="item-main"><div class="item-title">${esc(p.title)}</div><div class="item-sub">${esc(p.relPath)}</div></div></div>`, t("noOrphan"))}
      ${group(t("stubTitle"), l.stubPages, (p) => `<div class="item" data-open="${esc(p.absPath)}"><div class="item-main"><div class="item-title">${esc(p.title)}</div><div class="item-sub">${esc(p.relPath)}</div></div><span class="pill">${p.wordCount}</span></div>`, t("noStub"))}`;
  }

  function render() {
    applyStaticLabels();
    const dot = document.getElementById("statusDot");
    const wsName = document.getElementById("wsName");
    const pendingBadge = document.getElementById("pendingBadge");
    const lintBadge = document.getElementById("lintBadge");
    const content = document.getElementById("content");

    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tab === state.tab);
    });

    if (!state.folder) {
      dot.className = "brand-dot";
      wsName.textContent = "";
      pendingBadge.hidden = true;
      lintBadge.hidden = true;
      content.innerHTML = `<div class="card"><div class="empty">${esc(t("openFolderHint"))}</div></div>`;
      return;
    }

    wsName.textContent = state.folder.replace(/[\\/]+$/, "").split(/[\\/]/).pop();
    if (!state.scan) {
      dot.className = "brand-dot warn";
      content.innerHTML = `<div class="card"><div class="empty">${esc(state.job?.action === "scan" ? t("waitingScan") : t("clickRefresh"))}</div></div>`;
      return;
    }

    const l = state.scan.lint || { brokenLinks: [], unindexedPages: [], pendingRaw: [] };
    dot.className = `brand-dot ${state.scan.initialized ? "ok" : "warn"}`;
    pendingBadge.hidden = !l.pendingRaw.length;
    pendingBadge.textContent = String(l.pendingRaw.length);
    const lintCount = l.brokenLinks.length + l.unindexedPages.length;
    lintBadge.hidden = !lintCount;
    lintBadge.textContent = String(lintCount);

    if (state.tab === "overview") content.innerHTML = renderOverview(state.scan);
    else if (state.tab === "ingest") content.innerHTML = renderIngest(state.scan);
    else if (state.tab === "query") content.innerHTML = renderQuery();
    else if (state.tab === "lint") content.innerHTML = renderLint(state.scan);
  }

  document.querySelector(".tabs").addEventListener("click", (e) => {
    const btn = e.target.closest(".tab-btn");
    if (!btn) return;
    state.tab = btn.dataset.tab;
    render();
  });

  document.getElementById("refreshBtn").addEventListener("click", () => {
    setBanner(null, "");
    dispatchJob("scan", { activeFile: state.activeFile?.path || "" });
  });

  document.getElementById("content").addEventListener("input", (e) => {
    if (e.target.id === "ingestNote") state.ingestNote = e.target.value;
    if (e.target.id === "queryInput") state.question = e.target.value;
  });

  document.getElementById("content").addEventListener("click", (e) => {
    const openEl = e.target.closest("[data-open]");
    if (openEl?.dataset.open) return void openPath(openEl.dataset.open);
    const goEl = e.target.closest("[data-go]");
    if (goEl) {
      state.tab = goEl.dataset.go;
      render();
      return;
    }
    const rawEl = e.target.closest("[data-select-raw]");
    if (rawEl) {
      if (rawEl.dataset.isText === "0") {
        setBanner("error", t("nonTextErr"));
        return;
      }
      state.useActiveDoc = false;
      state.selectedRaw = rawEl.dataset.selectRaw;
      render();
      return;
    }
    const opToggle = e.target.closest("[data-toggle-op]");
    if (opToggle) {
      const p = opToggle.dataset.toggleOp;
      if (state.expandedOps.has(p)) state.expandedOps.delete(p);
      else state.expandedOps.add(p);
      render();
      return;
    }
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (!act) return;
    if (act === "init") dispatchJob("init");
    else if (act === "pick-active") {
      state.useActiveDoc = true;
      render();
    } else if (act === "run-ingest") {
      dispatchJob("ingest", {
        useActiveDoc: state.useActiveDoc,
        rawRelPath: state.useActiveDoc ? "" : state.selectedRaw,
        instructions: state.ingestNote,
      });
    } else if (act === "run-query") {
      const q = state.question.trim();
      if (!q) return setBanner("error", t("queryEmpty"));
      dispatchJob("query", { question: q });
    } else if (act === "compound" && state.queryResult) {
      dispatchJob("compound", { question: state.queryResult.question, answer: state.queryResult.answer });
    } else if (act === "rebuild-index") {
      dispatchJob("rebuild_index");
    } else if (act === "run-ai-lint") {
      dispatchJob("ai_lint");
    } else if (act === "confirm-apply" && state.previewPlan) {
      dispatchJob("apply_plan", { operations: state.previewPlan.operations, logEntry: state.previewPlan.logEntry });
    } else if (act === "cancel-apply") {
      state.previewPlan = null;
      state.expandedOps.clear();
      setBanner(null, "");
      render();
    }
  });

  if (view) {
    if (typeof view.onActiveFile === "function") {
      view.onActiveFile((file) => {
        const prevFolder = state.folder;
        const prevPath = state.activeFile?.path || "";
        state.activeFile = file || null;
        const nextFolder = file?.folder || "";
        const nextPath = file?.path || "";
        if (nextFolder) {
          if (nextFolder !== prevFolder) {
            state.folder = nextFolder;
            state.scan = null;
            state.previewPlan = null;
            state.queryResult = null;
            state.aiLintResult = null;
            state.selectedRaw = "";
            state.useActiveDoc = false;
            render();
            dispatchJob("scan", { activeFile: nextPath });
          } else if (nextPath !== prevPath && !state.job) {
            dispatchJob("scan", { activeFile: nextPath });
          }
        } else {
          syncFromStorage();
        }
      });
    }
    setTimeout(() => {
      syncFromStorage();
      if (!state.scan && !state.job) dispatchJob("scan", { activeFile: state.activeFile?.path || "" });
    }, 350);
    setInterval(syncFromStorage, 700);
  }

  render();
})();
