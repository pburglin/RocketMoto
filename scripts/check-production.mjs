// Netlify production preflight. Only request schema information, never rider rows.
const url = process.env.VITE_SUPABASE_URL?.trim();
const key = process.env.VITE_SUPABASE_ANON_KEY?.trim();
if (!url || !key || new URL(url).protocol !== 'https:') {
  throw new Error('Set VITE_SUPABASE_URL (HTTPS) and VITE_SUPABASE_ANON_KEY.');
}
if (!key.startsWith('sb_publishable_')) {
  const payload = key.split('.')[1];
  if (!payload || JSON.parse(Buffer.from(payload, 'base64url')).role !== 'anon') {
    throw new Error('Use only the Supabase public anon or publishable key.');
  }
}
const headers = { apikey: key };
if (!key.startsWith('sb_publishable_')) headers.Authorization = 'Bearer ' + key;
for (const query of [
  'route_stages?select=route_id,details',
  'routes?select=id,start_point,end_point,distance,duration,upvotes,downvotes,route_tags(tag)',
]) {
  const response = await fetch(new URL('/rest/v1/' + query + '&limit=0', url), {
    method: 'HEAD', headers, redirect: 'error', signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error('Check the v1 schema, public access and v2 migration. HTTP ' + response.status);
}
