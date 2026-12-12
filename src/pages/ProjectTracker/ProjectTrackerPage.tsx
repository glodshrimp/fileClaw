import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Plus,
  Calendar,
  Clock,
  Flag,
  Repeat,
  Eye,
  EyeOff,
  FileText,
  Copy,
  PanelLeftClose,
  PanelLeftOpen,
  Code2,
  FolderOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Trash2,
  Sparkles,
  ArrowUpDown,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { useReminderActions } from '../../hooks/useReminderActions';
import { useWorkspaceStore } from '../../contexts/useWorkspaceStore';
import { confirmDialog } from '../../components/ui/ModalDialog';
import { toast } from '../../contexts/useToastStore';
import { copyToClipboard } from '../../utils/copy';
import {
  ReminderColor,
  ReminderItem,
  ReminderList,
  ReminderListIcon,
  ReminderPriority,
  ReminderRepeat,
} from '../../types';
import {
  addDaysToDateStr,
  formatDateGroupHeading,
  generateWorkSummaryMarkdown,
  getLocalDateFromIso,
  getNextMondayDateStr,
  getTodayDateStr,
  getTomorrowDateStr,
  isImeComposing,
  isReminderOverdue,
  parseQuickReminderInput,
  PRIORITY_LABELS,
  REMINDER_COLOR_MAP,
  REPEAT_LABELS,
} from '../../utils/reminderUtils';
import { ActiveReminderView, ReminderSortBy } from './types';
import { ReminderSidebar } from './components/ReminderSidebar';
import { ReminderRow } from './components/ReminderRow';
import { ReminderInspector } from './components/ReminderInspector';
import { ListModal } from './components/ListModal';

interface ReminderGroup {
  id: string;
  title: string;
  accentClass?: string;
  badgeCount?: number;
  items: ReminderItem[];
  showListBadge?: boolean;
  showCompletedTimestamp?: boolean;
  extraAction?: {
    label: string;
    onClick: (e: React.MouseEvent) => void;
  };
}

const ProjectTrackerPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { state } = useApp();
  const {
    lists,
    items,
    createItem,
    updateItem,
    deleteItem,
    toggleComplete,
    snoozeItem,
    createList,
    updateList,
    deleteList,
    clearCompleted,
  } = useReminderActions();

  // Layout & Navigation state
  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [activeView, setActiveView] = useState<ActiveReminderView>({
    kind: 'smart',
    key: 'today',
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<ReminderSortBy>('smart');
  const [showCompleted, setShowCompleted] = useState(false);
  const [showTodayDoneSection, setShowTodayDoneSection] = useState(true);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);

  // List Modal state
  const [listModalOpen, setListModalOpen] = useState(false);
  const [editingList, setEditingList] = useState<ReminderList | null>(null);

  // Quick-Add Composer state
  const quickInputRef = useRef<HTMLInputElement>(null);
  const [quickTitle, setQuickTitle] = useState('');
  const [quickFocused, setQuickFocused] = useState(false);
  const [quickRecordAsDone, setQuickRecordAsDone] = useState(false);
  const [quickListId, setQuickListId] = useState<string>('inbox');
  const [quickDueDate, setQuickDueDate] = useState<string>('');
  const [quickDueTime, setQuickDueTime] = useState<string>('');
  const [quickRepeat, setQuickRepeat] = useState<ReminderRepeat>('none');
  const [quickPriority, setQuickPriority] = useState<ReminderPriority>('none');
  const [quickFlagged, setQuickFlagged] = useState(false);

  const now = new Date();
  const todayStr = getTodayDateStr(now);
  const tomorrowStr = getTomorrowDateStr(now);
  const nextMondayStr = getNextMondayDateStr(now);

  useEffect(() => {
    const q = searchParams.get('search');
    if (q) setSearchQuery(q);
  }, [searchParams]);

  // Synchronize Quick-Add defaults whenever activeView changes
  useEffect(() => {
    if (activeView.kind === 'smart') {
      if (activeView.key === 'today') {
        setQuickRecordAsDone(false);
        setQuickDueDate(todayStr);
        setQuickFlagged(false);
      } else if (activeView.key === 'scheduled') {
        setQuickRecordAsDone(false);
        setQuickDueDate(tomorrowStr);
        setQuickFlagged(false);
      } else if (activeView.key === 'flagged') {
        setQuickRecordAsDone(false);
        setQuickDueDate('');
        setQuickFlagged(true);
      } else if (activeView.key === 'completed') {
        setQuickRecordAsDone(true);
        setQuickDueDate(todayStr);
        setQuickFlagged(false);
      } else {
        setQuickRecordAsDone(false);
        setQuickDueDate('');
        setQuickFlagged(false);
      }
    } else if (activeView.kind === 'list') {
      setQuickRecordAsDone(false);
      setQuickListId(activeView.listId);
      setQuickDueDate('');
      setQuickFlagged(false);
    } else if (activeView.kind === 'tag') {
      setQuickRecordAsDone(false);
      setQuickDueDate('');
      setQuickFlagged(false);
    }
  }, [activeView, todayStr, tomorrowStr]);

  // Ensure quickListId always points to a valid list
  useEffect(() => {
    if (lists.length > 0 && !lists.some((l) => l.id === quickListId)) {
      setQuickListId(lists[0].id);
    }
  }, [lists, quickListId]);

  const listMap = useMemo(() => new Map(lists.map((l) => [l.id, l])), [lists]);
  const archivedListIds = useMemo(
    () => new Set(lists.filter((l) => l.archived).map((l) => l.id)),
    [lists]
  );

  const allExistingTags = useMemo(() => {
    const set = new Set<string>();
    for (const i of items) {
      for (const t of i.tags || []) set.add(t);
    }
    return Array.from(set);
  }, [items]);

  const selectedItem = useMemo(
    () => (selectedItemId ? items.find((i) => i.id === selectedItemId) || null : null),
    [items, selectedItemId]
  );

  // Sorting comparator
  const sortItems = (arr: ReminderItem[]): ReminderItem[] => {
    const copy = [...arr];
    copy.sort((a, b) => {
      if (a.completed !== b.completed) return a.completed ? 1 : -1;

      if (sortBy === 'priority') {
        const pa = PRIORITY_LABELS[a.priority || 'none'].rank;
        const pb = PRIORITY_LABELS[b.priority || 'none'].rank;
        if (pa !== pb) return pb - pa;
      }

      if (sortBy === 'dueDate' || sortBy === 'smart') {
        const da = a.dueDate ? `${a.dueDate} ${a.dueTime || '23:59'}` : '9999-99-99';
        const db = b.dueDate ? `${b.dueDate} ${b.dueTime || '23:59'}` : '9999-99-99';
        if (da !== db) return da.localeCompare(db);
      }

      if (sortBy === 'smart') {
        if (a.flagged !== b.flagged) return a.flagged ? -1 : 1;
        const pa = PRIORITY_LABELS[a.priority || 'none'].rank;
        const pb = PRIORITY_LABELS[b.priority || 'none'].rank;
        if (pa !== pb) return pb - pa;
      }

      return b.createdAt.localeCompare(a.createdAt);
    });
    return copy;
  };

  // Current Header Metadata
  const viewHeader = useMemo(() => {
    if (searchQuery.trim()) {
      return {
        title: `搜索：“${searchQuery.trim()}”`,
        subtitle: '跨列表检索事项标题、备注与标签',
        colorClass: 'text-primary',
        linkedProject: null,
        currentList: null,
      };
    }

    if (activeView.kind === 'smart') {
      switch (activeView.key) {
        case 'today':
          return {
            title: '今天',
            subtitle: `${formatDateGroupHeading(todayStr, now).replace(/^今天 · /, '')} · 记录今日完成与待办提醒`,
            colorClass: 'text-[#007AFF] dark:text-[#409CFF]',
            linkedProject: null,
            currentList: null,
          };
        case 'scheduled':
          return {
            title: '计划',
            subtitle: '按时间轴梳理即将到来的工作安排与定时提醒',
            colorClass: 'text-[#FF3B30] dark:text-[#FF6961]',
            linkedProject: null,
            currentList: null,
          };
        case 'all':
          return {
            title: '全部',
            subtitle: '按项目列表汇总展示所有追踪事项',
            colorClass: 'text-slate-700 dark:text-slate-200',
            linkedProject: null,
            currentList: null,
          };
        case 'flagged':
          return {
            title: '旗标',
            subtitle: '重点关注的星标优先事项',
            colorClass: 'text-[#FF9500] dark:text-[#FFB340]',
            linkedProject: null,
            currentList: null,
          };
        case 'completed':
          return {
            title: '已完成 · 每日记录',
            subtitle: '按日期自动归档每天做过的事，支持一键生成工作日报/周报',
            colorClass: 'text-[#28A745] dark:text-[#30D158]',
            linkedProject: null,
            currentList: null,
          };
      }
    }

    if (activeView.kind === 'tag') {
      return {
        title: `#${activeView.tag}`,
        subtitle: '标签筛选视图',
        colorClass: 'text-primary',
        linkedProject: null,
        currentList: null,
      };
    }

    const currentList = listMap.get(activeView.listId) || null;
    const palette =
      REMINDER_COLOR_MAP[currentList?.color || 'blue'] || REMINDER_COLOR_MAP.blue;
    const linkedProject = currentList?.projectId
      ? state.projects.find((p) => p.id === currentList.projectId) || null
      : null;

    return {
      title: currentList?.name || '列表',
      subtitle: currentList?.description || (linkedProject ? `关联项目：${linkedProject.path}` : ''),
      colorClass: palette.textClass,
      linkedProject,
      currentList,
    };
  }, [activeView, searchQuery, listMap, state.projects, todayStr]);

  // Reschedule all overdue items to Today
  const handleMoveAllOverdueToToday = async () => {
    const overdueList = items.filter(
      (i) => !i.completed && !archivedListIds.has(i.listId) && i.dueDate && i.dueDate < todayStr
    );
    for (const item of overdueList) {
      await updateItem(item.id, {
        dueDate: todayStr,
        lastNotifiedKey: undefined,
      });
    }
    toast.success('已顺延至今天', `共将 ${overdueList.length} 项逾期事项移至今日计划`);
  };

  // Compute Display Groups for the Active View
  const { groups, primaryCount, completedInCurrentViewCount } = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    // 1. Search Mode
    if (q) {
      const matched = items.filter((i) => {
        const list = listMap.get(i.listId);
        const hay = `${i.title} ${i.notes || ''} ${(i.tags || []).join(' ')} ${list?.name || ''}`.toLowerCase();
        return hay.includes(q);
      });
      const pending = sortItems(matched.filter((i) => !i.completed));
      const done = matched
        .filter((i) => i.completed)
        .sort((a, b) => (b.completedAt || b.updatedAt).localeCompare(a.completedAt || a.updatedAt));

      const resultGroups: ReminderGroup[] = [];
      if (pending.length > 0) {
        resultGroups.push({
          id: 'search-pending',
          title: '未完成事项',
          items: pending,
          showListBadge: true,
        });
      }
      if (done.length > 0) {
        resultGroups.push({
          id: 'search-done',
          title: '已完成记录',
          items: done,
          showListBadge: true,
          showCompletedTimestamp: true,
        });
      }
      return {
        groups: resultGroups,
        primaryCount: matched.length,
        completedInCurrentViewCount: done.length,
      };
    }

    const nonArchivedItems = items.filter((i) => !archivedListIds.has(i.listId));

    // 2. Smart View: TODAY
    if (activeView.kind === 'smart' && activeView.key === 'today') {
      const overdue = sortItems(
        nonArchivedItems.filter((i) => !i.completed && isReminderOverdue(i, now))
      );
      const overdueSet = new Set(overdue.map((i) => i.id));
      const dueToday = sortItems(
        nonArchivedItems.filter(
          (i) => !i.completed && !overdueSet.has(i.id) && i.dueDate === todayStr
        )
      );
      const doneToday = nonArchivedItems
        .filter((i) => i.completed && getLocalDateFromIso(i.completedAt) === todayStr)
        .sort((a, b) => (b.completedAt || '').localeCompare(a.completedAt || ''));

      const pastDaysOverdueCount = overdue.filter(
        (i) => i.dueDate && i.dueDate < todayStr
      ).length;

      const resultGroups: ReminderGroup[] = [];
      if (overdue.length > 0) {
        resultGroups.push({
          id: 'today-overdue',
          title: '已逾期 / 已到提醒时间',
          accentClass: 'text-[#FF3B30]',
          badgeCount: overdue.length,
          items: overdue,
          showListBadge: true,
          extraAction:
            pastDaysOverdueCount > 0
              ? {
                  label: '将往日逾期顺延至今天',
                  onClick: () => handleMoveAllOverdueToToday(),
                }
              : undefined,
        });
      }

      resultGroups.push({
        id: 'today-active',
        title: overdue.length > 0 ? '今日待办' : '',
        accentClass: 'text-[#007AFF]',
        items: dueToday,
        showListBadge: true,
      });

      return {
        groups: resultGroups,
        primaryCount: overdue.length + dueToday.length,
        completedInCurrentViewCount: doneToday.length,
      };
    }

    // 3. Smart View: SCHEDULED
    if (activeView.kind === 'smart' && activeView.key === 'scheduled') {
      const scheduled = nonArchivedItems.filter((i) => !i.completed && Boolean(i.dueDate));
      const next7Limit = addDaysToDateStr(todayStr, 7);

      const pastOverdue = sortItems(scheduled.filter((i) => i.dueDate! < todayStr));
      const todayBucket = sortItems(scheduled.filter((i) => i.dueDate === todayStr));
      const tomorrowBucket = sortItems(scheduled.filter((i) => i.dueDate === tomorrowStr));
      const weekBucket = sortItems(
        scheduled.filter((i) => i.dueDate! > tomorrowStr && i.dueDate! <= next7Limit)
      );
      const laterBucket = sortItems(scheduled.filter((i) => i.dueDate! > next7Limit));

      const resultGroups: ReminderGroup[] = [];
      if (pastOverdue.length > 0) {
        resultGroups.push({
          id: 'sched-overdue',
          title: '往日逾期',
          accentClass: 'text-[#FF3B30]',
          items: pastOverdue,
          showListBadge: true,
          extraAction: {
            label: '全部顺延至今天',
            onClick: () => handleMoveAllOverdueToToday(),
          },
        });
      }
      if (todayBucket.length > 0) {
        resultGroups.push({
          id: 'sched-today',
          title: formatDateGroupHeading(todayStr, now),
          accentClass: 'text-[#007AFF]',
          items: todayBucket,
          showListBadge: true,
        });
      }
      if (tomorrowBucket.length > 0) {
        resultGroups.push({
          id: 'sched-tomorrow',
          title: formatDateGroupHeading(tomorrowStr, now),
          items: tomorrowBucket,
          showListBadge: true,
        });
      }
      if (weekBucket.length > 0) {
        resultGroups.push({
          id: 'sched-week',
          title: '未来 7 天',
          items: weekBucket,
          showListBadge: true,
        });
      }
      if (laterBucket.length > 0) {
        resultGroups.push({
          id: 'sched-later',
          title: '更晚计划',
          items: laterBucket,
          showListBadge: true,
        });
      }

      return {
        groups: resultGroups,
        primaryCount: scheduled.length,
        completedInCurrentViewCount: 0,
      };
    }

    // 4. Smart View: ALL (grouped by List)
    if (activeView.kind === 'smart' && activeView.key === 'all') {
      const resultGroups: ReminderGroup[] = [];
      let totalActive = 0;
      let totalCompleted = 0;

      for (const list of lists.filter((l) => !l.archived)) {
        const listItems = items.filter((i) => i.listId === list.id);
        const active = listItems.filter((i) => !i.completed);
        const done = listItems.filter((i) => i.completed);
        totalActive += active.length;
        totalCompleted += done.length;

        const visible = showCompleted
          ? [...sortItems(active), ...done]
          : sortItems(active);
        if (visible.length > 0) {
          const palette =
            REMINDER_COLOR_MAP[list.color || 'blue'] || REMINDER_COLOR_MAP.blue;
          resultGroups.push({
            id: `all-list-${list.id}`,
            title: list.name,
            accentClass: palette.textClass,
            badgeCount: active.length,
            items: visible,
            showListBadge: false,
            showCompletedTimestamp: showCompleted,
          });
        }
      }

      return {
        groups: resultGroups,
        primaryCount: totalActive,
        completedInCurrentViewCount: totalCompleted,
      };
    }

    // 5. Smart View: FLAGGED
    if (activeView.kind === 'smart' && activeView.key === 'flagged') {
      const flaggedAll = nonArchivedItems.filter((i) => i.flagged);
      const active = sortItems(flaggedAll.filter((i) => !i.completed));
      const done = flaggedAll.filter((i) => i.completed);
      const visible = showCompleted ? [...active, ...done] : active;

      return {
        groups: [
          {
            id: 'flagged-main',
            title: '',
            items: visible,
            showListBadge: true,
            showCompletedTimestamp: showCompleted,
          },
        ],
        primaryCount: active.length,
        completedInCurrentViewCount: done.length,
      };
    }

    // 6. Smart View: COMPLETED / DAILY WORK LOG
    if (activeView.kind === 'smart' && activeView.key === 'completed') {
      const completedAll = nonArchivedItems
        .filter((i) => i.completed)
        .sort((a, b) =>
          (b.completedAt || b.updatedAt).localeCompare(a.completedAt || a.updatedAt)
        );

      const byDate = new Map<string, ReminderItem[]>();
      for (const item of completedAll) {
        const dateKey =
          getLocalDateFromIso(item.completedAt || item.updatedAt) || todayStr;
        const bucket = byDate.get(dateKey) || [];
        bucket.push(item);
        byDate.set(dateKey, bucket);
      }

      const sortedDates = Array.from(byDate.keys()).sort((a, b) => b.localeCompare(a));
      const resultGroups: ReminderGroup[] = sortedDates.map((dKey) => {
        const dayItems = byDate.get(dKey) || [];
        const heading = formatDateGroupHeading(dKey, now);
        return {
          id: `done-day-${dKey}`,
          title: heading,
          accentClass:
            dKey === todayStr
              ? 'text-emerald-600 dark:text-emerald-400'
              : 'text-text-secondary',
          badgeCount: dayItems.length,
          items: dayItems,
          showListBadge: true,
          showCompletedTimestamp: true,
          extraAction: {
            label: '复制当日记录',
            onClick: (e) => {
              const mdLines = [
                `### 📅 ${heading} 工作记录 (${dayItems.length}项)`,
                ...dayItems.map((di) => {
                  const lName = listMap.get(di.listId)?.name || '日常事项';
                  const notePart = di.notes
                    ? ` — ${di.notes.replace(/\n+/g, ' ')}`
                    : '';
                  return `- [x] [${lName}] ${di.title}${notePart}`;
                }),
              ];
              copyToClipboard(mdLines.join('\n'), e);
              toast.success('已复制当日工作记录');
            },
          },
        };
      });

      return {
        groups: resultGroups,
        primaryCount: completedAll.length,
        completedInCurrentViewCount: completedAll.length,
      };
    }

    // 7. TAG View
    if (activeView.kind === 'tag') {
      const tagged = nonArchivedItems.filter((i) =>
        (i.tags || []).includes(activeView.tag)
      );
      const active = sortItems(tagged.filter((i) => !i.completed));
      const done = tagged.filter((i) => i.completed);
      const visible = showCompleted ? [...active, ...done] : active;

      return {
        groups: [
          {
            id: `tag-${activeView.tag}`,
            title: '',
            items: visible,
            showListBadge: true,
            showCompletedTimestamp: showCompleted,
          },
        ],
        primaryCount: active.length,
        completedInCurrentViewCount: done.length,
      };
    }

    // 8. Single LIST View
    const targetListId = activeView.kind === 'list' ? activeView.listId : 'inbox';
    const listItems = items.filter((i) => i.listId === targetListId);
    const active = sortItems(listItems.filter((i) => !i.completed));
    const done = listItems
      .filter((i) => i.completed)
      .sort((a, b) =>
        (b.completedAt || b.updatedAt).localeCompare(a.completedAt || a.updatedAt)
      );

    const resultGroups: ReminderGroup[] = [
      {
        id: `list-active-${targetListId}`,
        title: '',
        items: active,
        showListBadge: false,
      },
    ];

    if (showCompleted && done.length > 0) {
      resultGroups.push({
        id: `list-done-${targetListId}`,
        title: `已完成 (${done.length})`,
        accentClass: 'text-text-tertiary',
        items: done,
        showListBadge: false,
        showCompletedTimestamp: true,
      });
    }

    return {
      groups: resultGroups,
      primaryCount: active.length,
      completedInCurrentViewCount: done.length,
    };
  }, [
    items,
    lists,
    listMap,
    archivedListIds,
    activeView,
    searchQuery,
    sortBy,
    showCompleted,
    todayStr,
    tomorrowStr,
  ]);

  // Separate Today's Completed section items for the "Today" view
  const todayCompletedItems = useMemo(() => {
    if (searchQuery.trim() || activeView.kind !== 'smart' || activeView.key !== 'today') {
      return [];
    }
    return items
      .filter(
        (i) =>
          !archivedListIds.has(i.listId) &&
          i.completed &&
          getLocalDateFromIso(i.completedAt) === todayStr
      )
      .sort((a, b) => (b.completedAt || '').localeCompare(a.completedAt || ''));
  }, [items, archivedListIds, activeView, searchQuery, todayStr]);

  // Quick-Add Submit Handler
  const handleQuickAdd = async () => {
    if (!quickTitle.trim()) return;
    const parsed = parseQuickReminderInput(quickTitle);
    const mergedTags = [...parsed.tags];
    if (
      activeView.kind === 'tag' &&
      !mergedTags.includes(activeView.tag)
    ) {
      mergedTags.push(activeView.tag);
    }

    const targetListId =
      activeView.kind === 'list' ? activeView.listId : quickListId || 'inbox';

    let completedAtIso: string | undefined;
    if (quickRecordAsDone) {
      if (quickDueDate && quickDueDate !== todayStr) {
        const [y, m, d] = quickDueDate.split('-').map(Number);
        completedAtIso = new Date(y, m - 1, d, 18, 0, 0).toISOString();
      } else {
        completedAtIso = new Date().toISOString();
      }
    }

    await createItem({
      listId: targetListId,
      title: parsed.title,
      completed: quickRecordAsDone,
      completedAt: completedAtIso,
      dueDate: quickRecordAsDone ? undefined : quickDueDate || undefined,
      dueTime: quickRecordAsDone ? undefined : quickDueTime || undefined,
      repeat: quickRecordAsDone ? 'none' : quickRepeat,
      priority: parsed.priority || quickPriority,
      flagged: quickFlagged,
      tags: mergedTags,
      subtasks: [],
    });

    setQuickTitle('');
    setQuickDueTime('');
    setQuickRepeat('none');
    setQuickPriority('none');
    if (!(activeView.kind === 'smart' && activeView.key === 'flagged')) {
      setQuickFlagged(false);
    }
  };

  // Delete Item with Confirmation
  const handleRequestDeleteItem = async (item: ReminderItem) => {
    const ok = await confirmDialog({
      title: '删除事项',
      message: `确定要删除“${item.title}”吗？此操作无法撤销。`,
      confirmText: '删除',
      variant: 'danger',
    });
    if (!ok) return;
    if (selectedItemId === item.id) {
      setSelectedItemId(null);
    }
    await deleteItem(item.id);
  };

  // List CRUD Handlers
  const handleSaveList = async (data: {
    name: string;
    color: ReminderColor;
    icon: ReminderListIcon;
    projectId?: string;
    description?: string;
  }) => {
    if (editingList) {
      await updateList(editingList.id, data);
      toast.success('列表已更新');
    } else {
      const created = await createList(data);
      if (created) {
        setActiveView({ kind: 'list', listId: created.id });
        toast.success('列表已创建', `已切换至“${created.name}”`);
      }
    }
    setListModalOpen(false);
    setEditingList(null);
  };

  const handleRequestDeleteList = async (list: ReminderList) => {
    if (list.isSystem) return;
    const count = items.filter((i) => i.listId === list.id).length;
    const ok = await confirmDialog({
      title: `删除列表“${list.name}”`,
      message:
        count > 0
          ? `删除该列表将同时永久移除其中的 ${count} 个提醒与工作记录，确定继续吗？`
          : `确定要永久删除列表“${list.name}”吗？`,
      confirmText: '确认删除',
      variant: 'danger',
    });
    if (!ok) return;
    if (activeView.kind === 'list' && activeView.listId === list.id) {
      setActiveView({ kind: 'smart', key: 'today' });
    }
    await deleteList(list.id);
  };

  const handleRequestClearCompleted = async () => {
    const scopeListId = activeView.kind === 'list' ? activeView.listId : undefined;
    const targetName = scopeListId
      ? `“${listMap.get(scopeListId)?.name || '当前列表'}”中的`
      : '所有列表中的';
    const ok = await confirmDialog({
      title: '清理已完成记录',
      message: `确定要清空${targetName}已完成事项记录吗？清理后将无法从历史日志找回。`,
      confirmText: '清空记录',
      variant: 'danger',
    });
    if (!ok) return;
    await clearCompleted(scopeListId);
    toast.success('已清理已完成事项');
  };

  const handleCopySummary = (mode: 'today' | 'week', e: React.MouseEvent) => {
    const md = generateWorkSummaryMarkdown(items, lists, mode, now);
    copyToClipboard(md, e);
    toast.success(
      mode === 'today' ? '今日工作日报已复制' : '近7日工作总结已复制',
      '已生成标准 Markdown 清单，可直接粘贴至日报、周报或文档中'
    );
  };

  const hasAnyVisibleRows =
    groups.some((g) => g.items.length > 0) || todayCompletedItems.length > 0;

  return (
    <div className="flex h-full w-full bg-background overflow-hidden">
      {/* Left macOS Reminders Sidebar */}
      {!leftCollapsed && (
        <ReminderSidebar
          lists={lists}
          items={items}
          projects={state.projects}
          activeView={activeView}
          searchQuery={searchQuery}
          onSelectView={(v) => {
            setActiveView(v);
            setSelectedItemId(null);
          }}
          onSearchChange={setSearchQuery}
          onNewList={() => {
            setEditingList(null);
            setListModalOpen(true);
          }}
          onEditList={(list) => {
            setEditingList(list);
            setListModalOpen(true);
          }}
          onToggleArchiveList={async (list) => {
            await updateList(list.id, { archived: !list.archived });
            toast.info(list.archived ? '列表已恢复' : '列表已归档');
          }}
          onDeleteList={handleRequestDeleteList}
          onQuickFocusInput={() => {
            quickInputRef.current?.focus();
          }}
        />
      )}

      {/* Center Main Reminders List Area */}
      <div className="flex-1 min-w-0 flex flex-col h-full bg-card">
        {/* Top Toolbar + macOS Large Header */}
        <div className="px-6 pt-4 pb-3 border-b border-border/70 flex-shrink-0 space-y-2.5">
          {/* Action Bar */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setLeftCollapsed((v) => !v)}
                title={leftCollapsed ? '展开列表侧边栏' : '收起列表侧边栏'}
                aria-label={leftCollapsed ? '展开列表侧边栏' : '收起列表侧边栏'}
                className="p-1.5 rounded-lg text-text-tertiary hover:text-text-primary hover:bg-background-secondary transition-colors cursor-pointer"
              >
                {leftCollapsed ? (
                  <PanelLeftOpen className="w-4 h-4" />
                ) : (
                  <PanelLeftClose className="w-4 h-4" />
                )}
              </button>

              {viewHeader.linkedProject && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const proj = viewHeader.linkedProject!;
                      useWorkspaceStore.getState().setCurrentProject(proj);
                      navigate(`/workspace/${proj.id}`);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-primary/10 hover:bg-primary/18 text-primary text-xs font-medium transition-colors cursor-pointer"
                  >
                    <Code2 className="w-3.5 h-3.5" />
                    <span>打开工作区 ({viewHeader.linkedProject.name})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      window.electronAPI.openDirectory(viewHeader.linkedProject!.path)
                    }
                    title="在访达中打开项目目录"
                    className="p-1.5 rounded-lg bg-background-secondary hover:bg-background-tertiary text-text-secondary transition-colors cursor-pointer"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            {/* Right Toolbar Utilities */}
            <div className="flex items-center gap-1.5 flex-wrap justify-end">
              {/* Copy Daily / Weekly Markdown Report */}
              <button
                type="button"
                onClick={(e) => handleCopySummary('today', e)}
                title="复制今日已完成与待办 Markdown 日报"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-background-secondary hover:bg-background-tertiary border border-border/70 text-xs font-medium text-text-secondary hover:text-text-primary transition-colors cursor-pointer"
              >
                <Copy className="w-3 h-3" />
                <span>复制日报</span>
              </button>

              <button
                type="button"
                onClick={(e) => handleCopySummary('week', e)}
                title="复制近 7 日已完成与计划周报"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-background-secondary hover:bg-background-tertiary border border-border/70 text-xs font-medium text-text-secondary hover:text-text-primary transition-colors cursor-pointer"
              >
                <FileText className="w-3 h-3" />
                <span>复制周报</span>
              </button>

              {/* Sort Dropdown */}
              <div className="relative inline-flex items-center">
                <ArrowUpDown className="w-3 h-3 text-text-tertiary absolute left-2.5 pointer-events-none" />
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as ReminderSortBy)}
                  aria-label="排序方式"
                  className="pl-7 pr-2.5 py-1 rounded-lg bg-background-secondary border border-border/70 text-xs text-text-secondary hover:text-text-primary focus:outline-none cursor-pointer"
                >
                  <option value="smart">智能排序</option>
                  <option value="dueDate">按提醒时间</option>
                  <option value="priority">按优先级</option>
                  <option value="createdAt">按创建时间</option>
                </select>
              </div>

              {/* Show / Hide Completed Toggle (for views where completed is optional) */}
              {!(
                activeView.kind === 'smart' &&
                (activeView.key === 'today' ||
                  activeView.key === 'scheduled' ||
                  activeView.key === 'completed')
              ) && (
                <button
                  type="button"
                  onClick={() => setShowCompleted((v) => !v)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                    showCompleted
                      ? 'bg-primary/10 border-primary/30 text-primary'
                      : 'bg-background-secondary border-border/70 text-text-secondary hover:text-text-primary'
                  }`}
                >
                  {showCompleted ? (
                    <EyeOff className="w-3 h-3" />
                  ) : (
                    <Eye className="w-3 h-3" />
                  )}
                  <span>
                    {showCompleted
                      ? '隐藏已完成'
                      : `显示已完成 (${completedInCurrentViewCount})`}
                  </span>
                </button>
              )}

              {/* Clear Completed button inside Completed view */}
              {activeView.kind === 'smart' &&
                activeView.key === 'completed' &&
                primaryCount > 0 && (
                  <button
                    type="button"
                    onClick={handleRequestClearCompleted}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FF3B30]/10 hover:bg-[#FF3B30]/18 text-[#FF3B30] text-xs font-medium transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>清空记录</span>
                  </button>
                )}
            </div>
          </div>

          {/* macOS Reminders Signature Large Title + Count */}
          <div className="flex items-end justify-between gap-4">
            <div className="min-w-0">
              <h1
                className={`text-2xl font-bold tracking-tight truncate ${viewHeader.colorClass}`}
              >
                {viewHeader.title}
              </h1>
              {viewHeader.subtitle && (
                <p className="text-xs text-text-tertiary truncate mt-0.5">
                  {viewHeader.subtitle}
                </p>
              )}
            </div>
            <div
              className={`text-3xl font-bold tabular-nums leading-none ${viewHeader.colorClass}`}
            >
              {primaryCount}
            </div>
          </div>
        </div>

        {/* Quick-Add Composer Bar (macOS Reminders inline entry + quick scheduling chips) */}
        <div className="px-6 py-3 border-b border-border/60 bg-background-secondary/30 flex-shrink-0">
          <div
            className={`rounded-xl border bg-background transition-all ${
              quickFocused
                ? 'border-primary ring-2 ring-primary/15 shadow-sm'
                : 'border-border hover:border-text-tertiary/50'
            }`}
          >
            <div className="flex items-center gap-2.5 px-3 py-2">
              <button
                type="button"
                onClick={() => setQuickRecordAsDone((v) => !v)}
                title={
                  quickRecordAsDone
                    ? '当前模式：直接记录为已完成工作（点击切换为待办提醒）'
                    : '当前模式：创建待办提醒（点击切换为直接记录已完成工作）'
                }
                className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium flex-shrink-0 transition-colors cursor-pointer ${
                  quickRecordAsDone
                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30'
                    : 'bg-[#007AFF]/12 text-[#007AFF] dark:text-[#409CFF] border border-[#007AFF]/25'
                }`}
              >
                {quickRecordAsDone ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>记已做</span>
                  </>
                ) : (
                  <>
                    <Plus className="w-3.5 h-3.5" />
                    <span>新提醒</span>
                  </>
                )}
              </button>

              <input
                ref={quickInputRef}
                type="text"
                value={quickTitle}
                onFocus={() => setQuickFocused(true)}
                onChange={(e) => setQuickTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (isImeComposing(e)) return;
                    handleQuickAdd();
                  } else if (e.key === 'Escape') {
                    setQuickFocused(false);
                    (e.target as HTMLInputElement).blur();
                  }
                }}
                placeholder={
                  quickRecordAsDone
                    ? '记录今天刚做完的事（支持 #标签，按回车立即归入今日记录）...'
                    : '添加即将做的事与提醒（支持 #标签 与 !!!高优，按回车保存）...'
                }
                aria-label="快速添加事项"
                className="flex-1 bg-transparent text-xs sm:text-[13px] text-text-primary placeholder:text-text-tertiary focus:outline-none"
              />

              {quickTitle.trim() && (
                <button
                  type="button"
                  onClick={handleQuickAdd}
                  className="px-3 py-1 rounded-lg bg-primary hover:bg-primary-light text-white text-xs font-medium transition-colors cursor-pointer flex-shrink-0"
                >
                  添加
                </button>
              )}
            </div>

            {/* Quick Metadata Chips Bar (visible when focused, typing, or non-default options active) */}
            {(quickFocused ||
              quickTitle.trim().length > 0 ||
              Boolean(quickDueTime) ||
              quickRepeat !== 'none' ||
              quickPriority !== 'none') && (
              <div className="px-3 py-2 border-t border-border/60 bg-background-secondary/40 rounded-b-xl flex flex-wrap items-center gap-1.5 text-[11px]">
                {/* Target List Picker when not inside a specific single list */}
                {activeView.kind !== 'list' && (
                  <select
                    value={quickListId}
                    onChange={(e) => setQuickListId(e.target.value)}
                    aria-label="选择归属列表"
                    className="px-2 py-0.5 rounded-md bg-card border border-border text-[11px] font-medium text-text-primary focus:outline-none cursor-pointer"
                  >
                    {lists
                      .filter((l) => !l.archived)
                      .map((l) => (
                        <option key={l.id} value={l.id}>
                          📁 {l.name}
                        </option>
                      ))}
                  </select>
                )}

                {!quickRecordAsDone ? (
                  <>
                    {/* Quick Date Presets */}
                    <button
                      type="button"
                      onClick={() =>
                        setQuickDueDate(quickDueDate === todayStr ? '' : todayStr)
                      }
                      className={`px-2 py-0.5 rounded-md font-medium transition-colors cursor-pointer ${
                        quickDueDate === todayStr
                          ? 'bg-[#007AFF] text-white'
                          : 'bg-card border border-border text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      今天
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setQuickDueDate(quickDueDate === tomorrowStr ? '' : tomorrowStr)
                      }
                      className={`px-2 py-0.5 rounded-md font-medium transition-colors cursor-pointer ${
                        quickDueDate === tomorrowStr
                          ? 'bg-[#007AFF] text-white'
                          : 'bg-card border border-border text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      明天
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setQuickDueDate(
                          quickDueDate === nextMondayStr ? '' : nextMondayStr
                        )
                      }
                      className={`px-2 py-0.5 rounded-md font-medium transition-colors cursor-pointer ${
                        quickDueDate === nextMondayStr
                          ? 'bg-[#007AFF] text-white'
                          : 'bg-card border border-border text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      下周一
                    </button>

                    {/* Custom Date Input */}
                    <div className="inline-flex items-center gap-1 bg-card border border-border rounded-md px-1.5 py-0.5">
                      <Calendar className="w-3 h-3 text-text-tertiary" />
                      <input
                        type="date"
                        value={quickDueDate}
                        onChange={(e) => setQuickDueDate(e.target.value)}
                        aria-label="提醒日期"
                        className="bg-transparent text-[11px] font-mono text-text-secondary focus:outline-none"
                      />
                    </div>

                    {/* Reminder Time Input */}
                    <div className="inline-flex items-center gap-1 bg-card border border-border rounded-md px-1.5 py-0.5">
                      <Clock className="w-3 h-3 text-[#007AFF]" />
                      <input
                        type="time"
                        value={quickDueTime}
                        onChange={(e) => {
                          setQuickDueTime(e.target.value);
                          if (e.target.value && !quickDueDate) {
                            setQuickDueDate(todayStr);
                          }
                        }}
                        aria-label="提醒时间"
                        className="bg-transparent text-[11px] font-mono text-text-secondary focus:outline-none"
                      />
                    </div>

                    {/* Repeat Selector */}
                    <div className="inline-flex items-center gap-1 bg-card border border-border rounded-md px-1.5 py-0.5">
                      <Repeat className="w-3 h-3 text-purple-500" />
                      <select
                        value={quickRepeat}
                        onChange={(e) => {
                          const r = e.target.value as ReminderRepeat;
                          setQuickRepeat(r);
                          if (r !== 'none' && !quickDueDate) {
                            setQuickDueDate(todayStr);
                          }
                        }}
                        aria-label="重复提醒"
                        className="bg-transparent text-[11px] text-text-secondary focus:outline-none cursor-pointer"
                      >
                        {(Object.keys(REPEAT_LABELS) as ReminderRepeat[]).map((rk) => (
                          <option key={rk} value={rk}>
                            {REPEAT_LABELS[rk]}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Priority Selector */}
                    <select
                      value={quickPriority}
                      onChange={(e) =>
                        setQuickPriority(e.target.value as ReminderPriority)
                      }
                      aria-label="优先级"
                      className="px-2 py-0.5 rounded-md bg-card border border-border text-[11px] text-text-secondary focus:outline-none cursor-pointer"
                    >
                      <option value="none">优先级: 无</option>
                      <option value="low">! 低</option>
                      <option value="medium">!! 中</option>
                      <option value="high">!!! 高</option>
                    </select>

                    {/* Flag Toggle */}
                    <button
                      type="button"
                      onClick={() => setQuickFlagged((v) => !v)}
                      className={`px-2 py-0.5 rounded-md inline-flex items-center gap-1 transition-colors cursor-pointer ${
                        quickFlagged
                          ? 'bg-[#FF9500] text-white'
                          : 'bg-card border border-border text-text-secondary hover:text-[#FF9500]'
                      }`}
                    >
                      <Flag className="w-3 h-3" />
                      <span>旗标</span>
                    </button>
                  </>
                ) : (
                  <div className="inline-flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
                    <span>归属完成日期：</span>
                    <input
                      type="date"
                      value={quickDueDate || todayStr}
                      onChange={(e) => setQuickDueDate(e.target.value || todayStr)}
                      aria-label="完成归属日期"
                      className="bg-card border border-emerald-500/30 rounded-md px-2 py-0.5 text-[11px] font-mono text-text-primary focus:outline-none"
                    />
                    <span className="text-text-tertiary">（可选择昨天或往日进行工作补录）</span>
                  </div>
                )}

                <div className="flex-1" />
                {quickFocused && (
                  <button
                    type="button"
                    onClick={() => setQuickFocused(false)}
                    className="text-[11px] text-text-tertiary hover:text-text-primary cursor-pointer"
                  >
                    收起
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Scrollable Reminders List */}
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-6 scrollbar-thin">
          {groups.map((group) => {
            if (group.items.length === 0) return null;
            return (
              <section key={group.id} className="space-y-1">
                {group.title && (
                  <div className="flex items-center justify-between px-2 pb-1 border-b border-border/50">
                    <div className="flex items-center gap-2">
                      <h2
                        className={`text-xs font-bold tracking-wide ${
                          group.accentClass || 'text-text-secondary'
                        }`}
                      >
                        {group.title}
                      </h2>
                      {typeof group.badgeCount === 'number' && (
                        <span className="text-[11px] text-text-tertiary font-mono">
                          {group.badgeCount}
                        </span>
                      )}
                    </div>
                    {group.extraAction && (
                      <button
                        type="button"
                        onClick={group.extraAction.onClick}
                        className="text-[11px] font-medium text-primary hover:underline cursor-pointer"
                      >
                        {group.extraAction.label}
                      </button>
                    )}
                  </div>
                )}

                <div className="divide-y divide-border/40">
                  {group.items.map((item) => (
                    <ReminderRow
                      key={item.id}
                      item={item}
                      list={listMap.get(item.listId)}
                      isSelected={selectedItemId === item.id}
                      showListBadge={group.showListBadge}
                      showCompletedTimestamp={group.showCompletedTimestamp}
                      onToggleComplete={toggleComplete}
                      onUpdate={updateItem}
                      onDelete={handleRequestDeleteItem}
                      onSelect={(it) =>
                        setSelectedItemId((prev) => (prev === it.id ? null : it.id))
                      }
                      onSelectTag={(tag) => {
                        setSearchQuery('');
                        setActiveView({ kind: 'tag', tag });
                      }}
                    />
                  ))}
                </div>
              </section>
            );
          })}

          {/* Today View: Collapsible "Completed Today" Work Log Section */}
          {!searchQuery.trim() &&
            activeView.kind === 'smart' &&
            activeView.key === 'today' &&
            todayCompletedItems.length > 0 && (
              <section className="pt-2">
                <div className="flex items-center justify-between px-2 pb-1.5 border-b border-border/50">
                  <button
                    type="button"
                    onClick={() => setShowTodayDoneSection((v) => !v)}
                    className="flex items-center gap-1.5 text-xs font-bold text-emerald-600 dark:text-emerald-400 cursor-pointer"
                  >
                    {showTodayDoneSection ? (
                      <ChevronDown className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5" />
                    )}
                    <span>今日已完成 · 工作记录 ({todayCompletedItems.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => handleCopySummary('today', e)}
                    className="text-[11px] font-medium text-primary hover:underline cursor-pointer"
                  >
                    复制今日日报
                  </button>
                </div>

                {showTodayDoneSection && (
                  <div className="mt-1 divide-y divide-border/40">
                    {todayCompletedItems.map((item) => (
                      <ReminderRow
                        key={item.id}
                        item={item}
                        list={listMap.get(item.listId)}
                        isSelected={selectedItemId === item.id}
                        showListBadge={true}
                        showCompletedTimestamp={true}
                        onToggleComplete={toggleComplete}
                        onUpdate={updateItem}
                        onDelete={handleRequestDeleteItem}
                        onSelect={(it) =>
                          setSelectedItemId((prev) => (prev === it.id ? null : it.id))
                        }
                        onSelectTag={(tag) => {
                          setSearchQuery('');
                          setActiveView({ kind: 'tag', tag });
                        }}
                      />
                    ))}
                  </div>
                )}
              </section>
            )}

          {/* Empty State */}
          {!hasAnyVisibleRows && (
            <div className="py-20 flex flex-col items-center justify-center text-center">
              <div className="w-14 h-14 rounded-2xl bg-background-secondary border border-border flex items-center justify-center mb-3 text-text-tertiary">
                <Sparkles className="w-6 h-6" />
              </div>
              <h3 className="text-sm font-semibold text-text-primary">
                {searchQuery.trim()
                  ? '没有找到匹配的提醒事项'
                  : activeView.kind === 'smart' && activeView.key === 'today'
                    ? '今天还没有待办提醒或工作记录'
                    : activeView.kind === 'smart' && activeView.key === 'completed'
                      ? '暂无已完成的工作记录'
                      : '当前列表暂无待办事项'}
              </h3>
              <p className="text-xs text-text-tertiary mt-1 max-w-sm leading-relaxed">
                {activeView.kind === 'smart' && activeView.key === 'today'
                  ? '在上方输入框可快速添加今日计划并设置定时提醒，或切换“记已做”随时记录刚完成的工作。'
                  : '在上方输入框输入内容并按回车，即可快速创建事项与设置提醒时间。'}
              </p>
              <button
                type="button"
                onClick={() => quickInputRef.current?.focus()}
                className="mt-4 px-4 py-1.5 rounded-lg bg-primary/10 hover:bg-primary/18 text-primary text-xs font-medium transition-colors cursor-pointer"
              >
                + 立即记录一条事项
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Right macOS Detail Inspector Drawer */}
      {selectedItem && (
        <ReminderInspector
          item={selectedItem}
          lists={lists}
          allExistingTags={allExistingTags}
          onUpdate={updateItem}
          onSnooze={snoozeItem}
          onDelete={handleRequestDeleteItem}
          onClose={() => setSelectedItemId(null)}
        />
      )}

      {/* Create / Edit List Modal */}
      <ListModal
        isOpen={listModalOpen}
        editingList={editingList}
        projects={state.projects}
        onClose={() => {
          setListModalOpen(false);
          setEditingList(null);
        }}
        onSave={handleSaveList}
      />
    </div>
  );
};

export default ProjectTrackerPage;
