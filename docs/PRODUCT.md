> The local review below documents the original design. See [the deployment guide](../README.md#supabase-and-netlify-rollout) for the current Supabase implementation.

# RocketMoto • Rider experience

## The promise

Help a rider pick a road worth riding, get to its start, and leave useful information for the next person. A Peoria rider with a free morning needs to compare the trip to the trailhead with the ride itself. The most important screen should work before the rider has an account or grants GPS access.

## Evidence from d33e9c1

I compared the README, ten page modules, shared authentication, location, interaction hooks and route components, the 23 migration files and recent fixes. These are the behaviors to carry forward and the decisions behind the rewrite.

| Rider intent | Original evidence | Acceptance for the new experience |
|---|---|---|
| Find a nearby ride | Home, location, useGeocoding, FAQ, c6f6ac7 | Show something useful immediately. Ask for location on demand. Allow ZIP or landmark after denial. Never silently treat a visitor as being in New York, the old fallback. |
| Compare roads | SearchResults, get_routes_with_all_tags, get_routes_within_distance | Separate distance to start from route length. Combine tags, text, radius and length. Support nearest, length, popularity and newest. Preserve selection when returning. |
| Decide whether to ride | RouteDetails, RouteMap, PhotoGallery | Put surface, distance, time, rider notes and trace together. Keep a usable list when map tiles fail. Distinguish sample geometry from verified navigation. |
| Save now, ride later | useBookmark, Bookmarks, useCompletion, Profile | Saves and ridden history are independent reversible choices scoped to a rider. Reload, switch riders and switch back to verify. |
| Navigate | RouteDetails and CreateRoute | Old handoff sent only the two endpoints. Retain intermediate stops, especially on loops. Show the destination before opening Maps. A calculated route can differ from the drawing. |
| Share a ride | CreateRoute, EditRoute, route_tags and route_photos | Pick places by map or search, correct mistaken pins, preview the route, add notes, tags and photos. Validate before publishing and restrict edits to the author. |
| Help the community | useRating, RouteComments, route_reports and commits bb590da, 234a280, b66e239 | One vote per rider, with change and withdrawal. Allow feedback by other riders. Keep reports private. Protect ownership while supporting photo contributions. |
| Return and contribute | Profile, Leaderboards, auth, theme, FAQ, TermsOfService | Keep units and theme, authored rides, history, popular rides and top authors. Separate demo identities from authenticated accounts. |

## Design decisions

Use the visual language of a rally stage selection screen to make the place memorable. The motorcycle and bend sit on the right. The left cliff carries the ride name and primary action. Keep map overlays separate from the artwork so the illustration cannot be mistaken for directions. On mobile, preserve a clear crop of the rider and let content stack. Avoid countdowns, speed rewards, automatic carousels and controls that demand attention while riding. Use direct verbs and rider observations. Replace promotional claims with named roads, surfaces, turnoffs and time estimates. Label demo content.

The artwork covers four Arizona environments. A single landscape cannot represent both an unpaved wash and a high forest road. Keep adjacent thumbnails visually distinct and make selected state legible without color. Check keyboard activation, focus after dialogs, motion preferences, 375px and wide layouts, contrast and long user titles.

## Integration boundary

The original uses Supabase email/password, Postgres and PostGIS, OpenStreetMap, Leaflet routing, Nominatim and Google Maps. I found no configured narrative LLM or image generation API in the original application. Ads and web metrics are ancillary. Keep the trial free of production writes, ad calls and tracking. Do not make the app depend on generative services.

Before live migration, compare the actual database with migration history in staging. Preserve UUIDs and old /routes/:id links. Convert geometry [longitude, latitude] into map coordinates exactly once. The old writer stores rounded kilometers and an interval, so preserve the source units when importing. Never reconstruct an exact road from only endpoints. Keep the original endpoint fields for compatibility and version any new ordered waypoint representation. Check photo storage and blob formats, deleted records, votes and completion totals against staging. Verify row-level policies with two separate authenticated users and a guest. Enforce ownership at the database, keep private data out of caches, and check current geocoder, tile and routing terms before public traffic.

## Release boundary

Local review first. Use disposable test data. Production authentication, email flows, migration rehearsal, moderation delivery, privacy review, real device location and direction handoff, service worker retirement, rollback and domain choice require separate verification before release. No changes to hosting or default branch during this review.
