import { db } from './backend';
import {
  DEFAULT_RESERVE_BUFFER_KM,
  DEFAULT_TANK_RANGE_KM,
  buildTripShareUrl,
  sanitizeSnapshotForRecipient,
  type SharedTripSnapshot,
  type TripDay,
  type TripItinerary,
  type TripShareRecord,
} from './tripPlanner';

function isMissingSchemaError(code?: string): boolean {
  return ['42P01', '42883', 'PGRST202', 'PGRST205'].includes(code ?? '');
}

interface TripRow {
  id: string;
  name: string;
  days: unknown;
  tank_range_km: number | string;
  reserve_buffer_km: number | string;
  private_note: string | null;
  revision: number;
  created_at: string;
  updated_at: string;
}

function rowToTrip(row: TripRow): TripItinerary {
  const days = Array.isArray(row.days) ? (row.days as TripDay[]) : [];
  return {
    id: String(row.id),
    name: typeof row.name === 'string' ? row.name : 'Untitled trip',
    tankRangeKm: Number(row.tank_range_km) || DEFAULT_TANK_RANGE_KM,
    reserveBufferKm: Number.isFinite(Number(row.reserve_buffer_km))
      ? Number(row.reserve_buffer_km)
      : DEFAULT_RESERVE_BUFFER_KM,
    privateNote: typeof row.private_note === 'string' ? row.private_note : '',
    days,
    revision: Number.isFinite(row.revision) ? row.revision : 1,
    createdAt: typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
    updatedAt: typeof row.updated_at === 'string' ? row.updated_at : new Date().toISOString(),
  };
}

export async function loadOwnerTrips(
  ownerId: string,
): Promise<{ supported: boolean; trips: TripItinerary[]; error?: string }> {
  const client = db;
  if (!client) return { supported: false, trips: [] };
  const { data, error } = await client
    .from('rider_trips')
    .select('id,name,days,tank_range_km,reserve_buffer_km,private_note,revision,created_at,updated_at')
    .eq('owner_id', ownerId)
    .order('updated_at', { ascending: false });

  if (error) {
    if (isMissingSchemaError(error.code)) {
      return { supported: false, trips: [] };
    }
    return { supported: true, trips: [], error: error.message || 'Could not load trips.' };
  }
  const rows = (data as TripRow[] | null) ?? [];
  return { supported: true, trips: rows.map(rowToTrip) };
}

export async function saveOwnerTrip(
  ownerId: string,
  trip: TripItinerary,
  isNew: boolean,
): Promise<{ ok: true; supported: true; trip: TripItinerary } | { ok: false; supported: boolean; conflict?: boolean; error: string }> {
  const client = db;
  if (!client) return { ok: false, supported: false, error: 'Trip backend unavailable in demo mode.' };

  if (isNew) {
    const { data, error } = await client
      .from('rider_trips')
      .insert({
        owner_id: ownerId,
        name: trip.name,
        days: trip.days,
        tank_range_km: trip.tankRangeKm,
        reserve_buffer_km: trip.reserveBufferKm,
        private_note: trip.privateNote,
        revision: 1,
      })
      .select('id,name,days,tank_range_km,reserve_buffer_km,private_note,revision,created_at,updated_at')
      .single();

    if (error) {
      if (isMissingSchemaError(error.code)) {
        return { ok: false, supported: false, error: 'Apply the RM-302 migration to persist trips online.' };
      }
      return { ok: false, supported: true, error: error.message || 'Could not save trip.' };
    }
    return { ok: true, supported: true, trip: rowToTrip(data as TripRow) };
  }

  const nextRevision = trip.revision + 1;
  const { data, error } = await client
    .from('rider_trips')
    .update({
      name: trip.name,
      days: trip.days,
      tank_range_km: trip.tankRangeKm,
      reserve_buffer_km: trip.reserveBufferKm,
      private_note: trip.privateNote,
      revision: nextRevision,
    })
    .eq('id', trip.id)
    .eq('owner_id', ownerId)
    .eq('revision', trip.revision)
    .select('id,name,days,tank_range_km,reserve_buffer_km,private_note,revision,created_at,updated_at')
    .maybeSingle();

  if (error) {
    if (isMissingSchemaError(error.code)) {
      return { ok: false, supported: false, error: 'Apply the RM-302 migration to persist trips online.' };
    }
    return { ok: false, supported: true, error: error.message || 'Could not update trip.' };
  }
  if (!data) {
    return {
      ok: false,
      supported: true,
      conflict: true,
      error: 'This trip was updated on another device. Reload before saving again.',
    };
  }
  return { ok: true, supported: true, trip: rowToTrip(data as TripRow) };
}

export async function deleteOwnerTrip(
  ownerId: string,
  tripId: string,
): Promise<{ ok: boolean; supported: boolean; error?: string }> {
  const client = db;
  if (!client) return { ok: false, supported: false };
  const { error } = await client
    .from('rider_trips')
    .delete()
    .eq('id', tripId)
    .eq('owner_id', ownerId);
  if (error) {
    if (isMissingSchemaError(error.code)) {
      return { ok: false, supported: false, error: 'Trip migration not applied.' };
    }
    return { ok: false, supported: true, error: error.message || 'Could not delete trip.' };
  }
  return { ok: true, supported: true };
}

