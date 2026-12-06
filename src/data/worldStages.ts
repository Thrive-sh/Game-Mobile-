export type BiomeId = 'tropical' | 'sakura' | 'alpine' | 'desert' | 'coastal';

export interface LatLngPoint {
  lat: number;
  lng: number;
}

export interface WorldStage {
  id: string;
  legNumber: number;
  continent: string;
  title: string;
  originName: string;
  destinationName: string;
  origin: LatLngPoint;
  destination: LatLngPoint;
  fallbackWaypoints: LatLngPoint[];
  biome: BiomeId;
  trafficDensity: number;
  curveIntensity: number;
  hillIntensity: number;
  stampCode: string;
}

export interface CarFinish {
  id: string;
  name: string;
  hex: string;
  metalness: number;
  roughness: number;
}

export const CAR_FINISHES: CarFinish[] = [
  { id: 'crimson', name: 'Merah Corsa', hex: '#b91c1c', metalness: 0.78, roughness: 0.2 },
  { id: 'cobalt', name: 'Biru Samudra', hex: '#1d4ed8', metalness: 0.82, roughness: 0.18 },
  { id: 'amber', name: 'Emas Senja', hex: '#d97706', metalness: 0.8, roughness: 0.22 },
  { id: 'emerald', name: 'Hijau Zamrud', hex: '#047857', metalness: 0.76, roughness: 0.22 },
  { id: 'pearl', name: 'Putih Mutiara', hex: '#e2e8f0', metalness: 0.55, roughness: 0.25 },
];

