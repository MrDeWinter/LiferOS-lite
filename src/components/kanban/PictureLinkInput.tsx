import React, { useState } from 'react';

const NOT_A_PICTURE = 'That address didn’t open as a picture. Use the picture’s own address (right-click the picture → Copy image address).';

/**
 * Paste a picture's address to use it (a card's cover). The picture is loaded
 * first, so an address that isn't one says so instead of leaving a blank cover.
 */
export const PictureLinkInput: React.FC<{ onUse: (url: string) => void; onCancel: () => void }> = ({ onUse, onCancel }) => {
  const [value, setValue] = useState('');
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const use = () => {
    let url = value.trim();
    if (!url) return;
    if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
    setChecking(true);
    setProblem(null);
    const img = new Image();
    const fail = () => {
      setChecking(false);
      setProblem(NOT_A_PICTURE);
    };
    const timer = window.setTimeout(fail, 15_000);
    img.referrerPolicy = 'no-referrer';
    img.onload = () => {
      window.clearTimeout(timer);
      setChecking(false);
      onUse(url);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      fail();
    };
    img.src = url;
  };

  return (
    <div className="flex flex-col gap-1.5 w-full">
      <div className="flex items-center gap-2">
        <input
          autoFocus
          type="url"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              use();
            } else if (e.key === 'Escape') {
              e.stopPropagation();
              onCancel();
            }
          }}
          placeholder="Paste a picture’s address (https://…)"
          aria-label="Picture address"
          className="flex-1 min-w-0 text-xs px-2.5 py-1.5 bg-white dark:bg-stone-900 border border-stone-300 dark:border-stone-700 rounded-lg text-stone-800 dark:text-stone-200 placeholder-stone-400 dark:placeholder-stone-500"
        />
        <button
          type="button"
          onClick={use}
          disabled={!value.trim() || checking}
          className="px-3 py-1.5 text-xs bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 rounded-lg hover:bg-stone-800 dark:hover:bg-white disabled:opacity-50"
        >
          {checking ? 'Checking…' : 'Use'}
        </button>
        <button type="button" onClick={onCancel} className="px-2 py-1.5 text-xs text-stone-600 dark:text-stone-400 hover:bg-stone-200 dark:hover:bg-stone-700 rounded-lg">
          Cancel
        </button>
      </div>
      {problem && (
        <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">
          {problem}
        </p>
      )}
    </div>
  );
};
