/**
 * Odin's story card: what an agent (or a playing scene) is explaining, beside the globe — a title, the narration,
 * pictures and news, with where they're from. It lives inside Odin's own frame (`.gev-native-wrapper`), so it shows
 * in fullscreen too, and is styled with Odin's skin (`.odin-story` in src/components/odin/odinTheme.css).
 * Everything an agent sends is shown as text (never HTML), and links open only web addresses, in a new tab.
 */

export interface StoryImage {
  url: string;
  caption?: string;
  /** Who made it, or where it's from ("Wikimedia Commons · CC BY-SA"). */
  credit?: string;
  /** The page it's from, opened when the picture is clicked. */
  page?: string;
}

export interface StoryNews {
  title: string;
  url: string;
  source?: string;
  /** ISO date or GDELT's 20261007T101500Z. */
  date?: string;
  image?: string;
}

export interface Story {
  title?: string;
  text?: string;
  images?: StoryImage[];
  news?: StoryNews[];
  /** "Scene 2 of 4" while a scene plays. */
  step?: string;
}

const MAX_IMAGES = 8;
const MAX_NEWS = 10;

let card: HTMLElement | null = null;

/** Only web addresses, nothing else (no javascript:, data: or file:). */
export function webAddress(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

/** "7 Oct 2026" in the person's date order, from ISO or GDELT's compact form. */
function dayOf(value: string | undefined, locale: string | undefined): string {
  if (!value) return '';
  const compact = /^(\d{4})(\d{2})(\d{2})T?(\d{2})?(\d{2})?/.exec(value);
  const date = compact && !value.includes('-') ? new Date(Date.UTC(+compact[1]!, +compact[2]! - 1, +compact[3]!, +(compact[4] ?? 0), +(compact[5] ?? 0))) : new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' });
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function host(): HTMLElement | null {
  return document.querySelector<HTMLElement>('.gev-native-wrapper');
}

/** Shows (or replaces) the story card. Returns what it shows, in numbers. */
export function showStory(story: Story, locale?: string): { images: number; news: number } {
  const root = host();
  if (!root) return { images: 0, news: 0 };
  closeStory();
  const images = (story.images ?? []).map((i) => ({ ...i, url: webAddress(i.url) })).filter((i): i is StoryImage & { url: string } => Boolean(i.url)).slice(0, MAX_IMAGES);
  const news = (story.news ?? []).map((n) => ({ ...n, url: webAddress(n.url) })).filter((n): n is StoryNews & { url: string } => Boolean(n.url && n.title)).slice(0, MAX_NEWS);

  card = el('aside', 'odin-story');
  card.setAttribute('role', 'region');
  card.setAttribute('aria-label', story.title ? `Story: ${story.title}` : 'Story');

  const head = el('div', 'odin-story__head');
  const titles = el('div', 'odin-story__titles');
  if (story.step) titles.appendChild(el('span', 'odin-story__step', story.step));
  titles.appendChild(el('h3', 'odin-story__title', story.title || 'From Odin'));
  head.appendChild(titles);
  const close = el('button', 'odin-story__close');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close the story');
  close.textContent = '×';
  close.addEventListener('click', () => closeStory());
  head.appendChild(close);
  card.appendChild(head);

  if (images.length) {
    const media = el('div', 'odin-story__media');
    const main = el('figure', 'odin-story__figure');
    const big = el('img', 'odin-story__image');
    big.referrerPolicy = 'no-referrer';
    big.decoding = 'async';
    const caption = el('figcaption', 'odin-story__caption');
    main.append(big, caption);
    const show = (i: number) => {
      const image = images[i]!;
      big.src = image.url;
      big.alt = image.caption || story.title || 'Picture';
      caption.textContent = [image.caption, image.credit].filter(Boolean).join(' · ');
      caption.hidden = !caption.textContent;
      main.dataset.index = String(i);
      thumbs.querySelectorAll('button').forEach((b, j) => b.setAttribute('aria-pressed', String(j === i)));
    };
    big.addEventListener('click', () => {
      const image = images[Number(main.dataset.index) || 0]!;
      const target = webAddress(image.page) ?? image.url;
      window.open(target, '_blank', 'noopener,noreferrer');
    });
    // A picture that doesn't load is taken out, not left as a broken frame.
    big.addEventListener('error', () => {
      const i = Number(main.dataset.index) || 0;
      images.splice(i, 1);
      thumbs.children[i]?.remove();
      if (images.length) show(Math.min(i, images.length - 1));
      else media.remove();
    });
    const thumbs = el('div', 'odin-story__thumbs');
    images.forEach((image, i) => {
      const button = el('button', 'odin-story__thumb');
      button.type = 'button';
      button.setAttribute('aria-label', image.caption ? `Show: ${image.caption}` : `Picture ${i + 1}`);
      const img = el('img');
      img.src = image.url;
      img.alt = '';
      img.loading = 'lazy';
      img.referrerPolicy = 'no-referrer';
      img.addEventListener('error', () => button.remove());
      button.appendChild(img);
      button.addEventListener('click', () => show(images.indexOf(image)));
      thumbs.appendChild(button);
    });
    media.appendChild(main);
    if (images.length > 1) media.appendChild(thumbs);
    card.appendChild(media);
    show(0);
  }

  if (story.text) card.appendChild(el('p', 'odin-story__text', story.text));

  if (news.length) {
    card.appendChild(el('div', 'odin-story__label', 'In the news'));
    const list = el('ul', 'odin-story__news');
    for (const item of news) {
      const li = el('li');
      const link = el('a', 'odin-story__link', item.title);
      link.href = item.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      li.appendChild(link);
      const meta = [item.source, dayOf(item.date, locale)].filter(Boolean).join(' · ');
      if (meta) li.appendChild(el('span', 'odin-story__meta', meta));
      list.appendChild(li);
    }
    card.appendChild(list);
  }

  root.appendChild(card);
  return { images: images.length, news: news.length };
}

export function closeStory(): boolean {
  const had = Boolean(card);
  card?.remove();
  card = null;
  return had;
}

export const storyShown = () => Boolean(card?.isConnected);
