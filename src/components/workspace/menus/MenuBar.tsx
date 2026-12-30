import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Menubar } from '@base-ui/react/menubar';
import Fuse from 'fuse.js';
import { Check, Search } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '../../ui/dropdown-menu';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../../ui/dialog';

/**
 * The Workspace's menu bar (File, Edit, View, Insert, Format, …), drawn from plain data so the same commands can be
 * found by name (Help → Search the menus, Alt+/) and listed with their keys (Help → Keyboard shortcuts). Built on
 * Base UI's Menubar: once a menu is open, moving to the next title opens it, and the arrow keys walk the bar, as in
 * Word and Google Docs.
 */

export type MenuEntry =
  | {
      kind?: 'item';
      id: string;
      label: string;
      icon?: React.ReactNode;
      /** Written with Mod for Ctrl (⌘ on a Mac), e.g. 'Mod+Shift+V'. */
      shortcut?: string;
      onSelect: () => void;
      disabled?: boolean;
      /** A setting that's on shows a tick. */
      checked?: boolean;
      danger?: boolean;
      /** More words Search the menus finds it by. */
      keywords?: string;
    }
  | { kind: 'sub'; id: string; label: string; icon?: React.ReactNode; items: MenuEntry[]; disabled?: boolean }
  | { kind: 'separator' }
  | { kind: 'label'; label: string }
  /** Something drawn by its own component (it isn't found by Search the menus). */
  | { kind: 'custom'; id: string; node: React.ReactNode };

export interface MenuDef {
  id: string;
  label: string;
  /** Made when the menu opens, so its ticks show how things are now (the selection, the mode…). */
  items: MenuEntry[] | (() => MenuEntry[]);
}

const itemsOf = (menu: MenuDef) => (typeof menu.items === 'function' ? menu.items() : menu.items);

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/** How a shortcut is written on this computer: Ctrl+Shift+V here, ⇧⌘V on a Mac. */
export function shortcutLabel(shortcut: string): string {
  if (!isMac) return shortcut.replace(/Mod/g, 'Ctrl');
  const map: Record<string, string> = { Mod: '⌘', Ctrl: '⌃', Shift: '⇧', Alt: '⌥', Enter: '↩', Backspace: '⌫', Delete: '⌦' };
  return shortcut
    .split('+')
    .map((k) => map[k] ?? k)
    .join('');
}

/** Every command in the menus with the path to it, for Search the menus and the shortcut list. */
export function flattenMenus(menus: MenuDef[]): { id: string; path: string; label: string; entry: Extract<MenuEntry, { onSelect: () => void }> }[] {
  const out: { id: string; path: string; label: string; entry: Extract<MenuEntry, { onSelect: () => void }> }[] = [];
  const walk = (items: MenuEntry[], path: string[]) => {
    for (const item of items) {
      if (item.kind === 'sub') {
        if (!item.disabled) walk(item.items, [...path, item.label]);
      } else if (item.kind === undefined || item.kind === 'item') {
        out.push({ id: item.id, path: [...path].join(' › '), label: item.label, entry: item });
      }
    }
  };
  for (const menu of menus) walk(itemsOf(menu), [menu.label]);
  return out;
}

/** A menu's items, made only while it's open. */
function MenuItems({ menu }: { menu: MenuDef }) {
  return <Entries items={itemsOf(menu)} />;
}

