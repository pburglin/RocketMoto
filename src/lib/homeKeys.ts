export interface ArrowKeyEventLike {
  key: string;
  defaultPrevented?: boolean;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  target?: EventTarget | null;
}

const EDITABLE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'OPTION']);
const DIALOG_SELECTOR = 'dialog, [role="dialog"], [role="alertdialog"], [aria-modal="true"]';
const EDITABLE_SELECTOR = '[contenteditable]:not([contenteditable="false"])';

function hasOpenDialogInDocument(): boolean {
  if (typeof document === 'undefined') return false;
  return Boolean(
    document.querySelector('dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]'),
  );
}

function isEditableOrDialogTarget(target: EventTarget | null | undefined): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as {
    tagName?: string;
    isContentEditable?: boolean;
    getAttribute?: (name: string) => string | null;
    closest?: (selector: string) => Element | null;
  };
  if (el.tagName && EDITABLE_TAGS.has(el.tagName.toUpperCase())) return true;
  if (el.isContentEditable) return true;
  const contentEditableAttr = el.getAttribute?.('contenteditable');
  if (contentEditableAttr !== null && contentEditableAttr !== undefined && contentEditableAttr !== 'false') {
    return true;
  }
  if (el.closest?.(EDITABLE_SELECTOR)) return true;
  if (el.closest?.(DIALOG_SELECTOR)) return true;
  return false;
}

export function shouldIgnoreHeroArrowKey(
  event: ArrowKeyEventLike,
  options?: { dialogOpen?: boolean },
): boolean {
  if (event.defaultPrevented) return true;
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return true;
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return true;
  if (options?.dialogOpen ?? hasOpenDialogInDocument()) return true;
  if (isEditableOrDialogTarget(event.target)) return true;
  return false;
}

export function getNextRouteIndex(currentIndex: number, total: number, key: string): number {
  if (total <= 0) return -1;
  const safeIndex = currentIndex >= 0 && currentIndex < total ? currentIndex : 0;
  if (key === 'ArrowRight') return (safeIndex + 1) % total;
  if (key === 'ArrowLeft') return (safeIndex - 1 + total) % total;
  return safeIndex;
}
