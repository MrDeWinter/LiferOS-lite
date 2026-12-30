import { isWebEdition } from '../edition';
import { MAX_DOCUMENT_BYTES } from './providers';

/**
 * Documents for posts (LinkedIn's PDF, Word and PowerPoint posts): what is accepted into the library. They are kept
 * with the pictures, in this browser, but are never shown among them.
 */

const BY_EXTENSION: Record<string, string> = {
  pdf: 'application/pdf',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

export const DOCUMENT_TYPES = Object.values(BY_EXTENSION);
export const DOCUMENT_ACCEPT = Object.keys(BY_EXTENSION).map((e) => `.${e}`).join(',');

export const isDocumentType = (type: string) => DOCUMENT_TYPES.includes(type);

/** The document type of a file, from what the browser says or else its ending; undefined when it isn't one. */
export function documentTypeOf(file: { name: string; type: string }): string | undefined {
  if (isDocumentType(file.type)) return file.type;
  return BY_EXTENSION[file.name.split('.').pop()?.toLowerCase() ?? ''];
}

/** The website's functions take about 6 MB a request; the desktop app sends up to 25 MB. */
export const maxDocumentBytes = () => (isWebEdition ? 4 * 1024 * 1024 : MAX_DOCUMENT_BYTES);

/** What's wrong with a file as a document for the library, in words; null when it's fine. */
export function documentProblem(file: { name: string; type: string; size: number }): string | null {
  if (!documentTypeOf(file)) return `“${file.name}” isn’t a PDF, Word or PowerPoint file.`;
  if (file.size === 0) return `“${file.name}” is empty.`;
  const max = maxDocumentBytes();
  if (file.size > max) return `“${file.name}” is bigger than ${Math.round(max / 1024 / 1024)} MB${isWebEdition ? ' (the desktop app takes up to 25 MB)' : ''}.`;
  return null;
}

/** A document's name without its ending: what LinkedIn shows as its title unless the person writes one. */
export const documentTitleOf = (name: string) => name.replace(/\.[a-z0-9]{2,5}$/i, '');
