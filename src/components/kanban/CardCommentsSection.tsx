// From the original Intuitive Kanban by Bonsu-tech (github.com/Bonsu-tech/Intuitive-Kanban),
// adapted for LiferOS.
import React, { useState, useRef, useEffect } from 'react';
import {
  MessageSquare,
  SmilePlus,
  Send,
  Trash2,
  Edit3,
  Check,
  X,
  History,
  Clock,
  Sparkles,
  Smile,
} from 'lucide-react';
import { ActivityEvent, CardComment, CommentReaction, Partner } from '../../types/kanban';
import { dateLocale } from '../../lib/region';

interface CardCommentsSectionProps {
  cardId: string;
  comments?: CardComment[];
  activities?: ActivityEvent[];
  currentPartner: Partner;
  partners: Partner[];
  onAddComment: (text: string) => void;
  onEditComment: (commentId: string, newText: string) => void;
  onDeleteComment: (commentId: string) => void;
  onToggleReaction: (commentId: string, emoji: string) => void;
}

const QUICK_REACTIONS = [
  { emoji: '👍', label: 'Thumbs Up' },
  { emoji: '👀', label: 'Looking / Checking' },
  { emoji: '❤️', label: 'Love' },
  { emoji: '🎉', label: 'Celebrate' },
  { emoji: '🔥', label: 'Fire' },
  { emoji: '🚀', label: 'Rocket' },
  { emoji: '💡', label: 'Idea' },
  { emoji: '👏', label: 'Applause' },
];

