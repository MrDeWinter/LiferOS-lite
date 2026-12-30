import React, { useState } from 'react';
import { FileText, Image as ImageIcon, Mic, Music, Play, RotateCcw, Video } from 'lucide-react';
import type { CrmActivity, TimelineFile } from '../../types/crm';
import { useWhatsApp, waFileUrl } from '../../lib/whatsapp/client';
import { fileSize } from '../../lib/mail/display';
import { prefersReducedMotion } from '../../lib/motion';
import { FilePreview, type PreviewFile } from '../files/FilePreview';
import '../files/files.css';
import { firstName, useCrm } from './CrmContext';

/**
 * A file in a WhatsApp message on a record's timeline: photos and stickers as
 * pictures, GIFs playing, voice messages and sound with a player, videos and
 * documents opening in the preview, with Download. The file stays on the
 * computer the person's WhatsApp is linked to (fetched from WhatsApp the first
 * time it's opened), so elsewhere, or for someone else's messages, it says what
 * it was and where it is.
 */

/** What a file is called when it has no name of its own. */
export const FILE_LABEL: Record<TimelineFile['kind'], string> = {
  image: 'Photo',
  sticker: 'Sticker',
  video: 'Video',
  gif: 'GIF',
  voice: 'Voice message',
  audio: 'Audio',
  document: 'Document',
};

const length = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')}`;

const FileIcon: React.FC<{ file: TimelineFile }> = ({ file }) => {
  const size = 13;
  if (file.kind === 'image' || file.kind === 'sticker') return <ImageIcon size={size} />;
  if (file.kind === 'video' || file.kind === 'gif') return <Video size={size} />;
  if (file.kind === 'voice') return <Mic size={size} />;
  if (file.kind === 'audio') return <Music size={size} />;
  return <FileText size={size} />;
};

export const MessageFile: React.FC<{ entry: CrmActivity }> = ({ entry }) => {
  const m = entry.message!;
  const file = m.file!;
  const { personId, people } = useCrm();
  const wa = useWhatsApp(personId);
  const [open, setOpen] = useState(false);
  // A file WhatsApp couldn't give (gone from the phone, or WhatsApp not connected), and asking again.
  const [broken, setBroken] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const mine = entry.actorId === personId;
  const here = mine && m.channel === 'whatsapp' && wa.available === true;
  const name = file.name || FILE_LABEL[file.kind];
  const facts = [file.seconds ? length(file.seconds) : '', file.size ? fileSize(file.size) : ''].filter(Boolean).join(' · ');

  if (!here || broken) {
    const where = broken
      ? 'It couldn’t be fetched from WhatsApp: it may no longer be on the phone, or WhatsApp isn’t connected.'
      : mine
        ? 'It opens in LiferOS on the computer your WhatsApp is linked to.'
        : `It’s on ${firstName(people[entry.actorId]?.name ?? 'someone else')}’s computer.`;
    return (
      <span className="crm-msg-file__label" title={where}>
        <FileIcon file={file} /> {name}
        {facts && <span className="crm-msg-file__facts">{facts}</span>}
        {broken && (
          <button
            type="button"
            className="crm-msg__remove crm-msg-file__again"
            onClick={() => {
              setBroken(false);
              setAttempt((n) => n + 1);
            }}
            aria-label="Try fetching the file again"
            title={`${where} Try again.`}
          >
            <RotateCcw size={11} />
          </button>
        )}
      </span>
    );
  }

  // Asked again after a failure: a fresh address, so the browser doesn't reuse its answer.
  const url = `${waFileUrl(personId, m.messageId)}${attempt ? `&again=${attempt}` : ''}`;
  const preview: PreviewFile = { key: m.messageId, name, type: file.type, size: file.size, url, downloadUrl: waFileUrl(personId, m.messageId, true) };
  const dialog = open && <FilePreview files={[preview]} at={0} onMove={() => undefined} onClose={() => setOpen(false)} />;

  switch (file.kind) {
    case 'image':
    case 'sticker':
      return (
        <>
          <button type="button" className="crm-msg-file__picture" data-kind={file.kind} onClick={() => setOpen(true)} title={`Open “${name}”`}>
            <img src={url} alt={name} loading="lazy" onError={() => setBroken(true)} />
          </button>
          {dialog}
        </>
      );
    case 'gif': {
      // GIFs play by themselves, as in WhatsApp; with Reduce Motion they wait to be played.
      const still = prefersReducedMotion();
      return (
        <video className="crm-msg-file__gif" src={url} autoPlay={!still} loop muted playsInline controls={still} preload="metadata" onError={() => setBroken(true)} aria-label="GIF" />
      );
    }
    case 'voice':
    case 'audio':
      return (
        <span className="crm-msg-file__sound">
          <FileIcon file={file} />
          <audio src={url} controls preload="none" onError={() => setBroken(true)} aria-label={name} />
        </span>
      );
    case 'video':
      return (
        <>
          <button type="button" className="file-chip crm-msg-file__chip" onClick={() => setOpen(true)} title={`Play “${name}”`}>
            <Play size={13} />
            <span className="file-chip__name">{name}</span>
            {facts && <span className="file-chip__size">{facts}</span>}
          </button>
          {dialog}
        </>
      );
    default:
      return (
        <>
          <button type="button" className="file-chip crm-msg-file__chip" onClick={() => setOpen(true)} title={`Open “${name}”`}>
            <FileText size={13} />
            <span className="file-chip__name">{name}</span>
            {facts && <span className="file-chip__size">{facts}</span>}
          </button>
          {dialog}
        </>
      );
  }
};