export const WORLD_STAGES: WorldStage[] = [
  {
    id: 'id-java',
    legNumber: 1,
    continent: 'Asia Tenggara',
    title: 'Lintas Nusantara: Jakarta ke Bandung',
    originName: 'Jakarta',
    destinationName: 'Bandung',
    origin: { lat: -6.2088, lng: 106.8456 },
    destination: { lat: -6.9175, lng: 107.6191 },
    // Tol Jakarta-Cikampek -> Tol Cipularang (Bekasi -> Karawang -> Cikampek -> Purwakarta -> Padalarang -> Bandung)
    fallbackWaypoints: [
      { lat: -6.2088, lng: 106.8456 },
      { lat: -6.2465, lng: 106.9924 },
      { lat: -6.3082, lng: 107.1528 },
      { lat: -6.3695, lng: 107.3284 },
      { lat: -6.4182, lng: 107.4415 },
      { lat: -6.5458, lng: 107.4432 },
      { lat: -6.6785, lng: 107.4348 },
      { lat: -6.7742, lng: 107.4685 },
      { lat: -6.8436, lng: 107.5192 },
      { lat: -6.9175, lng: 107.6191 },
    ],
    biome: 'tropical',
    trafficDensity: 0.75,
    curveIntensity: 0.85,
    hillIntensity: 0.8,
    stampCode: 'IDN-01',
  },
  {
    id: 'jp-fuji',
    legNumber: 2,
    continent: 'Asia Timur',
    title: 'Tol Panorama: Tokyo ke Gunung Fuji',
    originName: 'Tokyo',
    destinationName: 'Fujikawaguchiko',
    origin: { lat: 35.6762, lng: 139.6503 },
    destination: { lat: 35.4982, lng: 138.7686 },
    // Chuo Expressway -> Fujiyoshida Line (Shinjuku -> Chofu -> Hachioji -> Sagamihara -> Otsuki -> Tsuru -> Kawaguchiko)
    fallbackWaypoints: [
      { lat: 35.6762, lng: 139.6503 },
      { lat: 35.6685, lng: 139.5298 },
      { lat: 35.6721, lng: 139.3712 },
      { lat: 35.6194, lng: 139.2185 },
      { lat: 35.6098, lng: 139.0682 },
      { lat: 35.6075, lng: 138.9402 },
      { lat: 35.5518, lng: 138.9024 },
      { lat: 35.4895, lng: 138.8216 },
      { lat: 35.4982, lng: 138.7686 },
    ],
    biome: 'sakura',
    trafficDensity: 0.85,
    curveIntensity: 1.0,
    hillIntensity: 0.9,
    stampCode: 'JPN-02',
  },
  {
    id: 'eu-alps',
    legNumber: 3,
    continent: 'Eropa',
    title: 'Grand Tour Alpen: Paris ke Jenewa',
    originName: 'Paris',
    destinationName: 'Geneva',
    origin: { lat: 48.8566, lng: 2.3522 },
    destination: { lat: 46.2044, lng: 6.1432 },
    // Autoroute A6 -> A40 Autoroute Blanche (Paris -> Auxerre -> Beaune -> Macon -> Bourg-en-Bresse -> Nantua -> Bellegarde -> Geneva)
    fallbackWaypoints: [
      { lat: 48.8566, lng: 2.3522 },
      { lat: 48.3982, lng: 2.7015 },
      { lat: 47.7985, lng: 3.5732 },
      { lat: 47.3220, lng: 4.4815 },
      { lat: 47.0260, lng: 4.8395 },
      { lat: 46.3065, lng: 4.8312 },
      { lat: 46.2055, lng: 5.2258 },
      { lat: 46.1524, lng: 5.6085 },
      { lat: 46.1082, lng: 5.8256 },
      { lat: 46.2044, lng: 6.1432 },
    ],
    biome: 'alpine',
    trafficDensity: 0.8,
    curveIntensity: 1.05,
    hillIntensity: 1.0,
    stampCode: 'EUR-03',
  },
  {
    id: 'af-sahara',
    legNumber: 4,
    continent: 'Afrika',
    title: 'Jalur Gurun: Kairo ke Aleksandria',
    originName: 'Cairo',
    destinationName: 'Alexandria',
    origin: { lat: 30.0444, lng: 31.2357 },
    destination: { lat: 31.2001, lng: 29.9187 },
    // Cairo-Alexandria Desert Road (Giza -> Sheikh Zayed -> Sadat City -> Wadi El Natrun -> Nubariya -> Amreya -> Alexandria)
    fallbackWaypoints: [
      { lat: 30.0444, lng: 31.2357 },
      { lat: 30.0385, lng: 31.0125 },
      { lat: 30.1842, lng: 30.7854 },
      { lat: 30.3768, lng: 30.5218 },
      { lat: 30.5425, lng: 30.3342 },
      { lat: 30.7512, lng: 30.1185 },
      { lat: 30.9854, lng: 29.9612 },
      { lat: 31.2001, lng: 29.9187 },
    ],
    biome: 'desert',
    trafficDensity: 0.7,
    curveIntensity: 0.65,
    hillIntensity: 0.55,
    stampCode: 'EGY-04',
  },
  {
    id: 'us-pacific',
    legNumber: 5,
    continent: 'Amerika',
    title: 'Pesisir Pasifik: San Francisco ke Los Angeles',
    originName: 'San Francisco',
    destinationName: 'Los Angeles',
    origin: { lat: 37.7749, lng: -122.4194 },
    destination: { lat: 34.0522, lng: -118.2437 },
    // Pacific Coast Highway CA-1 (SF -> Half Moon Bay -> Santa Cruz -> Monterey -> Big Sur -> San Luis Obispo -> Santa Barbara -> Malibu -> LA)
    fallbackWaypoints: [
      { lat: 37.7749, lng: -122.4194 },
      { lat: 37.4636, lng: -122.4286 },
      { lat: 36.9741, lng: -122.0308 },
      { lat: 36.6002, lng: -121.8947 },
      { lat: 36.2704, lng: -121.8081 },
      { lat: 35.6438, lng: -121.1905 },
      { lat: 35.2828, lng: -120.6596 },
      { lat: 34.4208, lng: -119.6982 },
      { lat: 34.0259, lng: -118.7798 },
      { lat: 34.0522, lng: -118.2437 },
    ],
    biome: 'coastal',
    trafficDensity: 0.9,
    curveIntensity: 1.1,
    hillIntensity: 0.75,
    stampCode: 'USA-05',
  },
];

export interface BiomePalette {
  skyColor: number;
  fogColor: number;
  fogDensity: number;
  groundColor: number;
  shoulderColor: number;
  sunColor: number;
  sunIntensity: number;
  hemiSky: number;
  hemiGround: number;
  foliagePrimary: number;
  foliageSecondary: number;
  mountainColor: number;
  mountainRockColor: number;
  mountainCapColor: number;
  snowLine: number; // 0..1 normalized elevation where snow/sand cap starts (1.1 = no snow cap)
  isVolcanicFuji?: boolean;
  hasOcean: boolean;
  hasPyramids: boolean;
  label: string;
}

