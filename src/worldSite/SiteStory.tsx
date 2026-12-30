import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play, Volume2 } from 'lucide-react';
import { readingMinutes, type SiteSnapshot } from '../lib/worlds/sites';
import { fileUrl } from './files';

/**
 * A chapter for readers. Read: the text, on a phone as pages that turn with a tap or a swipe (or scrolled,
 * if the reader prefers). Play: a passage at a time, the next with a tap, Space or the arrow, with the chapter's own
 * sound playing once the reader starts it. The author sets which a story opens with; the reader can switch.
 */

type Story = SiteSnapshot['stories'][number];

const STORY_FONTS: Record<string, string> = { book: 'Georgia, "Iowan Old Style", "Times New Roman", serif', clean: 'system-ui, "Segoe UI", sans-serif', typewriter: '"Courier New", ui-monospace, monospace' };

/** The story's typeface: one of LiferOS's three, or a Fontshare font loaded for it. */
function useStoryFont(font: string | undefined): string | undefined {
  useEffect(() => {
    if (!font || STORY_FONTS[font] || !/^[a-z0-9-]{2,40}$/.test(font)) return;
    const id = `site-font-${font}`;
    if (document.getElementById(id)) return;
    const link = document.createElement('link');
    link.id = id;
    link.rel = 'stylesheet';
    link.href = `https://api.fontshare.com/v2/css?f[]=${font}@400,500,700,400i&display=swap`;
    document.head.appendChild(link);
  }, [font]);
  if (!font) return undefined;
  return STORY_FONTS[font] ?? `"${font.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}", Georgia, serif`;
}

const narrowNow = () => window.matchMedia?.('(max-width: 720px)').matches ?? false;
const stillNow = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

export const ChapterReader: React.FC<{ snap: SiteSnapshot; story: Story; at: number; render: (html: string) => React.ReactNode }> = ({ snap, story, at, render }) => {
  const ch = story.chapters[at]!;
  const prev = story.chapters[at - 1];
  const next = story.chapters[at + 1];
  const [mode, setMode] = useState<'read' | 'play'>(snap.site.reading);
  const [narrow, setNarrow] = useState(narrowNow);
  const [pages, setPages] = useState(narrowNow);
  const font = useStoryFont(story.font);
  useEffect(() => {
    const mq = window.matchMedia?.('(max-width: 720px)');
    if (!mq) return;
    const on = () => setNarrow(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  // The chapter's sound: started by the reader (browsers only play after a tap), stopped on leaving.
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!ch.sound) return;
    const a = new Audio(fileUrl(snap, ch.sound.file));
    a.loop = ch.sound.loop;
    a.volume = Math.max(0, Math.min(1, ch.sound.volume));
    a.onpause = () => setPlaying(false);
    a.onplay = () => setPlaying(true);
    audio.current = a;
    return () => {
      a.pause();
      audio.current = null;
    };
  }, [snap, ch.sound]);
  const sound = (on: boolean) => {
    const a = audio.current;
    if (!a) return;
    if (on) void a.play().catch(() => setPlaying(false));
    else a.pause();
  };

  const head = (
    <header className="site-chapter__head">
      <a className="site-muted" href={`#/story/${story.id}`}>
        {story.name}
      </a>
      <p className="site-chapter__label">{ch.head}</p>
      <h1>{ch.title}</h1>
      <div className="site-chapter__bar">
        <span className="site-muted">{readingMinutes(ch.words)} min</span>
        <div className="site-tabs site-tabs--small" role="tablist" aria-label="How to read it">
          <button type="button" role="tab" aria-selected={mode === 'read'} onClick={() => setMode('read')}>
            Read
          </button>
          <button type="button" role="tab" aria-selected={mode === 'play'} onClick={() => setMode('play')}>
            Play
          </button>
        </div>
        {narrow && mode === 'read' && (
          <div className="site-tabs site-tabs--small" role="tablist" aria-label="Pages or scrolling">
            <button type="button" role="tab" aria-selected={pages} onClick={() => setPages(true)}>
              Pages
            </button>
            <button type="button" role="tab" aria-selected={!pages} onClick={() => setPages(false)}>
              Scroll
            </button>
          </div>
        )}
        {ch.sound && (
          <button type="button" className="site-iconbtn" aria-label={playing ? 'Stop the chapter’s sound' : 'Play the chapter’s sound'} aria-pressed={playing} title={playing ? 'Stop the sound' : 'Play the chapter’s sound'} onClick={() => sound(!playing)}>
            {playing ? <Pause size={16} /> : <Volume2 size={16} />}
          </button>
        )}
      </div>
    </header>
  );

  const foot = (
    <nav className="site-chapter__foot" aria-label="Chapters">
      {prev ? (
        <a href={`#/story/${story.id}/${prev.id}`}>
          <ChevronLeft size={15} /> {prev.head}
        </a>
      ) : (
        <span />
      )}
      {next ? (
        <a href={`#/story/${story.id}/${next.id}`}>
          {next.head}: {next.title} <ChevronRight size={15} />
        </a>
      ) : (
        <a href={`#/story/${story.id}`}>The end · back to {story.name}</a>
      )}
    </nav>
  );

  return (
    <article className="site-chapter" style={font ? { ['--story-font' as string]: font } : undefined}>
      {head}
      {mode === 'play' ? (
        <PlayText key={ch.id} html={ch.html} render={render} onStart={() => ch.sound && sound(true)} />
      ) : narrow && pages ? (
        <PagedText key={ch.id} render={render} html={ch.html} />
      ) : (
        <div className="site-chapter__text">{render(ch.html)}</div>
      )}
      {foot}
    </article>
  );
};

