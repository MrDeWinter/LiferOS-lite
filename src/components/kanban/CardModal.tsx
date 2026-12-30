// From the original Intuitive Kanban by Bonsu-tech (github.com/Bonsu-tech/Intuitive-Kanban),
// adapted for LiferOS.
import React, { useState, useRef, useEffect } from 'react';
import {
  X,
  Upload,
  Image as ImageIcon,
  ImageOff,
  Zap,
  Coffee,
  Cookie,
  Plus,
  Trash2,
  ExternalLink,
  CheckSquare,
  BookmarkCheck,
  Paperclip,
  FileText,
  Clock,
  AlertTriangle,
  User,
  Layers,
  Sparkles,
  GripVertical,
  Edit3,
  Check,
  Settings2,
  ArrowDownToLine,
  Link as LinkIcon,
  Calendar,
  Bell,
  ChevronDown,
  ChevronRight,
  CornerDownRight,
  Palette,
} from 'lucide-react';
import {
  EnergyLevel,
  KanbanCard,
  Partner,
  ColumnId,
  ColumnConfig,
  ReferenceLink,
  Subtask,
  ReadyChecklistItem,
  ReminderTiming,
  CardComment,
  CommentReaction,
  ActivityEvent,
} from '../../types/kanban';
import {
  BOARD_COLUMNS,
  ENERGY_CONFIG,
  DEFAULT_TAGS,
  AVAILABLE_TAGS,
  TAG_COLORS,
  getTagColor,
  formatDeadlineStatus,
} from '../../data/kanbanConstants';
import { CalendarPicker } from './CalendarPicker';
import { TagCustomizerModal } from './TagCustomizerModal';
import { CardCommentsSection } from './CardCommentsSection';
import { imageToDataUrl } from '../../lib/images';
import { isPicture, looksLikeImageUrl, openCardAttachment, pictureFromDraggedHtml, pictureTitle } from '../../lib/cardPictures';
import { PictureLinkInput } from './PictureLinkInput';
import { useEscapeToClose } from '../../lib/escape';

interface CardModalProps {
  card: KanbanCard | null;
  isOpen: boolean;
  onClose: () => void;
  onSave: (cardId: string, updates: Partial<KanbanCard>) => void;
  onDelete: (cardId: string) => void;
  partners: Partner[];
  currentPartner: Partner;
  columns?: ColumnConfig[];
  availableTags?: string[];
  onAddTag?: (tag: string) => void;
  onEditTag?: (oldTag: string, newTag: string) => void;
  onDeleteTag?: (tag: string) => void;
  tagStyles?: Record<string, { emoji?: string; colorKey?: string }>;
  onUpdateTagStyle?: (tag: string, style: { emoji?: string; colorKey?: string }) => void;
  activities?: ActivityEvent[];
}

/** A card's files (other than pictures) are kept inside the board, so each stays small. */
const MAX_CARD_FILE_BYTES = 1024 * 1024;

const PRESET_COVERS = [
  'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?auto=format&fit=crop&w=600&q=80',
  'https://images.unsplash.com/photo-1514432324607-a09d9b4aefdd?auto=format&fit=crop&w=600&q=80',
  'https://images.unsplash.com/photo-1490481651871-ab68de25d43d?auto=format&fit=crop&w=600&q=80',
  'https://images.unsplash.com/photo-1634017839464-5c339ebe3cb4?auto=format&fit=crop&w=600&q=80',
  'https://images.unsplash.com/photo-1507238691740-187a5b1d37b8?auto=format&fit=crop&w=600&q=80',
  'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=600&q=80',
];

