import { DocumentNote } from '../types';
import { createDefaultSlideData } from './slides';

export function createNewDocument(kind: 'doc' | 'sheet' | 'slides' = 'doc', notebookId?: string, chapterId?: string): DocumentNote {
  const isSheet = kind === 'sheet';
  const isSlides = kind === 'slides';
  return {
    id: `doc-${Date.now()}`,
    title: isSheet ? 'Untitled Sheet' : isSlides ? 'Untitled Presentation' : 'Untitled Page',
    category: 'Notes',
    updatedAt: new Date().toISOString().slice(0, 10),
    tags: ['Draft'],
    icon: isSheet ? '📊' : isSlides ? '🖥️' : '📄',
    kind,
    notebookId,
    chapterId: notebookId ? chapterId : undefined,
    modules: [],
    content: isSheet || isSlides ? '' : '<h1>Untitled Page</h1><p></p>',
    sheetData: isSheet ? { rows: 12, cols: 8, cells: {} } : undefined,
    slideData: isSlides ? createDefaultSlideData() : undefined
  };
}
