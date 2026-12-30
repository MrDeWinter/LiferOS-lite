import React, { useEffect, useState } from 'react';
import { Download, Laptop, Smartphone, ShieldAlert, Check } from 'lucide-react';
import { RELEASES_REPO, isWebEdition } from '../../lib/edition';
import { dateLocale } from '../../lib/region';
import { LiferosLogo } from '../LiferosLogo';
import { CompanionGet, useSiteCompanion } from './CompanionGet';
import './download.css';

/**
 * The Download page: the desktop app for Windows and LiferCompanion for Android, from the newest release in
 * LiferOS's public releases repository on GitHub (RELEASES_REPO). Until one is published it says so. On the website,
 * LiferCompanion comes from the website itself (CompanionGet), so a phone needs no computer and no GitHub.
 */

interface ReleaseFile {
  name: string;
  url: string;
  size: number;
}

interface Release {
  version: string;
  publishedAt: string;
  notes: string;
  desktop: ReleaseFile | null;
  phone: ReleaseFile | null;
}

type Loaded = { state: 'loading' } | { state: 'none' } | { state: 'failed' } | { state: 'ready'; release: Release };

interface GitHubAsset {
  name: string;
  browser_download_url: string;
  size: number;
}

async function newestRelease(repo: string, signal: AbortSignal): Promise<Release | null> {
  const response = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, { signal, headers: { accept: 'application/vnd.github+json' } });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  const json = (await response.json()) as { tag_name?: string; name?: string; published_at?: string; body?: string; assets?: GitHubAsset[] };
  const file = (test: RegExp): ReleaseFile | null => {
    const asset = json.assets?.find((a) => test.test(a.name));
    return asset ? { name: asset.name, url: asset.browser_download_url, size: asset.size } : null;
  };
  return {
    version: (json.tag_name ?? json.name ?? '').replace(/^v/, ''),
    publishedAt: json.published_at ?? '',
    notes: (json.body ?? '').trim(),
    desktop: file(/\.exe$/i),
    phone: file(/\.apk$/i),
  };
}

const megabytes = (bytes: number) => `${Math.max(1, Math.round(bytes / (1024 * 1024)))} MB`;

export const DownloadPage: React.FC = () => {
  const siteCompanion = useSiteCompanion();
  const [loaded, setLoaded] = useState<Loaded>(() => (RELEASES_REPO ? { state: 'loading' } : { state: 'none' }));

  useEffect(() => {
    if (!RELEASES_REPO) return;
    const abort = new AbortController();
    newestRelease(RELEASES_REPO, abort.signal)
      .then((release) => setLoaded(release ? { state: 'ready', release } : { state: 'none' }))
      .catch(() => !abort.signal.aborted && setLoaded({ state: 'failed' }));
    return () => abort.abort();
  }, []);

  const release = loaded.state === 'ready' ? loaded.release : null;
  const when = release?.publishedAt ? new Date(release.publishedAt).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'long', year: 'numeric' }) : '';

  const waiting =
    loaded.state === 'loading' ? (
      <p className="download__status">Looking for the newest version…</p>
    ) : loaded.state === 'failed' ? (
      <p className="download__status">GitHub, where the downloads are kept, didn’t answer. Try again in a moment.</p>
    ) : (
      <p className="download__status">The first release is on its way. It shows here as soon as it’s published.</p>
    );

  return (
    <div className="download">
      <header className="download__head">
        <LiferosLogo />
        <div>
          <h1 className="t-title2">Get LiferOS on your computer and phone</h1>
          <p className="download__lead">
            {isWebEdition
              ? 'The website and LiferCompanion have your Workspace, CRM, Mail, The Temple and the Academy, with or without a computer. The desktop app adds what runs on your computer.'
              : 'You’re in the desktop app already. LiferCompanion brings LiferOS to your Android phone.'}
          </p>
        </div>
      </header>

      <section className="download__card hud-panel" aria-labelledby="download-desktop">
        <div className="download__card-head">
          <span className="download__icon" aria-hidden="true">
            <Laptop size={18} />
          </span>
          <div>
            <h2 id="download-desktop" className="t-headline">
              LiferOS for Windows
            </h2>
            <p className="t-footnote">Windows 10 or 11, 64-bit · about 4 GB free space · 8 GB of memory or more</p>
          </div>
        </div>
        <ul className="download__list">
          {['Odin, the live globe, with its voice assistant', 'The Company: your AI agents', 'Automation', 'WhatsApp in the CRM', 'Focus sessions in The Temple', 'Everything the website has'].map((item) => (
            <li key={item}>
              <Check size={13} aria-hidden="true" />
              {item}
            </li>
          ))}
        </ul>
        {release?.desktop ? (
          <>
            <a className="btn-modern-primary download__button" href={release.desktop.url} download>
              <Download size={15} aria-hidden="true" />
              Download LiferOS {release.version} ({megabytes(release.desktop.size)})
            </a>
            <p className="t-footnote">Released {when}. Once installed, it keeps itself up to date.</p>
            <div className="download__steps" role="note">
              <ShieldAlert size={16} aria-hidden="true" />
              <div>
                <strong>When Windows says “Windows protected your PC”</strong>
                <p>The beta isn’t signed with a publisher certificate yet, so Windows doesn’t know it. Click <strong>More info</strong>, then <strong>Run anyway</strong>. You only do this once.</p>
                <p>Windows’ firewall then asks once whether LiferOS may use your network (and again for The Business and Automation when you set them up): choose <strong>Allow</strong>, on private networks. That’s how your phone reaches LiferOS at home.</p>
              </div>
            </div>
          </>
        ) : (
          waiting
        )}
      </section>

      <section className="download__card hud-panel" aria-labelledby="download-phone">
        <div className="download__card-head">
          <span className="download__icon" aria-hidden="true">
            <Smartphone size={18} />
          </span>
          <div>
            <h2 id="download-phone" className="t-headline">
              LiferCompanion for Android
            </h2>
            <p className="t-footnote">Android 10 or later</p>
          </div>
        </div>
        <p className="download__text">Today, The Temple, your Workspace, the CRM, Mail, the games and chat on your phone, with notifications. It works from your LiferOS account, so your computer can be off.</p>
        {siteCompanion ? (
          <CompanionGet companion={siteCompanion} />
        ) : siteCompanion === undefined ? (
          <p className="download__status">Looking for the newest version…</p>
        ) : release?.phone ? (
          <>
            <a className="btn-modern-secondary download__button" href={release.phone.url} download>
              <Download size={15} aria-hidden="true" />
              Download LiferCompanion ({megabytes(release.phone.size)})
            </a>
            <ol className="download__how">
              <li>Open this page on your phone and tap Download, or download it here and send the file to your phone.</li>
              <li>Open the downloaded file. Android asks to allow installing apps from your browser: allow it, then go back and tap Install.</li>
              <li>Open LiferCompanion and sign in with your LiferOS account.</li>
            </ol>
          </>
        ) : (
          waiting
        )}
      </section>

      {release?.notes && (
        <section className="download__card hud-panel" aria-labelledby="download-new">
          <h2 id="download-new" className="t-headline">
            What’s new in {release.version}
          </h2>
          <p className="download__notes">{release.notes}</p>
        </section>
      )}
    </div>
  );
};
