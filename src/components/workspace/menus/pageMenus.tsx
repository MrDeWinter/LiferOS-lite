import React from 'react';
import type { Editor } from '@tiptap/core';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  ArrowDownAZ,
  ArrowUpAZ,
  Baseline,
  Bold,
  CalendarDays,
  CheckSquare,
  ClipboardCopy,
  ClipboardPaste,
  ClipboardType,
  Code2,
  Columns3,
  Copy,
  Eraser,
  FileCode,
  FileDown,
  FileSearch,
  FileSpreadsheet,
  FileText,
  FileUp,
  Film,
  Globe2,
  Hash,
  Heading1,
  Heading2,
  Heading3,
  Highlighter,
  History,
  Image as ImageIcon,
  Indent,
  Info,
  Italic,
  Keyboard,
  Layers,
  Link2,
  List,
  ListOrdered,
  ListTree,
  Maximize2,
  MessageSquare,
  MessageSquarePlus,
  Minus,
  Outdent,
  Pencil,
  Pilcrow,
  Play,
  Presentation,
  Printer,
  Quote,
  Redo2,
  Ruler,
  Scissors,
  Search,
  Shapes,
  SpellCheck,
  Strikethrough,
  Subscript,
  Superscript,
  Table,
  Table2,
  Trash2,
  Type,
  Underline,
  Undo2,
  WrapText,
  ZoomIn,
  ZoomOut,
  SeparatorHorizontal,
  BookOpen,
  Eye,
  CaseSensitive,
} from 'lucide-react';
import type { MenuDef, MenuEntry } from './MenuBar';
import type { DocumentNote, SlideLayout, SlideTheme, CellNumberFormat } from '../../../types';
import type { SheetHandle } from '../SheetGrid';
import { SHEET_COLOURS } from '../SheetGrid';
import type { SlideDeckHandle, SlideDeckState } from '../SlideDeckEditor';
import { SHEET_FUNCTIONS, colToLetter } from '../../../lib/spreadsheet';
import { allHave, clearRange, deleteCols, deleteRows, insertCols, insertRows, rangeLabel, removeDuplicateRows, sortRange, styleRange, trimRange, usedRange, type CellRange } from '../../../lib/sheetOps';
import { LAYOUT_LABELS, SHAPE_KINDS, SHAPE_LABELS, SLIDE_LAYOUTS, THEME_PRESETS } from '../../../lib/slides';
import { activeRegion } from '../../../lib/region';

const sep: MenuEntry = { kind: 'separator' };
const swatch = (color: string) => <span className="office-swatch" style={{ background: color }} />;

/** Colours for text and highlights, as Google Docs offers them (readable in the light and the dark look). */
export const TEXT_COLOURS: { label: string; value: string }[] = [
  { label: 'Red', value: '#E5484D' },
  { label: 'Orange', value: '#F76B15' },
  { label: 'Amber', value: '#D9A100' },
  { label: 'Green', value: '#30A46C' },
  { label: 'Teal', value: '#12A594' },
  { label: 'Blue', value: '#0090FF' },
  { label: 'Indigo', value: '#5E6AD2' },
  { label: 'Purple', value: '#8E4EC6' },
  { label: 'Pink', value: '#D6409F' },
  { label: 'Grey', value: '#8B8D98' },
];
export const HIGHLIGHTS: { label: string; value: string }[] = [
  { label: 'Yellow', value: '#FFF3A3' },
  { label: 'Green', value: '#C9F2D2' },
  { label: 'Blue', value: '#CDE8FF' },
  { label: 'Pink', value: '#FFD6EC' },
  { label: 'Orange', value: '#FFE0C2' },
  { label: 'Purple', value: '#E6DAFF' },
  { label: 'Grey', value: '#E4E4E7' },
];
const FONT_SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 60, 72];
const ZOOMS = [50, 75, 90, 100, 110, 125, 150, 200];

// ---- What every page shares -----------------------------------------------------------------------------------------

export interface CommonMenuCtx {
  doc: DocumentNote;
  kind: 'doc' | 'sheet' | 'slides';
  canEdit: boolean;
  isOwner: boolean;
  /** File → Move to (the notebooks' own submenu), or null when the page isn't the person's. */
  moveTo: React.ReactNode | null;
  removeLabel: string;
  newPage: (kind: 'doc' | 'sheet' | 'slides') => void;
  duplicate: () => void;
  rename: () => void;
  remove: () => void;
  importFile: () => void;
  importGoogle: () => void;
  exportGoogle: () => void;
  download: (format: 'docx' | 'pdf' | 'html' | 'md' | 'txt' | 'xlsx' | 'csv' | 'tsv' | 'outline') => void;
  print: () => void;
  pageSetup: () => void;
  details: () => void;
  saveVersion: () => void;
  versionHistory: () => void;
  openSearch: () => void;
  openShortcuts: () => void;
  about: () => void;
  showModules: boolean;
  toggleModules: () => void;
  fullScreen: () => void;
  isFullScreen: boolean;
  zoom: number;
  setZoom: (zoom: number) => void;
}

const newMenu = (c: CommonMenuCtx): MenuEntry => ({
  kind: 'sub',
  id: 'new',
  label: 'New',
  icon: <FileText size={13} />,
  items: [
    { id: 'new-doc', label: 'Document', icon: <FileText size={13} />, onSelect: () => c.newPage('doc'), keywords: 'page word' },
    { id: 'new-sheet', label: 'Spreadsheet', icon: <Table size={13} />, onSelect: () => c.newPage('sheet'), keywords: 'excel sheet' },
    { id: 'new-slides', label: 'Presentation', icon: <Presentation size={13} />, onSelect: () => c.newPage('slides'), keywords: 'slides deck powerpoint' },
  ],
});

const zoomMenu = (c: CommonMenuCtx): MenuEntry => ({
  kind: 'sub',
  id: 'zoom',
  label: `Zoom (${c.zoom}%)`,
  icon: <ZoomIn size={13} />,
  items: [
    { id: 'zoom-in', label: 'Zoom in', icon: <ZoomIn size={13} />, shortcut: 'Mod+Alt+=', onSelect: () => c.setZoom(Math.min(200, c.zoom + 10)) },
    { id: 'zoom-out', label: 'Zoom out', icon: <ZoomOut size={13} />, shortcut: 'Mod+Alt+-', onSelect: () => c.setZoom(Math.max(50, c.zoom - 10)) },
    sep,
    ...ZOOMS.map((z) => ({ id: `zoom-${z}`, label: `${z}%`, checked: c.zoom === z, onSelect: () => c.setZoom(z) })),
  ],
});

const helpMenu = (c: CommonMenuCtx): MenuDef => ({
  id: 'help',
  label: 'Help',
  items: [
    { id: 'search-menus', label: 'Search the menus', icon: <Search size={13} />, shortcut: 'Alt+/', onSelect: c.openSearch, keywords: 'find command help' },
    { id: 'shortcuts', label: 'Keyboard shortcuts', icon: <Keyboard size={13} />, shortcut: 'Mod+/', onSelect: c.openShortcuts, keywords: 'keys' },
    sep,
    { id: 'about', label: 'About the Workspace', icon: <Info size={13} />, onSelect: c.about },
  ],
});

const fileTail = (c: CommonMenuCtx): MenuEntry[] => [
  sep,
  { id: 'print', label: 'Print', icon: <Printer size={13} />, shortcut: 'Mod+P', onSelect: c.print, keywords: 'pdf paper' },
  { id: 'details', label: 'Details', icon: <Info size={13} />, onSelect: c.details, keywords: 'properties info words created' },
  sep,
  { id: 'remove', label: c.removeLabel, icon: <Trash2 size={13} />, danger: true, onSelect: c.remove, keywords: 'delete trash bin' },
];

