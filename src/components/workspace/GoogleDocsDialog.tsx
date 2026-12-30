import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink, FileSpreadsheet, FileText, Loader2, Search } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import type { DocumentNote, PersonId } from '../../types';
import { useGoogle } from '../../lib/google/account';
import { allowGoogleDocs, googleDocsState, googleFileIdFrom, listGoogleFiles, readGoogleFile, writeGoogleFile, type GoogleFile, type GoogleKind } from '../../lib/google/docs';
import { openSettings } from '../../lib/settings';
import { dateLocale } from '../../lib/region';

/**
 * File → Import from Google Docs / Export to Google Docs (and the same for Sheets). The first time, it asks Google to
 * allow Docs and Sheets for LiferOS, through the person's own Google app (Settings → Calendar → Google).
 */
interface Props {
  open: boolean;
  onClose: () => void;
  mode: 'import' | 'export';
  kind: GoogleKind;
  personId: PersonId;
  /** Export: the page's name, the copy made before, and its file (Word or Excel). */
  pageTitle?: string;
  existing?: DocumentNote['googleFile'];
  makeFile?: () => Promise<Blob>;
  onExported?: (file: NonNullable<DocumentNote['googleFile']>) => void;
  /** Import: the file Google sent, made into a page by the Workspace. */
  onImport?: (file: { name: string; data: ArrayBuffer; url: string; id: string }) => Promise<void>;
}

