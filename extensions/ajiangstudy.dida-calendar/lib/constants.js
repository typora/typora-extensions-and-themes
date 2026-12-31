export const EXTENSION_ID = "ajiangstudy.dida-calendar";

export const API_BASES = {
  dida365: "https://api.dida365.com/open/v1",
  ticktick: "https://api.ticktick.com/open/v1",
};

export const TOKEN_PAGE_URLS = {
  dida365: "https://dida365.com/webapp/#settings/account",
  ticktick: "https://ticktick.com/webapp/#settings/account",
};

export const SECRET_KEYS = {
  apiToken: "apiToken",
};

export const STORAGE_KEYS = {
  stateVersion: "state:version",
  uiPrefs: "ui:prefs",
  customViews: "ui:customViews",
  taskFileLinks: "links:taskFiles",
  rpcReq: "rpc:req",
  rpcRes: "rpc:res",
};

export const CACHE_FILE_PATH = "cache.json";

export const WEEKLY_MARKERS = {
  start: "<!-- dida:weekly-completed:start -->",
  end: "<!-- dida:weekly-completed:end -->",
};

export const PRIORITY_META = {
  0: { value: 0, label: "无", color: "#94a3b8", short: "" },
  1: { value: 1, label: "低", color: "#3b82f6", short: "低" },
  3: { value: 3, label: "中", color: "#f59e0b", short: "中" },
  5: { value: 5, label: "高", color: "#ef4444", short: "高" },
};

export const REPEAT_PRESETS = [
  { value: "", label: "不重复" },
  { value: "RRULE:FREQ=DAILY;INTERVAL=1", label: "每天" },
  { value: "RRULE:FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,TU,WE,TH,FR", label: "每个工作日" },
  { value: "RRULE:FREQ=WEEKLY;INTERVAL=1", label: "每周" },
  { value: "RRULE:FREQ=MONTHLY;INTERVAL=1", label: "每月" },
  { value: "RRULE:FREQ=YEARLY;INTERVAL=1", label: "每年" },
];

export const DEFAULT_PROJECT_COLOR = "#4772fa";
export const INBOX_PROJECT_ID = "inbox";
export const ALARM_AUTO_SYNC = "dida-auto-sync";
