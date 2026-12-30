import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import {
  Plus,
  Trash2,
  Bold,
  Italic,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Play,
  X,
  ChevronUp,
  ChevronDown,
  Minus,
  Type,
  ImagePlus,
  Shapes,
  Pencil,
  Code2,
  Globe2,
  Sparkles,
  Smile,
  Layers,
  Eye,
  EyeOff
} from 'lucide-react';
import { CanvasElement, DrawingPoint, ElementAnimation, Slide, SlideData, SlideLayout, SlideTheme, ShapeKind } from '../../types';
import {
  ANIMATION_LABELS,
  ANIMATION_TYPES,
  createElement,
  createSlide,
  HEART_PATH,
  LAYOUT_LABELS,
  regularPolygonPoints,
  SHAPE_KINDS,
  SHAPE_LABELS,
  SLIDE_LAYOUTS,
  starPoints,
  STICKER_EMOJIS,
  THEME_PRESETS
} from '../../lib/slides';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '../ui/dropdown-menu';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '../ui/dialog';
import { imageToDataUrl } from '../../lib/images';
import { clickOnEnter } from '../../lib/press';

interface SlideDeckEditorProps {
  data: SlideData;
  onChange: (data: SlideData) => void;
  /** What's chosen changed (so the page's menus can say what they'll act on). */
  onStateChange?: (state: SlideDeckState) => void;
}

export type ActiveTool = 'text' | 'embed' | 'code' | 'draw' | { shape: ShapeKind } | { sticker: string } | null;

export interface SlideDeckState {
  slideIndex: number;
  slideCount: number;
  selected: CanvasElement | null;
  layersOpen: boolean;
  canUndo: boolean;
  canRedo: boolean;
}

/** What the page's menus (Slide, Insert, Format, Arrange…) do in the deck. */
export interface SlideDeckHandle {
  undo: () => void;
  redo: () => void;
  addSlide: (layout: SlideLayout) => void;
  duplicateSlide: () => void;
  deleteSlide: () => void;
  moveSlide: (dir: -1 | 1) => void;
  goToSlide: (dir: -1 | 1) => void;
  setBackground: (color: string | undefined) => void;
  setTheme: (theme: SlideTheme) => void;
  useTool: (tool: ActiveTool) => void;
  insertImage: () => void;
  updateSelected: (patch: Partial<CanvasElement>) => void;
  duplicateSelected: () => void;
  deleteSelected: () => void;
  arrange: (where: 'front' | 'forward' | 'backward' | 'back') => void;
  toggleLayers: () => void;
  present: (fromStart: boolean) => void;
  print: () => void;
}

const HISTORY = 100;

const FILL_SWATCHES = ['#5e6ad2', '#10b981', '#f59e0b', '#f43f5e', '#22d3ee', '#ffffff', '#0a0b0e'];

let strokePointCounter = 0;

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
const isHex = (v: string) => /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(v);

// Every slide is authored against this fixed reference frame. fontSize and
// strokeWidth are stored in px *of this frame*, not real screen px — the editor
// canvas, the thumbnail rail, and the Present overlay each render at wildly
// different real pixel widths, and without a shared reference + uniform `zoom`,
// text/borders (fixed px) drift out of proportion with shapes/positions
// (percentage-based) the moment the container size changes.
const REFERENCE_W = 960;
const REFERENCE_H = 540;

/** Tracks a DOM node's live rendered width so its content can be zoomed to the
    REFERENCE_W/H frame consistently as the layout around it changes (window
    resize, the layers panel opening, etc.). `active` must flip for elements that
    mount conditionally (e.g. the Present overlay) — a ref object's identity never
    changes, so an effect keyed only on `[ref]` runs once while `ref.current` is
    still null (before the node exists) and never re-fires once it's attached. */
function useMeasuredWidth<T extends HTMLElement>(ref: React.RefObject<T>, active: boolean = true) {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!active) return;
    const el = ref.current;
    if (!el) return;
    const update = () => setWidth(el.getBoundingClientRect().width);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, active]);
  return width;
}

const pctFromPointer = (e: { clientX: number; clientY: number }, rect: DOMRect) => ({
  x: clamp(((e.clientX - rect.left) / rect.width) * 100, 0, 100),
  y: clamp(((e.clientY - rect.top) / rect.height) * 100, 0, 100)
});

const bboxFromPoints = (points: DrawingPoint[]) => {
  const xs = points.map(p => p.x);
  const ys = points.map(p => p.y);
  const pad = 1.5;
  const minX = clamp(Math.min(...xs) - pad, 0, 100);
  const maxX = clamp(Math.max(...xs) + pad, 0, 100);
  const minY = clamp(Math.min(...ys) - pad, 0, 100);
  const maxY = clamp(Math.max(...ys) + pad, 0, 100);
  return { x: minX, y: minY, w: Math.max(2, maxX - minX), h: Math.max(2, maxY - minY) };
};

const elementLabel = (el: CanvasElement): string => {
  switch (el.type) {
    case 'text': return el.text?.trim() || 'Text box';
    case 'image': return 'Image';
    case 'shape': return SHAPE_LABELS[el.shapeKind ?? 'rectangle'];
    case 'sticker': return `Sticker ${el.stickerEmoji ?? ''}`;
    case 'embed': return 'HTML embed';
    case 'code': return 'Code box';
    case 'drawing': return 'Drawing';
    default: return 'Element';
  }
};

/** Swatches (quick picks) + a native OS color picker + a raw hex field, so a color
    can be set by click, by system picker, or by typing/pasting an exact hex. */
const ColorControl: React.FC<{ label?: string; value?: string; onChange: (v: string) => void }> = ({ label, value, onChange }) => {
  const [hexDraft, setHexDraft] = useState(value ?? '');
  useEffect(() => { setHexDraft(value ?? ''); }, [value]);
  const commitHex = () => {
    const v = hexDraft.trim();
    if (isHex(v)) onChange(v);
    else setHexDraft(value ?? '');
  };
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.2rem' }}>
      {label && <span style={{ fontSize: '0.6875rem', color: 'var(--text-faint)' }}>{label}</span>}
      {FILL_SWATCHES.map(c => (
        <button key={c} type="button" onClick={() => onChange(c)} title={c} style={{ width: '15px', height: '15px', borderRadius: '3px', border: '1px solid var(--border-medium)', background: c, cursor: 'pointer', padding: 0 }} />
      ))}
      <input
        aria-label={label ?? 'Color'}
        type="color"
        value={isHex(value ?? '') && (value ?? '').length === 7 ? value! : '#000000'}
        onChange={(e) => onChange(e.target.value)}
        title="Pick any color"
        style={{ width: '20px', height: '20px', padding: 0, border: '1px solid var(--border-medium)', borderRadius: '3px', background: 'none', cursor: 'pointer' }}
      />
      <input
        aria-label={`${label ?? 'Color'} code`}
        type="text"
        value={hexDraft}
        onChange={(e) => setHexDraft(e.target.value)}
        onBlur={commitHex}
        onKeyDown={(e) => { if (e.key === 'Enter') { commitHex(); e.currentTarget.blur(); } }}
        placeholder="#hex"
        style={{ width: '58px', fontSize: '0.6875rem', fontFamily: 'var(--font-mono)', background: 'var(--bg-input)', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-xs)', padding: '0.15rem 0.3rem', color: 'var(--text-main)' }}
      />
    </div>
  );
};

