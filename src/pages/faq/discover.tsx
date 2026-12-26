import { Link } from 'react-router-dom';
import type { FAQTopic } from './types';

export const discover: FAQTopic[] = [
  {
    id: 'find',
    title: 'Find a ride',
    items: [
      {
        id: 'search-rides',
        question: 'How do I find a ride that fits my plans?',
        image: 'explore',
        answer: (
          <>
            <ol>
              <li>Open <Link to="/search"><strong>Explore</strong></Link> and enter a route name or region in <strong>Keyword</strong>.</li>
              <li>Choose a <strong>Surface</strong> and set <strong>Max route length</strong> to limit the ride itself.</li>
              <li>Under <strong>Sort by</strong>, choose <strong>Route length (shortest first)</strong> to see shorter rides first.</li>
            </ol>
            <p>Too few matches? Select <strong>Clear filters</strong> and try one filter at a time.</p>
          </>
        ),
      },
      {
        id: 'set-search-origin',
        question: 'How do I find rides near me or another town?',
        answer: (
          <>
            <p>In <Link to="/search"><strong>Explore</strong></Link>, select <strong>Near me</strong> and allow location access. You can also enter a city or ZIP code and select <strong>Apply origin</strong>.</p>
            <p>Set <strong>Max distance from you</strong> to limit how far route starts can be from that location.</p>
          </>
        ),
      },
      {
        id: 'compare-map-and-list',
        question: 'When should I use the map or the list?',
        answer: (
          <>
            <p>Use <strong>List</strong> to compare ride details. Choose <strong>Map</strong> to see where rides are, or <strong>Split</strong> to see both.</p>
            <p>To focus on another area, move or zoom the map and select <strong>Search this area</strong>.</p>
          </>
        ),
      },
      {
        id: 'route-tag-meanings',
        question: 'What do the route tags mean?',
        answer: (
          <>
            <ul>
              <li><strong>Scenic</strong> highlights views such as canyons or desert overlooks.</li>
              <li><strong>Curves</strong> means tight turns or long, sweeping bends.</li>
              <li><strong>Mountain</strong> means sustained climbs and potentially cooler temperatures up high.</li>
              <li><strong>Desert</strong> means open terrain with heat exposure.</li>
              <li><strong>Forest</strong> means wooded roads with shade and possible wildlife.</li>
              <li><strong>Street</strong> describes paved roads for street motorcycles.</li>
              <li><strong>Dirt</strong> describes unpaved roads or washes for dual-sport or adventure bikes.</li>
              <li><strong>Touring</strong> marks longer stretches between destinations.</li>
              <li><strong>Coastal</strong> highlights rides along the coast.</li>
              <li><strong>Water</strong> marks nearby lakes, reservoirs or seasonal creek crossings.</li>
            </ul>
            <p>Check current conditions before you ride. Never enter a flooded crossing.</p>
          </>
        ),
      },
      {
        id: 'read-ride-briefing',
        question: 'What should I check in a ride briefing?',
        image: 'briefing',
        answer: (
          <>
            <p>Open a ride and find <strong>Ride briefing</strong>. Check the distance and estimated time, then look for <strong>Surface</strong> and <strong>Difficulty</strong>.</p>
            <p>When available, the elevation chart shows climbs and descents. Technical sections flag features such as tight turns. Check the direction and the distance from your start. Elevation estimates can differ from road height at bridges and tunnels.</p>
            <p>Missing details mean the conditions are unknown. Don’t assume the road is paved or easy. Check local road closures and weather before leaving.</p>
          </>
        ),
      },
      {
        id: 'distance-to-start',
        question: 'Does the ride distance include getting to the start?',
        answer: (
          <>
            <p>No. With an origin set, <strong>Travel to start</strong> shows the straight-line distance to the first point. The time shown there is a rough estimate.</p>
            <p>Choose <strong>Directions to start point</strong> to check the road trip separately. Allow extra time for the return home.</p>
          </>
        ),
      },
    ],
  },
  {
    id: 'setup',
    title: 'Bike & preferences',
    items: [
      {
        id: 'edit-rider-profile',
        question: 'How do I change the motorcycle shown on my profile?',
        answer: (
          <>
            <p>Sign in, open <Link to="/profile"><strong>Profile</strong></Link> and select <strong>Edit profile</strong>. Update <strong>Motorcycle</strong> and select <strong>Save</strong>.</p>
            <p>If you also change your home base, use a nearby city. Saved coordinates may be public.</p>
          </>
        ),
      },
      {
        id: 'add-garage-bike',
        question: 'How do I add a bike for ride planning?',
        answer: (
          <>
            <ol>
              <li>Sign in and open <Link to="/profile"><strong>Profile</strong></Link>. Under <strong>Motorcycle garage</strong>, select <strong>Add bike</strong>.</li>
              <li>Enter a <strong>Motorcycle name</strong> and your usual <strong>Fuel / battery range</strong> in the units shown.</li>
              <li>Choose your skill level and preferred terrain, then select <strong>Add to garage</strong>.</li>
            </ol>
            <p>Leave a reserve when planning fuel or charging stops. Actual range varies with terrain and riding conditions.</p>
          </>
        ),
      },
      {
        id: 'switch-active-bike',
        question: 'How do I choose which bike to plan with?',
        answer: (
          <>
            <p>In <Link to="/profile"><strong>Profile</strong></Link>, find the bike under <strong>Motorcycle garage</strong> and select <strong>Set active</strong>. For a new bike, check <strong>Set as active bike</strong> before saving.</p>
            <p>Home and the ride planner use that bike to assess route fit. You can browse rides without adding a bike.</p>
          </>
        ),
      },
      {
        id: 'change-distance-units',
        image: 'units',
        question: 'How do I switch between miles and kilometers?',
        answer: (
          <>
            <p>Open <Link to="/profile"><strong>Profile</strong></Link>. Under <strong>Distance units</strong>, choose <strong>Miles (mi)</strong> or <strong>Kilometers (km)</strong>.</p>
            <p>The regional default is miles in the US and kilometers elsewhere. Guests save this choice on the current device. Signed-in riders save it to their account.</p>
          </>
        ),
      },
    ],
  },
];
