import { alabamaBends } from '../data/alabamaBends.ts';
import { arkansasBends } from '../data/arkansasBends.ts';
import { ignBends } from '../data/ignBends.ts';
import { formatDistance } from './geo.ts';
import { encodePolyline5 } from './polyline.ts';
import { isValidLatLng, sanitizeHttpsUrl, type TechnicalSection } from './routeConfidence.ts';
import type { DistanceUnit, LatLng } from '../types.ts';

export const TECHNICAL_SOURCE_URL =
  'https://services6.arcgis.com/clPWQMwZfdWn4MQZ/ArcGIS/rest/services/ADOT_2025_Highway_Performance_Monitoring_System_%28HPMS%29_Roadway_Data/FeatureServer/17';

export const TECHNICAL_ALL_ROADS_SOURCE_URL =
  'https://services6.arcgis.com/clPWQMwZfdWn4MQZ/arcgis/rest/services/ADOT_2025_All_Roads_Network/FeatureServer/6';

export const TECHNICAL_NDOT_SOURCE_URL =
  'https://gis.dot.nv.gov/arcgis/rest/services/ArcGISOnline/ALRS_Download/FeatureServer/1';

export const TECHNICAL_UDOT_SOURCE_URL =
  'https://services.arcgis.com/pA2nEVnB6tquxgOW/arcgis/rest/services/UDOT_Routes_ALRS/FeatureServer/0';

const SHA256_HEX_RE = /^[0-9a-f]{64}$/;

export interface TechnicalFallbackSection {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly startKm: number;
  readonly endKm: number;
}

export interface TechnicalFallbackEntry {
  readonly hash: string;
  readonly reviewedDistanceKm?: number;
  readonly sourceUrl: string;
  readonly sections: readonly TechnicalFallbackSection[];
}

export type TechnicalFallbackMap = Readonly<Record<string, TechnicalFallbackEntry>>;

export interface ResolvedTechnicalFallback {
  readonly sourceUrl: string;
  readonly sections: readonly TechnicalFallbackSection[];
}

