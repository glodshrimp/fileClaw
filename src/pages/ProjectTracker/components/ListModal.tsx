import React, { useEffect, useState } from 'react';
import { ModalDialog } from '../../../components/ui/ModalDialog';
import { Project, ReminderColor, ReminderList, ReminderListIcon } from '../../../types';
import { REMINDER_COLORS, REMINDER_COLOR_MAP } from '../../../utils/reminderUtils';
import { LIST_ICON_COMPONENTS, LIST_ICON_OPTIONS } from '../types';

interface ListModalProps {
  isOpen: boolean;
  editingList: ReminderList | null;
  projects: Project[];
  onClose: () => void;
  onSave: (data: {
    name: string;
    color: ReminderColor;
    icon: ReminderListIcon;
    projectId?: string;
    description?: string;
  }) => void;
}

export const ListModal: React.FC<ListModalProps> = ({
  isOpen,
  editingList,
  projects,
  onClose,
  onSave,
}) => {
  const [name, setName] = useState('');
  const [color, setColor] = useState<ReminderColor>('blue');
  const [icon, setIcon] = useState<ReminderListIcon>('list');
  const [projectId, setProjectId] = useState<string>('');
  const [description, setDescription] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    if (editingList) {
      setName(editingList.name);
      setColor(editingList.color || 'blue');
      setIcon(editingList.icon || 'list');
      setProjectId(editingList.projectId || '');
      setDescription(editingList.description || '');
    } else {
      setName('');
      setColor('blue');
      setIcon('list');
      setProjectId('');
      setDescription('');
    }
  }, [isOpen, editingList]);

  const palette = REMINDER_COLOR_MAP[color] || REMINDER_COLOR_MAP.blue;
  const PreviewIcon = LIST_ICON_COMPONENTS[icon] || LIST_ICON_COMPONENTS.list;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onSave({
      name: name.trim(),
      color,
      icon,
      projectId: projectId || undefined,
      description: description.trim() || undefined,
    });
  };

  return (
    <ModalDialog
      isOpen={isOpen}
      onClose={onClose}
      title={editingList ? '编辑列表信息' : '新建追踪列表'}
      subtitle="参考 macOS 提醒事项列表分组，可关联本地代码项目"
      size="md"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg text-xs font-medium text-text-secondary bg-background-tertiary hover:bg-background-secondary border border-border transition-colors cursor-pointer"
          >
            取消
          </button>
          <button
            type="submit"
            form="reminder-list-form"
            disabled={!name.trim()}
            className="px-5 py-1.5 rounded-lg text-xs font-medium bg-primary hover:bg-primary-light text-white transition-colors disabled:opacity-40 cursor-pointer shadow-sm"
          >
            {editingList ? '保存修改' : '创建列表'}
          </button>
        </>
      }
    >
      <form id="reminder-list-form" onSubmit={handleSubmit} className="p-5 space-y-5">
        {/* macOS-style Centered Icon Preview + Name Input */}
        <div className="flex flex-col items-center gap-3 pt-1">
          <div
            className={`w-16 h-16 rounded-full ${palette.bgClass} text-white flex items-center justify-center shadow-lg transition-colors duration-200`}
            style={{ boxShadow: `0 8px 24px -4px ${palette.hex}55` }}
          >
            <PreviewIcon className="w-8 h-8" />
          </div>
          <input
            type="text"
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="列表名称（例如：日常事项、后端迭代、运维巡检）"
            aria-label="列表名称"
            className="w-full text-center text-sm font-semibold bg-background-secondary border border-border rounded-xl px-4 py-2.5 text-text-primary placeholder:text-text-tertiary focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all"
          />
        </div>

        {/* Color Swatches */}
        <div>
          <label className="block text-xs font-medium text-text-secondary mb-2">
            主题颜色
          </label>
          <div className="flex flex-wrap items-center gap-2.5">
            {REMINDER_COLORS.map((c) => {
              const selected = c.key === color;
              return (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => setColor(c.key)}
                  title={c.label}
                  aria-label={c.label}
                  aria-pressed={selected}
                  className={`w-7 h-7 rounded-full ${c.bgClass} transition-transform cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 ${
                    selected
                      ? 'scale-110 ring-2 ring-offset-2 ring-offset-card ring-text-primary/60'
                      : 'hover:scale-105 opacity-85 hover:opacity-100'
                  }`}
                />
              );
            })}
          </div>
        </div>

        {/* Icon Picker */}
        <div>
          <label className="block text-xs font-medium text-text-secondary mb-2">
            列表图标
          </label>
          <div className="grid grid-cols-9 gap-1.5">
            {LIST_ICON_OPTIONS.map((opt) => {
              const IconComp = LIST_ICON_COMPONENTS[opt.key];
              const selected = opt.key === icon;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setIcon(opt.key)}
                  title={opt.label}
                  aria-label={opt.label}
                  aria-pressed={selected}
                  className={`h-9 rounded-lg border flex items-center justify-center transition-all cursor-pointer ${
                    selected
                      ? `${palette.softBgClass} ${palette.borderClass} ${palette.textClass}`
                      : 'bg-background-secondary border-border text-text-secondary hover:text-text-primary hover:bg-background-tertiary'
                  }`}
                >
                  <IconComp className="w-4 h-4" />
                </button>
              );
            })}
          </div>
        </div>

        {/* Link to existing FileClaw project */}
        <div className="grid grid-cols-1 gap-3">
          <div>
            <label
              htmlFor="reminder-list-project"
              className="block text-xs font-medium text-text-secondary mb-1.5"
            >
              关联本地项目（可选，关联后可一键打开代码工作区）
            </label>
            <select
              id="reminder-list-project"
              value={projectId}
              onChange={(e) => {
                const pid = e.target.value;
                setProjectId(pid);
                if (pid && !name.trim()) {
                  const matched = projects.find((p) => p.id === pid);
                  if (matched) {
                    setName(matched.name);
                    setIcon('code');
                    if (!description && matched.description) {
                      setDescription(matched.description);
                    }
                  }
                }
              }}
              className="w-full bg-background-secondary border border-border rounded-xl px-3 py-2 text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
            >
              <option value="">不关联特定项目（通用列表）</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.path})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="reminder-list-desc"
              className="block text-xs font-medium text-text-secondary mb-1.5"
            >
              列表备注说明（可选）
            </label>
            <input
              id="reminder-list-desc"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="简短描述该列表或项目的目标..."
              className="w-full bg-background-secondary border border-border rounded-xl px-3 py-2 text-xs text-text-primary placeholder:text-text-tertiary focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
            />
          </div>
        </div>
      </form>
    </ModalDialog>
  );
};
