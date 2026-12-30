import React, { useId } from 'react';
import './pixel-toggle.css';

interface PixelToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  disabled?: boolean;
}

// Interaction pattern adapted from santhosh_2608's "foolish-elephant-3" toggle
// on Uiverse (uiverse.io, MIT licensed): a pixel-glyph track with a coin-style
// thumb whose face flips between a frown and a smile. Reskinned to the
// Citadel obsidian/indigo palette rather than the original's colors, and
// re-implemented from scratch (Uiverse blocked scraping its exact CSS mid-
// session) rather than copied verbatim.
export const PixelToggle: React.FC<PixelToggleProps> = ({ checked, onChange, label, disabled }) => {
  const id = useId();
  return (
    <label className="pixel-toggle-label" htmlFor={id} data-disabled={disabled || undefined}>
      <input
        id={id}
        type="checkbox"
        className="pixel-toggle-input"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="pixel-toggle-track">
        <span className="pixel-toggle-glyph pixel-toggle-glyph--off" aria-hidden="true">
          ✕
        </span>
        <span className="pixel-toggle-glyph pixel-toggle-glyph--on" aria-hidden="true">
          ✓
        </span>
        <span className="pixel-toggle-thumb">
          <svg viewBox="0 0 16 16" className="pixel-toggle-face pixel-toggle-face--sad" aria-hidden="true">
            <circle cx="5" cy="6" r="1.2" fill="currentColor" />
            <circle cx="11" cy="6" r="1.2" fill="currentColor" />
            <path d="M4.5 12c1-1.4 6-1.4 7 0" stroke="currentColor" strokeWidth="1.3" fill="none" strokeLinecap="round" />
          </svg>
          <svg viewBox="0 0 16 16" className="pixel-toggle-face pixel-toggle-face--happy" aria-hidden="true">
            <circle cx="5" cy="6" r="1.2" fill="currentColor" />
            <circle cx="11" cy="6" r="1.2" fill="currentColor" />
            <path d="M4.5 10c1 1.4 6 1.4 7 0" stroke="currentColor" strokeWidth="1.3" fill="none" strokeLinecap="round" />
          </svg>
        </span>
      </span>
      {label && <span className="pixel-toggle-text">{label}</span>}
    </label>
  );
};
