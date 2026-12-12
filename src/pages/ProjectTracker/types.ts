import React from 'react';
import {
  Inbox,
  List,
  Folder,
  Code2,
  Server,
  Rocket,
  Briefcase,
  Star,
  Terminal,
} from 'lucide-react';
import { ReminderListIcon } from '../../types';

export type SmartViewKey = 'today' | 'scheduled' | 'all' | 'flagged' | 'completed';

export type ActiveReminderView =
  | { kind: 'smart'; key: SmartViewKey }
  | { kind: 'list'; listId: string }
  | { kind: 'tag'; tag: string };

export type ReminderSortBy = 'smart' | 'dueDate' | 'priority' | 'createdAt';

export const LIST_ICON_COMPONENTS: Record<
  ReminderListIcon,
  React.FC<{ className?: string }>
> = {
  inbox: Inbox,
  list: List,
  folder: Folder,
  code: Code2,
  server: Server,
  rocket: Rocket,
  briefcase: Briefcase,
  star: Star,
  terminal: Terminal,
};

export const LIST_ICON_OPTIONS: { key: ReminderListIcon; label: string }[] = [
  { key: 'list', label: '列表' },
  { key: 'inbox', label: '收件箱' },
  { key: 'folder', label: '项目目录' },
  { key: 'code', label: '研发代码' },
  { key: 'rocket', label: '版本迭代' },
  { key: 'server', label: '运维服务' },
  { key: 'terminal', label: '终端脚本' },
  { key: 'briefcase', label: '日常工作' },
  { key: 'star', label: '重点专项' },
];