const fileHead = (c: CommonMenuCtx): MenuEntry[] => [
  newMenu(c),
  { id: 'copy', label: 'Make a copy', icon: <Copy size={13} />, onSelect: c.duplicate, keywords: 'duplicate' },
  { id: 'rename', label: 'Rename', icon: <Pencil size={13} />, onSelect: c.rename, disabled: !c.canEdit, keywords: 'title name' },
  ...(c.moveTo ? [{ kind: 'custom' as const, id: 'move', node: c.moveTo }] : []),
];

// ---- Documents ------------------------------------------------------------------------------------------------------

export interface DocMenuCtx extends CommonMenuCtx {
  editor: Editor | null;
  mode: 'editing' | 'viewing';
  setMode: (m: 'editing' | 'viewing') => void;
  viewOnly: boolean;
  find: (replace: boolean) => void;
  insertImage: () => void;
  insertImageUrl: () => void;
  insertGif: () => void;
  /** Stage 24: one of the person's worlds shown live. */
  insertWorld: () => void;
  insertTable: (rows: number, cols: number) => void;
  insertTableCustom: () => void;
  insertLink: () => void;
  insertSpecial: () => void;
  insertToc: () => void;
  insertDate: () => void;
  comment: () => void;
  modules: { label: string; icon: React.ReactNode; add: () => void }[];
  cut: () => void;
  copy: () => void;
  paste: () => void;
  pastePlain: () => void;
  showComments: boolean;
  toggleComments: () => void;
  allComments: () => void;
  outlineOpen: boolean;
  toggleOutline: () => void;
  nonPrinting: boolean;
  toggleNonPrinting: () => void;
  spellcheck: boolean;
  toggleSpellcheck: () => void;
  wordCount: () => void;
  fonts: () => void;
  changeCase: (to: 'lower' | 'upper' | 'title' | 'sentence') => void;
}

/** What an editor answers, or the fallback while it's being made or let go. */
function ask<T>(read: () => T, fallback: T): T {
  try {
    return read();
  } catch {
    return fallback;
  }
}

