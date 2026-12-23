import { live } from '../lib/backend';
export function Terms() {
  return (
    <div className="container section" style={{ maxWidth: 880 }}>
      <div className="section-header">
        <h1 className="section-title">Terms of Service</h1>
      </div>

      <div className="panel" style={{ display: 'grid', gap: '1.25rem', lineHeight: 1.6 }}>
        <section>
          <h2 className="panel-title">1. Purpose</h2>
          <p style={{ margin: 0, color: 'var(--ink-muted)' }}>
            RocketMoto helps motorcyclists discover, map, and log scenic roads. By using this site, you accept these terms.
          </p>
        </section>

        <section>
          <h2 className="panel-title">2. Rider Conduct</h2>
          <ul style={{ margin: 0, paddingLeft: '1.25rem', color: 'var(--ink-muted)' }}>
            <li>Share accurate observations about surfaces, closures, and traffic.</li>
            <li>Respect traffic laws, land access rules, and private property.</li>
            <li>Keep comments and reports respectful and free of harassment or spam.</li>
            <li>Upload only photos and text you have permission to share.</li>
          </ul>
        </section>

        <section>
          <h2 className="panel-title">3. Safety and Responsibility</h2>
          <p style={{ margin: 0, color: 'var(--ink-muted)' }}>
            Motorcycle riding carries inherent risk. Routes are user-submitted, and desert or mountain conditions change rapidly after rain, snow, or construction. Riders remain solely responsible for verifying road legality, closures, weather, and riding within their skill level.
          </p>
        </section>

        <section>
          <h2 className="panel-title">4. Account and ride data</h2>
          <p style={{ margin: 0, color: 'var(--ink-muted)' }}>
            {live ? 'Supabase stores account and ride data. Public contributions, profile information, ride history and saved home coordinates may be visible to others. Sign out on shared devices.' : 'Demo mode keeps all app data strictly in memory for the current session (no localStorage).'} Map and photo providers receive requests when images load. Online address searches send your query to the geocoder. Road calculations send waypoints to OSRM (automatically when enabled in your profile, or on click), and opening Google Maps shares directions with Google.
          </p>
        </section>

        <section>
          <h2 className="panel-title">5. Disclaimer of Liability</h2>
          <p style={{ margin: 0, color: 'var(--ink-muted)' }}>
            The app and its route listings are provided &quot;as is&quot; without warranties of accuracy or completeness. RocketMoto is not responsible for accidents, injuries, vehicle damage, or route closures.
          </p>
        </section>

        <section>
          <h2 className="panel-title">6. Attribution &amp; Licenses</h2>
          <p style={{ margin: 0, color: 'var(--ink-muted)' }}>
            Interactive maps use Leaflet with OpenStreetMap and CARTO basemap tiles. Icons come from Lucide. Preserve existing license notices in this repository when redistributing.
          </p>
        </section>
      </div>
    </div>
  );
}