function Entries({ items }: { items: MenuEntry[] }) {
  return (
    <>
      {items.map((item, i) => {
        if (item.kind === 'separator') {
          // No line at either end, nor two in a row (an item that's hidden may leave one).
          if (i === 0 || i === items.length - 1 || items[i - 1]?.kind === 'separator') return null;
          return <DropdownMenuSeparator key={`sep-${i}`} />;
        }
        if (item.kind === 'label') return <DropdownMenuLabel key={`label-${i}`}>{item.label}</DropdownMenuLabel>;
        if (item.kind === 'custom') return <React.Fragment key={item.id}>{item.node}</React.Fragment>;
        if (item.kind === 'sub') {
          return (
            <DropdownMenuSub key={item.id}>
              <DropdownMenuSubTrigger disabled={item.disabled} className="office-menu-item">
                <span className="office-menu-icon" aria-hidden="true">{item.icon}</span>
                {item.label}
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="office-menu">
                <Entries items={item.items} />
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          );
        }
        return (
          <DropdownMenuItem key={item.id} onClick={item.onSelect} disabled={item.disabled} variant={item.danger ? 'destructive' : 'default'} className="office-menu-item">
            <span className="office-menu-icon" aria-hidden="true">
              {item.checked ? <Check size={13} /> : item.icon}
            </span>
            <span className="office-menu-label">{item.label}</span>
            {item.checked !== undefined && <span className="sr-only">{item.checked ? '(on)' : '(off)'}</span>}
            {item.shortcut && <DropdownMenuShortcut className="office-menu-shortcut">{shortcutLabel(item.shortcut)}</DropdownMenuShortcut>}
          </DropdownMenuItem>
        );
      })}
    </>
  );
}

export function MenuBar({ menus, onSearch }: { menus: MenuDef[]; onSearch?: () => void }) {
  return (
    <Menubar className="office-menubar" aria-label="Page menus">
      {menus.map((menu) => (
        <DropdownMenu key={menu.id}>
          <DropdownMenuTrigger render={<button type="button" className="office-menubar-title" />}>{menu.label}</DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="office-menu">
            <MenuItems menu={menu} />
          </DropdownMenuContent>
        </DropdownMenu>
      ))}
      {onSearch && (
        <button type="button" className="office-menubar-search" onClick={onSearch} title={`Search the menus (${shortcutLabel('Alt+/')})`}>
          <Search size={12} /> <span>Search the menus</span>
        </button>
      )}
    </Menubar>
  );
}

