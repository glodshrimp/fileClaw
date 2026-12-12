import {
  ReminderColor,
  ReminderItem,
  ReminderList,
  ReminderPriority,
  ReminderRepeat,
} from '../types';

export interface ColorPaletteItem {
  key: ReminderColor;
  label: string;
  hex: string;
  bgClass: string;
  softBgClass: string;
  textClass: string;
  borderClass: string;
  ringClass: string;
}

export const REMINDER_COLOR_MAP: Record<ReminderColor, ColorPaletteItem> = {
  blue: {
    key: 'blue',
    label: '系统蓝',
    hex: '#007AFF',
    bgClass: 'bg-[#007AFF]',
    softBgClass: 'bg-[#007AFF]/12',
    textClass: 'text-[#007AFF] dark:text-[#409CFF]',
    borderClass: 'border-[#007AFF]',
    ringClass: 'focus-visible:ring-[#007AFF]/40',
  },
  red: {
    key: 'red',
    label: '朱砂红',
    hex: '#FF3B30',
    bgClass: 'bg-[#FF3B30]',
    softBgClass: 'bg-[#FF3B30]/12',
    textClass: 'text-[#FF3B30] dark:text-[#FF6961]',
    borderClass: 'border-[#FF3B30]',
    ringClass: 'focus-visible:ring-[#FF3B30]/40',
  },
  orange: {
    key: 'orange',
    label: '活力橙',
    hex: '#FF9500',
    bgClass: 'bg-[#FF9500]',
    softBgClass: 'bg-[#FF9500]/12',
    textClass: 'text-[#FF9500] dark:text-[#FFB340]',
    borderClass: 'border-[#FF9500]',
    ringClass: 'focus-visible:ring-[#FF9500]/40',
  },
  amber: {
    key: 'amber',
    label: '琥珀黄',
    hex: '#F59E0B',
    bgClass: 'bg-amber-500',
    softBgClass: 'bg-amber-500/12',
    textClass: 'text-amber-600 dark:text-amber-400',
    borderClass: 'border-amber-500',
    ringClass: 'focus-visible:ring-amber-500/40',
  },
  green: {
    key: 'green',
    label: '翡翠绿',
    hex: '#34C759',
    bgClass: 'bg-[#34C759]',
    softBgClass: 'bg-[#34C759]/12',
    textClass: 'text-[#28A745] dark:text-[#30D158]',
    borderClass: 'border-[#34C759]',
    ringClass: 'focus-visible:ring-[#34C759]/40',
  },
  cyan: {
    key: 'cyan',
    label: '青空蓝',
    hex: '#06B6D4',
    bgClass: 'bg-cyan-500',
    softBgClass: 'bg-cyan-500/12',
    textClass: 'text-cyan-600 dark:text-cyan-400',
    borderClass: 'border-cyan-500',
    ringClass: 'focus-visible:ring-cyan-500/40',
  },
  purple: {
    key: 'purple',
    label: '极光紫',
    hex: '#AF52DE',
    bgClass: 'bg-[#AF52DE]',
    softBgClass: 'bg-[#AF52DE]/12',
    textClass: 'text-[#AF52DE] dark:text-[#BF5AF2]',
    borderClass: 'border-[#AF52DE]',
    ringClass: 'focus-visible:ring-[#AF52DE]/40',
  },
  pink: {
    key: 'pink',
    label: '樱花粉',
    hex: '#FF2D55',
    bgClass: 'bg-[#FF2D55]',
    softBgClass: 'bg-[#FF2D55]/12',
    textClass: 'text-[#FF2D55] dark:text-[#FF6482]',
    borderClass: 'border-[#FF2D55]',
    ringClass: 'focus-visible:ring-[#FF2D55]/40',
  },
  slate: {
    key: 'slate',
    label: '石墨灰',
    hex: '#64748B',
    bgClass: 'bg-slate-500',
    softBgClass: 'bg-slate-500/12',
    textClass: 'text-slate-600 dark:text-slate-300',
    borderClass: 'border-slate-500',
    ringClass: 'focus-visible:ring-slate-500/40',
  },
};

export const REMINDER_COLORS = Object.values(REMINDER_COLOR_MAP);

export const REPEAT_LABELS: Record<ReminderRepeat, string> = {
  none: '不重复',
  daily: '每天',
  weekdays: '每个工作日',
  weekly: '每周',
  monthly: '每月',
};

