import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL?.trim();
const key = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();
export const live = Boolean(url && key);
export const invalidConfig = Boolean(url) !== Boolean(key) ||
  (!live && import.meta.env.PROD && import.meta.env.VITE_LOCAL_DEMO !== 'true');
export const db = live ? createClient(url!, key!, {
  auth: { storageKey: 'sb-auth-token', persistSession: true, autoRefreshToken: true },
  db: { schema: 'public' },
}) : null;
