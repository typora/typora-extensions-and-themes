/**
 * Date, timezone, ISO week, and RRULE utilities for Dida365 / TickTick.
 */

export function pad2(n) {
  return String(n).padStart(2, "0");
}

export function getLocalTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export function toDateKey(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function todayKey() {
  return toDateKey(new Date());
}

export function parseDateKey(key) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key ?? "").trim());
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0);
  if (Number.isNaN(d.getTime())) return null;
  return d;
}

export function addDays(dateOrKey, delta) {
  const d = typeof dateOrKey === "string" ? parseDateKey(dateOrKey) : new Date(dateOrKey.getTime());
  if (!d) return null;
  d.setDate(d.getDate() + delta);
  return d;
}

export function addDaysKey(dateKey, delta) {
  const d = addDays(dateKey, delta);
  return d ? toDateKey(d) : dateKey;
}

export function diffDays(startKey, endKey) {
  const a = parseDateKey(startKey);
  const b = parseDateKey(endKey);
  if (!a || !b) return 0;
  const ua = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const ub = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((ub - ua) / 86400000);
}

/**
 * Formats an all-day dateKey (YYYY-MM-DD) as Dida365 expects:
 * local midnight expressed in UTC with +0000 offset.
 */
export function allDayIso(dateKey) {
  const d = parseDateKey(dateKey);
  if (!d) return undefined;
  return `${d.toISOString().slice(0, 23)}+0000`;
}

/**
 * Formats a local dateKey + HH:mm into YYYY-MM-DDTHH:mm:00±HH:MM.
 */
export function toLocalIsoWithOffset(dateKey, timeStr = "00:00") {
  const d = parseDateKey(dateKey);
  if (!d) return undefined;
  const tm = /^(\d{1,2}):(\d{2})/.exec(String(timeStr || "00:00"));
  const hh = tm ? Math.min(23, Math.max(0, Number(tm[1]))) : 0;
  const mm = tm ? Math.min(59, Math.max(0, Number(tm[2]))) : 0;
  d.setHours(hh, mm, 0, 0);
  const offsetMin = -d.getTimezoneOffset();
  const sign = offsetMin >= 0 ? "+" : "-";
  const abs = Math.abs(offsetMin);
  const oh = pad2(Math.floor(abs / 60));
  const om = pad2(abs % 60);
  return `${toDateKey(d)}T${pad2(hh)}:${pad2(mm)}:00${sign}${oh}:${om}`;
}

/**
 * Formats a local Date into YYYY-MM-DDTHH:mm:ss±HH:MM for completed-tasks query boundaries.
 */
export function dateToLocalIsoWithOffset(date) {
  const offsetMin = -date.getTimezoneOffset();
  const sign = offsetMin >= 0 ? "+" : "-";
  const abs = Math.abs(offsetMin);
  const oh = pad2(Math.floor(abs / 60));
  const om = pad2(abs % 60);
  return `${toDateKey(date)}T${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}${sign}${oh}:${om}`;
}

/**
 * Extracts local { dateKey, timeStr, minutes } from a raw Dida timestamp or YYYY-MM-DD.
 */
export function taskLocalParts(raw, isAllDay = false) {
  if (!raw) return null;
  const str = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    return { dateKey: str, timeStr: "", minutes: null };
  }
  const d = new Date(str);
  if (Number.isNaN(d.getTime())) return null;
  const dateKey = toDateKey(d);
  if (isAllDay) {
    return { dateKey, timeStr: "", minutes: null };
  }
  const hh = d.getHours();
  const mm = d.getMinutes();
  return {
    dateKey,
    timeStr: `${pad2(hh)}:${pad2(mm)}`,
    minutes: hh * 60 + mm,
  };
}

export function getTaskPrimaryDateKey(task) {
  const raw = task?.dueDate || task?.startDate;
  const parts = taskLocalParts(raw, Boolean(task?.isAllDay));
  return parts ? parts.dateKey : "";
}

/**
 * Returns normalized inclusive [startKey, endKey] for a task, or null if undated.
 */
export function getTaskDateRange(task) {
  const isAllDay = Boolean(task?.isAllDay);
  const sp = taskLocalParts(task?.startDate, isAllDay);
  const ep = taskLocalParts(task?.dueDate, isAllDay);
  if (!sp && !ep) return null;
  const a = sp?.dateKey || ep.dateKey;
  const b = ep?.dateKey || sp.dateKey;
  return a <= b ? [a, b] : [b, a];
}

/**
 * ISO 8601 week calculation (Monday-based, week 1 contains Jan 4).
 */
