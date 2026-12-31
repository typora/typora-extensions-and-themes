# Dida Calendar for Typora 2.0

Lightweight **Dida365 / TickTick** calendar, task manager, summary dashboard, ISO weekly report archiver, and writing workflow extension built for **Typora 2.0**.

## Features

### 1. Adaptive Sidebar & Full-Size Calendar
- **Sidebar Mode (Compact)**: Focuses on **Day**, **List**, **Summary**, and pinned **Custom Views** with quick-add input and color-coded project list filters.
- **Full-Size Mode** (click the bottom floating `⤢` button): Unlocks full **Week** and **Month** calendars:
  - **Day / Week Timeline**: All-day strip with `+N` overflow modal, auto-scrolling current-time indicator, auto-expanding hours, drag empty slots to create timed tasks, drag tasks to reschedule across days and time slots.
  - **Month View**: Built-in Chinese lunar calendar (1900–2100), 24 solar terms, Gregorian/lunar holidays, clickable ISO week numbers, multi-day task span lanes, `+N` daily task modal, drag-and-drop rescheduling, and double-click to create.
- **Summary & Custom Views**: Filter by date range, project list, tag, priority, and status (auto-fetches completed tasks for the range), collapsible grouping, completion progress bar, one-click insert/copy Markdown, and pinnable custom views.

### 2. Typora 2.0 Writing Workflow
- **Create Task from Selection**:
  - Press **`Ctrl+Shift+D`** (`Cmd+Shift+D` on macOS) with text selected in the editor;
  - Or click the **selection-to-task** button in the Dida Calendar header / bottom floating toolbar;
  - Or use Command Palette / `File ▸ Extensions ▸ Dida Calendar` (also registered for editor context menu).
  - Automatically fills the title/notes from selected text and links the active document.
- **`/` Inline Palette**: Quickly insert **Today's Tasks** or **ISO Weekly Completed Report**.
- **Non-Destructive ISO Weekly Reports**: Click any ISO week pill (`W51`) or run the weekly report command to fetch completed tasks grouped by project list. If the active document contains `<!-- dida:weekly-completed:start -->` and `<!-- dida:weekly-completed:end -->`, only that block is updated in place without touching manual notes. Includes a ready-to-use **Dida Weekly Report** template.
- **Task ↔ Active Document Linking**: Link any task to the currently open local document (or auto-link when creating a task from selected text) and jump back to it in one click.
- **AI Tools**: Registers `dida_list_tasks`, `dida_weekly_completed`, and `dida_create_task` for Typora's built-in AI assistant.

## Setup

1. Open **Settings ▸ Extensions ▸ Dida Calendar** and select your region: **Dida365 (`dida365.com`)** or **TickTick (`ticktick.com`)**.
2. In the Dida365 / TickTick web app, go to **Account & Security → API Token** and generate a `dp_` token.
3. Paste the token in **Settings ▸ Extensions ▸ Dida Calendar** (or directly in the Dida Calendar panel).

## Permissions & Privacy

- **`network` (`https://api.dida365.com`, `https://api.ticktick.com`)**: Connects exclusively to official Dida365 / TickTick Open API v1 endpoints. No telemetry, analytics, or third-party relays.
- **`document: write`**: Used to read selected text when creating a task from selection, insert today's tasks, insert or non-destructively update the `<!-- dida:weekly-completed -->` block in the active document, and link/open the active document.
- **`clipboard`**: Used only when you click **Copy Markdown** in Summary or Weekly Report views.
- **`ai`**: Registers three tools for Typora's built-in AI assistant (data is only read or sent when the assistant invokes a tool):
  - `dida_list_tasks` (`read`): Returns up to 100 matching tasks to the AI assistant with fields `id`, `title`, `project`, `status`, `priority`, `isAllDay`, `startDate`, `dueDate`, `completedTime`, `tags`, and `content` (and queries Dida365 / TickTick for completed date ranges or initial sync when needed).
  - `dida_weekly_completed` (`read`): Fetches completed tasks for the requested ISO week from Dida365 / TickTick and returns rendered Markdown along with task `title`, `project`, `completedTime`, and `tags` to the AI assistant.
  - `dida_create_task` (`external`): Sends AI-provided `title`, `content`, `project` (resolved to a `projectId` or Inbox), `startDate`, `dueDate`, `isAllDay`, `priority`, and `tags` to Dida365 / TickTick to create a task, then returns `created`, `id`, `title`, and `projectId`.
- **Credentials**: Your `dp_` API token is stored strictly in the OS credential store via `typora.secrets` and never written to plaintext settings.

## License

MIT © ajiangstudy
