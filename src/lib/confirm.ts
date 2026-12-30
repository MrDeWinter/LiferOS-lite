/**
 * In-app confirmation for destructive actions ("Delete this page?").
 *
 * Replaces window.confirm(): Chrome silently answers `false` to every native
 * dialog once "Don't allow this site to prompt you again" has been ticked, so
 * a delete guarded by window.confirm() just stops working with no feedback.
 * This one is drawn by LiferOS itself (ConfirmDialogHost, mounted once in App),
 * so it always appears, follows the theme, and can't be switched off.
 *
 *   if (!(await confirmAction({ title: 'Delete "Notes"?', confirmLabel: 'Delete' }))) return;
 */
export interface ConfirmOptions {
  title: string;
  /** One or two plain sentences on what happens next. */
  description?: string;
  /** Defaults to "Delete" for destructive prompts, otherwise "OK". */
  confirmLabel?: string;
  cancelLabel?: string;
  /** Red confirm button; Return won't trigger it (focus starts on Cancel). Default true. */
  destructive?: boolean;
}

export interface ConfirmRequest extends ConfirmOptions {
  resolve: (confirmed: boolean) => void;
}

type Host = (request: ConfirmRequest) => void;

let host: Host | null = null;

/** Called by ConfirmDialogHost; returns the unregister function. */
export function registerConfirmHost(next: Host): () => void {
  host = next;
  return () => {
    if (host === next) host = null;
  };
}

/** Resolves true when the person confirms, false when they cancel or dismiss. */
export function confirmAction(options: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    if (host) {
      host({ ...options, resolve });
      return;
    }
    // No host mounted (tests, or a screen rendered outside App): fall back to
    // the native dialog rather than silently refusing.
    resolve(typeof window !== 'undefined' && window.confirm(options.description ? `${options.title}\n\n${options.description}` : options.title));
  });
}
