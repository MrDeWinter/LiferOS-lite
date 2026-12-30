import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  ChevronDown,
  ChevronUp,
  Italic,
  Percent,
  Pin,
  PinOff,
  Plus,
  Redo2,
  Strikethrough,
  Underline,
  Undo2,
  WrapText,
  X,
} from 'lucide-react';
import type { CellStyle, SheetData } from '../../types';
import { cellId, colToLetter, evaluateSheet, parseCellId } from '../../lib/spreadsheet';
import {
  allHave,
  clearRange,
  colWidthOf,
  copyRange,
  deleteCols,
  deleteRows,
  findCells,
  formatCell,
  inRange,
  insertCols,
  insertRows,
  looksNumeric,
  MAX_COL_WIDTH,
  MIN_COL_WIDTH,
  pasteAt,
  rangeLabel,
  rangeOf,
  replaceInCells,
  sortRange,
  statsOf,
  styleRange,
  type CellRange,
} from '../../lib/sheetOps';
import { activeRegion, dateLocale } from '../../lib/region';
import { ContextMenu, ContextMenuContent, ContextMenuTrigger, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuShortcut } from '../ui/dropdown-menu';
import { shortcutLabel } from './menus/MenuBar';

/**
 * A spreadsheet page: cells, formulas and formatting, worked as in Excel and Google Sheets. Drag or Shift+click to
 * pick a range (a column or row by its header, everything by the corner), copy and paste with other apps (as
 * tab-separated text), right-click for the common commands, drag a column's edge to widen it, and see the range's sum,
 * average and count at the foot. Undo and Redo go back through every change made here. The page's menus reach the
 * same commands through `SheetHandle`.
 */

export interface SheetHandle {
  selection: () => CellRange;
  focusCell: () => string;
  select: (range: CellRange) => void;
  /** A change of the whole sheet from the menus (it can be undone). */
  apply: (change: (data: SheetData, range: CellRange) => SheetData | { data: SheetData; range?: CellRange }) => void;
  undo: () => void;
  redo: () => void;
  canUndo: () => boolean;
  canRedo: () => boolean;
  copy: () => Promise<void>;
  cut: () => Promise<void>;
  paste: (valuesOnly?: boolean) => Promise<string | null>;
  openFind: (replace?: boolean) => void;
  /** Starts writing in the chosen cell with this in it (Insert → Function). */
  edit: (draft: string) => void;
  focus: () => void;
}

interface SheetGridProps {
  data: SheetData;
  onChange: (data: SheetData) => void;
  /** The range changed (so the page's menus can say what they'll act on). */
  onSelectionChange?: (range: CellRange, focusId: string) => void;
  readOnly?: boolean;
  /** View → Formula bar. */
  showFormulaBar?: boolean;
  /** View → Show formulas: cells show what's written in them rather than what it comes to. */
  showFormulas?: boolean;
  zoom?: number;
}

const ROW_HEADER_WIDTH = 46;
const ROW_HEIGHT = 30;
const HISTORY = 100;

export const SHEET_COLOURS: { label: string; value: string }[] = [
  { label: 'Indigo', value: '#5E6AD2' },
  { label: 'Blue', value: '#3B82F6' },
  { label: 'Cyan', value: '#06B6D4' },
  { label: 'Green', value: '#10B981' },
  { label: 'Yellow', value: '#EAB308' },
  { label: 'Orange', value: '#F97316' },
  { label: 'Red', value: '#EF4444' },
  { label: 'Pink', value: '#EC4899' },
  { label: 'Purple', value: '#8B5CF6' },
  { label: 'Grey', value: '#8E8E93' },
];

const isTyping = (target: EventTarget | null) => {
  const el = target as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
};

function Swatches({ value, onPick, label }: { value?: string; onPick: (v: string | undefined) => void; label: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [open]);
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button type="button" className="btn-modern-ghost sheet-tool" onClick={() => setOpen((v) => !v)} title={label} aria-label={label} aria-expanded={open}>
        <span className="sheet-swatch-letter" data-kind={label === 'Text colour' ? 'text' : 'fill'}>
          {label === 'Text colour' ? 'A' : ''}
          <span className="sheet-swatch-bar" style={{ background: value || 'transparent' }} />
        </span>
      </button>
      {open && (
        <div className="sheet-swatches menu-surface" role="listbox" aria-label={label}>
          <button type="button" className="sheet-swatch sheet-swatch--none" title="None" aria-label="None" onClick={() => { onPick(undefined); setOpen(false); }} />
          {SHEET_COLOURS.map((c) => (
            <button key={c.value} type="button" className="sheet-swatch" title={c.label} aria-label={c.label} style={{ background: c.value }} onClick={() => { onPick(c.value); setOpen(false); }} />
          ))}
        </div>
      )}
    </div>
  );
}

