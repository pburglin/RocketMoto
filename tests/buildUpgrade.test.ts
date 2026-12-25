import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  UPGRADE_MIGRATIONS,
  buildUpgradeSql,
  stripOuterTransactionPair,
} from '../scripts/build-upgrade.mjs';

test('stripOuterTransactionPair strips only the outer BEGIN/COMMIT pair and ignores embedded keywords', () => {
  const withOuterPair = [
    '-- Header comment',
    'begin;',
    'do $$',
    'begin',
    "  perform 'commit;';",
    'end $$;',
    '/* nested /* comment',
    'commit;',
    '*/ still comment */',
    'commit; -- end migration',
    '',
  ].join('\n');

  const stripped = stripOuterTransactionPair(withOuterPair, 'sample.sql');
  assert.equal(stripped.strippedOuterPair, true);
  assert.equal(stripped.strippedCount, 2);
  assert.match(stripped.sql, /^-- \[build-upgrade\] stripped outer BEGIN;$/m);
  assert.match(stripped.sql, /^-- \[build-upgrade\] stripped outer COMMIT; -- end migration$/m);
  assert.match(stripped.sql, /do \$\$\nbegin\n  perform 'commit;';\nend \$\$;/);
  assert.match(stripped.sql, /\/\* nested \/\* comment\ncommit;\n\*\/ still comment \*\//);

  const withoutWrapper = 'create function public.demo() returns void language sql as $$ select; $$;';
  const unchanged = stripOuterTransactionPair(withoutWrapper, 'nowrap.sql');
  assert.equal(unchanged.strippedOuterPair, false);
  assert.equal(unchanged.strippedCount, 0);
  assert.equal(unchanged.sql, withoutWrapper);

  assert.throws(
    () => stripOuterTransactionPair('begin;\nselect 1;\n', 'unmatched.sql'),
    /Expected either no transaction wrapper or a single outer BEGIN;\/COMMIT; pair/,
  );
  assert.throws(
    () => stripOuterTransactionPair('commit;\nselect 1;\nbegin;\n', 'reversed.sql'),
    /Expected outer BEGIN;\/COMMIT; pair/,
  );
  assert.throws(
    () => stripOuterTransactionPair('begin;\ncommit;\nbegin;\ncommit;\n', 'double.sql'),
    /found 4 top-level transaction statement/,
  );
  assert.throws(
    () => stripOuterTransactionPair('select 0;\nbegin;\nselect 1;\ncommit;\n', 'leading.sql'),
    /Unexpected SQL before outer BEGIN;/,
  );
  assert.throws(
    () => stripOuterTransactionPair('begin;\nselect 1;\ncommit;\nselect 2;\n', 'trailing.sql'),
    /Unexpected SQL after outer COMMIT;/,
  );
});

test('buildUpgradeSql is deterministic and includes exact ordered migrations 00200-00600 only', () => {
  const first = buildUpgradeSql();
  const second = buildUpgradeSql();

  assert.equal(first.sql, second.sql);
  assert.deepEqual(first.applied, [...UPGRADE_MIGRATIONS]);
  assert.deepEqual(first.applied, [
    '20261224000200_explore_bounds_and_clusters.sql',
    '20261224000300_route_conditions.sql',
    '20261224000400_trips_and_passport.sql',
    '20261224000500_leaderboard_pages.sql',
    '20261224000600_own_profile.sql',
  ]);

  // 00200, 00300, 00400, 00600 have outer BEGIN/COMMIT stripped; 00500 has none.
  assert.deepEqual(first.stripped, [
    { file: '20261224000200_explore_bounds_and_clusters.sql', strippedOuterPair: true, strippedCount: 2 },
    { file: '20261224000300_route_conditions.sql', strippedOuterPair: true, strippedCount: 2 },
    { file: '20261224000400_trips_and_passport.sql', strippedOuterPair: true, strippedCount: 2 },
    { file: '20261224000500_leaderboard_pages.sql', strippedOuterPair: false, strippedCount: 0 },
    { file: '20261224000600_own_profile.sql', strippedOuterPair: true, strippedCount: 2 },
  ]);

  // Verify strict ordering in output.
  let previousIndex = -1;
  for (const file of UPGRADE_MIGRATIONS) {
    const idx = first.sql.indexOf(`-- >>> migration: ${file}`);
    assert.ok(idx > previousIndex, `Expected ${file} after previous migration marker`);
    previousIndex = idx;
  }

  // Must NOT include earlier v1/v2 migrations such as 00100.
  assert.doesNotMatch(first.sql, /-- >>> migration: 20261224000100_/);
  assert.doesNotMatch(first.sql, /-- >>> migration: 20261223/);
  assert.doesNotMatch(first.sql, /-- >>> migration: 2025/);
});

test('buildUpgradeSql emits a single atomic transaction with lock timeout, preconditions, postconditions, and schema reload', () => {
  const { sql } = buildUpgradeSql();

  const beginIndex = sql.indexOf('\nBEGIN;\n');
  const lockTimeoutIndex = sql.indexOf("SET LOCAL lock_timeout = '5s';");
  const preconditionIndex = sql.indexOf('Refusing v7->v12 upgrade: missing required prerequisite(s):');
  const partialGuardIndex = sql.indexOf('Refusing v7->v12 upgrade: partial or prior install detected');
  const firstMigrationIndex = sql.indexOf('-- >>> migration: 20261224000200_explore_bounds_and_clusters.sql');
  const postconditionIndex = sql.indexOf('Upgrade postcondition check failed:');
  const notifyIndex = sql.lastIndexOf("\nNOTIFY pgrst, 'reload schema';\n");
  const commitIndex = sql.lastIndexOf('\nCOMMIT;\n');

  assert.ok(beginIndex > 0, 'outer BEGIN must exist');
  assert.ok(lockTimeoutIndex > beginIndex, 'lock_timeout must run after BEGIN');
  assert.ok(preconditionIndex > lockTimeoutIndex, 'prior schema guard must run after lock_timeout');
  assert.ok(partialGuardIndex > preconditionIndex, 'partial install guard must run before migrations');
  assert.ok(firstMigrationIndex > partialGuardIndex, 'migrations must run after guards');
  assert.ok(postconditionIndex > firstMigrationIndex, 'postconditions must run after migrations');
  assert.ok(notifyIndex > postconditionIndex, 'NOTIFY pgrst reload must run after postconditions');
  assert.ok(commitIndex > notifyIndex, 'outer COMMIT must run last');

  // No uncommented standalone top-level BEGIN; or COMMIT; between outer BEGIN and COMMIT.
  const innerSql = sql.slice(beginIndex + '\nBEGIN;\n'.length, commitIndex);
  assert.doesNotMatch(innerSql, /^[ \t]*(?:BEGIN|COMMIT)[ \t]*;/im);

  // Preconditions guard prior schema v7, PostGIS, moderation, and absent new objects.
  assert.match(sql, /public\.explore_routes_page\(/);
  assert.match(sql, /extname = 'postgis'/);
  assert.match(sql, /moderation_admins/);
  assert.match(sql, /trusted_contributors/);
  assert.match(sql, /pending_submissions/);
  assert.match(sql, /public\.is_moderation_admin\(\)/);
  assert.match(sql, /public\.is_trusted_contributor\(uuid\)/);
  assert.match(sql, /public\.moderation_status\(\)/);
  assert.match(sql, /public\.submit_pending_contribution\(text,uuid,jsonb\)/);
  assert.match(sql, /public\.review_pending_submission\(uuid,text,text\)/);
  assert.match(sql, /'owned_by:20261224000200_explore_bounds_and_clusters'/);

  // Postconditions verify objects, RLS, policies, triggers, and grants.
  assert.match(sql, /users_update_own_restrictive must be RESTRICTIVE/);
  assert.match(sql, /trg_route_conditions_write/);
  assert.match(sql, /trg_passport_checkins_moderation_guard/);
  assert.match(sql, /public\.explore_routes_in_bounds\(/);
  assert.match(sql, /public\.leaderboard_routes_page\(integer,integer,text\)/);
  assert.match(sql, /public\.leaderboard_contributors_page\(integer,integer\)/);
  assert.match(sql, /public\.current_rider_profile\(\)/);
  assert.match(sql, /private column exposed: public\.route_conditions\./);
  assert.match(sql, /private column exposed: public\.users\./);
  assert.match(sql, /service_role must retain SELECT on public\.users/);
  assert.match(sql, /public\.get_top_authors\(integer\) must be SECURITY DEFINER with empty search_path/);

  // No destructive table/data statements (ignore SQL line comments).
  const sqlWithoutLineComments = sql.replace(/--.*$/gm, '');
  assert.doesNotMatch(sqlWithoutLineComments, /\bDROP\s+TABLE\b/i);
  assert.doesNotMatch(sqlWithoutLineComments, /\bTRUNCATE\b/i);
  assert.doesNotMatch(sqlWithoutLineComments, /\bDELETE\s+FROM\b/i);
});