/** Text boxes stay uncontrolled (DOM is source of truth while typing) so React
    never resets the caret mid-keystroke; only re-synced when switching elements. */
const EditableText: React.FC<{
  element: CanvasElement;
  style: CSSProperties;
  editing: boolean;
  onTextChange: (text: string) => void;
}> = ({ element, style, editing, onTextChange }) => {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (ref.current) ref.current.textContent = element.text ?? '';
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [element.id]);

  // Text changed elsewhere (another window, an AI app working for you) shows here, unless this box is being typed in.
  useEffect(() => {
    if (ref.current && !editing && ref.current.textContent !== (element.text ?? '')) ref.current.textContent = element.text ?? '';
  }, [element.text, editing]);

  // Double-clicking a text box flips `editing` true; that's the cue to actually
  // focus the contentEditable node and drop the caret at the end of its text.
  useEffect(() => {
    if (editing && ref.current) {
      ref.current.focus();
      const range = document.createRange();
      range.selectNodeContents(ref.current);
      range.collapse(false);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
    }
  }, [editing]);

  return (
    <div
      ref={ref}
      // Plain text, so Enter makes a line break that's kept (the box holds text, not formatting).
      contentEditable={editing ? 'plaintext-only' : false}
      suppressContentEditableWarning
      className="slide-text-content"
      style={style}
      onInput={(e) => onTextChange(e.currentTarget.textContent || '')}
      onPointerDown={(e) => { if (editing) e.stopPropagation(); }}
    />
  );
};

interface ElementViewProps {
  element: CanvasElement;
  themeAccent: string;
  themeTitleColor: string;
  readOnly: boolean;
  selected: boolean;
  editing: boolean;
  canvasRef: React.RefObject<HTMLDivElement>;
  drawModeActive: boolean;
  onSelect: () => void;
  onStartEditText: () => void;
  onOpenEditDialog: () => void;
  onTextChange: (text: string) => void;
  onPatch: (patch: Partial<CanvasElement>) => void;
  onDelete: () => void;
  animClass?: string;
  animDelayMs?: number;
}

const ROTATABLE_TYPES: CanvasElement['type'][] = ['text', 'image', 'shape', 'sticker'];

