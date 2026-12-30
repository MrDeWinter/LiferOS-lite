import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Download, ExternalLink } from 'lucide-react';
import { isWebEdition } from '../../lib/edition';
import '../phone/phone.css';
import './download.css';

/**
 * LiferCompanion straight from the website, no computer needed: the website carries the APK it was deployed with
 * (`/download/LiferCompanion.apk`, described by `/download/lifercompanion.json`, put there by `npm run web:deploy`).
 * A phone scans the code to download it, installs it, and signs in with the LiferOS account; the APK already knows
 * this website, and "Open in LiferCompanion" tells an installed one which website to use (`liferos-relay://online`).
 * Shown on the Download page and in Settings → Phone on the website.
 */

export interface SiteCompanion {
  versionName: string;
  size: number;
  builtAt: string;
  url: string;
}

/** The LiferCompanion this website carries, or null when it carries none (the desktop app, or a site deployed without one). */
export function useSiteCompanion(): SiteCompanion | null | undefined {
  const [found, setFound] = useState<SiteCompanion | null | undefined>(isWebEdition ? undefined : null);
  useEffect(() => {
    if (!isWebEdition) return;
    const abort = new AbortController();
    fetch('/download/lifercompanion.json', { signal: abort.signal, cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok || !(response.headers.get('content-type') ?? '').includes('json')) return null;
        const json = (await response.json()) as Partial<SiteCompanion>;
        return typeof json.url === 'string' && json.url.startsWith('/download/') && typeof json.versionName === 'string'
          ? { versionName: json.versionName, size: Number(json.size) || 0, builtAt: String(json.builtAt ?? ''), url: json.url }
          : null;
      })
      .then((value) => setFound(value))
      .catch(() => !abort.signal.aborted && setFound(null));
    return () => abort.abort();
  }, []);
  return found;
}

const onAndroid = () => typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent);

/** The address an installed LiferCompanion opens to use this website. */
export const openInCompanionLink = () => `liferos-relay://online?site=${encodeURIComponent(window.location.origin)}`;

const megabytes = (bytes: number) => `${Math.max(1, Math.round(bytes / (1024 * 1024)))} MB`;

export const CompanionGet: React.FC<{ companion: SiteCompanion }> = ({ companion }) => {
  const address = new URL(companion.url, window.location.origin).href;
  const [code, setCode] = useState('');
  const android = onAndroid();

  useEffect(() => {
    let live = true;
    QRCode.toString(address, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } })
      .then((svg) => live && setCode(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`))
      .catch(() => live && setCode(''));
    return () => {
      live = false;
    };
  }, [address]);

  return (
    <div className="companion-get">
      <div className="phone-qr">
        {!android && (
          <div className="phone-qr__code">{code && <img src={code} alt="A code to scan with your phone's camera: it downloads LiferCompanion" />}</div>
        )}
        <div className="phone-qr__steps">
          <ol>
            {android ? (
              <li>Tap Download below.</li>
            ) : (
              <li>Point your Android phone’s camera at the code and open the link: LiferCompanion downloads.</li>
            )}
            <li>Open the downloaded file. Android asks to allow installing apps from your browser: allow it, then go back and tap Install.</li>
            <li>Open LiferCompanion and tap <strong>Sign in to LiferOS</strong> with your LiferOS email and password. Your computer doesn’t need to be on.</li>
          </ol>
        </div>
      </div>
      <div className="phone-actions">
        <a className="btn-modern-primary download__button" href={companion.url} download="LiferCompanion.apk">
          <Download size={15} aria-hidden="true" />
          Download LiferCompanion {companion.versionName}
          {companion.size ? ` (${megabytes(companion.size)})` : ''}
        </a>
        {android && (
          <a className="btn-modern-secondary download__button" href={openInCompanionLink()}>
            <ExternalLink size={15} aria-hidden="true" />
            Already installed? Open it here
          </a>
        )}
      </div>
    </div>
  );
};
