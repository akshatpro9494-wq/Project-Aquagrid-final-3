import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../public/data');

const USER_AGENT = 'AquaGrid-Jabalpur-DecisionSupport/0.1 (hackathon-demo)';
const DELAY_MS = 1100;

// Approximate bounding box around Jabalpur district to reject false positives
const JABALPUR_BOUNDS = {
  minLat: 22.8,
  maxLat: 23.55,
  minLng: 79.5,
  maxLng: 80.4,
};

const QUERY_OVERRIDES = {
  'lalpur-01': 'Lalpur, Jabalpur',
  'lalpur-02': 'Lalpur Water Treatment Plant, Jabalpur',
  'ramnagra': 'Ramnagra, Jabalpur',
  'ranjhi': 'Ranjhi, Jabalpur',
  'bhongadwar': 'Bhongadwar, Jabalpur',
  'medical': 'Medical College, Jabalpur',
  'tripuri': 'Tripuri Chowk, Jabalpur',
  'gulaua': 'Gulaua Chowk, Jabalpur',
  'wright-town': 'Wright Town, Jabalpur',
  'rameshwaram': 'Rameshwaram Colony, Jabalpur',
  'manmohan-nagar': 'Manmohan Nagar, Jabalpur',
  'lakshmipur': 'Lakshmipur, Jabalpur',
  'kotwali': 'Kotwali, Jabalpur',
  'motinala': 'Moti Nala, Jabalpur',
  'anand-nagar': 'Anand Nagar, Jabalpur',
  'lema-garden': 'Lema Garden, Jabalpur',
  'sarvodaya-nagar': 'Sarvodaya Nagar, Jabalpur',
  'mother-teresa': 'Mother Teresa Nagar, Jabalpur',
  'bedi-nagar': 'Bedi Nagar, Jabalpur',
  'milk-scheme': 'Milk Scheme, Adhartal, Jabalpur',
  'kilkari-garden': 'Kilkari Garden, Jabalpur',
  'new-shobhapur': 'Shobhapur, Jabalpur',
  'rajiv-nagar': 'Rajiv Nagar, Jabalpur',
  'kungwa': 'Kungwa, Jabalpur',
  'khairi': 'Khairi, Jabalpur',
  'suhagi': 'Suhagi, Jabalpur',
  'amkhera': 'Amkhera, Jabalpur',
  'shivnagar': 'Shiv Nagar, Jabalpur',
  'chaupati': 'Chaupati, Sadar, Jabalpur',
  'katanga': 'Katanga, Jabalpur',
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isWithinJabalpur(lat, lng) {
  return (
    lat >= JABALPUR_BOUNDS.minLat &&
    lat <= JABALPUR_BOUNDS.maxLat &&
    lng >= JABALPUR_BOUNDS.minLng &&
    lng <= JABALPUR_BOUNDS.maxLng
  );
}

async function geocodePlace(query) {
  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.searchParams.set('q', `${query}, Madhya Pradesh, India`);
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('countrycodes', 'in');
  url.searchParams.set('limit', '3');

  const response = await fetch(url, {
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'application/json',
    },
  });

  if (!response.ok) {
    throw new Error(`Nominatim HTTP ${response.status} for "${query}"`);
  }

  const results = await response.json();
  for (const item of results) {
    const lat = Number.parseFloat(item.lat);
    const lng = Number.parseFloat(item.lon);
    if (Number.isFinite(lat) && Number.isFinite(lng) && isWithinJabalpur(lat, lng)) {
      return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
    }
  }

  return null;
}

async function readJson(filename) {
  const raw = await fs.readFile(path.join(DATA_DIR, filename), 'utf8');
  return JSON.parse(raw);
}

async function writeJson(filename, data) {
  await fs.writeFile(
    path.join(DATA_DIR, filename),
    `${JSON.stringify(data, null, 2)}\n`,
    'utf8',
  );
}

async function main() {
  const plants = await readJson('plants.json');
  const tanks = await readJson('tanks.json');
  const zones = await readJson('zones.json');
  const tankers = await readJson('tankers.json');

  const unlocated = [];

  console.log('Geocoding plants...');
  for (const plant of plants) {
    const query = QUERY_OVERRIDES[plant.id] ?? `${plant.name.en}, Jabalpur`;
    const coords = await geocodePlace(query);
    if (coords) {
      plant.lat = coords.lat;
      plant.lng = coords.lng;
      console.log(`  [OK] ${plant.name.en}: ${coords.lat}, ${coords.lng}`);
    } else {
      plant.lat = null;
      plant.lng = null;
      unlocated.push(`Plant: ${plant.name.en} (${plant.id})`);
      console.log(`  [MISS] ${plant.name.en}`);
    }
    await sleep(DELAY_MS);
  }

  console.log('Geocoding tanks...');
  const tankCoordsById = new Map();
  for (const tank of tanks) {
    const query = QUERY_OVERRIDES[tank.id] ?? `${tank.name.en}, Jabalpur`;
    const coords = await geocodePlace(query);
    if (coords) {
      tank.lat = coords.lat;
      tank.lng = coords.lng;
      tank.coordAccuracy = 'approximate';
      tankCoordsById.set(tank.id, coords);
      console.log(`  [OK] ${tank.name.en}: ${coords.lat}, ${coords.lng}`);
    } else {
      tank.lat = null;
      tank.lng = null;
      tank.coordAccuracy = 'unknown';
      unlocated.push(`Tank: ${tank.name.en} (${tank.id})`);
      console.log(`  [MISS] ${tank.name.en}`);
    }
    await sleep(DELAY_MS);
  }

  for (const zone of zones) {
    const tankCoords = tankCoordsById.get(zone.tankId);
    if (tankCoords) {
      zone.lat = tankCoords.lat;
      zone.lng = tankCoords.lng;
    } else {
      zone.lat = null;
      zone.lng = null;
    }
  }

  console.log('Geocoding tanker depot (Jabalpur Municipal Corporation)...');
  const depotCoords = await geocodePlace('Jabalpur Municipal Corporation, Jabalpur');
  for (const tanker of tankers) {
    if (depotCoords) {
      tanker.depotLat = depotCoords.lat;
      tanker.depotLng = depotCoords.lng;
    } else {
      tanker.depotLat = null;
      tanker.depotLng = null;
    }
  }
  if (depotCoords) {
    console.log(`  [OK] Tanker depot: ${depotCoords.lat}, ${depotCoords.lng}`);
  } else {
    unlocated.push('Tanker depot: Jabalpur Municipal Corporation');
    console.log('  [MISS] Tanker depot');
  }

  await writeJson('plants.json', plants);
  await writeJson('tanks.json', tanks);
  await writeJson('zones.json', zones);
  await writeJson('tankers.json', tankers);
  await writeJson('meta.json', {
    lastSuccessfulRefresh: new Date().toISOString(),
  });

  console.log('\nGeocoding complete.');
  if (unlocated.length > 0) {
    console.log('Unlocated places:');
    for (const item of unlocated) {
      console.log(`  - ${item}`);
    }
  } else {
    console.log('All places resolved.');
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
