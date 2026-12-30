import React from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';

/** Dialog and form parts shared by the CRM's dialogs (create, lost reason, convert, note, task). */

interface CrmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer: React.ReactNode;
  width?: number;
  /** Submits on Enter (inside inputs) and on the primary button. */
  onSubmit?: () => void;
  /** Shows the fields without letting them change (people who can only view the space). */
  readOnly?: boolean;
  /** Opened from the Settings window: drawn above it. */
  overSheet?: boolean;
}

export const CrmDialog: React.FC<CrmDialogProps> = ({ open, onOpenChange, title, description, children, footer, width = 520, onSubmit, readOnly, overSheet }) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className={`crm-dialog crm-dialog--form${overSheet ? ' over-sheet' : ''}`} overlayClassName={overSheet ? 'over-sheet' : undefined} style={{ maxWidth: `min(${width}px, calc(100% - 2rem))` }}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          // A dialog still drawn while it fades out has been closed: nothing in it is sent.
          if (!readOnly && open) onSubmit?.();
        }}
        style={{ display: 'contents' }}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <fieldset className="crm-form__fieldset" disabled={readOnly}>
          <div className="crm-form">{children}</div>
        </fieldset>
        <DialogFooter>{footer}</DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
);

export const FormField: React.FC<{ label: string; hint?: string; required?: boolean; wide?: boolean; children: React.ReactNode }> = ({ label, hint, required, wide, children }) => (
  <label className="crm-form__field" data-wide={wide ? '' : undefined}>
    <span className="crm-form__label">
      {label}
      {required && <span className="crm-form__required" aria-hidden="true"> *</span>}
    </span>
    {children}
    {hint && <span className="crm-form__hint">{hint}</span>}
  </label>
);

export const TextInput = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>((props, ref) => (
  <input ref={ref} {...props} className={`crm-input ${props.className ?? ''}`} />
));
TextInput.displayName = 'TextInput';

export const TextArea: React.FC<React.TextareaHTMLAttributes<HTMLTextAreaElement>> = (props) => (
  <textarea rows={4} {...props} className={`crm-input crm-textarea ${props.className ?? ''}`} />
);

export interface Choice {
  value: string;
  label: string;
}

export const SelectInput: React.FC<{
  value: string;
  onChange: (value: string) => void;
  choices: Choice[];
  placeholder?: string;
  id?: string;
  autoFocus?: boolean;
  disabled?: boolean;
  'aria-label'?: string;
}> = ({ value, onChange, choices, placeholder, ...rest }) => (
  <select className="crm-input crm-select" value={value} onChange={(e) => onChange(e.target.value)} {...rest}>
    {placeholder !== undefined && <option value="">{placeholder}</option>}
    {choices.map((c) => (
      <option key={c.value} value={c.value}>
        {c.label}
      </option>
    ))}
  </select>
);

export const DialogButtons: React.FC<{ onCancel: () => void; submitLabel: string; disabled?: boolean; destructive?: boolean }> = ({ onCancel, submitLabel, disabled, destructive }) => (
  <>
    <button type="button" className="btn-modern-secondary" onClick={onCancel}>
      Cancel
    </button>
    <button type="submit" className={destructive ? 'btn-modern-destructive' : 'btn-modern-primary'} disabled={disabled}>
      {submitLabel}
    </button>
  </>
);
