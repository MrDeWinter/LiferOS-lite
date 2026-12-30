import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Download } from 'lucide-react';
import { openOrDownload } from '../../lib/openFile';
import { fileSize } from '../../lib/mail/display';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import './files.css';

/**
 * A file previewed inside LiferOS (an email's files, a WhatsApp message's
 * files): a picture, a PDF in the browser's own viewer, text as text, a video
 * or a sound to play, with Download. Nothing in a file can run: anything else
 * is only downloaded. A file is either fetched as its contents (`load`) or
 * opened from LiferOS's own address for it (`url`).
 */

export interface PreviewFile {
  key: string;
  name: string;
  type: string;
  size?: number;
  /** Where LiferOS serves it, when it does (pictures, PDFs, videos and sound play from there). */
  url?: string;
  /** Where it downloads from, when LiferOS serves it. */
  downloadUrl?: string;
}

export type PreviewKind = 'picture' | 'pdf' | 'text' | 'video' | 'audio' | 'other';

const PICTURES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
const TEXT = new Set(['text/plain', 'text/csv']);
const VIDEOS = new Set(['video/mp4', 'video/webm']);
const SOUNDS = new Set(['audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/wav', 'audio/webm']);
/** Files fetched as their contents over this size aren't previewed (they're downloaded). */
export const PREVIEW_MAX = 25 * 1024 * 1024;

export const previewKindOf = (type: string): PreviewKind =>
  PICTURES.has(type) ? 'picture' : type === 'application/pdf' ? 'pdf' : TEXT.has(type) ? 'text' : VIDEOS.has(type) ? 'video' : SOUNDS.has(type) ? 'audio' : 'other';

type Shown = { url?: string; text?: string; bytes?: Uint8Array<ArrayBuffer>; problem?: string };

export const FilePreview: React.FC<{
  files: PreviewFile[];
  at: number;
  onMove: (at: number) => void;
  onClose: () => void;
  /** The file's contents, for files LiferOS doesn't serve at an address. */
  load?: (file: PreviewFile) => Promise<Uint8Array<ArrayBuffer>>;
}> = ({ files, at, onMove, onClose, load }) => {
  const file = files[at]!;
  const kind = !file.url && (file.size ?? 0) > PREVIEW_MAX ? 'other' : previewKindOf(file.type);
  const [shown, setShown] = useState<Shown | null>(null);

  useEffect(() => {
    let alive = true;
    let made: string | null = null;
    setShown(null);
    const failed = (error: unknown) => alive && setShown({ problem: error instanceof Error ? error.message : String(error) });
    if (file.url) {
      // Served by LiferOS: shown from there (text is read first, to be shown as text).
      if (kind === 'text') {
        fetch(file.url)
          .then(async (response) => {
            if (!response.ok) throw new Error(((await response.json().catch(() => null)) as { error?: string } | null)?.error ?? 'The file couldn’t be opened.');
            return response.text();
          })
          .then((text) => alive && setShown({ text: text.slice(0, 200_000) }), failed);
      } else setShown({ url: file.url });
    } else if (load) {
      load(file)
        .then((bytes) => {
          if (!alive) return;
          if (kind === 'text') setShown({ bytes, text: new TextDecoder().decode(bytes.subarray(0, 200_000)) });
          else if (kind !== 'other') {
            // Typed from the file's own claim, and only as what's shown: nothing else is opened.
            made = URL.createObjectURL(new Blob([bytes], { type: kind === 'pdf' ? 'application/pdf' : file.type }));
            setShown({ bytes, url: made });
          } else setShown({ bytes });
        }, failed);
    }
    return () => {
      alive = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [file, kind, load]);

  // Left and right go through the files.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' && at > 0) onMove(at - 1);
      if (e.key === 'ArrowRight' && at < files.length - 1) onMove(at + 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [at, files.length, onMove]);

  const download = () => {
    if (file.downloadUrl) {
      const a = document.createElement('a');
      a.href = file.downloadUrl;
      a.download = file.name;
      a.click();
    } else if (shown?.bytes) openOrDownload(shown.bytes, file.type, file.name, true);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="crm-dialog file-preview" style={{ maxWidth: 'min(1040px, calc(100% - 2rem))' }}>
        <DialogHeader>
          <DialogTitle className="file-preview__title">{file.name}</DialogTitle>
          <DialogDescription>
            {file.size ? fileSize(file.size) : ''}
            {files.length > 1 ? `${file.size ? ' · ' : ''}${at + 1} of ${files.length}` : ''}
          </DialogDescription>
        </DialogHeader>
        <div className="file-preview__stage">
          {!shown && <p className="file-preview__note">Opening the file…</p>}
          {shown?.problem && (
            <p className="crm-banner" data-tone="error" role="alert">
              {shown.problem}
            </p>
          )}
          {shown?.url && kind === 'picture' && (
            <img className="file-preview__picture" src={shown.url} alt={file.name} onError={() => setShown({ problem: 'The picture couldn’t be opened.' })} />
          )}
          {shown?.url && kind === 'pdf' && <iframe className="file-preview__pdf" src={shown.url} title={file.name} />}
          {shown?.url && kind === 'video' && (
            <video className="file-preview__video" src={shown.url} controls playsInline onError={() => setShown({ problem: 'The video couldn’t be played.' })} />
          )}
          {shown?.url && kind === 'audio' && <audio className="file-preview__audio" src={shown.url} controls onError={() => setShown({ problem: 'The sound couldn’t be played.' })} />}
          {shown?.text !== undefined && <pre className="file-preview__text">{shown.text}</pre>}
          {shown && !shown.problem && kind === 'other' && (
            <p className="file-preview__note">
              {!file.url && (file.size ?? 0) > PREVIEW_MAX ? 'This file is too big to preview here.' : 'There’s no preview for this kind of file.'} Download it to open it.
            </p>
          )}
        </div>
        <div className="file-preview__actions">
          {files.length > 1 && (
            <>
              <button type="button" className="btn-modern-ghost" onClick={() => onMove(at - 1)} disabled={at === 0} aria-label="The previous file">
                <ChevronLeft size={15} />
              </button>
              <button type="button" className="btn-modern-ghost" onClick={() => onMove(at + 1)} disabled={at === files.length - 1} aria-label="The next file">
                <ChevronRight size={15} />
              </button>
            </>
          )}
          <span className="file-preview__gap" />
          <button type="button" className="btn-modern-primary" onClick={download} disabled={!file.downloadUrl && !shown?.bytes}>
            <Download size={14} /> Download
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
