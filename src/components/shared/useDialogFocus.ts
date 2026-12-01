import { useEffect, useRef } from 'react';

const dialogSelector = '[data-desk-dialog]';
const focusableSelector = 'button, input, select, textarea, a[href], [tabindex], [contenteditable="true"]';

function topDialog() {
  return Array.from(document.querySelectorAll(dialogSelector)).at(-1);
}

export function useDialogFocus(open: boolean, onClose: () => void) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);

  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) return;

    const trigger = document.activeElement;
    if (topDialog() === dialog && !dialog.contains(trigger)) {
      dialog.focus({ preventScroll: true });
    }

    const handleKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || topDialog() !== dialog) return;

      if (event.key === 'Escape') {
        event.preventDefault();
        closeRef.current();
        return;
      }

      if (event.key !== 'Tab') return;
      const controls = Array.from(dialog.querySelectorAll<HTMLElement>(focusableSelector)).filter(
        (element) => element.tabIndex >= 0 && !element.matches(':disabled') &&
          element.getClientRects().length > 0 && getComputedStyle(element).visibility === 'visible'
      );
      const first = controls[0];
      const last = controls.at(-1);
      const active = document.activeElement;

      if (!first || !last || !dialog.contains(active) || active === dialog || active === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last ?? dialog : first ?? dialog).focus();
      }
    };

    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('keydown', handleKey);
      if (!(trigger instanceof HTMLElement) || !trigger.isConnected || dialog.contains(trigger)) return;

      queueMicrotask(() => {
        const active = document.activeElement;
        const top = topDialog();
        if ((active === document.body || dialog.contains(active)) && (!top || top.contains(trigger))) {
          trigger.focus({ preventScroll: true });
        }
      });
    };
  }, [open]);

  return dialogRef;
}
