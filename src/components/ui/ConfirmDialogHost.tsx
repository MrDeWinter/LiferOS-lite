import React, { useEffect, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './dialog';
import { registerConfirmHost, type ConfirmRequest } from '../../lib/confirm';

/**
 * Draws the prompts requested through confirmAction() (src/lib/confirm.ts).
 * Mounted once in App. Requests that arrive while one is open wait their turn.
 */
export const ConfirmDialogHost: React.FC = () => {
  const [queue, setQueue] = useState<ConfirmRequest[]>([]);
  const current = queue[0];
  // Keeps the last prompt's text on screen while the dialog animates closed.
  const shown = useRef<ConfirmRequest | undefined>(undefined);
  if (current) shown.current = current;

  useEffect(() => registerConfirmHost((request) => setQueue((q) => [...q, request])), []);

  // Removed by identity, so a close event arriving after a button press can
  // never drop the next queued prompt.
  const settle = (confirmed: boolean) => {
    if (!current) return;
    current.resolve(confirmed);
    setQueue((q) => q.filter((request) => request !== current));
  };

  const view = shown.current;
  const destructive = view?.destructive ?? true;

  return (
    <Dialog open={Boolean(current)} onOpenChange={(open) => { if (!open) settle(false); }}>
      <DialogContent showCloseButton={false} className="confirm-dialog" overlayClassName="confirm-dialog__overlay">
        <DialogHeader>
          <DialogTitle>{view?.title}</DialogTitle>
          {view?.description && <DialogDescription>{view.description}</DialogDescription>}
        </DialogHeader>
        <DialogFooter>
          {/* Cancel comes first so it takes the initial focus: Return must never
              confirm a destructive action by accident (HIG alerts). */}
          <button type="button" className="btn-modern-secondary" onClick={() => settle(false)}>
            {view?.cancelLabel ?? 'Cancel'}
          </button>
          <button
            type="button"
            className={destructive ? 'btn-modern-destructive' : 'btn-modern-primary'}
            onClick={() => settle(true)}
          >
            {view?.confirmLabel ?? (destructive ? 'Delete' : 'OK')}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
