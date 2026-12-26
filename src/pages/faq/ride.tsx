import { Link } from 'react-router-dom';
import type { FAQTopic } from './types';

export const ride: FAQTopic[] = [
  {
    id: 'offline',
    title: 'Navigation & offline riding',
    items: [
      {
        id: 'directions-to-start',
        question: 'How do I get to the start of a ride?',
        answer: <>
          <p>Open the route and check which end you want to start from. Choose <strong>Directions to start point</strong> to open Google Maps from your current origin.</p>
          <p>While parked, check the proposed roads for closures and unpaved detours. Check the weather before leaving.</p>
        </>,
      },
      {
        id: 'gpx-or-google-maps',
        question: 'Should I use Google Maps or download the GPX?',
        answer: <>
          <p>Choose <strong>Open route in Google Maps</strong> for directions between stops. If the ride has several legs, open them in order. Google may choose different roads.</p>
          <p>Choose <strong>Download GPX track</strong> to follow the saved line in a compatible navigation app. Some lines simply connect points. Compare the track with local maps and check the surface before riding.</p>
        </>,
      },
      {
        id: 'save-offline-ride',
        question: 'How do I save a ride before I lose service?',
        image: 'download',
        answer: <>
          <ol>
            <li>While online, open the route on your phone. On iPhone, use a regular Safari tab and avoid Private Browsing.</li>
            <li>Open <strong>Offline &amp; Ride Mode</strong> and choose <strong>Stops to save</strong>.</li>
            <li>Tap <strong>Download offline package</strong>. Wait for confirmation that this ride is saved and the offline page is ready. Tap <strong>Check saved ride</strong>.</li>
          </ol>
          <p>The package includes the track, GPX, chosen stops and available dated notices. Ride Mode shows a simplified map. Download street maps separately.</p>
        </>,
      },
      {
        id: 'offline-street-maps',
        question: 'How do I save street maps in Google Maps?',
        answer: <>
          <ol>
            <li>Under <strong>Offline &amp; Ride Mode</strong>, tap <strong>Open area in Google Maps</strong>.</li>
            <li>Tap your profile picture, then <strong>Offline maps</strong> and <strong>Select your own map</strong>.</li>
            <li>Cover the whole ride, including the approach and return. Tap <strong>Download</strong>.</li>
          </ol>
          <p>Coverage varies by area. Live traffic is unavailable offline. See <a href="https://support.google.com/maps/answer/6291838" target="_blank" rel="noopener noreferrer">Google Maps help</a>.</p>
        </>,
      },
      {
        id: 'test-offline-ride',
        question: 'How do I test my download in Safari?',
        answer: <>
          <ol>
            <li>While parked, bookmark the page opened by <strong>Check saved ride</strong>.</li>
            <li>Turn on airplane mode, switch off Wi-Fi and keep location enabled.</li>
            <li>Reopen the bookmark in the same regular Safari profile. Check the route and stops in Ride Mode.</li>
          </ol>
          <p>Restore cellular service and Wi-Fi after testing. Browser storage can be cleared. If the ride is missing, reconnect and download it again. Use <strong>Export GPX</strong> to keep a separate backup.</p>
        </>,
      },
      {
        id: 'ride-mode-gps',
        question: 'What if GPS is off, weak or shows me off course?',
        image: 'ride',
        answer: <>
          <p>Pull over safely before touching your phone. In offline Ride Mode, tap <strong>Start GPS</strong> and allow location access. On the route page, use <strong>Start / Retry GPS</strong> in Ride Mode.</p>
          <p>If the signal is weak, wait for a fresh position with a clear view of the sky. Ignore distance and direction cues until accuracy improves.</p>
          <p><strong>OFF COURSE</strong> means you’re away from the saved line. Check road signs and your street map for a safe, legal way back. Never follow a pointer across terrain.</p>
        </>,
      },
      {
        id: 'manage-offline',
        question: 'How do I update a download or free up storage?',
        answer: <p>After changing stops or reversing a ride, open <strong>Offline &amp; Ride Mode</strong> while online. Verify the direction and stop selection, then tap <strong>Update offline package</strong>. Open your profile menu in the top right and choose <a href="/offline.html#downloads">Offline content</a> to see storage use, open Ride Mode, export GPX or delete downloads. Removing a package affects only this browser. Manage Google Maps downloads separately in Google Maps.</p>,
      },
    ],
  },
  {
    id: 'trips',
    title: 'Lists & multi-day trips',
    items: [
      {
        id: 'favorites-or-my-list',
        question: 'What’s the difference between Favorites and My list?',
        answer: <>
          <p>Tap <strong>Save</strong> on a route to bookmark it in <Link to="/favorites"><strong>Favorites</strong></Link>.</p>
          <p>Tap <strong>Add to My list</strong> to plan upcoming rides. In <Link to="/my-list"><strong>My list</strong></Link>, you can reorder rides, add private notes or open <strong>Trip planner</strong> for a multi-day trip.</p>
        </>,
      },
      {
        id: 'multi-day',
        question: 'How do I turn saved rides into a multi-day trip?',
        answer: <ol>
          <li>Open <Link to="/my-list">My list</Link> and select <strong>Trip planner</strong>. Enter a name and choose <strong>From My list</strong> to use your queue, or <strong>New trip</strong> to start empty.</li>
          <li>Choose <strong>Add day</strong> and use <strong>Add ride</strong> to place routes on each day. Reorder the rides and add fuel, lodging or meetup stops.</li>
          <li>Check travel between rides, fuel gaps and direction warnings. Choose <strong>Save trip</strong> before exporting a GPX.</li>
        </ol>,
      },
      {
        id: 'qr-share',
        question: 'Can I share a trip without sharing my private notes?',
        answer: <p>In the trip planner, leave the private notes box unchecked. Choose a <strong>Link expiration</strong> and select <strong>Create share link &amp; QR</strong> when available. Anyone with the link can view the shared information. Choose <strong>Revoke</strong> to disable the link. Copies people already saved may remain.</p>,
      },
    ],
  },
  {
    id: 'community',
    title: 'After the ride',
    items: [
      {
        id: 'log-ride-check-in',
        question: 'How do I log a ride and add private notes?',
        answer: <>
          <ol>
            <li>Sign in, open the route and tap <strong>Mark completed</strong>.</li>
            <li>Open <Link to="/profile"><strong>Profile</strong></Link> and find the ride in your Riding Passport personal log.</li>
            <li>Tap <strong>Add check-in</strong>, enter your notes and tap <strong>Save private check-in</strong>.</li>
          </ol>
          <p>Use <strong>Edit check-in</strong> to update your notes. Sending a copy of feedback for moderation is optional.</p>
        </>,
      },
      {
        id: 'completions-and-leaderboards',
        question: 'Can other riders see my completions?',
        answer: <>
          <p>Completions can be public and count toward contributor rankings. Your private check-in stays out of the rankings.</p>
          <p>Open <Link to="/leaderboards"><strong>Leaderboards</strong></Link> to see <strong>Top routes by score</strong> and <strong>Top contributors</strong>.</p>
        </>,
      },
      {
        id: 'create-edit-route',
        question: 'How do I add a route or edit one I shared?',
        answer: <>
          <ol>
            <li>Sign in and open <Link to="/routes/new"><strong>Add route</strong></Link>. Place points on the map or enter start and end cities.</li>
            <li>Check the path, distance and estimated time. Straight-line distances can underestimate the ride.</li>
            <li>Fill in the route details and tap <strong>Save route</strong>.</li>
          </ol>
          <p>First contributions may need review. Check <Link to="/submissions"><strong>My submissions</strong></Link> for status and reviewer notes.</p>
          <p>If you created the route, open it, tap <strong>Edit</strong> and choose <strong>Save changes</strong>. Linked contributions can prevent deletion.</p>
        </>,
      },
      {
        id: 'import-gpx',
        question: 'Can I create a route from a GPX file?',
        answer: <p>In <Link to="/routes/new">Add route</Link>, choose <strong>Import GPX track</strong> and select a GPX file up to 5 MB. Check the preserved line against the map and review any deviations. Remove private locations from the file before uploading it.</p>,
      },
    ],
  },
  {
    id: 'safety',
    title: 'Safety & privacy',
    items: [
      {
        id: 'before-departure',
        question: 'What should I double-check before I leave?',
        answer: <p>Check current closures, weather and public access with the road or land manager. Confirm the surface suits your bike, each fuel stop is open and the route works in your chosen direction. Test the offline download and keep a backup. If signs or a gate conflict with the app, follow local restrictions.</p>,
      },
      {
        id: 'report-route-issue',
        question: 'How do I report a closure, hazard or wrong waypoint?',
        answer: <>
          <p>For emergencies, contact local emergency services. Wait until you’re safely stopped to file a report.</p>
          <ol>
            <li>Sign in and tap <strong>Report</strong> under <strong>Report issue</strong> on the route page.</li>
            <li>Choose a <strong>Reason</strong>. In <strong>Details</strong>, describe what you saw, where and when.</li>
            <li>Tap <strong>Submit report</strong> to send it for review. In demo mode, <strong>Save report</strong> keeps it in memory only.</li>
          </ol>
        </>,
      },
      {
        id: 'ride-data-privacy',
        question: 'Where does RocketMoto keep my data?',
        answer: <>
          <p>The live app stores accounts and ride data in Supabase. Routes, comments, photos and completions can be public. Keep personal details out of profiles, route titles, descriptions, comments and photo captions.</p>
          <p>Demo route edits reset on refresh. Switch riders in the top bar to try author-only editing. Offline packages are stored separately in the browser.</p>
          <p>Read the <Link to="/terms"><strong>Terms of service</strong></Link> before sharing a ride.</p>
        </>,
      },
    ],
  },
];
