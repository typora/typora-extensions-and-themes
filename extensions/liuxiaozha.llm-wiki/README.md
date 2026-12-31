# LLM Wiki

Maintain an Andrej Karpathy-style **LLM Wiki** directly inside Typora 2: instead of re-deriving answers from raw chunks on every question, let your configured AI model continually compile and cross-link a living Markdown knowledge base.

## Three-Layer Layout

- **`raw/`** — Immutable raw sources (articles, papers, reading notes, transcripts). Never modified by Ingest.
- **`wiki/`** — Compiled Markdown wiki pages (concepts, entities, syntheses, comparisons) with YAML frontmatter and relative Markdown links.
- **`WIKI.md`**, **`index.md`**, and **`log.md`** — Workspace schema conventions, page catalog, and chronological change log.

## Features

- **Overview & Backlinks** — Live stats (wiki pages, pending raw sources, broken links, orphan pages), quick links to `index.md`, `log.md`, and `WIKI.md`, backlinks to the active document, and recent log entries.
- **Ingest with Preview** — Select a text file from `raw/` or the currently open document, add optional focus notes, review every proposed create/update before writing, and automatically back up overwritten files under `.wiki-history/<timestamp>/`.
- **Query & Compound** — Ask questions grounded in `index.md` and the most relevant wiki pages with clickable citations, then compound valuable answers back into the wiki.
- **Static & AI Lint** — Instant pure-JS checks for broken links, unindexed pages, orphan pages, and short stubs; one-click `index.md` rebuild; optional AI semantic audit for contradictions and missing cross-links (from the Lint tab or the **Lint Wiki Health** command).
- **Bilingual UI & Templates** — Automatically matches English or Simplified Chinese (`language: "auto"` in settings).

## Setup

1. Open a folder in Typora 2 and switch to the **LLM Wiki** tab in the right Detail Panel (or run commands from **Extensions ▸ LLM Wiki** / Command Palette).
2. For AI workflows (**Ingest**, **Query & Compound**, **AI Lint**), configure a model in **Settings ▸ Intelligence**.
3. For multi-file disk writes (**Initialize**, **Rebuild Index**, **Apply Preview**), enable **Settings ▸ Extensions ▸ Allow extensions to run programs** and ensure Python 3 is installed on your system. Read-only scanning, backlinks, static lint, and AI queries work without running any external program.

## Permissions

| Permission | Why it is needed |
| --- | --- |
| `workspace: read` | Lists and reads Markdown/text files inside the open folder to build backlinks, run static lint, and assemble AI context. |
| `document: read` | Reads the active document path and Markdown text when ingesting the currently open tab. |
| `ai: true` | Calls your configured model in *Settings ▸ Intelligence* for Ingest, Query, Compound, and AI Lint. |
| `process: ["python3", "python"]` | Typora's `workspace` API is read-only. Uses a small, audited Python 3 stdlib writer (`writer.js`) strictly confined with `os.path.realpath` inside the open folder to create/update wiki files, refuse writes to `raw/`, and save backups to `.wiki-history/`. |
