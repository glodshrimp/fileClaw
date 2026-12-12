import { useCallback } from 'react';
import { useApp } from '../contexts/AppContext';
import { ReminderItem, ReminderList } from '../types';
import { computeNextRepeatDate } from '../utils/reminderUtils';
import { toast } from '../contexts/useToastStore';

export function useReminderActions() {
  const { state, dispatch } = useApp();

  const createItem = useCallback(
    async (partial: Partial<ReminderItem>): Promise<ReminderItem | null> => {
      try {
        const saved = await window.electronAPI.addReminderItem(partial);
        dispatch({ type: 'ADD_REMINDER_ITEM', payload: saved });
        return saved;
      } catch (err) {
        console.error('Failed to add reminder item:', err);
        toast.error('创建提醒失败', String(err));
        return null;
      }
    },
    [dispatch]
  );

  const updateItem = useCallback(
    async (id: string, patch: Partial<ReminderItem>): Promise<ReminderItem | null> => {
      try {
        const updated = await window.electronAPI.updateReminderItem(id, patch);
        if (updated) {
          dispatch({ type: 'UPDATE_REMINDER_ITEM', payload: updated });
        }
        return updated;
      } catch (err) {
        console.error('Failed to update reminder item:', err);
        toast.error('更新提醒失败', String(err));
        return null;
      }
    },
    [dispatch]
  );

  const deleteItem = useCallback(
    async (id: string): Promise<void> => {
      try {
        await window.electronAPI.deleteReminderItem(id);
        dispatch({ type: 'DELETE_REMINDER_ITEM', payload: id });
      } catch (err) {
        console.error('Failed to delete reminder item:', err);
        toast.error('删除提醒失败', String(err));
      }
    },
    [dispatch]
  );

  const toggleComplete = useCallback(
    async (item: ReminderItem): Promise<void> => {
      const nextCompleted = !item.completed;
      const nowIso = new Date().toISOString();

      if (nextCompleted && item.repeat && item.repeat !== 'none') {
        // 1. Archive current occurrence into today's work log
        await updateItem(item.id, {
          completed: true,
          completedAt: nowIso,
          snoozedUntil: undefined,
          repeat: 'none',
        });

        // 2. Spawn next recurring occurrence
        const nextDueDate = computeNextRepeatDate(item.dueDate, item.repeat);
        const resetSubtasks = (item.subtasks || []).map((st) => ({
          ...st,
          completed: false,
        }));

        await createItem({
          listId: item.listId,
          title: item.title,
          notes: item.notes,
          url: item.url,
          completed: false,
          dueDate: nextDueDate,
          dueTime: item.dueTime,
          repeat: item.repeat,
          priority: item.priority,
          flagged: item.flagged,
          tags: item.tags,
          subtasks: resetSubtasks,
        });

        toast.success('已完成并排期下次提醒', `下次提醒日期：${nextDueDate}`);
        return;
      }

      await updateItem(item.id, {
        completed: nextCompleted,
        completedAt: nextCompleted ? nowIso : undefined,
        snoozedUntil: undefined,
      });
    },
    [createItem, updateItem]
  );

  const snoozeItem = useCallback(
    async (item: ReminderItem, minutes: number): Promise<void> => {
      const target = new Date(Date.now() + minutes * 60 * 1000);
      await updateItem(item.id, {
        snoozedUntil: target.toISOString(),
      });
      toast.info(
        '已推迟提醒',
        `将在 ${minutes >= 60 ? `${minutes / 60} 小时` : `${minutes} 分钟`}后（${target.toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        })}）再次提醒`
      );
    },
    [updateItem]
  );

  const createList = useCallback(
    async (partial: Partial<ReminderList>): Promise<ReminderList | null> => {
      try {
        const saved = await window.electronAPI.addReminderList(partial);
        dispatch({ type: 'ADD_REMINDER_LIST', payload: saved });
        return saved;
      } catch (err) {
        console.error('Failed to create reminder list:', err);
        toast.error('新建列表失败', String(err));
        return null;
      }
    },
    [dispatch]
  );

  const updateList = useCallback(
    async (id: string, patch: Partial<ReminderList>): Promise<ReminderList | null> => {
      try {
        const updated = await window.electronAPI.updateReminderList(id, patch);
        if (updated) {
          dispatch({ type: 'UPDATE_REMINDER_LIST', payload: updated });
        }
        return updated;
      } catch (err) {
        console.error('Failed to update reminder list:', err);
        toast.error('更新列表失败', String(err));
        return null;
      }
    },
    [dispatch]
  );

  const deleteList = useCallback(
    async (id: string): Promise<void> => {
      if (id === 'inbox') return;
      try {
        await window.electronAPI.deleteReminderList(id);
        dispatch({ type: 'DELETE_REMINDER_LIST', payload: id });
      } catch (err) {
        console.error('Failed to delete reminder list:', err);
        toast.error('删除列表失败', String(err));
      }
    },
    [dispatch]
  );

  const clearCompleted = useCallback(
    async (listId?: string): Promise<void> => {
      try {
        await window.electronAPI.clearCompletedReminders(listId);
        dispatch({ type: 'CLEAR_COMPLETED_REMINDERS', payload: listId });
      } catch (err) {
        console.error('Failed to clear completed reminders:', err);
        toast.error('清理已完成事项失败', String(err));
      }
    },
    [dispatch]
  );

  return {
    lists: state.reminderLists,
    items: state.reminderItems,
    createItem,
    updateItem,
    deleteItem,
    toggleComplete,
    snoozeItem,
    createList,
    updateList,
    deleteList,
    clearCompleted,
  };
}
