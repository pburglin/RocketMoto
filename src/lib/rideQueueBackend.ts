import { db } from './backend';
import type { RideQueueClientRow, RideQueueDbClient, RideQueueItem } from './rideQueue';

export function createSupabaseRideQueueClient(): RideQueueDbClient | null {
  const client = db;
  if (!client) return null;
  return {
    async loadRow(userId: string) {
      const { data, error } = await client
        .from('rider_ride_queue')
        .select('items, revision, updated_at')
        .eq('user_id', userId)
        .maybeSingle();
      return {
        data: (data as RideQueueClientRow | null) ?? null,
        error: error ? { message: error.message, code: error.code } : null,
      };
    },
    async insertRow(userId: string, items: RideQueueItem[], revision: number) {
      const { data, error } = await client
        .from('rider_ride_queue')
        .insert({
          user_id: userId,
          items,
          revision,
          updated_at: new Date().toISOString(),
        })
        .select('items, revision, updated_at')
        .single();
      return {
        data: (data as RideQueueClientRow | null) ?? null,
        error: error ? { message: error.message, code: error.code } : null,
      };
    },
    async updateRowCas(
      userId: string,
      items: RideQueueItem[],
      expectedRevision: number,
      nextRevision: number,
    ) {
      const { data, error } = await client
        .from('rider_ride_queue')
        .update({
          items,
          revision: nextRevision,
          updated_at: new Date().toISOString(),
        })
        .eq('user_id', userId)
        .eq('revision', expectedRevision)
        .select('items, revision, updated_at')
        .maybeSingle();
      return {
        data: (data as RideQueueClientRow | null) ?? null,
        error: error ? { message: error.message, code: error.code } : null,
      };
    },
  };
}