const ElementView: React.FC<ElementViewProps> = ({
  element,
  themeAccent,
  themeTitleColor,
  readOnly,
  selected,
  editing,
  canvasRef,
  drawModeActive,
  onSelect,
  onStartEditText,
  onOpenEditDialog,
  onTextChange,
  onPatch,
  onDelete,
  animClass,
  animDelayMs
}) => {
  const startDrag = (e: React.PointerEvent, mode: 'move' | 'resize') => {
    if (readOnly || drawModeActive) return;
    e.stopPropagation();
    onSelect();
    if (mode === 'move' && editing) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const start = pctFromPointer(e, rect);
    const orig = { x: element.x, y: element.y, w: element.w, h: element.h };

    const handleMove = (ev: PointerEvent) => {
      const cur = pctFromPointer(ev, rect);
      const dx = cur.x - start.x;
      const dy = cur.y - start.y;
      if (mode === 'move') {
        onPatch({ x: clamp(orig.x + dx, 0, 100 - orig.w), y: clamp(orig.y + dy, 0, 100 - orig.h) });
      } else {
        onPatch({ w: clamp(orig.w + dx, 4, 100 - orig.x), h: clamp(orig.h + dy, 4, 100 - orig.y) });
      }
    };
    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
  };

  const startRotate = (e: React.PointerEvent) => {
    if (readOnly) return;
    e.stopPropagation();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const centerX = rect.left + ((element.x + element.w / 2) / 100) * rect.width;
    const centerY = rect.top + ((element.y + element.h / 2) / 100) * rect.height;

    const handleMove = (ev: PointerEvent) => {
      const dx = ev.clientX - centerX;
      const dy = ev.clientY - centerY;
      let deg = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
      deg = ((deg % 360) + 360) % 360;
      onPatch({ rotation: Math.round(deg) });
    };
    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
  };

  const wrapperStyle: CSSProperties = {
    left: `${element.x}%`,
    top: `${element.y}%`,
    width: `${element.w}%`,
    height: `${element.h}%`,
    cursor: readOnly ? undefined : drawModeActive ? 'crosshair' : editing ? 'text' : 'grab'
  };

  const content = (() => {
    switch (element.type) {
      case 'text': {
        const textStyle: CSSProperties = {
          textAlign: element.align ?? 'left',
          fontWeight: element.bold ? 700 : 400,
          fontStyle: element.italic ? 'italic' : undefined,
          fontSize: `${element.fontSize ?? 18}px`,
          color: element.color ?? themeTitleColor,
          whiteSpace: 'pre-wrap'
        };
        if (readOnly) {
          return <div style={{ ...textStyle, width: '100%', height: '100%', overflow: 'hidden' }}>{element.text}</div>;
        }
        return <EditableText element={element} style={textStyle} editing={editing} onTextChange={onTextChange} />;
      }
      case 'image':
        return element.src ? (
          <img src={element.src} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain', pointerEvents: 'none' }} />
        ) : (
          <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px dashed rgba(148,163,184,0.5)', color: '#94a3b8', fontSize: '0.75rem' }}>
            No image
          </div>
        );
      case 'shape': {
        const fill = element.fill ?? themeAccent;
        const strokeWidth = element.strokeWidth ?? 2;
        const kind = element.shapeKind ?? 'rectangle';
        if (kind === 'ellipse') {
          return <div className="slide-shape-body" style={{ background: fill, borderRadius: '50%', border: element.stroke ? `${strokeWidth}px solid ${element.stroke}` : undefined }} />;
        }
        if (kind === 'rectangle') {
          return <div className="slide-shape-body" style={{ background: fill, border: element.stroke ? `${strokeWidth}px solid ${element.stroke}` : undefined, borderRadius: 'var(--radius-xs)' }} />;
        }
        if (kind === 'line' || kind === 'arrow') {
          return (
            <svg className="slide-shape-body" viewBox="0 0 100 100" preserveAspectRatio="none" style={{ overflow: 'visible' }}>
              <defs>
                <marker id={`arrow-${element.id}`} markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto">
                  <path d="M0,0 L6,3 L0,6 Z" fill={fill} />
                </marker>
              </defs>
              <line
                x1="2" y1="98" x2="98" y2="2"
                stroke={fill}
                strokeWidth={strokeWidth}
                vectorEffect="non-scaling-stroke"
                markerEnd={kind === 'arrow' ? `url(#arrow-${element.id})` : undefined}
              />
            </svg>
          );
        }
        if (kind === 'heart') {
          return (
            <svg className="slide-shape-body" viewBox="0 0 100 100" preserveAspectRatio="none">
              <path d={HEART_PATH} fill={fill} stroke={element.stroke} strokeWidth={element.stroke ? strokeWidth : 0} vectorEffect="non-scaling-stroke" />
            </svg>
          );
        }
        const sides = kind === 'triangle' ? 3 : kind === 'diamond' ? 4 : kind === 'pentagon' ? 5 : kind === 'hexagon' ? 6 : 0;
        const points = kind === 'star' ? starPoints() : regularPolygonPoints(sides || 4);
        return (
          <svg className="slide-shape-body" viewBox="0 0 100 100" preserveAspectRatio="none">
            <polygon points={points} fill={fill} stroke={element.stroke} strokeWidth={element.stroke ? strokeWidth : 0} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          </svg>
        );
      }
      case 'sticker':
        return (
          <svg className="slide-shape-body" viewBox="0 0 100 100">
            <text x="50" y="50" fontSize="70" textAnchor="middle" dominantBaseline="central">{element.stickerEmoji ?? '⭐'}</text>
          </svg>
        );
      case 'embed': {
        const isEmpty = !element.html || element.html.trim() === '';
        if (isEmpty) {
          return (
            <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px dashed rgba(148,163,184,0.5)', borderRadius: 'var(--radius-xs)', color: '#94a3b8', fontSize: '0.75rem', textAlign: 'center', padding: '0.5rem' }}>
              {readOnly ? '' : 'Double-click to add an HTML embed'}
            </div>
          );
        }
        return (
          <iframe
            className="slide-embed-frame"
            title="Embed"
            srcDoc={element.html || ''}
            sandbox="allow-scripts"
            style={{ pointerEvents: readOnly ? 'auto' : 'none' }}
          />
        );
      }
      case 'code':
        return (
          <div className="slide-code-box">
            {element.codeLanguage && (
              <div style={{ fontSize: '0.6875rem', color: '#94a3b8', marginBottom: '0.3rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                {element.codeLanguage}
              </div>
            )}
            <code>{element.code}</code>
          </div>
        );
      case 'drawing':
        return (
          <svg className="slide-drawing-svg" style={{ position: 'static', width: '100%', height: '100%' }} viewBox="0 0 100 100" preserveAspectRatio="none">
            <polyline
              points={(element.points || []).map(p => `${p.x},${p.y}`).join(' ')}
              fill="none"
              stroke={element.stroke ?? themeAccent}
              strokeWidth={element.strokeWidth ?? 2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        );
      default:
        return null;
    }
  })();

  return (
    <div
      className="slide-element"
      data-selected={selected ? '' : undefined}
      style={{ ...wrapperStyle, animationDelay: animDelayMs ? `${animDelayMs}ms` : undefined }}
      onPointerDown={(e) => startDrag(e, 'move')}
      onDoubleClick={() => {
        if (readOnly) return;
        if (element.type === 'text') onStartEditText();
        else if (element.type === 'embed' || element.type === 'code') onOpenEditDialog();
      }}
    >
      <div className={animClass} style={{ width: '100%', height: '100%', transform: element.rotation ? `rotate(${element.rotation}deg)` : undefined }}>
        {content}
      </div>
      {selected && !readOnly && (
        <>
          <div className="slide-element-delete" onPointerDown={(e) => { e.stopPropagation(); onDelete(); }}>
            <X size={12} />
          </div>
          <div className="slide-resize-handle" onPointerDown={(e) => startDrag(e, 'resize')} />
          {ROTATABLE_TYPES.includes(element.type) && (
            <div className="slide-rotate-handle" onPointerDown={startRotate} title="Drag to rotate" />
          )}
        </>
      )}
    </div>
  );
};

export const SlideDeckEditor = forwardRef<SlideDeckHandle, SlideDeckEditorProps>(function SlideDeckEditor({ data, onChange: save, onStateChange }, ref) {
  const { slides, theme } = data;
  // Every change goes through here so it can be undone; typing into one box is one step, not one per letter.
  const latest = useRef(data);
  latest.current = data;
  const history = useRef<{ past: SlideData[]; future: SlideData[]; key: string; at: number }>({ past: [], future: [], key: '', at: 0 });
  const [, setHistoryTick] = useState(0);
  const onChange = (next: SlideData, key = '') => {
    const h = history.current;
    const now = Date.now();
    if (!(key && key === h.key && now - h.at < 1500)) {
      h.past = [...h.past, latest.current].slice(-HISTORY);
      h.future = [];
      setHistoryTick((t) => t + 1);
    }
    h.key = key;
    h.at = now;
    save(next);
  };
  const undo = () => {
    const h = history.current;
    const prev = h.past[h.past.length - 1];
    if (!prev) return;
    h.past = h.past.slice(0, -1);
    h.future = [latest.current, ...h.future].slice(0, HISTORY);
    h.key = '';
    setHistoryTick((t) => t + 1);
    save(prev);
  };
  const redo = () => {
    const h = history.current;
    const next = h.future[0];
    if (!next) return;
    h.future = h.future.slice(1);
    h.past = [...h.past, latest.current].slice(-HISTORY);
    h.key = '';
    setHistoryTick((t) => t + 1);
    save(next);
  };
  const [printing, setPrinting] = useState(false);
  const [activeSlideId, setActiveSlideId] = useState(slides[0]?.id);
  const [selectedElementId, setSelectedElementId] = useState<string | null>(null);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [activeTool, setActiveTool] = useState<ActiveTool>(null);
  const [presenting, setPresenting] = useState(false);
  const [presentIndex, setPresentIndex] = useState(0);
  const [layersPanelOpen, setLayersPanelOpen] = useState(false);
  const [editDialog, setEditDialog] = useState<{ elementId: string; draft: string; codeLanguage?: string } | null>(null);
  const [draftStroke, setDraftStroke] = useState<DrawingPoint[] | null>(null);

  const canvasRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const presentStageRef = useRef<HTMLDivElement>(null);
  const canvasWidth = useMeasuredWidth(canvasRef);
  const presentStageWidth = useMeasuredWidth(presentStageRef, presenting);
  const canvasZoom = canvasWidth ? canvasWidth / REFERENCE_W : 1;
  const presentZoom = presentStageWidth ? presentStageWidth / REFERENCE_W : 1;

  const activeSlideIndex = Math.max(0, slides.findIndex(s => s.id === activeSlideId));
  const activeSlide = slides[activeSlideIndex] ?? slides[0];
  const themePreset = THEME_PRESETS[theme];
  const selectedElement = activeSlide?.elements.find(e => e.id === selectedElementId);

  const updateSlides = (nextSlides: Slide[], key = '') => onChange({ ...latest.current, slides: nextSlides }, key);
  const updateActiveSlide = (patch: Partial<Slide>, key = '') => updateSlides(latest.current.slides.map(s => (s.id === activeSlide.id ? { ...s, ...patch } : s)), key);
  const updateElement = (elementId: string, patch: Partial<CanvasElement>) => {
    // A run of changes to one box's text, or one drag, is one step to undo.
    const key = 'text' in patch ? `text:${elementId}` : 'x' in patch || 'w' in patch ? `box:${elementId}` : '';
    const now = latest.current.slides.find(sl => sl.id === activeSlide.id) ?? activeSlide;
    updateActiveSlide({ elements: now.elements.map(e => (e.id === elementId ? { ...e, ...patch } : e)) }, key);
  };
  const addElement = (el: CanvasElement) => {
    updateActiveSlide({ elements: [...activeSlide.elements, el] });
    setSelectedElementId(el.id);
  };
  const deleteElement = (elementId: string) => {
    updateActiveSlide({ elements: activeSlide.elements.filter(e => e.id !== elementId) });
    setSelectedElementId(null);
    setEditingTextId(null);
  };
  const moveElementLayer = (elementId: string, dir: -1 | 1) => {
    const idx = activeSlide.elements.findIndex(e => e.id === elementId);
    const swapWith = idx + dir;
    if (idx < 0 || swapWith < 0 || swapWith >= activeSlide.elements.length) return;
    const next = [...activeSlide.elements];
    [next[idx], next[swapWith]] = [next[swapWith], next[idx]];
    updateActiveSlide({ elements: next });
  };
  const toggleElementHidden = (elementId: string) => {
    const el = activeSlide.elements.find(e => e.id === elementId);
    if (el) updateElement(elementId, { hidden: !el.hidden });
  };

  const addSlide = (layout: SlideLayout) => {
    const slide = createSlide(layout);
    const insertAt = activeSlideIndex + 1;
    updateSlides([...slides.slice(0, insertAt), slide, ...slides.slice(insertAt)]);
    setActiveSlideId(slide.id);
    setSelectedElementId(null);
  };

  const deleteSlide = (id: string) => {
    if (slides.length <= 1) return;
    const idx = slides.findIndex(s => s.id === id);
    const next = slides.filter(s => s.id !== id);
    updateSlides(next);
    if (activeSlideId === id) {
      setActiveSlideId(next[Math.max(0, idx - 1)].id);
      setSelectedElementId(null);
    }
  };

  const moveSlide = (id: string, dir: -1 | 1) => {
    const idx = slides.findIndex(s => s.id === id);
    const swapWith = idx + dir;
    if (swapWith < 0 || swapWith >= slides.length) return;
    const next = [...slides];
    [next[idx], next[swapWith]] = [next[swapWith], next[idx]];
    updateSlides(next);
  };

  const setTheme = (nextTheme: SlideTheme) => onChange({ ...latest.current, theme: nextTheme });

  const duplicateSlide = () => {
    const copy: Slide = { ...activeSlide, id: `slide-${Date.now()}`, elements: activeSlide.elements.map((el, i) => ({ ...el, id: `${el.type}-${Date.now()}-${i}` })) };
    const at = activeSlideIndex + 1;
    updateSlides([...slides.slice(0, at), copy, ...slides.slice(at)]);
    setActiveSlideId(copy.id);
    setSelectedElementId(null);
  };

  const duplicateSelected = () => {
    if (!selectedElement) return;
    const copy: CanvasElement = { ...selectedElement, id: `${selectedElement.type}-${Date.now()}`, x: clamp(selectedElement.x + 3, 0, 95), y: clamp(selectedElement.y + 3, 0, 95) };
    addElement(copy);
  };

  const arrange = (where: 'front' | 'forward' | 'backward' | 'back') => {
    if (!selectedElement) return;
    const list = activeSlide.elements.filter(e => e.id !== selectedElement.id);
    const idx = activeSlide.elements.findIndex(e => e.id === selectedElement.id);
    const at = where === 'front' ? list.length : where === 'back' ? 0 : where === 'forward' ? Math.min(list.length, idx + 1) : Math.max(0, idx - 1);
    updateActiveSlide({ elements: [...list.slice(0, at), selectedElement, ...list.slice(at)] });
  };

  // File → Print and Download → PDF: every slide on a page of its own, landscape.
  useEffect(() => {
    if (!printing) return;
    const done = () => setPrinting(false);
    window.addEventListener('afterprint', done);
    const t = window.setTimeout(() => window.print(), 120);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('afterprint', done);
    };
  }, [printing]);

  useEffect(() => {
    onStateChange?.({ slideIndex: activeSlideIndex, slideCount: slides.length, selected: selectedElement ?? null, layersOpen: layersPanelOpen, canUndo: history.current.past.length > 0, canRedo: history.current.future.length > 0 });
  });

  useImperativeHandle(ref, () => ({
    undo,
    redo,
    addSlide,
    duplicateSlide,
    deleteSlide: () => deleteSlide(activeSlide.id),
    moveSlide: (dir) => moveSlide(activeSlide.id, dir),
    goToSlide: (dir) => {
      const next = slides[clamp(activeSlideIndex + dir, 0, slides.length - 1)];
      if (next) {
        setActiveSlideId(next.id);
        setSelectedElementId(null);
      }
    },
    setBackground: (background) => updateActiveSlide({ background }),
    setTheme,
    useTool: (tool) => setActiveTool(tool),
    insertImage: () => fileInputRef.current?.click(),
    updateSelected: (patch) => selectedElement && updateElement(selectedElement.id, patch),
    duplicateSelected,
    deleteSelected: () => selectedElement && deleteElement(selectedElement.id),
    arrange,
    toggleLayers: () => setLayersPanelOpen(v => !v),
    present: (fromStart) => {
      setPresentIndex(fromStart ? 0 : activeSlideIndex);
      setPresenting(true);
    },
    print: () => setPrinting(true),
  }));

  // Keyboard delete for the selected element (skipped while typing into a text box).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!selectedElementId || editingTextId) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement)?.isContentEditable) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        deleteElement(selectedElementId);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        duplicateSelected();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedElementId, editingTextId, activeSlide?.id]);

  const handleCanvasBackgroundClick = () => {
    setSelectedElementId(null);
    setEditingTextId(null);
  };

  const handlePlacementClick = (e: React.PointerEvent) => {
    const canvas = canvasRef.current;
    if (!canvas || !activeTool || activeTool === 'draw') return;
    const rect = canvas.getBoundingClientRect();
    const at = pctFromPointer(e, rect);
    if (activeTool === 'text') {
      addElement(createElement('text', { at, theme }));
    } else if (activeTool === 'embed') {
      addElement(createElement('embed', { at, theme }));
    } else if (activeTool === 'code') {
      addElement(createElement('code', { at, theme }));
    } else if (typeof activeTool === 'object' && 'shape' in activeTool) {
      addElement(createElement('shape', { at, shapeKind: activeTool.shape, theme }));
    } else if (typeof activeTool === 'object' && 'sticker' in activeTool) {
      addElement(createElement('sticker', { at, stickerEmoji: activeTool.sticker, theme }));
    }
    setActiveTool(null);
  };

  const handleDrawStart = (e: React.PointerEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const points: DrawingPoint[] = [pctFromPointer(e, rect)];
    setDraftStroke(points);

    const handleMove = (ev: PointerEvent) => {
      points.push(pctFromPointer(ev, rect));
      setDraftStroke([...points]);
    };
    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      if (points.length > 1) {
        const bbox = bboxFromPoints(points);
        const localPoints = points.map(p => ({
          x: ((p.x - bbox.x) / bbox.w) * 100,
          y: ((p.y - bbox.y) / bbox.h) * 100
        }));
        strokePointCounter += 1;
        addElement({
          id: `drawing-${Date.now()}-${strokePointCounter}`,
          type: 'drawing',
          ...bbox,
          points: localPoints,
          stroke: themePreset.accent,
          strokeWidth: 2.5
        });
      }
      setDraftStroke(null);
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
  };

  const handleImagePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const newElement = createElement('image', { theme });
    void imageToDataUrl(file).then((src) => addElement({ ...newElement, src }));
    e.target.value = '';
  };

  const openPresent = () => {
    setPresentIndex(activeSlideIndex);
    setPresenting(true);
  };

  useEffect(() => {
    if (!presenting) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPresenting(false);
      else if (e.key === 'ArrowRight' || e.key === ' ') setPresentIndex(i => Math.min(slides.length - 1, i + 1));
      else if (e.key === 'ArrowLeft') setPresentIndex(i => Math.max(0, i - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [presenting, slides.length]);

  const animClassFor = (anim?: ElementAnimation) =>
    anim && anim !== 'none' ? `slide-anim-${anim}` : undefined;

  const bumpFontSize = (delta: number) => {
    if (!selectedElement) return;
    const current = selectedElement.fontSize ?? 18;
    updateElement(selectedElement.id, { fontSize: clamp(current + delta, 10, 96) });
  };

  const bumpStrokeWidth = (delta: number) => {
    if (!selectedElement) return;
    const current = selectedElement.strokeWidth ?? (selectedElement.type === 'drawing' ? 2.5 : 2);
    updateElement(selectedElement.id, { strokeWidth: clamp(Math.round((current + delta) * 2) / 2, 1, 24) });
  };

  const openEditDialogFor = (element: CanvasElement) => {
    setSelectedElementId(element.id);
    setEditDialog({
      elementId: element.id,
      draft: element.type === 'embed' ? (element.html ?? '') : (element.code ?? ''),
      codeLanguage: element.codeLanguage
    });
  };

  const commitEditDialog = () => {
    if (!editDialog) return;
    const el = activeSlide.elements.find(e => e.id === editDialog.elementId);
    if (el?.type === 'embed') updateElement(editDialog.elementId, { html: editDialog.draft });
    else updateElement(editDialog.elementId, { code: editDialog.draft, codeLanguage: editDialog.codeLanguage });
    setEditDialog(null);
  };

  const renderElementsFor = (slide: Slide, opts: { readOnly: boolean; animate?: boolean }) => {
    const visible = slide.elements.filter(el => !el.hidden);
    return (
      <>
        {visible.map((el, i) => (
          <ElementView
            key={el.id}
            element={el}
            themeAccent={themePreset.accent}
            themeTitleColor={themePreset.titleColor}
            readOnly={opts.readOnly}
            selected={!opts.readOnly && el.id === selectedElementId}
            editing={!opts.readOnly && el.id === editingTextId}
            canvasRef={canvasRef}
            drawModeActive={activeTool === 'draw'}
            onSelect={() => setSelectedElementId(el.id)}
            onStartEditText={() => { setSelectedElementId(el.id); setEditingTextId(el.id); }}
            onOpenEditDialog={() => openEditDialogFor(el)}
            onTextChange={(text) => updateElement(el.id, { text })}
            onPatch={(patch) => updateElement(el.id, patch)}
            onDelete={() => deleteElement(el.id)}
            animClass={opts.animate ? animClassFor(el.animation) : undefined}
            animDelayMs={opts.animate ? i * 120 : undefined}
          />
        ))}
      </>
    );
  };

  // Undo and Redo for the deck while the pointer's work is on it (not while typing in a box, which undoes its own text).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || editingTextId) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if (!target || !(target === document.body || canvasRef.current?.closest('.slides-editor')?.contains(target))) return;
      const key = e.key.toLowerCase();
      if (key === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (key === 'y') {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!activeSlide) return null;

  return (
    <div className="slides-editor">
      <input ref={fileInputRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={handleImagePick} />

      {/* Toolbar row 1: slide / theme / insert tools */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', marginBottom: '0.4rem', flexWrap: 'wrap' }}>
        <DropdownMenu>
          <DropdownMenuTrigger render={<button className="btn-modern-ghost" style={{ fontSize: '0.75rem', padding: '0.25rem 0.55rem' }} />}>
            <Plus size={12} /> Slide
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {SLIDE_LAYOUTS.map(layout => (
              <DropdownMenuItem key={layout} onClick={() => addSlide(layout)}>
                {LAYOUT_LABELS[layout]}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        <DropdownMenu>
          <DropdownMenuTrigger render={<button className="btn-modern-ghost" style={{ fontSize: '0.75rem', padding: '0.25rem 0.55rem' }} />}>
            <span style={{ width: '11px', height: '11px', borderRadius: '3px', background: themePreset.background, border: '1px solid var(--border-medium)' }} />
            Theme: {themePreset.label}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {(Object.keys(THEME_PRESETS) as SlideTheme[]).map(t => (
              <DropdownMenuItem key={t} onClick={() => setTheme(t)}>
                <span style={{ width: '11px', height: '11px', borderRadius: '3px', background: THEME_PRESETS[t].background, border: '1px solid var(--border-medium)' }} />
                {THEME_PRESETS[t].label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        <span style={{ width: '1px', height: '18px', background: 'var(--border-subtle)', margin: '0 0.15rem' }} />

        <button type="button" onClick={() => setActiveTool(t => (t === 'text' ? null : 'text'))} className="btn-modern-ghost" style={{ padding: '0.25rem 0.5rem', background: activeTool === 'text' ? 'var(--accent)' : undefined }} title="Insert text box">
          <Type size={13} />
        </button>
        <button type="button" onClick={() => fileInputRef.current?.click()} className="btn-modern-ghost" style={{ padding: '0.25rem 0.5rem' }} title="Insert image">
          <ImagePlus size={13} />
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger render={<button className="btn-modern-ghost" style={{ padding: '0.25rem 0.5rem' }} title="Insert shape" />}>
            <Shapes size={13} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {SHAPE_KINDS.map(shape => (
              <DropdownMenuItem key={shape} onClick={() => setActiveTool({ shape })}>
                {SHAPE_LABELS[shape]}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger render={<button className="btn-modern-ghost" style={{ padding: '0.25rem 0.5rem' }} title="Insert sticker" />}>
            <Smile size={13} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '0.15rem', padding: '0.2rem' }}>
              {STICKER_EMOJIS.map(emoji => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => setActiveTool({ sticker: emoji })}
                  className="btn-modern-ghost"
                  style={{ fontSize: '1.15rem', padding: '0.25rem', lineHeight: 1 }}
                >
                  {emoji}
                </button>
              ))}
            </div>
          </DropdownMenuContent>
        </DropdownMenu>
        <button
          type="button"
          onClick={() => setActiveTool(t => (t === 'draw' ? null : 'draw'))}
          className="btn-modern-ghost"
          style={{ padding: '0.25rem 0.5rem', background: activeTool === 'draw' ? 'var(--accent)' : undefined }}
          title="Paint (freehand)"
        >
          <Pencil size={13} />
        </button>
        <button type="button" onClick={() => setActiveTool(t => (t === 'embed' ? null : 'embed'))} className="btn-modern-ghost" style={{ padding: '0.25rem 0.5rem', background: activeTool === 'embed' ? 'var(--accent)' : undefined }} title="Insert HTML embed">
          <Globe2 size={13} />
        </button>
        <button type="button" onClick={() => setActiveTool(t => (t === 'code' ? null : 'code'))} className="btn-modern-ghost" style={{ padding: '0.25rem 0.5rem', background: activeTool === 'code' ? 'var(--accent)' : undefined }} title="Insert code box">
          <Code2 size={13} />
        </button>

        <span style={{ width: '1px', height: '18px', background: 'var(--border-subtle)', margin: '0 0.15rem' }} />

        <button type="button" onClick={() => setLayersPanelOpen(v => !v)} className="btn-modern-ghost" style={{ padding: '0.25rem 0.5rem', background: layersPanelOpen ? 'var(--accent)' : undefined }} title="Layers">
          <Layers size={13} />
        </button>

        <button type="button" onClick={openPresent} className="btn-modern-primary" style={{ fontSize: '0.75rem', padding: '0.3rem 0.7rem', marginLeft: 'auto' }}>
          <Play size={12} /> Present
        </button>
      </div>

      {/* Toolbar row 2: contextual properties for the selected element. Always
          mounted at a fixed height (not conditionally rendered) — otherwise
          selecting an element inserts a new row above the canvas mid-click,
          shifting it down between pointerdown and pointerup so the drag/select
          logic ends up seeing a completely different element under the cursor. */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', marginBottom: '0.6rem', minHeight: '2.05rem', flexWrap: 'wrap', padding: '0.3rem 0.5rem', background: 'var(--bg-card)', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-xs)' }}>
        {!selectedElement && (
          <span style={{ fontSize: '0.75rem', color: 'var(--text-faint)' }}>Select an element to edit its properties</span>
        )}
        {selectedElement && (
          <>
            {selectedElement.type === 'text' && (
              <>
                <button type="button" onClick={() => updateElement(selectedElement.id, { bold: !selectedElement.bold })} className="btn-modern-ghost" style={{ padding: '0.25rem 0.45rem', background: selectedElement.bold ? 'var(--accent)' : undefined }} title="Bold">
                  <Bold size={12} />
                </button>
                <button type="button" onClick={() => updateElement(selectedElement.id, { italic: !selectedElement.italic })} className="btn-modern-ghost" style={{ padding: '0.25rem 0.45rem', background: selectedElement.italic ? 'var(--accent)' : undefined }} title="Italic">
                  <Italic size={12} />
                </button>
                <button type="button" onClick={() => updateElement(selectedElement.id, { align: 'left' })} className="btn-modern-ghost" style={{ padding: '0.25rem 0.45rem' }} title="Align left">
                  <AlignLeft size={12} />
                </button>
                <button type="button" onClick={() => updateElement(selectedElement.id, { align: 'center' })} className="btn-modern-ghost" style={{ padding: '0.25rem 0.45rem' }} title="Align center">
                  <AlignCenter size={12} />
                </button>
                <button type="button" onClick={() => updateElement(selectedElement.id, { align: 'right' })} className="btn-modern-ghost" style={{ padding: '0.25rem 0.45rem' }} title="Align right">
                  <AlignRight size={12} />
                </button>
                <button type="button" onClick={() => bumpFontSize(-2)} className="btn-modern-ghost" style={{ padding: '0.25rem 0.4rem' }} title="Smaller text">
                  <Minus size={12} />
                </button>
                <span style={{ fontSize: '0.6875rem', color: 'var(--text-faint)', minWidth: '1.6rem', textAlign: 'center' }}>{selectedElement.fontSize ?? 18}</span>
                <button type="button" onClick={() => bumpFontSize(2)} className="btn-modern-ghost" style={{ padding: '0.25rem 0.4rem' }} title="Larger text">
                  <Plus size={12} />
                </button>
                <span style={{ width: '1px', height: '18px', background: 'var(--border-subtle)', margin: '0 0.15rem' }} />
                <ColorControl value={selectedElement.color} onChange={(v) => updateElement(selectedElement.id, { color: v })} />
              </>
            )}

            {selectedElement.type === 'shape' && (
              <>
                {selectedElement.shapeKind === 'line' || selectedElement.shapeKind === 'arrow' ? (
                  <ColorControl label="Color" value={selectedElement.fill} onChange={(v) => updateElement(selectedElement.id, { fill: v })} />
                ) : (
                  <>
                    <ColorControl label="Fill" value={selectedElement.fill} onChange={(v) => updateElement(selectedElement.id, { fill: v })} />
                    <ColorControl label="Stroke" value={selectedElement.stroke} onChange={(v) => updateElement(selectedElement.id, { stroke: v })} />
                    <button type="button" onClick={() => updateElement(selectedElement.id, { stroke: undefined })} className="btn-modern-ghost" style={{ fontSize: '0.625rem', padding: '0.15rem 0.35rem' }}>
                      No stroke
                    </button>
                  </>
                )}
                <span style={{ fontSize: '0.6875rem', color: 'var(--text-faint)' }}>Thickness</span>
                <button aria-label="Thinner" type="button" onClick={() => bumpStrokeWidth(-1)} className="btn-modern-ghost" style={{ padding: '0.2rem 0.35rem' }}><Minus size={11} /></button>
                <span style={{ fontSize: '0.6875rem', minWidth: '1.2rem', textAlign: 'center' }}>{selectedElement.strokeWidth ?? 2}</span>
                <button aria-label="Thicker" type="button" onClick={() => bumpStrokeWidth(1)} className="btn-modern-ghost" style={{ padding: '0.2rem 0.35rem' }}><Plus size={11} /></button>
              </>
            )}

            {selectedElement.type === 'drawing' && (
              <>
                <ColorControl label="Color" value={selectedElement.stroke} onChange={(v) => updateElement(selectedElement.id, { stroke: v })} />
                <span style={{ fontSize: '0.6875rem', color: 'var(--text-faint)' }}>Thickness</span>
                <button aria-label="Thinner" type="button" onClick={() => bumpStrokeWidth(-0.5)} className="btn-modern-ghost" style={{ padding: '0.2rem 0.35rem' }}><Minus size={11} /></button>
                <span style={{ fontSize: '0.6875rem', minWidth: '1.2rem', textAlign: 'center' }}>{selectedElement.strokeWidth ?? 2.5}</span>
                <button aria-label="Thicker" type="button" onClick={() => bumpStrokeWidth(0.5)} className="btn-modern-ghost" style={{ padding: '0.2rem 0.35rem' }}><Plus size={11} /></button>
              </>
            )}

            {(selectedElement.type === 'embed' || selectedElement.type === 'code') && (
              <button type="button" onClick={() => openEditDialogFor(selectedElement)} className="btn-modern-ghost" style={{ fontSize: '0.75rem', padding: '0.25rem 0.55rem' }}>
                Edit {selectedElement.type === 'embed' ? 'HTML' : 'Code'}
              </button>
            )}

            {ROTATABLE_TYPES.includes(selectedElement.type) && (
              <>
                <span style={{ width: '1px', height: '18px', background: 'var(--border-subtle)', margin: '0 0.15rem' }} />
                <span style={{ fontSize: '0.6875rem', color: 'var(--text-faint)' }}>Rotate</span>
                <input
                  aria-label="Rotate"
                  type="number"
                  value={Math.round(selectedElement.rotation ?? 0)}
                  onChange={(e) => updateElement(selectedElement.id, { rotation: Number(e.target.value) })}
                  style={{ width: '48px', fontSize: '0.6875rem', background: 'var(--bg-input)', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-xs)', padding: '0.15rem 0.3rem', color: 'var(--text-main)' }}
                  title="Rotation in degrees"
                />
                <span style={{ fontSize: '0.6875rem', color: 'var(--text-faint)' }}>°</span>
              </>
            )}

            <span style={{ width: '1px', height: '18px', background: 'var(--border-subtle)', margin: '0 0.15rem' }} />
            <Sparkles size={12} style={{ color: 'var(--text-faint)' }} />
            <DropdownMenu>
              <DropdownMenuTrigger render={<button className="btn-modern-ghost" style={{ fontSize: '0.75rem', padding: '0.2rem 0.45rem' }} />}>
                {ANIMATION_LABELS[selectedElement.animation ?? 'none']}
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                {ANIMATION_TYPES.map(anim => (
                  <DropdownMenuItem key={anim} onClick={() => updateElement(selectedElement.id, { animation: anim })}>
                    {ANIMATION_LABELS[anim]}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>

            <button type="button" onClick={() => deleteElement(selectedElement.id)} className="btn-modern-ghost" style={{ padding: '0.25rem 0.45rem', marginLeft: 'auto' }} title="Delete element">
              <Trash2 size={12} />
            </button>
          </>
        )}
      </div>

      {/* Slide rail | canvas | layers panel */}
      <div style={{ display: 'flex', gap: '1rem', alignItems: 'flex-start' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', width: '150px', flexShrink: 0 }}>
          {slides.map((slide, i) => (
            <div
              key={slide.id}
              tabIndex={0}
              onKeyDown={clickOnEnter}
              onClick={() => { setActiveSlideId(slide.id); setSelectedElementId(null); setEditingTextId(null); }}
              className="slide-thumb"
              data-active={slide.id === activeSlide.id ? '' : undefined}
            >
              <div className="slide-thumb-canvas" style={{ background: slide.background ?? THEME_PRESETS[theme].background }}>
                <div className="slide-thumb-inner" style={{ position: 'relative' }}>
                  {renderElementsFor(slide, { readOnly: true })}
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '0.2rem' }}>
                <span style={{ fontSize: '0.6875rem', color: 'var(--text-faint)' }}>{i + 1}</span>
                <div style={{ display: 'flex', gap: '0.1rem' }}>
                  <button type="button" className="notebook-rename-btn" aria-label="Move slide up" onClick={(e) => { e.stopPropagation(); moveSlide(slide.id, -1); }}><ChevronUp size={11} /></button>
                  <button type="button" className="notebook-rename-btn" aria-label="Move slide down" onClick={(e) => { e.stopPropagation(); moveSlide(slide.id, 1); }}><ChevronDown size={11} /></button>
                  <button type="button" className="notebook-rename-btn notebook-delete-btn" aria-label="Delete slide" onClick={(e) => { e.stopPropagation(); deleteSlide(slide.id); }}><Trash2 size={11} /></button>
                </div>
              </div>
            </div>
          ))}
        </div>

        <div style={{ flex: 1, minWidth: 0 }}>
          <div
            ref={canvasRef}
            className="slide-canvas"
            style={{ background: activeSlide.background ?? themePreset.background }}
            onClick={(e) => { if (e.target === e.currentTarget) handleCanvasBackgroundClick(); }}
          >
            <div style={{ position: 'relative', width: `${REFERENCE_W}px`, height: `${REFERENCE_H}px`, zoom: canvasZoom }}>
              {renderElementsFor(activeSlide, { readOnly: false })}
            </div>

            {activeTool && (
              <div
                style={{ position: 'absolute', inset: 0, zIndex: 50, cursor: activeTool === 'draw' ? 'crosshair' : 'copy' }}
                onPointerDown={activeTool === 'draw' ? handleDrawStart : handlePlacementClick}
              >
                {draftStroke && draftStroke.length > 1 && (
                  <svg style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }} viewBox="0 0 100 100" preserveAspectRatio="none">
                    <polyline
                      points={draftStroke.map(p => `${p.x},${p.y}`).join(' ')}
                      fill="none"
                      stroke={themePreset.accent}
                      strokeWidth={2.5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      vectorEffect="non-scaling-stroke"
                    />
                  </svg>
                )}
              </div>
            )}
          </div>
        </div>

        {layersPanelOpen && (
          <div style={{ width: '190px', flexShrink: 0, background: 'var(--bg-card)', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-xs)', padding: '0.5rem', maxHeight: '480px', overflowY: 'auto' }}>
            <div style={{ fontSize: '0.6875rem', fontWeight: 600, color: 'var(--text-faint)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '0.4rem' }}>
              Layers (front to back)
            </div>
            {activeSlide.elements.length === 0 && (
              <div style={{ fontSize: '0.6875rem', color: 'var(--text-faint)' }}>No elements on this slide yet.</div>
            )}
            {[...activeSlide.elements].reverse().map((el) => (
              <div
                key={el.id}
                tabIndex={0}
                onKeyDown={clickOnEnter}
                onClick={() => setSelectedElementId(el.id)}
                className="slide-layer-row"
                style={{
                  display: 'flex', alignItems: 'center', gap: '0.35rem', padding: '0.3rem 0.35rem',
                  borderRadius: 'var(--radius-xs)', cursor: 'pointer', marginBottom: '0.15rem',
                  background: el.id === selectedElementId ? 'var(--accent)' : 'transparent',
                  opacity: el.hidden ? 0.5 : 1
                }}
              >
                <button type="button" aria-label={el.hidden ? 'Show' : 'Hide'} onClick={(e) => { e.stopPropagation(); toggleElementHidden(el.id); }} style={{ display: 'flex', color: 'var(--text-faint)' }}>
                  {el.hidden ? <EyeOff size={13} /> : <Eye size={13} />}
                </button>
                <span style={{ fontSize: '0.75rem', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--text-secondary)' }}>
                  {elementLabel(el)}
                </span>
                <span style={{ display: 'flex', gap: '0.05rem' }}>
                  <button type="button" className="notebook-rename-btn" aria-label="Move layer up" onClick={(e) => { e.stopPropagation(); moveElementLayer(el.id, 1); }}><ChevronUp size={12} /></button>
                  <button type="button" className="notebook-rename-btn" aria-label="Move layer down" onClick={(e) => { e.stopPropagation(); moveElementLayer(el.id, -1); }}><ChevronDown size={12} /></button>
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {editDialog && (
        <Dialog open onOpenChange={(open) => !open && setEditDialog(null)}>
          <DialogContent style={{ maxWidth: '560px' }}>
            <DialogHeader>
              <DialogTitle>Edit {activeSlide.elements.find(e => e.id === editDialog.elementId)?.type === 'embed' ? 'HTML Embed' : 'Code Box'}</DialogTitle>
            </DialogHeader>
            {activeSlide.elements.find(e => e.id === editDialog.elementId)?.type === 'code' && (
              <input
                aria-label="Language label"
                value={editDialog.codeLanguage ?? ''}
                onChange={(e) => setEditDialog({ ...editDialog, codeLanguage: e.target.value })}
                placeholder="Language label (e.g. tsx, python)"
                style={{ width: '100%', background: 'var(--bg-input)', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-xs)', padding: '0.4rem 0.6rem', fontSize: '0.75rem', color: 'var(--text-main)', marginBottom: '0.5rem' }}
              />
            )}
            <textarea
              aria-label="Code"
              autoFocus
              value={editDialog.draft}
              onChange={(e) => setEditDialog({ ...editDialog, draft: e.target.value })}
              rows={12}
              style={{ width: '100%', background: 'var(--bg-input)', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-xs)', padding: '0.6rem', fontSize: '0.75rem', fontFamily: 'var(--font-mono)', color: 'var(--text-main)', resize: 'vertical' }}
            />
            <DialogFooter>
              <button className="btn-modern-ghost" onClick={() => setEditDialog(null)}>Cancel</button>
              <button className="btn-modern-primary" onClick={commitEditDialog}>Save</button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {printing && createPortal(
        <div className="slides-print-area" aria-hidden="true">
          {slides.map((slide) => (
            <div key={slide.id} className="slides-print-page" style={{ background: slide.background ?? THEME_PRESETS[theme].background }}>
              <div style={{ position: 'relative', width: `${REFERENCE_W}px`, height: `${REFERENCE_H}px` }}>{renderElementsFor(slide, { readOnly: true })}</div>
            </div>
          ))}
        </div>,
        document.body
      )}

      {presenting && createPortal(
        <div className="slide-present-overlay">
          <div ref={presentStageRef} key={slides[presentIndex].id} className="slide-present-stage" style={{ position: 'relative', background: slides[presentIndex].background ?? THEME_PRESETS[theme].background }}>
            <div style={{ position: 'relative', width: `${REFERENCE_W}px`, height: `${REFERENCE_H}px`, zoom: presentZoom }}>
              {renderElementsFor(slides[presentIndex], { readOnly: true, animate: true })}
            </div>
          </div>
          <button className="slide-present-close" onClick={() => setPresenting(false)} title="Exit presentation (Esc)">
            <X size={18} />
          </button>
          <div className="slide-present-nav">{presentIndex + 1} / {slides.length}</div>
        </div>,
        document.body
      )}
    </div>
  );
});
