import { useCallback, useEffect, useState } from 'react';

export const DEFAULT_VISIBLE_PAGE_SIZE = 10;

export function useVisibleItems<T>(
  items: readonly T[],
  resetKey: string | null | undefined,
  pageSize = DEFAULT_VISIBLE_PAGE_SIZE,
) {
  const [state, setState] = useState({ key: resetKey, count: pageSize });

  useEffect(() => {
    setState((prev) =>
      prev.key === resetKey && prev.count === pageSize
        ? prev
        : { key: resetKey, count: pageSize },
    );
  }, [resetKey, pageSize]);

  const visibleCount = state.key === resetKey ? state.count : pageSize;
  const visibleItems = items.slice(0, visibleCount);
  const hasMore = items.length > visibleCount;
  const showMore = useCallback(() => {
    setState((prev) => ({
      key: resetKey,
      count: (prev.key === resetKey ? prev.count : pageSize) + pageSize,
    }));
  }, [resetKey, pageSize]);

  return { visibleItems, hasMore, showMore };
}

interface MoreButtonProps {
  onClick: () => void;
  ariaLabel: string;
}

export function MoreButton({ onClick, ariaLabel }: MoreButtonProps) {
  return (
    <div className="leaderboard-more-wrap">
      <button
        type="button"
        className="leaderboard-more-btn"
        onClick={onClick}
        aria-label={ariaLabel}
      >
        More
      </button>
    </div>
  );
}
