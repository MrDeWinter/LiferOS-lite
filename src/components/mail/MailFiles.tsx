import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FileText, Paperclip } from 'lucide-react';
import type { MailAccount, MailFile } from '../../lib/mail/types';
import { fetchMailFile } from '../../lib/mail/relay';
import { fileSize } from '../../lib/mail/display';
import { FilePreview, previewKindOf, type PreviewFile } from '../files/FilePreview';

/**
 * An email's files, as Gmail shows them: pictures as small previews, other
 * files by name, and a click opens the file in a preview (pictures, PDFs and
 * plain text) with Download. Files are fetched from the mail server only when
 * they're shown, and nothing in them can run: pictures are drawn as pictures,
 * PDFs by the browser's own viewer, text as text; anything else is downloaded.
 */

/** Pictures up to this size get a small preview in the email (bigger ones on request). */
const THUMB_MAX = 5 * 1024 * 1024;

type Fetched = { bytes: Uint8Array<ArrayBuffer>; name: string; type: string };
// Files fetched this session, so a preview after its small picture doesn't fetch it twice.
const fetched = new Map<string, Promise<Fetched>>();
function fetchOnce(account: MailAccount, folder: string, uid: number, file: MailFile): Promise<Fetched> {
  const key = `${account.id}|${folder}|${uid}|${file.part ?? file.index}`;
  let got = fetched.get(key);
  if (!got) {
    got = fetchMailFile(account, folder, uid, file);
    got.catch(() => fetched.delete(key));
    fetched.set(key, got);
    if (fetched.size > 40) fetched.delete(fetched.keys().next().value!);
  }
  return got;
}

/** A picture file's contents as an address for <img>, typed as the picture it says it is. */
function usePictureUrl(account: MailAccount, folder: string, uid: number, file: MailFile, wanted: boolean): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!wanted) return;
    let made: string | null = null;
    let alive = true;
    fetchOnce(account, folder, uid, file)
      .then((got) => {
        if (!alive) return;
        made = URL.createObjectURL(new Blob([got.bytes], { type: file.type }));
        setUrl(made);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [account, folder, uid, file, wanted]);
  return url;
}

const FileTile: React.FC<{ account: MailAccount; folder: string; uid: number; file: MailFile; onOpen: () => void }> = ({ account, folder, uid, file, onOpen }) => {
  const kind = previewKindOf(file.type);
  const picture = kind === 'picture' && file.size <= THUMB_MAX;
  const url = usePictureUrl(account, folder, uid, file, picture);
  if (!picture) {
    return (
      <button type="button" className="file-chip" onClick={onOpen} title={`Preview “${file.name}”`}>
        {kind === 'other' ? <Paperclip size={13} /> : <FileText size={13} />}
        <span className="file-chip__name">{file.name}</span>
        <span className="file-chip__size">{fileSize(file.size)}</span>
      </button>
    );
  }
  return (
    <button type="button" className="file-tile" onClick={onOpen} title={`Preview “${file.name}”`}>
      <span className="file-tile__picture">{url ? <img src={url} alt="" /> : <span className="file-tile__waiting" aria-hidden="true" />}</span>
      <span className="file-tile__name">{file.name}</span>
      <span className="file-chip__size">{fileSize(file.size)}</span>
    </button>
  );
};

export const MailFiles: React.FC<{ account: MailAccount; folder: string; uid: number; files: MailFile[] }> = ({ account, folder, uid, files }) => {
  const [preview, setPreview] = useState<number | null>(null);
  const previewFiles = useMemo<PreviewFile[]>(() => files.map((f) => ({ key: `${f.index}-${f.part ?? ''}`, name: f.name, type: f.type, size: f.size })), [files]);
  const load = useCallback(
    async (file: PreviewFile) => (await fetchOnce(account, folder, uid, files[previewFiles.indexOf(file)]!)).bytes,
    [account, folder, uid, files, previewFiles],
  );
  if (files.length === 0) return null;
  return (
    <>
      <div className="file-list" aria-label="Attached files">
        {files.map((f, i) => (
          <FileTile key={`${f.index}-${f.part ?? ''}`} account={account} folder={folder} uid={uid} file={f} onOpen={() => setPreview(i)} />
        ))}
      </div>
      {preview !== null && <FilePreview files={previewFiles} at={preview} onMove={setPreview} onClose={() => setPreview(null)} load={load} />}
    </>
  );
};