export const PRIORITY_LABELS: Record<ReminderPriority, { label: string; symbol: string; rank: number }> = {
  none: { label: '无', symbol: '', rank: 0 },
  low: { label: '低', symbol: '!', rank: 1 },
  medium: { label: '中', symbol: '!!', rank: 2 },
  high: { label: '高', symbol: '!!!', rank: 3 },
};

/** Format a Date object into local YYYY-MM-DD without UTC timezone drift */
export function formatLocalDateStr(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatLocalTimeStr(date: Date = new Date()): string {
  const h = String(date.getHours()).padStart(2, '0');
  const m = String(date.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

export function getTodayDateStr(now: Date = new Date()): string {
  return formatLocalDateStr(now);
}

export function parseLocalDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function addDaysToDateStr(dateStr: string, days: number): string {
  const dt = parseLocalDate(dateStr);
  dt.setDate(dt.getDate() + days);
  return formatLocalDateStr(dt);
}

export function getTomorrowDateStr(now: Date = new Date()): string {
  return addDaysToDateStr(formatLocalDateStr(now), 1);
}

export function getNextMondayDateStr(now: Date = new Date()): string {
  const day = now.getDay(); // 0 = Sun, 1 = Mon ... 6 = Sat
  const daysUntilMonday = day === 0 ? 1 : 8 - day;
  return addDaysToDateStr(formatLocalDateStr(now), daysUntilMonday);
}

export function getWeekendDateStr(now: Date = new Date()): string {
  const day = now.getDay();
  const daysUntilSaturday = day === 6 ? 7 : (6 - day + 7) % 7 || 7;
  return addDaysToDateStr(formatLocalDateStr(now), daysUntilSaturday);
}

export function getLocalDateFromIso(isoStr?: string): string {
  if (!isoStr) return '';
  const dt = new Date(isoStr);
  if (Number.isNaN(dt.getTime())) return '';
  return formatLocalDateStr(dt);
}

/** Calculate next due date for a recurring task */
export function computeNextRepeatDate(baseDateStr: string | undefined, repeat: ReminderRepeat, now: Date = new Date()): string {
  const todayStr = formatLocalDateStr(now);
  const anchorStr = baseDateStr && baseDateStr >= todayStr ? baseDateStr : todayStr;
  const anchor = parseLocalDate(anchorStr);

  switch (repeat) {
    case 'daily': {
      anchor.setDate(anchor.getDate() + 1);
      return formatLocalDateStr(anchor);
    }
    case 'weekdays': {
      do {
        anchor.setDate(anchor.getDate() + 1);
      } while (anchor.getDay() === 0 || anchor.getDay() === 6);
      return formatLocalDateStr(anchor);
    }
    case 'weekly': {
      anchor.setDate(anchor.getDate() + 7);
      return formatLocalDateStr(anchor);
    }
    case 'monthly': {
      const targetDay = anchor.getDate();
      const nextMonth = anchor.getMonth() + 1;
      const candidate = new Date(anchor.getFullYear(), nextMonth, 1);
      const maxDays = new Date(candidate.getFullYear(), candidate.getMonth() + 1, 0).getDate();
      candidate.setDate(Math.min(targetDay, maxDays));
      return formatLocalDateStr(candidate);
    }
    default:
      return anchorStr;
  }
}

/** Resolve exact Date target when both dueDate and dueTime (or snoozedUntil) exist */
export function getReminderTriggerTime(item: ReminderItem): Date | null {
  if (item.completed) return null;
  if (item.snoozedUntil) {
    const snoozed = new Date(item.snoozedUntil);
    if (!Number.isNaN(snoozed.getTime())) {
      return snoozed;
    }
  }
  if (!item.dueDate || !item.dueTime) return null;
  const [y, m, d] = item.dueDate.split('-').map(Number);
  const [hh, mm] = item.dueTime.split(':').map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d, hh || 0, mm || 0, 0, 0);
}

export function getReminderTriggerKey(item: ReminderItem): string {
  if (item.snoozedUntil) return `snooze:${item.snoozedUntil}`;
  return `due:${item.dueDate || ''}:${item.dueTime || ''}`;
}

export function isReminderOverdue(item: ReminderItem, now: Date = new Date()): boolean {
  if (item.completed || !item.dueDate) return false;
  const todayStr = formatLocalDateStr(now);
  if (item.dueDate < todayStr) return true;
  if (item.dueDate > todayStr) return false;
  // Same day: check dueTime if set
  if (item.dueTime) {
    const currentHm = formatLocalTimeStr(now);
    return item.dueTime < currentHm;
  }
  return false;
}

export function isReminderTodayOrOverdue(item: ReminderItem, now: Date = new Date()): boolean {
  if (!item.dueDate) return false;
  const todayStr = formatLocalDateStr(now);
  return item.dueDate <= todayStr;
}

const WEEKDAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const WEEKDAY_FULL_NAMES = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

export function formatFriendlyDue(
  item: ReminderItem,
  now: Date = new Date()
): { label: string; isOverdue: boolean; isToday: boolean; isTomorrow: boolean } | null {
  if (!item.dueDate) return null;
  const todayStr = formatLocalDateStr(now);
  const tomorrowStr = addDaysToDateStr(todayStr, 1);
  const yesterdayStr = addDaysToDateStr(todayStr, -1);

  const overdue = isReminderOverdue(item, now);
  const isToday = item.dueDate === todayStr;
  const isTomorrow = item.dueDate === tomorrowStr;

  let dayPart = '';
  if (isToday) {
    dayPart = '今天';
  } else if (isTomorrow) {
    dayPart = '明天';
  } else if (item.dueDate === yesterdayStr) {
    dayPart = '昨天';
  } else {
    const dt = parseLocalDate(item.dueDate);
    const sameYear = dt.getFullYear() === now.getFullYear();
    const monthDay = `${dt.getMonth() + 1}月${dt.getDate()}日`;
    dayPart = sameYear
      ? `${monthDay} ${WEEKDAY_NAMES[dt.getDay()]}`
      : `${dt.getFullYear()}年${monthDay}`;
  }

  const timePart = item.dueTime ? ` ${item.dueTime}` : '';
  return {
    label: `${dayPart}${timePart}`,
    isOverdue: overdue,
    isToday,
    isTomorrow,
  };
}

export function formatDateGroupHeading(dateStr: string, now: Date = new Date()): string {
  const todayStr = formatLocalDateStr(now);
  const yesterdayStr = addDaysToDateStr(todayStr, -1);
  const tomorrowStr = addDaysToDateStr(todayStr, 1);
  const dt = parseLocalDate(dateStr);
  const base = `${dt.getMonth() + 1}月${dt.getDate()}日 ${WEEKDAY_FULL_NAMES[dt.getDay()]}`;

  if (dateStr === todayStr) return `今天 · ${base}`;
  if (dateStr === yesterdayStr) return `昨天 · ${base}`;
  if (dateStr === tomorrowStr) return `明天 · ${base}`;
  if (dt.getFullYear() !== now.getFullYear()) {
    return `${dt.getFullYear()}年${base}`;
  }
  return base;
}

/**
 * Parse inline #tags and !priority markers from quick-add input.
 * Example: "完成接口联调 #后端 #API !!!" -> { title: "完成接口联调", tags: ["后端", "API"], priority: "high" }
 */
export function parseQuickReminderInput(raw: string): {
  title: string;
  tags: string[];
  priority?: ReminderPriority;
} {
  let working = raw.trim();
  const tags: string[] = [];

  // Extract #tag tokens
  working = working.replace(/(?:^|\s)#([^\s#]+)/g, (_match, tagVal) => {
    const cleanTag = tagVal.trim();
    if (cleanTag && !tags.includes(cleanTag)) {
      tags.push(cleanTag);
    }
    return ' ';
  });

  let priority: ReminderPriority | undefined;
  if (/(?:^|\s)(!!!|!高|!紧急)(?:\s|$)/.test(working)) {
    priority = 'high';
    working = working.replace(/(?:^|\s)(!!!|!高|!紧急)(?:\s|$)/g, ' ');
  } else if (/(?:^|\s)(!!|!中)(?:\s|$)/.test(working)) {
    priority = 'medium';
    working = working.replace(/(?:^|\s)(!!|!中)(?:\s|$)/g, ' ');
  } else if (/(?:^|\s)(!低)(?:\s|$)/.test(working)) {
    priority = 'low';
    working = working.replace(/(?:^|\s)(!低)(?:\s|$)/g, ' ');
  }

  const cleanTitle = working.replace(/\s+/g, ' ').trim();
  return {
    title: cleanTitle || raw.trim(),
    tags,
    priority,
  };
}

/** Check IME composition safely across Chromium, Firefox, and Safari/WebKit (WebKit bug 165004) */
export function isImeComposing(e: React.KeyboardEvent): boolean {
  return Boolean(e.nativeEvent.isComposing || (e as any).keyCode === 229 || e.nativeEvent.keyCode === 229);
}

/** Play a subtle, macOS-inspired two-tone glass chime via Web Audio API */
export function playReminderChime(): void {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const notes = [880, 1318.5]; // A5 -> E6 gentle fifth
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.11);

      gain.gain.setValueAtTime(0.0001, now + idx * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.12, now + idx * 0.11 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.11 + 0.55);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.11);
      osc.stop(now + idx * 0.11 + 0.6);
    });

    window.setTimeout(() => {
      ctx.close().catch(() => {});
    }, 1500);
  } catch {
    // Ignore audio context errors when autoplay restricted
  }
}

