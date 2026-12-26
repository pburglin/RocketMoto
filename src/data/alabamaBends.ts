// Field comparisons in docs/catalog/research/alabama-state.md.
export const alabamaBends = {
  "7a538dad-a198-4225-ae30-2981228a1780": {
    "hash": "d3501a8579ec1df86c6e5d5665add339e1ce83f5c185c8cd69ea09a83dc27896",
    "reviewedDistanceKm": 18.37,
    "sourceUrl": "https://services.arcgis.com/xOi1kZaI0eWDREZv/ArcGIS/rest/services/HPMS_National_2024_FullJoin_FHWA/FeatureServer/0",
    "sections": [
      {
        "id": "al-rim-0",
        "label": "Rim Parkway sharp bend",
        "description": "Heading changes by about 100°.",
        "startKm": 4.33,
        "endKm": 4.63
      },
      {
        "id": "al-rim-1",
        "label": "Canyon bend A",
        "description": "Heading changes by about 65°.",
        "startKm": 8.65,
        "endKm": 8.95
      },
      {
        "id": "al-rim-2",
        "label": "Canyon bend B",
        "description": "Heading changes by about 65°.",
        "startKm": 10.25,
        "endKm": 10.55
      },
      {
        "id": "al-rim-3",
        "label": "Canyon bend C",
        "description": "Heading changes by about 60°.",
        "startKm": 13.29,
        "endKm": 13.59
      },
      {
        "id": "al-rim-4",
        "label": "Eberhart approach bend",
        "description": "Heading changes by about 65°.",
        "startKm": 17.41,
        "endKm": 17.71
      }
    ]
  },
  "758a9b00-7233-4650-9d02-f62f6b893962": {
    "hash": "6885de969799d2c74cfce99b388f976bc0c5bd5e702f591373b17b6af3d3ab99",
    "reviewedDistanceKm": 42.37,
    "sourceUrl": "https://services.arcgis.com/xOi1kZaI0eWDREZv/ArcGIS/rest/services/HPMS_National_2024_FullJoin_FHWA/FeatureServer/0",
    "sections": [
      {
        "id": "al-sky-0",
        "label": "Talladega paired bends",
        "description": "Two close bends, one about 75° and the other about 85°.",
        "startKm": 30.92,
        "endKm": 31.54
      }
    ]
  },
  "9483df98-75c5-4a82-9315-bc27cbc372ba": {
    "hash": "0e8d83706d99701c5ebb4d0cac57985e436e22314215d132c1117d310ba8c590",
    "reviewedDistanceKm": 29.55,
    "sourceUrl": "https://services.arcgis.com/xOi1kZaI0eWDREZv/ArcGIS/rest/services/HPMS_National_2024_FullJoin_FHWA/FeatureServer/0",
    "sections": [
      {
        "id": "al-dragon-0",
        "label": "Dragon linked bends",
        "description": "Two close bends, one about 65° and the other about 100°.",
        "startKm": 24.6,
        "endKm": 25.04
      },
      {
        "id": "al-dragon-1",
        "label": "Dragon quarter turn",
        "description": "Heading changes by about 95°.",
        "startKm": 25.34,
        "endKm": 25.64
      },
      {
        "id": "al-dragon-2",
        "label": "Dragon sharp bend",
        "description": "Heading changes by about 100°.",
        "startKm": 25.85,
        "endKm": 26.15
      }
    ]
  }
} as const;
