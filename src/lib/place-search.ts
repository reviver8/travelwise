import { PLACES, type Coordinates, type SuggestTag } from '@/data/trip';

export type PlaceSearchResult = {
  id: string;
  name: string;
  address: string;
  coordinates?: Coordinates;
  price?: string;
  tag?: SuggestTag;
  source: 'catalog' | 'openstreetmap' | 'partner';
};

/** A sponsored place from the partner_places table. Sample rows only; there is no billing. */
export type PartnerPlace = {
  id: string;
  name: string;
  category: SuggestTag;
  address: string;
  latitude: number;
  longitude: number;
  destination: string;
  description: string;
};

type CatalogPlace = PlaceSearchResult & { keywords: string[]; destinations: string[] };

// Coordinates here come from the existing curated app catalog; the address and coordinate
// display have already been paired there for these named places.
const catalog: CatalogPlace[] = [
  ...PLACES.map((place) => {
    const [latitude, longitude] = place.coords.match(/[\d.]+/g)?.map(Number) ?? [];
    return {
      id: place.id,
      name: place.name,
      address: place.address,
      ...(Number.isFinite(latitude) && Number.isFinite(longitude)
        ? { coordinates: { latitude, longitude } }
        : {}),
      price: place.price,
      tag: place.tag,
      source: 'catalog' as const,
      keywords: place.keywords,
      destinations: ['tokyo'],
    };
  }),
  {
    id: 'kyoto-fushimi-inari', name: 'Fushimi Inari Taisha',
    address: '68 Fukakusa Yabunouchicho, Fushimi Ward, Kyoto',
    coordinates: { latitude: 34.9671, longitude: 135.7727 }, tag: 'Sightseeing', source: 'catalog',
    keywords: ['fushimi inari', 'inari shrine'], destinations: ['kyoto'],
  },
  {
    id: 'kyoto-kinkakuji', name: 'Kinkaku-ji',
    address: '1 Kinkakujicho, Kita Ward, Kyoto',
    coordinates: { latitude: 35.0394, longitude: 135.7292 }, tag: 'Sightseeing', source: 'catalog',
    keywords: ['kinkakuji', 'kinkaku-ji', 'golden pavilion'], destinations: ['kyoto'],
  },
  {
    id: 'kyoto-nishiki-market', name: 'Nishiki Market',
    address: 'Nishikikoji-dori, Nakagyo Ward, Kyoto',
    coordinates: { latitude: 35.0050, longitude: 135.7649 }, tag: 'Food', source: 'catalog',
    keywords: ['nishiki', 'nishiki market'], destinations: ['kyoto'],
  },
];

const normalize = (text: string) =>
  text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export function getLocalPlaceSuggestions(query: string, destination: string): PlaceSearchResult[] {
  const q = normalize(query);
  const dest = normalize(destination);
  if (!dest || (q && q.length < 2)) return [];
  const destinationWords = new Set(dest.split(' '));
  return catalog
    .filter((place) => place.destinations.some((city) => destinationWords.has(city)))
    .filter((place) => {
      if (!q) return true;
      const haystack = normalize([place.name, place.address, ...place.keywords].join(' '));
      return haystack.includes(q) || q.split(' ').every((word) => haystack.includes(word));
    })
    .slice(0, q ? 6 : 3)
    .map(({ keywords: _keywords, destinations: _destinations, ...place }) => place);
}

/**
 * Sponsored partner places that match the typed name or address for the trip destination.
 * Partner rows come from the database; this only filters them, so no network call happens here.
 */
export function getPartnerSuggestions(
  query: string,
  destination: string,
  partners: PartnerPlace[],
): PlaceSearchResult[] {
  const q = normalize(query);
  const dest = normalize(destination);
  if (!dest || q.length < 2) return [];
  const destinationWords = new Set(dest.split(' '));
  return partners
    .filter((partner) => destinationWords.has(normalize(partner.destination)))
    .filter((partner) => {
      const haystack = normalize([partner.name, partner.address, partner.category].join(' '));
      return haystack.includes(q) || q.split(' ').every((word) => haystack.includes(word));
    })
    .slice(0, 3)
    .map((partner) => ({
      id: partner.id,
      name: partner.name,
      address: partner.address,
      coordinates: { latitude: partner.latitude, longitude: partner.longitude },
      tag: partner.category,
      source: 'partner' as const,
    }));
}

type PhotonFeature = {
  geometry?: { coordinates?: [number, number] };
  properties?: Record<string, unknown> & { name?: string; street?: string; housenumber?: string; postcode?: string; city?: string; district?: string; county?: string; state?: string; country?: string; osm_id?: number; osm_type?: string };
};

