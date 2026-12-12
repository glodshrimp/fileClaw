import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bell,
  Check,
  Clock,
  ArrowRight,
  AlertCircle,
  CheckCircle2,
  AlarmClock,
} from 'lucide-react';
import { useReminderActions } from '../../hooks/useReminderActions';
import {
  formatFriendlyDue,
  getLocalDateFromIso,
  getTodayDateStr,
  isReminderOverdue,
  REMINDER_COLOR_MAP,
} from '../../utils/reminderUtils';

export const ReminderBellPopover: React.FC = () => {
  const navigate = useNavigate();
  const { items, lists, toggleComplete, snoozeItem } = useReminderActions();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const now = new Date();
  const todayStr = getTodayDateStr(now);

  const listMap = useMemo(() => new Map(lists.map((l) => [l.id, l])), [lists]);

  const { overdueItems, todayItems, completedTodayCount } = useMemo(() => {
    const overdue = items.filter((i) => !i.completed && isReminderOverdue(i, now));
    const overdueIds = new Set(overdue.map((i) => i.id));
    const today = items.filter(
      (i) => !i.completed && !overdueIds.has(i.id) && i.dueDate === todayStr
    );
    const completedToday = items.filter(
      (i) => i.completed && getLocalDateFromIso(i.completedAt) === todayStr
    ).length;

    return {
      overdueItems: overdue,
      todayItems: today,
      completedTodayCount: completedToday,
    };
  }, [items, todayStr]);

  const urgentCount = overdueItems.length;
  const totalTodayPending = overdueItems.length + todayItems.length;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="今日提醒与待办通知"
        aria-expanded={open}
        title={
          urgentCount > 0
            ? `${urgentCount} 项已到时间/逾期提醒`
            : totalTodayPending > 0
              ? `今日待办 ${totalTodayPending} 项`
              : '提醒中心'
        }
        className={`relative p-1.5 rounded-md transition-colors cursor-pointer flex items-center justify-center ${
          open
            ? 'bg-primary/12 text-primary'
            : 'hover:bg-background-secondary text-text-secondary hover:text-text-primary'
        }`}
      >
        <Bell className="w-4 h-4" />
        {urgentCount > 0 ? (
          <span className="absolute -top-0.5 -right-0.5 min-w-[15px] h-[15px] px-1 rounded-full bg-[#FF3B30] text-white text-[9px] font-bold flex items-center justify-center leading-none shadow-sm">
            {urgentCount > 9 ? '9+' : urgentCount}
          </span>
        ) : totalTodayPending > 0 ? (
          <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-[#007AFF]" />
        ) : null}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="提醒通知面板"
          className="absolute right-0 top-full mt-2 w-84 max-w-[calc(100vw-24px)] bg-card border border-border rounded-2xl shadow-2xl z-50 overflow-hidden animate-in fade-in zoom-in-95 duration-150 origin-top-right"
        >
          {/* Header */}
          <div className="px-4 py-3 border-b border-border bg-background-secondary/60 flex items-center justify-between">
            <div>
              <h3 className="text-xs font-semibold text-text-primary flex items-center gap-1.5">
                <span>提醒中心</span>
                {completedTodayCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 text-[10px] font-medium">
                    今日已完成 {completedTodayCount}
                  </span>
                )}
              </h3>
              <p className="text-[11px] text-text-tertiary mt-0.5">
                {totalTodayPending > 0
                  ? `今日剩余 ${totalTodayPending} 项待处理`
                  : '今日计划事项已全部完成'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                navigate('/tracking');
              }}
              className="text-[11px] font-medium text-primary hover:underline flex items-center gap-0.5 cursor-pointer"
            >
              <span>全部事项</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>

          {/* List Body */}
          <div className="max-h-80 overflow-y-auto scrollbar-thin divide-y divide-border/60">
            {overdueItems.length > 0 && (
              <div className="p-2.5 space-y-1.5">
                <div className="px-1.5 text-[10px] font-semibold text-[#FF3B30] flex items-center gap-1">
                  <AlertCircle className="w-3 h-3" />
                  <span>已到提醒时间 / 已逾期 ({overdueItems.length})</span>
                </div>
                {overdueItems.slice(0, 8).map((item) => {
                  const list = listMap.get(item.listId);
                  const dueInfo = formatFriendlyDue(item, now);
                  return (
                    <div
                      key={item.id}
                      className="p-2 rounded-xl bg-[#FF3B30]/5 border border-[#FF3B30]/20 space-y-1.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-medium text-text-primary truncate">
                            {item.title}
                          </div>
                          <div className="text-[10px] text-text-tertiary flex items-center gap-1.5 mt-0.5">
                            <span>{list?.name || '日常事项'}</span>
                            {dueInfo && (
                              <span className="text-[#FF3B30] font-medium">· {dueInfo.label}</span>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 pt-0.5">
                        <button
                          type="button"
                          onClick={() => toggleComplete(item)}
                          className="px-2 py-1 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-600 dark:text-emerald-400 text-[10px] font-medium flex items-center gap-1 transition-colors cursor-pointer"
                        >
                          <Check className="w-3 h-3" />
                          <span>完成</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => snoozeItem(item, 15)}
                          className="px-2 py-1 rounded-md bg-background-secondary hover:bg-background-tertiary text-text-secondary text-[10px] font-medium flex items-center gap-1 transition-colors cursor-pointer"
                        >
                          <AlarmClock className="w-3 h-3" />
                          <span>15分钟后</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => snoozeItem(item, 60)}
                          className="px-2 py-1 rounded-md bg-background-secondary hover:bg-background-tertiary text-text-secondary text-[10px] font-medium transition-colors cursor-pointer"
                        >
                          1小时后
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {todayItems.length > 0 && (
              <div className="p-2.5 space-y-1">
                <div className="px-1.5 text-[10px] font-semibold text-[#007AFF] flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  <span>今日待办 ({todayItems.length})</span>
                </div>
                {todayItems.slice(0, 8).map((item) => {
                  const list = listMap.get(item.listId);
                  const palette = REMINDER_COLOR_MAP[list?.color || 'blue'];
                  return (
                    <div
                      key={item.id}
                      className="flex items-center gap-2.5 px-2 py-1.5 rounded-lg hover:bg-background-secondary transition-colors group"
                    >
                      <button
                        type="button"
                        onClick={() => toggleComplete(item)}
                        aria-label={`完成 ${item.title}`}
                        className={`w-4 h-4 rounded-full border-2 flex-shrink-0 flex items-center justify-center transition-all cursor-pointer ${palette.borderClass} hover:opacity-80`}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs text-text-primary truncate">{item.title}</div>
                        <div className="text-[10px] text-text-tertiary flex items-center gap-1.5">
                          <span>{list?.name || '日常事项'}</span>
                          {item.dueTime && <span>· {item.dueTime}</span>}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {overdueItems.length === 0 && todayItems.length === 0 && (
              <div className="py-10 px-4 text-center flex flex-col items-center">
                <div className="w-10 h-10 rounded-full bg-emerald-500/10 flex items-center justify-center mb-2.5">
                  <CheckCircle2 className="w-5 h-5 text-emerald-500" />
                </div>
                <p className="text-xs font-medium text-text-primary">暂无待处理的今日提醒</p>
                <p className="text-[11px] text-text-tertiary mt-1">
                  点击下方快速记录今日工作或安排新提醒
                </p>
              </div>
            )}
          </div>

          {/* Footer CTA */}
          <div className="p-2.5 border-t border-border bg-background-secondary/40">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                navigate('/tracking');
              }}
              className="w-full py-1.5 px-3 rounded-lg bg-primary text-white text-xs font-medium hover:bg-primary-light transition-colors cursor-pointer"
            >
              前往项目追踪 · 记录与提醒
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