export function docMenus(c: DocMenuCtx): MenuDef[] {
  const e = c.editor && !c.editor.isDestroyed ? c.editor : null;
  const can = c.canEdit && c.mode === 'editing' && !!e;
  const run = (f: (chain: ReturnType<Editor['chain']>) => ReturnType<Editor['chain']>) => () => {
    if (e) f(e.chain().focus()).run();
  };
  const active = (name: string, attrs?: Record<string, unknown>) => ask(() => !!e?.isActive(name, attrs), false);
  const inTable = active('table');
  const textStyle = ask(() => (e?.getAttributes('textStyle') ?? {}) as Record<string, unknown>, {} as Record<string, unknown>);
  const fontSize = parseFloat(String(textStyle.fontSize ?? '')) || 16;
  const stepSize = (dir: 1 | -1) => {
    const next = dir > 0 ? FONT_SIZES.find((s) => s > fontSize) ?? 96 : [...FONT_SIZES].reverse().find((s) => s < fontSize) ?? 6;
    return run((ch) => ch.setFontSize(`${next}px`));
  };
  const blockAttr = (key: string) =>
    ask(() => {
      if (!e) return undefined;
      const { $from } = e.state.selection;
      for (let d = $from.depth; d > 0; d--) {
        const node = $from.node(d);
        if (node.type.name === 'paragraph' || node.type.name === 'heading') return node.attrs[key];
      }
      return undefined;
    }, undefined);
  const align = (blockAttr('textAlign') as string | null) ?? 'left';
  const lineHeight = blockAttr('lineHeight') as number | null;

  return [
    {
      id: 'file',
      label: 'File',
      items: () => [
        ...fileHead(c),
        sep,
        {
          kind: 'sub',
          id: 'import',
          label: 'Import',
          icon: <FileUp size={13} />,
          items: [
            { id: 'import-file', label: 'From a file (Word, web page, Markdown, text)…', icon: <FileUp size={13} />, onSelect: c.importFile, keywords: 'open upload docx word md html txt' },
            { id: 'import-google', label: 'From Google Docs…', icon: <FileText size={13} />, onSelect: c.importGoogle, keywords: 'drive gdocs' },
          ],
        },
        {
          kind: 'sub',
          id: 'download',
          label: 'Download',
          icon: <FileDown size={13} />,
          items: [
            { id: 'dl-docx', label: 'Microsoft Word (.docx)', icon: <FileText size={13} />, onSelect: () => c.download('docx'), keywords: 'export word docx' },
            { id: 'dl-pdf', label: 'PDF document (.pdf)', icon: <Printer size={13} />, onSelect: () => c.download('pdf'), keywords: 'export pdf' },
            { id: 'dl-html', label: 'Web page (.html)', icon: <FileCode size={13} />, onSelect: () => c.download('html'), keywords: 'export html' },
            { id: 'dl-md', label: 'Markdown (.md)', icon: <FileCode size={13} />, onSelect: () => c.download('md'), keywords: 'export markdown' },
            { id: 'dl-txt', label: 'Plain text (.txt)', icon: <FileText size={13} />, onSelect: () => c.download('txt'), keywords: 'export text' },
          ],
        },
        { id: 'export-google', label: c.doc.googleFile?.kind === 'document' ? 'Export to Google Docs (update)…' : 'Export to Google Docs…', icon: <FileUp size={13} />, onSelect: c.exportGoogle, keywords: 'drive gdocs share' },
        sep,
        { id: 'save-version', label: 'Save a version', icon: <History size={13} />, shortcut: 'Mod+S', onSelect: c.saveVersion, disabled: !c.canEdit, keywords: 'snapshot' },
        { id: 'history', label: 'Version history', icon: <History size={13} />, shortcut: 'Mod+Alt+Shift+H', onSelect: c.versionHistory, keywords: 'revisions restore' },
        { id: 'page-setup', label: 'Page setup…', icon: <Ruler size={13} />, onSelect: c.pageSetup, disabled: !c.canEdit, keywords: 'paper margins orientation landscape a4 letter' },
        ...fileTail(c),
      ],
    },
    {
      id: 'edit',
      label: 'Edit',
      items: () => [
        { id: 'undo', label: 'Undo', icon: <Undo2 size={13} />, shortcut: 'Mod+Z', disabled: !can || !ask(() => !!e?.can().undo(), false), onSelect: run((ch) => ch.undo()) },
        { id: 'redo', label: 'Redo', icon: <Redo2 size={13} />, shortcut: 'Mod+Y', disabled: !can || !ask(() => !!e?.can().redo(), false), onSelect: run((ch) => ch.redo()) },
        sep,
        { id: 'cut', label: 'Cut', icon: <Scissors size={13} />, shortcut: 'Mod+X', disabled: !can, onSelect: c.cut },
        { id: 'copy-text', label: 'Copy', icon: <ClipboardCopy size={13} />, shortcut: 'Mod+C', disabled: !e, onSelect: c.copy },
        { id: 'paste', label: 'Paste', icon: <ClipboardPaste size={13} />, shortcut: 'Mod+V', disabled: !can, onSelect: c.paste },
        { id: 'paste-plain', label: 'Paste without formatting', icon: <ClipboardType size={13} />, shortcut: 'Mod+Shift+V', disabled: !can, onSelect: c.pastePlain },
        sep,
        { id: 'select-all', label: 'Select all', icon: <CheckSquare size={13} />, shortcut: 'Mod+A', disabled: !e, onSelect: run((ch) => ch.selectAll()) },
        { id: 'delete-sel', label: 'Delete', icon: <Trash2 size={13} />, disabled: !can || !!e?.state.selection.empty, onSelect: run((ch) => ch.deleteSelection()) },
        sep,
        { id: 'find', label: 'Find', icon: <FileSearch size={13} />, shortcut: 'Mod+F', onSelect: () => c.find(false) },
        { id: 'find-replace', label: 'Find and replace', icon: <FileSearch size={13} />, shortcut: 'Mod+H', disabled: !can, onSelect: () => c.find(true) },
      ],
    },
    {
      id: 'view',
      label: 'View',
      items: () => [
        {
          kind: 'sub',
          id: 'mode',
          label: 'Mode',
          icon: <Eye size={13} />,
          items: [
            { id: 'mode-edit', label: c.viewOnly ? 'Editing (shared with you to view)' : 'Editing', checked: c.mode === 'editing', disabled: c.viewOnly, onSelect: () => c.setMode('editing') },
            { id: 'mode-view', label: 'Viewing (read only)', checked: c.mode === 'viewing', onSelect: () => c.setMode('viewing') },
          ],
        },
        sep,
        { id: 'show-comments', label: 'Comments in the margin', icon: <MessageSquare size={13} />, checked: c.showComments, shortcut: 'Mod+Alt+Shift+A', onSelect: c.toggleComments },
        { id: 'show-outline', label: 'Document outline', icon: <ListTree size={13} />, checked: c.outlineOpen, shortcut: 'Mod+Alt+A', onSelect: c.toggleOutline, keywords: 'headings navigation' },
        { id: 'show-nonprinting', label: 'Non-printing characters', icon: <Pilcrow size={13} />, checked: c.nonPrinting, shortcut: 'Mod+Shift+P', onSelect: c.toggleNonPrinting, keywords: 'pilcrow paragraph marks' },
        { id: 'show-modules', label: 'Live modules', icon: <Columns3 size={13} />, checked: c.showModules, onSelect: c.toggleModules },
        sep,
        zoomMenu(c),
        { id: 'full-screen', label: c.isFullScreen ? 'Leave full screen' : 'Full screen', icon: <Maximize2 size={13} />, shortcut: 'Mod+Shift+F', onSelect: c.fullScreen, keywords: 'focus distraction' },
      ],
    },
    {
      id: 'insert',
      label: 'Insert',
      items: () => [
        {
          kind: 'sub',
          id: 'insert-image',
          label: 'Image',
          icon: <ImageIcon size={13} />,
          disabled: !can,
          items: [
            { id: 'image-upload', label: 'Upload from this computer…', icon: <FileUp size={13} />, onSelect: c.insertImage, keywords: 'picture photo' },
            { id: 'image-url', label: 'By address (URL)…', icon: <Link2 size={13} />, onSelect: c.insertImageUrl, keywords: 'picture web link' },
          ],
        },
        { id: 'insert-gif', label: 'GIF…', icon: <Film size={13} />, disabled: !can, onSelect: c.insertGif, keywords: 'giphy animation' },
        { id: 'insert-world', label: 'World…', icon: <Globe2 size={13} />, disabled: !can, onSelect: c.insertWorld, keywords: 'worlds map card story timeline module' },
        {
          kind: 'sub',
          id: 'insert-table',
          label: 'Table',
          icon: <Table2 size={13} />,
          disabled: !can,
          items: [
            ...[
              [2, 2],
              [3, 3],
              [4, 4],
              [3, 5],
              [5, 5],
            ].map(([r, col]) => ({ id: `table-${r}x${col}`, label: `${r} rows × ${col} columns`, onSelect: () => c.insertTable(r, col) })),
            sep,
            { id: 'table-custom', label: 'Choose a size…', onSelect: c.insertTableCustom },
          ],
        },
        { id: 'insert-link', label: 'Link…', icon: <Link2 size={13} />, shortcut: 'Mod+K', disabled: !can, onSelect: c.insertLink, keywords: 'url hyperlink' },
        { id: 'insert-comment', label: 'Comment', icon: <MessageSquarePlus size={13} />, shortcut: 'Mod+Alt+M', disabled: !c.canEdit || !e || e.state.selection.empty, onSelect: c.comment, keywords: 'note review' },
        sep,
        { id: 'insert-hr', label: 'Horizontal line', icon: <Minus size={13} />, disabled: !can, onSelect: run((ch) => ch.setHorizontalRule()), keywords: 'rule divider' },
        { id: 'insert-break', label: 'Page break', icon: <SeparatorHorizontal size={13} />, shortcut: 'Mod+Enter', disabled: !can, onSelect: run((ch) => ch.setPageBreak()) },
        { id: 'insert-callout', label: 'Callout', icon: <Quote size={13} />, disabled: !can, onSelect: run((ch) => ch.wrapIn('callout', { icon: '💡' })), keywords: 'tip note box' },
        { id: 'insert-quote', label: 'Quote', icon: <Quote size={13} />, disabled: !can, onSelect: run((ch) => ch.toggleBlockquote()) },
        { id: 'insert-code', label: 'Code block', icon: <Code2 size={13} />, disabled: !can, onSelect: run((ch) => ch.toggleCodeBlock()) },
        { id: 'insert-checklist', label: 'Checklist', icon: <CheckSquare size={13} />, disabled: !can, onSelect: run((ch) => ch.toggleTaskList()), keywords: 'to-do tasks' },
        sep,
        { id: 'insert-date', label: 'Today’s date', icon: <CalendarDays size={13} />, disabled: !can, onSelect: c.insertDate },
        { id: 'insert-special', label: 'Special characters…', icon: <Hash size={13} />, disabled: !can, onSelect: c.insertSpecial, keywords: 'symbols copyright arrow' },
        { id: 'insert-toc', label: 'Table of contents', icon: <BookOpen size={13} />, disabled: !can, onSelect: c.insertToc, keywords: 'toc headings' },
        ...(c.modules.length
          ? [
              sep,
              {
                kind: 'sub' as const,
                id: 'insert-module',
                label: 'Live module',
                icon: <Columns3 size={13} />,
                items: c.modules.map((m, i) => ({ id: `module-${i}`, label: m.label, icon: m.icon, onSelect: m.add })),
              },
            ]
          : []),
      ],
    },
    {
      id: 'format',
      label: 'Format',
      items: () => [
        {
          kind: 'sub',
          id: 'format-text',
          label: 'Text',
          icon: <Type size={13} />,
          disabled: !can,
          items: [
            { id: 'bold', label: 'Bold', icon: <Bold size={13} />, shortcut: 'Mod+B', checked: active('bold'), onSelect: run((ch) => ch.toggleBold()) },
            { id: 'italic', label: 'Italic', icon: <Italic size={13} />, shortcut: 'Mod+I', checked: active('italic'), onSelect: run((ch) => ch.toggleItalic()) },
            { id: 'underline', label: 'Underline', icon: <Underline size={13} />, shortcut: 'Mod+U', checked: active('underline'), onSelect: run((ch) => ch.toggleUnderline()) },
            { id: 'strike', label: 'Strikethrough', icon: <Strikethrough size={13} />, shortcut: 'Mod+Shift+S', checked: active('strike'), onSelect: run((ch) => ch.toggleStrike()) },
            { id: 'superscript', label: 'Superscript', icon: <Superscript size={13} />, shortcut: 'Mod+.', checked: active('superscript'), onSelect: run((ch) => ch.toggleSuperscript()) },
            { id: 'subscript', label: 'Subscript', icon: <Subscript size={13} />, shortcut: 'Mod+,', checked: active('subscript'), onSelect: run((ch) => ch.toggleSubscript()) },
            { id: 'code-mark', label: 'Code', icon: <Code2 size={13} />, shortcut: 'Mod+E', checked: active('code'), onSelect: run((ch) => ch.toggleCode()) },
            sep,
            { id: 'size-up', label: 'Larger', shortcut: 'Mod+Shift+.', onSelect: stepSize(1), keywords: 'font size increase' },
            { id: 'size-down', label: 'Smaller', shortcut: 'Mod+Shift+,', onSelect: stepSize(-1), keywords: 'font size decrease' },
            {
              kind: 'sub',
              id: 'size',
              label: `Size (${Math.round(fontSize)})`,
              items: [
                { id: 'size-default', label: 'Normal', checked: !textStyle.fontSize, onSelect: run((ch) => ch.unsetFontSize()) },
                ...FONT_SIZES.map((s) => ({ id: `size-${s}`, label: String(s), checked: Math.round(fontSize) === s && !!textStyle.fontSize, onSelect: run((ch) => ch.setFontSize(`${s}px`)) })),
              ],
            },
            {
              kind: 'sub',
              id: 'case',
              label: 'Capitalisation',
              icon: <CaseSensitive size={13} />,
              items: [
                { id: 'case-lower', label: 'lowercase', onSelect: () => c.changeCase('lower') },
                { id: 'case-upper', label: 'UPPERCASE', onSelect: () => c.changeCase('upper') },
                { id: 'case-title', label: 'Title Case', onSelect: () => c.changeCase('title') },
                { id: 'case-sentence', label: 'Sentence case', onSelect: () => c.changeCase('sentence') },
              ],
            },
          ],
        },
        {
          kind: 'sub',
          id: 'styles',
          label: 'Paragraph styles',
          icon: <Pilcrow size={13} />,
          disabled: !can,
          items: [
            { id: 'style-normal', label: 'Normal text', shortcut: 'Mod+Alt+0', checked: active('paragraph') && !active('heading'), onSelect: run((ch) => ch.setParagraph()) },
            { id: 'style-h1', label: 'Heading 1', icon: <Heading1 size={13} />, shortcut: 'Mod+Alt+1', checked: active('heading', { level: 1 }), onSelect: run((ch) => ch.toggleHeading({ level: 1 })) },
            { id: 'style-h2', label: 'Heading 2', icon: <Heading2 size={13} />, shortcut: 'Mod+Alt+2', checked: active('heading', { level: 2 }), onSelect: run((ch) => ch.toggleHeading({ level: 2 })) },
            { id: 'style-h3', label: 'Heading 3', icon: <Heading3 size={13} />, shortcut: 'Mod+Alt+3', checked: active('heading', { level: 3 }), onSelect: run((ch) => ch.toggleHeading({ level: 3 })) },
            { id: 'style-quote', label: 'Quote', icon: <Quote size={13} />, checked: active('blockquote'), onSelect: run((ch) => ch.toggleBlockquote()) },
            { id: 'style-code', label: 'Code block', icon: <Code2 size={13} />, checked: active('codeBlock'), onSelect: run((ch) => ch.toggleCodeBlock()) },
          ],
        },
        {
          kind: 'sub',
          id: 'align',
          label: 'Align & indent',
          icon: <AlignLeft size={13} />,
          disabled: !can,
          items: [
            { id: 'align-left', label: 'Left', icon: <AlignLeft size={13} />, shortcut: 'Mod+Shift+L', checked: align === 'left', onSelect: run((ch) => ch.setTextAlign('left')) },
            { id: 'align-center', label: 'Centre', icon: <AlignCenter size={13} />, shortcut: 'Mod+Shift+E', checked: align === 'center', onSelect: run((ch) => ch.setTextAlign('center')), keywords: 'center middle' },
            { id: 'align-right', label: 'Right', icon: <AlignRight size={13} />, shortcut: 'Mod+Shift+R', checked: align === 'right', onSelect: run((ch) => ch.setTextAlign('right')) },
            { id: 'align-justify', label: 'Justified', icon: <AlignJustify size={13} />, shortcut: 'Mod+Shift+J', checked: align === 'justify', onSelect: run((ch) => ch.setTextAlign('justify')) },
            sep,
            { id: 'indent-more', label: 'Increase indent', icon: <Indent size={13} />, shortcut: 'Mod+]', onSelect: run((ch) => ch.changeIndent(1)) },
            { id: 'indent-less', label: 'Decrease indent', icon: <Outdent size={13} />, shortcut: 'Mod+[', onSelect: run((ch) => ch.changeIndent(-1)) },
          ],
        },
        {
          kind: 'sub',
          id: 'spacing',
          label: 'Line spacing',
          icon: <WrapText size={13} />,
          disabled: !can,
          items: [
            { id: 'spacing-default', label: 'The page’s own', checked: !lineHeight, onSelect: run((ch) => ch.setParagraphSpacing(null)) },
            ...[
              [1, 'Single'],
              [1.15, '1.15'],
              [1.5, '1.5'],
              [2, 'Double'],
            ].map(([v, label]) => ({ id: `spacing-${v}`, label: String(label), checked: lineHeight === v, onSelect: run((ch) => ch.setParagraphSpacing(Number(v))) })),
          ],
        },
        {
          kind: 'sub',
          id: 'lists',
          label: 'Bullets & numbering',
          icon: <List size={13} />,
          disabled: !can,
          items: [
            { id: 'list-bullet', label: 'Bulleted list', icon: <List size={13} />, shortcut: 'Mod+Shift+8', checked: active('bulletList'), onSelect: run((ch) => ch.toggleBulletList()) },
            { id: 'list-number', label: 'Numbered list', icon: <ListOrdered size={13} />, shortcut: 'Mod+Shift+7', checked: active('orderedList'), onSelect: run((ch) => ch.toggleOrderedList()) },
            { id: 'list-check', label: 'Checklist', icon: <CheckSquare size={13} />, shortcut: 'Mod+Shift+9', checked: active('taskList'), onSelect: run((ch) => ch.toggleTaskList()) },
          ],
        },
        {
          kind: 'sub',
          id: 'text-colour',
          label: 'Text colour',
          icon: <Baseline size={13} />,
          disabled: !can,
          items: [
            { id: 'colour-none', label: 'Automatic', checked: !textStyle.color, onSelect: run((ch) => ch.unsetColor()) },
            ...TEXT_COLOURS.map((col) => ({ id: `colour-${col.label}`, label: col.label, icon: swatch(col.value), checked: textStyle.color === col.value, onSelect: run((ch) => ch.setColor(col.value)) })),
          ],
        },
        {
          kind: 'sub',
          id: 'highlight',
          label: 'Highlight',
          icon: <Highlighter size={13} />,
          disabled: !can,
          items: [
            { id: 'highlight-none', label: 'None', checked: !textStyle.backgroundColor, onSelect: run((ch) => ch.unsetBackgroundColor()) },
            ...HIGHLIGHTS.map((h) => ({ id: `highlight-${h.label}`, label: h.label, icon: swatch(h.value), checked: textStyle.backgroundColor === h.value, onSelect: run((ch) => ch.setBackgroundColor(h.value)) })),
          ],
        },
        ...(inTable
          ? [
              {
                kind: 'sub' as const,
                id: 'table-format',
                label: 'Table',
                icon: <Table2 size={13} />,
                disabled: !can,
                items: [
                  { id: 'row-above', label: 'Insert row above', onSelect: run((ch) => ch.addRowBefore()) },
                  { id: 'row-below', label: 'Insert row below', onSelect: run((ch) => ch.addRowAfter()) },
                  { id: 'col-left', label: 'Insert column left', onSelect: run((ch) => ch.addColumnBefore()) },
                  { id: 'col-right', label: 'Insert column right', onSelect: run((ch) => ch.addColumnAfter()) },
                  sep,
                  { id: 'row-delete', label: 'Delete row', onSelect: run((ch) => ch.deleteRow()) },
                  { id: 'col-delete', label: 'Delete column', onSelect: run((ch) => ch.deleteColumn()) },
                  { id: 'table-delete', label: 'Delete table', danger: true, onSelect: run((ch) => ch.deleteTable()) },
                  sep,
                  { id: 'cells-merge', label: 'Merge cells', disabled: !ask(() => !!e?.can().mergeCells(), false), onSelect: run((ch) => ch.mergeCells()) },
                  { id: 'cells-split', label: 'Split cell', disabled: !ask(() => !!e?.can().splitCell(), false), onSelect: run((ch) => ch.splitCell()) },
                  { id: 'header-row', label: 'Header row', onSelect: run((ch) => ch.toggleHeaderRow()) },
                ],
              },
            ]
          : []),
        sep,
        { id: 'clear-format', label: 'Clear formatting', icon: <Eraser size={13} />, shortcut: 'Mod+\\', disabled: !can, onSelect: run((ch) => ch.unsetAllMarks().clearNodes()) },
        { id: 'page-fonts', label: 'Fonts for this page…', icon: <Type size={13} />, disabled: !c.canEdit, onSelect: c.fonts, keywords: 'typeface heading body' },
      ],
    },
    {
      id: 'tools',
      label: 'Tools',
      items: () => [
        { id: 'word-count', label: 'Word count', icon: <Hash size={13} />, shortcut: 'Mod+Shift+C', onSelect: c.wordCount, keywords: 'characters reading time' },
        { id: 'spelling', label: 'Spelling', icon: <SpellCheck size={13} />, checked: c.spellcheck, onSelect: c.toggleSpellcheck, keywords: 'spell check grammar' },
        sep,
        { id: 'all-comments', label: 'All comments', icon: <MessageSquare size={13} />, onSelect: c.allComments, keywords: 'resolved review' },
        { id: 'outline', label: 'Document outline', icon: <ListTree size={13} />, onSelect: c.toggleOutline },
        { id: 'tools-history', label: 'Version history', icon: <History size={13} />, onSelect: c.versionHistory },
      ],
    },
    helpMenu(c),
  ];
}