export const CardCommentsSection: React.FC<CardCommentsSectionProps> = ({
  cardId,
  comments = [],
  activities = [],
  currentPartner,
  partners,
  onAddComment,
  onEditComment,
  onDeleteComment,
  onToggleReaction,
}) => {
  const [newCommentText, setNewCommentText] = useState('');
  const [isInputFocused, setIsInputFocused] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [activePickerCommentId, setActivePickerCommentId] = useState<string | null>(null);
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const pickerRef = useRef<HTMLDivElement | null>(null);

  // Close reaction picker on click outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(event.target as Node)) {
        setActivePickerCommentId(null);
      }
    };
    if (activePickerCommentId) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [activePickerCommentId]);

  const handlePostComment = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = newCommentText.trim();
    if (!trimmed) return;
    onAddComment(trimmed);
    setNewCommentText('');
    setIsInputFocused(false);
  };

  const handleStartEdit = (comment: CardComment) => {
    setEditingCommentId(comment.id);
    setEditingText(comment.text);
    setActivePickerCommentId(null);
  };

  const handleSaveEdit = (commentId: string) => {
    const trimmed = editingText.trim();
    if (trimmed) {
      onEditComment(commentId, trimmed);
    }
    setEditingCommentId(null);
    setEditingText('');
  };

  const handleCancelEdit = () => {
    setEditingCommentId(null);
    setEditingText('');
  };

  const getPartnerColorBg = (color?: string) => {
    switch (color) {
      case 'emerald':
        return 'bg-emerald-600 text-white';
      case 'indigo':
        return 'bg-indigo-600 text-white';
      case 'amber':
        return 'bg-amber-600 text-white';
      case 'rose':
        return 'bg-rose-600 text-white';
      case 'purple':
        return 'bg-purple-600 text-white';
      case 'cyan':
        return 'bg-cyan-600 text-white';
      default:
        return 'bg-stone-800 text-white dark:bg-stone-100 dark:text-stone-900';
    }
  };

  const formatRelativeTime = (isoString: string) => {
    try {
      const now = new Date();
      const past = new Date(isoString);
      const diffMs = now.getTime() - past.getTime();
      const diffSecs = Math.floor(diffMs / 1000);
      const diffMins = Math.floor(diffSecs / 60);
      const diffHours = Math.floor(diffMins / 60);
      const diffDays = Math.floor(diffHours / 24);

      if (diffSecs < 45) return 'just now';
      if (diffMins < 60) return `${diffMins}m ago`;
      if (diffHours < 24) return `${diffHours}h ago`;
      if (diffDays === 1) return 'yesterday';
      if (diffDays < 7) return `${diffDays}d ago`;

      return past.toLocaleDateString(dateLocale(), {
        month: 'short',
        day: 'numeric',
      });
    } catch {
      return 'recently';
    }
  };

  const formatFullDateTime = (isoString: string) => {
    try {
      const d = new Date(isoString);
      return d.toLocaleString(dateLocale(), {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      });
    } catch {
      return '';
    }
  };

  // Filter activities for this specific card
  const cardActivities = activities.filter((act) => act.cardId === cardId);

  return (
    <div className="space-y-4 pt-2 border-t border-stone-200 dark:border-stone-800">
      {/* Header with Title and "Show details" toggle */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-stone-700 dark:text-stone-300" />
          <h3 className="text-xs font-bold uppercase tracking-wider text-stone-800 dark:text-stone-200 flex items-center gap-1.5">
            <span>Comments and activity</span>
            {comments.length > 0 && (
              <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-stone-200 dark:bg-stone-800 text-stone-700 dark:text-stone-300 font-semibold">
                {comments.length}
              </span>
            )}
          </h3>
        </div>

        <button
          type="button"
          onClick={() => setShowDetails(!showDetails)}
          className="text-xs px-2.5 py-1 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 hover:bg-stone-50 dark:hover:bg-stone-700/80 text-stone-700 dark:text-stone-300 font-medium transition-colors flex items-center gap-1 shadow-2xs"
        >
          <History className="w-3 h-3 text-stone-400 dark:text-stone-400" />
          <span>{showDetails ? 'Hide details' : 'Show details'}</span>
        </button>
      </div>

      {/* New Comment Input Box */}
      <div className="flex items-start gap-3">
        <div
          className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold shrink-0 shadow-2xs ${getPartnerColorBg(
            currentPartner.color
          )}`}
          title={`Posting as ${currentPartner.name}`}
        >
          {currentPartner.avatar}
        </div>

        <div className="flex-1 min-w-0">
          <div
            className={`rounded-xl border transition ${
              isInputFocused || newCommentText.length > 0
                ? 'border-stone-400 dark:border-stone-600 bg-white dark:bg-stone-800 shadow-sm ring-2 ring-stone-900/10 dark:ring-stone-100/10'
                : 'border-stone-200 dark:border-stone-700/80 bg-stone-50 dark:bg-stone-800/60 hover:border-stone-300 dark:hover:border-stone-600'
            }`}
          >
            <textarea
              aria-label="Write a comment"
              ref={textareaRef}
              rows={isInputFocused || newCommentText.length > 0 ? 3 : 1}
              value={newCommentText}
              onChange={(e) => setNewCommentText(e.target.value)}
              onFocus={() => setIsInputFocused(true)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  handlePostComment();
                }
              }}
              placeholder="Write a comment... (Ctrl+Enter to send)"
              className="w-full text-xs sm:text-sm p-3 bg-transparent text-stone-900 dark:text-stone-100 placeholder-stone-400 dark:placeholder-stone-500 focus:outline-hidden resize-none leading-relaxed"
            />

            {(isInputFocused || newCommentText.length > 0) && (
              <div className="flex items-center justify-between p-2.5 pt-0 border-t border-stone-100 dark:border-stone-700/60 bg-stone-50/50 dark:bg-stone-800/40 rounded-b-xl">
                <span className="text-[11px] text-stone-400 dark:text-stone-500">
                  Ctrl+Enter or Cmd+Enter to post
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setNewCommentText('');
                      setIsInputFocused(false);
                    }}
                    className="px-3 py-1.5 text-xs text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200 rounded-lg hover:bg-stone-200/60 dark:hover:bg-stone-700 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={!newCommentText.trim()}
                    onClick={() => handlePostComment()}
                    className="px-4 py-1.5 text-xs font-semibold bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 hover:bg-stone-800 dark:hover:bg-white rounded-lg disabled:opacity-40 disabled:cursor-not-allowed shadow-2xs transition-colors flex items-center gap-1.5"
                  >
                    <Send className="w-3 h-3" />
                    <span>Save</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Activity Details Stream (When toggled on) */}
      {showDetails && (
        <div className="p-3 bg-stone-100/70 dark:bg-stone-800/40 rounded-xl border border-stone-200 dark:border-stone-800 space-y-2 animate-fadeIn">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-700 dark:text-stone-300">
            <History className="w-3.5 h-3.5 text-stone-500" />
            <span>Card History & Activity</span>
          </div>
          {cardActivities.length === 0 ? (
            <p className="text-[11px] text-stone-400 dark:text-stone-500 italic pl-5">
              No previous column transitions logged for this card.
            </p>
          ) : (
            <div className="space-y-1.5 pl-2 border-l-2 border-stone-200 dark:border-stone-700">
              {cardActivities.map((act) => (
                <div key={act.id} className="text-[11px] text-stone-600 dark:text-stone-400 pl-2">
                  <span className="font-semibold text-stone-800 dark:text-stone-200">
                    {act.partnerName}
                  </span>{' '}
                  <span>{act.action}ed card</span>{' '}
                  {act.fromColumn && act.toColumn && (
                    <span>
                      from <span className="font-medium">{act.fromColumn}</span> to{' '}
                      <span className="font-medium">{act.toColumn}</span>
                    </span>
                  )}{' '}
                  <span className="text-stone-400 dark:text-stone-500">
                    • {formatRelativeTime(act.timestamp)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Comments List */}
      <div className="space-y-4 pt-1">
        {comments.length === 0 ? (
          <div className="text-center py-6 text-stone-400 dark:text-stone-500 text-xs">
            <p>No comments yet. Start the conversation!</p>
          </div>
        ) : (
          comments.map((comment) => {
            const authorPartner = partners.find((p) => p.id === comment.authorId);
            const isEditing = editingCommentId === comment.id;
            const isConfirmingDelete = confirmDeleteId === comment.id;
            const isAuthor = comment.authorId === currentPartner.id;

            return (
              <div key={comment.id} className="flex items-start gap-3 group">
                {/* Author Avatar */}
                <div
                  className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold shrink-0 shadow-2xs ${getPartnerColorBg(
                    comment.authorColor || authorPartner?.color
                  )}`}
                  title={comment.authorName}
                >
                  {comment.authorAvatar || authorPartner?.avatar || comment.authorName.charAt(0)}
                </div>

                <div className="flex-1 min-w-0 space-y-1.5">
                  {/* Author Name and Timestamp */}
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold text-stone-900 dark:text-stone-100">
                      {comment.authorName}
                    </span>
                    <span
                      className="text-xs text-blue-600 dark:text-blue-400 hover:underline cursor-help"
                      title={formatFullDateTime(comment.createdAt)}
                    >
                      {formatRelativeTime(comment.createdAt)}
                    </span>
                    {comment.updatedAt && (
                      <span
                        className="text-[10px] text-stone-400 dark:text-stone-500 italic"
                        title={`Edited at ${formatFullDateTime(comment.updatedAt)}`}
                      >
                        (edited)
                      </span>
                    )}
                  </div>

                  {/* Comment Bubble or Edit Form */}
                  {isEditing ? (
                    <div className="p-3 bg-stone-50 dark:bg-stone-800 rounded-xl border border-stone-300 dark:border-stone-600 space-y-2">
                      <textarea
                        aria-label="Edit comment"
                        rows={2}
                        value={editingText}
                        onChange={(e) => setEditingText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                            e.preventDefault();
                            handleSaveEdit(comment.id);
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            handleCancelEdit();
                          }
                        }}
                        autoFocus
                        className="w-full text-xs sm:text-sm p-2 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 rounded-lg border border-stone-200 dark:border-stone-700 focus:outline-hidden focus:ring-2 focus:ring-stone-400 resize-none leading-relaxed"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={handleCancelEdit}
                          className="px-2.5 py-1 text-xs text-stone-600 dark:text-stone-400 hover:bg-stone-200 dark:hover:bg-stone-700 rounded-lg transition-colors"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={!editingText.trim()}
                          onClick={() => handleSaveEdit(comment.id)}
                          className="px-3 py-1 text-xs font-semibold bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 hover:bg-stone-800 rounded-lg transition-colors"
                        >
                          Save
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="p-3 bg-stone-100/90 dark:bg-stone-800/90 text-stone-800 dark:text-stone-200 rounded-xl border border-stone-200/70 dark:border-stone-700/70 text-xs sm:text-sm whitespace-pre-wrap leading-relaxed shadow-2xs break-words">
                      {comment.text}
                    </div>
                  )}

                  {/* Active Reactions Chips */}
                  {comment.reactions && comment.reactions.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {comment.reactions.map((react) => {
                        const hasReacted = react.partnerIds.includes(currentPartner.id);
                        const reactPartners = partners.filter((p) =>
                          react.partnerIds.includes(p.id)
                        );
                        const reactTooltip = `Reacted by ${reactPartners
                          .map((p) => (p.id === currentPartner.id ? 'You' : p.name))
                          .join(', ')}`;

                        return (
                          <button
                            key={react.emoji}
                            type="button"
                            onClick={() => onToggleReaction(comment.id, react.emoji)}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium border transition shadow-2xs ${
                              hasReacted
                                ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-300 dark:border-blue-700 text-blue-800 dark:text-blue-300'
                                : 'bg-stone-100 dark:bg-stone-800/80 border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:bg-stone-200 dark:hover:bg-stone-700'
                            }`}
                            title={reactTooltip}
                          >
                            <span>{react.emoji}</span>
                            <span className="text-[11px] font-bold">{react.partnerIds.length}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Action Bar: React Emoji Button + • Edit • Delete */}
                  {!isEditing && (
                    <div className="flex items-center gap-2 text-xs text-stone-500 dark:text-stone-400 pt-0.5 relative">
                      {/* Emoji Reaction Trigger Button */}
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => {
                            setActivePickerCommentId(
                              activePickerCommentId === comment.id ? null : comment.id
                            );
                          }}
                          className="p-1 rounded-md text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors flex items-center gap-1"
                          title="Add reaction"
                        >
                          <SmilePlus className="w-3.5 h-3.5" />
                        </button>

                        {/* Reaction Picker Popover */}
                        {activePickerCommentId === comment.id && (
                          <div
                            ref={pickerRef}
                            className="absolute left-0 bottom-full mb-1.5 z-30 p-1.5 bg-white dark:bg-stone-900 rounded-xl border border-stone-200 dark:border-stone-700 shadow-xl flex items-center gap-1 animate-fadeIn"
                          >
                            {QUICK_REACTIONS.map((item) => {
                              const hasReacted = comment.reactions?.some(
                                (r) => r.emoji === item.emoji && r.partnerIds.includes(currentPartner.id)
                              );
                              return (
                                <button
                                  key={item.emoji}
                                  type="button"
                                  onClick={() => {
                                    onToggleReaction(comment.id, item.emoji);
                                    setActivePickerCommentId(null);
                                  }}
                                  className={`p-1.5 text-base rounded-lg hover:scale-125 hover:bg-stone-100 dark:hover:bg-stone-800 transition ${
                                    hasReacted ? 'bg-blue-50 dark:bg-blue-950/60' : ''
                                  }`}
                                  title={item.label}
                                >
                                  {item.emoji}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      <span>•</span>

                      {/* Edit Button */}
                      <button
                        type="button"
                        onClick={() => handleStartEdit(comment)}
                        className="hover:text-stone-900 dark:hover:text-stone-200 hover:underline transition-colors font-medium text-stone-500 dark:text-stone-400"
                      >
                        Edit
                      </button>

                      <span>•</span>

                      {/* Delete Button */}
                      {isConfirmingDelete ? (
                        <div className="flex items-center gap-1.5 bg-rose-50 dark:bg-rose-950/60 px-2 py-0.5 rounded-lg border border-rose-200 dark:border-rose-800">
                          <span className="text-[11px] text-rose-700 dark:text-rose-300 font-semibold">
                            Delete?
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteComment(comment.id);
                              setConfirmDeleteId(null);
                            }}
                            className="text-[11px] font-bold text-rose-600 hover:underline"
                          >
                            Yes
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="text-[11px] text-stone-500 hover:underline"
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(comment.id)}
                          className="hover:text-rose-600 dark:hover:text-rose-400 hover:underline transition-colors font-medium text-stone-500 dark:text-stone-400"
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
