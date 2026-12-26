import { Link } from 'react-router-dom';
import type { FAQTopic } from './types';

export const plan: FAQTopic[] = [
  {
    id: 'loops',
    title: 'Plan a round trip',
    items: [
      {
        id: 'plan-peoria-loop',
        question: 'When should I use “Suggest up to 3 loops”?',
        image: 'loops',
        answer: <>
          <p>Use this when you have a time limit and want to get back to where you started. The planner connects a nearby ride to your starting point in both directions. You may travel some roads twice.</p>
          <p>Try this example for a morning ride from Peoria, Arizona.</p>
          <ol>
            <li>Open a route from <Link to="/search">Explore</Link> and find <strong>Plan, Fuel &amp; Offline Ride</strong>. Choose <strong>Plan my ride</strong>.</li>
            <li>Set <strong>Start location</strong> to <strong>Peoria, AZ</strong> and <strong>Time budget</strong> to <strong>3 hours</strong>.</li>
            <li>Choose <strong>Paved only</strong> under <strong>Terrain</strong> and <strong>Curves</strong> under <strong>Road preference</strong>.</li>
            <li>Tap <strong>Suggest up to 3 loops</strong>.</li>
          </ol>
        </>,
      },
      {
        id: 'loop-route-matches',
        question: 'Why did I get a different route from the one I opened?',
        answer: <>
          <p>The planner looks for up to three matches in the nearby catalog. The route you opened may be one of them. Check the route name on each result. Choose <strong>Regenerate</strong> for other matches when available. If nothing fits, increase the time budget or change the start location. To keep the route you opened and choose individual stops, use <strong>Fuel, stops &amp; weather</strong> instead.</p>
          <p><strong>Terrain</strong> filters the catalog ride by surface. Check the connecting roads separately. <strong>Road preference</strong> ranks matches, so a ride without the <strong>Curves</strong> tag can still appear.</p>
        </>,
      },
      {
        id: 'loop-time-and-distance',
        question: 'Does the total include getting home and taking breaks?',
        image: 'result',
        answer: <>
          <p><strong>Total time</strong> and <strong>Total dist</strong> include the ride to the route, the route itself and the return to your start. Allow extra time for fuel, meals and breaks.</p>
          <p>Compare <strong>Out</strong>, <strong>Ride</strong> and <strong>Back</strong>. In the example below, just 19 minutes are on the featured ride. The other 95 minutes are on connecting roads. If either is a straight-line estimate, check the actual roads before leaving. The trip may take longer.</p>
        </>,
      },
      {
        id: 'save-loop-and-export',
        question: 'How do I keep a loop or download its GPX track?',
        answer: <>
          <p>Tap <strong>Save plan</strong> to keep a summary under <strong>Saved loop plans</strong> in this browser. Download the track separately with <strong>Ready GPX</strong>.</p>
          <p>If you see <strong>GPX blocked</strong>, read the reason below the button. A straight-line connector or missing route track can prevent export. Check road access and closures even when the file is ready.</p>
        </>,
      },
    ],
  },
  {
    id: 'stops',
    title: 'Fuel & stops',
    items: [
      {
        id: 'ride-weather',
        question: 'How do I check the weather along my route?',
        answer: <p>Under <strong>Fuel, stops &amp; weather</strong>, find <strong>Weather along ride</strong>. Set <strong>Departure</strong> and tap <strong>Load forecast along ride</strong>. Check the estimated arrival times and the forecast timestamp. Refresh after changing direction or departure time. Missing forecasts leave a gap in coverage.</p>,
      },
      {
        id: 'reverse-before-planning',
        question: 'How do I plan stops from the other end of the route?',
        answer: <>
          <p>Open the route you want to ride. Tap <strong>Reverse direction</strong> and check the new start before opening <strong>Fuel, stops &amp; weather</strong>.</p>
          <p>Routes marked one-way stay in their original direction, even if you previously saved a reversal. Open the route online before riding. If a one-way restriction conflicts with your download, update the package to restore Ride Mode and GPX export. A disconnected browser cannot learn about new restrictions. On other routes, review stop order, fuel gaps and posted restrictions before riding in reverse.</p>
        </>,
      },
      {
        id: 'fuel-range-and-reserve',
        question: 'Which tank range does the fuel plan use?',
        answer: <>
          <p>The planner uses your active bike’s full-tank range. Enter a full-tank distance in <strong>Override range</strong> to use a different value or plan without a bike. Clear the field to use your bike again.</p>
          <p>The planner keeps 20% in reserve. For example, a full range of 150 mi leaves 120 mi usable. Start full and confirm stations are open. A suggested station is only included in the trip once you add it to <strong>Your stops</strong>.</p>
        </>,
      },
      {
        id: 'select-map-stops',
        question: 'How do I add a fuel station or rest stop from the map?',
        image: 'stops',
        answer: <>
          <ol>
            <li>Under <strong>Optional corridor layers</strong>, choose any of <strong>Fuel</strong>, <strong>Rest</strong>, <strong>Services</strong> or <strong>Viewpoints</strong>.</li>
            <li>Tap <strong>Load selected stops</strong>, then <strong>Show corridor map</strong> if the map is closed.</li>
            <li>Tap a marker, check how far it is off the route and choose <strong>Add to trip</strong>.</li>
          </ol>
          <p>Turn on <strong>Your stops only</strong> to check your choices. Turn it off to see other options again.</p>
        </>,
      },
      {
        id: 'edit-stop-distances',
        question: 'How do I change a stop and check the new distance?',
        answer: <>
          <p>In <strong>Your stops</strong>, tap the <strong>×</strong> beside a stop to remove it. Choose a replacement from the map or <strong>Add corridor stops</strong>. Use <strong>Collapse</strong> to shorten either list.</p>
          <p><strong>Leg</strong> measures from the previous stop or start. <strong>Total</strong> adds up the distance from the start through that row. Detours use straight-line estimates out and back, so road distances can be longer.</p>
        </>,
      },
      {
        id: 'saved-stop-settings',
        question: 'Will my stop choices be there next time?',
        answer: <>
          <p>Direction, layers, stop choices and any range override save automatically for this route in this browser. Reopen it in the same browser profile and check the override if you changed bikes.</p>
          <p>If storage is unavailable, changes last only for this session.</p>
        </>,
      },
      {
        id: 'open-stops-in-google-maps',
        question: 'How do I take my stops into Google Maps?',
        answer: <>
          <p>Check <strong>Your stops</strong> first. Add any recommended fuel stops you want to visit. Suggestions left off the list won’t go to Google Maps.</p>
          <p>Open the first Google Maps link below the itinerary. Longer rides have several links. Each ends where the next begins. Pull over safely before opening the next link.</p>
          <p>For a reference map with numbered stops, use <strong>Download KML</strong> and import it into Google My Maps.</p>
          <p>Google Maps may choose different roads between stops. Check its directions against the track before riding.</p>
        </>,
      },
    ],
  },
];
