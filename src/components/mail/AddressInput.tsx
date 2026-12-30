import React, { useId, useMemo, useState } from 'react';
import { parseAddresses } from '../../lib/mail/display';
import { suggestAddresses, useContacts, type AddressSuggestion } from '../../lib/mail/contacts';
import { useCrmValue } from '../../lib/crm/store';

/** The address being typed: what comes after the last comma or semicolon. */
function splitTyped(value: string): { head: string; typed: string } {
  const cut = Math.max(value.lastIndexOf(','), value.lastIndexOf(';'));
  return { head: value.slice(0, cut + 1), typed: value.slice(cut + 1).trim() };
}

/** "Ann Berg <ann@x.com>", without what would split or break the field (commas, semicolons, brackets, quotes). */
function written(s: AddressSuggestion): string {
  const name = s.name.replace(/[,;<>"]/g, ' ').replace(/\s+/g, ' ').trim();
  return name && name.toLowerCase() !== s.address.toLowerCase() ? `${name} <${s.address}>` : s.address;
}

/**
 * A To, Cc or Bcc field that suggests people as an address is typed: the contact book first, then the CRM's
 * leads and contacts. Arrow keys move through them, Enter or Tab picks one, Escape closes the list.
 */
export const AddressInput: React.FC<{
  personId: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  'aria-label'?: string;
}> = ({ personId, value, onChange, placeholder, 'aria-label': ariaLabel }) => {
  const listId = useId();
  const [focused, setFocused] = useState(false);
  const [closed, setClosed] = useState(false);
  const [active, setActive] = useState(0);
  const contacts = useContacts(personId);
  const crmRecords = useCrmValue((s) => (s.status === 'ready' ? s.records : null));
  const { head, typed } = splitTyped(value);
  const suggestions = useMemo(
    () => (typed ? suggestAddresses(personId, typed, parseAddresses(head).valid.map((a) => a.address)) : []),
    // The contact book and the CRM's people change what's suggested.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [personId, typed, head, contacts, crmRecords],
  );
  const open = focused && !closed && suggestions.length > 0;
  const current = Math.min(active, suggestions.length - 1);

  const pick = (s: AddressSuggestion) => {
    onChange(`${head ? `${head.trimEnd()} ` : ''}${written(s)}, `);
    setActive(0);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!suggestions.length) return;
      e.preventDefault();
      if (closed) return setClosed(false);
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((current + step + suggestions.length) % suggestions.length);
    } else if ((e.key === 'Enter' || e.key === 'Tab') && open) {
      // Tab picks and moves on, as it would without the list.
      if (e.key === 'Enter') e.preventDefault();
      pick(suggestions[current]!);
    } else if (e.key === 'Escape' && open) {
      // Closes the list, not the email.
      e.preventDefault();
      e.stopPropagation();
      setClosed(true);
    }
  };

  return (
    <span className="mail-address">
      <input
        className="mail-compose__input"
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setClosed(false);
          setActive(0);
        }}
        onKeyDown={onKeyDown}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${listId}-${current}` : undefined}
        autoComplete="off"
        spellCheck={false}
      />
      {open && (
        <span id={listId} role="listbox" className="menu-surface mail-address__list" aria-label="Suggestions">
          {suggestions.map((s, i) => (
            <span
              key={s.address}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === current}
              className="menu-item mail-address__item"
              data-highlighted={i === current ? '' : undefined}
              // Keeps the cursor in the field.
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => pick(s)}
            >
              <span className="mail-address__name">{s.name || s.address}</span>
              <span className="menu-item__sub">
                {s.name ? s.address : ''}
                {s.detail ? `${s.name ? ' · ' : ''}${s.detail}` : ''}
              </span>
            </span>
          ))}
        </span>
      )}
    </span>
  );
};
