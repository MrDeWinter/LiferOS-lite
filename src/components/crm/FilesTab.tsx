import React, { useRef, useState } from 'react';
import { Download, File as FileIcon, FileImage, FileSpreadsheet, FileText, Trash2, Upload } from 'lucide-react';
import type { CrmFile, CrmRecord } from '../../types/crm';
import { FILE_LIMIT, addFiles, deleteFile, readFile, useCrmState } from '../../lib/crm/store';
import { formatRelative } from '../../lib/crm/format';
import { confirmAction } from '../../lib/confirm';
import { openOrDownload, tabForFile } from '../../lib/openFile';
import { firstName, useCrm } from './CrmContext';

/**
 * A record's files (Frappe's Attachments): drop files in or pick them, open
 * or download them, delete them. Contents are stored apart from the CRM's
 * data and only read when opened; each file can be up to 10 MB.
 */

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const iconFor = (file: CrmFile) =>
  file.type.startsWith('image/') ? <FileImage size={16} /> : /sheet|excel|csv/.test(file.type) ? <FileSpreadsheet size={16} /> : /pdf|text|word|document/.test(file.type) ? <FileText size={16} /> : <FileIcon size={16} />;

/** Opens a file in a new tab when that's safe (PDFs, common images, plain text), or downloads it. */
export async function openCrmFile(file: CrmFile, download = false): Promise<void> {
  // Reading the file takes a moment (online it comes from storage): open its tab while the click counts.
  const tab = download ? null : tabForFile(file.type);
  const stored = await readFile(file.id).catch(() => undefined);
  if (!stored) {
    tab?.close();
    return;
  }
  openOrDownload(stored, file.type, file.name, download, tab);
}

export const FilesTab: React.FC<{ record: CrmRecord }> = ({ record }) => {
  const { personId, people, canEdit } = useCrm();
  const crm = useCrmState();
  const inputRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const files = crm.files.filter((f) => f.recordId === record.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const upload = async (list: FileList | File[] | null) => {
    const chosen = list ? Array.from(list) : [];
    if (!chosen.length) return;
    setBusy(true);
    setMessage(null);
    const result = await addFiles(personId, record, chosen);
    setBusy(false);
    if (result.skipped.length) setMessage(`Not added (over ${formatSize(FILE_LIMIT)}): ${result.skipped.join(', ')}.`);
    if (inputRef.current) inputRef.current.value = '';
  };

  const remove = async (file: CrmFile) => {
    if (await confirmAction({ title: `Delete “${file.name}”?`, description: 'The file is removed from this record for everyone who can see it.', confirmLabel: 'Delete File' })) deleteFile(personId, file.id);
  };

  return (
    <div
      className="crm-files"
      data-over={over ? '' : undefined}
      onDragOver={(e) => {
        if (!canEdit || !e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false);
      }}
      onDrop={(e) => {
        if (!canEdit) return;
        e.preventDefault();
        setOver(false);
        void upload(e.dataTransfer.files);
      }}
    >
      {canEdit && (
        <div className="crm-files__drop">
          <Upload size={16} aria-hidden="true" />
          <span>{busy ? 'Adding…' : `Drop files here, or`}</span>
          {!busy && (
            <button type="button" className="btn-modern-secondary" onClick={() => inputRef.current?.click()}>
              Choose files
            </button>
          )}
          <span className="crm-files__limit">Up to {formatSize(FILE_LIMIT)} each</span>
          <input ref={inputRef} type="file" multiple hidden onChange={(e) => void upload(e.target.files)} />
        </div>
      )}
      {message && (
        <p className="job-note" role="alert" style={{ margin: 0 }}>
          {message}
        </p>
      )}
      {files.length === 0 ? (
        <p className="crm-empty-inline">No files on this {record.type === 'application' ? 'application' : record.type} yet.</p>
      ) : (
        <ul className="crm-files__list">
          {files.map((file) => (
            <li key={file.id}>
              <span className="crm-files__icon" aria-hidden="true">
                {iconFor(file)}
              </span>
              <button type="button" className="crm-files__name" onClick={() => void openCrmFile(file)} title="Open">
                {file.name}
              </button>
              <span className="crm-files__meta">
                {formatSize(file.size)} · {people[file.ownerId] ? firstName(people[file.ownerId].name) : 'Someone'} · {formatRelative(file.createdAt)}
              </span>
              <button type="button" className="crm-icon-btn" onClick={() => void openCrmFile(file, true)} aria-label={`Download ${file.name}`} title="Download">
                <Download size={13} />
              </button>
              {canEdit && (
                <button type="button" className="crm-icon-btn" onClick={() => void remove(file)} aria-label={`Delete ${file.name}`} title="Delete">
                  <Trash2 size={13} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
