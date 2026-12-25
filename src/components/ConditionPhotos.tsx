import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { ExternalLink, Eye, X } from 'lucide-react';
import { MAX_CONDITION_PHOTOS } from '../lib/routeConditions';

export const CONDITION_HTTPS_PHOTO_RE = /^https:\/\/\S+$/i;
export const CONDITION_DATA_IMAGE_RE =
  /^data:image\/(?:png|jpe?g|gif|webp|avif);base64,[a-z0-9+/=\s]+$/i;

export const MAX_CONDITION_PHOTO_FILE_BYTES = 6 * 1024 * 1024;
export const MAX_CONDITION_ENCODED_DATA_URL_BYTES = 2 * 1024 * 1024;

export function isConditionHttpsPhotoUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  return CONDITION_HTTPS_PHOTO_RE.test(value.trim());
}

export function isConditionDataPhotoUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  return CONDITION_DATA_IMAGE_RE.test(value.trim());
}

export function isValidConditionPhotoUrl(value: unknown): value is string {
  return isConditionHttpsPhotoUrl(value) || isConditionDataPhotoUrl(value);
}

export function filterConditionPhotoUrls(
  rawUrls: readonly unknown[] | undefined,
  max = MAX_CONDITION_PHOTOS,
): string[] {
  if (!Array.isArray(rawUrls)) return [];
  const cap = Math.max(0, Math.min(MAX_CONDITION_PHOTOS, Math.trunc(max)));
  if (cap === 0) return [];
  const seen = new Set<string>();
  const valid: string[] = [];
  for (const raw of rawUrls) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!isValidConditionPhotoUrl(trimmed)) continue;
    if (seen.has(trimmed)) continue;
    seen.add(trimmed);
    valid.push(trimmed);
    if (valid.length >= cap) break;
  }
  return valid;
}

export function validateEncodedConditionPhotoDataUrl(
  encoded: unknown,
  maxBytes = MAX_CONDITION_ENCODED_DATA_URL_BYTES,
): { ok: true; dataUrl: string } | { ok: false; error: string } {
  if (typeof encoded !== 'string') {
    return {
      ok: false,
      error: 'Image encoding failed. Try a different image or an HTTPS URL.',
    };
  }
  const trimmed = encoded.trim();
  if (!isConditionDataPhotoUrl(trimmed)) {
    return {
      ok: false,
      error: 'Image encoding produced an unsupported format. Use JPEG, PNG, WebP, GIF, or AVIF.',
    };
  }
  if (trimmed.length > maxBytes) {
    const limitMb = (maxBytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, '');
    return {
      ok: false,
      error: `Encoded image exceeds the ${limitMb} MB limit. Use a smaller image or an HTTPS URL.`,
    };
  }
  return { ok: true, dataUrl: trimmed };
}

export interface ConditionPhotoGalleryProps {
  urls: readonly string[];
  altForIndex: (index: number) => string;
  requireOptIn?: boolean;
  onRemove?: (index: number) => void;
  thumbStyle?: CSSProperties;
  className?: string;
}

