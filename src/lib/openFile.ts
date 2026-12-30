/**
 * Opening a file someone added (CRM files, a board card's files, an email's
 * files). A file opened in a tab runs under LiferOS's own address, so only
 * types that can't carry script open there (PDFs, common pictures, plain text);
 * anything else (HTML, SVG…) is downloaded instead.
 */
export const VIEWABLE_TYPES = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'text/plain', 'text/csv']);

/**
 * For a file that has to be fetched first (from the CRM's storage, a mail
 * server…): opens its tab right away, while the click still counts. Browsers
 * block a tab opened once the file arrives, so without this nothing would open.
 * Returns null for files that download instead.
 */
export function tabForFile(type: string): Window | null {
  if (!VIEWABLE_TYPES.has(type)) return null;
  const tab = window.open('', '_blank');
  if (tab) {
    tab.opener = null;
    tab.document.title = 'Opening…';
  }
  return tab;
}

/**
 * Opens the contents in a new tab when that's safe, or downloads them under
 * their name. Pass the tab from tabForFile when the contents were fetched first.
 */
export function openOrDownload(contents: Blob | Uint8Array<ArrayBuffer>, type: string, name: string, download = false, tab: Window | null = null): void {
  const viewable = VIEWABLE_TYPES.has(type);
  // The contents are re-typed from the allow-list, never trusted from the upload.
  const blob = new Blob([contents], { type: viewable ? type : 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  if (viewable && !download) {
    if (tab && !tab.closed) tab.location.href = url;
    else window.open(url, '_blank', 'noopener');
  } else {
    tab?.close();
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
  }
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
