// From the original Intuitive Kanban by Bonsu-tech (github.com/Bonsu-tech/Intuitive-Kanban),
// adapted for LiferOS.
import React, { useState, useRef } from 'react';
import {
  X,
  Upload,
  Zap,
  Coffee,
  Cookie,
  Plus,
  BookmarkCheck,
  CheckSquare,
  Sparkles,
  Calendar,
  Bell,
  Link as LinkIcon,
} from 'lucide-react';
import { ColumnId, ColumnConfig, EnergyLevel, KanbanCard, Partner, ReminderTiming } from '../../types/kanban';
import {
  BOARD_COLUMNS,
  ENERGY_CONFIG,
  AVAILABLE_TAGS,
  TAG_COLORS,
  getTagColor,
  formatDeadlineStatus,
} from '../../data/kanbanConstants';
import { CalendarPicker } from './CalendarPicker';
import { imageToDataUrl } from '../../lib/images';
import { PictureLinkInput } from './PictureLinkInput';
import { useEscapeToClose } from '../../lib/escape';

interface NewCardModalProps {
  isOpen: boolean;
  defaultColumnId?: ColumnId;
  initialDueDate?: string;
  initialDueTime?: string;
  onClose: () => void;
  onCreate: (cardData: Partial<KanbanCard>) => void;
  partners: Partner[];
  currentPartner: Partner;
  columns?: ColumnConfig[];
  availableTags?: string[];
  onAddTag?: (tag: string) => void;
  tagStyles?: Record<string, { emoji?: string; colorKey?: string }>;
  onUpdateTagStyle?: (tag: string, style: { emoji?: string; colorKey?: string }) => void;
}

const PRESET_COVERS = [
  'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?auto=format&fit=crop&w=600&q=80',
  'https://images.unsplash.com/photo-1514432324607-a09d9b4aefdd?auto=format&fit=crop&w=600&q=80',
  'https://images.unsplash.com/photo-1490481651871-ab68de25d43d?auto=format&fit=crop&w=600&q=80',
  'https://images.unsplash.com/photo-1634017839464-5c339ebe3cb4?auto=format&fit=crop&w=600&q=80',
];