interface ShareRow {
  id: string;
  trip_id: string;
  include_private_notes: boolean;
  revoked_at: string | null;
  expires_at: string | null;
  created_at: string;
}

export async function listOwnerTripShares(
  ownerId: string,
  tripId: string,
): Promise<{ supported: boolean; shares: TripShareRecord[]; error?: string }> {
  const client = db;
  if (!client) return { supported: false, shares: [] };
  const { data, error } = await client
    .from('trip_shares')
    .select('id,trip_id,include_private_notes,revoked_at,expires_at,created_at')
    .eq('owner_id', ownerId)
    .eq('trip_id', tripId)
    .order('created_at', { ascending: false });

  if (error) {
    if (isMissingSchemaError(error.code)) return { supported: false, shares: [] };
    return { supported: true, shares: [], error: error.message || 'Could not load share links.' };
  }
  const rows = (data as ShareRow[] | null) ?? [];
  return {
    supported: true,
    shares: rows.map((row) => ({
      id: String(row.id),
      tripId: String(row.trip_id),
      tokenPreview: '••••••••',
      url: null,
      includePrivateNotes: Boolean(row.include_private_notes),
      revokedAt: row.revoked_at,
      expiresAt: row.expires_at,
      createdAt: row.created_at,
    })),
  };
}

export async function createOwnerTripShare(input: {
  tripId: string;
  token: string;
  snapshot: SharedTripSnapshot;
  includePrivateNotes: boolean;
  expiresAt: string | null;
  origin: string;
}): Promise<{ ok: true; record: TripShareRecord } | { ok: false; supported: boolean; error: string }> {
  const client = db;
  if (!client) return { ok: false, supported: false, error: 'Backend unavailable in demo mode.' };

  const safeSnapshot = sanitizeSnapshotForRecipient({
    ...input.snapshot,
    includePrivateNotes: input.includePrivateNotes,
  });

  const { data, error } = await client.rpc('create_trip_share', {
    p_trip_id: input.tripId,
    p_token: input.token,
    p_snapshot: safeSnapshot,
    p_include_private_notes: input.includePrivateNotes,
    p_expires_at: input.expiresAt,
  });

  if (error) {
    if (isMissingSchemaError(error.code)) {
      return { ok: false, supported: false, error: 'Apply the RM-302 migration to create live share links.' };
    }
    return { ok: false, supported: true, error: error.message || 'Could not create share link.' };
  }

  const row = Array.isArray(data) ? (data[0] as ShareRow | undefined) : (data as ShareRow | null);
  if (!row) {
    return { ok: false, supported: true, error: 'Share link could not be created.' };
  }

  return {
    ok: true,
    record: {
      id: String(row.id),
      tripId: String(row.trip_id),
      tokenPreview: `${input.token.slice(0, 4)}…${input.token.slice(-4)}`,
      url: buildTripShareUrl(input.origin, input.token),
      includePrivateNotes: Boolean(row.include_private_notes),
      revokedAt: null,
      expiresAt: row.expires_at,
      createdAt: row.created_at,
    },
  };
}

export async function revokeOwnerTripShare(
  shareId: string,
): Promise<{ ok: boolean; supported: boolean; error?: string }> {
  const client = db;
  if (!client) return { ok: false, supported: false };
  const { data, error } = await client.rpc('revoke_trip_share', { p_share_id: shareId });
  if (error) {
    if (isMissingSchemaError(error.code)) return { ok: false, supported: false };
    return { ok: false, supported: true, error: error.message || 'Could not revoke share link.' };
  }
  return { ok: Boolean(data), supported: true };
}

export async function fetchSharedTripByToken(
  token: string,
): Promise<
  | { status: 'found'; snapshot: SharedTripSnapshot; expiresAt: string | null; createdAt: string }
  | { status: 'unavailable' }
  | { status: 'unsupported' }
> {
  const client = db;
  if (!client) return { status: 'unsupported' };
  const { data, error } = await client.rpc('get_shared_trip', { p_token: token });
  if (error) {
    if (isMissingSchemaError(error.code)) return { status: 'unsupported' };
    return { status: 'unavailable' };
  }
  if (!data || typeof data !== 'object') {
    return { status: 'unavailable' };
  }
  const obj = data as {
    snapshot?: SharedTripSnapshot;
    includePrivateNotes?: boolean;
    expiresAt?: string | null;
    createdAt?: string;
  };
  if (!obj.snapshot || typeof obj.snapshot !== 'object') {
    return { status: 'unavailable' };
  }
  const scrubbed = sanitizeSnapshotForRecipient({
    ...obj.snapshot,
    includePrivateNotes: obj.includePrivateNotes === true,
  });
  return {
    status: 'found',
    snapshot: scrubbed,
    expiresAt: typeof obj.expiresAt === 'string' ? obj.expiresAt : null,
    createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : scrubbed.createdAt,
  };
}
