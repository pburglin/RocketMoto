import { CommonsCredit } from './CommonsCredit';
import { parseCommonsUploadUrl } from '../lib/commonsCredit';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, ImageOff, Play, Video, X } from 'lucide-react';
import { youTubeEmbedUrl, youTubeThumbnailUrl } from '../lib/video';

export interface LightboxPhoto {
  id: string;
  url: string;
  kind?: 'photo' | 'youtube';
  videoId?: string;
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
  const [playingId, setPlayingId] = useState<string | null>(null);

  const safeIndex = Math.min(Math.max(0, index), Math.max(0, photos.length - 1));
  const current = photos[safeIndex];
  const hasMultiple = photos.length > 1;

  // Always stop video playback when navigating between items or closing.
  useEffect(() => {
    setPlayingId(null);
  }, [safeIndex, current?.id]);

  const goPrev = () => {
    if (!hasMultiple) return;
    setPlayingId(null);
    onIndexChange((safeIndex - 1 + photos.length) % photos.length);
  };

  const goNext = () => {
    if (!hasMultiple) return;
    setPlayingId(null);
    onIndexChange((safeIndex + 1) % photos.length);
  };

  const handleClose = () => {
    setPlayingId(null);
    onClose();
  };

  useEffect(() => {
    previousFocusRef.current = (document.activeElement as HTMLElement | null) ?? null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeBtnRef.current?.focus();

    return () => {
      setPlayingId(null);
      document.body.style.overflow = prevOverflow;
      const target = returnFocusRef?.current ?? previousFocusRef.current;
      target?.focus?.();
    };
  }, [returnFocusRef]);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        setPlayingId(null);
        onClose();
        return;
      }
      if (e.key === 'ArrowLeft') {
        if (hasMultiple) {
          e.preventDefault();
          setPlayingId(null);
          onIndexChange((safeIndex - 1 + photos.length) % photos.length);
        }
        return;
      }
      if (e.key === 'ArrowRight') {
        if (hasMultiple) {
          e.preventDefault();
          setPlayingId(null);
          onIndexChange((safeIndex + 1) % photos.length);
        }
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], iframe, [tabindex]:not([tabindex="-1"])',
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

  const isVideo = current.kind === 'youtube' && Boolean(current.videoId);
  const showCredit = !isVideo && parseCommonsUploadUrl(current.url) !== null;
  const videoId = isVideo ? current.videoId! : '';
  const thumbUrl = isVideo ? youTubeThumbnailUrl(videoId) : current.url;
  const isBroken = Boolean(broken[thumbUrl]);
  const isPlaying = isVideo && playingId === current.id;

  return createPortal(
    <div
      ref={dialogRef}
      className="lightbox-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={isVideo ? 'Route video viewer' : 'Route photo viewer'}
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
      onTouchStart={(e) => {
        const touch = e.changedTouches[0];
        if (touch) touchStartRef.current = { x: touch.clientX, y: touch.clientY };
      }}
      onTouchEnd={(e) => {
        const start = touchStartRef.current;
        const touch = e.changedTouches[0];
        touchStartRef.current = null;
        if (!start || !touch || !hasMultiple || isPlaying) return;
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
          onClick={handleClose}
          aria-label="Close media viewer"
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
            aria-label="Previous item"
          >
            <ChevronLeft size={26} aria-hidden="true" />
          </button>
        )}

        <figure className="lightbox-figure">
          {isVideo ? (
            isPlaying ? (
              <div className="lightbox-video-wrap">
                <iframe
                  key={current.id}
                  src={youTubeEmbedUrl(videoId)}
                  title={current.caption || current.alt || 'Route YouTube video'}
                  className="lightbox-video-iframe"
                  allow="encrypted-media; picture-in-picture; fullscreen"
                  allowFullScreen
                  referrerPolicy="strict-origin-when-cross-origin"
                />
              </div>
            ) : (
              <button
                type="button"
                className="lightbox-video-poster"
                onClick={() => setPlayingId(current.id)}
                aria-label={`Play YouTube video${current.caption ? `: ${current.caption}` : ''}`}
              >
                {!isBroken ? (
                  <img
                    src={thumbUrl}
                    alt={current.alt}
                    className="lightbox-img"
                    onError={() => setBroken((prev) => ({ ...prev, [thumbUrl]: true }))}
                  />
                ) : (
                  <div className="lightbox-fallback">
                    <Video size={36} aria-hidden="true" />
                    <span>Video thumbnail unavailable</span>
                  </div>
                )}
                <span className="gallery-video-badge">
                  <Video size={12} aria-hidden="true" />
                  Video
                </span>
                <span className="gallery-video-play" aria-hidden="true">
                  <Play size={26} fill="currentColor" />
                </span>
              </button>
            )
          ) : isBroken ? (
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
          {(current.caption || showCredit) && (
            <figcaption
              className="lightbox-caption"
              style={{ maxHeight: '40%', overflowY: 'auto', overflowWrap: 'anywhere', background: 'rgba(0, 0, 0, 0.78)' }}
            >
              {showCredit
                ? <CommonsCredit url={current.url} caption={current.caption} variant="lightbox" />
                : current.caption}
            </figcaption>
          )}
        </figure>

        {hasMultiple && (
          <button
            type="button"
            className="lightbox-btn lightbox-arrow lightbox-arrow-next"
            onClick={goNext}
            aria-label="Next item"
          >
            <ChevronRight size={26} aria-hidden="true" />
          </button>
        )}
      </div>
    </div>,
    document.body,
  );
}
