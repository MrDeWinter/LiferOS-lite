import React from 'react';

/** Icons offered for pages and notebooks (one set, so both pickers match). */
export const WORKSPACE_ICON_OPTIONS = [
  '📄', '📝', '📘', '📕', '📗', '📙',
  '🗂️', '🗒️', '🛡️', '⚡', '🚀', '🌐',
  '🧭', '🎯', '🔭', '🛰️', '🧪', '💼',
  '📊', '🧠', '🔧', '🗄️', '📡', '🏛️',
  '📓', '📚', '💡', '🏠', '❤️', '🎨'
];

interface IconChoiceGridProps {
  selected: string;
  onPick: (icon: string) => void;
}

/** The 6-column emoji grid shown inside the page and notebook icon popovers. */
export const IconChoiceGrid: React.FC<IconChoiceGridProps> = ({ selected, onPick }) => (
  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: '0.3rem' }}>
    {WORKSPACE_ICON_OPTIONS.map((icon) => (
      <button
        key={icon}
        type="button"
        onClick={() => onPick(icon)}
        className="btn-modern-ghost"
        aria-pressed={icon === selected}
        style={{
          fontSize: '1.15rem',
          padding: '0.3rem',
          justifyContent: 'center',
          background: icon === selected ? 'rgba(94, 106, 210, 0.18)' : undefined
        }}
      >
        {icon}
      </button>
    ))}
  </div>
);