export function getIsoWeekInfo(dateOrKey) {
  const base = typeof dateOrKey === "string" ? parseDateKey(dateOrKey) : new Date(dateOrKey.getTime());
  if (!base) return null;
  const d = new Date(Date.UTC(base.getFullYear(), base.getMonth(), base.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const weekYear = d.getUTCFullYear();
  const yearStart = new Date(Date.UTC(weekYear, 0, 1));
  const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
  return { weekYear, weekNo, label: `${weekYear}W${pad2(weekNo)}` };
}

/**
 * Returns local [mondayDate, sundayDate] for a given ISO weekYear and weekNo.
 */
export function getIsoWeekBounds(weekYear, weekNo) {
  const jan4 = new Date(Date.UTC(weekYear, 0, 4));
  const jan4Day = jan4.getUTCDay() || 7;
  const week1MonUtc = new Date(jan4.getTime() - (jan4Day - 1) * 86400000);
  const targetMonUtc = new Date(week1MonUtc.getTime() + (weekNo - 1) * 7 * 86400000);
  const start = new Date(
    targetMonUtc.getUTCFullYear(),
    targetMonUtc.getUTCMonth(),
    targetMonUtc.getUTCDate(),
    0,
    0,
    0,
    0
  );
  const end = new Date(
    targetMonUtc.getUTCFullYear(),
    targetMonUtc.getUTCMonth(),
    targetMonUtc.getUTCDate() + 6,
    23,
    59,
    59,
    999
  );
  return { start, end, startKey: toDateKey(start), endKey: toDateKey(end) };
}

/**
 * Returns 7 Date objects for the week containing dateKey, starting Monday or Sunday.
 */
export function getWeekDates(dateKey, weekStart = "monday") {
  const d = parseDateKey(dateKey) || new Date();
  const dow = d.getDay(); // 0=Sun..6=Sat
  const offset = weekStart === "sunday" ? dow : (dow === 0 ? 6 : dow - 1);
  const first = new Date(d.getFullYear(), d.getMonth(), d.getDate() - offset);
  const days = [];
  for (let i = 0; i < 7; i++) {
    days.push(new Date(first.getFullYear(), first.getMonth(), first.getDate() + i));
  }
  return days;
}

/**
 * Returns 6 rows (or 5 rows if fits) x 7 days for Month View grid.
 */
export function getMonthGridWeeks(year, monthIndex, weekStart = "monday") {
  const firstOfMonth = new Date(year, monthIndex, 1);
  const lastOfMonth = new Date(year, monthIndex + 1, 0);
  const startDow = firstOfMonth.getDay();
  const lead = weekStart === "sunday" ? startDow : (startDow === 0 ? 6 : startDow - 1);
  const gridStart = new Date(year, monthIndex, 1 - lead);
  const totalDays = lead + lastOfMonth.getDate();
  const rowCount = Math.ceil(totalDays / 7);
  const weeks = [];
  for (let r = 0; r < rowCount; r++) {
    const row = [];
    for (let c = 0; c < 7; c++) {
      row.push(new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + r * 7 + c));
    }
    weeks.push(row);
  }
  return weeks;
}

export function formatMinutes(mins) {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(mins)));
  return `${pad2(Math.floor(clamped / 60))}:${pad2(clamped % 60)}`;
}

const WEEKDAY_CN = {
  MO: "周一",
  TU: "周二",
  WE: "周三",
  TH: "周四",
  FR: "周五",
  SA: "周六",
  SU: "周日",
};

/**
 * Formats an iCalendar RRULE repeatFlag into readable Chinese label.
 */
export function formatRepeatRule(rule) {
  if (!rule || typeof rule !== "string") return "";
  const cleaned = rule.trim().replace(/^RRULE:/i, "");
  if (!cleaned) return "";
  const map = {};
  for (const part of cleaned.split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0) {
      map[part.slice(0, eq).toUpperCase()] = part.slice(eq + 1);
    }
  }
  const freq = (map.FREQ || "").toUpperCase();
  const interval = Math.max(1, Number.parseInt(map.INTERVAL || "1", 10) || 1);
  const freqNames = {
    DAILY: interval === 1 ? "每天" : `每${interval}天`,
    WEEKLY: interval === 1 ? "每周" : `每${interval}周`,
    MONTHLY: interval === 1 ? "每月" : `每${interval}月`,
    YEARLY: interval === 1 ? "每年" : `每${interval}年`,
  };
  if (!freqNames[freq]) return rule.trim();

  const pieces = [freqNames[freq]];
  if (freq === "WEEKLY" && map.BYDAY) {
    const days = map.BYDAY.split(",")
      .map((item) => item.replace(/^[+-]?\d+/, "").toUpperCase())
      .filter((code) => WEEKDAY_CN[code]);
    if (days.length === 5 && ["MO", "TU", "WE", "TH", "FR"].every((d) => days.includes(d))) {
      return interval === 1 ? "每个工作日" : `${freqNames[freq]}工作日`;
    }
    if (days.length) {
      pieces.push(days.map((d) => WEEKDAY_CN[d]).join("、"));
    }
  }
  if (freq === "MONTHLY" && map.BYMONTHDAY) {
    pieces.push(`${map.BYMONTHDAY}日`);
  }
  if (map.COUNT) {
    pieces.push(`共${map.COUNT}次`);
  }
  if (map.UNTIL) {
    pieces.push(`至${map.UNTIL.slice(0, 10)}`);
  }
  return pieces.join(" ");
}

export function formatWeekdayShort(date) {
  return ["日", "一", "二", "三", "四", "五", "六"][date.getDay()];
}

export function formatDateHeading(dateKey) {
  const d = parseDateKey(dateKey);
  if (!d) return dateKey;
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 周${formatWeekdayShort(d)}`;
}
