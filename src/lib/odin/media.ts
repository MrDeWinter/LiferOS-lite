import type { StoryImage, StoryNews } from './storyCard';

/**
 * Pictures and news about something, for Odin's story cards (agents' `story` steps with `find`, and odin_media):
 * news from Google News search through Odin's own route (`/api/news-search`), or GDELT's (`/api/gdelt-news`, which
 * often refuses or takes over ten seconds) when that fails; pictures from Wikipedia's page image and Wikimedia
 * Commons (with who made them and their licence). All keyless.
 */

interface GdeltArticle {
  title?: string;
  url?: string;
  domain?: string;
  seenDate?: string;
  image?: string;
}

interface SearchedArticle {
  title?: string;
  url?: string;
  domain?: string;
  publishedAt?: string | null;
}

/** News about `query` from the last `days` days: Google News, else GDELT. */
export async function findNews(query: string, days = 3, signal?: AbortSignal): Promise<StoryNews[]> {
  try {
    const response = await fetch(`/api/news-search?q=${encodeURIComponent(query)}&days=${Math.round(days)}`, { signal });
    if (response.ok) {
      const body = (await response.json()) as { articles?: SearchedArticle[] };
      const articles = (body.articles ?? []).filter((a) => a.title && a.url);
      if (articles.length) return articles.map((a) => ({ title: a.title!.replace(/ - [^-]+$/, ''), url: a.url!, source: a.domain, date: a.publishedAt ?? undefined }));
    }
  } catch (error) {
    if (signal?.aborted) throw error;
  }
  return findGdeltNews(query, days, signal);
}

/** GDELT's news search (at most a call every few seconds: Odin's route queues and caches). */
async function findGdeltNews(query: string, days: number, signal?: AbortSignal): Promise<StoryNews[]> {
  const response = await fetch(`/api/gdelt-news?q=${encodeURIComponent(query)}&days=${Math.round(days)}`, { signal });
  if (!response.ok) throw new Error(response.status === 502 ? 'The news search is busy; try again in a moment.' : `The news search answered ${response.status}.`);
  const articles = (await response.json()) as GdeltArticle[];
  const seen = new Set<string>();
  return articles
    .filter((a) => a.title && a.url)
    .filter((a) => {
      const key = a.title!.toLowerCase().slice(0, 60);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((a) => ({ title: a.title!, url: a.url!, source: a.domain, date: a.seenDate, ...(a.image ? { image: a.image } : {}) }));
}

const WIKI = 'https://en.wikipedia.org';
const COMMONS = 'https://commons.wikimedia.org/w/api.php';

/** Strips the HTML Wikimedia's metadata comes in. */
const plain = (html: unknown) => (typeof html === 'string' ? html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim() : '');

/** Pictures of `query`: its Wikipedia article's own image first, then matching files on Wikimedia Commons. */
export async function findPictures(query: string, max = 6, signal?: AbortSignal): Promise<StoryImage[]> {
  const pictures: StoryImage[] = [];
  try {
    const search = await fetch(`${WIKI}/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=1&format=json&origin=*`, { signal }).then((r) => r.json());
    const title = search?.query?.search?.[0]?.title as string | undefined;
    if (title) {
      const summary = await fetch(`${WIKI}/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`, { signal }).then((r) => r.json());
      const url = summary?.originalimage?.source ?? summary?.thumbnail?.source;
      if (url) pictures.push({ url, caption: summary.title, credit: 'Wikipedia', page: summary?.content_urls?.desktop?.page });
    }
  } catch (error) {
    if (signal?.aborted) throw error;
  }
  try {
    const params = new URLSearchParams({
      action: 'query',
      generator: 'search',
      gsrnamespace: '6',
      gsrsearch: `${query} filetype:bitmap`,
      gsrlimit: String(max + 4),
      prop: 'imageinfo',
      iiprop: 'url|extmetadata',
      iiurlwidth: '960',
      format: 'json',
      origin: '*',
    });
    const got = await fetch(`${COMMONS}?${params}`, { signal }).then((r) => r.json());
    const pages = Object.values((got?.query?.pages ?? {}) as Record<string, { index?: number; title?: string; imageinfo?: { thumburl?: string; url?: string; descriptionurl?: string; extmetadata?: Record<string, { value?: string }> }[] }>);
    pages.sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    for (const page of pages) {
      const info = page.imageinfo?.[0];
      const url = info?.thumburl ?? info?.url;
      if (!url || pictures.some((p) => p.url === url)) continue;
      const meta = info?.extmetadata ?? {};
      const caption = plain(meta.ImageDescription?.value).slice(0, 140) || (page.title ?? '').replace(/^File:/, '').replace(/\.[a-z]+$/i, '');
      const credit = [plain(meta.Artist?.value).slice(0, 60), plain(meta.LicenseShortName?.value)].filter(Boolean).join(' · ');
      pictures.push({ url, caption, credit: credit ? `Wikimedia Commons · ${credit}` : 'Wikimedia Commons', page: info?.descriptionurl });
      if (pictures.length >= max) break;
    }
  } catch (error) {
    if (signal?.aborted) throw error;
  }
  return pictures.slice(0, max);
}

/** Starts finding both; each comes when it comes (globeActions starts this as soon as a call that needs it begins). */
export function startMedia(query: string, days = 3, pictures = 6): { images: Promise<StoryImage[]>; news: Promise<StoryNews[] | string> } {
  return {
    images: findPictures(query, pictures).catch(() => [] as StoryImage[]),
    news: findNews(query, days).catch((e: unknown) => (e instanceof Error ? e.message : String(e))),
  };
}

/** Both, within `ms`: what came back in time (news is the slow one: GDELT allows a call every few seconds). */
export async function findMedia(query: string, { days = 3, ms = 5000, pictures = 6 }: { days?: number; ms?: number; pictures?: number } = {}): Promise<{ images: StoryImage[]; news: StoryNews[]; newsProblem?: string; late?: Promise<StoryNews[]> }> {
  const controller = new AbortController();
  const news = findNews(query, days, controller.signal);
  const images = findPictures(query, pictures).catch(() => [] as StoryImage[]);
  const timeout = new Promise<'late'>((resolve) => window.setTimeout(() => resolve('late'), ms));
  const [gotImages, gotNews] = await Promise.all([Promise.race([images, timeout.then(() => [] as StoryImage[])]), Promise.race([news.then((n) => n as StoryNews[] | 'late', (e: unknown) => (e instanceof Error ? e.message : String(e))), timeout])]);
  if (gotNews === 'late') return { images: gotImages, news: [], late: news.catch(() => []) };
  if (typeof gotNews === 'string') return { images: gotImages, news: [], newsProblem: gotNews };
  return { images: gotImages, news: gotNews };
}