export const NewCardModal: React.FC<NewCardModalProps> = ({
  isOpen,
  defaultColumnId = 'idea',
  initialDueDate = '',
  initialDueTime = '17:00',
  onClose,
  onCreate,
  partners,
  currentPartner,
  columns = BOARD_COLUMNS,
  availableTags,
  onAddTag,
  tagStyles,
  onUpdateTagStyle,
}) => {
  const [title, setTitle] = useState('');
  const [columnId, setColumnId] = useState<ColumnId>(defaultColumnId);
  const [energy, setEnergy] = useState<EnergyLevel>('coffee');
  const [categoryTags, setCategoryTags] = useState<string[]>(['Brand']);
  const [newTagInput, setNewTagInput] = useState('');
  const [showTagDropdown, setShowTagDropdown] = useState(false);
  const [coverImage, setCoverImage] = useState('');
  const [coverLinkOpen, setCoverLinkOpen] = useState(false);
  const [assigneeIds, setAssigneeIds] = useState<string[]>([currentPartner.id]);
  const [notes, setNotes] = useState('');
  const [subtasksText, setSubtasksText] = useState('');
  const [readyItemsText, setReadyItemsText] = useState('');

  // Deadlines & Reminders state
  const [dueDate, setDueDate] = useState<string>(initialDueDate);
  const [dueTime, setDueTime] = useState<string>(initialDueTime);
  const [reminder, setReminder] = useState<ReminderTiming>('none');
  const [showCalendarPicker, setShowCalendarPicker] = useState<boolean>(false);

  const activeTagsList = availableTags && availableTags.length > 0 ? availableTags : AVAILABLE_TAGS;

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEscapeToClose(onClose, isOpen);

  if (!isOpen) return null;

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    void imageToDataUrl(file).then(setCoverImage);
  };

  const handleToggleTag = (tag: string) => {
    setCategoryTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    // Parse subtasks line by line
    const subtasks = subtasksText
      .split('\n')
      .map((t) => t.trim())
      .filter(Boolean)
      .map((text, idx) => ({
        id: `st-new-${Date.now()}-${idx}`,
        text,
        completed: false,
      }));

    // Parse Definition of Ready line by line
    const definitionOfReady = readyItemsText
      .split('\n')
      .map((t) => t.trim())
      .filter(Boolean)
      .map((text, idx) => ({
        id: `dr-new-${Date.now()}-${idx}`,
        text,
        completed: false,
      }));

    onCreate({
      title: title.trim(),
      columnId,
      energy,
      categoryTags,
      coverImage,
      assigneeId: assigneeIds[0] || undefined,
      assigneeIds: assigneeIds,
      notes: notes.trim(),
      subtasks,
      definitionOfReady,
      referenceLinks: [],
      dueDate: dueDate || undefined,
      dueTime: dueDate ? dueTime : undefined,
      reminder: dueDate ? reminder : undefined,
    });

    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-xs overflow-y-auto">
      <div role="dialog" aria-modal="true" aria-labelledby="new-card-title" className="relative w-full max-w-2xl bg-white dark:bg-stone-900 rounded-2xl shadow-2xl border border-stone-200 dark:border-stone-800 overflow-hidden my-auto animate-fadeIn text-stone-900 dark:text-stone-100">
        {/* Header */}
        <div className="p-5 border-b border-stone-200 dark:border-stone-800 flex items-center justify-between bg-stone-50 dark:bg-stone-800/40">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 flex items-center justify-center font-bold text-xs">
              +
            </div>
            <div>
              <h2 id="new-card-title" className="text-base font-bold text-stone-900 dark:text-stone-100">Create New Project</h2>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Categorize mental energy, category tags, and initial scoping
              </p>
            </div>
          </div>
          <button
            aria-label="Close"
            onClick={onClose}
            className="p-1.5 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 rounded-lg hover:bg-stone-200 dark:hover:bg-stone-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-5 max-h-[75dvh] overflow-y-auto">
          {/* Title */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-stone-700 dark:text-stone-300 uppercase tracking-wider block">
              Project Title *
            </label>
            <input
              aria-label="Project Title"
              type="text"
              required
              autoFocus
              placeholder="e.g., Brand Guidelines & Motion Toolkit"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full text-sm font-medium px-3.5 py-2 rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 text-stone-900 dark:text-stone-100 placeholder-stone-400 dark:placeholder-stone-500 focus:bg-white dark:focus:bg-stone-900 focus:outline-hidden focus:ring-2 focus:ring-stone-400 dark:focus:ring-stone-600"
            />
          </div>

          {/* Column & Assignee row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-stone-700 dark:text-stone-300 uppercase tracking-wider block">
                Target Stage
              </label>
              <select
                aria-label="Target Stage"
                value={columnId}
                onChange={(e) => setColumnId(e.target.value as ColumnId)}
                className="w-full text-xs font-medium px-3 py-2 rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 text-stone-900 dark:text-stone-100 focus:outline-hidden"
              >
                {columns.map((col) => (
                  <option key={col.id} value={col.id} className="dark:bg-stone-800">
                    {col.emoji} {col.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-stone-700 dark:text-stone-300 uppercase tracking-wider block">
                Assigned Partner(s)
              </label>
              <div className="flex items-center gap-1.5 p-1 rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700">
                <button
                  type="button"
                  onClick={() => setAssigneeIds([])}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition flex items-center justify-center gap-1 ${
                    assigneeIds.length === 0
                      ? 'bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 shadow-2xs'
                      : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 hover:bg-stone-200/60 dark:hover:bg-stone-700/60'
                  }`}
                  title="Leave card unassigned"
                >
                  <span>— Unassigned</span>
                  {assigneeIds.length === 0 && <span className="text-[10px]">✓</span>}
                </button>
                {partners.map((p) => {
                  const isSelected = assigneeIds.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setAssigneeIds((prev) => {
                          if (prev.includes(p.id)) {
                            return prev.filter((id) => id !== p.id);
                          }
                          return [...prev, p.id];
                        });
                      }}
                      className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-xs font-semibold transition ${
                        isSelected
                          ? p.role === 'admin'
                            ? 'bg-indigo-600 text-white shadow-2xs'
                            : 'bg-emerald-600 text-white shadow-2xs'
                          : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 hover:bg-stone-200/60 dark:hover:bg-stone-700/60'
                      }`}
                      title={isSelected ? `Assigned to ${p.name} (click to remove)` : `Click to assign ${p.name}`}
                    >
                      <span className="w-4 h-4 rounded-full flex items-center justify-center text-[10px] font-bold bg-black/20 text-white">
                        {p.avatar}
                      </span>
                      <span>{p.name}</span>
                      {isSelected && <span className="text-[10px]">✓</span>}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Calendar Deadline Field */}
            <div className="space-y-1.5 sm:col-span-2">
              <label className="text-xs font-semibold text-stone-700 dark:text-stone-300 uppercase tracking-wider block">
                Deadline & Reminder
              </label>
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowCalendarPicker(!showCalendarPicker)}
                  className={`flex items-center justify-between w-full text-xs font-medium px-3 py-2 rounded-xl border transition ${
                    dueDate
                      ? 'bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 border-stone-900 dark:border-stone-100 shadow-2xs'
                      : 'bg-stone-50 dark:bg-stone-800 hover:bg-stone-100 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-300 border-stone-300 dark:border-stone-700'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <Calendar className="w-4 h-4" />
                    <span>
                      {dueDate
                        ? `${formatDeadlineStatus(dueDate, dueTime)?.formattedDate || dueDate}${
                            dueTime ? ` • ${dueTime}` : ''
                          }`
                        : 'Pick Deadline from Calendar Grid (Optional)'}
                    </span>
                    {dueDate && reminder && reminder !== 'none' && <Bell className="w-3 h-3 shrink-0" role="img" aria-label="Reminder set" />}
                  </div>
                  {dueDate && (
                    <span
                      onClick={(e) => {
                        e.stopPropagation();
                        setDueDate('');
                        setDueTime('17:00');
                        setReminder('none');
                      }}
                      className="hover:text-rose-300 p-0.5"
                      title="Clear deadline"
                    >
                      <X className="w-3.5 h-3.5" />
                    </span>
                  )}
                </button>

                {/* Calendar Grid Popover */}
                {showCalendarPicker && (
                  <div className="absolute top-full right-0 mt-2 z-50">
                    <div
                      className="fixed inset-0 z-40"
                      onClick={() => setShowCalendarPicker(false)}
                    />
                    <div className="relative z-50">
                      <CalendarPicker
                        selectedDate={dueDate}
                        selectedTime={dueTime}
                        reminder={reminder}
                        onSelectDeadline={(date, time, rem) => {
                          setDueDate(date);
                          if (time) setDueTime(time);
                          if (rem) setReminder(rem);
                          setShowCalendarPicker(false);
                        }}
                        onClearDeadline={() => {
                          setDueDate('');
                          setDueTime('17:00');
                          setReminder('none');
                          setShowCalendarPicker(false);
                        }}
                        onClose={() => setShowCalendarPicker(false)}
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Energy Mental Load Selection */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-stone-700 dark:text-stone-300 uppercase tracking-wider block">
              Energy Load (Mental Bandwidth) *
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(['high-voltage', 'coffee', 'snack'] as EnergyLevel[]).map((level) => {
                const conf = ENERGY_CONFIG[level];
                const isSelected = energy === level;
                return (
                  <button
                    key={level}
                    type="button"
                    onClick={() => setEnergy(level)}
                    className={`p-2.5 rounded-xl border text-left transition ${
                      isSelected
                        ? `ring-2 ring-stone-900 dark:ring-stone-100 ${conf.lightBg} ${conf.borderColor} font-semibold`
                        : 'border-stone-200 dark:border-stone-700 hover:border-stone-300 dark:hover:border-stone-600 bg-white dark:bg-stone-800'
                    }`}
                  >
                    <conf.icon aria-hidden="true" className={`w-4 h-4 ${conf.badgeText}`} />
                    <div className="text-xs font-semibold text-stone-900 dark:text-stone-100 mt-1">{conf.label}</div>
                    <div className="text-[10px] text-stone-500 dark:text-stone-400 leading-tight">{conf.sublabel}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Category Taxonomy Tags - Only selected tags shown */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-stone-700 dark:text-stone-300 uppercase tracking-wider block">
              Category Tags
            </label>
            <div className="flex flex-wrap items-center gap-1.5">
              {categoryTags.length === 0 ? (
                <span className="text-xs text-stone-400 italic">No category tags selected.</span>
              ) : (
                categoryTags.map((tag) => {
                  const tagStyle = getTagColor(tag, tagStyles);
                  return (
                    <span
                      key={tag}
                      className={`inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-md border font-semibold shadow-2xs ${tagStyle.bg}`}
                    >
                      {tagStyle.emoji && <span>{tagStyle.emoji}</span>}
                      <span>{tagStyle.label}</span>
                      <button
                        type="button"
                        onClick={() => handleToggleTag(tag)}
                        className="p-0.5 text-stone-400 hover:text-stone-800 dark:hover:text-stone-200 rounded transition-colors"
                        title={`Remove ${tag}`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  );
                })
              )}

              {/* Add Tag Dropdown Popover */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowTagDropdown(!showTagDropdown)}
                  className="flex items-center gap-1 text-xs px-2.5 py-1 rounded-md border border-dashed border-stone-300 dark:border-stone-700 hover:border-stone-400 dark:hover:border-stone-600 bg-stone-50 dark:bg-stone-800 hover:bg-stone-100 dark:hover:bg-stone-700/70 text-stone-700 dark:text-stone-300 font-medium transition-colors"
                >
                  <Plus className="w-3 h-3" />
                  <span>Add Tag</span>
                </button>

                {showTagDropdown && (
                  <div className="absolute top-full left-0 mt-1 z-40 w-64 bg-white dark:bg-stone-900 rounded-xl shadow-xl border border-stone-200 dark:border-stone-700 p-2 space-y-2 animate-fadeIn">
                    <div className="flex items-center justify-between pb-1 border-b border-stone-100 dark:border-stone-800">
                      <span className="text-[11px] font-semibold text-stone-600 dark:text-stone-400 uppercase tracking-wider">
                        Select Tag
                      </span>
                      <button
                        aria-label="Close the tag list"
                        type="button"
                        onClick={() => setShowTagDropdown(false)}
                        className="p-0.5 text-stone-400 hover:text-stone-600 dark:hover:text-stone-200 rounded"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>

                    <div className="max-h-36 overflow-y-auto space-y-1">
                      {activeTagsList.filter((t) => !categoryTags.includes(t)).length === 0 ? (
                        <div className="text-[11px] text-stone-400 italic py-1 text-center">
                          All tags assigned.
                        </div>
                      ) : (
                        activeTagsList
                          .filter((t) => !categoryTags.includes(t))
                          .map((tag) => {
                            const tagStyle = getTagColor(tag, tagStyles);
                            return (
                              <button
                                key={tag}
                                type="button"
                                onClick={() => {
                                  handleToggleTag(tag);
                                  setShowTagDropdown(false);
                                }}
                                className="w-full flex items-center justify-between px-2 py-1 text-xs text-left rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
                              >
                                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-semibold ${tagStyle.bg}`}>
                                  {tagStyle.emoji && <span>{tagStyle.emoji}</span>}
                                  <span>{tagStyle.label}</span>
                                </span>
                                <span className="text-[10px] text-stone-400 font-medium">+ Add</span>
                              </button>
                            );
                          })
                      )}
                    </div>

                    <div className="pt-2 border-t border-stone-100 dark:border-stone-800 flex items-center gap-1">
                      <input
                        aria-label="Custom tag"
                        type="text"
                        placeholder="Custom tag..."
                        value={newTagInput}
                        onChange={(e) => setNewTagInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            const tag = newTagInput.trim();
                            if (tag) {
                              if (onAddTag) onAddTag(tag);
                              if (!categoryTags.includes(tag)) {
                                setCategoryTags((prev) => [...prev, tag]);
                              }
                              setNewTagInput('');
                              setShowTagDropdown(false);
                            }
                          }
                        }}
                        className="text-xs px-2 py-1 rounded-md bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 flex-1 focus:bg-white dark:focus:bg-stone-900 focus:outline-hidden text-stone-800 dark:text-stone-200"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const tag = newTagInput.trim();
                          if (tag) {
                            if (onAddTag) onAddTag(tag);
                            if (!categoryTags.includes(tag)) {
                              setCategoryTags((prev) => [...prev, tag]);
                            }
                            setNewTagInput('');
                            setShowTagDropdown(false);
                          }
                        }}
                        className="px-2 py-1 bg-stone-900 dark:bg-stone-100 hover:bg-stone-800 dark:hover:bg-white text-white dark:text-stone-900 rounded-md text-xs font-medium"
                      >
                        Add
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Visual Cover */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-stone-700 dark:text-stone-300 uppercase tracking-wider block">
              Visual Cover
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-stone-800 hover:bg-stone-100 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-300 flex items-center gap-1.5"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Upload Image</span>
              </button>
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileUpload}
                accept="image/*"
                className="hidden"
              />
              <span className="text-xs text-stone-400">or pick preset:</span>
              <div className="flex items-center gap-1.5">
                {PRESET_COVERS.map((preset, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setCoverImage(preset)}
                    className={`w-7 h-7 rounded-md overflow-hidden border ${
                      coverImage === preset ? 'ring-2 ring-stone-900 dark:ring-stone-100' : 'border-stone-200 dark:border-stone-700'
                    }`}
                  >
                    <img src={preset} alt="preset" className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setCoverLinkOpen((v) => !v)}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-stone-800 hover:bg-stone-100 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-300 flex items-center gap-1.5"
              >
                <LinkIcon className="w-3.5 h-3.5" />
                <span>Use a Picture Link</span>
              </button>
              {coverImage && (
                <button
                  type="button"
                  onClick={() => setCoverImage('')}
                  className="text-xs text-rose-600 dark:text-rose-400 hover:underline"
                >
                  Clear cover
                </button>
              )}
            </div>
            {coverLinkOpen && (
              <PictureLinkInput
                onUse={(url) => {
                  setCoverImage(url);
                  setCoverLinkOpen(false);
                }}
                onCancel={() => setCoverLinkOpen(false)}
              />
            )}
          </div>

          {/* Quick Subtasks (Line-separated) */}
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5">
              <CheckSquare className="w-3.5 h-3.5 text-stone-500 dark:text-stone-400" />
              <label className="text-xs font-semibold text-stone-700 dark:text-stone-300 uppercase tracking-wider">
                Initial Subtasks (One per line)
              </label>
            </div>
            <textarea
              aria-label="Initial Subtasks (One per line)"
              rows={2}
              placeholder="e.g.&#10;Research visual references&#10;Export production vectors"
              value={subtasksText}
              onChange={(e) => setSubtasksText(e.target.value)}
              className="w-full text-xs p-2.5 rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 text-stone-800 dark:text-stone-200 placeholder-stone-400 dark:placeholder-stone-500 focus:outline-hidden focus:ring-2 focus:ring-stone-400 dark:focus:ring-stone-600"
            />
          </div>

          {/* Quick Definition of Ready (Line-separated) */}
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5">
              <BookmarkCheck className="w-3.5 h-3.5 text-stone-500 dark:text-stone-400" />
              <label className="text-xs font-semibold text-stone-700 dark:text-stone-300 uppercase tracking-wider">
                Definition of Ready Criteria (One per line)
              </label>
            </div>
            <textarea
              aria-label="Definition of Ready Criteria (One per line)"
              rows={2}
              placeholder="e.g.&#10;Briefing signed off&#10;Assets and copy confirmed&#10;Time block reserved"
              value={readyItemsText}
              onChange={(e) => setReadyItemsText(e.target.value)}
              className="w-full text-xs p-2.5 rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 text-stone-800 dark:text-stone-200 placeholder-stone-400 dark:placeholder-stone-500 focus:outline-hidden focus:ring-2 focus:ring-stone-400 dark:focus:ring-stone-600"
            />
          </div>

          {/* Footer Controls */}
          <div className="pt-3 border-t border-stone-200 dark:border-stone-800 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-stone-600 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800 rounded-xl"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 text-xs font-semibold bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 hover:bg-stone-800 dark:hover:bg-white rounded-xl shadow-xs"
            >
              Create Project
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