/** Help → Search the menus (Alt+/): type what you want to do, Enter does it. */
export function MenuSearchDialog({ open, onClose, menus }: { open: boolean; onClose: () => void; menus: MenuDef[] }) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const all = useMemo(() => flattenMenus(menus).filter((c) => !c.entry.disabled), [menus]);
  const fuse = useMemo(() => new Fuse(all, { keys: [{ name: 'label', weight: 3 }, { name: 'entry.keywords', weight: 1 }, { name: 'path', weight: 1 }], threshold: 0.38, ignoreLocation: true }), [all]);
  const found = query.trim() ? fuse.search(query.trim()).slice(0, 12).map((r) => r.item) : all.slice(0, 0);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActive(0);
    }
  }, [open]);
  useEffect(() => setActive(0), [query]);

  const run = (i: number) => {
    const hit = found[i];
    if (!hit) return;
    onClose();
    // After the dialog has let go of the keyboard, so the command's own focus (the editor, a cell) holds.
    window.setTimeout(() => hit.entry.onSelect(), 30);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="office-search-dialog" initialFocus={inputRef}>
        <DialogHeader>
          <DialogTitle>Search the menus</DialogTitle>
          <DialogDescription>Type what you want to do, like “page break”, “highlight” or “sort”.</DialogDescription>
        </DialogHeader>
        <div className="office-search-box">
          <Search size={14} aria-hidden="true" />
          <input
            ref={inputRef}
            aria-label="Search the menus"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActive((a) => Math.min(found.length - 1, a + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActive((a) => Math.max(0, a - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                run(active);
              }
            }}
            placeholder="Search the menus"
          />
        </div>
        <div className="office-search-results" role="listbox" aria-label="Commands">
          {query.trim() && found.length === 0 && <div className="office-search-empty">Nothing in the menus is called that.</div>}
          {found.map((hit, i) => (
            <button
              key={`${hit.path}-${hit.id}`}
              type="button"
              role="option"
              aria-selected={i === active}
              data-active={i === active ? '' : undefined}
              className="office-search-row"
              onMouseEnter={() => setActive(i)}
              onClick={() => run(i)}
            >
              <span className="office-menu-icon" aria-hidden="true">{hit.entry.checked ? <Check size={13} /> : hit.entry.icon}</span>
              <span className="office-search-label">
                {hit.label}
                <span className="office-search-path">{hit.path}</span>
              </span>
              {hit.entry.shortcut && <kbd className="office-kbd">{shortcutLabel(hit.entry.shortcut)}</kbd>}
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Help → Keyboard shortcuts: every key the menus answer, plus the editor's own. */
export function ShortcutsDialog({ open, onClose, menus, extra = [] }: { open: boolean; onClose: () => void; menus: MenuDef[]; extra?: { keys: string; action: string; group: string }[] }) {
  const [query, setQuery] = useState('');
  const rows = useMemo(() => {
    const fromMenus = flattenMenus(menus)
      .filter((c) => c.entry.shortcut)
      .map((c) => ({ keys: c.entry.shortcut!, action: c.label, group: c.path.split(' › ')[0] }));
    const seen = new Set<string>();
    return [...fromMenus, ...extra].filter((r) => {
      const key = `${r.keys}|${r.action}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [menus, extra]);
  const shown = query.trim() ? rows.filter((r) => `${r.action} ${r.keys}`.toLowerCase().includes(query.trim().toLowerCase())) : rows;
  const groups = [...new Set(shown.map((r) => r.group))];
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="office-shortcuts-dialog">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>{isMac ? '⌘ is Command, ⌥ Option, ⇧ Shift.' : 'Ctrl, Shift and Alt are held while the last key is pressed.'}</DialogDescription>
        </DialogHeader>
        <div className="office-search-box">
          <Search size={14} aria-hidden="true" />
          <input aria-label="Find a shortcut" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a shortcut" />
        </div>
        <div className="office-shortcuts">
          {groups.map((group) => (
            <section key={group}>
              <h3 className="office-shortcuts-group">{group}</h3>
              {shown
                .filter((r) => r.group === group)
                .map((r) => (
                  <div key={`${r.keys}-${r.action}`} className="office-shortcut-row">
                    <span>{r.action}</span>
                    <kbd className="office-kbd">{shortcutLabel(r.keys)}</kbd>
                  </div>
                ))}
            </section>
          ))}
          {shown.length === 0 && <div className="office-search-empty">No shortcut is called that.</div>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The menus' keys while the page is on screen: a shortcut the editor doesn't answer itself (Ctrl+F, Ctrl+H, Ctrl+K,
 * Ctrl+P, Ctrl+Alt+M, Alt+/ …) runs its menu command. `handledElsewhere` are keys the focused editor or grid
 * already answer, so they aren't run twice.
 */
export function useMenuShortcuts(menus: MenuDef[], active: boolean, handledElsewhere: (shortcut: string, target: EventTarget | null) => boolean) {
  const ref = useRef({ menus, handledElsewhere });
  ref.current = { menus, handledElsewhere };
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat) return;
      const parts: string[] = [];
      if (isMac ? e.metaKey : e.ctrlKey) parts.push('Mod');
      if (isMac && e.ctrlKey) parts.push('Ctrl');
      if (e.altKey) parts.push('Alt');
      if (e.shiftKey) parts.push('Shift');
      if (!parts.length && !/^F\d+$/.test(e.key)) return;
      let key = e.key.length === 1 ? e.key.toUpperCase() : e.key;
      // Alt and Shift change the letter typed (Alt+/ is ÷ on some keyboards), so the key's place is read too.
      if (e.code.startsWith('Key')) key = e.code.slice(3);
      else if (e.code.startsWith('Digit')) key = e.code.slice(5);
      else if (e.code === 'Slash') key = '/';
      else if (e.code === 'Backslash') key = '\\';
      else if (e.code === 'BracketLeft') key = '[';
      else if (e.code === 'BracketRight') key = ']';
      else if (e.code === 'Period') key = '.';
      else if (e.code === 'Comma') key = ',';
      else if (e.code === 'Equal') key = '=';
      else if (e.code === 'Minus') key = '-';
      else if (e.code === 'Backquote') key = '`';
      const pressed = [...parts, key].join('+');
      const { menus: now, handledElsewhere: elsewhere } = ref.current;
      const hit = flattenMenus(now).find((c) => c.entry.shortcut && c.entry.shortcut.toUpperCase() === pressed.toUpperCase());
      if (!hit || hit.entry.disabled) return;
      if (elsewhere(hit.entry.shortcut!, e.target)) return;
      e.preventDefault();
      hit.entry.onSelect();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active]);
}
