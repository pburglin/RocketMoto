import { live } from '../lib/backend';
import { Link } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';

const TAG_GLOSSARY = [
  { name: 'Scenic', desc: 'Open desert, canyon, or rim vistas worth stopping at pullouts for.' },
  { name: 'Curves', desc: 'Tight switchbacks or linked sweepers suited to spirited, smooth cornering.' },
  { name: 'Mountain', desc: 'Sustained elevation gain with sharper temperature drops near the summit.' },
  { name: 'Desert', desc: 'Sonoran basin roads with cactus benches, heat exposure, and wide sightlines.' },
  { name: 'Forest', desc: 'High-country ponderosa pine corridors, cooler shade, and possible wildlife.' },
  { name: 'Street', desc: 'Paved routes suitable for naked, sport, cruiser, and standard motorcycles.' },
  { name: 'Dirt', desc: 'Unpaved forest roads or desert washes meant for dual-sport and ADV bikes.' },
  { name: 'Touring', desc: 'Longer connectors best enjoyed with luggage and steady highway pacing.' },
  { name: 'Water', desc: 'Lakes, reservoirs, or seasonal creek crossings along the corridor.' },
];

export function FAQ() {
  return (
    <div className="container section" style={{ maxWidth: 880 }}>
      <div className="section-header">
        <h1 className="section-title">FAQ &amp; Safety</h1>
      </div>

      <div className="notice notice-warn" style={{ marginBottom: '2rem', display: 'flex', gap: '0.75rem', alignItems: 'flex-start' }}>
        <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2, color: 'var(--accent)' }} aria-hidden="true" />
        <div>
          <strong style={{ color: 'var(--ink)', display: 'block', marginBottom: '0.2rem' }}>
            Ride first, navigate second
          </strong>
          <span>
            Never operate your phone while moving. Pull off safely to check maps or adjust audio. Map lines may only connect endpoints. Verify closures, weather and surface conditions before departing.
          </span>
        </div>
      </div>

      <div style={{ display: 'grid', gap: '1.5rem' }}>
        <section className="panel" style={{ display: 'grid', gap: '0.5rem' }}>
          <h2 className="panel-title" style={{ marginBottom: 0 }}>How do I find stages near me?</h2>
          <p style={{ margin: 0, color: 'var(--ink-muted)' }}>
            Use the Near me button to read your browser GPS location, or type an Arizona city, ZIP code (such as 85331, 86301, or 85701), or a lat,lng pair into the origin field. Distances sort straight-line to each stage start point.
          </p>
        </section>

        <section className="panel" style={{ display: 'grid', gap: '0.75rem' }}>
          <h2 className="panel-title" style={{ marginBottom: 0 }}>What do the stage tags mean?</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.65rem' }}>
            {TAG_GLOSSARY.map((item) => (
              <div key={item.name} style={{ borderLeft: '2px solid var(--course)', paddingLeft: '0.65rem' }}>
                <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>{item.name}</div>
                <div style={{ fontSize: '0.84rem', color: 'var(--ink-muted)' }}>{item.desc}</div>
              </div>
            ))}
          </div>
        </section>

        <section className="panel" style={{ display: 'grid', gap: '0.5rem' }}>
          <h2 className="panel-title" style={{ marginBottom: 0 }}>How do Google Maps directions work?</h2>
          <p style={{ margin: 0, color: 'var(--ink-muted)' }}>
            Each stage briefing includes two links: one opens the stage waypoints in Google Maps as a multi-stop route, and the other routes from your active origin directly to the start point. Always confirm the path Google proposes before leaving—avoid unpaved detours on street tires.
          </p>
        </section>

        <section className="panel" style={{ display: 'grid', gap: '0.5rem' }}>
          <h2 className="panel-title" style={{ marginBottom: 0 }}>Where is my data stored?</h2>
          <p style={{ margin: 0, color: 'var(--ink-muted)' }}>
            {live?'RocketMoto uses Supabase for accounts and ride data. Routes, comments, photos and ride completions can be public. Keep sensitive information out of your profile and ride details.':'RocketMoto v2 runs completely in your browser with no external keys or database connection required. New routes, edits, comments, photos, favorites, completions, votes, reports, and rider preferences persist in localStorage. Switch demo riders from the top bar to test author-only editing, or reset demo data anytime from your profile menu.'}
          </p>
        </section>

        <section className="panel" style={{ display: 'grid', gap: '0.5rem' }}>
          <h2 className="panel-title" style={{ marginBottom: 0 }}>Can I add or edit my own stages?</h2>
          <p style={{ margin: 0, color: 'var(--ink-muted)' }}>
            Yes. Open <Link to="/routes/new" style={{ color: 'var(--course)', textDecoration: 'underline' }}>Add route</Link>, click points directly on the interactive map or enter Arizona cities to seed start and end coordinates, preview straight-line distance and estimated time, and save. Only the creator can edit the stage. Linked contributions can prevent deletion.
          </p>
        </section>

        <section className="panel" style={{ display: 'grid', gap: '0.5rem' }}>
          <h2 className="panel-title" style={{ marginBottom: 0 }}>How do I report inaccurate or unsafe routes?</h2>
          <p style={{ margin: 0, color: 'var(--ink-muted)' }}>
            On any stage detail page, open the Report issue section, pick a reason (closure, surface hazard, inaccurate waypoints, or safety), and submit details. {live?'Reports are saved for review. For emergencies, contact local emergency services.':'In demo mode reports stay on this device.'}
          </p>
        </section>

        <section className="panel" style={{ display: 'grid', gap: '0.5rem' }}>
          <h2 className="panel-title" style={{ marginBottom: 0 }}>Privacy and terms</h2>
          <p style={{ margin: 0, color: 'var(--ink-muted)' }}>
            Avoid placing personal details in route titles, descriptions, comments, or photo captions. Review our <Link to="/terms" style={{ color: 'var(--course)', textDecoration: 'underline' }}>Terms of service</Link> before sharing routes publicly.
          </p>
        </section>
      </div>
    </div>
  );
}