/** Generate clean Markdown work summary for daily/weekly standups */
export function generateWorkSummaryMarkdown(
  items: ReminderItem[],
  lists: ReminderList[],
  mode: 'today' | 'week' = 'today',
  now: Date = new Date()
): string {
  const todayStr = formatLocalDateStr(now);
  const startStr = mode === 'today' ? todayStr : addDaysToDateStr(todayStr, -6);
  const listMap = new Map(lists.map((l) => [l.id, l.name]));

  const completedInRange = items.filter((i) => {
    if (!i.completed) return false;
    const cDate = getLocalDateFromIso(i.completedAt || i.updatedAt);
    return cDate >= startStr && cDate <= todayStr;
  });

  const todayPending = items.filter(
    (i) => !i.completed && i.dueDate && i.dueDate <= todayStr
  );

  const upcoming = items
    .filter((i) => !i.completed && i.dueDate && i.dueDate > todayStr)
    .sort((a, b) => `${a.dueDate} ${a.dueTime || ''}`.localeCompare(`${b.dueDate} ${b.dueTime || ''}`))
    .slice(0, 15);

  const title =
    mode === 'today'
      ? `## 📋 每日工作记录与计划 (${todayStr})`
      : `## 📋 近7日工作总结与后续计划 (${startStr} ~ ${todayStr})`;

  const lines: string[] = [title, ''];

  lines.push(`### ✅ 已完成事项 (${completedInRange.length})`);
  if (completedInRange.length === 0) {
    lines.push('- 暂无已完成记录');
  } else {
    // Group by list
    const byList = new Map<string, ReminderItem[]>();
    for (const item of completedInRange) {
      const listName = listMap.get(item.listId) || '日常事项';
      const arr = byList.get(listName) || [];
      arr.push(item);
      byList.set(listName, arr);
    }
    for (const [listName, group] of byList.entries()) {
      lines.push(`- **${listName}**`);
      for (const item of group) {
        const noteSuffix = item.notes ? ` — _${item.notes.replace(/\n+/g, ' ').slice(0, 60)}_` : '';
        lines.push(`  - [x] ${item.title}${noteSuffix}`);
      }
    }
  }

  lines.push('');
  lines.push(`### 🎯 今日待推进 (${todayPending.length})`);
  if (todayPending.length === 0) {
    lines.push('- 今日待办已全部清空');
  } else {
    for (const item of todayPending) {
      const listName = listMap.get(item.listId) || '日常事项';
      const timeStr = item.dueTime ? ` (${item.dueTime})` : '';
      lines.push(`- [ ] [${listName}] ${item.title}${timeStr}`);
    }
  }

  if (upcoming.length > 0) {
    lines.push('');
    lines.push(`### 🗓️ 即将到来 (${upcoming.length})`);
    for (const item of upcoming) {
      const listName = listMap.get(item.listId) || '日常事项';
      const timeStr = item.dueTime ? ` ${item.dueTime}` : '';
      lines.push(`- [ ] ${item.dueDate}${timeStr} · [${listName}] ${item.title}`);
    }
  }

  return lines.join('\n');
}
