import React, { useMemo, useState } from 'react';
import {
  Search,
  X,
  CalendarClock,
  Layers,
  Flag,
  CheckCircle2,
  Plus,
  PlusCircle,
  Edit3,
  Archive,
  RotateCcw,
  Trash2,
  ChevronRight,
  ChevronDown,
  Hash,
  Code2,
} from 'lucide-react';
import { Project, ReminderItem, ReminderList } from '../../../types';
import {
  getLocalDateFromIso,
  getTodayDateStr,
  isReminderOverdue,
  REMINDER_COLOR_MAP,
} from '../../../utils/reminderUtils';
import { ActiveReminderView, LIST_ICON_COMPONENTS, SmartViewKey } from '../types';

interface ReminderSidebarProps {
  lists: ReminderList[];
  items: ReminderItem[];
  projects: Project[];
  activeView: ActiveReminderView;
  searchQuery: string;
  onSelectView: (view: ActiveReminderView) => void;
  onSearchChange: (q: string) => void;
  onNewList: () => void;
  onEditList: (list: ReminderList) => void;
  onToggleArchiveList: (list: ReminderList) => void;
  onDeleteList: (list: ReminderList) => void;
  onQuickFocusInput: () => void;
}

export const ReminderSidebar: React.FC<ReminderSidebarProps> = ({
  lists,
  items,
  projects,
  activeView,
  searchQuery,
  onSelectView,
  onSearchChange,
  onNewList,
  onEditList,
  onToggleArchiveList,
  onDeleteList,
  onQuickFocusInput,
}) => {
  const [showArchivedLists, setShowArchivedLists] = useState(false);

  const now = new Date();
  const todayStr = getTodayDateStr(now);
  const dayOfMonth = now.getDate();

  const archivedListIds = useMemo(
    () => new Set(lists.filter((l) => l.archived).map((l) => l.id)),
    [lists]
  );

  const activeItems = useMemo(
    () => items.filter((i) => !archivedListIds.has(i.listId)),
    [items, archivedListIds]
  );

  const stats = useMemo(() => {
    let todayPending = 0;
    let scheduled = 0;
    let allPending = 0;
    let flagged = 0;
    let completedTotal = 0;
    let completedToday = 0;
    let overdueCount = 0;

    for (const item of activeItems) {
      if (item.completed) {
        completedTotal++;
        if (getLocalDateFromIso(item.completedAt) === todayStr) {
          completedToday++;
        }
      } else {
        allPending++;
        if (item.flagged) flagged++;
        if (item.dueDate) {
          scheduled++;
          if (item.dueDate <= todayStr) {
            todayPending++;
          }
          if (isReminderOverdue(item, now)) {
            overdueCount++;
          }
        }
      }
    }

    return {
      todayPending,
      scheduled,
      allPending,
      flagged,
      completedTotal,
      completedToday,
      overdueCount,
    };
  }, [activeItems, todayStr]);

  const listStatsMap = useMemo(() => {
    const map = new Map<string, { pending: number; overdue: number }>();
    for (const item of items) {
      if (item.completed) continue;
      const cur = map.get(item.listId) || { pending: 0, overdue: 0 };
      cur.pending++;
      if (isReminderOverdue(item, now)) {
        cur.overdue++;
      }
      map.set(item.listId, cur);
    }
    return map;
  }, [items]);

  const allTags = useMemo(() => {
    const tagCount = new Map<string, number>();
    for (const item of activeItems) {
      if (item.completed) continue;
      for (const t of item.tags || []) {
        tagCount.set(t, (tagCount.get(t) || 0) + 1);
      }
    }
    return Array.from(tagCount.entries()).sort((a, b) => b[1] - a[1]);
  }, [activeItems]);

  const activeLists = useMemo(() => lists.filter((l) => !l.archived), [lists]);
  const archivedLists = useMemo(() => lists.filter((l) => l.archived), [lists]);
  const projectSet = useMemo(() => new Set(projects.map((p) => p.id)), [projects]);

  const isSmartActive = (key: SmartViewKey) =>
    !searchQuery && activeView.kind === 'smart' && activeView.key === key;

  return (
    <aside className="w-68 flex-shrink-0 bg-background/95 border-r border-border flex flex-col h-full select-none">
      {/* Top Search Input */}
      <div className="p-3 pb-2">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-text-tertiary absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="搜索事项、备注或 #标签"
            aria-label="搜索提醒事项"
            className="w-full pl-8 pr-7 py-1.5 rounded-lg bg-background-secondary/90 border border-border text-xs text-text-primary placeholder:text-text-tertiary focus:outline-none focus:ring-2 focus:ring-primary/25 focus:border-primary transition-all"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="清空搜索"
              className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded-full text-text-tertiary hover:text-text-primary hover:bg-background-tertiary cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto px-3 py-1.5 space-y-4 scrollbar-thin">
        {/* macOS Reminders 2x2 Smart Lists Grid */}
        <div className="grid grid-cols-2 gap-2">
          {/* Today */}
          <button
            type="button"
            onClick={() => {
              onSearchChange('');
              onSelectView({ kind: 'smart', key: 'today' });
            }}
            className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between min-h-[68px] ${
              isSmartActive('today')
                ? 'bg-[#007AFF] text-white border-[#007AFF] shadow-md shadow-[#007AFF]/20'
                : 'bg-card hover:bg-background-secondary border-border text-text-primary'
            }`}
          >
            <div className="flex items-center justify-between w-full">
              <div
                className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-[11px] ${
                  isSmartActive('today')
                    ? 'bg-white text-[#007AFF]'
                    : 'bg-[#007AFF] text-white'
                }`}
              >
                {dayOfMonth}
              </div>
              <span className="text-lg font-bold tabular-nums leading-none">
                {stats.todayPending}
              </span>
            </div>
            <div className="flex items-center justify-between mt-2">
              <span
                className={`text-xs font-semibold ${
                  isSmartActive('today') ? 'text-white' : 'text-text-secondary'
                }`}
              >
                今天
              </span>
              {stats.overdueCount > 0 && (
                <span
                  className={`text-[10px] font-medium px-1.5 py-0.2 rounded-full ${
                    isSmartActive('today')
                      ? 'bg-white/20 text-white'
                      : 'bg-[#FF3B30]/12 text-[#FF3B30]'
                  }`}
                >
                  逾期 {stats.overdueCount}
                </span>
              )}
            </div>
          </button>

          {/* Scheduled */}
          <button
            type="button"
            onClick={() => {
              onSearchChange('');
              onSelectView({ kind: 'smart', key: 'scheduled' });
            }}
            className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between min-h-[68px] ${
              isSmartActive('scheduled')
                ? 'bg-[#FF3B30] text-white border-[#FF3B30] shadow-md shadow-[#FF3B30]/20'
                : 'bg-card hover:bg-background-secondary border-border text-text-primary'
            }`}
          >
            <div className="flex items-center justify-between w-full">
              <div
                className={`w-7 h-7 rounded-full flex items-center justify-center ${
                  isSmartActive('scheduled')
                    ? 'bg-white text-[#FF3B30]'
                    : 'bg-[#FF3B30] text-white'
                }`}
              >
                <CalendarClock className="w-3.5 h-3.5" />
              </div>
              <span className="text-lg font-bold tabular-nums leading-none">
                {stats.scheduled}
              </span>
            </div>
            <div className="mt-2">
              <span
                className={`text-xs font-semibold ${
                  isSmartActive('scheduled') ? 'text-white' : 'text-text-secondary'
                }`}
              >
                计划
              </span>
            </div>
          </button>

          {/* All */}
          <button
            type="button"
            onClick={() => {
              onSearchChange('');
              onSelectView({ kind: 'smart', key: 'all' });
            }}
            className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between min-h-[68px] ${
              isSmartActive('all')
                ? 'bg-slate-700 dark:bg-slate-600 text-white border-slate-700 dark:border-slate-500 shadow-md'
                : 'bg-card hover:bg-background-secondary border-border text-text-primary'
            }`}
          >
            <div className="flex items-center justify-between w-full">
              <div
                className={`w-7 h-7 rounded-full flex items-center justify-center ${
                  isSmartActive('all')
                    ? 'bg-white text-slate-700'
                    : 'bg-slate-600 text-white'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
              </div>
              <span className="text-lg font-bold tabular-nums leading-none">
                {stats.allPending}
              </span>
            </div>
            <div className="mt-2">
              <span
                className={`text-xs font-semibold ${
                  isSmartActive('all') ? 'text-white' : 'text-text-secondary'
                }`}
              >
                全部
              </span>
            </div>
          </button>

          {/* Flagged */}
          <button
            type="button"
            onClick={() => {
              onSearchChange('');
              onSelectView({ kind: 'smart', key: 'flagged' });
            }}
            className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between min-h-[68px] ${
              isSmartActive('flagged')
                ? 'bg-[#FF9500] text-white border-[#FF9500] shadow-md shadow-[#FF9500]/20'
                : 'bg-card hover:bg-background-secondary border-border text-text-primary'
            }`}
          >
            <div className="flex items-center justify-between w-full">
              <div
                className={`w-7 h-7 rounded-full flex items-center justify-center ${
                  isSmartActive('flagged')
                    ? 'bg-white text-[#FF9500]'
                    : 'bg-[#FF9500] text-white'
                }`}
              >
                <Flag className="w-3.5 h-3.5 fill-current" />
              </div>
              <span className="text-lg font-bold tabular-nums leading-none">
                {stats.flagged}
              </span>
            </div>
            <div className="mt-2">
              <span
                className={`text-xs font-semibold ${
                  isSmartActive('flagged') ? 'text-white' : 'text-text-secondary'
                }`}
              >
                旗标
              </span>
            </div>
          </button>

          {/* Completed / Daily Work Log (Full Width) */}
          <button
            type="button"
            onClick={() => {
              onSearchChange('');
              onSelectView({ kind: 'smart', key: 'completed' });
            }}
            className={`col-span-2 px-3 py-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between ${
              isSmartActive('completed')
                ? 'bg-[#34C759] text-white border-[#34C759] shadow-md shadow-[#34C759]/20'
                : 'bg-card hover:bg-background-secondary border-border text-text-primary'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={`w-7 h-7 rounded-full flex-shrink-0 flex items-center justify-center ${
                  isSmartActive('completed')
                    ? 'bg-white text-[#28A745]'
                    : 'bg-[#34C759] text-white'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
              </div>
              <div className="min-w-0">
                <div
                  className={`text-xs font-semibold truncate ${
                    isSmartActive('completed') ? 'text-white' : 'text-text-primary'
                  }`}
                >
                  已完成 · 每日记录
                </div>
                <div
                  className={`text-[10px] truncate ${
                    isSmartActive('completed') ? 'text-white/85' : 'text-text-tertiary'
                  }`}
                >
                  今日已记录 {stats.completedToday} 项工作
                </div>
              </div>
            </div>
            <span className="text-base font-bold tabular-nums ml-2">
              {stats.completedTotal}
            </span>
          </button>
        </div>

        {/* My Lists / Project Lists */}
        <div>
          <div className="flex items-center justify-between px-1.5 mb-1.5">
            <span className="text-[11px] font-semibold text-text-tertiary tracking-wide">
              我的列表
            </span>
            <button
              type="button"
              onClick={onNewList}
              title="新建列表"
              aria-label="新建列表"
              className="p-0.5 rounded hover:bg-background-secondary text-text-tertiary hover:text-primary transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-0.5">
            {activeLists.map((list) => {
              const isSelected =
                !searchQuery && activeView.kind === 'list' && activeView.listId === list.id;
              const palette = REMINDER_COLOR_MAP[list.color || 'blue'] || REMINDER_COLOR_MAP.blue;
              const IconComp = LIST_ICON_COMPONENTS[list.icon || 'list'] || LIST_ICON_COMPONENTS.list;
              const stat = listStatsMap.get(list.id) || { pending: 0, overdue: 0 };
              const hasProject = Boolean(list.projectId && projectSet.has(list.projectId));

              return (
                <div
                  key={list.id}
                  className={`group flex items-center gap-2 px-2 py-1.5 rounded-lg transition-colors ${
                    isSelected
                      ? 'bg-primary/12 text-primary font-medium'
                      : 'hover:bg-background-secondary text-text-primary'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSearchChange('');
                      onSelectView({ kind: 'list', listId: list.id });
                    }}
                    className="flex-1 min-w-0 flex items-center gap-2.5 text-left cursor-pointer"
                  >
                    <span
                      className={`w-6 h-6 rounded-full ${palette.bgClass} text-white flex items-center justify-center flex-shrink-0 shadow-xs`}
                    >
                      <IconComp className="w-3.5 h-3.5" />
                    </span>
                    <span className="text-xs truncate flex-1">{list.name}</span>
                    {hasProject && (
                      <span
                        title="已关联本地项目"
                        className="text-text-tertiary flex-shrink-0"
                      >
                        <Code2 className="w-3 h-3" />
                      </span>
                    )}
                  </button>

                  {/* Hover/Focus quick actions */}
                  <div className="hidden group-hover:flex group-focus-within:flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onEditList(list);
                      }}
                      title="编辑列表"
                      aria-label={`编辑 ${list.name}`}
                      className="p-1 rounded hover:bg-background-tertiary text-text-tertiary hover:text-text-primary cursor-pointer"
                    >
                      <Edit3 className="w-3 h-3" />
                    </button>
                    {!list.isSystem && (
                      <>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleArchiveList(list);
                          }}
                          title="归档列表"
                          aria-label={`归档 ${list.name}`}
                          className="p-1 rounded hover:bg-background-tertiary text-text-tertiary hover:text-text-primary cursor-pointer"
                        >
                          <Archive className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteList(list);
                          }}
                          title="删除列表"
                          aria-label={`删除 ${list.name}`}
                          className="p-1 rounded hover:bg-[#FF3B30]/15 text-text-tertiary hover:text-[#FF3B30] cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </>
                    )}
                  </div>

                  {/* Count & Overdue indicator (hidden while hovering actions) */}
                  <div className="flex group-hover:hidden group-focus-within:hidden items-center gap-1.5 flex-shrink-0">
                    {stat.overdue > 0 && (
                      <span
                        className="w-1.5 h-1.5 rounded-full bg-[#FF3B30]"
                        title={`${stat.overdue} 项已逾期`}
                      />
                    )}
                    <span className="text-xs text-text-tertiary tabular-nums">
                      {stat.pending > 0 ? stat.pending : ''}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Tags section */}
        {allTags.length > 0 && (
          <div>
            <div className="px-1.5 mb-1.5 text-[11px] font-semibold text-text-tertiary tracking-wide">
              标签
            </div>
            <div className="flex flex-wrap gap-1.5 px-1">
              {allTags.map(([tag, count]) => {
                const selected =
                  !searchQuery && activeView.kind === 'tag' && activeView.tag === tag;
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => {
                      onSearchChange('');
                      onSelectView({ kind: 'tag', tag });
                    }}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${
                      selected
                        ? 'bg-primary text-white shadow-xs'
                        : 'bg-background-secondary hover:bg-background-tertiary text-text-secondary border border-border/60'
                    }`}
                  >
                    <Hash className="w-2.5 h-2.5 opacity-75" />
                    <span>{tag}</span>
                    <span className="opacity-65 text-[10px]">{count}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Archived Lists Section */}
        {archivedLists.length > 0 && (
          <div className="pt-1">
            <button
              type="button"
              onClick={() => setShowArchivedLists((v) => !v)}
              className="w-full flex items-center justify-between px-1.5 py-1 text-[11px] font-medium text-text-tertiary hover:text-text-secondary cursor-pointer"
            >
              <span>已归档列表 ({archivedLists.length})</span>
              {showArchivedLists ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
            </button>
            {showArchivedLists && (
              <div className="mt-1 space-y-0.5 opacity-75">
                {archivedLists.map((list) => {
                  const isSelected =
                    !searchQuery && activeView.kind === 'list' && activeView.listId === list.id;
                  const palette =
                    REMINDER_COLOR_MAP[list.color || 'slate'] || REMINDER_COLOR_MAP.slate;
                  const IconComp =
                    LIST_ICON_COMPONENTS[list.icon || 'list'] || LIST_ICON_COMPONENTS.list;

                  return (
                    <div
                      key={list.id}
                      className={`group flex items-center gap-2 px-2 py-1.5 rounded-lg transition-colors ${
                        isSelected
                          ? 'bg-primary/12 text-primary font-medium'
                          : 'hover:bg-background-secondary text-text-secondary'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSearchChange('');
                          onSelectView({ kind: 'list', listId: list.id });
                        }}
                        className="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer"
                      >
                        <span
                          className={`w-5 h-5 rounded-full ${palette.bgClass} text-white flex items-center justify-center flex-shrink-0`}
                        >
                          <IconComp className="w-3 h-3" />
                        </span>
                        <span className="text-xs truncate">{list.name}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleArchiveList(list)}
                        title="取消归档"
                        className="p-1 rounded hover:bg-background-tertiary text-text-tertiary hover:text-primary cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteList(list)}
                        title="永久删除"
                        className="p-1 rounded hover:bg-[#FF3B30]/15 text-text-tertiary hover:text-[#FF3B30] cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* macOS Reminders Bottom Action Bar */}
      <div className="px-3 py-2.5 border-t border-border bg-background/80 flex items-center justify-between text-xs">
        <button
          type="button"
          onClick={onQuickFocusInput}
          className="flex items-center gap-1.5 font-medium text-text-secondary hover:text-primary transition-colors cursor-pointer"
        >
          <PlusCircle className="w-4 h-4" />
          <span>新建事项</span>
        </button>
        <button
          type="button"
          onClick={onNewList}
          className="font-medium text-text-tertiary hover:text-text-primary transition-colors cursor-pointer"
        >
          添加列表
        </button>
      </div>
    </aside>
  );
};
