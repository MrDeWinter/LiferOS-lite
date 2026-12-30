// From the original Intuitive Kanban by Bonsu-tech (github.com/Bonsu-tech/Intuitive-Kanban),
// adapted for LiferOS.
import React, { useState } from 'react';
import { BookmarkCheck, AlertCircle, CheckCircle2, ShieldAlert } from 'lucide-react';
import { KanbanCard, ReadyChecklistItem } from '../../types/kanban';
import { useEscapeToClose } from '../../lib/escape';

interface ReadyCheckPromptModalProps {
  card: KanbanCard | null;
  isOpen: boolean;
  onClose: () => void;
  onConfirmMove: (completedItems: ReadyChecklistItem[]) => void;
  userRole: 'admin' | 'editor';
}

export const ReadyCheckPromptModal: React.FC<ReadyCheckPromptModalProps> = ({
  card,
  isOpen,
  onClose,
  onConfirmMove,
  userRole,
}) => {
  const [items, setItems] = useState<ReadyChecklistItem[]>(card?.definitionOfReady || []);

  React.useEffect(() => {
    if (card?.definitionOfReady) {
      setItems(card.definitionOfReady);
    }
  }, [card?.id, card?.definitionOfReady]);

  useEscapeToClose(onClose, isOpen && !!card);

  if (!isOpen || !card) return null;

  const handleToggleItem = (id: string) => {
    setItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, completed: !item.completed } : item))
    );
  };

  const allComplete = items.length > 0 && items.every((i) => i.completed);
  const uncompletedCount = items.filter((i) => !i.completed).length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-xs">
      <div role="dialog" aria-modal="true" aria-labelledby="ready-check-title" className="relative w-full max-w-lg bg-white dark:bg-stone-900 rounded-2xl shadow-2xl border border-stone-200 dark:border-stone-800 overflow-hidden animate-fadeIn text-stone-900 dark:text-stone-100">
        {/* Header */}
        <div className="p-5 border-b border-stone-200 dark:border-stone-800 bg-amber-50/70 dark:bg-amber-950/30 flex items-start gap-3">
          <div className="p-2 rounded-xl bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-300 shrink-0">
            <BookmarkCheck className="w-5 h-5" />
          </div>
          <div>
            <h2 id="ready-check-title" className="text-base font-bold text-stone-900 dark:text-stone-100">
              Definition of Ready Vetting Check
            </h2>
            <p className="text-xs text-stone-600 dark:text-stone-400 mt-0.5">
              Before queuing <strong className="text-stone-900 dark:text-stone-200">"{card.title}"</strong> into the
              priority lane, ensure the scoping checklist is fully satisfied.
            </p>
          </div>
        </div>

        {/* Checklist */}
        <div className="p-5 space-y-3">
          <div className="flex items-center justify-between text-xs font-semibold text-stone-500 dark:text-stone-400 uppercase tracking-wider">
            <span>Scoping Criteria</span>
            <span>
              {items.filter((i) => i.completed).length}/{items.length} Checked
            </span>
          </div>

          <div className="space-y-2">
            {items.map((item) => (
              <label
                key={item.id}
                className={`flex items-start gap-3 p-3 rounded-xl border text-xs cursor-pointer transition-colors ${
                  item.completed
                    ? 'bg-emerald-50/50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-950 dark:text-emerald-200 font-medium'
                    : 'bg-stone-50 dark:bg-stone-800 border-stone-200 dark:border-stone-700 text-stone-800 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-700/70'
                }`}
              >
                <input
                  type="checkbox"
                  checked={item.completed}
                  onChange={() => handleToggleItem(item.id)}
                  className="w-4 h-4 rounded text-stone-900 dark:text-stone-100 focus:ring-stone-400 mt-0.5"
                />
                <span className="leading-snug">{item.text}</span>
              </label>
            ))}
          </div>

          {!allComplete && (
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold">{uncompletedCount} items unvetted.</span>
                <p className="text-[11px] text-amber-800 dark:text-amber-300 mt-0.5">
                  Projects should not enter "Ready to Start" with ambiguous scope to prevent team
                  choice paralysis.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-800/40 flex items-center justify-between gap-2">
          <button
            onClick={onClose}
            className="px-3.5 py-1.5 text-xs font-medium text-stone-600 dark:text-stone-400 hover:bg-stone-200 dark:hover:bg-stone-800 rounded-lg transition-colors"
          >
            Keep in Planning
          </button>

          <div className="flex items-center gap-2">
            {!allComplete && userRole === 'admin' && (
              <button
                onClick={() => onConfirmMove(items)}
                className="px-3 py-1.5 text-xs font-medium text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50 rounded-lg border border-amber-300 dark:border-amber-700 transition-colors flex items-center gap-1"
                title="Admin privilege to advance without full checklist"
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                <span>Admin Override</span>
              </button>
            )}

            <button
              onClick={() => onConfirmMove(items)}
              disabled={!allComplete && userRole !== 'admin'}
              className={`px-4 py-1.5 text-xs font-semibold rounded-xl transition shadow-xs ${
                allComplete || userRole === 'admin'
                  ? 'bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 hover:bg-stone-800 dark:hover:bg-white'
                  : 'bg-stone-200 dark:bg-stone-800 text-stone-400 dark:text-stone-600 cursor-not-allowed'
              }`}
            >
              Promote to Ready to Start
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