/** The chapter's top-level passages, for Play. */
function blocksOf(html: string): string[] {
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
  const root = doc.body.firstElementChild;
  if (!root) return [];
  return [...root.childNodes].map((n) => (n.nodeType === 1 ? (n as Element).outerHTML : n.textContent?.trim() ? `<p>${n.textContent}</p>` : '')).filter(Boolean);
}

const PlayText: React.FC<{ html: string; render: (html: string) => React.ReactNode; onStart: () => void }> = ({ html, render, onStart }) => {
  const blocks = useMemo(() => blocksOf(html), [html]);
  const [shown, setShown] = useState(0);
  const end = useRef<HTMLDivElement>(null);
  const more = () => {
    if (shown === 0) onStart();
    setShown((s) => Math.min(blocks.length, s + 1));
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input, textarea, button, a')) return;
      if (e.key === ' ' || e.key === 'ArrowRight' || e.key === 'Enter') {
        e.preventDefault();
        more();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  useEffect(() => {
    if (shown > 1) end.current?.scrollIntoView({ behavior: stillNow() ? 'auto' : 'smooth', block: 'end' });
  }, [shown]);
  return (
    <div className="site-chapter__text site-play">
      {blocks.slice(0, shown).map((b, i) => (
        <div key={i} className="site-play__block">
          {render(b)}
        </div>
      ))}
      <div ref={end} className="site-play__next">
        {shown < blocks.length ? (
          <button type="button" className="site-button" onClick={more}>
            {shown === 0 ? (
              <>
                <Play size={15} /> Begin
              </>
            ) : (
              'Go on'
            )}
          </button>
        ) : (
          <span className="site-muted">The end of the chapter.</span>
        )}
        {shown > 0 && shown < blocks.length && <span className="site-muted site-play__hint">or press Space</span>}
      </div>
    </div>
  );
};

const PagedText: React.FC<{ html: string; render: (html: string) => React.ReactNode }> = ({ html, render }) => {
  const frame = useRef<HTMLDivElement>(null);
  const flow = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [page, setPage] = useState(0);
  const [count, setCount] = useState(1);
  /** How far one page is from the next, measured from where the text's lines land. */
  const [stride, setStride] = useState(0);
  const gap = 40;
  useLayoutEffect(() => {
    const el = frame.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Once the columns are laid out at this width: where the second page starts, and how many there are.
  useLayoutEffect(() => {
    const f = flow.current;
    if (!f || !width) return;
    const base = f.getBoundingClientRect().left + page * (stride || width + gap);
    const lefts = [...new Set([...f.querySelectorAll('p, li, h2, h3, blockquote, img')].flatMap((n) => [...n.getClientRects()].map((r) => Math.round(r.left - base))))].sort((a, b) => a - b);
    const step = lefts.find((x) => x > width / 2) ?? width + gap;
    setStride(step);
    setCount(Math.max(1, Math.ceil((f.scrollWidth - 2) / step)));
  }, [width, html]); // eslint-disable-line react-hooks/exhaustive-deps
  const turn = (by: number) => setPage((p) => Math.max(0, Math.min(count - 1, p + by)));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') turn(1);
      if (e.key === 'ArrowLeft') turn(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  const down = useRef<{ x: number; y: number } | null>(null);
  return (
    <div className="site-pages">
      <div
        ref={frame}
        className="site-pages__frame"
        onPointerDown={(e) => {
          down.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerUp={(e) => {
          const d = down.current;
          down.current = null;
          if (!d || (e.target as HTMLElement).closest('a, .spoiler')) return;
          const dx = e.clientX - d.x;
          if (Math.abs(dx) > 40) return turn(dx < 0 ? 1 : -1);
          const r = frame.current!.getBoundingClientRect();
          const at = (e.clientX - r.left) / r.width;
          if (at > 0.65) turn(1);
          else if (at < 0.35) turn(-1);
        }}
      >
        <div ref={flow} className="site-pages__flow site-chapter__text" style={{ columnWidth: width || undefined, columnGap: gap, transform: `translateX(${-page * (stride || width + gap)}px)`, transition: stillNow() ? 'none' : undefined }}>
          {render(html)}
        </div>
      </div>
      <div className="site-pages__bar">
        <button type="button" className="site-iconbtn" aria-label="The page before" disabled={page === 0} onClick={() => turn(-1)}>
          <ChevronLeft size={18} />
        </button>
        <span className="site-muted">
          {page + 1} of {count}
        </span>
        <button type="button" className="site-iconbtn" aria-label="The next page" disabled={page >= count - 1} onClick={() => turn(1)}>
          <ChevronRight size={18} />
        </button>
      </div>
    </div>
  );
};
