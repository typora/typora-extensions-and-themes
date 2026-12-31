// Workspace file writer for LLM Wiki. Typora's workspace API is read-only, so
// multi-file creates/updates run a small, readable Python 3 stdlib script that
// confines every write via os.path.realpath inside the open folder, blocks writes
// to rawDir, and backs up overwritten files to .wiki-history/<timestamp>/.

const WRITE_PY = [
  "import datetime, json, os, shutil, sys",
  "d = json.loads(sys.stdin.read())",
  "ws = os.path.realpath(d['workspace'])",
  "raw = (d.get('rawDir') or 'raw').replace('\\\\', '/').strip('/').lower()",
  "def safe(rel, allow_raw=False):",
  "    p = rel.replace('\\\\', '/').strip()",
  "    if not p or p.startswith('/') or ':' in p.split('/')[0] or '\\x00' in p:",
  "        raise ValueError(f'Invalid path: {rel}')",
  "    parts = [x for x in p.split('/') if x not in ('', '.')]",
  "    if not parts or '..' in parts or parts[0] in ('.git', '.wiki-history'):",
  "        raise ValueError(f'Forbidden path: {rel}')",
  "    norm = '/'.join(parts)",
  "    low = norm.lower()",
  "    if not allow_raw and (low == raw or low.startswith(raw + '/')):",
  "        raise ValueError(f'Refusing to modify read-only raw dir: {norm}')",
  "    real = os.path.realpath(os.path.join(ws, *parts))",
  "    if real != ws and not real.startswith(ws + os.sep):",
  "        raise ValueError(f'Path escapes workspace: {rel}')",
  "    return real, norm",
  "ops = d.get('operations') or []",
  "log_entry = (d.get('logEntry') or '').strip()",
  "checked = [(o['op'], *safe(o['path']), o['content']) for o in ops]",
  "dirs = [safe(x, allow_raw=True)[0] for x in (d.get('createDirs') or [])]",
  "log_dest = safe('log.md') if log_entry else None",
  "for dp in dirs:",
  "    os.makedirs(dp, exist_ok=True)",
  "ts = datetime.datetime.now().strftime('%Y%m%d-%H%M%S-%f') + '-' + os.urandom(2).hex()",
  "bkp = os.path.join(ws, '.wiki-history', ts)",
  "seen, applied, did_bkp = set(), [], False",
  "def backup(ap, np):",
  "    global did_bkp",
  "    if np in seen or not os.path.isfile(ap):",
  "        return",
  "    dst = os.path.join(bkp, *np.split('/'))",
  "    os.makedirs(os.path.dirname(dst), exist_ok=True)",
  "    shutil.copy2(ap, dst)",
  "    seen.add(np)",
  "    did_bkp = True",
  "for op, ap, np, text in checked:",
  "    if op not in ('write', 'append'):",
  "        raise ValueError(f'Unsupported op: {op}')",
  "    if op == 'write' and d.get('skipExisting') and os.path.exists(ap):",
  "        applied.append({'op': 'skip', 'path': np})",
  "        continue",
  "    backup(ap, np)",
  "    os.makedirs(os.path.dirname(ap), exist_ok=True)",
  "    if op == 'write':",
  "        open(ap, 'w', encoding='utf-8').write(text)",
  "    else:",
  "        prev = open(ap, 'r', encoding='utf-8-sig', errors='replace').read() if os.path.isfile(ap) else ''",
  "        sep = '' if (not prev or prev.endswith('\\n\\n')) else ('\\n' if prev.endswith('\\n') else '\\n\\n')",
  "        open(ap, 'w', encoding='utf-8').write(prev + sep + text)",
  "    applied.append({'op': op, 'path': np})",
  "if log_dest:",
  "    lap, lnp = log_dest",
  "    backup(lap, lnp)",
  "    zh = d.get('lang') == 'zh-CN' or (not d.get('lang') and any('\\u4e00' <= ch <= '\\u9fff' for ch in log_entry))",
  "    hdr = '# Wiki 变更日志\\n' if zh else '# Wiki Change Log\\n'",
  "    prev = open(lap, 'r', encoding='utf-8-sig', errors='replace').read() if os.path.isfile(lap) else hdr",
  "    sep = '' if prev.endswith('\\n\\n') else ('\\n' if prev.endswith('\\n') else '\\n\\n')",
  "    open(lap, 'w', encoding='utf-8').write(prev + sep + log_entry + '\\n')",
  "    applied.append({'op': 'append', 'path': lnp})",
  "out = {'ok': True, 'applied': applied, 'backupDir': os.path.relpath(bkp, ws).replace('\\\\', '/') if did_bkp else ''}",
  "sys.stdout.write(json.dumps(out, ensure_ascii=False))",
].join("\n");

function concatChunks(chunks) {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

async function spawnPython(processApi, platform, cwd) {
  if (platform === "win") {
    try {
      return await processApi.spawn("python", ["-c", WRITE_PY], { cwd, name: "llm-wiki-writer" });
    } catch {
      return await processApi.spawn("python3", ["-c", WRITE_PY], { cwd, name: "llm-wiki-writer" });
    }
  }
  return await processApi.spawn("python3", ["-c", WRITE_PY], { cwd, name: "llm-wiki-writer" });
}

export async function applyWorkspaceWrites(processApi, platform, payload, timeoutMs = 30000) {
  const proc = await spawnPython(processApi, platform, payload.workspace);
  const stdoutChunks = [];
  const stderrChunks = [];
  const done = new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        proc.kill?.("SIGTERM");
      } catch {
        // Ignore kill error after exit.
      }
      reject(new Error("Writer process timed out."));
    }, timeoutMs);
    proc.onData((bytes, stream) => {
      if (stream === "stderr") stderrChunks.push(bytes);
      else stdoutChunks.push(bytes);
    });
    proc.onExit((info) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(info);
    });
  });

  const body = JSON.stringify(payload);
  for (let i = 0; i < body.length; i += 16384) {
    await proc.write(body.slice(i, i + 16384));
  }
  await proc.end();
  const exit = await done;

  const stdoutText = new TextDecoder().decode(concatChunks(stdoutChunks)).trim();
  const stderrText = new TextDecoder().decode(concatChunks(stderrChunks)).trim();
  let parsed = null;
  if (stdoutText) {
    try {
      parsed = JSON.parse(stdoutText);
    } catch {
      parsed = null;
    }
  }
  if (!parsed || typeof parsed !== "object") {
    throw new Error(stderrText || stdoutText || `Python writer exited with code ${exit?.code}`);
  }
  if (parsed.ok === false || (exit?.code && exit.code !== 0)) {
    throw new Error(parsed.error || stderrText || `Python writer failed (code ${exit?.code})`);
  }
  return parsed;
}