// ---- Sheets ---------------------------------------------------------------------------------------------------------

export interface SheetMenuCtx extends CommonMenuCtx {
  sheet: SheetHandle | null;
  range: CellRange;
  focusId: string;
  showFormulaBar: boolean;
  toggleFormulaBar: () => void;
  showFormulas: boolean;
  toggleFormulas: () => void;
  gridlines: boolean;
  toggleGridlines: () => void;
  freeze: (rows: number | null, cols: number | null) => void;
  freezeRows: number;
  freezeCols: number;
  columnStats: () => void;
  say: (text: string) => void;
}

export function sheetMenus(c: SheetMenuCtx): MenuDef[] {
  const s = c.sheet;
  const r = c.range;
  const rows = r.r1 - r.r0 + 1;
  const cols = r.c1 - r.c0 + 1;
  const ro = !c.canEdit;
  const apply = (change: Parameters<SheetHandle['apply']>[0]) => () => s?.apply(change);
  const style = (patch: Parameters<typeof styleRange>[2]) => apply((d, rg) => styleRange(d, rg, patch));
  const toggle = (key: 'bold' | 'italic' | 'underline' | 'strike' | 'wrap') => apply((d, rg) => styleRange(d, rg, { [key]: !allHave(d, rg, key) || undefined }));
  const format = (f: CellNumberFormat) => style({ format: f === 'auto' ? undefined : f, decimals: undefined });
  const focusCol = colToLetter(Math.max(0, Math.min(r.c1, Number.isFinite(r.c0) ? r.c0 : 0)));
  const label = rangeLabel(r);
  const rowsWord = rows === 1 ? '1 row' : `${rows} rows`;
  const colsWord = cols === 1 ? '1 column' : `${cols} columns`;
  const sortSheet = (dir: 'asc' | 'desc') =>
    apply((d, rg) => {
      const used = usedRange(d);
      const from = d.freezeRows || 0;
      return sortRange(d, { r0: from, c0: 0, r1: Math.max(from, used.r1), c1: Math.max(0, used.c1) }, rg.c0, dir);
    });

  return [
    {
      id: 'file',
      label: 'File',
      items: () => [
        ...fileHead(c),
        sep,
        {
          kind: 'sub',
          id: 'import',
          label: 'Import',
          icon: <FileUp size={13} />,
          items: [
            { id: 'import-file', label: 'From a file (Excel, CSV)…', icon: <FileUp size={13} />, onSelect: c.importFile, keywords: 'open upload xlsx csv' },
            { id: 'import-google', label: 'From Google Sheets…', icon: <FileSpreadsheet size={13} />, onSelect: c.importGoogle, keywords: 'drive gsheets' },
          ],
        },
        {
          kind: 'sub',
          id: 'download',
          label: 'Download',
          icon: <FileDown size={13} />,
          items: [
            { id: 'dl-xlsx', label: 'Microsoft Excel (.xlsx)', icon: <FileSpreadsheet size={13} />, onSelect: () => c.download('xlsx'), keywords: 'export excel' },
            { id: 'dl-csv', label: 'Comma-separated values (.csv)', icon: <FileText size={13} />, onSelect: () => c.download('csv'), keywords: 'export csv' },
            { id: 'dl-tsv', label: 'Tab-separated values (.tsv)', icon: <FileText size={13} />, onSelect: () => c.download('tsv'), keywords: 'export tsv' },
            { id: 'dl-pdf', label: 'PDF document (.pdf)', icon: <Printer size={13} />, onSelect: () => c.download('pdf'), keywords: 'export pdf' },
          ],
        },
        { id: 'export-google', label: c.doc.googleFile?.kind === 'spreadsheet' ? 'Export to Google Sheets (update)…' : 'Export to Google Sheets…', icon: <FileUp size={13} />, onSelect: c.exportGoogle, keywords: 'drive gsheets' },
        ...fileTail(c),
      ],
    },
    {
      id: 'edit',
      label: 'Edit',
      items: () => [
        { id: 'undo', label: 'Undo', icon: <Undo2 size={13} />, shortcut: 'Mod+Z', disabled: ro || !s?.canUndo(), onSelect: () => s?.undo() },
        { id: 'redo', label: 'Redo', icon: <Redo2 size={13} />, shortcut: 'Mod+Y', disabled: ro || !s?.canRedo(), onSelect: () => s?.redo() },
        sep,
        { id: 'cut', label: 'Cut', icon: <Scissors size={13} />, shortcut: 'Mod+X', disabled: ro, onSelect: () => void s?.cut() },
        { id: 'copy-cells', label: 'Copy', icon: <ClipboardCopy size={13} />, shortcut: 'Mod+C', onSelect: () => void s?.copy() },
        { id: 'paste', label: 'Paste', icon: <ClipboardPaste size={13} />, shortcut: 'Mod+V', disabled: ro, onSelect: () => void s?.paste() },
        { id: 'paste-values', label: 'Paste values only', icon: <ClipboardType size={13} />, shortcut: 'Mod+Shift+V', disabled: ro, onSelect: () => void s?.paste(true) },
        sep,
        { id: 'select-all', label: 'Select all', icon: <CheckSquare size={13} />, shortcut: 'Mod+A', onSelect: () => s?.select({ r0: 0, c0: 0, r1: 10_000, c1: 10_000 }) },
        { id: 'clear-values', label: `Delete values (${label})`, icon: <Eraser size={13} />, disabled: ro, onSelect: apply((d, rg) => clearRange(d, rg, 'values')) },
        sep,
        { id: 'find', label: 'Find', icon: <FileSearch size={13} />, shortcut: 'Mod+F', onSelect: () => s?.openFind(false) },
        { id: 'find-replace', label: 'Find and replace', icon: <FileSearch size={13} />, shortcut: 'Mod+H', disabled: ro, onSelect: () => s?.openFind(true) },
      ],
    },
    {
      id: 'view',
      label: 'View',
      items: () => [
        { id: 'formula-bar', label: 'Formula bar', checked: c.showFormulaBar, onSelect: c.toggleFormulaBar },
        { id: 'show-formulas', label: 'Show formulas', checked: c.showFormulas, shortcut: 'Mod+`', onSelect: c.toggleFormulas },
        { id: 'gridlines', label: 'Gridlines', checked: c.gridlines, disabled: ro, onSelect: c.toggleGridlines },
        { id: 'show-modules', label: 'Live modules', icon: <Columns3 size={13} />, checked: c.showModules, onSelect: c.toggleModules },
        sep,
        {
          kind: 'sub',
          id: 'freeze',
          label: 'Freeze',
          disabled: ro,
          items: [
            { id: 'freeze-r0', label: 'No rows', checked: c.freezeRows === 0, onSelect: () => c.freeze(0, null) },
            { id: 'freeze-r1', label: '1 row', checked: c.freezeRows === 1, onSelect: () => c.freeze(1, null) },
            { id: 'freeze-r2', label: '2 rows', checked: c.freezeRows === 2, onSelect: () => c.freeze(2, null) },
            { id: 'freeze-rn', label: `Up to row ${r.r1 + 1}`, checked: c.freezeRows === r.r1 + 1 && r.r1 > 1, onSelect: () => c.freeze(r.r1 + 1, null) },
            sep,
            { id: 'freeze-c0', label: 'No columns', checked: c.freezeCols === 0, onSelect: () => c.freeze(null, 0) },
            { id: 'freeze-c1', label: '1 column', checked: c.freezeCols === 1, onSelect: () => c.freeze(null, 1) },
            { id: 'freeze-c2', label: '2 columns', checked: c.freezeCols === 2, onSelect: () => c.freeze(null, 2) },
            { id: 'freeze-cn', label: `Up to column ${colToLetter(r.c1)}`, checked: c.freezeCols === r.c1 + 1 && r.c1 > 1, onSelect: () => c.freeze(null, r.c1 + 1) },
          ],
        },
        zoomMenu(c),
        { id: 'full-screen', label: c.isFullScreen ? 'Leave full screen' : 'Full screen', icon: <Maximize2 size={13} />, shortcut: 'Mod+Shift+F', onSelect: c.fullScreen },
      ],
    },
    {
      id: 'insert',
      label: 'Insert',
      items: () => [
        { id: 'rows-above', label: `${rowsWord} above`, disabled: ro, onSelect: apply((d, rg) => ({ data: insertRows(d, rg.r0, rows), range: rg })), keywords: 'insert row' },
        { id: 'rows-below', label: `${rowsWord} below`, disabled: ro, onSelect: apply((d, rg) => ({ data: insertRows(d, rg.r1 + 1, rows), range: { ...rg, r0: rg.r1 + 1, r1: rg.r1 + rows } })), keywords: 'insert row' },
        { id: 'cols-left', label: `${colsWord} left`, disabled: ro, onSelect: apply((d, rg) => ({ data: insertCols(d, rg.c0, cols), range: rg })), keywords: 'insert column' },
        { id: 'cols-right', label: `${colsWord} right`, disabled: ro, onSelect: apply((d, rg) => ({ data: insertCols(d, rg.c1 + 1, cols), range: { ...rg, c0: rg.c1 + 1, c1: rg.c1 + cols } })), keywords: 'insert column' },
        sep,
        {
          kind: 'sub',
          id: 'function',
          label: 'Function',
          icon: <Hash size={13} />,
          disabled: ro,
          items: SHEET_FUNCTIONS.map((f) => ({
            id: `fn-${f.name}`,
            label: `${f.name} — ${f.what}`,
            keywords: `formula ${f.name.toLowerCase()}`,
            onSelect: () => {
              if (!s) return;
              // A range picked: the answer goes in the cell under it (or beside a row); otherwise it's written in the cell.
              if (rows > 1 || cols > 1) {
                const below = rows > 1 || cols === 1;
                s.apply((d, rg) => {
                  const at = below ? { row: rg.r1 + 1, col: rg.c0 } : { row: rg.r0, col: rg.c1 + 1 };
                  const target = `${colToLetter(at.col)}${at.row + 1}`;
                  const grown = { ...d, rows: Math.max(d.rows, at.row + 1), cols: Math.max(d.cols, at.col + 1) };
                  return { data: { ...grown, cells: { ...grown.cells, [target]: `=${f.name}(${label})` } }, range: { r0: at.row, c0: at.col, r1: at.row, c1: at.col } };
                });
              } else s.edit(`=${f.name}(`);
            },
          })),
        },
        { id: 'insert-date', label: 'Today’s date', icon: <CalendarDays size={13} />, disabled: ro, onSelect: apply((d, rg) => ({ data: { ...d, cells: { ...d.cells, [`${colToLetter(rg.c0)}${rg.r0 + 1}`]: new Date().toISOString().slice(0, 10) }, styles: { ...(d.styles ?? {}), [`${colToLetter(rg.c0)}${rg.r0 + 1}`]: { ...(d.styles?.[`${colToLetter(rg.c0)}${rg.r0 + 1}`] ?? {}), format: 'date' } } }, range: { ...rg, r1: rg.r0, c1: rg.c0 } })) },
      ],
    },
    {
      id: 'format',
      label: 'Format',
      items: () => [
        {
          kind: 'sub',
          id: 'number',
          label: 'Number',
          icon: <Hash size={13} />,
          disabled: ro,
          items: [
            { id: 'nf-auto', label: 'Automatic', onSelect: format('auto') },
            { id: 'nf-text', label: 'Plain text', onSelect: format('text') },
            sep,
            { id: 'nf-number', label: 'Number (1,000.12)', onSelect: style({ format: 'number', decimals: 2 }) },
            { id: 'nf-percent', label: 'Percent (10.12%)', onSelect: style({ format: 'percent', decimals: 2 }) },
            { id: 'nf-currency', label: `Currency (${activeRegion().currency || 'EUR'})`, onSelect: style({ format: 'currency', decimals: 2, currency: undefined }) },
            { id: 'nf-date', label: 'Date', onSelect: format('date') },
            sep,
            { id: 'nf-more', label: 'More decimal places', onSelect: apply((d, rg) => styleRange(d, rg, (st) => ({ format: st.format && st.format !== 'auto' && st.format !== 'text' ? st.format : 'number', decimals: Math.min(10, (st.decimals ?? 2) + 1) }))) },
            { id: 'nf-less', label: 'Fewer decimal places', onSelect: apply((d, rg) => styleRange(d, rg, (st) => ({ format: st.format && st.format !== 'auto' && st.format !== 'text' ? st.format : 'number', decimals: Math.max(0, (st.decimals ?? 2) - 1) }))) },
          ],
        },
        {
          kind: 'sub',
          id: 'text',
          label: 'Text',
          icon: <Type size={13} />,
          disabled: ro,
          items: [
            { id: 'bold', label: 'Bold', icon: <Bold size={13} />, shortcut: 'Mod+B', onSelect: toggle('bold') },
            { id: 'italic', label: 'Italic', icon: <Italic size={13} />, shortcut: 'Mod+I', onSelect: toggle('italic') },
            { id: 'underline', label: 'Underline', icon: <Underline size={13} />, shortcut: 'Mod+U', onSelect: toggle('underline') },
            { id: 'strike', label: 'Strikethrough', icon: <Strikethrough size={13} />, shortcut: 'Mod+Shift+X', onSelect: toggle('strike') },
          ],
        },
        {
          kind: 'sub',
          id: 'alignment',
          label: 'Alignment',
          icon: <AlignLeft size={13} />,
          disabled: ro,
          items: [
            { id: 'al-left', label: 'Left', icon: <AlignLeft size={13} />, shortcut: 'Mod+Shift+L', onSelect: style({ align: 'left' }) },
            { id: 'al-center', label: 'Centre', icon: <AlignCenter size={13} />, shortcut: 'Mod+Shift+E', onSelect: style({ align: 'center' }), keywords: 'center' },
            { id: 'al-right', label: 'Right', icon: <AlignRight size={13} />, shortcut: 'Mod+Shift+R', onSelect: style({ align: 'right' }) },
            { id: 'al-auto', label: 'Automatic', onSelect: style({ align: undefined }) },
          ],
        },
        { id: 'wrap', label: 'Wrap text', icon: <WrapText size={13} />, disabled: ro, onSelect: toggle('wrap') },
        {
          kind: 'sub',
          id: 'text-colour',
          label: 'Text colour',
          icon: <Baseline size={13} />,
          disabled: ro,
          items: [{ id: 'tc-none', label: 'Automatic', onSelect: style({ color: undefined }) }, ...SHEET_COLOURS.map((col) => ({ id: `tc-${col.label}`, label: col.label, icon: swatch(col.value), onSelect: style({ color: col.value }) }))],
        },
        {
          kind: 'sub',
          id: 'fill',
          label: 'Fill colour',
          icon: <Highlighter size={13} />,
          disabled: ro,
          items: [{ id: 'fill-none', label: 'None', onSelect: style({ fill: undefined }) }, ...SHEET_COLOURS.map((col) => ({ id: `fill-${col.label}`, label: col.label, icon: swatch(col.value), onSelect: style({ fill: col.value }) }))],
        },
        sep,
        { id: 'col-standard', label: `Standard width for column${cols > 1 ? 's' : ''} ${focusCol}${cols > 1 ? `–${colToLetter(r.c1)}` : ''}`, disabled: ro, onSelect: apply((d, rg) => { const w = { ...(d.colWidths ?? {}) }; for (let col = rg.c0; col <= rg.c1; col++) delete w[col]; return { ...d, colWidths: w }; }) },
        { id: 'clear-format', label: 'Clear formatting', icon: <Eraser size={13} />, shortcut: 'Mod+\\', disabled: ro, onSelect: apply((d, rg) => clearRange(d, rg, 'formats')) },
      ],
    },
    {
      id: 'data',
      label: 'Data',
      items: () => [
        { id: 'sort-sheet-az', label: `Sort sheet by column ${focusCol}, A → Z`, icon: <ArrowDownAZ size={13} />, disabled: ro, onSelect: sortSheet('asc'), keywords: 'order ascending' },
        { id: 'sort-sheet-za', label: `Sort sheet by column ${focusCol}, Z → A`, icon: <ArrowUpAZ size={13} />, disabled: ro, onSelect: sortSheet('desc'), keywords: 'order descending' },
        { id: 'sort-range-az', label: `Sort range ${label}, A → Z`, icon: <ArrowDownAZ size={13} />, disabled: ro || rows < 2, onSelect: apply((d, rg) => sortRange(d, rg, rg.c0, 'asc')) },
        { id: 'sort-range-za', label: `Sort range ${label}, Z → A`, icon: <ArrowUpAZ size={13} />, disabled: ro || rows < 2, onSelect: apply((d, rg) => sortRange(d, rg, rg.c0, 'desc')) },
        sep,
        {
          id: 'dedupe',
          label: `Remove duplicate rows in ${label}`,
          disabled: ro || rows < 2,
          keywords: 'duplicates unique clean',
          onSelect: () =>
            s?.apply((d, rg) => {
              const got = removeDuplicateRows(d, rg);
              c.say(got.removed ? `Removed ${got.removed} duplicate ${got.removed === 1 ? 'row' : 'rows'}.` : 'No duplicate rows there.');
              return got.data;
            }),
        },
        {
          id: 'trim',
          label: `Trim whitespace in ${label}`,
          disabled: ro,
          keywords: 'spaces clean',
          onSelect: () =>
            s?.apply((d, rg) => {
              const got = trimRange(d, rg);
              c.say(got.changed ? `Tidied ${got.changed} ${got.changed === 1 ? 'cell' : 'cells'}.` : 'No extra spaces there.');
              return got.data;
            }),
        },
        sep,
        { id: 'stats', label: `Column stats (${focusCol})`, icon: <Hash size={13} />, onSelect: c.columnStats, keywords: 'sum average count statistics' },
        sep,
        { id: 'delete-rows', label: `Delete ${rowsWord}`, icon: <Trash2 size={13} />, disabled: ro, onSelect: apply((d, rg) => deleteRows(d, rg.r0, rows)) },
        { id: 'delete-cols', label: `Delete ${colsWord}`, icon: <Trash2 size={13} />, disabled: ro, onSelect: apply((d, rg) => deleteCols(d, rg.c0, cols)) },
      ],
    },
    helpMenu(c),
  ];
}

