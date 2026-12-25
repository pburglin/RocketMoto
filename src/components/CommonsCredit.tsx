import { useEffect, useMemo, useState } from 'react';
import {
  commonsCaption,
  getCachedCommonsCredits,
  loadCommonsCredits,
  parseCommonsUploadUrl,
  resolveCommonsCredit,
  type CommonsCreditsMap,
} from '../lib/commonsCredit';

export interface CommonsCreditProps {
  url: string | null | undefined;
  caption?: string;
  variant?: 'gallery' | 'lightbox';
  className?: string;
}

interface CreditState {
  fileKey: string;
  credits: CommonsCreditsMap | null;
}

/**
 * Renders plain-text author, validated license hyperlink, and Wikimedia Commons
 * source link for recognized Commons images.
 * Preserves the caption when no matching credit is available.
 */
export function CommonsCredit({ url, caption = '', variant = 'gallery', className }: CommonsCreditProps) {
  const parsed = useMemo(() => parseCommonsUploadUrl(url), [url]);
  const fileKey = parsed?.fileKey ?? null;

  const [state, setState] = useState<CreditState | null>(() => {
    if (!fileKey) return null;
    const cached = getCachedCommonsCredits();
    return cached !== undefined ? { fileKey, credits: cached } : null;
  });

  useEffect(() => {
    if (!fileKey) {
      setState(null);
      return;
    }

    const cached = getCachedCommonsCredits();
    if (cached !== undefined) {
      setState({ fileKey, credits: cached });
      return;
    }

    let active = true;
    setState(null);

    void loadCommonsCredits().then((credits) => {
      if (active) {
        setState({ fileKey, credits });
      }
    });

    return () => {
      active = false;
    };
  }, [fileKey]);

  if (!parsed || !fileKey) return caption;

  // Never display credits fetched for a different photo while switching items.
  const cachedNow = getCachedCommonsCredits();
  const activeCredits =
    state && state.fileKey === fileKey
      ? state.credits
      : cachedNow !== undefined
        ? cachedNow
        : null;

  const credit = resolveCommonsCredit(url, activeCredits);
  if (!credit) return caption;

  const isLightbox = variant === 'lightbox';

  const containerStyle: React.CSSProperties = {
    margin: 0,
    padding: 0,
    maxWidth: '100%',
    minWidth: 0,
    boxSizing: 'border-box',
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    justifyContent: isLightbox ? 'center' : 'flex-start',
    gap: '0.15rem 0.35rem',
    fontSize: isLightbox ? '0.76rem' : '0.72rem',
    lineHeight: 1.35,
    color: isLightbox ? 'rgba(244, 236, 225, 0.86)' : 'var(--ink-muted)',
    overflowWrap: 'anywhere',
    wordBreak: 'break-word',
  };

  const linkStyle: React.CSSProperties = {
    color: isLightbox ? '#f4ece1' : 'var(--ink-muted)',
    textDecoration: 'underline',
    textUnderlineOffset: '2px',
    overflowWrap: 'anywhere',
    wordBreak: 'break-word',
  };

  const attribution = (
    <div
      className={className}
      style={containerStyle}
      role="group"
      aria-label="Image attribution"
    >
      {credit.status === 'credited' ? (
        <>
          {credit.author && <span>Photo: {credit.author}</span>}
          {credit.author && <span aria-hidden="true">·</span>}
          {credit.licenseUrl ? (
            <a
              href={credit.licenseUrl}
              target="_blank"
              rel="noopener noreferrer"
              style={linkStyle}
            >
              {credit.license}
            </a>
          ) : (
            <span>{credit.license}</span>
          )}
          <span aria-hidden="true">·</span>
          <a
            href={credit.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            style={linkStyle}
          >
            Wikimedia Commons
          </a>
        </>
      ) : (
        <span>
          Source:{' '}
          <a
            href={credit.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            style={linkStyle}
          >
            Wikimedia Commons
          </a>
        </span>
      )}
    </div>
  );

  return <>{commonsCaption(caption, credit)}{attribution}</>;
}