export const SheetGrid = forwardRef<SheetHandle, SheetGridProps>(function SheetGrid({ data, onChange, onSelectionChange, readOnly = false, showFormulaBar = true, showFormulas = false, zoom = 100 }, ref) {
  const { rows, cols, cells } = data;
  const styles = data.styles || {};
  const freezeRows = Math.min(data.freezeRows || 0, rows);
  const freezeCols = Math.min(data.freezeCols || 0, cols);
  const gridlines = data.gridlines !== false;
  const [anchor, setAnchor] = useState('A1');
  const [focusId, setFocusId] = useState('A1');
  const [editingCell, setEditingCell] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [liveWidth, setLiveWidth] = useState<{ col: number; width: number } | null>(null);
  const [find, setFind] = useState<{ open: boolean; replace: boolean; query: string; replacement: string; matchCase: boolean; index: number }>({ open: false, replace: false, query: '', replacement: '', matchCase: false, index: -1 });
  const [notice, setNotice] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const findRef = useRef<HTMLInputElement | null>(null);
  const dragging = useRef(false);
  const latest = useRef(data);
  latest.current = data;
  const history = useRef<{ past: SheetData[]; future: SheetData[] }>({ past: [], future: [] });
  const [, setHistoryTick] = useState(0);

  const computed = useMemo(() => evaluateSheet(cells), [cells]);
  const range = useMemo(() => rangeOf(anchor, focusId), [anchor, focusId]);
  const matches = useMemo(() => (find.open && find.query ? findCells(data, find.query, { matchCase: find.matchCase }) : []), [find.open, find.query, find.matchCase, data]);

  useEffect(() => onSelectionChange?.(range, focusId), [range, focusId, onSelectionChange]);

  const widthOf = (c: number) => (liveWidth?.col === c ? liveWidth.width : colWidthOf(data, c));
  const leftOf = (c: number) => {
    let x = ROW_HEADER_WIDTH;
    for (let i = 0; i < c; i++) x += widthOf(i);
    return x;
  };

  /** Every change goes through here, so it can be undone. */
  const commit = (next: SheetData) => {
    if (readOnly) return;
    const h = history.current;
    h.past = [...h.past, latest.current].slice(-HISTORY);
    h.future = [];
    setHistoryTick((t) => t + 1);
    onChange(next);
  };

  const clampTo = (next: SheetData, r: CellRange): CellRange => ({ r0: Math.min(r.r0, next.rows - 1), c0: Math.min(r.c0, next.cols - 1), r1: Math.min(r.r1, next.rows - 1), c1: Math.min(r.c1, next.cols - 1) });

  const select = (r: CellRange) => {
    setAnchor(cellId(r.r0, r.c0));
    setFocusId(cellId(r.r1, r.c1));
  };

  const apply = (change: (d: SheetData, r: CellRange) => SheetData | { data: SheetData; range?: CellRange }) => {
    const got = change(latest.current, range);
    const next = 'cells' in got && 'rows' in got && !('data' in got) ? (got as SheetData) : (got as { data: SheetData }).data;
    const newRange = 'data' in got ? (got as { range?: CellRange }).range : undefined;
    commit(next);
    if (newRange) select(clampTo(next, newRange));
    else select(clampTo(next, range));
  };

  const undo = () => {
    const h = history.current;
    const prev = h.past[h.past.length - 1];
    if (!prev) return;
    h.past = h.past.slice(0, -1);
    h.future = [latest.current, ...h.future].slice(0, HISTORY);
    setHistoryTick((t) => t + 1);
    onChange(prev);
  };
  const redo = () => {
    const h = history.current;
    const next = h.future[0];
    if (!next) return;
    h.future = h.future.slice(1);
    h.past = [...h.past, latest.current].slice(-HISTORY);
    setHistoryTick((t) => t + 1);
    onChange(next);
  };

  const say = (text: string) => {
    setNotice(text);
    window.setTimeout(() => setNotice((n) => (n === text ? null : n)), 4000);
  };

  const copy = async () => {
    const text = copyRange(latest.current, range);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      say('This browser didn’t let LiferOS copy. Use Ctrl+C.');
    }
  };
  const cut = async () => {
    await copy();
    commit(clearRange(latest.current, range, 'values'));
  };
  const pasteText = (text: string, valuesOnly = false) => {
    const at = parseCellId(cellId(range.r0, range.c0))!;
    const got = pasteAt(latest.current, at, text, undefined, valuesOnly);
    commit(got.data);
    select(got.range);
  };
  const paste = async (valuesOnly = false) => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) pasteText(text, valuesOnly);
      return text;
    } catch {
      say('This browser didn’t let LiferOS read what you copied. Use Ctrl+V.');
      return null;
    }
  };

  useImperativeHandle(ref, () => ({
    selection: () => range,
    focusCell: () => focusId,
    select,
    apply,
    undo,
    redo,
    canUndo: () => history.current.past.length > 0,
    canRedo: () => history.current.future.length > 0,
    copy,
    cut,
    paste,
    openFind: (replace = false) => {
      setFind((f) => ({ ...f, open: true, replace, index: -1 }));
      requestAnimationFrame(() => findRef.current?.focus());
    },
    edit: (draft: string) => startEdit(focusId, draft),
    focus: () => containerRef.current?.focus({ preventScroll: true }),
  }));

  const setCellRaw = (id: string, raw: string) => {
    if (readOnly) return;
    const nextCells = { ...latest.current.cells };
    if (raw === '') delete nextCells[id];
    else nextCells[id] = raw;
    commit({ ...latest.current, cells: nextCells });
  };

  const startEdit = (id: string, initial?: string) => {
    if (readOnly) return;
    setAnchor(id);
    setFocusId(id);
    setEditingCell(id);
    setEditDraft(initial !== undefined ? initial : (cells[id] ?? ''));
  };

  const commitEdit = () => {
    if (editingCell && editDraft !== (cells[editingCell] ?? '')) setCellRaw(editingCell, editDraft);
    setEditingCell(null);
  };

  const moveFocus = (dRow: number, dCol: number, extend: boolean) => {
    const parsed = parseCellId(focusId);
    if (!parsed) return;
    const next = cellId(Math.min(Math.max(parsed.row + dRow, 0), rows - 1), Math.min(Math.max(parsed.col + dCol, 0), cols - 1));
    setFocusId(next);
    if (!extend) setAnchor(next);
  };

  const handleEditKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      commitEdit();
      moveFocus(e.shiftKey ? -1 : 1, 0, false);
      containerRef.current?.focus({ preventScroll: true });
    } else if (e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation();
      commitEdit();
      moveFocus(0, e.shiftKey ? -1 : 1, false);
      containerRef.current?.focus({ preventScroll: true });
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setEditingCell(null);
      containerRef.current?.focus({ preventScroll: true });
    }
  };

  const toggle = (key: 'bold' | 'italic' | 'underline' | 'strike' | 'wrap') => {
    const on = !allHave(latest.current, range, key);
    commit(styleRange(latest.current, range, { [key]: on || undefined }));
  };
  const setStyle = (patch: Partial<CellStyle>) => commit(styleRange(latest.current, range, patch));
  const focusStyle = styles[focusId] ?? {};

  const handleContainerKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (editingCell || isTyping(e.target)) return;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (mod && key === 'z') {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
    } else if (mod && key === 'y') {
      e.preventDefault();
      redo();
    } else if (mod && key === 'a') {
      e.preventDefault();
      select({ r0: 0, c0: 0, r1: rows - 1, c1: cols - 1 });
    } else if (mod && key === 'b') {
      e.preventDefault();
      toggle('bold');
    } else if (mod && key === 'i') {
      e.preventDefault();
      toggle('italic');
    } else if (mod && key === 'u') {
      e.preventDefault();
      toggle('underline');
    } else if (mod && e.key === 'Home') {
      e.preventDefault();
      select({ r0: 0, c0: 0, r1: 0, c1: 0 });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveFocus(mod ? -rows : -1, 0, e.shiftKey);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveFocus(mod ? rows : 1, 0, e.shiftKey);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      moveFocus(0, mod ? -cols : -1, e.shiftKey);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      moveFocus(0, mod ? cols : 1, e.shiftKey);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      moveFocus(0, e.shiftKey ? -1 : 1, false);
    } else if (e.key === 'Enter' || e.key === 'F2') {
      e.preventDefault();
      startEdit(focusId);
    } else if (e.key === 'Backspace' || e.key === 'Delete') {
      e.preventDefault();
      commit(clearRange(latest.current, range, 'values'));
    } else if (e.key.length === 1 && !mod && !e.altKey) {
      startEdit(focusId, e.key);
      e.preventDefault();
    }
  };

  // The browser's own copy, cut and paste: what other apps send and take (tab-separated text).
  const onCopy = (e: React.ClipboardEvent) => {
    if (editingCell || isTyping(e.target)) return;
    e.preventDefault();
    e.clipboardData.setData('text/plain', copyRange(latest.current, range));
  };
  const onCut = (e: React.ClipboardEvent) => {
    if (editingCell || isTyping(e.target) || readOnly) return;
    onCopy(e);
    commit(clearRange(latest.current, range, 'values'));
  };
  const onPaste = (e: React.ClipboardEvent) => {
    if (editingCell || isTyping(e.target) || readOnly) return;
    const text = e.clipboardData.getData('text/plain');
    if (!text) return;
    e.preventDefault();
    pasteText(text);
  };

  useEffect(() => {
    const up = () => {
      dragging.current = false;
    };
    window.addEventListener('pointerup', up);
    return () => window.removeEventListener('pointerup', up);
  }, []);

  const pickCell = (id: string, e: React.PointerEvent) => {
    if (e.button !== 0) {
      // A right-click inside the range keeps it, so its menu acts on all of it.
      const at = parseCellId(id);
      if (at && inRange(range, at.row, at.col)) return;
    }
    if (editingCell && editingCell !== id) commitEdit();
    if (e.shiftKey) setFocusId(id);
    else {
      setAnchor(id);
      setFocusId(id);
    }
    dragging.current = e.button === 0;
    containerRef.current?.focus({ preventScroll: true });
  };

  const pickColumn = (c: number, e: React.MouseEvent) => {
    const from = e.shiftKey ? (parseCellId(anchor)?.col ?? c) : c;
    setAnchor(cellId(0, from));
    setFocusId(cellId(rows - 1, c));
    containerRef.current?.focus({ preventScroll: true });
  };
  const pickRow = (r: number, e: React.MouseEvent) => {
    const from = e.shiftKey ? (parseCellId(anchor)?.row ?? r) : r;
    setAnchor(cellId(from, 0));
    setFocusId(cellId(r, cols - 1));
    containerRef.current?.focus({ preventScroll: true });
  };

  const startResize = (c: number, e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startW = colWidthOf(data, c);
    const scale = zoom / 100;
    let width = startW;
    const move = (ev: PointerEvent) => {
      width = Math.round(Math.min(MAX_COL_WIDTH, Math.max(MIN_COL_WIDTH, startW + (ev.clientX - startX) / scale)));
      setLiveWidth({ col: c, width });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setLiveWidth(null);
      if (width !== startW) commit({ ...latest.current, colWidths: { ...(latest.current.colWidths ?? {}), [c]: width } });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const fitColumn = (c: number) => {
    let longest = 4;
    for (let r = 0; r < rows; r++) longest = Math.max(longest, formatCell(computed[cellId(r, c)], styles[cellId(r, c)]).length);
    commit({ ...latest.current, colWidths: { ...(latest.current.colWidths ?? {}), [c]: Math.min(MAX_COL_WIDTH, Math.max(MIN_COL_WIDTH, Math.round(longest * 7.2 + 20))) } });
  };

  const goToMatch = (dir: 1 | -1) => {
    if (!matches.length) return;
    const index = (((find.index + dir) % matches.length) + matches.length) % matches.length;
    setFind((f) => ({ ...f, index }));
    const id = matches[index];
    setAnchor(id);
    setFocusId(id);
    containerRef.current?.querySelector(`[data-cell="${id}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };

  const stats = useMemo(() => statsOf(data, range, computed), [data, range, computed]);
  const fmt = (n: number | null) => (n === null ? '–' : new Intl.NumberFormat(dateLocale(), { maximumFractionDigits: 4 }).format(n));
  const many = range.r0 !== range.r1 || range.c0 !== range.c1;
  const selCols = range.c1 - range.c0 + 1;
  const selRows = range.r1 - range.r0 + 1;

  const templateCols = `${ROW_HEADER_WIDTH}px ${Array.from({ length: cols }, (_, c) => `${widthOf(c)}px`).join(' ')}`;

  return (
    <div className="sheet" data-gridlines={gridlines ? undefined : 'off'}>
      {!readOnly && (
        <div className="sheet-toolbar" role="toolbar" aria-label="Sheet formatting">
          <button type="button" className="btn-modern-ghost sheet-tool" onClick={undo} disabled={!history.current.past.length} title={`Undo (${shortcutLabel('Mod+Z')})`} aria-label="Undo">
            <Undo2 size={13} />
          </button>
          <button type="button" className="btn-modern-ghost sheet-tool" onClick={redo} disabled={!history.current.future.length} title={`Redo (${shortcutLabel('Mod+Y')})`} aria-label="Redo">
            <Redo2 size={13} />
          </button>
          <span className="sheet-tool-sep" />
          <button type="button" className="btn-modern-ghost sheet-tool" title="Format as currency" aria-label="Format as currency" onClick={() => setStyle({ format: 'currency' })} data-on={focusStyle.format === 'currency' ? '' : undefined}>
            {(() => {
              try {
                return new Intl.NumberFormat(dateLocale(), { style: 'currency', currency: activeRegion().currency || 'EUR', currencyDisplay: 'narrowSymbol' }).formatToParts(0).find((p) => p.type === 'currency')?.value ?? '€';
              } catch {
                return '€';
              }
            })()}
          </button>
          <button type="button" className="btn-modern-ghost sheet-tool" title="Format as percent" aria-label="Format as percent" onClick={() => setStyle({ format: 'percent' })} data-on={focusStyle.format === 'percent' ? '' : undefined}>
            <Percent size={12} />
          </button>
          <button type="button" className="btn-modern-ghost sheet-tool sheet-tool--text" title="Fewer decimal places" aria-label="Fewer decimal places" onClick={() => commit(styleRange(latest.current, range, (s) => ({ format: s.format && s.format !== 'auto' && s.format !== 'text' ? s.format : 'number', decimals: Math.max(0, (s.decimals ?? 2) - 1) })))}>
            .0←
          </button>
          <button type="button" className="btn-modern-ghost sheet-tool sheet-tool--text" title="More decimal places" aria-label="More decimal places" onClick={() => commit(styleRange(latest.current, range, (s) => ({ format: s.format && s.format !== 'auto' && s.format !== 'text' ? s.format : 'number', decimals: Math.min(10, (s.decimals ?? (s.format === 'percent' ? 0 : 2)) + 1) })))}>
            .00→
          </button>
          <span className="sheet-tool-sep" />
          <button type="button" onClick={() => toggle('bold')} className="btn-modern-ghost sheet-tool" data-on={allHave(data, range, 'bold') ? '' : undefined} title={`Bold (${shortcutLabel('Mod+B')})`} aria-label="Bold" aria-pressed={allHave(data, range, 'bold')}>
            <Bold size={12} />
          </button>
          <button type="button" onClick={() => toggle('italic')} className="btn-modern-ghost sheet-tool" data-on={allHave(data, range, 'italic') ? '' : undefined} title={`Italic (${shortcutLabel('Mod+I')})`} aria-label="Italic" aria-pressed={allHave(data, range, 'italic')}>
            <Italic size={12} />
          </button>
          <button type="button" onClick={() => toggle('underline')} className="btn-modern-ghost sheet-tool" data-on={allHave(data, range, 'underline') ? '' : undefined} title={`Underline (${shortcutLabel('Mod+U')})`} aria-label="Underline" aria-pressed={allHave(data, range, 'underline')}>
            <Underline size={12} />
          </button>
          <button type="button" onClick={() => toggle('strike')} className="btn-modern-ghost sheet-tool" data-on={allHave(data, range, 'strike') ? '' : undefined} title="Strikethrough" aria-label="Strikethrough" aria-pressed={allHave(data, range, 'strike')}>
            <Strikethrough size={12} />
          </button>
          <Swatches label="Text colour" value={focusStyle.color} onPick={(color) => setStyle({ color })} />
          <Swatches label="Fill colour" value={focusStyle.fill} onPick={(fill) => setStyle({ fill })} />
          <span className="sheet-tool-sep" />
          {(['left', 'center', 'right'] as const).map((a) => (
            <button key={a} type="button" className="btn-modern-ghost sheet-tool" data-on={focusStyle.align === a ? '' : undefined} onClick={() => setStyle({ align: focusStyle.align === a ? undefined : a })} title={`Align ${a === 'center' ? 'centre' : a}`} aria-label={`Align ${a === 'center' ? 'centre' : a}`}>
              {a === 'left' ? <AlignLeft size={12} /> : a === 'center' ? <AlignCenter size={12} /> : <AlignRight size={12} />}
            </button>
          ))}
          <button type="button" className="btn-modern-ghost sheet-tool" data-on={allHave(data, range, 'wrap') ? '' : undefined} onClick={() => toggle('wrap')} title="Wrap text" aria-label="Wrap text">
            <WrapText size={12} />
          </button>
          <span className="sheet-tool-sep" />
          <button type="button" onClick={() => commit({ ...latest.current, freezeRows: freezeRows ? 0 : 1 })} className="btn-modern-ghost sheet-tool sheet-tool--text" title={freezeRows ? 'Unfreeze rows' : 'Freeze the first row'}>
            {freezeRows ? <PinOff size={12} /> : <Pin size={12} />} Row
          </button>
          <button type="button" onClick={() => commit({ ...latest.current, freezeCols: freezeCols ? 0 : 1 })} className="btn-modern-ghost sheet-tool sheet-tool--text" title={freezeCols ? 'Unfreeze columns' : 'Freeze the first column'}>
            {freezeCols ? <PinOff size={12} /> : <Pin size={12} />} Column
          </button>
          <span className="sheet-tool-sep" />
          <button type="button" onClick={() => commit(insertRows(latest.current, rows))} className="btn-modern-ghost sheet-tool sheet-tool--text" title="Add a row at the end">
            <Plus size={12} /> Row
          </button>
          <button type="button" onClick={() => commit(insertCols(latest.current, cols))} className="btn-modern-ghost sheet-tool sheet-tool--text" title="Add a column at the end">
            <Plus size={12} /> Column
          </button>
        </div>
      )}

      {find.open && (
        <div className="sheet-find surface-panel" role="search">
          <input
            ref={findRef}
            className="office-input"
            aria-label="Find in sheet"
            placeholder="Find in sheet"
            value={find.query}
            onChange={(e) => setFind((f) => ({ ...f, query: e.target.value, index: -1 }))}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                goToMatch(e.shiftKey ? -1 : 1);
              } else if (e.key === 'Escape') {
                setFind((f) => ({ ...f, open: false }));
                containerRef.current?.focus({ preventScroll: true });
              }
            }}
          />
          {find.replace && (
            <input className="office-input" aria-label="Replace with" placeholder="Replace with" value={find.replacement} onChange={(e) => setFind((f) => ({ ...f, replacement: e.target.value }))} />
          )}
          <span className="sheet-find-count">{find.query ? (matches.length ? `${find.index >= 0 ? find.index + 1 : 0} of ${matches.length}` : 'No matches') : ''}</span>
          <button type="button" className="btn-modern-ghost sheet-tool" onClick={() => goToMatch(-1)} disabled={!matches.length} aria-label="Previous match">
            <ChevronUp size={13} />
          </button>
          <button type="button" className="btn-modern-ghost sheet-tool" onClick={() => goToMatch(1)} disabled={!matches.length} aria-label="Next match">
            <ChevronDown size={13} />
          </button>
          <label className="sheet-find-case">
            <input type="checkbox" checked={find.matchCase} onChange={(e) => setFind((f) => ({ ...f, matchCase: e.target.checked }))} /> Match case
          </label>
          {find.replace && !readOnly && (
            <>
              <button
                type="button"
                className="btn-modern-ghost sheet-tool sheet-tool--text"
                disabled={!matches.length}
                onClick={() => {
                  const id = matches[Math.max(0, find.index)];
                  if (!id) return;
                  commit(replaceInCells(latest.current, [id], find.query, find.replacement, find.matchCase).data);
                }}
              >
                Replace
              </button>
              <button
                type="button"
                className="btn-modern-ghost sheet-tool sheet-tool--text"
                disabled={!matches.length}
                onClick={() => {
                  const got = replaceInCells(latest.current, matches, find.query, find.replacement, find.matchCase);
                  commit(got.data);
                  say(`Replaced ${got.replaced} ${got.replaced === 1 ? 'time' : 'times'}.`);
                }}
              >
                Replace all
              </button>
            </>
          )}
          <button type="button" className="btn-modern-ghost sheet-tool" style={{ marginLeft: 'auto' }} aria-label="Close find" onClick={() => setFind((f) => ({ ...f, open: false }))}>
            <X size={12} />
          </button>
        </div>
      )}

      {showFormulaBar && (
        <div className="sheet-formula-bar">
          <span className="sheet-name-box" aria-label="Selected cells">{rangeLabel(range)}</span>
          <span className="sheet-fx" aria-hidden="true">fx</span>
          <input
            aria-label="Cell value or formula"
            value={editingCell === focusId ? editDraft : (cells[focusId] ?? '')}
            readOnly={readOnly}
            onFocus={() => {
              if (editingCell !== focusId) startEdit(focusId);
            }}
            onChange={(e) => setEditDraft(e.target.value)}
            onKeyDown={handleEditKeyDown}
            onBlur={commitEdit}
            placeholder="A value, or a formula such as =SUM(A1:A3)"
          />
        </div>
      )}

      <ContextMenu>
        <ContextMenuTrigger
          render={
            <div
              ref={containerRef}
              tabIndex={0}
              className="sheet-scroll"
              onKeyDown={handleContainerKeyDown}
              onCopy={onCopy}
              onCut={onCut}
              onPaste={onPaste}
              aria-label="Sheet"
              role="grid"
              aria-rowcount={rows}
              aria-colcount={cols}
            />
          }
        >
          <div className="sheet-grid" style={{ gridTemplateColumns: templateCols, zoom: `${zoom}%` } as React.CSSProperties}>
            <button
              type="button"
              className="sheet-corner"
              aria-label="Select all"
              title="Select all"
              onClick={() => {
                select({ r0: 0, c0: 0, r1: rows - 1, c1: cols - 1 });
                containerRef.current?.focus({ preventScroll: true });
              }}
            />
            {Array.from({ length: cols }).map((_, c) => {
              const frozenCol = c < freezeCols;
              const on = c >= range.c0 && c <= range.c1;
              return (
                <div
                  key={`colhead-${c}`}
                  className="sheet-header-cell"
                  data-on={on ? '' : undefined}
                  role="columnheader"
                  onClick={(e) => pickColumn(c, e)}
                  style={frozenCol ? { position: 'sticky', top: 0, left: leftOf(c), zIndex: 3 } : { position: 'sticky', top: 0, zIndex: 2 }}
                >
                  <span>{colToLetter(c)}</span>
                  {!readOnly && cols > 1 && (
                    <button type="button" className="sheet-header-delete" aria-label={`Delete column ${colToLetter(c)}`} title={`Delete column ${colToLetter(c)}`} onClick={(e) => { e.stopPropagation(); commit(deleteCols(latest.current, c)); }}>
                      <X size={10} />
                    </button>
                  )}
                  {!readOnly && <span className="sheet-col-resize" role="separator" aria-orientation="vertical" aria-label={`Width of column ${colToLetter(c)}`} onPointerDown={(e) => startResize(c, e)} onDoubleClick={(e) => { e.stopPropagation(); fitColumn(c); }} onClick={(e) => e.stopPropagation()} title="Drag to widen · double-click to fit" />}
                </div>
              );
            })}

            {Array.from({ length: rows }).map((_, r) => {
              const frozenRow = r < freezeRows;
              const rowOn = r >= range.r0 && r <= range.r1;
              return (
                <React.Fragment key={`row-${r}`}>
                  <div
                    className="sheet-header-cell"
                    data-on={rowOn ? '' : undefined}
                    role="rowheader"
                    onClick={(e) => pickRow(r, e)}
                    style={frozenRow ? { position: 'sticky', left: 0, top: ROW_HEIGHT + r * ROW_HEIGHT, zIndex: 3 } : { position: 'sticky', left: 0, zIndex: 1 }}
                  >
                    <span>{r + 1}</span>
                    {!readOnly && rows > 1 && (
                      <button type="button" className="sheet-header-delete" aria-label={`Delete row ${r + 1}`} title={`Delete row ${r + 1}`} onClick={(e) => { e.stopPropagation(); commit(deleteRows(latest.current, r)); }}>
                        <X size={10} />
                      </button>
                    )}
                  </div>
                  {Array.from({ length: cols }).map((_, c) => {
                    const id = cellId(r, c);
                    const isFocus = focusId === id;
                    const isEditing = editingCell === id;
                    const evaluated = computed[id];
                    const cellStyle = styles[id];
                    const inSel = many && inRange(range, r, c);
                    const isMatch = matches.length > 0 && matches.includes(id);
                    const sticky: React.CSSProperties = {};
                    if (frozenRow) {
                      sticky.position = 'sticky';
                      sticky.top = ROW_HEIGHT + r * ROW_HEIGHT;
                      sticky.zIndex = 1;
                    }
                    if (c < freezeCols) {
                      sticky.position = 'sticky';
                      sticky.left = leftOf(c);
                      sticky.zIndex = 1;
                    }
                    const numeric = looksNumeric(evaluated);
                    const align = cellStyle?.align ?? (numeric && !showFormulas ? 'right' : undefined);
                    const decoration = [cellStyle?.underline ? 'underline' : '', cellStyle?.strike ? 'line-through' : ''].filter(Boolean).join(' ');
                    return (
                      <div
                        key={id}
                        data-cell={id}
                        role="gridcell"
                        aria-selected={inSel || isFocus}
                        className="sheet-cell"
                        data-selected={isFocus || undefined}
                        data-in-range={inSel || undefined}
                        data-match={isMatch || undefined}
                        data-error={evaluated?.error || undefined}
                        data-wrap={cellStyle?.wrap || undefined}
                        onPointerDown={(e) => pickCell(id, e)}
                        onPointerEnter={() => {
                          if (dragging.current) setFocusId(id);
                        }}
                        onDoubleClick={() => startEdit(id)}
                        style={{
                          ...sticky,
                          fontWeight: cellStyle?.bold ? 700 : undefined,
                          fontStyle: cellStyle?.italic ? 'italic' : undefined,
                          textDecoration: decoration || undefined,
                          color: cellStyle?.color || undefined,
                          justifyContent: align === 'right' ? 'flex-end' : align === 'center' ? 'center' : undefined,
                          backgroundColor: cellStyle?.fill ? `color-mix(in srgb, ${cellStyle.fill} 24%, var(--bg-card))` : undefined,
                        }}
                      >
                        {isEditing ? (
                          <input aria-label="Cell value" autoFocus value={editDraft} onChange={(e) => setEditDraft(e.target.value)} onKeyDown={handleEditKeyDown} onBlur={commitEdit} className="sheet-cell-input" />
                        ) : (
                          <span className="sheet-cell-value" style={{ textAlign: align }}>
                            {showFormulas ? (cells[id] ?? '') : formatCell(evaluated, cellStyle)}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </React.Fragment>
              );
            })}
          </div>
        </ContextMenuTrigger>
        {!readOnly && (
          <ContextMenuContent>
            <DropdownMenuItem onClick={() => void cut()}>
              Cut <DropdownMenuShortcut>{shortcutLabel('Mod+X')}</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => void copy()}>
              Copy <DropdownMenuShortcut>{shortcutLabel('Mod+C')}</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => void paste()}>
              Paste <DropdownMenuShortcut>{shortcutLabel('Mod+V')}</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => void paste(true)}>
              Paste values only <DropdownMenuShortcut>{shortcutLabel('Mod+Shift+V')}</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => apply((d, r) => ({ data: insertRows(d, r.r0, selRows), range: r }))}>Insert {selRows === 1 ? '1 row' : `${selRows} rows`} above</DropdownMenuItem>
            <DropdownMenuItem onClick={() => apply((d, r) => ({ data: insertRows(d, r.r1 + 1, selRows), range: { ...r, r0: r.r1 + 1, r1: r.r1 + selRows } }))}>Insert {selRows === 1 ? '1 row' : `${selRows} rows`} below</DropdownMenuItem>
            <DropdownMenuItem onClick={() => apply((d, r) => ({ data: insertCols(d, r.c0, selCols), range: r }))}>Insert {selCols === 1 ? '1 column' : `${selCols} columns`} left</DropdownMenuItem>
            <DropdownMenuItem onClick={() => apply((d, r) => ({ data: insertCols(d, r.c1 + 1, selCols), range: { ...r, c0: r.c1 + 1, c1: r.c1 + selCols } }))}>Insert {selCols === 1 ? '1 column' : `${selCols} columns`} right</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem disabled={selRows >= rows} onClick={() => apply((d, r) => deleteRows(d, r.r0, selRows))}>Delete {selRows === 1 ? `row ${range.r0 + 1}` : `rows ${range.r0 + 1}–${range.r1 + 1}`}</DropdownMenuItem>
            <DropdownMenuItem disabled={selCols >= cols} onClick={() => apply((d, r) => deleteCols(d, r.c0, selCols))}>Delete {selCols === 1 ? `column ${colToLetter(range.c0)}` : `columns ${colToLetter(range.c0)}–${colToLetter(range.c1)}`}</DropdownMenuItem>
            <DropdownMenuItem onClick={() => apply((d, r) => clearRange(d, r, 'values'))}>
              Clear values <DropdownMenuShortcut>Delete</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => apply((d, r) => clearRange(d, r, 'formats'))}>Clear formatting</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem disabled={selRows < 2} onClick={() => apply((d, r) => sortRange(d, r, parseCellId(focusId)?.col ?? r.c0, 'asc'))}>Sort range A → Z</DropdownMenuItem>
            <DropdownMenuItem disabled={selRows < 2} onClick={() => apply((d, r) => sortRange(d, r, parseCellId(focusId)?.col ?? r.c0, 'desc'))}>Sort range Z → A</DropdownMenuItem>
          </ContextMenuContent>
        )}
      </ContextMenu>

      <div className="sheet-status" aria-live="polite">
        {notice ? (
          <span>{notice}</span>
        ) : many && stats.filled > 0 ? (
          <>
            {stats.count > 0 && (
              <>
                <span>Sum: {fmt(stats.sum)}</span>
                <span>Average: {fmt(stats.average)}</span>
                <span>Min: {fmt(stats.min)}</span>
                <span>Max: {fmt(stats.max)}</span>
              </>
            )}
            <span>Count: {stats.filled}</span>
          </>
        ) : (
          <span className="sheet-status-hint">Start a cell with “=” for a formula, such as =SUM(A1:A3). Shift+click or drag to pick a range.</span>
        )}
      </div>
    </div>
  );
});
