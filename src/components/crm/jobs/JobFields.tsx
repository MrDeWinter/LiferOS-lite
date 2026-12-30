import React, { useEffect, useId, useRef, useState } from 'react';
import { X } from 'lucide-react';

/**
 * Inputs the job search shares: a list of words you add and remove (roles,
 * skills, deal-breakers), optionally with suggestions while typing, and a row
 * of on/off chips (work mode, level).
 */

interface TagFieldProps {
  values: string[];
  onChange: (values: string[]) => void;
  placeholder: string;
  label: string;
  /** Suggestions for what's being typed (e.g. freehire's skills). */
  suggest?: (text: string, signal: AbortSignal) => Promise<string[]>;
  disabled?: boolean;
}

export function TagField({ values, onChange, placeholder, label, suggest, disabled }: TagFieldProps) {
  const [text, setText] = useState('');
  const [options, setOptions] = useState<string[]>([]);
  const [active, setActive] = useState(-1);
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  const add = (raw: string) => {
    const value = raw.trim();
    if (value && !values.some((v) => v.toLowerCase() === value.toLowerCase())) onChange([...values, value]);
    setText('');
    setOptions([]);
    setActive(-1);
  };

  useEffect(() => {
    if (!suggest || text.trim().length < 2) {
      setOptions([]);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      suggest(text, controller.signal)
        .then((list) => {
          setOptions(list.filter((o) => !values.some((v) => v.toLowerCase() === o.toLowerCase())).slice(0, 6));
          setActive(-1);
        })
        .catch(() => setOptions([]));
    }, 250);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [text, suggest, values]);

  return (
    <div className="job-tagfield" data-disabled={disabled ? '' : undefined} onClick={() => inputRef.current?.focus()}>
      <span className="crm-tags">
        {values.map((value) => (
          <span key={value} className="crm-tag">
            {value}
            {!disabled && (
              <button type="button" className="crm-tag__remove" onClick={() => onChange(values.filter((v) => v !== value))} aria-label={`Remove ${value}`}>
                <X size={10} />
              </button>
            )}
          </span>
        ))}
        {!disabled && (
          <input
            ref={inputRef}
            className="crm-tag-editor__input"
            value={text}
            placeholder={values.length ? 'Add…' : placeholder}
            aria-label={label}
            role={suggest ? 'combobox' : undefined}
            aria-expanded={suggest ? options.length > 0 : undefined}
            aria-controls={suggest ? listId : undefined}
            aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
            onChange={(e) => {
              const value = e.target.value;
              if (value.includes(',')) {
                value.split(',').slice(0, -1).forEach(add);
                setText(value.split(',').pop() ?? '');
              } else setText(value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' && options.length) {
                e.preventDefault();
                setActive((i) => (i + 1) % options.length);
              } else if (e.key === 'ArrowUp' && options.length) {
                e.preventDefault();
                setActive((i) => (i <= 0 ? options.length - 1 : i - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                add(active >= 0 ? options[active] : text);
              } else if (e.key === 'Escape') {
                setOptions([]);
              } else if (e.key === 'Backspace' && !text && values.length) {
                onChange(values.slice(0, -1));
              }
            }}
            onBlur={() => window.setTimeout(() => setOptions([]), 120)}
          />
        )}
      </span>
      {options.length > 0 && (
        <ul className="job-tagfield__options" id={listId} role="listbox" aria-label={`Suggestions for ${label.toLowerCase()}`}>
          {options.map((option, i) => (
            <li
              key={option}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              data-active={i === active ? '' : undefined}
              onMouseDown={(e) => {
                e.preventDefault();
                add(option);
              }}
            >
              {option}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface ToggleChipsProps<T extends string> {
  options: { value: T; label: string }[];
  values: T[];
  onChange: (values: T[]) => void;
  label: string;
  disabled?: boolean;
}

/** Several on/off choices; none chosen means "any". */
export function ToggleChips<T extends string>({ options, values, onChange, label, disabled }: ToggleChipsProps<T>) {
  return (
    <span className="job-chips" role="group" aria-label={label}>
      {options.map((option) => {
        const on = values.includes(option.value);
        return (
          <button
            key={option.value}
            type="button"
            className="job-chip"
            aria-pressed={on}
            disabled={disabled}
            onClick={() => onChange(on ? values.filter((v) => v !== option.value) : [...values, option.value])}
          >
            {option.label}
          </button>
        );
      })}
    </span>
  );
}
