import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../context/AppStore';
import { normalizePhotoSource, resolveFallbackIllustration } from '../lib/artwork';
import { isYouTubeUrl } from '../lib/video';
import { getCachedCoverPhoto } from '../lib/photoLoader';
import type { RouteItem } from '../types';

interface RouteImageProps {
  route: RouteItem;
  alt: string;
  className?: string;
  style?: React.CSSProperties;
  eager?: boolean;
  onResolved?: (info: { src: string; isRealPhoto: boolean }) => void;
}

/**
 * Photo-first route image:
 * 1. Uses an already-loaded real photo (including blob: and data: image blobs).
 * 2. Otherwise lazily requests the single cover photo via bounded loader when visible.
 * 3. Falls back to the best public illustration matching surface/tags/scenery on missing or broken image.
 */
export function RouteImage({
  route,
  alt,
  className,
  style,
  eager = false,
  onResolved,
}: RouteImageProps) {
  const { state, loadRouteCover } = useApp();
  const imgRef = useRef<HTMLImageElement>(null);
  const [inView, setInView] = useState<boolean>(eager);
  const [fetchedUrls, setFetchedUrls] = useState<string[]>(() => {
    const cached = getCachedCoverPhoto(route.id);
    if (!cached) return [];
    return cached.candidates?.length ? cached.candidates : cached.url ? [cached.url] : [];
  });
  const [broken, setBroken] = useState<Record<string, true>>({});

  const inStatePhotos = useMemo(() => {
    return state.photos
      .filter((p) => p.routeId === route.id && !isYouTubeUrl(p.url))
      .map((p) => normalizePhotoSource(p.url))
      .filter((u): u is string => Boolean(u));
  }, [state.photos, route.id]);

  const fallbackIllustration = useMemo(() => resolveFallbackIllustration(route), [route]);

  useEffect(() => {
    const cached = getCachedCoverPhoto(route.id);
    setFetchedUrls(cached ? (cached.candidates?.length ? cached.candidates : cached.url ? [cached.url] : []) : []);
    setInView(eager);
  }, [route.id, eager]);

  useEffect(() => {
    if (eager || inView || inStatePhotos.length > 0) return;
    const node = imgRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: '220px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [eager, inView, inStatePhotos.length]);

  useEffect(() => {
    if (inStatePhotos.length > 0 || !inView) return;
    const cached = getCachedCoverPhoto(route.id);
    if (cached !== undefined) {
      setFetchedUrls(cached ? (cached.candidates?.length ? cached.candidates : cached.url ? [cached.url] : []) : []);
      return;
    }
    let active = true;
    loadRouteCover(route.id).then((entry) => {
      if (active) {
        setFetchedUrls(entry ? (entry.candidates?.length ? entry.candidates : entry.url ? [entry.url] : []) : []);
      }
    });
    return () => {
      active = false;
    };
  }, [route.id, inView, inStatePhotos.length, loadRouteCover]);

  const photoCandidates = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const url of [...inStatePhotos, ...fetchedUrls]) {
      if (!seen.has(url)) {
        seen.add(url);
        list.push(url);
      }
    }
    return list;
  }, [inStatePhotos, fetchedUrls]);

  const realCandidate = photoCandidates.find((url) => !broken[url]) ?? null;
  const activeSrc =
    realCandidate ?? (!broken[fallbackIllustration] ? fallbackIllustration : '/yarnell.webp');
  const isRealPhoto = Boolean(realCandidate && activeSrc === realCandidate);

  useEffect(() => {
    onResolved?.({ src: activeSrc, isRealPhoto });
  }, [activeSrc, isRealPhoto, onResolved]);

  return (
    <img
      ref={imgRef}
      src={activeSrc}
      alt={alt}
      className={className}
      style={style}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      onError={() => {
        if (activeSrc === '/yarnell.webp') return;
        setBroken((prev) => (prev[activeSrc] ? prev : { ...prev, [activeSrc]: true }));
      }}
    />
  );
}
