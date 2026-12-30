// From the original Intuitive Kanban by Bonsu-tech (github.com/Bonsu-tech/Intuitive-Kanban),
// adapted for LiferOS.
import React, { useState } from 'react';
import { X, Check, Smile, Palette, Sparkles } from 'lucide-react';
import { useEscapeToClose } from '../../lib/escape';
import {
  POPULAR_TAG_EMOJIS,
  TAG_PALETTES,
  getTagColor,
  parseTagString,
  TagColorTheme,
} from '../../data/kanbanConstants';

interface TagCustomizerModalProps {
  isOpen: boolean;
  tag: string; // The tag name being customized or empty if creating
  isNew?: boolean;
  currentEmoji?: string;
  currentColorKey?: string;
  onSave: (tagName: string, style: { emoji: string; colorKey: string }, oldTagName?: string) => void;
  onClose: () => void;
}

export const TagCustomizerModal: React.FC<TagCustomizerModalProps> = ({
  isOpen,
  tag,
  isNew = false,
  currentEmoji,
  currentColorKey,
  onSave,
  onClose,
}) => {
  const parsed = parseTagString(tag || '');
  const initialEmoji =
    currentEmoji || parsed.emoji || (tag ? getTagColor(tag).emoji : '🏷️');
  const initialColorKey =
    currentColorKey || (tag ? getTagColor(tag).colorKey : 'violet');

  const [tagName, setTagName] = useState(parsed.label || tag || '');
  const [selectedEmoji, setSelectedEmoji] = useState(initialEmoji);
  const [selectedColorKey, setSelectedColorKey] = useState(initialColorKey);
  const [customEmojiInput, setCustomEmojiInput] = useState('');

  React.useEffect(() => {
    const p = parseTagString(tag || '');
    setTagName(p.label || tag || '');
    setSelectedEmoji(currentEmoji || p.emoji || (tag ? getTagColor(tag).emoji : '🏷️'));
    setSelectedColorKey(currentColorKey || (tag ? getTagColor(tag).colorKey : 'violet'));
    setCustomEmojiInput('');
  }, [tag, currentEmoji, currentColorKey]);

  useEscapeToClose(onClose, isOpen);

  if (!isOpen) return null;

  const activePalette: TagColorTheme =
    TAG_PALETTES[selectedColorKey] || TAG_PALETTES.violet;

  const handleCustomEmojiChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setCustomEmojiInput(val);
    if (val.trim()) {
      // Pick the last emoji or character
      const chars = Array.from(val.trim());
      const char = chars[chars.length - 1];
      if (char) setSelectedEmoji(char);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = tagName.trim();
    if (!cleanName) return;

    onSave(
      cleanName,
      {
        emoji: selectedEmoji || '🏷️',
        colorKey: selectedColorKey,
      },
      isNew ? undefined : tag
    );
    onClose();
  };

  return (
    <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-xs animate-fadeIn">
      <div
        className="fixed inset-0"
        onClick={onClose}
      />
      <div role="dialog" aria-modal="true" aria-labelledby="tag-customizer-title" className="relative z-70 bg-white dark:bg-stone-900 rounded-2xl shadow-2xl border border-stone-200 dark:border-stone-800 w-full max-w-md overflow-hidden text-stone-900 dark:text-stone-100 animate-scaleUp">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-stone-100 dark:border-stone-800 bg-stone-50/50 dark:bg-stone-800/40">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 shadow-2xs">
              <Palette className="w-4 h-4" />
            </div>
            <div>
              <h3 id="tag-customizer-title" className="text-sm font-bold text-stone-900 dark:text-stone-100">
                {isNew ? 'Create Custom Category Tag' : `Customize Tag: ${tag}`}
              </h3>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Choose an expressive emoji and high-contrast color
              </p>
            </div>
          </div>
          <button
            aria-label="Close"
            type="button"
            onClick={onClose}
            className="p-1.5 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 rounded-lg hover:bg-stone-200 dark:hover:bg-stone-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSave} className="p-5 space-y-5 max-h-[78dvh] overflow-y-auto">
          {/* Tag Name */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-stone-700 dark:text-stone-300 uppercase tracking-wider block">
              Tag Name
            </label>
            <input
              aria-label="Tag Name"
              type="text"
              required
              value={tagName}
              onChange={(e) => setTagName(e.target.value)}
              placeholder="e.g. Brand, Admin, UX Research..."
              className="w-full text-sm font-medium px-3.5 py-2 rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 text-stone-900 dark:text-stone-100 placeholder-stone-400 dark:placeholder-stone-500 focus:bg-white dark:focus:bg-stone-900 focus:outline-hidden focus:ring-2 focus:ring-stone-400 dark:focus:ring-stone-600"
            />
          </div>

          {/* Live Preview */}
          <div className="p-3.5 rounded-xl bg-stone-50 dark:bg-stone-800/50 border border-stone-200/80 dark:border-stone-700 flex items-center justify-between">
            <div className="text-xs font-medium text-stone-500 dark:text-stone-400 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-500" />
              <span>Card Badge Preview</span>
            </div>
            <div className="flex items-center">
              <span
                className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-md border shadow-2xs ${activePalette.badgeBg}`}
              >
                <span className="text-sm leading-none">{selectedEmoji || '🏷️'}</span>
                <span>{tagName.trim() || 'Sample Tag'}</span>
              </span>
            </div>
          </div>

          {/* Emoji Selection */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-stone-700 dark:text-stone-300 uppercase tracking-wider flex items-center gap-1.5">
                <Smile className="w-3.5 h-3.5 text-stone-500 dark:text-stone-400" />
                <span>Select Emoji</span>
              </label>
              <div className="flex items-center gap-1 text-xs">
                <span className="text-stone-400 dark:text-stone-500">Custom:</span>
                <input
                  aria-label="Custom emoji"
                  type="text"
                  maxLength={4}
                  placeholder="😀"
                  value={customEmojiInput}
                  onChange={handleCustomEmojiChange}
                  className="w-12 px-1.5 py-0.5 text-center text-sm bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-lg text-stone-900 dark:text-stone-100 focus:outline-hidden focus:ring-1 focus:ring-stone-400 dark:focus:ring-stone-600"
                />
              </div>
            </div>

            {/* Popular Emojis Grid */}
            <div className="grid grid-cols-7 gap-1.5 p-2 bg-stone-50 dark:bg-stone-800/60 rounded-xl border border-stone-200/70 dark:border-stone-700">
              {POPULAR_TAG_EMOJIS.map((emoji) => {
                const isSelected = selectedEmoji === emoji;
                return (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => {
                      setSelectedEmoji(emoji);
                      setCustomEmojiInput('');
                    }}
                    className={`h-9 rounded-lg flex items-center justify-center text-lg hover:bg-stone-200 dark:hover:bg-stone-700 transition ${
                      isSelected
                        ? 'bg-white dark:bg-stone-700 shadow-xs ring-2 ring-stone-900 dark:ring-stone-100 scale-110'
                        : 'bg-transparent'
                    }`}
                  >
                    {emoji}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Color Palette Selection */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-stone-700 dark:text-stone-300 uppercase tracking-wider flex items-center gap-1.5">
              <Palette className="w-3.5 h-3.5 text-stone-500 dark:text-stone-400" />
              <span>Select Color Palette ({Object.keys(TAG_PALETTES).length} themes)</span>
            </label>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {Object.values(TAG_PALETTES).map((pal) => {
                const isSelected = selectedColorKey === pal.id;
                return (
                  <button
                    key={pal.id}
                    type="button"
                    onClick={() => setSelectedColorKey(pal.id)}
                    className={`flex items-center gap-2 p-2 rounded-xl border text-left transition ${
                      isSelected
                        ? 'border-stone-900 dark:border-stone-100 ring-2 ring-stone-900/20 dark:ring-stone-100/20 bg-stone-50 dark:bg-stone-800 shadow-2xs'
                        : 'border-stone-200 dark:border-stone-700 hover:border-stone-300 dark:hover:border-stone-600 hover:bg-stone-50/50 dark:hover:bg-stone-800/50'
                    }`}
                  >
                    <div className={`w-4 h-4 rounded-full ${pal.dotColor} shrink-0 shadow-2xs`} />
                    <span className="text-xs font-semibold text-stone-800 dark:text-stone-200 truncate">
                      {pal.name}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Footer Controls */}
          <div className="pt-3 border-t border-stone-100 dark:border-stone-800 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 rounded-xl hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!tagName.trim()}
              className="px-5 py-2 text-xs font-bold text-white dark:text-stone-900 bg-stone-900 dark:bg-stone-100 hover:bg-stone-800 dark:hover:bg-white rounded-xl shadow-xs transition flex items-center gap-1.5 disabled:opacity-50"
            >
              <Check className="w-4 h-4" />
              <span>{isNew ? 'Create Tag' : 'Save Customization'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
