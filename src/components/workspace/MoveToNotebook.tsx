import React from 'react';
import { Check, Folder, FolderInput } from 'lucide-react';
import type { DocumentNote, Notebook } from '../../types';
import { chapterOf } from '../../lib/notebooks';
import { DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger } from '../ui/dropdown-menu';

type Move = (docId: string, notebookId: string | undefined, chapterId?: string) => void;

const NotebookName: React.FC<{ notebook: Notebook }> = ({ notebook }) => (
  <>
    <span aria-hidden="true" style={{ width: 18, textAlign: 'center' }}>
      {notebook.icon || '📓'}
    </span>
    <span style={{ flex: 1 }}>{notebook.name}</span>
  </>
);

/**
 * "Move to" in a page's menus (the sidebar's right-click, and the page's File menu): one of the notebooks (and, in a
 * notebook with chapters, one of its chapters), or out of them into Unfiled. Only for pages the person owns; a page
 * someone shared with them stays filed under who shared it.
 */
export const MoveToNotebook: React.FC<{ doc: DocumentNote; notebooks: Notebook[]; onMove: Move }> = ({ doc, notebooks, onMove }) => {
  const hereNotebook = doc.notebookId ? notebooks.find((n) => n.id === doc.notebookId) : undefined;
  const here = hereNotebook?.id;
  const hereChapter = chapterOf(doc, hereNotebook)?.id;
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <FolderInput size={13} /> Move to
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent>
        {notebooks.map((nb) => {
          const chapters = nb.chapters ?? [];
          // A notebook without chapters is one item; with chapters it opens to "The notebook itself" and each chapter.
          if (chapters.length === 0) {
            return (
              <DropdownMenuItem key={nb.id} disabled={nb.id === here} onClick={() => onMove(doc.id, nb.id)}>
                <NotebookName notebook={nb} />
                {nb.id === here && <Check size={13} aria-label="It’s here" />}
              </DropdownMenuItem>
            );
          }
          return (
            <DropdownMenuSub key={nb.id}>
              <DropdownMenuSubTrigger>
                <NotebookName notebook={nb} />
                {nb.id === here && <Check size={13} aria-label="It’s here" />}
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <DropdownMenuItem disabled={nb.id === here && !hereChapter} onClick={() => onMove(doc.id, nb.id)}>
                  <span style={{ flex: 1 }}>Not in a chapter</span>
                  {nb.id === here && !hereChapter && <Check size={13} aria-label="It’s here" />}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                {chapters.map((c) => (
                  <DropdownMenuItem key={c.id} disabled={nb.id === here && c.id === hereChapter} onClick={() => onMove(doc.id, nb.id, c.id)}>
                    <Folder size={13} />
                    <span style={{ flex: 1 }}>{c.name}</span>
                    {nb.id === here && c.id === hereChapter && <Check size={13} aria-label="It’s here" />}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          );
        })}
        {notebooks.length > 0 && <DropdownMenuSeparator />}
        <DropdownMenuItem disabled={!here} onClick={() => onMove(doc.id, undefined)}>
          <Folder size={13} />
          <span style={{ flex: 1 }}>Unfiled</span>
          {!here && <Check size={13} aria-label="It’s here" />}
        </DropdownMenuItem>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
};