function photonToResult(feature: PhotonFeature, destination: string): PlaceSearchResult | null {
  const props = feature.properties;
  const point = feature.geometry?.coordinates;
  if (!props?.name || !point || !Number.isFinite(point[0]) || !Number.isFinite(point[1]) ||
      Math.abs(point[0]) > 180 || Math.abs(point[1]) > 90) return null;
  // Require the requested destination to appear in Photon locality/address data. The query itself
  // is also destination-qualified; this extra gate prevents same-name places in other cities.
  const destinationWords = normalize(destination).split(' ').filter((word) => word.length > 2);
  const locality = [props.city, props.district, props.county, props.state, props.country].filter(Boolean);
  const localityWords = new Set(normalize(locality.join(' ')).split(' '));
  if (destinationWords.some((word) => !localityWords.has(word))) return null;
  const street = [props.housenumber, props.street].filter(Boolean).join(' ');
  const address = street
    ? [...new Set([street, props.city ?? props.district, props.state, props.postcode, props.country])]
        .filter(Boolean)
        .join(', ')
    : '';
  return {
    id: `osm-${props.osm_type ?? 'place'}-${props.osm_id ?? `${point[1]}-${point[0]}`}`,
    name: props.name,
    address,
    coordinates: { latitude: point[1], longitude: point[0] },
    source: 'openstreetmap',
  };
}

/** Search Photon search-as-you-type, with the curated city catalog available offline. */
export async function searchPlaces(
  query: string,
  destination: string,
  options: { signal?: AbortSignal } = {},
): Promise<PlaceSearchResult[]> {
  const q = query.trim();
  const dest = destination.trim();
  if (q.length < 2 || !dest || options.signal?.aborted) return [];

  const local = getLocalPlaceSuggestions(q, dest);
  const [cities, ...region] = dest.split(',');
  const destinations = cities.split(/\s*(?:&|\/|\band\b)\s*/i)
    .map((city) => city.trim())
    .filter(Boolean)
    .slice(0, 2)
    .map((city) => [city, ...region].join(','));
  const searches = await Promise.allSettled(destinations.map(async (area) => {
    const params = new URLSearchParams({ q: `${q}, ${area}`, limit: '6', lang: 'en' });
    const response = await fetch(`https://photon.komoot.io/api/?${params.toString()}`, {
      signal: options.signal,
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) throw new Error(`Place search unavailable (${response.status}).`);
    const data = (await response.json()) as { features?: PhotonFeature[] };
    return (data.features ?? []).flatMap((feature) => {
      const result = photonToResult(feature, area);
      return result ? [result] : [];
    });
  }));
  if (options.signal?.aborted) return local;
  if (searches.length && searches.every((result) => result.status === 'rejected')) {
    throw new Error('Online place search is unavailable.');
  }
  const remote = searches.flatMap((result) => result.status === 'fulfilled' ? result.value : []);
  const unique = new Map([...local, ...remote].map((result) => [result.id, result]));
  return [...unique.values()].slice(0, 8);
}

const PLACE_LOOKUP_TIMEOUT_MS = 5000;

const NAME_STOP_WORDS = new Set(['a', 'an', 'and', 'da', 'de', 'do', 'du', 'la', 'le', 'of', 'the']);
const nameWords = (text: string) => new Set(
  normalize(text).split(' ').filter((word) => word.length > 1 && !NAME_STOP_WORDS.has(word)),
);

/** True when one name's words are all in the other, so "Belem Tower" matches "Tower of Belem". */
function namesAgree(a: Set<string>, b: Set<string>) {
  if (!a.size || !b.size) return false;
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  return [...small].every((word) => large.has(word));
}

/**
 * Pick the coordinates of the result whose name agrees with the idea's name, closest name first.
 * Returns undefined rather than pinning an unrelated place that merely matched the search.
 */
export function pickPlaceCoordinates(name: string, results: PlaceSearchResult[]): Coordinates | undefined {
  const wanted = nameWords(name);
  const exact = normalize(name);
  const candidates = results
    .filter((result) => result.coordinates)
    .flatMap((result) => {
      const words = nameWords(result.name);
      if (!namesAgree(wanted, words)) return [];
      const exactMatch = normalize(result.name) === exact;
      return [{ result, distance: exactMatch ? 0 : Math.abs(words.size - wanted.size) }];
    })
    .sort((a, b) => a.distance - b.distance);
  return candidates[0]?.result.coordinates;
}

/**
 * Best-effort coordinates for an idea saved without them. Only accepts a result whose name agrees
 * with the idea name. Resolves undefined on no match, failure, or after a short timeout, so saving
 * is never blocked by the lookup.
 */
export async function findPlaceCoordinates(
  name: string,
  address: string,
  destination: string,
): Promise<Coordinates | undefined> {
  const query = [name, address].map((part) => part.trim()).filter(Boolean).join(', ');
  if (query.length < 2 || !destination.trim()) return undefined;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(undefined);
    }, PLACE_LOOKUP_TIMEOUT_MS);
  });
  const lookup = searchPlaces(query, destination, { signal: controller.signal })
    .then((results) => pickPlaceCoordinates(name, results))
    .catch(() => undefined);
  try {
    return await Promise.race([lookup, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

