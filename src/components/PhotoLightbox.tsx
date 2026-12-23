import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, ImageOff, X } from 'lucide-react';

export interface LightboxPhoto {
  id: string;
  url: string;
  caption?: string;
  alt: string;
}

interface PhotoLightboxProps {
  photos: LightboxPhoto[];
  index: number;
  onIndexChange: (nextIndex: number) => void;
  onClose: () => void;
  returnFocusRef?: React.RefObject<HTMLElement | null>;
}

const SWIPE_THRESHOLD_PX = 45;

export function PhotoLightbox({
  photos,
  index,
  onIndexChange,
  onClose,
  returnFocusRef,
}: PhotoLightboxProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [broken, setBroken] = useState<Record<string, true>>({});

  const safeIndex = Math.min(Math.max(0, index), Math.max(0, photos.length - 1));
  const current = photos[safeIndex];
  const hasMultiple = photos.length > 1;

  const goPrev = () => {
    if (!hasMultiple) return;
    onIndexChange((safeIndex - 1 + photos.length) % photos.length);
  };

  const goNext = () => {
    if (!hasMultiple) return;
    onIndexChange((safeIndex + 1) % photos.length);
  };

  useEffect(() => {
    previousFocusRef.current = (document.activeElement as HTMLElement | null) ?? null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeBtnRef.current?.focus();

    return () => {
      document.body.style.overflow = prevOverflow;
      const target = returnFocusRef?.current ?? previousFocusRef.current;
      target?.focus?.();
    };
  }, [returnFocusRef]);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'ArrowLeft') {
        if (hasMultiple) {
          e.preventDefault();
          onIndexChange((safeIndex - 1 + photos.length) % photos.length);
        }
        return;
      }
      if (e.key === 'ArrowRight') {
        if (hasMultiple) {
          e.preventDefault();
          onIndexChange((safeIndex + 1) % photos.length);
        }
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [safeIndex, photos.length, hasMultiple, onClose, onIndexChange]);

  if (!current) return null;

  const isBroken = Boolean(broken[current.url]);

  return createPortal(
    <div
      ref={dialogRef}
      className="lightbox-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Route photo viewer"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onTouchStart={(e) => {
        const touch = e.changedTouches[0];
        if (touch) touchStartRef.current = { x: touch.clientX, y: touch.clientY };
      }}
      onTouchEnd={(e) => {
        const start = touchStartRef.current;
        const touch = e.changedTouches[0];
        touchStartRef.current = null;
        if (!start || !touch || !hasMultiple) return;
        const dx = touch.clientX - start.x;
        const dy = touch.clientY - start.y;
        if (Math.abs(dx) >= SWIPE_THRESHOLD_PX && Math.abs(dx) > Math.abs(dy)) {
          if (dx < 0) goNext();
          else goPrev();
        }
      }}
    >
      <div className="lightbox-header">
        <span className="lightbox-counter tabular" aria-live="polite">
          {safeIndex + 1} / {photos.length}
        </span>
        <button
          ref={closeBtnRef}
          type="button"
          className="lightbox-btn"
          onClick={onClose}
          aria-label="Close photo viewer"
        >
          <X size={20} aria-hidden="true" />
        </button>
      </div>

      <div className="lightbox-stage">
        {hasMultiple && (
          <button
            type="button"
            className="lightbox-btn lightbox-arrow lightbox-arrow-prev"
            onClick={goPrev}
            aria-label="Previous photo"
          >
            <ChevronLeft size={26} aria-hidden="true" />
          </button>
        )}

        <figure className="lightbox-figure">
          {isBroken ? (
            <div className="lightbox-fallback" role="img" aria-label="Photo could not be loaded">
              <ImageOff size={36} aria-hidden="true" />
              <span>Photo unavailable</span>
            </div>
          ) : (
            <img
              src={current.url}
              alt={current.alt}
              className="lightbox-img"
              onError={() => setBroken((prev) => ({ ...prev, [current.url]: true }))}
            />
          )}
          {current.caption && <figcaption className="lightbox-caption">{current.caption}</figcaption>}
        </figure>

        {hasMultiple && (
          <button
            type="button"
            className="lightbox-btn lightbox-arrow lightbox-arrow-next"
            onClick={goNext}
            aria-label="Next photo"
          >
            <ChevronRight size={26} aria-hidden="true" />
          </button>
        )}
      </div>
    </div>,
    document.body,
  );
}