const appName = (kind: GoogleKind) => (kind === 'spreadsheet' ? 'Google Sheets' : 'Google Docs');
const fileWord = (kind: GoogleKind) => (kind === 'spreadsheet' ? 'Sheet' : 'Doc');
const when = (iso?: string) => (iso && !Number.isNaN(Date.parse(iso)) ? new Date(iso).toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' }) : '');

export function GoogleDocsDialog({ open, onClose, mode, kind, personId, pageTitle = '', existing, makeFile, onExported, onImport }: Props) {
  useGoogle(personId); // so connecting shows at once
  const state = googleDocsState(personId);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [files, setFiles] = useState<GoogleFile[] | null>(null);
  const [query, setQuery] = useState('');
  const [link, setLink] = useState('');
  const [name, setName] = useState(pageTitle);
  const [target, setTarget] = useState<'update' | 'new'>(existing ? 'update' : 'new');
  const [done, setDone] = useState<{ url: string; updated: boolean } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open) return;
    setProblem(null);
    setDone(null);
    setBusy(null);
    setName(pageTitle);
    setTarget(existing && existing.kind === kind ? 'update' : 'new');
    setLink('');
    // pageTitle and existing are read as the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // The person's Docs (or Sheets), newest first, or those whose name has the words.
  useEffect(() => {
    if (!open || mode !== 'import' || state !== 'ready') return;
    let gone = false;
    const t = window.setTimeout(
      () => {
        listGoogleFiles(personId, kind, query)
          .then((list) => !gone && setFiles(list))
          .catch((e) => !gone && setProblem(e instanceof Error ? e.message : String(e)));
      },
      query ? 300 : 0,
    );
    return () => {
      gone = true;
      window.clearTimeout(t);
    };
  }, [open, mode, state, query, kind, personId]);

  const allow = async () => {
    setProblem(null);
    setBusy('allow');
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await allowGoogleDocs(personId, controller.signal);
    } catch (e) {
      if (!controller.signal.aborted) setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const importFile = async (id: string) => {
    if (!onImport) return;
    setProblem(null);
    setBusy(id);
    try {
      const got = await readGoogleFile(personId, id, kind);
      await onImport({ ...got, id });
      onClose();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const exportPage = async () => {
    if (!makeFile) return;
    setProblem(null);
    setBusy('export');
    try {
      const blob = await makeFile();
      const fileId = target === 'update' && existing?.kind === kind ? existing.id : undefined;
      const got = await writeGoogleFile(personId, { kind, name: name.trim() || pageTitle || 'Untitled', blob, fileId });
      onExported?.({ id: got.id, url: got.url, kind, at: new Date().toISOString() });
      setDone({ url: got.url, updated: got.updated });
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const linkId = googleFileIdFrom(link);
  const Icon = kind === 'spreadsheet' ? FileSpreadsheet : FileText;

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          abortRef.current?.abort();
          onClose();
        }
      }}
    >
      <DialogContent className="office-dialog sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{mode === 'import' ? `Import from ${appName(kind)}` : `Export to ${appName(kind)}`}</DialogTitle>
          <DialogDescription>
            {mode === 'import'
              ? `A ${fileWord(kind)} you pick becomes a new page here, with its ${kind === 'spreadsheet' ? 'values (its first sheet)' : 'text, formatting, tables, pictures and comments'}. The ${fileWord(kind)} stays as it is in Google.`
              : `This page goes to your Google Drive as a ${fileWord(kind)}${kind === 'spreadsheet' ? ', with its formulas and formatting' : ', with its formatting, tables, pictures and open comments'}. The page here stays as it is.`}
          </DialogDescription>
        </DialogHeader>

        {state === 'no-app' && (
          <div className="office-dialog-body">
            <p className="office-dialog-note">
              LiferOS reaches {appName(kind)} through your own Google Cloud app, set up once in Settings → Calendar → Google. Turn on the <strong>Google Drive API</strong> in that project and add the two Google Drive scopes
              (<code>drive.readonly</code> and <code>drive.file</code>) to its consent screen.
            </p>
            <DialogFooter>
              <button type="button" className="btn-modern-primary" onClick={() => { onClose(); openSettings('calendar'); }}>
                Set up Google
              </button>
            </DialogFooter>
          </div>
        )}

        {(state === 'not-connected' || state === 'needs-docs' || state === 'needs-sign-in') && (
          <div className="office-dialog-body">
            <p className="office-dialog-note">
              {state === 'needs-sign-in'
                ? 'Google needs you to sign in again.'
                : state === 'not-connected'
                  ? `Sign in with Google to use ${appName(kind)} here.`
                  : `Allow ${appName(kind)} for LiferOS: Google asks once.`}{' '}
              LiferOS reads only the files you pick, and changes only the copies it makes. The sign-in stays on this device.
            </p>
            {problem && <p className="office-dialog-problem" role="alert">{problem}</p>}
            <DialogFooter>
              <button type="button" className="btn-modern-primary" onClick={allow} disabled={busy === 'allow'}>
                {busy === 'allow' ? (
                  <>
                    <Loader2 size={13} className="office-spin" /> Waiting for Google…
                  </>
                ) : state === 'needs-sign-in' ? (
                  'Sign In Again'
                ) : (
                  `Allow ${appName(kind)}`
                )}
              </button>
            </DialogFooter>
          </div>
        )}

        {state === 'ready' && mode === 'import' && (
          <div className="office-dialog-body">
            <div className="office-search-box">
              <Search size={14} aria-hidden="true" />
              <input aria-label={`Find a ${fileWord(kind)}`} value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Find a ${fileWord(kind)} by name`} autoFocus />
            </div>
            <div className="office-file-list" role="list" aria-busy={files === null}>
              {files === null && !problem && <div className="office-search-empty">Asking Google for your {kind === 'spreadsheet' ? 'Sheets' : 'Docs'}…</div>}
              {files?.length === 0 && <div className="office-search-empty">{query ? 'No file has that in its name.' : `No ${kind === 'spreadsheet' ? 'Sheets' : 'Docs'} in your Google Drive yet.`}</div>}
              {files?.map((f) => (
                <button key={f.id} type="button" role="listitem" className="office-file-row" onClick={() => importFile(f.id)} disabled={busy !== null}>
                  <Icon size={16} aria-hidden="true" className="office-file-icon" data-kind={kind} />
                  <span className="office-file-name">
                    {f.name}
                    <span className="office-file-meta">
                      {f.google ? appName(kind) : kind === 'spreadsheet' ? 'Excel file' : 'Word file'} · {f.owner === 'you' ? 'yours' : f.owner} · changed {when(f.modifiedAt)}
                    </span>
                  </span>
                  {busy === f.id && <Loader2 size={14} className="office-spin" aria-label="Opening" />}
                </button>
              ))}
            </div>
            <div className="office-dialog-row">
              <input className="office-input" aria-label="A link to a Google file" value={link} onChange={(e) => setLink(e.target.value)} placeholder={`Or paste a link to a ${fileWord(kind)}`} />
              <button type="button" className="btn-modern-secondary" disabled={!linkId || busy !== null} onClick={() => linkId && importFile(linkId)}>
                {busy === linkId ? <Loader2 size={13} className="office-spin" /> : null} Open
              </button>
            </div>
            {problem && <p className="office-dialog-problem" role="alert">{problem}</p>}
          </div>
        )}

        {state === 'ready' && mode === 'export' && (
          <div className="office-dialog-body">
            {done ? (
              <>
                <p className="office-dialog-note">
                  {done.updated ? `The ${fileWord(kind)} in Google is up to date with this page.` : `This page is in your Google Drive now, as a ${fileWord(kind)}.`} Its address is kept with the page, so the next export can update it.
                </p>
                <DialogFooter>
                  <button type="button" className="btn-modern-ghost" onClick={onClose}>
                    Done
                  </button>
                  <a className="btn-modern-primary" href={done.url} target="_blank" rel="noreferrer">
                    Open in {appName(kind)} <ExternalLink size={12} />
                  </a>
                </DialogFooter>
              </>
            ) : (
              <>
                <label className="office-field">
                  <span>Name in Google</span>
                  <input className="office-input" value={name} onChange={(e) => setName(e.target.value)} />
                </label>
                {existing && existing.kind === kind && (
                  <fieldset className="office-choice">
                    <legend className="sr-only">Where it goes</legend>
                    <label>
                      <input type="radio" name="google-target" checked={target === 'update'} onChange={() => setTarget('update')} />
                      <span>
                        Update the {fileWord(kind)} made from this page ({when(existing.at)})
                        <a href={existing.url} target="_blank" rel="noreferrer" className="office-inline-link">
                          open it <ExternalLink size={10} />
                        </a>
                      </span>
                    </label>
                    <label>
                      <input type="radio" name="google-target" checked={target === 'new'} onChange={() => setTarget('new')} />
                      <span>Make a new {fileWord(kind)}</span>
                    </label>
                  </fieldset>
                )}
                {target === 'update' && existing && <p className="office-dialog-note">What’s in that {fileWord(kind)} now is replaced by this page, comments made there included.</p>}
                {problem && <p className="office-dialog-problem" role="alert">{problem}</p>}
                <DialogFooter>
                  <button type="button" className="btn-modern-ghost" onClick={onClose}>
                    Cancel
                  </button>
                  <button type="button" className="btn-modern-primary" onClick={exportPage} disabled={busy !== null}>
                    {busy === 'export' ? (
                      <>
                        <Loader2 size={13} className="office-spin" /> Sending to Google…
                      </>
                    ) : target === 'update' && existing ? (
                      'Update in Google'
                    ) : (
                      'Export'
                    )}
                  </button>
                </DialogFooter>
              </>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
