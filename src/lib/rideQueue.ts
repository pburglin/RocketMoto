export interface RideQueueItem {
  routeId: string;
  note: string;
}

export interface RiderRideQueue {
  items: RideQueueItem[];
  revision: number;
  updatedAt: string | null;
}

export type QueueMoveDirection = 'up' | 'down' | 'top';

export type QueueSaveResult =
  | { ok: true; queue: RiderRideQueue }
  | { ok: false; conflict: true; latest: RiderRideQueue; error: string }
  | { ok: false; conflict: false; error: string };

export const EMPTY_RIDE_QUEUE: RiderRideQueue = {
  items: [],
  revision: 0,
  updatedAt: null,
};

export function normalizeQueueItems(raw: unknown): RideQueueItem[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: RideQueueItem[] = [];

  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as { routeId?: unknown; note?: unknown };
    if (typeof obj.routeId !== 'string') continue;
    const routeId = obj.routeId.trim();
    if (!routeId || seen.has(routeId)) continue;
    seen.add(routeId);
    const note = typeof obj.note === 'string' ? obj.note : '';
    result.push({ routeId, note });
  }

  return result;
}

export function addToQueue(
  items: RideQueueItem[],
  routeId: string,
): { items: RideQueueItem[]; added: boolean } {
  const cleanId = routeId.trim();
  if (!cleanId) return { items, added: false };
  if (items.some((item) => item.routeId === cleanId)) {
    return { items, added: false };
  }
  return {
    items: [...items, { routeId: cleanId, note: '' }],
    added: true,
  };
}

export function removeFromQueue(items: RideQueueItem[], routeId: string): RideQueueItem[] {
  return items.filter((item) => item.routeId !== routeId);
}

export function moveQueueItem(
  items: RideQueueItem[],
  routeId: string,
  direction: QueueMoveDirection,
): RideQueueItem[] {
  const idx = items.findIndex((item) => item.routeId === routeId);
  if (idx < 0) return items;

  if (direction === 'top') {
    if (idx === 0) return items;
    const next = [...items];
    const [moved] = next.splice(idx, 1);
    next.unshift(moved);
    return next;
  }

  if (direction === 'up') {
    if (idx === 0) return items;
    const next = [...items];
    const temp = next[idx - 1];
    next[idx - 1] = next[idx];
    next[idx] = temp;
    return next;
  }

  if (idx === items.length - 1) return items;
  const next = [...items];
  const temp = next[idx + 1];
  next[idx + 1] = next[idx];
  next[idx] = temp;
  return next;
}

export function updateQueueItemNote(
  items: RideQueueItem[],
  routeId: string,
  note: string,
): RideQueueItem[] {
  const trimmed = note.trim();
  return items.map((item) =>
    item.routeId === routeId ? { ...item, note: trimmed } : item,
  );
}

export function clearQueueItemNote(
  items: RideQueueItem[],
  routeId: string,
): RideQueueItem[] {
  return items.map((item) =>
    item.routeId === routeId ? { ...item, note: '' } : item,
  );
}

export interface RideQueueClientRow {
  items: unknown;
  revision: number | null;
  updated_at: string | null;
}

export interface RideQueueDbClient {
  loadRow: (userId: string) => Promise<{ data: RideQueueClientRow | null; error: { message: string; code?: string } | null }>;
  insertRow: (
    userId: string,
    items: RideQueueItem[],
    revision: number,
  ) => Promise<{ data: RideQueueClientRow | null; error: { message: string; code?: string } | null }>;
  updateRowCas: (
    userId: string,
    items: RideQueueItem[],
    expectedRevision: number,
    nextRevision: number,
  ) => Promise<{ data: RideQueueClientRow | null; error: { message: string; code?: string } | null }>;
}

function rowToQueue(row: RideQueueClientRow | null): RiderRideQueue {
  if (!row) return { items: [], revision: 0, updatedAt: null };
  return {
    items: normalizeQueueItems(row.items),
    revision: typeof row.revision === 'number' && Number.isFinite(row.revision) ? row.revision : 0,
    updatedAt: typeof row.updated_at === 'string' ? row.updated_at : null,
  };
}

export async function loadRiderRideQueue(
  client: RideQueueDbClient,
  userId: string,
): Promise<{ ok: true; queue: RiderRideQueue } | { ok: false; error: string }> {
  const { data, error } = await client.loadRow(userId);
  if (error) {
    return { ok: false, error: error.message || 'Could not load My list.' };
  }
  return { ok: true, queue: rowToQueue(data) };
}

/**
 * Saves the rider's ordered queue using compare-and-swap on revision.
 * On conflict (unique violation on insert or 0 matching rows on update),
 * loads and returns the latest server row without overwriting concurrent changes.
 */
export async function saveRiderRideQueueCas(
  client: RideQueueDbClient,
  userId: string,
  items: RideQueueItem[],
  expectedRevision: number,
): Promise<QueueSaveResult> {
  const normalized = normalizeQueueItems(items);
  const nextRevision = expectedRevision + 1;

  if (expectedRevision === 0) {
    const { data, error } = await client.insertRow(userId, normalized, nextRevision);
    if (error) {
      if (error.code === '23505') {
        const latestRes = await loadRiderRideQueue(client, userId);
        return {
          ok: false,
          conflict: true,
          latest: latestRes.ok ? latestRes.queue : EMPTY_RIDE_QUEUE,
          error: 'My list was updated in another tab or device. Reloaded the latest list.',
        };
      }
      return { ok: false, conflict: false, error: error.message || 'Could not save My list.' };
    }
    return { ok: true, queue: rowToQueue(data) };
  }

  const { data, error } = await client.updateRowCas(
    userId,
    normalized,
    expectedRevision,
    nextRevision,
  );
  if (error) {
    return { ok: false, conflict: false, error: error.message || 'Could not save My list.' };
  }
  if (!data) {
    const latestRes = await loadRiderRideQueue(client, userId);
    return {
      ok: false,
      conflict: true,
      latest: latestRes.ok ? latestRes.queue : EMPTY_RIDE_QUEUE,
      error: 'My list was updated in another tab or device. Reloaded the latest list.',
    };
  }
  return { ok: true, queue: rowToQueue(data) };
}
