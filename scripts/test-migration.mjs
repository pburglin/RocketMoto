// Disposable PostgreSQL compatibility test. Supply a local PGlite module as argv[2].
import { readFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';
const { PGlite } = await import(process.argv[2] || '@electric-sql/pglite');
const db = new PGlite();
const migrations = 'supabase/migrations/';
const sql = name => readFileSync(migrations + readdirSync(migrations).find(f => f.endsWith(name + '.sql')), 'utf8');
const run = query => db.exec(query);
const first = async query => (await db.query(query)).rows[0];
const a = '00000000-0000-4000-8000-000000000001', b = '00000000-0000-4000-8000-000000000002';
const rider = id => run("set role authenticated; set app.rider='" + id + "'");
try {
  // Stand-ins isolate the PostGIS and GoTrue boundaries.
  await run(`
    create role anon; create role authenticated;
    create schema auth; grant usage on schema auth to anon,authenticated;
    create function auth.uid() returns uuid language sql as $$ select current_setting('app.rider', true)::uuid $$;
    create domain geometry as point;
    create function st_makepoint(float8,float8) returns point language sql as $$select point($1,$2)$$;
    create function st_setsrid(point,int) returns point language sql as $$select $1$$;
  `);
  await run(sql('noisy_bread').replace('CREATE EXTENSION IF NOT EXISTS postgis;', '').replaceAll('geometry(Point, 4326)', 'geometry'));
  await run(sql('dark_poetry'));
  await run(sql('add_route_rating_functions'));
  await run(`
    create table route_photos(route_id uuid references routes(id) on delete cascade);
    grant select on all tables in schema public to anon;
    grant select,insert,delete,update on all tables in schema public to authenticated;
    create policy public_read on routes for select using(true);
    insert into users(id,username) values ('${a}','A'),('${b}','B');
    insert into routes(title,start_point,end_point,distance,duration,created_by)
      values ('Legacy',point(1,2),point(3,4),45,'1 hour','${a}');
  `);
  await run(sql('v2_stages'));
  assert.equal((await first('select title from routes')).title, 'Legacy');
  await rider(a);
  const data = {
    title: 'Ride', description: 'test', durationMinutes: 91, distanceKm: 67.4,
    waypoints: [{ lng: -112, lat: 33 }, { lng: -113, lat: 34 }, { lng: -114, lat: 35 }], tags: ['forest', 'curves']
  };
  const save = (id, d) => db.query('select save_stage($1,$2) as id', [id, JSON.stringify(d)]);
  const id = (await save(null, data)).rows[0].id;
  assert.equal((await first('select details from route_stages')).details.waypoints.length, 3);
  assert.equal((await first("select start_point::text as p from routes where title='Ride'")).p, '(-112,33)');
  await assert.rejects(save(id, { ...data, title: 'Rollback', tags: [null] }), /null value/);
  assert.equal((await first("select title from routes where id='" + id + "'")).title, 'Ride');
  await save(id, { ...data, title: 'Edited' });
  await rider(b);
  await assert.rejects(save(id, data), /not owned/);
  await assert.rejects(run("select delete_stage('" + id + "')"), /not owned/);
  for (const [vote, up, down] of [[true, 1, 0], [false, 0, 1], [false, 0, 0]]) {
    await run("select vote_stage('" + id + "'," + vote + ")");
    assert.deepEqual(await first("select upvotes,downvotes from routes where id='" + id + "'"), { upvotes: up, downvotes: down });
  }
  await run('reset role; set role anon');
  assert.equal((await first('select count(*)::int n from route_stages')).n, 1);
  await assert.rejects(save(null, data), /permission denied/);
  await rider(a);
  await run("select delete_stage('" + id + "')");
  assert.equal((await first('select count(*)::int n from route_stages')).n, 0);
  console.log('Legacy preservation, save, rollback, ownership, votes, guest access and deletion passed');
} finally { await db.close() }