// ---- Presentations --------------------------------------------------------------------------------------------------

export interface SlideMenuCtx extends CommonMenuCtx {
  deck: SlideDeckHandle | null;
  state: SlideDeckState | null;
}

const BACKGROUNDS: { label: string; value: string }[] = [
  { label: 'Obsidian', value: '#0a0b0e' },
  { label: 'Graphite', value: '#1c1c22' },
  { label: 'Midnight blue', value: '#101a33' },
  { label: 'Forest', value: '#0f2a1f' },
  { label: 'Paper', value: '#ffffff' },
  { label: 'Cream', value: '#f7f1e3' },
  { label: 'Sky', value: '#e6f0ff' },
];

export function slideMenus(c: SlideMenuCtx): MenuDef[] {
  const d = c.deck;
  const st = c.state;
  const ro = !c.canEdit;
  const sel = st?.selected ?? null;
  const isText = sel?.type === 'text';
  const tool = (t: Parameters<SlideDeckHandle['useTool']>[0]) => () => d?.useTool(t);
  return [
    {
      id: 'file',
      label: 'File',
      items: () => [
        ...fileHead(c),
        sep,
        {
          kind: 'sub',
          id: 'download',
          label: 'Download',
          icon: <FileDown size={13} />,
          items: [
            { id: 'dl-pdf', label: 'PDF document (.pdf), a slide a page', icon: <Printer size={13} />, onSelect: () => c.download('pdf'), keywords: 'export pdf' },
            { id: 'dl-outline', label: 'Outline as text (.txt)', icon: <FileText size={13} />, onSelect: () => c.download('outline'), keywords: 'export text notes' },
          ],
        },
        ...fileTail(c),
      ],
    },
    {
      id: 'edit',
      label: 'Edit',
      items: () => [
        { id: 'undo', label: 'Undo', icon: <Undo2 size={13} />, shortcut: 'Mod+Z', disabled: ro || !st?.canUndo, onSelect: () => d?.undo() },
        { id: 'redo', label: 'Redo', icon: <Redo2 size={13} />, shortcut: 'Mod+Y', disabled: ro || !st?.canRedo, onSelect: () => d?.redo() },
        sep,
        { id: 'duplicate', label: 'Duplicate', icon: <Copy size={13} />, shortcut: 'Mod+D', disabled: ro || !sel, onSelect: () => d?.duplicateSelected() },
        { id: 'delete-el', label: 'Delete', icon: <Trash2 size={13} />, disabled: ro || !sel, onSelect: () => d?.deleteSelected() },
      ],
    },
    {
      id: 'view',
      label: 'View',
      items: () => [
        { id: 'present', label: 'Present from this slide', icon: <Play size={13} />, shortcut: 'Mod+Enter', onSelect: () => d?.present(false), keywords: 'slideshow' },
        { id: 'present-start', label: 'Present from the beginning', icon: <Play size={13} />, shortcut: 'Mod+Shift+Enter', onSelect: () => d?.present(true), keywords: 'slideshow' },
        sep,
        { id: 'layers', label: 'Layers', icon: <Layers size={13} />, checked: !!st?.layersOpen, onSelect: () => d?.toggleLayers() },
        { id: 'show-modules', label: 'Live modules', icon: <Columns3 size={13} />, checked: c.showModules, onSelect: c.toggleModules },
        { id: 'full-screen', label: c.isFullScreen ? 'Leave full screen' : 'Full screen', icon: <Maximize2 size={13} />, shortcut: 'Mod+Shift+F', onSelect: c.fullScreen },
      ],
    },
    {
      id: 'insert',
      label: 'Insert',
      items: () => [
        { id: 'text-box', label: 'Text box', icon: <Type size={13} />, disabled: ro, onSelect: tool('text'), keywords: 'words' },
        { id: 'image', label: 'Image…', icon: <ImageIcon size={13} />, disabled: ro, onSelect: () => d?.insertImage(), keywords: 'picture photo' },
        {
          kind: 'sub',
          id: 'shape',
          label: 'Shape',
          icon: <Shapes size={13} />,
          disabled: ro,
          items: SHAPE_KINDS.map((k) => ({ id: `shape-${k}`, label: SHAPE_LABELS[k], onSelect: tool({ shape: k }) })),
        },
        { id: 'drawing', label: 'Drawing (freehand)', icon: <Pencil size={13} />, disabled: ro, onSelect: tool('draw'), keywords: 'pen draw' },
        { id: 'code-box', label: 'Code box', icon: <Code2 size={13} />, disabled: ro, onSelect: tool('code') },
        { id: 'embed', label: 'Web embed (HTML)', icon: <FileCode size={13} />, disabled: ro, onSelect: tool('embed') },
        sep,
        {
          kind: 'sub',
          id: 'new-slide',
          label: 'New slide',
          icon: <Presentation size={13} />,
          disabled: ro,
          items: SLIDE_LAYOUTS.map((layout: SlideLayout) => ({ id: `layout-${layout}`, label: LAYOUT_LABELS[layout], onSelect: () => d?.addSlide(layout) })),
        },
      ],
    },
    {
      id: 'format',
      label: 'Format',
      items: () => [
        {
          kind: 'sub',
          id: 'text',
          label: 'Text',
          icon: <Type size={13} />,
          disabled: ro || !isText,
          items: [
            { id: 'bold', label: 'Bold', icon: <Bold size={13} />, checked: !!sel?.bold, onSelect: () => d?.updateSelected({ bold: !sel?.bold }) },
            { id: 'italic', label: 'Italic', icon: <Italic size={13} />, checked: !!sel?.italic, onSelect: () => d?.updateSelected({ italic: !sel?.italic }) },
            sep,
            { id: 'larger', label: 'Larger', onSelect: () => d?.updateSelected({ fontSize: Math.min(96, (sel?.fontSize ?? 18) + 2) }) },
            { id: 'smaller', label: 'Smaller', onSelect: () => d?.updateSelected({ fontSize: Math.max(10, (sel?.fontSize ?? 18) - 2) }) },
            sep,
            { id: 'al-left', label: 'Align left', icon: <AlignLeft size={13} />, checked: (sel?.align ?? 'left') === 'left', onSelect: () => d?.updateSelected({ align: 'left' }) },
            { id: 'al-center', label: 'Align centre', icon: <AlignCenter size={13} />, checked: sel?.align === 'center', onSelect: () => d?.updateSelected({ align: 'center' }) },
            { id: 'al-right', label: 'Align right', icon: <AlignRight size={13} />, checked: sel?.align === 'right', onSelect: () => d?.updateSelected({ align: 'right' }) },
            sep,
            ...TEXT_COLOURS.map((col) => ({ id: `tc-${col.label}`, label: col.label, icon: swatch(col.value), onSelect: () => d?.updateSelected({ color: col.value }) })),
          ],
        },
        {
          kind: 'sub',
          id: 'arrange',
          label: 'Arrange',
          icon: <Layers size={13} />,
          disabled: ro || !sel,
          items: [
            { id: 'front', label: 'Bring to front', shortcut: 'Mod+Shift+]', onSelect: () => d?.arrange('front') },
            { id: 'forward', label: 'Bring forward', shortcut: 'Mod+]', onSelect: () => d?.arrange('forward') },
            { id: 'backward', label: 'Send backward', shortcut: 'Mod+[', onSelect: () => d?.arrange('backward') },
            { id: 'back', label: 'Send to back', shortcut: 'Mod+Shift+[', onSelect: () => d?.arrange('back') },
          ],
        },
        {
          kind: 'sub',
          id: 'theme',
          label: 'Theme',
          disabled: ro,
          items: (Object.keys(THEME_PRESETS) as SlideTheme[]).map((t) => ({ id: `theme-${t}`, label: THEME_PRESETS[t].label, icon: swatch(THEME_PRESETS[t].background), onSelect: () => d?.setTheme(t) })),
        },
      ],
    },
    {
      id: 'slide',
      label: 'Slide',
      items: () => [
        { id: 'slide-new', label: 'New slide', icon: <Presentation size={13} />, shortcut: 'Mod+M', disabled: ro, onSelect: () => d?.addSlide('title-content') },
        { id: 'slide-dup', label: 'Duplicate slide', icon: <Copy size={13} />, disabled: ro, onSelect: () => d?.duplicateSlide() },
        { id: 'slide-delete', label: 'Delete slide', icon: <Trash2 size={13} />, disabled: ro || (st?.slideCount ?? 1) <= 1, onSelect: () => d?.deleteSlide() },
        sep,
        { id: 'slide-up', label: 'Move slide up', disabled: ro || (st?.slideIndex ?? 0) === 0, onSelect: () => d?.moveSlide(-1) },
        { id: 'slide-down', label: 'Move slide down', disabled: ro || (st?.slideIndex ?? 0) >= (st?.slideCount ?? 1) - 1, onSelect: () => d?.moveSlide(1) },
        sep,
        { id: 'slide-prev', label: 'Previous slide', onSelect: () => d?.goToSlide(-1) },
        { id: 'slide-next', label: 'Next slide', onSelect: () => d?.goToSlide(1) },
        sep,
        {
          kind: 'sub',
          id: 'background',
          label: 'Background',
          disabled: ro,
          items: [{ id: 'bg-theme', label: 'The theme’s', onSelect: () => d?.setBackground(undefined) }, ...BACKGROUNDS.map((b) => ({ id: `bg-${b.label}`, label: b.label, icon: swatch(b.value), onSelect: () => d?.setBackground(b.value) }))],
        },
      ],
    },
    helpMenu(c),
  ];
}
