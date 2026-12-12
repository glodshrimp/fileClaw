import React, { useEffect, useRef } from 'react';
import { useReminderActions } from '../../hooks/useReminderActions';
import {
  getReminderTriggerKey,
  getReminderTriggerTime,
  playReminderChime,
} from '../../utils/reminderUtils';
import { toast } from '../../contexts/useToastStore';

/**
 * Headless global daemon mounted inside Layout.
 * Periodically checks scheduled/snoozed reminders and triggers macOS native
 * notifications, audio chime, and interactive in-app toasts.
 */
export const ReminderMonitor: React.FC = () => {
  const { items, lists, updateItem, toggleComplete } = useReminderActions();
  const firedKeysRef = useRef<Set<string>>(new Set());
  const itemsRef = useRef(items);
  const listsRef = useRef(lists);

  itemsRef.current = items;
  listsRef.current = lists;

  useEffect(() => {
    const checkDueReminders = async () => {
      const now = new Date();
      const currentItems = itemsRef.current;
      const currentLists = listsRef.current;

      for (const item of currentItems) {
        if (item.completed) continue;
        const triggerTime = getReminderTriggerTime(item);
        if (!triggerTime) continue;

        if (now.getTime() < triggerTime.getTime()) continue;

        const triggerKey = getReminderTriggerKey(item);
        const dedupId = `${item.id}::${triggerKey}`;

        if (item.lastNotifiedKey === triggerKey || firedKeysRef.current.has(dedupId)) {
          continue;
        }

        firedKeysRef.current.add(dedupId);

        // Persist lastNotifiedKey immediately to prevent re-firing across reloads
        await updateItem(item.id, {
          lastNotifiedKey: triggerKey,
          snoozedUntil: item.snoozedUntil ? undefined : item.snoozedUntil,
        });

        // Only pop loud OS banner & chime if due within the past 24 hours
        const ageMs = now.getTime() - triggerTime.getTime();
        if (ageMs <= 24 * 60 * 60 * 1000) {
          const list = currentLists.find((l) => l.id === item.listId);
          const listName = list?.name || '提醒事项';
          const timeLabel = item.dueTime || triggerTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

          playReminderChime();

          window.electronAPI
            .sendSystemNotification(
              `提醒事项 · ${listName}`,
              item.notes ? `${item.title}\n${item.notes.slice(0, 80)}` : item.title,
              `计划时间 ${timeLabel}`
            )
            .catch(() => {});

          toast.warning(
            `⏰ 提醒：${item.title}`,
            `${listName} · 计划时间 ${timeLabel}${item.notes ? `\n${item.notes}` : ''}`,
            {
              label: '✓ 标记为已完成',
              onClick: () => {
                toggleComplete(item);
              },
            },
            12000
          );
        }
      }
    };

    const initialTimer = window.setTimeout(checkDueReminders, 2000);
    const intervalId = window.setInterval(checkDueReminders, 15000);

    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(intervalId);
    };
  }, [updateItem, toggleComplete]);

  return null;
};