export function ConditionPhotoGallery({
  urls,
  altForIndex,
  requireOptIn = false,
  onRemove,
  thumbStyle,
  className = 'rm-cond-photos',
}: ConditionPhotoGalleryProps) {
  const headingId = useId();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [loadedUrls, setLoadedUrls] = useState<Record<string, boolean>>({});
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const items = urls
    .slice(0, MAX_CONDITION_PHOTOS)
    .map((raw, index) => ({
      index,
      url: typeof raw === 'string' ? raw.trim() : '',
      alt: altForIndex(index),
    }))
    .filter((item) => isValidConditionPhotoUrl(item.url));

  const activeItem =
    activeIndex !== null ? items.find((item) => item.index === activeIndex) ?? null : null;

  const activeUrl = activeItem?.url ?? null;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (activeUrl !== null) {
      if (!dialog.open) {
        dialog.showModal();
      }
      closeButtonRef.current?.focus();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [activeUrl, activeIndex]);

  useEffect(() => {
    if (activeIndex !== null && !activeItem) {
      setActiveIndex(null);
      const opener = triggerRef.current;
      triggerRef.current = null;
      if (opener && opener.isConnected) {
        opener.focus();
      }
    }
  }, [activeIndex, activeItem]);

  if (items.length === 0) return null;

  const openPhoto = (index: number, trigger: HTMLButtonElement) => {
    triggerRef.current = trigger;
    setActiveIndex(index);
  };

  const closeDialog = () => {
    const dialog = dialogRef.current;
    if (dialog?.open) {
      dialog.close();
    }
    const opener = triggerRef.current;
    triggerRef.current = null;
    setActiveIndex(null);
    if (opener && opener.isConnected) {
      opener.focus();
    }
  };

  return (
    <>
      <div className={className}>
        {items.map((item) => {
          const isExternal = isConditionHttpsPhotoUrl(item.url);
          const needsOptIn = requireOptIn && isExternal && !loadedUrls[item.url];

          if (needsOptIn) {
            return (
              <button
                key={`cond-photo-optin-${item.index}`}
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setLoadedUrls((prev) => ({ ...prev, [item.url]: true }))}
              >
                <Eye size={14} aria-hidden="true" />
                Load preview
              </button>
            );
          }

          return (
            <div key={`cond-photo-${item.index}`} style={{ position: 'relative', display: 'inline-block' }}>
              <button
                type="button"
                onClick={(e) => openPhoto(item.index, e.currentTarget)}
                aria-label={`View enlarged ${item.alt}`}
                style={{
                  display: 'block',
                  padding: 0,
                  border: 'none',
                  background: 'transparent',
                  borderRadius: 6,
                  cursor: 'zoom-in',
                  lineHeight: 0,
                }}
              >
                <img
                  src={item.url}
                  alt={item.alt}
                  className="rm-cond-photo-thumb"
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  style={thumbStyle}
                />
              </button>
              {onRemove && (
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  style={{ position: 'absolute', top: 2, right: 2, minHeight: 22, padding: '0 4px' }}
                  aria-label={`Remove photo ${item.index + 1}`}
                  onClick={() => onRemove(item.index)}
                >
                  <X size={12} aria-hidden="true" />
                </button>
              )}
            </div>
          );
        })}
      </div>

      <dialog
        ref={dialogRef}
        aria-labelledby={headingId}
        onCancel={(e) => {
          e.preventDefault();
          closeDialog();
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) closeDialog();
        }}
        style={{
          padding: 0,
          border: '1px solid var(--line)',
          borderRadius: 10,
          background: 'var(--panel, var(--bg, #16181d))',
          color: 'var(--ink, #f4f4f5)',
          maxWidth: 'min(92vw, 960px)',
          width: '100%',
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.55)',
        }}
      >
        {activeItem && (
          <div style={{ display: 'grid', gap: '0.75rem', padding: '1rem' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.75rem',
              }}
            >
              <h3 id={headingId} style={{ margin: 0, fontSize: '0.96rem', fontWeight: 600 }}>
                {activeItem.alt}
              </h3>
              <button
                ref={closeButtonRef}
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={closeDialog}
                aria-label="Close enlarged photo"
              >
                <X size={15} aria-hidden="true" />
                Close
              </button>
            </div>

            <img
              src={activeItem.url}
              alt={activeItem.alt}
              referrerPolicy="no-referrer"
              style={{
                display: 'block',
                maxWidth: '100%',
                maxHeight: '72vh',
                width: 'auto',
                height: 'auto',
                margin: '0 auto',
                objectFit: 'contain',
                borderRadius: 6,
                border: '1px solid var(--line)',
              }}
            />

            {isConditionHttpsPhotoUrl(activeItem.url) && (
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <a
                  href={activeItem.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  referrerPolicy="no-referrer"
                  style={{
                    color: 'var(--course)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.25rem',
                    fontSize: '0.82rem',
                  }}
                >
                  Open original image <ExternalLink size={13} aria-hidden="true" />
                </a>
              </div>
            )}
          </div>
        )}
      </dialog>
    </>
  );
}