export const TECHNICAL_FALLBACK_DATA: TechnicalFallbackMap = {
  // FHWA comparison in docs/catalog/research/indiana-state.md
  'cd4fbefc-a33f-48dd-bf2a-ee47a3899f3d': {
    hash: '297b2ad9b9991274fb2d37aeb79c75520a37b6869486c00a295a8540fbfecd80',
    reviewedDistanceKm: 58.9,
    sourceUrl: 'https://services.arcgis.com/xOi1kZaI0eWDREZv/ArcGIS/rest/services/HPMS_National_2024_FullJoin_FHWA/FeatureServer/0',
    sections: [{
      id: 'in-sugar-bend-1',
      label: 'SR 234 paired bends',
      description: 'Two heading changes of about 78° each.',
      startKm: 33.55,
      endKm: 34.14,
    }, {
      id: 'in-sugar-bend-2',
      label: 'Sugar Creek approach bend',
      description: 'Heading changes by about 77°.',
      startKm: 44.89,
      endKm: 45.22,
    }],
  },
  '874de169-038e-4441-9913-3c8695112ea4': {
    hash: '3d68f53fc5e21efe0dfdd7c55527306b88d93c02b346291c3b83cb2b4b679908',
    reviewedDistanceKm: 60.78,
    sourceUrl: 'https://services.arcgis.com/xOi1kZaI0eWDREZv/ArcGIS/rest/services/HPMS_National_2024_FullJoin_FHWA/FeatureServer/0',
    sections: [{
      id: 'in-bass-bend-1',
      label: 'SR 10 bend west of Argos',
      description: 'Heading changes by about 77°.',
      startKm: 18.34,
      endKm: 18.58,
    }],
  },
  '0217e489-bcb6-440b-927f-5b37f4fe1edf': {
    hash: '773d78bc93f5f6b1e41311c268d471d866fef9d05c498809c6d0de6a21b60296',
    reviewedDistanceKm: 56.83,
    sourceUrl: 'https://services.arcgis.com/xOi1kZaI0eWDREZv/ArcGIS/rest/services/HPMS_National_2024_FullJoin_FHWA/FeatureServer/0',
    sections: [{
      id: 'in-monroe-bend-1',
      label: 'SR 58 bend',
      description: 'Heading changes by about 75°.',
      startKm: 37.88,
      endKm: 38.11,
    }],
  },
  '12e35be0-9afa-4d8d-b7ac-0cd8444747a8': {
    hash: '070c957f8f0a4abfff32caafadbf4def0c4b4cc45a78666ebb062bb7519bd26c',
    reviewedDistanceKm: 23.44,
    sourceUrl: 'https://services.arcgis.com/xOi1kZaI0eWDREZv/ArcGIS/rest/services/HPMS_National_2024_FullJoin_FHWA/FeatureServer/0',
    sections: [{
      id: 'in-brown-bend-1',
      label: 'Salt Creek Road bend',
      description: 'Heading changes by about 67°.',
      startKm: 5.41,
      endKm: 5.71,
    }],
  },
  '0e320ab0-5a55-4582-a86c-0cd588a42249': {
    hash: '116fabbe535fd3ea50f3b7e1deac323c9f5334a1a07134f7e096d7e3ac4bee66',
    reviewedDistanceKm: 29.52,
    sourceUrl: 'https://services.arcgis.com/xOi1kZaI0eWDREZv/ArcGIS/rest/services/HPMS_National_2024_FullJoin_FHWA/FeatureServer/0',
    sections: [{
      id: 'in-nineveh-bend-1',
      label: 'Nineveh Road bend',
      description: 'Heading changes by about 77°.',
      startKm: 4.1,
      endKm: 4.4,
    }],
  },
  '72ca7907-e7a3-4fc6-816c-80561b0e6c60': {
    hash: 'f8aabce83fd9225b2f0ce52ddf7766f858fb08c0238f98620e391d78eeec20be',
    reviewedDistanceKm: 42.43,
    sourceUrl: 'https://services.arcgis.com/xOi1kZaI0eWDREZv/ArcGIS/rest/services/HPMS_National_2024_FullJoin_FHWA/FeatureServer/0',
    sections: [{
      id: 'in-morgan-bend-1',
      label: 'Eastern SR 45 bend',
      description: 'Heading changes by about 71°.',
      startKm: 19.89,
      endKm: 20.19,
    }, {
      id: 'in-morgan-bend-2',
      label: 'Western SR 45 bend',
      description: 'Heading changes by about 63°.',
      startKm: 26.25,
      endKm: 26.55,
    }],
  },
  // Idaho Transportation Department comparison in docs/catalog/research/idaho-state.md
  '1c19946e-1bdf-4717-b2b0-e27b3e00888c': {
    hash: '7e588ef93d29e392dafebc8d4088b370806a5803588aed09b82b8bc673934e1e',
    reviewedDistanceKm: 42.42,
    sourceUrl: 'https://gisp.itd.idaho.gov/server/rest/services/GDWarehouse/HPMS/FeatureServer/21',
    sections: [{
      id: 'id-clearwater-bend',
      label: 'Harpster Grade bend',
      description: 'Heading changes by about 64°.',
      startKm: 25.64,
      endKm: 25.94,
    }],
  },
  'e7dfe3ef-caab-4244-88e2-7875184482d1': {
    hash: '8543cacb17876ab79c03635cd84240d2a78d2268fbc324e07f0b1b821d57a3af',
    reviewedDistanceKm: 74.22,
    sourceUrl: 'https://gisp.itd.idaho.gov/server/rest/services/GDWarehouse/HPMS/FeatureServer/21',
    sections: [{
      id: 'id-losttrail-bend',
      label: 'Lost Trail Pass approach bend',
      description: 'Heading changes by about 61°.',
      startKm: 66.63,
      endKm: 66.93,
    }],
  },
  '07404e0c-4551-40ed-8ba1-8b70fcbe536e': {
    hash: '095f60e5287ff245bd37d1bab66a0ef799051e38e72af0bcda8178987579ee86',
    reviewedDistanceKm: 79.76,
    sourceUrl: 'https://gisp.itd.idaho.gov/server/rest/services/GDWarehouse/HPMS/FeatureServer/21',
    sections: [{
      id: 'id-elkcity-bend',
      label: 'Elk City approach bend',
      description: 'Heading changes by about 65°.',
      startKm: 75.85,
      endKm: 76.25,
    }],
  },
  // CTDOT comparison in docs/catalog/research/connecticut-state.md
  '044f2c5d-3630-4216-b291-a61c1d4db0d1': {
    hash: '54b663b61873046a63f94ed57d9db5d6594f24c69afe0743faf8b406a1fe8914',
    reviewedDistanceKm: 14.51,
    sourceUrl: 'https://services1.arcgis.com/FCaUeJ5SOVtImake/ArcGIS/rest/services/CTDOT_State_Routes_and_Local_Roads/FeatureServer/0',
    sections: [{
      id: 'ct-146-leetes',
      label: 'Leetes Island Road bend',
      description: 'Heading changes by about 70°.',
      startKm: 7.16,
      endKm: 7.46,
    }],
  },
  ...alabamaBends,
  ...arkansasBends,
  ...Object.fromEntries(ignBends.map(({ id, hash, distance, sections }) => [
    id,
    {
      hash,
      reviewedDistanceKm: distance,
      sourceUrl: 'https://www.data.gouv.fr/datasets/bd-topo-r',
      sections: sections.map(({ label, startKm, endKm, angle, winter }) => ({
        id: `ign-${id}-${Math.round(startKm * 1000)}`,
        label,
        startKm,
        endKm,
        description: `The road changes direction by about ${angle}° here.` +
          (winter ? ' IGN records a seasonal winter closure. Check current restrictions.' : ''),
      })),
    },
  ])),
  'af7a1540-5980-4676-a2be-c293038b7706': {
    reviewedDistanceKm: 27.374,
    hash: '2ef1be427acefcf5ebcd6f39f48f48c9baeffcfae6cd6b0ed259971eeac4a340',
    sourceUrl: TECHNICAL_SOURCE_URL,
    sections: [
      {
        id: 'sr88-linked-tight-curves',
        label: 'SR 88 linked tight curves',
        startKm: 13.4,
        endKm: 14.6,
        description:
          'Six tight bends follow in quick succession. One turns through more than a right angle.',
      },
      {
        id: 'sr88-bend-series',
        label: 'SR 88 bend series',
        startKm: 16.2,
        endKm: 17.2,
        description:
          'Three distinct bends include a turn of roughly 90 degrees.',
      },
    ],
  },
  'bcaea0c6-8a5c-4d1f-ac91-4259731839cb': {
    reviewedDistanceKm: 96.957,
    hash: '02699f2881b6f6adac215b8606a9517c05702cd8d703aece92f943e42b98cc3c',
    sourceUrl: TECHNICAL_SOURCE_URL,
    sections: [
      {
        id: 'sr89-bend-series',
        label: 'SR 89 bend series',
        startKm: 79.5,
        endKm: 80.2,
        description:
          'Two sharp bends interrupt this stretch of SR 89.',
      },
      {
        id: 'sr89-closely-spaced-curves',
        label: 'SR 89 closely spaced curves',
        startKm: 84.1,
        endKm: 85.7,
        description:
          'Three bends stand out here, with two close together near the Prescott end of the section.',
      },
    ],
  },
  // ADOT All Roads Network object 3364 — Swift Trail (Mount Graham)
  '2045e686-04fb-4856-97f2-3c8fb12c82ac': {
    reviewedDistanceKm: 54.13,
    hash: 'f6a7acdb29263e6cbfa1eb9df4295ee020e951cee98a137ae0716ba5f8cb0729',
    sourceUrl: TECHNICAL_ALL_ROADS_SOURCE_URL,
    sections: [
      {
        id: 'swift-trail-bend-cluster',
        label: 'Swift Trail tight bend cluster',
        startKm: 15.6,
        endKm: 16.8,
        description:
          'Three tight bends turn roughly 160 to 165 degrees.',
      },
      {
        id: 'swift-trail-isolated-hairpin',
        label: 'Swift Trail hairpin',
        startKm: 24.7,
        endKm: 25.1,
        description:
          'One hairpin turns roughly 160 degrees.',
      },
    ],
  },
  // ADOT All Roads Network object 81044 — Oracle Control Road (Mt. Lemmon Backside)
  '06873e1d-93ec-403f-88dd-22554f357d6a': {
    reviewedDistanceKm: 57.95,
    hash: 'ed40e1d1e2057aa92d31929235e7c8475ad0bf33cbf6f876844f7f121eeb201b',
    sourceUrl: TECHNICAL_ALL_ROADS_SOURCE_URL,
    sections: [
      {
        id: 'oracle-control-paired-bends',
        label: 'Oracle Control paired bends',
        startKm: 53.5,
        endKm: 54.0,
        description:
          'Two tight bends turn roughly 155 to 160 degrees.',
      },
      {
        id: 'oracle-control-sharp-reversal',
        label: 'Oracle Control sharp reversal',
        startKm: 56.4,
        endKm: 56.8,
        description:
          'One tight bend turns roughly 170 degrees.',
      },
    ],
  },
  // ADOT All Roads Network object 120250 — Bloody Basin Road
  '0f5d0981-107a-4db3-8cc1-12a0240caee3': {
    reviewedDistanceKm: 68.71,
    hash: '91dba92f1673e11f7303cba54f19530003b07139e1e512f3c5a82f716960ab9e',
    sourceUrl: TECHNICAL_ALL_ROADS_SOURCE_URL,
    sections: [
      {
        id: 'bloody-basin-155-bend',
        label: 'Bloody Basin tight reversal',
        startKm: 36.9,
        endKm: 37.3,
        description:
          'One tight bend turns roughly 155 degrees.',
      },
      {
        id: 'bloody-basin-150-bend',
        label: 'Bloody Basin sharp bend',
        startKm: 44.0,
        endKm: 44.4,
        description:
          'One sharp bend turns roughly 150 degrees.',
      },
    ],
  },
  // ADOT All Roads Network object 17580 — Pinery Canyon & Onion Saddle (Chiricahua ADV)
  '383e8112-80d7-414b-bd85-e99dcec09cb9': {
    reviewedDistanceKm: 43.39,
    hash: '64204abb3b82ff4d4e07f0e5e01199e53705a2b49abadd9d9ce5854f76a83db6',
    sourceUrl: TECHNICAL_ALL_ROADS_SOURCE_URL,
    sections: [
      {
        id: 'pinery-canyon-170-hairpin',
        label: 'Pinery Canyon tight hairpin',
        startKm: 21.0,
        endKm: 21.4,
        description:
          'One tight hairpin turns roughly 170 degrees.',
      },
      {
        id: 'pinery-canyon-164-hairpin',
        label: 'Pinery Canyon sharp hairpin',
        startKm: 23.3,
        endKm: 23.7,
        description:
          'One sharp hairpin turns roughly 165 degrees.',
      },
    ],
  },
  // ADOT All Roads Network object 25681 — Rim Road (FR 300 — Mogollon Rim Dirt)
  'ddfd0d3c-a0c8-4198-ba24-a791d51122ff': {
    reviewedDistanceKm: 69.77,
    hash: '1c820f4c239667483b44bc1bd2512dbe1f3ac3183ebb9a149b32a02a29d5201a',
    sourceUrl: TECHNICAL_ALL_ROADS_SOURCE_URL,
    sections: [
      {
        id: 'rim-road-west-sharp-bend',
        label: 'Rim Road sharp bend',
        startKm: 1.3,
        endKm: 1.7,
        description:
          'One sharp bend turns roughly 125 degrees.',
      },
      {
        id: 'rim-road-mid-sharp-bend',
        label: 'Rim Road tight corner',
        startKm: 13.2,
        endKm: 13.6,
        description:
          'One tight corner turns roughly 130 degrees.',
      },
    ],
  },
  // ADOT All Roads Network object 13753 — Montezuma Pass (Coronado National Memorial)
  '6bda0352-863f-4457-99c0-869b3891a655': {
    reviewedDistanceKm: 5.99,
    hash: '7c3c6e35039e242082a76fdd1b2693b8e8f6d93a141b8b017e015d6528f8c7e8',
    sourceUrl: TECHNICAL_ALL_ROADS_SOURCE_URL,
    sections: [
      {
        id: 'montezuma-pass-164-hairpin',
        label: 'Montezuma Pass tight hairpin',
        startKm: 3.7,
        endKm: 4.1,
        description:
          'One tight hairpin turns roughly 165 degrees.',
      },
      {
        id: 'montezuma-pass-160-hairpin',
        label: 'Montezuma Pass hairpin',
        startKm: 5.0,
        endKm: 5.4,
        description:
          'One hairpin turns roughly 160 degrees.',
      },
    ],
  },
  // ADOT All Roads Network object 16298 — Middlemarch Road (Dragoon Mountains)
  '25163671-5f17-4f3f-a18a-27b59b37d491': {
    reviewedDistanceKm: 33.2,
    hash: 'a3ecb74af5f8574a3a5a6e8f2309ee2457639cffd91efacfd98c6d2f49653e0e',
    sourceUrl: TECHNICAL_ALL_ROADS_SOURCE_URL,
    sections: [
      {
        id: 'middlemarch-bend-cluster',
        label: 'Middlemarch grouped bends',
        startKm: 23.3,
        endKm: 24.6,
        description:
          'Three bends turn roughly 80 to 100 degrees.',
      },
      {
        id: 'middlemarch-angled-corner',
        label: 'Middlemarch sharp corner',
        startKm: 30.9,
        endKm: 31.3,
        description:
          'One sharp corner turns roughly 75 degrees.',
      },
    ],
  },
  // ADOT All Roads Network object 55734 — South Mountain Summit Road
  'ade28889-53a3-4b2b-b0e5-b21dfd3b1177': {
    reviewedDistanceKm: 9.46,
    hash: 'd6375097c78222a9a8fac8a91a20f6332ba09495c1daed8d5a667d10b58550f3',
    sourceUrl: TECHNICAL_ALL_ROADS_SOURCE_URL,
    sections: [
      {
        id: 'south-mountain-108-bend',
        label: 'South Mountain sharp bend',
        startKm: 6.0,
        endKm: 6.4,
        description:
          'One sharp bend turns roughly 110 degrees.',
      },
      {
        id: 'south-mountain-109-bend',
        label: 'South Mountain tight corner',
        startKm: 7.1,
        endKm: 7.5,
        description:
          'One tight corner turns roughly 110 degrees.',
      },
    ],
  },
  // ADOT All Roads Network object 600 — Harquahala Peak Scenic Backway
  '1ae124fa-ebea-4daa-9c99-4b7c6e25b3dc': {
    reviewedDistanceKm: 16.29,
    hash: '8f04ac732268af8afc4a2d09db5e4574d2a9c0488ae423c06a9b17d1654654ef',
    sourceUrl: TECHNICAL_ALL_ROADS_SOURCE_URL,
    sections: [
      {
        id: 'harquahala-isolated-bend',
        label: 'Harquahala tight switchback',
        startKm: 8.5,
        endKm: 8.9,
        description:
          'One tight hairpin turns roughly 150 degrees.',
      },
      {
        id: 'harquahala-triple-hairpins',
        label: 'Harquahala hairpin cluster',
        startKm: 13.0,
        endKm: 14.2,
        description:
          'Three hairpins turn roughly 140 to 150 degrees.',
      },
    ],
  },
  // NDOT ALRS — Kingsbury Grade (NV-207)
  '06b5ef34-6d52-4719-ab95-d4420b136386': {
    reviewedDistanceKm: 22.16,
    hash: '8f9efc2e6eaeb70e019a139a8da0283dae3047dbc0d9444c685c8288ae5fc3c1',
    sourceUrl: TECHNICAL_NDOT_SOURCE_URL,
    sections: [
      {
        id: 'sr207-75-bend',
        label: 'SR 207 sharp bend',
        startKm: 2.5,
        endKm: 2.8,
        description:
          'One sharp bend turns roughly 75 degrees.',
      },
      {
        id: 'sr207-80-bend',
        label: 'SR 207 tight corner',
        startKm: 4.1,
        endKm: 4.4,
        description:
          'One sharp bend turns roughly 80 degrees.',
      },
    ],
  },
  // NDOT ALRS — Mount Rose Highway
  '328d5741-5528-4473-b268-bf4ca85f995b': {
    reviewedDistanceKm: 42.148,
    hash: 'c36511d6a1a9de6cd69ddaf208904566ea2cd6e3d0df433a33abf5871995a1f8',
    sourceUrl: TECHNICAL_NDOT_SOURCE_URL,
    sections: [
      {
        id: 'sr431-79-bend',
        label: 'SR 431 sharp curve',
        startKm: 17.6,
        endKm: 17.9,
        description:
          'One sharp bend turns roughly 79 degrees.',
      },
      {
        id: 'sr431-81-bend',
        label: 'SR 431 tight bend',
        startKm: 19.5,
        endKm: 19.9,
        description:
          'One sharp bend turns roughly 81 degrees.',
      },
    ],
  },
  // NDOT ALRS — Denio Junction and the Sheldon refuge
  '7314546c-95c1-4f36-8036-cd88ee51d8e8': {
    reviewedDistanceKm: 176.98,
    hash: 'aed270f66db5964980f5cc65e82c589123befc44ca1bc99c6ddead6488857d32',
    sourceUrl: TECHNICAL_NDOT_SOURCE_URL,
    sections: [
      {
        id: 'sr140-single-bend',
        label: 'SR 140 sharp bend',
        startKm: 105.2,
        endKm: 105.5,
        description:
          'One sharp turn bends roughly 90 degrees.',
      },
    ],
  },
  // NDOT ALRS — Deer Creek Road
  '82f7aa1e-7d69-48da-b306-e2d38f21f548': {
    reviewedDistanceKm: 14.26,
    hash: '7774aa87134511b9263c3b9894d5c08444555272edecde7b441fca1e8786368a',
    sourceUrl: TECHNICAL_NDOT_SOURCE_URL,
    sections: [
      {
        id: 'sr158-65-curve',
        label: 'SR 158 angled curve',
        startKm: 0,
        endKm: 0.2,
        description:
          'One distinct curve turns roughly 65 degrees.',
      },
    ],
  },
  // NDOT ALRS — Angel Lake Scenic Byway
  'e31e8961-0ddf-4ef8-ae57-5b87f27bcd70': {
    reviewedDistanceKm: 20.71,
    hash: '23ba618face8df2b233dfa28ef897753bb893ecf31dfc1603832eb37c7cc180b',
    sourceUrl: TECHNICAL_NDOT_SOURCE_URL,
    sections: [
      {
        id: 'sr231-102-bend',
        label: 'SR 231 tight bend',
        startKm: 14.1,
        endKm: 14.4,
        description:
          'One sharp bend turns roughly 102 degrees.',
      },
      {
        id: 'sr231-bend-cluster',
        label: 'SR 231 bend cluster',
        startKm: 16.8,
        endKm: 17.9,
        description:
          'Four close bends follow in succession, with one turning over 100 degrees.',
      },
    ],
  },
  // UDOT ALRS — Parowan to Panguitch via Brian Head (SR 143)
  '11fae06e-74a0-4e28-a827-94bc8544e4f2': {
    reviewedDistanceKm: 75.79,
    hash: 'ae4a5dd4087a882ecdf48559a0c1777bfa1214d4c37d11c5014e32be46f537c8',
    sourceUrl: TECHNICAL_UDOT_SOURCE_URL,
    sections: [
      {
        id: 'sr143-brian-head-paired-bends',
        label: 'Brian Head paired bends',
        startKm: 16.4,
        endKm: 16.9,
        description:
          'Two successive bends on SR 143 change heading by roughly 125 and 135 degrees.',
      },
    ],
  },
  // UDOT ALRS — Colorado River Scenic Byway (SR 128)
  '239071f0-77ab-4b21-93f4-321e1668c13a': {
    reviewedDistanceKm: 96.26,
    hash: '5a58b41a629ff3f4f0761eb5ed25ffcebb0b3632df04a24f30e1a93323263db5',
    sourceUrl: TECHNICAL_UDOT_SOURCE_URL,
    sections: [
      {
        id: 'sr128-sharp-bend',
        label: 'SR 128 sharp bend',
        startKm: 92,
        endKm: 92.3,
        description:
          'One sharp bend turns nearly a right angle.',
      },
    ],
  },
  // UDOT ALRS — Monument Valley Highway (US 163)
  '28c099d3-9151-4038-980c-e4322f6c1e58': {
    reviewedDistanceKm: 80.54,
    hash: 'b3903b838a4e15ca72f0ecf1158d3d829f022f4d0b5b607c45f8a2c54b4e05ec',
    sourceUrl: TECHNICAL_UDOT_SOURCE_URL,
    sections: [
      {
        id: 'us163-angled-bend',
        label: 'US 163 bend',
        startKm: 39.9,
        endKm: 40.2,
        description:
          'One sharp bend turns roughly 70 degrees.',
      },
    ],
  },
  // UDOT ALRS — Scenic Byway 12 (SR 12)
  '9c7c3aba-fc63-4d9f-a909-6affd0cdb37f': {
    reviewedDistanceKm: 200.87,
    hash: '22a442e8f3c861f8a792aea9080a38267e16b74edda838f2e4ae015ed8783aba',
    sourceUrl: TECHNICAL_UDOT_SOURCE_URL,
    sections: [
      {
        id: 'sr12-angled-bend',
        label: 'SR 12 bend',
        startKm: 120.5,
        endKm: 120.9,
        description:
          'One distinct bend turns roughly 60 degrees.',
      },
    ],
  },
  // UDOT ALRS — Flaming Gorge-Uintas Byway (US 191)
  'd1d4942a-f344-4eeb-8c6a-acf9f3675745': {
    reviewedDistanceKm: 121.76,
    hash: 'e2495130c853ce9feb24e5958214a83023efddd26901722b15131c546bbc3952',
    sourceUrl: TECHNICAL_UDOT_SOURCE_URL,
    sections: [
      {
        id: 'flaming-gorge-us191-bend',
        label: 'Flaming Gorge ride · US 191 bend',
        startKm: 93.7,
        endKm: 94,
        description:
          'One sharp bend on US 191 turns nearly a right angle.',
      },
    ],
  },
  // UDOT ALRS — Utah State Route 44 (Sheep Creek) (bend on US 191)
  'd4b71019-bce6-448f-a459-d7e3d52dd0dd': {
    reviewedDistanceKm: 48.33,
    hash: '48a0295aef86b65ebc1c088581d75b43694c83fc214fb9ccc8c4570ffdd06fba',
    sourceUrl: TECHNICAL_UDOT_SOURCE_URL,
    sections: [
      {
        id: 'sheep-creek-us191-bend',
        label: 'Sheep Creek ride · US 191 bend',
        startKm: 1.4,
        endKm: 1.7,
        description:
          'One sharp bend on US 191 turns nearly a right angle.',
      },
    ],
  },
  // UDOT ALRS — Alpine Loop Scenic Byway (SR 92)
  'dd57e43a-0fca-4b2c-b675-59ccd49cdd98': {
    reviewedDistanceKm: 38.77,
    hash: '90036435f50c4da15c8fd6259747d0da9f98c0ed77fdbe5a181fdec0641a8538',
    sourceUrl: TECHNICAL_UDOT_SOURCE_URL,
    sections: [
      {
        id: 'sr92-linked-bends-1',
        label: 'SR 92 sharp bend pair',
        startKm: 7.6,
        endKm: 8.6,
        description:
          'Linked bends turn sharply, with direction changes up to roughly 110 degrees.',
      },
      {
        id: 'sr92-linked-bends-2',
        label: 'SR 92 linked bends and hairpin',
        startKm: 14.2,
        endKm: 16.2,
        description:
          'Linked bends turn tightly, with direction changes up to roughly 145 degrees.',
      },
      {
        id: 'sr92-linked-bends-3',
        label: 'SR 92 hairpin between bends',
        startKm: 17.4,
        endKm: 18.5,
        description:
          'Linked bends turn tightly, with direction changes up to roughly 150 degrees.',
      },
      {
        id: 'sr92-linked-bends-4',
        label: 'SR 92 hairpin and nearby bends',
        startKm: 20.3,
        endKm: 21.4,
        description:
          'Linked bends turn tightly, with direction changes up to roughly 155 degrees.',
      },
      {
        id: 'sr92-linked-bends-5',
        label: 'SR 92 tight bend series',
        startKm: 22.1,
        endKm: 23.3,
        description:
          'Linked bends turn tightly, with direction changes up to roughly 160 degrees.',
      },
      {
        id: 'sr92-linked-bends-6',
        label: 'SR 92 paired turns',
        startKm: 25.8,
        endKm: 27.5,
        description:
          'Linked bends turn sharply, with direction changes up to roughly 115 degrees.',
      },
    ],
  },
  // UDOT ALRS — Moki Dugway (SR 261)
  'ed55d92b-6c39-4930-9d28-e45805a50836': {
    reviewedDistanceKm: 64.56,
    hash: '2e3b980b78becff1fd902b7dd79e06d83964b8137b5a89892887614f70f59c02',
    sourceUrl: TECHNICAL_UDOT_SOURCE_URL,
    sections: [
      {
        id: 'sr261-switchbacks-1',
        label: 'SR 261 sharp bends and switchback',
        startKm: 44.3,
        endKm: 45.5,
        description:
          'A switchback changes direction by about 160 degrees.',
      },
      {
        id: 'sr261-switchbacks-2',
        label: 'SR 261 paired switchbacks',
        startKm: 45.7,
        endKm: 46.8,
        description:
          'Two switchbacks each turn about 160 degrees.',
      },
      {
        id: 'sr261-switchbacks-3',
        label: 'SR 261 tight switchback',
        startKm: 47.3,
        endKm: 47.6,
        description:
          'The road changes direction by about 165 degrees.',
      },
    ],
  },
};

