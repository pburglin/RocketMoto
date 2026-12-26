import { Children, isValidElement, useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, Bike, ChevronDown, Compass, Fuel, MapPinned, NotebookPen, CalendarDays, ShieldCheck, ImageIcon, Search, WifiOff, X, ZoomIn } from 'lucide-react';
import { discover } from './faq/discover';
import { plan } from './faq/plan';
import { ride } from './faq/ride';
import '../styles/faq.css';

const icons = { find: Compass, setup: Bike, loops: MapPinned, stops: Fuel, offline: WifiOff, trips: CalendarDays, community: NotebookPen, safety: ShieldCheck };

const captions: Record<string, string> = {
  units: 'Distance units on the guest profile with miles selected.',
  explore: 'Explore filters with Wickenburg in the search field.',
  briefing: 'Ride distance and estimated riding time in the route briefing.',
  loops: 'A three-hour search from Peoria for paved rides with curves.',
  result: 'South Mountain Summit Road takes 19 minutes of the 1 hour 54 minute round trip.',
  stops: 'Two selected stops in route order, with leg and cumulative distances.',
  download: 'Choose which stops to include before downloading the offline package.',
  ride: 'Saved ride preview with GPS off and the track available offline.',
};

function readableText(node: ReactNode): string {
  return Children.toArray(node).map(child => isValidElement<{ children?: ReactNode }>(child)
    ? readableText(child.props.children) : String(child)).join(' ');
}

const topics = [...discover, ...plan, ...ride].map(topic => ({
  ...topic,
  icon: icons[topic.id as keyof typeof icons] ?? Compass,
  items: topic.items.map(item => ({
    ...item,
    text: [topic.title, item.question, readableText(item.answer), item.image && captions[item.image]].join(' ').toLowerCase(),
  })),
}));

function Example({ name }: { name: string }) {
  const [zoomed, setZoomed] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const src = '/faq/' + name + '.jpg';
  const caption = captions[name];
  return (
    <figure className="faq-example">
      <button ref={trigger} type="button" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()} aria-label={'Enlarge screenshot. ' + caption}>
        <img src={src} alt={caption} loading="lazy" decoding="async" />
        <span><ZoomIn size={16} aria-hidden /> Enlarge</span>
      </button>
      <figcaption>{caption}</figcaption>
      <dialog ref={dialog} onClose={() => { setZoomed(false); trigger.current?.focus({ preventScroll: true }); }} aria-label={caption} onClick={e => { if (e.target === e.currentTarget) dialog.current?.close(); }}>
        <div className="faq-photo-tools">
          <button type="button" onClick={() => setZoomed(!zoomed)}>{zoomed ? 'Fit to screen' : 'Zoom in'}</button>
          <button type="button" onClick={() => dialog.current?.close()}><X size={18} aria-hidden /> Close</button>
        </div>
        <div className="faq-photo-view" tabIndex={0} role="region" aria-label="Screenshot">
          <img src={src} alt={caption} loading="lazy" style={{ width: zoomed ? '175%' : '100%', maxWidth: 'none' }} />
        </div>
      </dialog>
    </figure>
  );
}

export function FAQ() {
  const [query, setQuery] = useState('');
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    // Direct help links can arrive before this lazy-loaded page has mounted.
    function reveal() {
      const target = document.getElementById(window.location.hash.slice(1));
      if (!target?.closest('.faq-groups')) return;
      if (target instanceof HTMLDetailsElement) target.open = true;
      target.scrollIntoView({ block: 'start', behavior: 'instant' });
    }
    reveal();
    window.addEventListener('hashchange', reveal);
    return () => window.removeEventListener('hashchange', reveal);
  }, []);
  const words = query.toLowerCase().trim().split(/\s+/);
  const visible = topics.map(topic => ({
    ...topic, items: topic.items.filter(item => words.every(word => item.text.includes(word))),
  })).filter(topic => topic.items.length);
  const total = visible.reduce((n, topic) => n + topic.items.length, 0);
  function clear() {
    setQuery('');
    search.current?.focus();
  }
  return (
    <div className="container section faq">
      <header id="faq-start">
        <h1 className="section-title">FAQ &amp; Safety</h1>
        <p>Find a route, plan your stops and take your ride offline.</p>
        <div className="faq-search">
          <Search size={20} aria-hidden />
          <input type="search" ref={search} aria-label="Search questions and answers" value={query}
            placeholder="Search fuel, GPX, offline maps…" onChange={event => setQuery(event.target.value)} />
          {query && <button type="button" aria-label="Clear search" onClick={clear}><X size={20} /></button>}
        </div>
        <div className="faq-status" role="status">{query.trim() && (total ? total + (total === 1 ? ' answer' : ' answers') : 'No matching answers. Try a shorter search.')}</div>
      </header>
      <aside className="faq-safety">
        <AlertTriangle size={20} aria-hidden />
        <p><strong>Pull over safely before using your phone.</strong> Check weather, closures and road surfaces before you leave. A line on a map doesn’t guarantee access.</p>
      </aside>
      <div className="faq-layout">
        <nav aria-label="FAQ topics">
          {visible.map(({ id, icon: Icon, title }) => (
            <a key={id} href={'#faq-' + id}><Icon size={18} aria-hidden />{title}</a>
          ))}
          {!total && <button type="button" className="btn btn-secondary" onClick={clear}>Show all topics</button>}
        </nav>
        <div className="faq-groups">
          {visible.map(({ id, title, items, icon: Icon }) => (
            <section key={id} aria-labelledby={'faq-' + id}>
              <h2 id={'faq-' + id} tabIndex={-1}><Icon size={22} aria-hidden />{title}</h2>
              {items.map(({ id: key, question, answer, image }) => (
                <details key={key} id={key}>
                  <summary><span>{question}</span><span className="faq-indicators">{image && <ImageIcon size={16} aria-label="Includes screenshot" />}<ChevronDown size={19} aria-hidden /></span></summary>
                  <div className="faq-body">
                    {answer}
                    {image && <Example name={image} />}
                  </div>
                </details>
              ))}
              <a className="faq-top" href="#faq-start">Back to topics ↑</a>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
