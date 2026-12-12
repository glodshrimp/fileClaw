import React, { useEffect, useState } from 'react';
import {
  Check,
  Flag,
  Info,
  Repeat,
  Calendar,
  ExternalLink,
  ChevronRight,
  ChevronDown,
  Plus,
  Trash2,
  AlarmClock,
  CheckCircle2,
  ListChecks,
} from 'lucide-react';
import { ReminderItem, ReminderList } from '../../../types';
import {
  formatFriendlyDue,
  getTodayDateStr,
  isImeComposing,
  PRIORITY_LABELS,
  REMINDER_COLOR_MAP,
  REPEAT_LABELS,
} from '../../../utils/reminderUtils';

interface ReminderRowProps {
  item: ReminderItem;
  list?: ReminderList;
  isSelected: boolean;
  showListBadge?: boolean;
  showCompletedTimestamp?: boolean;
  onToggleComplete: (item: ReminderItem) => void;
  onUpdate: (id: string, patch: Partial<ReminderItem>) => void;
  onDelete: (item: ReminderItem) => void;
  onSelect: (item: ReminderItem) => void;
  onSelectTag?: (tag: string) => void;
}

export const ReminderRow: React.FC<ReminderRowProps> = ({
  item,
  list,
  isSelected,
  showListBadge = false,
  showCompletedTimestamp = false,
  onToggleComplete,
  onUpdate,
  onDelete,
  onSelect,
  onSelectTag,
}) => {
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [draftTitle, setDraftTitle] = useState(item.title);
  const [expandSubtasks, setExpandSubtasks] = useState(false);
  const [newSubtaskTitle, setNewSubtaskTitle] = useState('');

  useEffect(() => {
    setDraftTitle(item.title);
  }, [item.title]);

  const palette = REMINDER_COLOR_MAP[list?.color || 'blue'] || REMINDER_COLOR_MAP.blue;
  const dueInfo = formatFriendlyDue(item);
  const priorityMeta = PRIORITY_LABELS[item.priority || 'none'];

  const subtasks = item.subtasks || [];
  const completedSubtasksCount = subtasks.filter((s) => s.completed).length;

  const snoozedActive =
    !item.completed &&
    item.snoozedUntil &&
    new Date(item.snoozedUntil).getTime() > Date.now();

  const handleCommitTitle = () => {
    setIsEditingTitle(false);
    const trimmed = draftTitle.trim();
    if (!trimmed) {
      setDraftTitle(item.title);
      return;
    }
    if (trimmed !== item.title) {
      onUpdate(item.id, { title: trimmed });
    }
  };

  const handleOpenUrl = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!item.url) return;
    if (/^https?:\/\//i.test(item.url)) {
      window.electronAPI.openExternal(item.url);
    } else {
      window.electronAPI.openPath(item.url);
    }
  };

  const handleToggleSubtask = (subId: string) => {
    const updated = subtasks.map((s) =>
      s.id === subId ? { ...s, completed: !s.completed } : s
    );
    onUpdate(item.id, { subtasks: updated });
  };

  const handleAddSubtask = () => {
    const trimmed = newSubtaskTitle.trim();
    if (!trimmed) return;
    const next = [
      ...subtasks,
      {
        id: `sub-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        title: trimmed,
        completed: false,
      },
    ];
    onUpdate(item.id, { subtasks: next });
    setNewSubtaskTitle('');
  };

  const handleDeleteSubtask = (subId: string) => {
    onUpdate(item.id, { subtasks: subtasks.filter((s) => s.id !== subId) });
  };

  const completedTimeStr = item.completedAt
    ? new Date(item.completedAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })
    : '';

  return (
    <div
      className={`group rounded-xl transition-colors ${
        isSelected
          ? 'bg-primary/8 ring-1 ring-primary/25'
          : 'hover:bg-background-secondary/80'
      }`}
    >
      <div className="flex items-start gap-3 px-3 py-2.5">
        {/* macOS Circular Checkbox */}
        <button
          type="button"
          role="checkbox"
          aria-checked={item.completed}
          aria-label={item.completed ? `标记未完成：${item.title}` : `完成：${item.title}`}
          onClick={(e) => {
            e.stopPropagation();
            onToggleComplete(item);
          }}
          className={`mt-0.5 w-5 h-5 rounded-full border-2 flex-shrink-0 flex items-center justify-center transition-all duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 ${
            item.completed
              ? `${palette.bgClass} ${palette.borderClass} text-white`
              : dueInfo?.isOverdue
                ? 'border-[#FF3B30] hover:bg-[#FF3B30]/10 text-transparent hover:text-[#FF3B30]/50'
                : `${palette.borderClass} hover:opacity-80 text-transparent`
          }`}
        >
          <Check
            className={`w-3 h-3 stroke-[3] transition-transform duration-150 ${
              item.completed ? 'scale-100' : 'scale-0'
            }`}
          />
        </button>

        {/* Main Content */}
        <div
          className="flex-1 min-w-0 cursor-pointer"
          onClick={() => {
            if (!isEditingTitle) {
              onSelect(item);
            }
          }}
        >
          {/* Title Row */}
          <div className="flex items-baseline gap-1.5">
            {priorityMeta.symbol && !item.completed && (
              <span
                className={`text-xs font-extrabold tracking-tighter flex-shrink-0 ${
                  item.priority === 'high' ? 'text-[#FF3B30]' : palette.textClass
                }`}
                title={`优先级：${priorityMeta.label}`}
              >
                {priorityMeta.symbol}
              </span>
            )}

            {isEditingTitle ? (
              <input
                type="text"
                autoFocus
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                onBlur={handleCommitTitle}
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (isImeComposing(e)) return;
                    handleCommitTitle();
                  } else if (e.key === 'Escape') {
                    setDraftTitle(item.title);
                    setIsEditingTitle(false);
                  }
                }}
                className="flex-1 bg-background border border-primary/50 rounded-md px-2 py-0.5 text-[13px] text-text-primary focus:outline-none focus:ring-2 focus:ring-primary/25"
              />
            ) : (
              <span
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  setIsEditingTitle(true);
                }}
                title="点击查看详情，双击直接修改标题"
                className={`text-[13px] leading-snug break-words ${
                  item.completed
                    ? 'line-through text-text-tertiary'
                    : 'text-text-primary font-medium'
                }`}
              >
                {item.title}
              </span>
            )}
          </div>

          {/* Notes Preview */}
          {item.notes && (
            <p className="mt-0.5 text-xs text-text-tertiary line-clamp-2 whitespace-pre-line leading-relaxed">
              {item.notes}
            </p>
          )}

          {/* Metadata Pills */}
          {(showListBadge ||
            dueInfo ||
            snoozedActive ||
            (item.repeat && item.repeat !== 'none') ||
            subtasks.length > 0 ||
            (item.tags && item.tags.length > 0) ||
            item.url ||
            (showCompletedTimestamp && completedTimeStr)) && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {showListBadge && list && (
                <span
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-medium ${palette.softBgClass} ${palette.textClass}`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${palette.bgClass}`} />
                  <span>{list.name}</span>
                </span>
              )}

              {showCompletedTimestamp && item.completed && completedTimeStr && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="w-2.5 h-2.5" />
                  <span>{completedTimeStr} 完成</span>
                </span>
              )}

              {dueInfo && !item.completed && (
                <span
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-medium ${
                    dueInfo.isOverdue
                      ? 'bg-[#FF3B30]/12 text-[#FF3B30]'
                      : dueInfo.isToday
                        ? 'bg-[#007AFF]/12 text-[#007AFF] dark:text-[#409CFF]'
                        : 'bg-background-tertiary/80 text-text-secondary'
                  }`}
                >
                  <Calendar className="w-2.5 h-2.5" />
                  <span>
                    {dueInfo.isOverdue ? `已逾期 · ${dueInfo.label}` : dueInfo.label}
                  </span>
                </span>
              )}

              {snoozedActive && item.snoozedUntil && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-amber-500/12 text-amber-600 dark:text-amber-400">
                  <AlarmClock className="w-2.5 h-2.5" />
                  <span>
                    已推迟至{' '}
                    {new Date(item.snoozedUntil).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </span>
              )}

              {item.repeat && item.repeat !== 'none' && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-background-tertiary/70 text-text-secondary">
                  <Repeat className="w-2.5 h-2.5" />
                  <span>{REPEAT_LABELS[item.repeat]}</span>
                </span>
              )}

              {subtasks.length > 0 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setExpandSubtasks((v) => !v);
                  }}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-background-tertiary/80 hover:bg-background-tertiary text-text-secondary transition-colors cursor-pointer"
                >
                  <ListChecks className="w-2.5 h-2.5" />
                  <span>
                    {completedSubtasksCount}/{subtasks.length} 子步骤
                  </span>
                  {expandSubtasks ? (
                    <ChevronDown className="w-2.5 h-2.5" />
                  ) : (
                    <ChevronRight className="w-2.5 h-2.5" />
                  )}
                </button>
              )}

              {item.tags?.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectTag?.(tag);
                  }}
                  className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-primary/8 hover:bg-primary/15 text-primary transition-colors cursor-pointer"
                >
                  #{tag}
                </button>
              ))}

              {item.url && (
                <button
                  type="button"
                  onClick={handleOpenUrl}
                  title={item.url}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-600 dark:text-cyan-400 transition-colors cursor-pointer max-w-[180px]"
                >
                  <ExternalLink className="w-2.5 h-2.5 flex-shrink-0" />
                  <span className="truncate">{item.url}</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Right Quick Action Buttons */}
        <div className="flex items-center gap-1 flex-shrink-0">
          {/* Quick Set Today button when item has no dueDate */}
          {!item.completed && !item.dueDate && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onUpdate(item.id, { dueDate: getTodayDateStr() });
              }}
              title="设为今天"
              className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 px-1.5 py-0.5 rounded text-[10px] font-medium text-[#007AFF] hover:bg-[#007AFF]/12 transition-all cursor-pointer"
            >
              今天
            </button>
          )}

          {/* Flag Toggle */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onUpdate(item.id, { flagged: !item.flagged });
            }}
            aria-label={item.flagged ? '取消旗标' : '标记旗标'}
            title={item.flagged ? '取消旗标' : '标记旗标'}
            className={`p-1 rounded-md transition-all cursor-pointer ${
              item.flagged
                ? 'text-[#FF9500] opacity-100 hover:bg-[#FF9500]/12'
                : 'text-text-tertiary opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 hover:text-[#FF9500] hover:bg-background-tertiary'
            }`}
          >
            <Flag className={`w-3.5 h-3.5 ${item.flagged ? 'fill-current' : ''}`} />
          </button>

          {/* Inspector Toggle */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSelect(item);
            }}
            aria-label="打开事项详情"
            title="详情与提醒设置"
            className={`p-1 rounded-md transition-all cursor-pointer ${
              isSelected
                ? 'text-primary bg-primary/12 opacity-100'
                : 'text-text-tertiary opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 hover:text-primary hover:bg-background-tertiary'
            }`}
          >
            <Info className="w-3.5 h-3.5" />
          </button>

          {/* Delete */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDelete(item);
            }}
            aria-label="删除事项"
            title="删除事项"
            className="p-1 rounded-md text-text-tertiary opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 hover:text-[#FF3B30] hover:bg-[#FF3B30]/12 transition-all cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Expandable Indented Subtasks (macOS Reminders style) */}
      {expandSubtasks && (
        <div className="pl-11 pr-4 pb-2.5 space-y-1.5 border-t border-border/40 pt-2">
          {subtasks.map((st) => (
            <div
              key={st.id}
              className="flex items-center gap-2 group/sub text-xs"
            >
              <button
                type="button"
                role="checkbox"
                aria-checked={st.completed}
                onClick={() => handleToggleSubtask(st.id)}
                className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center flex-shrink-0 transition-colors cursor-pointer ${
                  st.completed
                    ? `${palette.bgClass} ${palette.borderClass} text-white`
                    : 'border-text-tertiary hover:border-primary'
                }`}
              >
                {st.completed && <Check className="w-2.5 h-2.5 stroke-[3]" />}
              </button>
              <span
                className={`flex-1 truncate ${
                  st.completed ? 'line-through text-text-tertiary' : 'text-text-secondary'
                }`}
              >
                {st.title}
              </span>
              <button
                type="button"
                onClick={() => handleDeleteSubtask(st.id)}
                aria-label="删除子步骤"
                className="opacity-0 group-hover/sub:opacity-100 p-0.5 text-text-tertiary hover:text-[#FF3B30] cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          ))}

          <div className="flex items-center gap-1.5 pt-0.5">
            <Plus className="w-3 h-3 text-text-tertiary flex-shrink-0" />
            <input
              type="text"
              value={newSubtaskTitle}
              onChange={(e) => setNewSubtaskTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (isImeComposing(e)) return;
                  handleAddSubtask();
                }
              }}
              placeholder="添加子步骤（回车确认）..."
              className="flex-1 bg-transparent text-xs text-text-primary placeholder:text-text-tertiary/70 focus:outline-none"
            />
          </div>
        </div>
      )}
    </div>
  );
};