export const BIOME_PALETTES: Record<BiomeId, BiomePalette> = {
  tropical: {
    skyColor: 0x5ca4d6,
    fogColor: 0x7cb8de,
    fogDensity: 0.0046,
    groundColor: 0x2a5c34,
    shoulderColor: 0x4b5b3c,
    sunColor: 0xfff1cc,
    sunIntensity: 1.65,
    hemiSky: 0x8fd3f4,
    hemiGround: 0x264023,
    foliagePrimary: 0x1e6b34,
    foliageSecondary: 0x3b8c42,
    mountainColor: 0x225438,
    mountainRockColor: 0x48564f,
    mountainCapColor: 0x5b6b5c,
    snowLine: 0.88,
    hasOcean: false,
    hasPyramids: false,
    label: 'Tropis Nusantara',
  },
  sakura: {
    skyColor: 0x4a5d8a,
    fogColor: 0x6b7aa1,
    fogDensity: 0.0048,
    groundColor: 0x2c4738,
    shoulderColor: 0x475569,
    sunColor: 0xffd6cc,
    sunIntensity: 1.45,
    hemiSky: 0x9db4e8,
    hemiGround: 0x263240,
    foliagePrimary: 0xe88ca5,
    foliageSecondary: 0x2e5e46,
    mountainColor: 0x2f3e5c,
    mountainRockColor: 0x4a5572,
    mountainCapColor: 0xf8fafc,
    snowLine: 0.56,
    isVolcanicFuji: true,
    hasOcean: false,
    hasPyramids: false,
    label: 'Pegunungan Sakura',
  },
  alpine: {
    skyColor: 0x4b7cb5,
    fogColor: 0x7da5cf,
    fogDensity: 0.0044,
    groundColor: 0x35593f,
    shoulderColor: 0x64748b,
    sunColor: 0xfff8eb,
    sunIntensity: 1.7,
    hemiSky: 0xa5cbf2,
    hemiGround: 0x36473c,
    foliagePrimary: 0x1d4d32,
    foliageSecondary: 0x2c6945,
    mountainColor: 0x355246,
    mountainRockColor: 0x64748b,
    mountainCapColor: 0xf8fafc,
    snowLine: 0.52,
    hasOcean: false,
    hasPyramids: false,
    label: 'Alpen Eropa',
  },
  desert: {
    skyColor: 0xd99b5e,
    fogColor: 0xe5b27c,
    fogDensity: 0.0045,
    groundColor: 0xc29557,
    shoulderColor: 0xa87c43,
    sunColor: 0xffe4b3,
    sunIntensity: 1.9,
    hemiSky: 0xf7d09c,
    hemiGround: 0x8c6232,
    foliagePrimary: 0x3d6e3a,
    foliageSecondary: 0x99794c,
    mountainColor: 0xb58143,
    mountainRockColor: 0x966332,
    mountainCapColor: 0xe7bc7d,
    snowLine: 0.76,
    hasOcean: false,
    hasPyramids: true,
    label: 'Gurun Sahara',
  },
  coastal: {
    skyColor: 0xd47859,
    fogColor: 0xe09575,
    fogDensity: 0.0045,
    groundColor: 0x6e5f43,
    shoulderColor: 0x7c6f59,
    sunColor: 0xffc88a,
    sunIntensity: 1.75,
    hemiSky: 0xf2a783,
    hemiGround: 0x3d4854,
    foliagePrimary: 0x2f5e3b,
    foliageSecondary: 0x5c7341,
    mountainColor: 0x4f5a3e,
    mountainRockColor: 0x786557,
    mountainCapColor: 0x9e8875,
    snowLine: 0.82,
    hasOcean: true,
    hasPyramids: false,
    label: 'Pesisir Pasifik',
  },
};

export function inferBiomeFromCoords(origin: LatLngPoint, dest: LatLngPoint): BiomeId {
  const avgLat = (origin.lat + dest.lat) / 2;
  const avgLng = (origin.lng + dest.lng) / 2;
  const absLat = Math.abs(avgLat);

  if (absLat < 18) return 'tropical';
  if (avgLat >= 18 && avgLat <= 35 && avgLng >= -20 && avgLng <= 60) return 'desert';
  if (avgLng >= 120 && avgLat >= 30 && avgLat <= 46) return 'sakura';
  if (avgLng <= -100 && avgLat >= 25 && avgLat <= 50) return 'coastal';
  return 'alpine';
}
