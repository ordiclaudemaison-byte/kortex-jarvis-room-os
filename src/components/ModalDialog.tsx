import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { attachDialogFallbacks, closeTopLayerDialog } from '../utils/dialogHelpers';

interface ModalDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
}

export function ModalDialog({ open, onClose, title, subtitle, children }: ModalDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const detach = attachDialogFallbacks(dialog);
    const onNativeClose = () => onClose();
    dialog.addEventListener('close', onNativeClose);
    return () => {
      detach();
      dialog.removeEventListener('close', onNativeClose);
    };
  }, [onClose]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      void closeTopLayerDialog(dialog);
    }
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      className="kortex-dialog"
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem' }}>
          <div style={{ minInlineSize: 0 }}>
            <h2 id={titleId} style={{ fontSize: 'clamp(1.1rem, 1rem + 0.8vw, 1.35rem)', fontWeight: 800 }}>
              {title}
            </h2>
            {subtitle && (
              <p style={{ fontSize: '0.84rem', color: 'var(--text-dim)', marginTop: '0.2rem' }}>{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            className="btn-outline"
            onClick={() => void closeTopLayerDialog(dialogRef.current)}
            aria-label="Fermer la fenêtre"
            style={{ padding: '0.45rem', borderRadius: '50%' }}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