export const CardModal: React.FC<CardModalProps> = ({
  card,
  isOpen,
  onClose,
  onSave,
  onDelete,
  partners,
  currentPartner,
  columns = BOARD_COLUMNS,
  availableTags,
  onAddTag,
  onEditTag,
  onDeleteTag,
  tagStyles,
  onUpdateTagStyle,
  activities = [],
}) => {
  const [title, setTitle] = useState(card?.title || '');
  const [columnId, setColumnId] = useState<ColumnId>(card?.columnId || 'idea');
  const [coverImage, setCoverImage] = useState(card?.coverImage || '');
  const [categoryTags, setCategoryTags] = useState<string[]>(card?.categoryTags || []);
  const [newTagInput, setNewTagInput] = useState('');
  const [isManagingTags, setIsManagingTags] = useState(false);
  const [showTagDropdown, setShowTagDropdown] = useState(false);
  const [editingTag, setEditingTag] = useState<string | null>(null);
  const [editingTagValue, setEditingTagValue] = useState('');
  const [customizingTag, setCustomizingTag] = useState<string | null>(null);
  const [isCreatingNewTagWithCustomizer, setIsCreatingNewTagWithCustomizer] = useState(false);
  const [energy, setEnergy] = useState<EnergyLevel>(card?.energy || 'coffee');
  const [assigneeIds, setAssigneeIds] = useState<string[]>(() => {
    if (Array.isArray(card?.assigneeIds)) {
      return card.assigneeIds;
    }
    if (card?.assigneeId) {
      return [card.assigneeId];
    }
    return [];
  });
  const [assigneeId, setAssigneeId] = useState<string>(card?.assigneeId || '');
  const [notes, setNotes] = useState(card?.notes || '');
  const [comments, setComments] = useState<CardComment[]>(card?.comments || []);

  // Deadlines & Reminders state
  const [dueDate, setDueDate] = useState<string>(card?.dueDate || '');
  const [dueTime, setDueTime] = useState<string>(card?.dueTime || '17:00');
  const [reminder, setReminder] = useState<ReminderTiming>(card?.reminder || 'none');
  const [showCalendarPicker, setShowCalendarPicker] = useState<boolean>(false);

  // Subtasks state & drag/inline editing
  const [subtasks, setSubtasks] = useState<Subtask[]>(card?.subtasks || []);
  const [newSubtaskText, setNewSubtaskText] = useState('');
  const [draggedSubtaskIdx, setDraggedSubtaskIdx] = useState<number | null>(null);
  const [dragOverSubtaskIdx, setDragOverSubtaskIdx] = useState<number | null>(null);
  const [editingSubtaskId, setEditingSubtaskId] = useState<string | null>(null);
  const [editingSubtaskText, setEditingSubtaskText] = useState<string>('');

  // Nested steps state
  const [addingStepToSubtaskId, setAddingStepToSubtaskId] = useState<string | null>(null);
  const [newStepText, setNewStepText] = useState('');
  const [editingStepId, setEditingStepId] = useState<string | null>(null);
  const [editingStepText, setEditingStepText] = useState('');
  const [collapsedSubtasks, setCollapsedSubtasks] = useState<Record<string, boolean>>({});

  // Definition of Ready state
  const [definitionOfReady, setDefinitionOfReady] = useState<ReadyChecklistItem[]>(
    card?.definitionOfReady || []
  );
  const [newReadyText, setNewReadyText] = useState('');

  // Reference Links state
  const [referenceLinks, setReferenceLinks] = useState<ReferenceLink[]>(card?.referenceLinks || []);
  const [newLinkTitle, setNewLinkTitle] = useState('');
  const [newLinkUrl, setNewLinkUrl] = useState('');
  const [newLinkType, setNewLinkType] = useState<ReferenceLink['type']>('figma');
  const [showAddLinkForm, setShowAddLinkForm] = useState(false);
  const [draggedLinkIdx, setDraggedLinkIdx] = useState<number | null>(null);
  const [dragOverLinkIdx, setDragOverLinkIdx] = useState<number | null>(null);
  const [isDraggingOverLinkDropzone, setIsDraggingOverLinkDropzone] = useState(false);
  const [dropNote, setDropNote] = useState<string | null>(null);
  const [coverLinkOpen, setCoverLinkOpen] = useState(false);
  const [brokenPictures, setBrokenPictures] = useState<Set<string>>(() => new Set());

  // In-modal archive confirmation state
  const [isConfirmingArchive, setIsConfirmingArchive] = useState(false);

  // Cover image upload ref
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Re-sync local state whenever the card updates or changes
  useEffect(() => {
    if (card) {
      setTitle(card.title);
      setColumnId(card.columnId);
      setCoverImage(card.coverImage || '');
      setCategoryTags(card.categoryTags || []);
      setEnergy(card.energy || 'coffee');
      const initialAssignees = Array.isArray(card.assigneeIds)
        ? card.assigneeIds
        : card.assigneeId
        ? [card.assigneeId]
        : [];
      setAssigneeIds(initialAssignees);
      setAssigneeId(initialAssignees[0] || '');
      setNotes(card.notes || '');
      setSubtasks(card.subtasks || []);
      setDefinitionOfReady(card.definitionOfReady || []);
      setReferenceLinks(card.referenceLinks || []);
      setDueDate(card.dueDate || '');
      setDueTime(card.dueTime || '17:00');
      setReminder(card.reminder || 'none');
      setComments(card.comments || []);
    }
  }, [card?.id]);

  // Comment Handlers
  const handleAddComment = (text: string) => {
    if (!card) return;
    const newComment: CardComment = {
      id: `comment-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      cardId: card.id,
      authorId: currentPartner.id,
      authorName: currentPartner.name,
      authorAvatar: currentPartner.avatar,
      authorColor: currentPartner.color,
      text,
      createdAt: new Date().toISOString(),
      reactions: [],
    };
    const updated = [newComment, ...comments];
    setComments(updated);
    onSave(card.id, { comments: updated });
  };

  const handleEditComment = (commentId: string, newText: string) => {
    if (!card) return;
    const updated = comments.map((c) =>
      c.id === commentId
        ? { ...c, text: newText, updatedAt: new Date().toISOString() }
        : c
    );
    setComments(updated);
    onSave(card.id, { comments: updated });
  };

  const handleDeleteComment = (commentId: string) => {
    if (!card) return;
    const updated = comments.filter((c) => c.id !== commentId);
    setComments(updated);
    onSave(card.id, { comments: updated });
  };

  const handleToggleReaction = (commentId: string, emoji: string) => {
    if (!card) return;
    const updated = comments.map((c) => {
      if (c.id !== commentId) return c;
      const existingReactions = c.reactions || [];
      const reactionIdx = existingReactions.findIndex((r) => r.emoji === emoji);

      let newReactions: CommentReaction[];
      if (reactionIdx >= 0) {
        const existing = existingReactions[reactionIdx];
        const hasUser = existing.partnerIds.includes(currentPartner.id);
        if (hasUser) {
          const newPartnerIds = existing.partnerIds.filter((id) => id !== currentPartner.id);
          if (newPartnerIds.length === 0) {
            newReactions = existingReactions.filter((r) => r.emoji !== emoji);
          } else {
            newReactions = existingReactions.map((r, idx) =>
              idx === reactionIdx ? { ...r, partnerIds: newPartnerIds } : r
            );
          }
        } else {
          newReactions = existingReactions.map((r, idx) =>
            idx === reactionIdx
              ? { ...r, partnerIds: [...r.partnerIds, currentPartner.id] }
              : r
          );
        }
      } else {
        newReactions = [...existingReactions, { emoji, partnerIds: [currentPartner.id] }];
      }
      return { ...c, reactions: newReactions };
    });
    setComments(updated);
    onSave(card.id, { comments: updated });
  };

  // Escape closes the card the way its Close button does.
  useEscapeToClose(() => handleCloseModal(), isOpen && !!card);

  if (!isOpen || !card) return null;

  // Effective available tags list
  const activeTagsList = availableTags && availableTags.length > 0 ? availableTags : AVAILABLE_TAGS;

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

  const handleAddCustomTag = () => {
    const tag = newTagInput.trim();
    if (!tag) return;
    if (onAddTag) {
      onAddTag(tag);
    }
    if (!categoryTags.includes(tag)) {
      setCategoryTags((prev) => [...prev, tag]);
    }
    setNewTagInput('');
  };

  const handleStartEditTag = (tag: string) => {
    setEditingTag(tag);
    setEditingTagValue(tag);
  };

  const handleSaveEditTag = (oldTag: string) => {
    const trimmed = editingTagValue.trim();
    if (trimmed && trimmed !== oldTag) {
      if (onEditTag) {
        onEditTag(oldTag, trimmed);
      }
      setCategoryTags((prev) => prev.map((t) => (t === oldTag ? trimmed : t)));
    }
    setEditingTag(null);
    setEditingTagValue('');
  };

  const handleDeleteTag = (tag: string) => {
    if (onDeleteTag) {
      onDeleteTag(tag);
    }
    setCategoryTags((prev) => prev.filter((t) => t !== tag));
    if (editingTag === tag) {
      setEditingTag(null);
      setEditingTagValue('');
    }
  };

  // Subtasks handlers - Auto-save immediately to prevent any state loss
  const handleAddSubtask = () => {
    if (!newSubtaskText.trim()) return;
    const item: Subtask = {
      id: `st-${Date.now()}`,
      text: newSubtaskText.trim(),
      completed: false,
    };
    const updated = [...subtasks, item];
    setSubtasks(updated);
    setNewSubtaskText('');
    onSave(card.id, { subtasks: updated });
  };

  const handleToggleSubtask = (id: string) => {
    const updated = subtasks.map((s) => {
      if (s.id === id) {
        const nextCompleted = !s.completed;
        const updatedSteps = s.steps?.map((step) => ({
          ...step,
          completed: nextCompleted,
        }));
        return {
          ...s,
          completed: nextCompleted,
          steps: updatedSteps,
        };
      }
      return s;
    });
    setSubtasks(updated);
    onSave(card.id, { subtasks: updated });
  };

  // Step (nested subtask) handlers
  const handleAddStepToSubtask = (subtaskId: string, text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    const newStep: Subtask = {
      id: `step-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      text: trimmed,
      completed: false,
    };
    const updated = subtasks.map((st) => {
      if (st.id === subtaskId) {
        return {
          ...st,
          steps: [...(st.steps || []), newStep],
        };
      }
      return st;
    });
    setSubtasks(updated);
    setNewStepText('');
    setAddingStepToSubtaskId(null);
    onSave(card.id, { subtasks: updated });
  };

  const handleToggleStep = (subtaskId: string, stepId: string) => {
    const updated = subtasks.map((st) => {
      if (st.id === subtaskId && st.steps) {
        const newSteps = st.steps.map((step) =>
          step.id === stepId ? { ...step, completed: !step.completed } : step
        );
        const allCompleted = newSteps.length > 0 && newSteps.every((s) => s.completed);
        return {
          ...st,
          steps: newSteps,
          completed: allCompleted ? true : st.completed,
        };
      }
      return st;
    });
    setSubtasks(updated);
    onSave(card.id, { subtasks: updated });
  };

  const handleDeleteStep = (subtaskId: string, stepId: string) => {
    const updated = subtasks.map((st) => {
      if (st.id === subtaskId && st.steps) {
        return {
          ...st,
          steps: st.steps.filter((s) => s.id !== stepId),
        };
      }
      return st;
    });
    setSubtasks(updated);
    if (editingStepId === stepId) {
      setEditingStepId(null);
      setEditingStepText('');
    }
    onSave(card.id, { subtasks: updated });
  };

  const handleStartEditStep = (step: Subtask) => {
    setEditingStepId(step.id);
    setEditingStepText(step.text);
  };

  const handleSaveEditStep = (subtaskId: string, stepId: string) => {
    const trimmed = editingStepText.trim();
    if (trimmed) {
      const updated = subtasks.map((st) => {
        if (st.id === subtaskId && st.steps) {
          return {
            ...st,
            steps: st.steps.map((s) => (s.id === stepId ? { ...s, text: trimmed } : s)),
          };
        }
        return st;
      });
      setSubtasks(updated);
      onSave(card.id, { subtasks: updated });
    }
    setEditingStepId(null);
    setEditingStepText('');
  };

  const handleToggleCollapseSubtask = (id: string) => {
    setCollapsedSubtasks((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  const handleDeleteSubtask = (id: string) => {
    const updated = subtasks.filter((s) => s.id !== id);
    setSubtasks(updated);
    if (editingSubtaskId === id) {
      setEditingSubtaskId(null);
      setEditingSubtaskText('');
    }
    onSave(card.id, { subtasks: updated });
  };

  // Subtask drag-and-drop reordering
  const handleSubtaskDragStart = (e: React.DragEvent, index: number) => {
    e.dataTransfer.setData('text/subtask-index', String(index));
    e.dataTransfer.effectAllowed = 'move';
    setDraggedSubtaskIdx(index);
  };

  const handleSubtaskDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverSubtaskIdx !== index) {
      setDragOverSubtaskIdx(index);
    }
  };

  const handleSubtaskDrop = (e: React.DragEvent, targetIndex: number) => {
    e.preventDefault();
    const sourceIndexStr = e.dataTransfer.getData('text/subtask-index');
    const sourceIndex = sourceIndexStr ? parseInt(sourceIndexStr, 10) : draggedSubtaskIdx;

    if (
      sourceIndex !== null &&
      sourceIndex !== undefined &&
      !isNaN(sourceIndex) &&
      sourceIndex !== targetIndex
    ) {
      const updated = [...subtasks];
      const [moved] = updated.splice(sourceIndex, 1);
      if (moved) {
        updated.splice(targetIndex, 0, moved);
      }
      setSubtasks(updated);
      onSave(card.id, { subtasks: updated });
    }
    setDraggedSubtaskIdx(null);
    setDragOverSubtaskIdx(null);
  };

  // Subtask name amendment (inline edit)
  const handleStartEditSubtask = (st: Subtask) => {
    setEditingSubtaskId(st.id);
    setEditingSubtaskText(st.text);
  };

  const handleSaveEditSubtask = (id: string) => {
    const trimmed = editingSubtaskText.trim();
    if (trimmed) {
      const updated = subtasks.map((s) => (s.id === id ? { ...s, text: trimmed } : s));
      setSubtasks(updated);
      onSave(card.id, { subtasks: updated });
    }
    setEditingSubtaskId(null);
    setEditingSubtaskText('');
  };

  // Definition of ready handlers
  const handleAddReadyItem = () => {
    if (!newReadyText.trim()) return;
    const item: ReadyChecklistItem = {
      id: `dr-${Date.now()}`,
      text: newReadyText.trim(),
      completed: false,
    };
    setDefinitionOfReady((prev) => [...prev, item]);
    setNewReadyText('');
  };

  const handleToggleReadyItem = (id: string) => {
    setDefinitionOfReady((prev) =>
      prev.map((r) => (r.id === id ? { ...r, completed: !r.completed } : r))
    );
  };

  const handleDeleteReadyItem = (id: string) => {
    setDefinitionOfReady((prev) => prev.filter((r) => r.id !== id));
  };

  // Reference Links handlers
  const handleAddLink = () => {
    if (!newLinkUrl.trim()) return;
    let url = newLinkUrl.trim();
    if (!/^https?:\/\//i.test(url)) {
      url = 'https://' + url;
    }
    const picture = newLinkType === 'image' || looksLikeImageUrl(url);
    const newLink: ReferenceLink = {
      id: `link-${Date.now()}`,
      title: newLinkTitle.trim() || (picture ? pictureTitle(url) : inferLinkDetails(url).title),
      url,
      type: picture ? 'image' : newLinkType,
    };
    setReferenceLinks((prev) => [...prev, newLink]);
    setNewLinkTitle('');
    setNewLinkUrl('');
    setShowAddLinkForm(false);
  };

  const handleDeleteLink = (id: string) => {
    setReferenceLinks((prev) => prev.filter((l) => l.id !== id));
  };

  // Reference Link Drag-and-Drop Reordering
  const handleLinkDragStart = (e: React.DragEvent, index: number) => {
    e.dataTransfer.setData('text/link-index', String(index));
    e.dataTransfer.effectAllowed = 'move';
    setDraggedLinkIdx(index);
  };

  const handleLinkDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverLinkIdx !== index) {
      setDragOverLinkIdx(index);
    }
  };

  const handleLinkDrop = (e: React.DragEvent, targetIndex: number) => {
    e.preventDefault();
    const sourceIndexStr = e.dataTransfer.getData('text/link-index');
    const sourceIndex = sourceIndexStr ? parseInt(sourceIndexStr, 10) : draggedLinkIdx;

    if (
      sourceIndex !== null &&
      sourceIndex !== undefined &&
      !isNaN(sourceIndex) &&
      sourceIndex !== targetIndex
    ) {
      setReferenceLinks((prev) => {
        const updated = [...prev];
        const [moved] = updated.splice(sourceIndex, 1);
        if (moved) {
          updated.splice(targetIndex, 0, moved);
        }
        return updated;
      });
    }
    setDraggedLinkIdx(null);
    setDragOverLinkIdx(null);
  };

  // Helper to infer link details from URL
  const inferLinkDetails = (rawUrl: string): { type: ReferenceLink['type']; title: string; url: string } => {
    let url = rawUrl.trim();
    if (!/^https?:\/\//i.test(url)) {
      url = 'https://' + url;
    }
    if (looksLikeImageUrl(url)) return { type: 'image', title: pictureTitle(url), url };
    let type: ReferenceLink['type'] = 'general';
    let title = 'Resource Link';

    try {
      const parsed = new URL(url);
      const host = parsed.hostname.toLowerCase();
      const pathSegments = parsed.pathname.split('/').filter(Boolean);
      const lastSegment = pathSegments[pathSegments.length - 1] || '';

      if (host.includes('figma.com')) {
        type = 'figma';
        title = lastSegment ? decodeURIComponent(lastSegment).replace(/[-_]/g, ' ') : 'Figma Workspace';
      } else if (host.includes('notion.so') || host.includes('docs.google.com')) {
        type = 'doc';
        title = host.includes('notion') ? 'Notion Document' : 'Google Document';
      } else if (host.includes('github.com')) {
        type = 'github';
        title = pathSegments.length >= 2 ? `${pathSegments[0]}/${pathSegments[1]}` : 'GitHub Repository';
      } else if (
        host.includes('dribbble.com') ||
        host.includes('pinterest.com') ||
        host.includes('unsplash.com') ||
        host.includes('are.na')
      ) {
        type = 'moodboard';
        title = lastSegment ? decodeURIComponent(lastSegment).replace(/[-_]/g, ' ') : 'Moodboard & Visuals';
      } else {
        type = 'general';
        title = host.replace(/^www\./, '');
      }
    } catch {
      // ignore
    }

    return { type, title, url };
  };

  // Drag and drop URLs or files into dropzone
  const handleDropLinkOrFile = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingOverLinkDropzone(false);

    // 1. Files dropped. They travel inside the board (online at most 4 MB in all), so pictures
    // are shrunk and other files kept to MAX_CARD_FILE_BYTES; for bigger ones, a link is better.
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const file = e.dataTransfer.files[0];
      setDropNote(null);
      if (file.type.startsWith('image/')) {
        void imageToDataUrl(file).then((dataUrl) => setReferenceLinks((prev) => [...prev, { id: `link-${Date.now()}`, title: file.name, url: dataUrl, type: 'image' }]));
        return;
      }
      if (file.size > MAX_CARD_FILE_BYTES) {
        setDropNote(`“${file.name}” is too big to attach to a card (${(file.size / 1048576).toFixed(1)} MB; the most is 1 MB). Add a link to where it’s stored instead, like a Google Drive or Dropbox link.`);
        return;
      }
      const unreadable = () => setDropNote(`“${file.name}” couldn’t be read. Try again, or add a link to it instead.`);
      const reader = new FileReader();
      reader.onload = (event) => {
        const dataUrl = event.target?.result;
        if (typeof dataUrl !== 'string' || !dataUrl) return unreadable();
        setReferenceLinks((prev) => [...prev, { id: `link-${Date.now()}`, title: file.name, url: dataUrl, type: 'doc' }]);
      };
      reader.onerror = unreadable;
      reader.readAsDataURL(file);
      return;
    }

    // 2. A picture dragged from another web page: kept as its address (it takes no room in the board).
    const dragged = pictureFromDraggedHtml(e.dataTransfer.getData('text/html'));
    if (dragged) {
      setDropNote(null);
      setReferenceLinks((prev) => [...prev, { id: `link-${Date.now()}`, title: dragged.title, url: dragged.url, type: 'image' }]);
      return;
    }

    // 3. URLs / text dropped (a picture's address becomes a picture)
    const uriList = e.dataTransfer.getData('text/uri-list');
    const textData = e.dataTransfer.getData('text/plain');
    const targetString = uriList || textData;

    if (targetString) {
      const urlMatch =
        targetString.match(/(https?:\/\/[^\s]+)/i) || (targetString.startsWith('www.') ? [targetString] : null);
      if (urlMatch) {
        const { type, title, url } = inferLinkDetails(urlMatch[0]);
        const newLink: ReferenceLink = {
          id: `link-${Date.now()}`,
          title,
          url,
          type,
        };
        setReferenceLinks((prev) => [...prev, newLink]);
      } else if (targetString.includes('.') && !targetString.includes(' ')) {
        const { type, title, url } = inferLinkDetails(targetString);
        const newLink: ReferenceLink = {
          id: `link-${Date.now()}`,
          title,
          url,
          type,
        };
        setReferenceLinks((prev) => [...prev, newLink]);
      }
    }
  };

  const handleSaveTagCustomization = (
    tagName: string,
    style: { emoji: string; colorKey: string },
    oldTagName?: string
  ) => {
    if (onUpdateTagStyle) {
      onUpdateTagStyle(tagName, style);
    }
    if (oldTagName && oldTagName !== tagName) {
      if (onEditTag) onEditTag(oldTagName, tagName);
      setCategoryTags((prev) => prev.map((t) => (t === oldTagName ? tagName : t)));
    } else {
      if (onAddTag && !activeTagsList.includes(tagName)) {
        onAddTag(tagName);
      }
      if (!categoryTags.includes(tagName)) {
        setCategoryTags((prev) => [...prev, tagName]);
      }
    }
    setCustomizingTag(null);
    setIsCreatingNewTagWithCustomizer(false);
  };

  const handleSaveAndClose = () => {
    const isClearingDueDate = !dueDate || !dueDate.trim() || dueDate === 'null' || dueDate === 'undefined';
    onSave(card.id, {
      title: title.trim() || card.title,
      columnId,
      coverImage,
      categoryTags,
      energy,
      assigneeId: assigneeIds[0] || (undefined as any),
      assigneeIds: assigneeIds,
      notes,
      subtasks,
      definitionOfReady,
      referenceLinks,
      dueDate: isClearingDueDate ? (null as any) : dueDate.trim(),
      dueTime: isClearingDueDate ? (null as any) : dueTime,
      reminder: isClearingDueDate ? (null as any) : reminder,
      comments,
      ...({ clearDueDate: isClearingDueDate }),
    });
    onClose();
  };

  // Auto-save whenever user closes modal via backdrop, escape, or close button
  const handleCloseModal = () => {
    handleSaveAndClose();
  };

  // Calculate stats including nested steps
  let totalSubtaskCount = 0;
  let completedSubtaskCount = 0;
  subtasks.forEach((st) => {
    if (st.steps && st.steps.length > 0) {
      st.steps.forEach((step) => {
        totalSubtaskCount++;
        if (step.completed) completedSubtaskCount++;
      });
      totalSubtaskCount++;
      if (st.completed) completedSubtaskCount++;
    } else {
      totalSubtaskCount++;
      if (st.completed) completedSubtaskCount++;
    }
  });
  const completedSubtasks = completedSubtaskCount;
  const subtaskPercent =
    totalSubtaskCount > 0 ? Math.round((completedSubtaskCount / totalSubtaskCount) * 100) : 0;

  const completedReady = definitionOfReady.filter((r) => r.completed).length;

  const movedDate = new Date(card.movedToColumnAt);
  const daysInColumn = Math.floor((Date.now() - movedDate.getTime()) / (1000 * 60 * 60 * 24));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-stone-900/60 backdrop-blur-xs overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          handleCloseModal();
        }
      }}
    >
      <div role="dialog" aria-modal="true" aria-label={card.title || 'Card'} className="relative w-full max-w-3xl bg-white dark:bg-stone-900 rounded-2xl shadow-2xl border border-stone-200 dark:border-stone-800 overflow-hidden my-auto animate-fadeIn text-stone-900 dark:text-stone-100">
        {/* Modal Cover Image Preview & Actions */}
        {coverImage ? (
          <div className="relative h-44 sm:h-52 w-full bg-stone-100 dark:bg-stone-800 overflow-hidden border-b border-stone-200 dark:border-stone-800">
            <img
              src={coverImage}
              alt="Project Cover"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-black/30" />

            {/* Quick cover controls */}
            <div className="absolute top-3 right-3 flex items-center gap-2">
              <button
                onClick={() => fileInputRef.current?.click()}
                className="px-2.5 py-1 bg-black/50 hover:bg-black/70 text-white rounded-lg text-xs font-medium backdrop-blur transition-colors flex items-center gap-1.5"
              >
                <Upload className="w-3 h-3" />
                <span>Replace</span>
              </button>
              <button
                onClick={() => setCoverLinkOpen((v) => !v)}
                className="px-2.5 py-1 bg-black/50 hover:bg-black/70 text-white rounded-lg text-xs font-medium backdrop-blur transition-colors flex items-center gap-1.5"
              >
                <LinkIcon className="w-3 h-3" />
                <span>Link</span>
              </button>
              <button
                onClick={() => setCoverImage('')}
                className="px-2.5 py-1 bg-black/50 hover:bg-rose-900/80 text-white rounded-lg text-xs font-medium backdrop-blur transition-colors flex items-center gap-1.5"
              >
                <Trash2 className="w-3 h-3" />
                <span>Remove</span>
              </button>
              <button
                aria-label="Close"
                onClick={handleCloseModal}
                className="p-1.5 bg-black/50 hover:bg-black/70 text-white rounded-lg backdrop-blur transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        ) : (
          <div className="p-4 border-b border-stone-100 dark:border-stone-800/80 flex items-center justify-between bg-stone-50 dark:bg-stone-900">
            <div className="flex items-center gap-3">
              <button
                onClick={() => fileInputRef.current?.click()}
                className="px-3 py-1.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-800 hover:bg-stone-100 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-200 text-xs font-medium flex items-center gap-1.5 transition-colors"
              >
                <Upload className="w-3.5 h-3.5 text-stone-500 dark:text-stone-400" />
                <span>Upload Cover Image</span>
              </button>
              <button
                onClick={() => setCoverLinkOpen((v) => !v)}
                className="px-3 py-1.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-800 hover:bg-stone-100 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-200 text-xs font-medium flex items-center gap-1.5 transition-colors"
              >
                <LinkIcon className="w-3.5 h-3.5 text-stone-500 dark:text-stone-400" />
                <span>Use a Picture Link</span>
              </button>
              <div className="hidden sm:flex items-center gap-1 text-xs text-stone-400 dark:text-stone-500">
                <span>Presets:</span>
                {PRESET_COVERS.slice(0, 3).map((preset, idx) => (
                  <button
                    key={idx}
                    onClick={() => setCoverImage(preset)}
                    className="w-5 h-5 rounded overflow-hidden border border-stone-300 dark:border-stone-700 hover:scale-110 transition-transform"
                    title="Use preset studio cover"
                  >
                    <img src={preset} alt="preset" className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            </div>
            <button
              aria-label="Close"
              onClick={handleCloseModal}
              className="p-1.5 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 rounded-lg hover:bg-stone-200 dark:hover:bg-stone-800 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        )}

        <input
          type="file"
          ref={fileInputRef}
          onChange={handleFileUpload}
          accept="image/*"
          className="hidden"
        />

        {coverLinkOpen && (
          <div className="px-4 py-3 border-b border-stone-100 dark:border-stone-800/80 bg-stone-50 dark:bg-stone-900">
            <PictureLinkInput
              onUse={(url) => {
                setCoverImage(url);
                setCoverLinkOpen(false);
              }}
              onCancel={() => setCoverLinkOpen(false)}
            />
          </div>
        )}

        {/* Modal Scrollable Body */}
        <div className="p-5 sm:p-7 max-h-[72dvh] overflow-y-auto overflow-x-hidden space-y-6">
          {/* Title & Column Location */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {/* Column selector */}
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-stone-400 dark:text-stone-500">Stage:</span>
                <select
                  aria-label="Stage"
                  value={columnId}
                  onChange={(e) => setColumnId(e.target.value as ColumnId)}
                  className="text-xs font-semibold bg-stone-100 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 rounded-lg px-2.5 py-1.5 text-stone-800 dark:text-stone-200 focus:outline-hidden focus:ring-2 focus:ring-stone-400 dark:focus:ring-stone-600"
                >
                  {columns.map((col) => (
                    <option key={col.id} value={col.id}>
                      {col.emoji} {col.title}
                    </option>
                  ))}
                </select>
              </div>

              {/* Assignee & Bottleneck time */}
              <div className="flex items-center gap-3 text-xs flex-wrap">
                <div className="flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-stone-400 dark:text-stone-500" />
                  <span className="text-stone-400 dark:text-stone-500 font-medium">Assign:</span>
                  <div className="flex items-center gap-1 bg-stone-100 dark:bg-stone-800 p-0.5 rounded-lg border border-stone-300 dark:border-stone-700">
                    <button
                      type="button"
                      onClick={() => {
                        setAssigneeIds([]);
                        setAssigneeId('');
                        onSave(card.id, {
                          assigneeIds: [],
                          assigneeId: undefined as any,
                        });
                      }}
                      className={`flex items-center gap-1 px-2 py-1 rounded-md text-xs font-semibold transition ${
                        assigneeIds.length === 0
                          ? 'bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 shadow-2xs'
                          : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 hover:bg-stone-200 dark:hover:bg-stone-700'
                      }`}
                      title="Unassign partners"
                    >
                      <span>— Unassigned</span>
                      {assigneeIds.length === 0 && <Check className="w-3 h-3 ml-0.5" />}
                    </button>
                    {partners.map((p) => {
                      const isSelected = assigneeIds.includes(p.id);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            const newIds = isSelected
                              ? assigneeIds.filter((id) => id !== p.id)
                              : [...assigneeIds, p.id];
                            setAssigneeIds(newIds);
                            setAssigneeId(newIds[0] || '');
                            onSave(card.id, {
                              assigneeIds: newIds,
                              assigneeId: newIds[0] || (undefined as any),
                            });
                          }}
                          className={`flex items-center gap-1 px-2 py-1 rounded-md text-xs font-semibold transition ${
                            isSelected
                              ? p.role === 'admin'
                                ? 'bg-indigo-600 text-white shadow-2xs'
                                : 'bg-emerald-600 text-white shadow-2xs'
                              : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 hover:bg-stone-200 dark:hover:bg-stone-700'
                          }`}
                          title={isSelected ? `Assigned to ${p.name} (click to toggle)` : `Click to assign ${p.name}`}
                        >
                          <span className="w-3.5 h-3.5 rounded-full flex items-center justify-center text-[10px] font-bold bg-black/25 text-white">
                            {p.avatar}
                          </span>
                          <span>{p.name}</span>
                          {isSelected && <Check className="w-3 h-3 ml-0.5" />}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Calendar Grid Deadline & Reminder */}
                <div className="relative flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setShowCalendarPicker(!showCalendarPicker)}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border transition ${
                      dueDate
                        ? 'bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 border-stone-900 dark:border-stone-100 shadow-2xs'
                        : 'bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-300 border-stone-200 dark:border-stone-700'
                    }`}
                    title={dueDate ? `Deadline: ${dueDate}` : 'Add deadline from calendar grid'}
                  >
                    <Calendar className="w-3.5 h-3.5" />
                    <span>
                      {dueDate
                        ? `${formatDeadlineStatus(dueDate, dueTime)?.formattedDate || dueDate}${
                            dueTime ? ` • ${dueTime}` : ''
                          }`
                        : 'Add Deadline'}
                    </span>
                    {dueDate && reminder && reminder !== 'none' && <Bell className="w-3 h-3 shrink-0" role="img" aria-label="Reminder set" />}
                  </button>

                  {/* Quick remove/undetermined deadline button */}
                  {dueDate && (
                    <button
                      type="button"
                      onClick={() => {
                        setDueDate('');
                        setDueTime('17:00');
                        setReminder('none');
                        onSave(card.id, {
                          dueDate: null as any,
                          dueTime: null as any,
                          reminder: null as any,
                          ...({ clearDueDate: true }),
                        });
                      }}
                      className="p-1 rounded text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-200 dark:hover:bg-stone-800 transition-colors"
                      title="Clear deadline (undetermined)"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}

                  {/* Deadline Status Badge */}
                  {dueDate && formatDeadlineStatus(dueDate, dueTime) && (
                    <span
                      className={`inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded border ${
                        formatDeadlineStatus(dueDate, dueTime)!.badgeClass
                      }`}
                    >
                      <span>{formatDeadlineStatus(dueDate, dueTime)!.label}</span>
                    </span>
                  )}

                  {/* Calendar Grid Popover - Anchored to right edge so it fits seamlessly inside the modal */}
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
                            onSave(card.id, {
                              dueDate: date,
                              dueTime: time || dueTime || '17:00',
                              reminder: rem || reminder || 'none',
                            });
                          }}
                          onClearDeadline={() => {
                            setDueDate('');
                            setDueTime('17:00');
                            setReminder('none');
                            setShowCalendarPicker(false);
                            onSave(card.id, {
                              dueDate: null as any,
                              dueTime: null as any,
                              reminder: null as any,
                              ...({ clearDueDate: true }),
                            });
                          }}
                          onClose={() => setShowCalendarPicker(false)}
                        />
                      </div>
                    </div>
                  )}
                </div>

                {daysInColumn >= 5 && columnId !== 'done' && (
                  <span className="flex items-center gap-1 text-rose-700 dark:text-rose-400 font-bold bg-rose-50 dark:bg-rose-950/40 px-2 py-0.5 rounded border border-rose-200 dark:border-rose-800">
                    <AlertTriangle className="w-3 h-3" />
                    {daysInColumn}d in {columnId}
                  </span>
                )}
              </div>
            </div>

            {/* Title input */}
            <input
              aria-label="Card title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Project Name..."
              className="w-full text-xl sm:text-2xl font-bold text-stone-900 dark:text-stone-100 placeholder-stone-400 dark:placeholder-stone-500 border-b border-transparent hover:border-stone-200 dark:hover:border-stone-700 focus:border-stone-400 dark:focus:border-stone-500 focus:outline-hidden py-1 transition-colors"
            />
          </div>

          {/* Energy Badges Section (Single-select mental load) */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-stone-500 dark:text-stone-400 uppercase tracking-wider block">
              Energy Load (Mental Bandwidth Required)
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {(['high-voltage', 'coffee', 'snack'] as EnergyLevel[]).map((level) => {
                const conf = ENERGY_CONFIG[level];
                const isSelected = energy === level;
                return (
                  <button
                    key={level}
                    type="button"
                    onClick={() => setEnergy(level)}
                    className={`p-3 rounded-xl border text-left transition ${
                      isSelected
                        ? `ring-2 ring-stone-900 dark:ring-stone-100 ${conf.lightBg} ${conf.borderColor} shadow-xs`
                        : 'border-stone-200 dark:border-stone-700/80 hover:border-stone-300 dark:hover:border-stone-600 bg-white dark:bg-stone-800/80'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <conf.icon aria-hidden="true" className={`w-5 h-5 ${conf.badgeText}`} />
                      {isSelected && (
                        <span className="w-2 h-2 rounded-full bg-stone-900 dark:bg-stone-100" />
                      )}
                    </div>
                    <div className="mt-1">
                      <span className="font-semibold text-stone-900 dark:text-stone-100 text-sm block">
                        {conf.label}
                      </span>
                      <span className="text-[11px] text-stone-500 dark:text-stone-400">{conf.sublabel}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Category Tags Taxonomy (Multi-select, Edit & Delete) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-stone-500 dark:text-stone-400 uppercase tracking-wider block">
                Category Tags
              </label>
              <button
                type="button"
                onClick={() => {
                  setIsManagingTags(!isManagingTags);
                  setEditingTag(null);
                }}
                className={`text-xs px-2 py-0.5 rounded-md flex items-center gap-1 transition-colors ${
                  isManagingTags
                    ? 'bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 font-medium'
                    : 'text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800'
                }`}
              >
                <Settings2 className="w-3 h-3" />
                <span>{isManagingTags ? 'Done Managing' : 'Manage Tags'}</span>
              </button>
            </div>

            {/* If in Manage Mode */}
            {isManagingTags ? (
              <div className="p-3 bg-stone-50 dark:bg-stone-800/50 border border-stone-200 dark:border-stone-700/80 rounded-xl space-y-2.5">
                <p className="text-[11px] text-stone-500 dark:text-stone-400">
                  Editing or deleting a tag updates all cards on the board.
                </p>
                <div className="flex flex-wrap gap-2 items-center">
                  {activeTagsList.map((tag) => {
                    const isEditing = editingTag === tag;
                    const tagStyle = getTagColor(tag, tagStyles);

                    if (isEditing) {
                      return (
                        <div
                          key={tag}
                          className="flex items-center gap-1 bg-white dark:bg-stone-800 p-1 rounded-lg border border-stone-300 dark:border-stone-600 shadow-2xs"
                        >
                          <input
                            aria-label="Tag name"
                            type="text"
                            value={editingTagValue}
                            onChange={(e) => setEditingTagValue(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleSaveEditTag(tag);
                              } else if (e.key === 'Escape') {
                                setEditingTag(null);
                              }
                            }}
                            className="text-xs px-1.5 py-0.5 rounded bg-stone-50 dark:bg-stone-900 border border-stone-200 dark:border-stone-700 text-stone-900 dark:text-stone-100 focus:outline-hidden focus:bg-white dark:focus:bg-stone-900 w-28"
                            autoFocus
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveEditTag(tag)}
                            className="p-1 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 rounded"
                            title="Save tag"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingTag(null)}
                            className="p-1 text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-700 rounded"
                            title="Cancel"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    }

                    return (
                      <div
                        key={tag}
                        className={`flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-md border font-semibold shadow-2xs ${tagStyle.bg}`}
                      >
                        {tagStyle.emoji && <span>{tagStyle.emoji}</span>}
                        <span>{tagStyle.label}</span>
                        <div className="flex items-center gap-0.5 ml-1 border-l border-stone-300 dark:border-stone-600 pl-1">
                          <button
                            type="button"
                            onClick={() => setCustomizingTag(tag)}
                            className="p-0.5 hover:text-stone-950 dark:hover:text-stone-100 text-stone-500 dark:text-stone-400 rounded"
                            title="Customize color & emoji"
                          >
                            <Palette className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleStartEditTag(tag)}
                            className="p-0.5 hover:text-stone-950 dark:hover:text-stone-100 text-stone-500 dark:text-stone-400 rounded"
                            title="Edit tag name"
                          >
                            <Edit3 className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteTag(tag)}
                            className="p-0.5 hover:text-rose-600 dark:hover:text-rose-400 text-stone-400 dark:text-stone-500 rounded"
                            title="Delete tag from board"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}

                  {/* Add Tag while managing */}
                  <div className="flex items-center gap-1">
                    <input
                      aria-label="Add new tag"
                      type="text"
                      placeholder="+ Add new tag"
                      value={newTagInput}
                      onChange={(e) => setNewTagInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddCustomTag();
                        }
                      }}
                      className="text-xs px-2 py-1 rounded-md bg-white dark:bg-stone-800 border border-stone-300 dark:border-stone-700 w-28 focus:w-36 focus:outline-hidden transition text-stone-800 dark:text-stone-200 placeholder-stone-400 dark:placeholder-stone-500"
                    />
                    <button
                      type="button"
                      onClick={handleAddCustomTag}
                      className="px-2 py-1 bg-stone-900 dark:bg-stone-100 hover:bg-stone-800 dark:hover:bg-white text-white dark:text-stone-900 rounded-md text-xs font-medium"
                    >
                      Add
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsCreatingNewTagWithCustomizer(true)}
                      className="px-2 py-1 bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 dark:hover:bg-stone-700 text-stone-800 dark:text-stone-200 rounded-md text-xs font-medium flex items-center gap-1 border border-stone-200 dark:border-stone-700"
                      title="Create tag with custom emoji & color"
                    >
                      <Palette className="w-3 h-3" />
                      <span>Customizer</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              /* Selected Tags Only Mode (Unselected tags are hidden to keep card clean) */
              <div className="flex flex-wrap items-center gap-1.5">
                {categoryTags.length === 0 ? (
                  <span className="text-xs text-stone-400 dark:text-stone-500 italic">No category tags assigned.</span>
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
                          onClick={() => setCustomizingTag(tag)}
                          className="p-0.5 opacity-60 hover:opacity-100 hover:text-stone-900 dark:hover:text-stone-100 rounded transition-opacity"
                          title={`Customize ${tag} color & emoji`}
                        >
                          <Palette className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleTag(tag)}
                          className="p-0.5 opacity-60 hover:opacity-100 hover:text-rose-700 dark:hover:text-rose-400 rounded transition-opacity"
                          title={`Remove ${tag} from this card`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    );
                  })
                )}

                {/* + Add Tag Dropdown Popover */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setShowTagDropdown(!showTagDropdown)}
                    className="flex items-center gap-1 text-xs px-2.5 py-1 rounded-md border border-dashed border-stone-300 dark:border-stone-700 hover:border-stone-400 dark:hover:border-stone-500 bg-stone-50 dark:bg-stone-800/60 hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-300 font-medium transition-colors"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Add Tag</span>
                  </button>

                  {/* Dropdown Menu */}
                  {showTagDropdown && (
                    <div className="absolute top-full left-0 mt-1 z-40 w-72 bg-white dark:bg-stone-900 rounded-xl shadow-xl border border-stone-200 dark:border-stone-700 p-2.5 space-y-2 animate-fadeIn text-stone-900 dark:text-stone-100">
                      <div className="flex items-center justify-between pb-1 border-b border-stone-100 dark:border-stone-800">
                        <span className="text-[11px] font-semibold text-stone-600 dark:text-stone-400 uppercase tracking-wider">
                          Assign Tag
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

                      {/* Available tags to assign (that aren't already selected) */}
                      <div className="max-h-44 overflow-y-auto space-y-1">
                        {activeTagsList.filter((t) => !categoryTags.includes(t)).length === 0 ? (
                          <div className="text-[11px] text-stone-400 dark:text-stone-500 italic py-1 text-center">
                            All tags already assigned.
                          </div>
                        ) : (
                          activeTagsList
                            .filter((t) => !categoryTags.includes(t))
                            .map((tag) => {
                              const tagStyle = getTagColor(tag, tagStyles);
                              return (
                                <div
                                  key={tag}
                                  className="w-full flex items-center justify-between p-1 rounded-lg hover:bg-stone-50 dark:hover:bg-stone-800/70 transition-colors"
                                >
                                  <button
                                    type="button"
                                    onClick={() => {
                                      handleToggleTag(tag);
                                      setShowTagDropdown(false);
                                    }}
                                    className="flex items-center gap-1.5 flex-1 text-left"
                                  >
                                    <span
                                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-semibold shadow-2xs ${tagStyle.bg}`}
                                    >
                                      {tagStyle.emoji && <span>{tagStyle.emoji}</span>}
                                      <span>{tagStyle.label}</span>
                                    </span>
                                  </button>
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setCustomizingTag(tag);
                                        setShowTagDropdown(false);
                                      }}
                                      className="p-1 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 rounded hover:bg-stone-200/60 dark:hover:bg-stone-700 transition-colors"
                                      title={`Customize ${tag} color & emoji`}
                                    >
                                      <Palette className="w-3 h-3" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        handleToggleTag(tag);
                                        setShowTagDropdown(false);
                                      }}
                                      className="text-[10px] text-stone-700 dark:text-stone-300 font-bold hover:text-stone-950 dark:hover:text-white px-1.5 py-0.5 rounded hover:bg-stone-200 dark:hover:bg-stone-700 transition-colors"
                                    >
                                      + Assign
                                    </button>
                                  </div>
                                </div>
                              );
                            })
                        )}
                      </div>

                      {/* Custom tag with full emoji & color customizer */}
                      <div className="pt-2 border-t border-stone-100 dark:border-stone-800 space-y-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setIsCreatingNewTagWithCustomizer(true);
                            setShowTagDropdown(false);
                          }}
                          className="w-full py-1.5 px-2 bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 dark:hover:bg-stone-700 text-stone-800 dark:text-stone-200 text-[11px] font-semibold rounded-lg flex items-center justify-center gap-1.5 transition-colors border border-stone-200 dark:border-stone-700"
                        >
                          <Palette className="w-3.5 h-3.5 text-stone-600 dark:text-stone-400" />
                          <span>Custom Tag with Emoji & Color...</span>
                        </button>

                        <div className="flex items-center gap-1">
                          <input
                            aria-label="Quick tag name"
                            type="text"
                            placeholder="Quick tag name..."
                            value={newTagInput}
                            onChange={(e) => setNewTagInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAddCustomTag();
                                setShowTagDropdown(false);
                              }
                            }}
                            className="text-xs px-2 py-1 rounded-md bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 flex-1 focus:bg-white dark:focus:bg-stone-900 focus:outline-hidden text-stone-800 dark:text-stone-200 placeholder-stone-400 dark:placeholder-stone-500"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              handleAddCustomTag();
                              setShowTagDropdown(false);
                            }}
                            className="px-2 py-1 bg-stone-900 dark:bg-stone-100 hover:bg-stone-800 dark:hover:bg-white text-white dark:text-stone-900 rounded-md text-xs font-medium"
                          >
                            Add
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Definition of Ready Checklist (Vetting before moving to Ready to Start) */}
          <div className="space-y-2.5 p-4 rounded-xl bg-stone-50 dark:bg-stone-800/40 border border-stone-200 dark:border-stone-700/80">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <BookmarkCheck className="w-4 h-4 text-stone-700 dark:text-stone-300" />
                <span className="text-xs font-bold uppercase tracking-wider text-stone-800 dark:text-stone-200">
                  Definition of Ready (Vetting Gate)
                </span>
              </div>
              <span className="text-xs font-semibold text-stone-600 dark:text-stone-400">
                {completedReady}/{definitionOfReady.length} Vetted
              </span>
            </div>
            <p className="text-[11px] text-stone-500 dark:text-stone-400">
              Scoping requirement before a card can be promoted into the "Ready to Start" priority queue.
            </p>

            <div className="space-y-1.5">
              {definitionOfReady.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 p-1.5 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800/60 text-xs group transition-colors"
                >
                  <label className="flex items-center gap-2 cursor-pointer flex-1">
                    <input
                      type="checkbox"
                      checked={item.completed}
                      onChange={() => handleToggleReadyItem(item.id)}
                      className="w-4 h-4 rounded text-stone-900 dark:text-stone-100 focus:ring-stone-400 dark:focus:ring-stone-600 dark:bg-stone-800 dark:border-stone-600"
                    />
                    <span
                      className={`text-stone-800 dark:text-stone-200 ${
                        item.completed ? 'line-through text-stone-400 dark:text-stone-500' : 'font-medium'
                      }`}
                    >
                      {item.text}
                    </span>
                  </label>
                  <button
                    aria-label="Remove"
                    onClick={() => handleDeleteReadyItem(item.id)}
                    className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 text-stone-400 dark:text-stone-500 hover:text-rose-600 dark:hover:text-rose-400 transition-opacity p-1"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>

            {/* Add Ready Item */}
            <div className="flex items-center gap-2 pt-1">
              <input
                aria-label="Add a Definition of Ready check"
                type="text"
                placeholder="Add vetting criteria (e.g., Assets gathered, budget signed)..."
                value={newReadyText}
                onChange={(e) => setNewReadyText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddReadyItem();
                  }
                }}
                className="text-xs flex-1 px-3 py-1.5 bg-white dark:bg-stone-800 border border-stone-300 dark:border-stone-700 rounded-lg text-stone-800 dark:text-stone-200 placeholder-stone-400 dark:placeholder-stone-500 focus:outline-hidden focus:ring-1 focus:ring-stone-400 dark:focus:ring-stone-600"
              />
              <button
                type="button"
                onClick={handleAddReadyItem}
                className="px-3 py-1.5 text-xs font-medium bg-stone-200 dark:bg-stone-700 hover:bg-stone-300 dark:hover:bg-stone-600 rounded-lg text-stone-800 dark:text-stone-200 transition-colors"
              >
                Add
              </button>
            </div>
          </div>

          {/* Subtasks Progress Section */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <CheckSquare className="w-4 h-4 text-stone-700 dark:text-stone-300" />
                <span className="text-xs font-bold uppercase tracking-wider text-stone-800 dark:text-stone-200">
                  Subtask Progress
                </span>
              </div>
              <span className="text-xs font-semibold text-stone-600 dark:text-stone-400">
                {completedSubtasks}/{subtasks.length} ({subtaskPercent}%)
              </span>
            </div>

            {/* Visual Progress Bar */}
            <div className="w-full h-2 bg-stone-100 dark:bg-stone-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-emerald-500 transition-[width] duration-300 rounded-full"
                style={{ width: `${subtaskPercent}%` }}
              />
            </div>

            <div className="space-y-2">
              {subtasks.map((st, idx) => {
                const isEditing = editingSubtaskId === st.id;
                const isDraggingOver = dragOverSubtaskIdx === idx;
                const isBeingDragged = draggedSubtaskIdx === idx;
                const hasSteps = !!(st.steps && st.steps.length > 0);
                const isCollapsed = !!collapsedSubtasks[st.id];
                const completedStepsCount = st.steps?.filter((s) => s.completed).length || 0;
                const isAddingStepHere = addingStepToSubtaskId === st.id;

                return (
                  <div key={st.id} className="space-y-1">
                    {/* Main Subtask Row */}
                    <div
                      draggable={!isEditing}
                      onDragStart={(e) => handleSubtaskDragStart(e, idx)}
                      onDragOver={(e) => handleSubtaskDragOver(e, idx)}
                      onDrop={(e) => handleSubtaskDrop(e, idx)}
                      className={`flex items-center justify-between gap-2 p-1.5 rounded-lg text-xs group transition ${
                        isBeingDragged
                          ? 'opacity-40 bg-stone-100 dark:bg-stone-800 border border-dashed border-stone-300 dark:border-stone-700'
                          : isDraggingOver
                          ? 'bg-amber-50/80 dark:bg-amber-950/40 border-b-2 border-stone-800 dark:border-stone-200'
                          : 'hover:bg-stone-50 dark:hover:bg-stone-800/50 border border-transparent'
                      }`}
                    >
                      {/* Drag Handle */}
                      {!isEditing && (
                        <div
                          className="cursor-grab active:cursor-grabbing text-stone-300 dark:text-stone-600 hover:text-stone-600 dark:hover:text-stone-300 transition-colors shrink-0"
                          title="Drag to reorder task"
                        >
                          <GripVertical className="w-3.5 h-3.5" />
                        </div>
                      )}

                      {/* Expand / Collapse Toggle if has steps */}
                      {hasSteps ? (
                        <button
                          type="button"
                          onClick={() => handleToggleCollapseSubtask(st.id)}
                          className="p-0.5 text-stone-400 dark:text-stone-500 hover:text-stone-700 dark:hover:text-stone-200 rounded transition-colors shrink-0"
                          title={isCollapsed ? 'Expand steps' : 'Collapse steps'}
                        >
                          {isCollapsed ? (
                            <ChevronRight className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>
                      ) : (
                        <div className="w-3.5 shrink-0" />
                      )}

                      {isEditing ? (
                        /* Inline Task Name Amendment */
                        <div className="flex items-center gap-1.5 flex-1 min-w-0">
                          <input
                            aria-label="Subtask"
                            type="text"
                            value={editingSubtaskText}
                            onChange={(e) => setEditingSubtaskText(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleSaveEditSubtask(st.id);
                              } else if (e.key === 'Escape') {
                                setEditingSubtaskId(null);
                              }
                            }}
                            className="text-xs px-2 py-1 rounded bg-white dark:bg-stone-800 border border-stone-300 dark:border-stone-700 flex-1 focus:outline-hidden focus:ring-1 focus:ring-stone-400 dark:focus:ring-stone-600 text-stone-900 dark:text-stone-100"
                            autoFocus
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveEditSubtask(st.id)}
                            className="p-1 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 rounded"
                            title="Save task name"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingSubtaskId(null)}
                            className="p-1 text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-700 rounded"
                            title="Cancel"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        /* Display Mode */
                        <>
                          <label className="flex items-center gap-2 cursor-pointer flex-1 min-w-0">
                            <input
                              type="checkbox"
                              checked={st.completed}
                              onChange={() => handleToggleSubtask(st.id)}
                              className="w-4 h-4 rounded text-stone-900 dark:text-stone-100 focus:ring-stone-400 dark:focus:ring-stone-600 dark:bg-stone-800 dark:border-stone-600 shrink-0"
                            />
                            <span
                              onDoubleClick={() => handleStartEditSubtask(st)}
                              className={`truncate ${
                                st.completed ? 'line-through text-stone-400 dark:text-stone-500' : 'text-stone-800 dark:text-stone-200 font-medium'
                              }`}
                              title="Double-click to edit task name"
                            >
                              {st.text}
                            </span>
                          </label>

                          {/* Steps badge if steps exist */}
                          {hasSteps && (
                            <button
                              type="button"
                              onClick={() => handleToggleCollapseSubtask(st.id)}
                              className="text-[10px] font-semibold text-stone-600 dark:text-stone-400 bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 dark:hover:bg-stone-700 px-1.5 py-0.5 rounded border border-stone-200 dark:border-stone-700 shrink-0 cursor-pointer transition-colors"
                              title={`${completedStepsCount} of ${st.steps!.length} steps completed`}
                            >
                              {completedStepsCount}/{st.steps!.length} steps
                            </button>
                          )}

                          <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity shrink-0">
                            {/* Add Step button */}
                            <button
                              type="button"
                              onClick={() => {
                                setAddingStepToSubtaskId(isAddingStepHere ? null : st.id);
                                setNewStepText('');
                              }}
                              className="text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 text-[11px] font-medium px-1.5 py-0.5 rounded hover:bg-stone-100 dark:hover:bg-stone-800 flex items-center gap-1 transition-colors"
                              title="Add sub-step to this task"
                            >
                              <CornerDownRight className="w-3 h-3 text-stone-400 dark:text-stone-500" />
                              <span>+ Step</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleStartEditSubtask(st)}
                              className="text-stone-400 dark:text-stone-500 hover:text-stone-700 dark:hover:text-stone-200 p-1 rounded hover:bg-stone-100 dark:hover:bg-stone-800"
                              title="Edit task name"
                            >
                              <Edit3 className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteSubtask(st.id)}
                              className="text-stone-400 dark:text-stone-500 hover:text-rose-600 dark:hover:text-rose-400 p-1 rounded hover:bg-rose-50 dark:hover:bg-rose-950/50"
                              title="Delete subtask"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </>
                      )}
                    </div>

                    {/* Nested Steps Section (Minimizes clutter with indentation & connector line) */}
                    {((hasSteps && !isCollapsed) || isAddingStepHere) && (
                      <div className="ml-8 pl-3 border-l-2 border-stone-200 dark:border-stone-700 space-y-1 my-1">
                        {hasSteps &&
                          !isCollapsed &&
                          st.steps!.map((step) => {
                            const isEditingStep = editingStepId === step.id;

                            return (
                              <div
                                key={step.id}
                                className="flex items-center justify-between gap-1.5 py-1 px-1.5 rounded hover:bg-stone-50 dark:hover:bg-stone-800/60 text-[11px] group/step transition-colors"
                              >
                                {isEditingStep ? (
                                  <div className="flex items-center gap-1 flex-1 min-w-0">
                                    <input
                                      aria-label="Step"
                                      type="text"
                                      value={editingStepText}
                                      onChange={(e) => setEditingStepText(e.target.value)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          e.preventDefault();
                                          handleSaveEditStep(st.id, step.id);
                                        } else if (e.key === 'Escape') {
                                          setEditingStepId(null);
                                        }
                                      }}
                                      className="text-xs px-2 py-0.5 rounded bg-white dark:bg-stone-800 border border-stone-300 dark:border-stone-700 flex-1 focus:outline-hidden focus:ring-1 focus:ring-stone-400 dark:focus:ring-stone-600 text-stone-900 dark:text-stone-100"
                                      autoFocus
                                    />
                                    <button
                                      aria-label="Save step"
                                      type="button"
                                      onClick={() => handleSaveEditStep(st.id, step.id)}
                                      className="p-1 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 rounded"
                                    >
                                      <Check className="w-3 h-3" />
                                    </button>
                                    <button
                                      aria-label="Cancel"
                                      type="button"
                                      onClick={() => setEditingStepId(null)}
                                      className="p-1 text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-700 rounded"
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  </div>
                                ) : (
                                  <>
                                    <label className="flex items-center gap-2 cursor-pointer flex-1 min-w-0">
                                      <input
                                        type="checkbox"
                                        checked={step.completed}
                                        onChange={() => handleToggleStep(st.id, step.id)}
                                        className="w-3.5 h-3.5 rounded text-stone-900 dark:text-stone-100 focus:ring-stone-400 dark:focus:ring-stone-600 dark:bg-stone-800 dark:border-stone-600 shrink-0"
                                      />
                                      <span
                                        onDoubleClick={() => handleStartEditStep(step)}
                                        className={`truncate ${
                                          step.completed
                                            ? 'line-through text-stone-400 dark:text-stone-500'
                                            : 'text-stone-700 dark:text-stone-300'
                                        }`}
                                        title="Double-click to edit step"
                                      >
                                        {step.text}
                                      </span>
                                    </label>

                                    <div className="opacity-0 group-hover/step:opacity-100 flex items-center gap-0.5 shrink-0 transition-opacity">
                                      <button
                                        type="button"
                                        onClick={() => handleStartEditStep(step)}
                                        className="p-0.5 text-stone-400 dark:text-stone-500 hover:text-stone-700 dark:hover:text-stone-200 rounded"
                                        title="Edit step"
                                      >
                                        <Edit3 className="w-2.5 h-2.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteStep(st.id, step.id)}
                                        className="p-0.5 text-stone-400 dark:text-stone-500 hover:text-rose-600 dark:hover:text-rose-400 rounded"
                                        title="Delete step"
                                      >
                                        <Trash2 className="w-2.5 h-2.5" />
                                      </button>
                                    </div>
                                  </>
                                )}
                              </div>
                            );
                          })}

                        {/* Inline Step Add Input */}
                        {isAddingStepHere ? (
                          <div className="flex items-center gap-1.5 pt-1">
                            <input
                              aria-label={`Add step to "${st.text}"`}
                              type="text"
                              placeholder={`Add step to "${st.text}"...`}
                              value={newStepText}
                              onChange={(e) => setNewStepText(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleAddStepToSubtask(st.id, newStepText);
                                } else if (e.key === 'Escape') {
                                  setAddingStepToSubtaskId(null);
                                }
                              }}
                              className="text-xs px-2.5 py-1 bg-white dark:bg-stone-800 border border-stone-300 dark:border-stone-700 rounded-md flex-1 focus:outline-hidden focus:ring-1 focus:ring-stone-400 dark:focus:ring-stone-600 text-stone-800 dark:text-stone-200 placeholder-stone-400 dark:placeholder-stone-500"
                              autoFocus
                            />
                            <button
                              type="button"
                              onClick={() => handleAddStepToSubtask(st.id, newStepText)}
                              className="px-2.5 py-1 text-xs font-medium bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 rounded-md hover:bg-stone-800 dark:hover:bg-white transition-colors"
                            >
                              Add
                            </button>
                            <button
                              aria-label="Cancel"
                              type="button"
                              onClick={() => setAddingStepToSubtaskId(null)}
                              className="p-1 text-stone-400 hover:text-stone-600 dark:hover:text-stone-200 rounded"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : null}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Add Subtask */}
            <div className="flex items-center gap-2 pt-1">
              <input
                aria-label="Add subtask"
                type="text"
                placeholder="Add actionable subtask..."
                value={newSubtaskText}
                onChange={(e) => setNewSubtaskText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddSubtask();
                  }
                }}
                className="text-xs flex-1 px-3 py-1.5 bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-lg text-stone-800 dark:text-stone-200 placeholder-stone-400 dark:placeholder-stone-500 focus:outline-hidden focus:ring-1 focus:ring-stone-400 dark:focus:ring-stone-600 focus:bg-white dark:focus:bg-stone-900"
              />
              <button
                type="button"
                onClick={handleAddSubtask}
                className="px-3 py-1.5 text-xs font-medium bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 hover:bg-stone-800 dark:hover:bg-white rounded-lg transition-colors"
              >
                Add
              </button>
            </div>
          </div>

          {/* Reference Links Attachments with Drag & Drop */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Paperclip className="w-4 h-4 text-stone-700 dark:text-stone-300" />
                <span className="text-xs font-bold uppercase tracking-wider text-stone-800 dark:text-stone-200">
                  Reference Links & Attachments
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowAddLinkForm(!showAddLinkForm)}
                className="text-xs text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 font-medium flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Link</span>
              </button>
            </div>

            {/* Drag and Drop Zone for External Links or Files */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingOverLinkDropzone(true);
              }}
              onDragLeave={() => setIsDraggingOverLinkDropzone(false)}
              onDrop={handleDropLinkOrFile}
              className={`border-2 border-dashed rounded-xl p-3 text-center transition ${
                isDraggingOverLinkDropzone
                  ? 'border-stone-900 dark:border-stone-100 bg-stone-100/90 dark:bg-stone-800 text-stone-950 dark:text-white scale-[1.005]'
                  : 'border-stone-200 dark:border-stone-700 hover:border-stone-300 dark:hover:border-stone-600 bg-stone-50/50 dark:bg-stone-800/30 text-stone-500 dark:text-stone-400'
              }`}
            >
              <div className="flex items-center justify-center gap-2 text-xs">
                <ArrowDownToLine className="w-3.5 h-3.5 text-stone-600 dark:text-stone-400" />
                <span>
                  <strong>Drag & drop</strong> links, pictures (or their addresses) and files up to 1 MB here to attach
                </span>
              </div>
            </div>
            {dropNote && (
              <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">
                {dropNote}
              </p>
            )}

            {/* Pictures: shown as pictures (by address, or dropped in). */}
            {referenceLinks.some(isPicture) && (
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                {referenceLinks.filter(isPicture).map((link) => (
                  <div key={link.id} className="group relative aspect-[4/3] rounded-lg overflow-hidden border border-stone-200 dark:border-stone-700 bg-stone-100 dark:bg-stone-800">
                    <button type="button" onClick={() => openCardAttachment(link)} className="w-full h-full" title={`Open “${link.title}”`}>
                      {brokenPictures.has(link.id) ? (
                        <span className="w-full h-full flex flex-col items-center justify-center gap-1 px-2 text-[10px] text-stone-500 dark:text-stone-400">
                          <ImageOff className="w-4 h-4" />
                          Couldn’t load this picture
                        </span>
                      ) : (
                        <img
                          src={link.url}
                          alt={link.title}
                          referrerPolicy="no-referrer"
                          loading="lazy"
                          className="w-full h-full object-cover"
                          onError={() => setBrokenPictures((prev) => new Set(prev).add(link.id))}
                        />
                      )}
                    </button>
                    <span className="absolute inset-x-0 bottom-0 px-1.5 py-1 text-[10px] font-medium text-white bg-gradient-to-t from-black/70 to-transparent truncate pointer-events-none">
                      {link.title}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDeleteLink(link.id)}
                      title="Remove this picture"
                      aria-label={`Remove “${link.title}”`}
                      className="absolute top-1 right-1 p-1 rounded-md bg-black/50 text-white opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity hover:bg-rose-700/80"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Reorderable Link list with Drag & Drop handles */}
            <div className="space-y-1.5">
              {referenceLinks.length === 0 ? (
                <p className="text-xs text-stone-400 dark:text-stone-500 italic py-1">No external references attached yet.</p>
              ) : (
                referenceLinks.map((link, idx) => {
                  if (isPicture(link)) return null;
                  const isDraggingThis = draggedLinkIdx === idx;
                  const isDropTarget = dragOverLinkIdx === idx;

                  return (
                    <div
                      key={link.id}
                      draggable
                      onDragStart={(e) => handleLinkDragStart(e, idx)}
                      onDragOver={(e) => handleLinkDragOver(e, idx)}
                      onDrop={(e) => handleLinkDrop(e, idx)}
                      onDragEnd={() => {
                        setDraggedLinkIdx(null);
                        setDragOverLinkIdx(null);
                      }}
                      className={`flex items-center justify-between gap-3 p-2 rounded-lg border text-xs transition ${
                        isDraggingThis
                          ? 'opacity-40 border-stone-400 bg-stone-100 dark:bg-stone-800'
                          : isDropTarget
                          ? 'border-stone-900 dark:border-stone-100 ring-1 ring-stone-900 dark:ring-stone-100 bg-stone-100/80 dark:bg-stone-800 shadow-xs'
                          : 'border-stone-200 dark:border-stone-700 bg-stone-50/50 dark:bg-stone-800/50 hover:bg-stone-50 dark:hover:bg-stone-800'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="cursor-grab active:cursor-grabbing text-stone-400 dark:text-stone-500 hover:text-stone-700 dark:hover:text-stone-300 p-0.5"
                          title="Drag to reorder"
                        >
                          <GripVertical className="w-3.5 h-3.5" />
                        </span>
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase bg-stone-200 dark:bg-stone-700 text-stone-700 dark:text-stone-300 shrink-0">
                          {link.type}
                        </span>
                        <a
                          href={link.url}
                          target="_blank"
                          rel="noreferrer"
                          // A file kept in the board can't be opened from a link: open it safely, or download it.
                          onClick={(e) => {
                            if (!link.url.startsWith('data:')) return;
                            e.preventDefault();
                            openCardAttachment(link);
                          }}
                          className="font-medium text-stone-900 dark:text-stone-100 hover:underline flex items-center gap-1 truncate"
                        >
                          <span>{link.title}</span>
                          <ExternalLink className="w-3 h-3 text-stone-400 dark:text-stone-500 shrink-0" />
                        </a>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteLink(link.id)}
                        className="text-stone-400 dark:text-stone-500 hover:text-rose-600 dark:hover:text-rose-400 p-1 transition-colors shrink-0"
                        title="Delete reference link"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            {/* Add Link Sub-form */}
            {showAddLinkForm && (
              <div className="p-3 bg-stone-50 dark:bg-stone-800/70 rounded-xl border border-stone-200 dark:border-stone-700 space-y-2.5 animate-fadeIn">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    aria-label="Link title (optional)"
                    type="text"
                    placeholder="Title (optional)"
                    value={newLinkTitle}
                    onChange={(e) => setNewLinkTitle(e.target.value)}
                    className="text-xs px-2.5 py-1.5 bg-white dark:bg-stone-900 border border-stone-300 dark:border-stone-700 rounded-lg text-stone-800 dark:text-stone-200 placeholder-stone-400 dark:placeholder-stone-500"
                  />
                  <input
                    aria-label="Link address"
                    type="text"
                    placeholder="URL (https://...)"
                    value={newLinkUrl}
                    onChange={(e) => {
                      setNewLinkUrl(e.target.value);
                      if (looksLikeImageUrl(e.target.value)) setNewLinkType('image');
                    }}
                    className="text-xs px-2.5 py-1.5 bg-white dark:bg-stone-900 border border-stone-300 dark:border-stone-700 rounded-lg text-stone-800 dark:text-stone-200 placeholder-stone-400 dark:placeholder-stone-500"
                  />
                  <select
                    aria-label="Link type"
                    value={newLinkType}
                    onChange={(e) => setNewLinkType(e.target.value as ReferenceLink['type'])}
                    className="text-xs px-2.5 py-1.5 bg-white dark:bg-stone-900 border border-stone-300 dark:border-stone-700 rounded-lg text-stone-800 dark:text-stone-200"
                  >
                    <option value="image">Picture (its address)</option>
                    <option value="figma">Figma File</option>
                    <option value="doc">Google Doc / Notion</option>
                    <option value="moodboard">Moodboard (Are.na / Pinterest)</option>
                    <option value="github">GitHub Repo</option>
                    <option value="general">General Web Link</option>
                  </select>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddLinkForm(false)}
                    className="px-3 py-1 text-xs text-stone-600 dark:text-stone-400 hover:bg-stone-200 dark:hover:bg-stone-700 rounded-lg"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleAddLink}
                    className="px-3 py-1 text-xs bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 rounded-lg hover:bg-stone-800 dark:hover:bg-white"
                  >
                    Attach Link
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Project Notes (Internal context & rich text) */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5">
              <FileText className="w-4 h-4 text-stone-700 dark:text-stone-300" />
              <label className="text-xs font-bold uppercase tracking-wider text-stone-800 dark:text-stone-200">
                Internal Project Context & Notes
              </label>
            </div>
            <textarea
              aria-label="Internal Project Context & Notes"
              rows={4}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Add project scope, execution reminders, partner notes, or constraints..."
              className="w-full text-xs sm:text-sm p-3 rounded-xl bg-stone-50 dark:bg-stone-800/60 border border-stone-200 dark:border-stone-700 text-stone-800 dark:text-stone-200 placeholder-stone-400 dark:placeholder-stone-500 focus:bg-white dark:focus:bg-stone-900 focus:outline-hidden focus:ring-1 focus:ring-stone-400 dark:focus:ring-stone-600 font-mono leading-relaxed"
            />
          </div>

          {/* Comments and Activity Section */}
          <CardCommentsSection
            cardId={card.id}
            comments={comments}
            activities={activities}
            currentPartner={currentPartner}
            partners={partners}
            onAddComment={handleAddComment}
            onEditComment={handleEditComment}
            onDeleteComment={handleDeleteComment}
            onToggleReaction={handleToggleReaction}
          />
        </div>

        {/* Modal Footer Controls */}
        <div className="p-4 sm:p-5 border-t border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-900 flex items-center justify-between gap-3">
          {isConfirmingArchive ? (
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-rose-700 dark:text-rose-400">Archive this project?</span>
              <button
                type="button"
                onClick={() => {
                  onDelete(card.id);
                  onClose();
                }}
                className="px-3 py-1.5 text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white rounded-lg transition-colors flex items-center gap-1 shadow-2xs"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Yes, Archive</span>
              </button>
              <button
                type="button"
                onClick={() => setIsConfirmingArchive(false)}
                className="px-2.5 py-1.5 text-xs text-stone-600 dark:text-stone-400 hover:bg-stone-200 dark:hover:bg-stone-800 rounded-lg transition-colors"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setIsConfirmingArchive(true)}
              className="px-3 py-1.5 text-xs text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg border border-transparent hover:border-rose-200 dark:hover:border-rose-800 transition-colors flex items-center gap-1"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Archive Card</span>
            </button>
          )}

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleCloseModal}
              className="px-4 py-2 text-xs font-medium text-stone-600 dark:text-stone-400 hover:bg-stone-200/70 dark:hover:bg-stone-800 rounded-xl transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSaveAndClose}
              className="px-5 py-2 text-xs font-semibold bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 hover:bg-stone-800 dark:hover:bg-white rounded-xl shadow-xs transition-colors"
            >
              Save Changes
            </button>
          </div>
        </div>
      </div>

      {/* Tag Customizer Modal for Emojis & Colors */}
      {(!!customizingTag || isCreatingNewTagWithCustomizer) && (
        <TagCustomizerModal
          isOpen={!!customizingTag || isCreatingNewTagWithCustomizer}
          tag={customizingTag || ''}
          isNew={isCreatingNewTagWithCustomizer}
          currentEmoji={customizingTag ? getTagColor(customizingTag, tagStyles).emoji : undefined}
          currentColorKey={customizingTag ? getTagColor(customizingTag, tagStyles).colorKey : undefined}
          onSave={handleSaveTagCustomization}
          onClose={() => {
            setCustomizingTag(null);
            setIsCreatingNewTagWithCustomizer(false);
          }}
        />
      )}
    </div>
  );
};
