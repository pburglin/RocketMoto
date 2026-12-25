import type { LatLng } from '../types.ts';

// RM-003. See the two-direction routing audit in docs/road-evidence.md.
export const reviewedRoutePins: Readonly<Record<string, {
  title: string;
  waypoints: readonly LatLng[];
  hash: string;
  indexes: readonly number[];
  notice: string;
}>> = {
  '7ff8e544-a103-467c-89b8-60b2852fe3ae': {
    title: "Wheeler Peak Scenic Drive",
    waypoints: [{"lat":39.00555,"lng":-114.2195},{"lat":39.0056,"lng":-114.2535},{"lat":39.00992,"lng":-114.30764}],
    hash: "04cdee50e4d7cbe62747294daeb5e96d74351c6c9a206aa010248196e913744f",
    indexes: [0,167,327,417,541],
    notice: "The saved middle waypoint is off track, so verify it before starting external navigation.",
  },
  '2dcf2f4a-b723-4857-b4fb-6ea021e5b18b': {
    title: "Silver State Highway",
    waypoints: [{"lat":37.5314,"lng":-115.23524},{"lat":38.4235,"lng":-115.0258},{"lat":38.94296,"lng":-115.05961}],
    hash: "9cf13351f4c50cb96d42eeec445de75d3a7903c3fc3dcfa0cab65da55a45035e",
    indexes: [0,594,1008,1193,1373],
    notice: "The middle pin is off the saved track and SR 318. Check the connecting roads and northern destination before riding toward Ely.",
  },
  '1ea529c1-61ca-4100-bcd1-45929ca2d16b': {
    title: "Klamath River Highway (CA-96)",
    waypoints: [{"lat":41.7918,"lng":-123.3806},{"lat":41.8397,"lng":-123.0258},{"lat":41.8427,"lng":-122.5878}],
    hash: "5c9d5871fc85e08cc5259a1d955fb18b55151eed9d89a8baf270ff0395a27904",
    indexes: [0,1008,2283,2944,3855],
    notice: "The eastern endpoint pin is off the saved track. The calculated path also uses a pin on Johnny O’Neil Road. Check the intended CA 96 approach and finish.",
  },
  '35f1a7eb-d977-4d15-967c-0baf0decaf92': {
    title: "Valley of Fire Scenic Drive (Mouse's Tank Rd)",
    waypoints: [{"lat":36.4293,"lng":-114.5137},{"lat":36.4628,"lng":-114.5256},{"lat":36.4892,"lng":-114.5313}],
    hash: "0d031fee9a2253eed482c2ce4810e02d928c552e444fcd58a808ac313a099025",
    indexes: [0,57,160,224,311],
    notice: "The middle pin misses the saved track on White Domes Road. Confirm the intended stop before navigating.",
  },
  '3919db83-9be6-4f19-811b-76c55d828c0b': {
    title: "Glencoe & Glen Etive (A82)",
    waypoints: [{"lat":56.5131,"lng":-4.7731},{"lat":56.666,"lng":-4.9225},{"lat":56.6808,"lng":-5.1342}],
    hash: "df7095074211a0593a74621128048b0793c7d4e4b8c9b80be8d029da604bed62",
    indexes: [0,251,393,560,709],
    notice: "The middle pin is off the saved track. Verify the intended Glen Etive turn before using directions.",
  },
  'bab2fb09-7c9b-42d0-b4b1-1e0cfb012850': {
    title: "El Kelaa M'Gouna Valley of Roses",
    waypoints: [{"lat":31.0628,"lng":-6.5572},{"lat":31.245,"lng":-6.135},{"lat":31.37,"lng":-5.9896}],
    hash: "97394bcaaf66d47d153551d05a229f739c0c240091f5803993c2bc89867932bc",
    indexes: [0,158,521,1075,1777],
    notice: "The middle pin is off the stored Valley of Roses track. Verify the intended stop and road access before riding.",
  },
  'a707e261-d698-4249-be4f-fb27e42408c9': {
    title: "Lamoille Canyon Scenic Byway",
    waypoints: [{"lat":40.83251,"lng":-115.76296},{"lat":40.665,"lng":-115.424},{"lat":40.60822,"lng":-115.37394}],
    hash: "ec7dfdb09755ce684b4a1f701d21803e0096a88684648624c473f9a809100111",
    indexes: [0,683,879],
    notice: "The middle pin misses Lamoille Canyon Road. The saved track also includes the SR 227 approach from Elko. Verify canyon access and the intended stop.",
  },
};