function bytesToLowerHex(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function isValidSection(
  raw: unknown,
  distanceKm: number,
): raw is TechnicalFallbackSection {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const candidate = raw as Record<string, unknown>;
  if (typeof candidate.id !== 'string' || !candidate.id.trim()) return false;
  if (typeof candidate.label !== 'string' || !candidate.label.trim()) return false;
  if (typeof candidate.description !== 'string' || !candidate.description.trim()) return false;
  if (typeof candidate.startKm !== 'number' || !Number.isFinite(candidate.startKm)) return false;
  if (typeof candidate.endKm !== 'number' || !Number.isFinite(candidate.endKm)) return false;
  if (candidate.startKm < 0 || candidate.startKm >= candidate.endKm || candidate.endKm > distanceKm) {
    return false;
  }
  return true;
}

/**
 * Pure validator/resolver for derived read-only technical section fallbacks.
 * Verifies abort state, coordinate validity, finite route distance, section bounds
 * within [0, distanceKm], distinct IDs/labels, and SHA-256 of UTF-8 encodePolyline5(geometry).
 * Fails closed to null on any invalid, stale, or unavailable input.
 */
export async function resolveTechnicalFallback(
  data: unknown,
  routeId: string,
  geometry: LatLng[],
  distanceKm: number,
  signal?: AbortSignal,
): Promise<ResolvedTechnicalFallback | null> {
  if (signal?.aborted) return null;
  if (typeof routeId !== 'string' || !routeId.trim()) return null;
  if (typeof distanceKm !== 'number' || !Number.isFinite(distanceKm) || distanceKm <= 0) {
    return null;
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  if (!Object.prototype.hasOwnProperty.call(data, routeId)) return null;

  const entry = (data as Record<string, unknown>)[routeId];
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;

  const { hash: expectedHash, sourceUrl, sections, reviewedDistanceKm } = entry as Record<string, unknown>;
  // Reverse offsets depend on the reviewed length even when the geometry is unchanged.
  if (reviewedDistanceKm !== undefined && (typeof reviewedDistanceKm !== 'number' ||
      !Number.isFinite(reviewedDistanceKm) || Math.abs(reviewedDistanceKm - distanceKm) > 0.01)) return null;
  if (typeof expectedHash !== 'string' || !SHA256_HEX_RE.test(expectedHash)) return null;
  if (typeof sourceUrl !== 'string' || !sourceUrl.startsWith('https://')) return null;
  if (!Array.isArray(sections) || sections.length === 0) return null;

  const seenIds = new Set<string>();
  const seenLabels = new Set<string>();
  const validatedSections: TechnicalFallbackSection[] = [];
  for (let i = 0; i < sections.length; i += 1) {
    const section = sections[i];
    if (!isValidSection(section, distanceKm)) return null;
    const id = section.id.trim();
    const label = section.label.trim();
    if (seenIds.has(id) || seenLabels.has(label)) return null;
    seenIds.add(id);
    seenLabels.add(label);
    validatedSections.push({
      id,
      label,
      description: section.description.trim(),
      startKm: section.startKm,
      endKm: section.endKm,
    });
  }

  if (!Array.isArray(geometry) || geometry.length < 2) return null;
  for (let i = 0; i < geometry.length; i += 1) {
    if (!isValidLatLng(geometry[i])) return null;
  }

  const subtle = globalThis.crypto?.subtle;
  if (!subtle || typeof subtle.digest !== 'function') return null;

  const encoded = encodePolyline5(geometry);
  if (!encoded) return null;

  try {
    if (signal?.aborted) return null;
    const digest = await subtle.digest('SHA-256', new TextEncoder().encode(encoded));
    if (signal?.aborted) return null;
    const actualHash = bytesToLowerHex(digest);
    if (actualHash !== expectedHash) return null;
  } catch {
    return null;
  }

  return {
    sourceUrl,
    sections: validatedSections,
  };
}

/**
 * Loads derived read-only technical section fallback data for reviewed public routes.
 * Performs no external network requests and keeps unknown/private route IDs local.
 * Fails closed to null when unavailable, missing, stale, invalid, or aborted.
 */
export async function loadTechnicalFallback(
  routeId: string,
  geometry: LatLng[],
  distanceKm: number,
  signal?: AbortSignal,
): Promise<ResolvedTechnicalFallback | null> {
  if (signal?.aborted || typeof routeId !== 'string' || !routeId.trim()) {
    return null;
  }
  if (!Object.prototype.hasOwnProperty.call(TECHNICAL_FALLBACK_DATA, routeId)) {
    return null;
  }

  try {
    return await resolveTechnicalFallback(
      TECHNICAL_FALLBACK_DATA,
      routeId,
      geometry,
      distanceKm,
      signal,
    );
  } catch {
    return null;
  }
}

/**
 * Builds ordered, distance-remapped technical section entries from a resolved
 * fallback, reversing section order and km offsets when viewing in reverse.
 * Validates the source URL, distance, and every section entry.
 */
export function buildDerivedTechnicalProvenance(
  fallback: ResolvedTechnicalFallback,
  distanceKm: number,
  reversed = false,
): { technicalSections: TechnicalFallbackSection[]; technicalSourceUrl: string } | null {
  if (typeof distanceKm !== 'number' || !Number.isFinite(distanceKm) || distanceKm <= 0) {
    return null;
  }
  if (!fallback || !Array.isArray(fallback.sections) || fallback.sections.length === 0) {
    return null;
  }
  const sourceUrl = sanitizeHttpsUrl(fallback.sourceUrl);
  if (!sourceUrl) return null;

  const ordered = reversed ? [...fallback.sections].reverse() : [...fallback.sections];
  const technicalSections: TechnicalFallbackSection[] = [];

  for (let i = 0; i < ordered.length; i += 1) {
    const sec = ordered[i];
    if (!isValidSection(sec, distanceKm)) return null;
    const rawStartKm = reversed ? distanceKm - sec.endKm : sec.startKm;
    const rawEndKm = reversed ? distanceKm - sec.startKm : sec.endKm;
    const startKm = Math.max(0, rawStartKm);
    const endKm = Math.min(distanceKm, rawEndKm);
    if (!Number.isFinite(startKm) || !Number.isFinite(endKm) || startKm >= endKm) {
      return null;
    }
    technicalSections.push({
      id: sec.id.trim(),
      label: sec.label.trim(),
      description: sec.description.trim(),
      startKm,
      endKm,
    });
  }

  return {
    technicalSections,
    technicalSourceUrl: sourceUrl,
  };
}

/**
 * Formats resolved technical fallback sections for RideBriefing using the active
 * distance unit. Reverses order and remaps km offsets relative to the current start
 * when viewing the route in reverse. Omits mileposts, difficulty ratings, and speed advice.
 */
export function formatTechnicalFallbackSections(
  fallback: ResolvedTechnicalFallback,
  distanceKm: number,
  distanceUnit: DistanceUnit,
  reversed = false,
): { technicalSections: TechnicalSection[]; technicalSourceUrl: string } | null {
  const derived = buildDerivedTechnicalProvenance(fallback, distanceKm, reversed);
  if (!derived) return null;

  return {
    technicalSections: derived.technicalSections.map((sec) => {
      const startLabel = formatDistance(sec.startKm, distanceUnit);
      const endLabel = formatDistance(sec.endKm, distanceUnit);
      return {
        id: sec.id,
        label: sec.label,
        description: `Est. ${startLabel}–${endLabel} from current start. ${sec.description}`,
      };
    }),
    technicalSourceUrl: derived.technicalSourceUrl,
  };
}
