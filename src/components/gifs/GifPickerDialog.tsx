import React from 'react';
import { Sheet } from '../ui/Sheet';
import { GifLibrary } from './GifLibrary';
import type { GifItem } from '../../lib/giphy';

interface GifPickerDialogProps {
  open: boolean;
  onClose: () => void;
  onPick: (gif: GifItem) => void;
  purpose: 'cover' | 'document' | 'message';
  currentUserId?: string;
}

const TEXTS = {
  cover: { title: 'Choose a GIF cover', subtitle: 'It plays across the top of this page.' },
  document: { title: 'Insert a GIF', subtitle: 'It goes where your cursor is in the document.' },
  message: { title: 'Send a GIF', subtitle: 'It goes with your message.' },
};

/** Choose a GIF (GIPHY, your saved GIFs or recent ones) for a cover, a document or a message. */
export const GifPickerDialog: React.FC<GifPickerDialogProps> = ({ open, onClose, onPick, purpose, currentUserId }) => (
  <Sheet
    open={open}
    onClose={onClose}
    title={TEXTS[purpose].title}
    subtitle={TEXTS[purpose].subtitle}
    width={960}
    height="min(760px, calc(100dvh - 48px))"
  >
    <GifLibrary
      mode="pick"
      currentUserId={currentUserId}
      onPick={(gif) => {
        onPick(gif);
        onClose();
      }}
    />
  </Sheet>
);
