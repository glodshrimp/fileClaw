import React, { useEffect, useState } from 'react';
import {
  X,
  Calendar,
  Clock,
  Repeat,
  Flag,
  Hash,
  Link2,
  ListChecks,
  Plus,
  Trash2,
  Check,
  AlarmClock,
  ExternalLink,
  CheckCircle2,
} from 'lucide-react';
import {
  ReminderItem,
  ReminderList,
  ReminderPriority,
  ReminderRepeat,
} from '../../../types';
import {
  getLocalDateFromIso,
  getNextMondayDateStr,
  getTodayDateStr,
  getTomorrowDateStr,
  getWeekendDateStr,
  isImeComposing,
  REMINDER_COLOR_MAP,
  REPEAT_LABELS,
} from '../../../utils/reminderUtils';

interface ReminderInspectorProps {
  item: ReminderItem;
  lists: ReminderList[];
  allExistingTags: string[];
  onUpdate: (id: string, patch: Partial<ReminderItem>) => void;
  onSnooze: (item: ReminderItem, minutes: number) => void;
  onDelete: (item: ReminderItem) => void;
  onClose: () => void;
}

const TIME_PRESETS = ['09:00', '10:30', '14:00', '16:30', '18:00', '20:30'];

export const ReminderInspector: React.FC<ReminderInspectorProps> = ({
  item,
  lists,
  allExistingTags,
  onUpdate,
  onSnooze,
  onDelete,
  onClose,
}) => {
  const [title, setTitle] = useState(item.title);
  const [notes, setNotes] = useState(item.notes || '');
  const [url, setUrl] = useState(item.url || '');
  const [tagInput, setTagInput] = useState('');
  const [subtaskInput, setSubtaskInput] = useState('');

  useEffect(() => {
    setTitle(item.title);
    setNotes(item.notes || '');
    setUrl(item.url || '');
  }, [item.id, item.title, item.notes, item.url]);

  const currentList = lists.find((l) => l.id === item.listId);
  const palette = REMINDER_COLOR_MAP[currentList?.color || 'blue'] || REMINDER_COLOR_MAP.blue;

  const todayStr = getTodayDateStr();
  const tomorrowStr = getTomorrowDateStr();
  const weekendStr = getWeekendDateStr();
  const nextMondayStr = getNextMondayDateStr();

  const handleTitleBlur = () => {
    const trimmed = title.trim();
    if (trimmed && trimmed !== item.title) {
      onUpdate(item.id, { title: trimmed });
    } else {
      setTitle(item.title);
    }
  };

  const handleNotesBlur = () => {
    if (notes !== (item.notes || '')) {
      onUpdate(item.id, { notes });
    }
  };

  const handleUrlBlur = () => {
    const trimmed = url.trim();
    if (trimmed !== (item.url || '')) {
      onUpdate(item.id, { url: trimmed });
    }
  };

  const handleAddTag = (rawTag?: string) => {
    const clean = (rawTag ?? tagInput).replace(/^#/, '').trim();
    if (!clean) return;
    const currentTags = item.tags || [];
    if (!currentTags.includes(clean)) {
      onUpdate(item.id, { tags: [...currentTags, clean] });
    }
    if (!rawTag) setTagInput('');
  };

  const handleRemoveTag = (tag: string) => {
    onUpdate(item.id, { tags: (item.tags || []).filter((t) => t !== tag) });
  };

  const handleAddSubtask = () => {
    const trimmed = subtaskInput.trim();
    if (!trimmed) return;
    const next = [
      ...(item.subtasks || []),
      {
        id: `sub-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        title: trimmed,
        completed: false,
      },
    ];
    onUpdate(item.id, { subtasks: next });
    setSubtaskInput('');
  };

  const completedDateValue = getLocalDateFromIso(item.completedAt) || todayStr;

  return (
    <aside
      aria-label="事项详情检查器"
      className="w-80 flex-shrink-0 border-l border-border bg-background flex flex-col h-full overflow-hidden animate-in slide-in-from-right-4 duration-150"
    >
      {/* Inspector Header */}
      <div className="px-4 py-3 border-b border-border flex items-center justify-between bg-background-secondary/40">
        <span className="text-xs font-semibold text-text-primary">详细信息</span>
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭详情面板"
          className="p-1 rounded-lg text-text-tertiary hover:text-text-primary hover:bg-background-tertiary transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Scrollable Inspector Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4 scrollbar-thin">
        {/* Title & Notes Card */}
        <div className="p-3 rounded-xl bg-card border border-border space-y-2.5">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={handleTitleBlur}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (isImeComposing(e)) return;
                (e.target as HTMLInputElement).blur();
              }
            }}
            placeholder="事项标题"
            aria-label="事项标题"
            className="w-full text-sm font-semibold text-text-primary bg-transparent focus:outline-none"
          />
          <div className="h-px bg-border/60" />
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            onBlur={handleNotesBlur}
            rows={3}
            placeholder="添加备注、今日工作产出或进展细节..."
            aria-label="事项备注"
            className="w-full text-xs text-text-secondary bg-transparent resize-y focus:outline-none leading-relaxed placeholder:text-text-tertiary"
          />
        </div>

        {/* List Assignment */}
        <div className="p-3 rounded-xl bg-card border border-border flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-text-secondary flex-shrink-0">
            所属列表
          </span>
          <select
            value={item.listId}
            onChange={(e) => onUpdate(item.id, { listId: e.target.value })}
            aria-label="所属列表"
            className="bg-background-secondary border border-border rounded-lg px-2.5 py-1 text-xs font-medium text-text-primary focus:outline-none focus:border-primary max-w-[175px]"
          >
            {lists.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </div>

        {/* Date & Reminder Time Card */}
        <div className="p-3 rounded-xl bg-card border border-border space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-text-primary flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-[#FF3B30]" />
              <span>计划日期</span>
            </span>
            {item.dueDate && (
              <button
                type="button"
                onClick={() =>
                  onUpdate(item.id, {
                    dueDate: undefined,
                    dueTime: undefined,
                    snoozedUntil: undefined,
                  })
                }
                className="text-[11px] text-text-tertiary hover:text-[#FF3B30] cursor-pointer"
              >
                清除
              </button>
            )}
          </div>

          {/* Quick Date Pills */}
          <div className="grid grid-cols-4 gap-1.5">
            {[
              { label: '今天', val: todayStr },
              { label: '明天', val: tomorrowStr },
              { label: '本周末', val: weekendStr },
              { label: '下周一', val: nextMondayStr },
            ].map((preset) => {
              const active = item.dueDate === preset.val;
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => onUpdate(item.id, { dueDate: preset.val })}
                  className={`py-1 px-1.5 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#007AFF] text-white'
                      : 'bg-background-secondary hover:bg-background-tertiary text-text-secondary'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          <input
            type="date"
            value={item.dueDate || ''}
            onChange={(e) =>
              onUpdate(item.id, {
                dueDate: e.target.value || undefined,
                dueTime: e.target.value ? item.dueTime : undefined,
              })
            }
            aria-label="自定义计划日期"
            className="w-full bg-background-secondary border border-border rounded-lg px-2.5 py-1.5 text-xs font-mono text-text-primary focus:outline-none focus:border-primary"
          />

          {/* Time Reminder Section */}
          <div className="pt-1 border-t border-border/60 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-text-primary flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-[#007AFF]" />
                <span>提醒时间</span>
              </span>
              {item.dueTime && (
                <button
                  type="button"
                  onClick={() =>
                    onUpdate(item.id, {
                      dueTime: undefined,
                      snoozedUntil: undefined,
                      lastNotifiedKey: undefined,
                    })
                  }
                  className="text-[11px] text-text-tertiary hover:text-[#FF3B30] cursor-pointer"
                >
                  关闭时间
                </button>
              )}
            </div>

            <input
              type="time"
              value={item.dueTime || ''}
              onChange={(e) => {
                const nextTime = e.target.value || undefined;
                onUpdate(item.id, {
                  dueDate: item.dueDate || todayStr,
                  dueTime: nextTime,
                  snoozedUntil: undefined,
                  lastNotifiedKey: undefined,
                });
              }}
              aria-label="提醒时间"
              className="w-full bg-background-secondary border border-border rounded-lg px-2.5 py-1.5 text-xs font-mono text-text-primary focus:outline-none focus:border-primary"
            />

            <div className="flex flex-wrap gap-1">
              {TIME_PRESETS.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() =>
                    onUpdate(item.id, {
                      dueDate: item.dueDate || todayStr,
                      dueTime: t,
                      snoozedUntil: undefined,
                      lastNotifiedKey: undefined,
                    })
                  }
                  className={`px-2 py-0.5 rounded-md text-[10px] font-mono transition-colors cursor-pointer ${
                    item.dueTime === t
                      ? 'bg-[#007AFF] text-white'
                      : 'bg-background-secondary hover:bg-background-tertiary text-text-secondary'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>

            {!item.completed && (
              <div className="pt-1 flex items-center gap-1.5">
                <AlarmClock className="w-3.5 h-3.5 text-amber-500 flex-shrink-0" />
                <span className="text-[11px] text-text-tertiary">稍后提醒：</span>
                <button
                  type="button"
                  onClick={() => onSnooze(item, 15)}
                  className="px-2 py-0.5 rounded bg-background-secondary hover:bg-background-tertiary text-[10px] text-text-secondary cursor-pointer"
                >
                  +15分钟
                </button>
                <button
                  type="button"
                  onClick={() => onSnooze(item, 60)}
                  className="px-2 py-0.5 rounded bg-background-secondary hover:bg-background-tertiary text-[10px] text-text-secondary cursor-pointer"
                >
                  +1小时
                </button>
              </div>
            )}
          </div>

          {/* Repeat Cycle */}
          <div className="pt-2 border-t border-border/60 flex items-center justify-between">
            <span className="text-xs font-medium text-text-primary flex items-center gap-1.5">
              <Repeat className="w-3.5 h-3.5 text-purple-500" />
              <span>重复周期</span>
            </span>
            <select
              value={item.repeat || 'none'}
              onChange={(e) =>
                onUpdate(item.id, {
                  repeat: e.target.value as ReminderRepeat,
                  dueDate:
                    e.target.value !== 'none' && !item.dueDate ? todayStr : item.dueDate,
                })
              }
              aria-label="重复周期"
              className="bg-background-secondary border border-border rounded-lg px-2 py-1 text-xs text-text-primary focus:outline-none focus:border-primary"
            >
              {(Object.keys(REPEAT_LABELS) as ReminderRepeat[]).map((rk) => (
                <option key={rk} value={rk}>
                  {REPEAT_LABELS[rk]}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Completed Date Adjustment (for Daily Work Logging / Backfilling!) */}
        {item.completed && (
          <div className="p-3 rounded-xl bg-emerald-500/6 border border-emerald-500/25 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>完成记录归属日期</span>
              </span>
            </div>
            <input
              type="date"
              value={completedDateValue}
              onChange={(e) => {
                if (!e.target.value) return;
                const [y, m, d] = e.target.value.split('-').map(Number);
                const prev = item.completedAt ? new Date(item.completedAt) : new Date();
                const updatedDt = new Date(
                  y,
                  m - 1,
                  d,
                  prev.getHours(),
                  prev.getMinutes(),
                  prev.getSeconds()
                );
                onUpdate(item.id, { completedAt: updatedDt.toISOString() });
              }}
              aria-label="完成归属日期"
              className="w-full bg-background border border-emerald-500/30 rounded-lg px-2.5 py-1.5 text-xs font-mono text-text-primary focus:outline-none"
            />
            <p className="text-[10px] text-text-tertiary">
              支持调整归属日期，方便补录昨日或往日完成的工作事项。
            </p>
          </div>
        )}

        {/* Priority & Flag Card */}
        <div className="p-3 rounded-xl bg-card border border-border space-y-3">
          <div>
            <span className="block text-xs font-medium text-text-secondary mb-2">
              优先级
            </span>
            <div className="grid grid-cols-4 gap-1 bg-background-secondary p-1 rounded-lg">
              {(
                [
                  { key: 'none', label: '无' },
                  { key: 'low', label: '! 低' },
                  { key: 'medium', label: '!! 中' },
                  { key: 'high', label: '!!! 高' },
                ] as { key: ReminderPriority; label: string }[]
              ).map((p) => {
                const active = (item.priority || 'none') === p.key;
                return (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => onUpdate(item.id, { priority: p.key })}
                    className={`py-1 rounded-md text-xs font-medium transition-all cursor-pointer ${
                      active
                        ? 'bg-card text-text-primary shadow-xs font-semibold'
                        : 'text-text-tertiary hover:text-text-primary'
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-2 border-t border-border/60 flex items-center justify-between">
            <span className="text-xs font-medium text-text-primary flex items-center gap-1.5">
              <Flag className="w-3.5 h-3.5 text-[#FF9500]" />
              <span>重要旗标</span>
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={item.flagged}
              onClick={() => onUpdate(item.id, { flagged: !item.flagged })}
              className={`w-10 h-5.5 rounded-full transition-colors p-0.5 cursor-pointer flex items-center ${
                item.flagged ? 'bg-[#FF9500]' : 'bg-background-tertiary'
              }`}
            >
              <span
                className={`w-4.5 h-4.5 rounded-full bg-white shadow transition-transform ${
                  item.flagged ? 'translate-x-4.5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>

        {/* Subtasks Checklist Card */}
        <div className="p-3 rounded-xl bg-card border border-border space-y-2.5">
          <div className="text-xs font-medium text-text-primary flex items-center gap-1.5">
            <ListChecks className="w-3.5 h-3.5 text-emerald-500" />
            <span>子步骤 ({(item.subtasks || []).filter((s) => s.completed).length}/{(item.subtasks || []).length})</span>
          </div>

          <div className="space-y-1.5">
            {(item.subtasks || []).map((st) => (
              <div key={st.id} className="flex items-center gap-2 group/st">
                <button
                  type="button"
                  onClick={() => {
                    const next = (item.subtasks || []).map((s) =>
                      s.id === st.id ? { ...s, completed: !s.completed } : s
                    );
                    onUpdate(item.id, { subtasks: next });
                  }}
                  className={`w-4 h-4 rounded-full border flex items-center justify-center flex-shrink-0 cursor-pointer ${
                    st.completed
                      ? `${palette.bgClass} ${palette.borderClass} text-white`
                      : 'border-text-tertiary hover:border-primary'
                  }`}
                >
                  {st.completed && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                </button>
                <input
                  type="text"
                  value={st.title}
                  onChange={(e) => {
                    const next = (item.subtasks || []).map((s) =>
                      s.id === st.id ? { ...s, title: e.target.value } : s
                    );
                    onUpdate(item.id, { subtasks: next });
                  }}
                  className={`flex-1 bg-transparent text-xs focus:outline-none ${
                    st.completed ? 'line-through text-text-tertiary' : 'text-text-primary'
                  }`}
                />
                <button
                  type="button"
                  onClick={() =>
                    onUpdate(item.id, {
                      subtasks: (item.subtasks || []).filter((s) => s.id !== st.id),
                    })
                  }
                  className="opacity-0 group-hover/st:opacity-100 p-0.5 text-text-tertiary hover:text-[#FF3B30] cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>

          <div className="flex items-center gap-1.5 pt-1 border-t border-border/50">
            <Plus className="w-3.5 h-3.5 text-text-tertiary" />
            <input
              type="text"
              value={subtaskInput}
              onChange={(e) => setSubtaskInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (isImeComposing(e)) return;
                  handleAddSubtask();
                }
              }}
              placeholder="新增子步骤，回车添加..."
              className="flex-1 bg-transparent text-xs text-text-primary placeholder:text-text-tertiary focus:outline-none"
            />
          </div>
        </div>

        {/* Tags & URL Card */}
        <div className="p-3 rounded-xl bg-card border border-border space-y-3">
          <div className="space-y-2">
            <span className="text-xs font-medium text-text-primary flex items-center gap-1.5">
              <Hash className="w-3.5 h-3.5 text-primary" />
              <span>标签</span>
            </span>

            {(item.tags || []).length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {item.tags.map((t) => (
                  <span
                    key={t}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-primary/10 text-primary text-[11px] font-medium"
                  >
                    <span>#{t}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveTag(t)}
                      aria-label={`移除标签 ${t}`}
                      className="hover:text-[#FF3B30] cursor-pointer"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <input
              type="text"
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (isImeComposing(e)) return;
                  handleAddTag();
                }
              }}
              placeholder="输入标签名回车（如：联调、会议）"
              className="w-full bg-background-secondary border border-border rounded-lg px-2.5 py-1.5 text-xs text-text-primary placeholder:text-text-tertiary focus:outline-none focus:border-primary"
            />

            {allExistingTags.filter((t) => !(item.tags || []).includes(t)).length > 0 && (
              <div className="flex flex-wrap gap-1">
                {allExistingTags
                  .filter((t) => !(item.tags || []).includes(t))
                  .slice(0, 6)
                  .map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => handleAddTag(t)}
                      className="px-1.5 py-0.5 rounded bg-background-secondary hover:bg-background-tertiary text-[10px] text-text-tertiary hover:text-text-primary cursor-pointer"
                    >
                      +#{t}
                    </button>
                  ))}
              </div>
            )}
          </div>

          <div className="pt-2 border-t border-border/60 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-text-primary flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5 text-cyan-500" />
                <span>网址或本地文件路径</span>
              </span>
              {item.url && (
                <button
                  type="button"
                  onClick={() => {
                    if (/^https?:\/\//i.test(item.url!)) {
                      window.electronAPI.openExternal(item.url!);
                    } else {
                      window.electronAPI.openPath(item.url!);
                    }
                  }}
                  className="text-[11px] text-primary hover:underline flex items-center gap-0.5 cursor-pointer"
                >
                  <span>打开</span>
                  <ExternalLink className="w-2.5 h-2.5" />
                </button>
              )}
            </div>
            <input
              type="text"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onBlur={handleUrlBlur}
              placeholder="https://... 或 /Users/..."
              className="w-full bg-background-secondary border border-border rounded-lg px-2.5 py-1.5 text-xs text-text-primary placeholder:text-text-tertiary focus:outline-none focus:border-primary"
            />
          </div>
        </div>
      </div>

      {/* Footer Info & Delete */}
      <div className="px-4 py-2.5 border-t border-border bg-background-secondary/30 flex items-center justify-between">
        <span className="text-[10px] text-text-tertiary">
          创建于 {new Date(item.createdAt).toLocaleDateString()}
        </span>
        <button
          type="button"
          onClick={() => onDelete(item)}
          className="text-xs font-medium text-[#FF3B30] hover:underline flex items-center gap-1 cursor-pointer"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>删除事项</span>
        </button>
      </div>
    </aside>
  );
};
