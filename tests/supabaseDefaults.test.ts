import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

const ROOT = process.cwd();
const CONDITIONS_SQL = readFileSync(
  join(ROOT, 'supabase', 'migrations', '20261224000300_route_conditions.sql'),
  'utf8',
);
const TRIPS_SQL = readFileSync(
  join(ROOT, 'supabase', 'migrations', '20261224000400_trips_and_passport.sql'),
  'utf8',
);

const SAFE_CONDITION_COLUMNS = [
  'id',
  'route_id',
  'lat',
  'lng',
  'source_type',
  'category',
  'severity',
  'summary',
  'details',
  'source_ref',
  'source_url',
  'photo_urls',
  'reported_at',
  'expires_at',
  'status',
  'supersedes_id',
  'created_by',
  'created_at',
  'updated_at',
];
const PRIVATE_CONDITION_COLUMNS = ['moderation_note', 'reviewed_by', 'reviewed_at'];
const TRIP_TABLES = ['public.rider_trips', 'public.trip_shares', 'public.passport_checkins'];

function stripLineComments(sql: string): string {
  return sql.replace(/--.*$/gm, '');
}

function normalize(sql: string): string {
  return stripLineComments(sql).replace(/\s+/g, ' ').trim().toLowerCase();
}

describe('Supabase default privilege hardening', () => {
  it('revokes EXECUTE on route_conditions_actor_flags from PUBLIC and anon before granting to authenticated', () => {
    const sql = normalize(CONDITIONS_SQL);
    const revokeMatch = sql.match(
      /revoke\s+execute\s+on\s+function\s+public\.route_conditions_actor_flags\(\)\s+from\s+([^;]+);/,
    );
    assert.ok(revokeMatch, 'Expected explicit REVOKE EXECUTE on public.route_conditions_actor_flags()');

    const revokedRoles = revokeMatch[1].split(',').map((role) => role.trim());
    assert.ok(revokedRoles.includes('public'), 'Must revoke EXECUTE from PUBLIC');
    assert.ok(revokedRoles.includes('anon'), 'Must revoke EXECUTE from anon');

    const grantIdx = sql.indexOf(
      'grant execute on function public.route_conditions_actor_flags() to authenticated;',
    );
    assert.ok(grantIdx > revokeMatch.index!, 'GRANT to authenticated must follow REVOKE');
  });

  it('keeps route_conditions_is_admin as SECURITY DEFINER and short-circuits anon without invoking actor_flags', () => {
    const sql = normalize(CONDITIONS_SQL);
    const fnMatch = sql.match(
      /create\s+or\s+replace\s+function\s+public\.route_conditions_is_admin\(\)[\s\S]*?\$\$([\s\S]*?)\$\$;/,
    );
    assert.ok(fnMatch, 'Expected public.route_conditions_is_admin() definition');

    const header = fnMatch[0].slice(0, fnMatch[0].indexOf('$$'));
    const body = fnMatch[1];

    assert.match(header, /\bsecurity\s+definer\b/, 'route_conditions_is_admin must be SECURITY DEFINER');
    assert.match(header, /\bset\s+search_path\s*=\s*''/, 'route_conditions_is_admin must pin search_path');
    assert.match(
      body,
      /case\s+when\s+auth\.uid\(\)\s+is\s+null\s+then\s+false\s+else[\s\S]*public\.route_conditions_actor_flags\(\)/,
      'route_conditions_is_admin must return false when auth.uid() is null before calling route_conditions_actor_flags()',
    );

    assert.match(
      sql,
      /revoke\s+execute\s+on\s+function\s+public\.route_conditions_is_admin\(\)\s+from\s+public;/,
      'Expected REVOKE EXECUTE from public on route_conditions_is_admin()',
    );
    assert.match(
      sql,
      /grant\s+execute\s+on\s+function\s+public\.route_conditions_is_admin\(\)\s+to\s+anon,\s*authenticated;/,
      'Expected GRANT EXECUTE to anon, authenticated on route_conditions_is_admin()',
    );
  });

  it('revokes ALL on route_conditions from public, anon, authenticated before explicit column/insert grants', () => {
    const sql = normalize(CONDITIONS_SQL);
    const revokeMatch = sql.match(
      /revoke\s+all\s+(?:privileges\s+)?on\s+(?:table\s+)?public\.route_conditions\s+from\s+([^;]+);/,
    );
    assert.ok(revokeMatch, 'Expected REVOKE ALL on public.route_conditions');

    const revokedRoles = revokeMatch[1].split(',').map((role) => role.trim());
    for (const role of ['public', 'anon', 'authenticated']) {
      assert.ok(revokedRoles.includes(role), `Must revoke ALL on route_conditions from ${role}`);
    }

    const firstGrantMatch = sql.match(/grant\s+[^;]*\bon\s+(?:table\s+)?public\.route_conditions\b[^;]*;/);
    assert.ok(firstGrantMatch, 'Expected explicit grants on public.route_conditions');
    assert.ok(
      revokeMatch.index! < firstGrantMatch.index!,
      'REVOKE ALL on route_conditions must run before any GRANT on route_conditions',
    );

    const selectGrantMatch = sql.match(
      /grant\s+select\s*\(([^)]+)\)\s+on\s+(?:table\s+)?public\.route_conditions\s+to\s+([^;]+);/,
    );
    assert.ok(selectGrantMatch, 'Expected column-level SELECT grant on public.route_conditions');

    const grantedColumns = selectGrantMatch[1].split(',').map((col) => col.trim());
    assert.deepEqual(
      grantedColumns,
      SAFE_CONDITION_COLUMNS,
      'Column-level SELECT grant must retain all intended safe columns',
    );
    for (const col of PRIVATE_CONDITION_COLUMNS) {
      assert.ok(!grantedColumns.includes(col), `Private column ${col} must not be granted`);
    }

    const selectRoles = selectGrantMatch[2].split(',').map((role) => role.trim());
    assert.deepEqual(selectRoles, ['anon', 'authenticated']);

    const insertGrants = [...sql.matchAll(/grant\s+insert\b[^;]*\bon\s+(?:table\s+)?public\.route_conditions\s+to\s+([^;]+);/g)];
    assert.equal(insertGrants.length, 1, 'Expected exactly one INSERT grant on public.route_conditions');
    assert.equal(insertGrants[0][1].trim(), 'authenticated', 'Only authenticated may INSERT route_conditions');

    assert.doesNotMatch(
      sql,
      /grant\s+[^;]*\b(update|delete|truncate|all)\b[^;]*\bon\s+(?:table\s+)?public\.route_conditions\b/,
      'route_conditions must not grant UPDATE, DELETE, TRUNCATE, or ALL',
    );
  });

  it('revokes ALL from public, anon, authenticated before explicit grants on all 3 trip/passport tables', () => {
    const sql = normalize(TRIPS_SQL);

    for (const table of TRIP_TABLES) {
      const escaped = table.replace('.', '\\.');
      const revokeRegex = new RegExp(
        `revoke\\s+all\\s+(?:privileges\\s+)?on\\s+(?:table\\s+)?${escaped}\\s+from\\s+([^;]+);`,
      );
      const revokeMatch = sql.match(revokeRegex);
      assert.ok(revokeMatch, `Expected REVOKE ALL on ${table}`);

      const revokedRoles = revokeMatch[1].split(',').map((role) => role.trim());
      for (const role of ['public', 'anon', 'authenticated']) {
        assert.ok(revokedRoles.includes(role), `Must revoke ALL on ${table} from ${role}`);
      }

      const grantRegex = new RegExp(
        `grant\\s+select,\\s*insert,\\s*update,\\s*delete\\s+on\\s+(?:table\\s+)?${escaped}\\s+to\\s+authenticated;`,
      );
      const grantMatch = sql.match(grantRegex);
      assert.ok(grantMatch, `Expected explicit CRUD grant to authenticated on ${table}`);
      assert.ok(
        revokeMatch.index! < grantMatch.index!,
        `REVOKE ALL on ${table} must run before GRANT`,
      );

      const badGrantRegex = new RegExp(
        `grant\\s+[^;]*\\b(truncate|all|references|trigger)\\b[^;]*\\bon\\s+(?:table\\s+)?${escaped}\\b`,
      );
      assert.doesNotMatch(sql, badGrantRegex, `${table} must not grant TRUNCATE, ALL, REFERENCES, or TRIGGER`);

      const anonGrantRegex = new RegExp(
        `grant\\s+[^;]*\\bon\\s+(?:table\\s+)?${escaped}\\s+to\\s+[^;]*\\b(anon|public)\\b`,
      );
      assert.doesNotMatch(sql, anonGrantRegex, `${table} must not grant privileges to anon or public`);
    }
  });
});
