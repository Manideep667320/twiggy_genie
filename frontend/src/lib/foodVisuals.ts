/**
 * Deterministic, 100% offline-safe food visual system for Twiggy Genie.
 * Keyed by all 8 dataset cuisines (Biryani, Chinese, Desserts, Healthy,
 * North Indian, Seafood, South Indian, Street Food) and showcase categories
 * (Burgers, Pizza, Indian, Asian, Healthy, Desserts).
 */

export interface FoodVisualSpec {
  key: string;
  label: string;
  tagline: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  gradientCss: string;
  dataUri: string;
}

function encodeSvgDataUri(svg: string): string {
  const compact = svg.replace(/\s+/g, ' ').trim();
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(compact)}`;
}

function buildFoodArtworkSvg(opts: {
  bg1: string;
  bg2: string;
  plate: string;
  accent: string;
  highlight: string;
  motif: 'biryani' | 'chinese' | 'desserts' | 'healthy' | 'north_indian' | 'seafood' | 'south_indian' | 'street_food' | 'burgers' | 'pizza';
}): string {
  const { bg1, bg2, plate, accent, highlight, motif } = opts;

  const motifShapes: Record<typeof motif, string> = {
    biryani: `
      <ellipse cx="200" cy="148" rx="88" ry="62" fill="${plate}" stroke="${accent}" stroke-width="3"/>
      <ellipse cx="200" cy="142" rx="70" ry="44" fill="#F3D999"/>
      <circle cx="172" cy="134" r="9" fill="${accent}"/>
      <circle cx="222" cy="132" r="10" fill="${highlight}"/>
      <circle cx="198" cy="154" r="8" fill="#B84B28"/>
      <path d="M162 128 Q190 112 232 132" stroke="#537A3D" stroke-width="4" fill="none" stroke-linecap="round"/>
      <path d="M180 78 Q186 58 176 42 M205 74 Q212 54 202 36 M228 80 Q235 62 225 46" stroke="#FFFFFF" stroke-opacity="0.45" stroke-width="3" fill="none" stroke-linecap="round"/>
    `,
    chinese: `
      <path d="M122 128 C122 184 278 184 278 128 Z" fill="${plate}" stroke="${accent}" stroke-width="3"/>
      <ellipse cx="200" cy="126" rx="78" ry="22" fill="#F7EAD0"/>
      <path d="M150 124 Q175 106 200 122 T250 122" stroke="${accent}" stroke-width="5" fill="none" stroke-linecap="round"/>
      <path d="M158 134 Q185 118 212 132 T245 128" stroke="${highlight}" stroke-width="4" fill="none" stroke-linecap="round"/>
      <line x1="215" y1="68" x2="295" y2="112" stroke="#8C4A27" stroke-width="5" stroke-linecap="round"/>
      <line x1="226" y1="58" x2="298" y2="104" stroke="#A65E34" stroke-width="4" stroke-linecap="round"/>
    `,
    desserts: `
      <ellipse cx="200" cy="176" rx="86" ry="22" fill="${plate}" stroke="${accent}" stroke-width="2.5"/>
      <path d="M148 168 L160 112 Q200 96 240 112 L252 168 Z" fill="#FFF8EC" stroke="${accent}" stroke-width="2.5"/>
      <path d="M158 120 Q180 132 200 118 Q220 132 242 120" stroke="${highlight}" stroke-width="7" fill="none" stroke-linecap="round"/>
      <circle cx="200" cy="96" r="14" fill="${accent}"/>
      <circle cx="195" cy="91" r="4" fill="#FFFFFF" fill-opacity="0.7"/>
    `,
    healthy: `
      <circle cx="200" cy="136" r="76" fill="${plate}" stroke="${accent}" stroke-width="3"/>
      <circle cx="200" cy="136" r="60" fill="#EDF3E1"/>
      <ellipse cx="174" cy="126" rx="24" ry="16" transform="rotate(-18 174 126)" fill="#588B44"/>
      <ellipse cx="222" cy="122" rx="22" ry="14" transform="rotate(24 222 122)" fill="#83A95B"/>
      <circle cx="198" cy="154" r="18" fill="${accent}"/>
      <circle cx="228" cy="152" r="10" fill="${highlight}"/>
      <circle cx="168" cy="152" r="9" fill="#E36D44"/>
    `,
    north_indian: `
      <circle cx="200" cy="136" r="78" fill="${plate}" stroke="${accent}" stroke-width="3"/>
      <circle cx="178" cy="124" r="24" fill="#D96B27"/>
      <circle cx="226" cy="126" r="21" fill="${accent}"/>
      <ellipse cx="198" cy="164" rx="44" ry="20" fill="#F4DFB6" stroke="#C89F5D" stroke-width="2"/>
      <circle cx="178" cy="124" r="8" fill="#FFF7E2" fill-opacity="0.75"/>
      <circle cx="226" cy="126" r="7" fill="#537A3D"/>
    `,
    seafood: `
      <ellipse cx="200" cy="142" rx="86" ry="56" fill="${plate}" stroke="${accent}" stroke-width="3"/>
      <path d="M148 142 Q196 106 246 138 Q196 174 148 142 Z" fill="${accent}"/>
      <path d="M242 138 L266 122 L262 154 Z" fill="${highlight}"/>
      <circle cx="170" cy="136" r="4" fill="#FFF8EC"/>
      <circle cx="164" cy="168" r="12" fill="#F6B51B"/>
      <circle cx="228" cy="166" r="8" fill="#83A95B"/>
    `,
    south_indian: `
      <ellipse cx="200" cy="142" rx="92" ry="58" fill="#3E6E3B" stroke="#83A95B" stroke-width="3"/>
      <path d="M138 158 Q200 100 264 152 L248 166 Q198 122 146 168 Z" fill="#F5D996" stroke="#C89643" stroke-width="2"/>
      <circle cx="166" cy="116" r="14" fill="#FFF7EA"/>
      <circle cx="202" cy="110" r="14" fill="#E17335"/>
      <circle cx="236" cy="116" r="13" fill="#9BC06B"/>
    `,
    street_food: `
      <circle cx="200" cy="138" r="74" fill="${plate}" stroke="${accent}" stroke-width="3"/>
      <circle cx="176" cy="126" r="18" fill="#E4B15B" stroke="#B67628" stroke-width="2"/>
      <circle cx="220" cy="124" r="18" fill="#E4B15B" stroke="#B67628" stroke-width="2"/>
      <circle cx="198" cy="158" r="18" fill="#E4B15B" stroke="#B67628" stroke-width="2"/>
      <circle cx="176" cy="126" r="6" fill="#537A3D"/>
      <circle cx="220" cy="124" r="6" fill="${accent}"/>
      <circle cx="198" cy="158" r="6" fill="${highlight}"/>
    `,
    burgers: `
      <path d="M136 126 C136 86 264 86 264 126 Z" fill="#E39D43" stroke="#AD681C" stroke-width="2.5"/>
      <rect x="132" y="128" width="136" height="14" rx="7" fill="#699B44"/>
      <rect x="134" y="142" width="132" height="18" rx="6" fill="#6A3B24"/>
      <path d="M140 142 L175 154 L210 142 L245 154 L262 142" fill="${accent}"/>
      <rect x="138" y="162" width="124" height="18" rx="9" fill="#E39D43" stroke="#AD681C" stroke-width="2.5"/>
    `,
    pizza: `
      <circle cx="200" cy="138" r="76" fill="#DFA254" stroke="#B57228" stroke-width="4"/>
      <circle cx="200" cy="138" r="63" fill="#F8D878"/>
      <circle cx="176" cy="118" r="11" fill="#C94A32"/>
      <circle cx="222" cy="124" r="11" fill="#C94A32"/>
      <circle cx="198" cy="156" r="11" fill="#C94A32"/>
      <circle cx="172" cy="152" r="7" fill="#588B44"/>
      <circle cx="226" cy="154" r="7" fill="#588B44"/>
      <line x1="200" y1="62" x2="200" y2="214" stroke="#C7883A" stroke-width="2" stroke-opacity="0.45"/>
      <line x1="124" y1="138" x2="276" y2="138" stroke="#C7883A" stroke-width="2" stroke-opacity="0.45"/>
    `,
  };

  return encodeSvgDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 260" width="400" height="260">
      <defs>
        <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="${bg1}"/>
          <stop offset="100%" stop-color="${bg2}"/>
        </linearGradient>
        <radialGradient id="glow" cx="50%" cy="48%" r="45%">
          <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.22"/>
          <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="400" height="260" fill="url(#g)"/>
      <circle cx="200" cy="130" r="130" fill="url(#glow)"/>
      <circle cx="52" cy="44" r="40" fill="${accent}" fill-opacity="0.08"/>
      <circle cx="348" cy="216" r="56" fill="${highlight}" fill-opacity="0.1"/>
      ${motifShapes[motif]}
    </svg>
  `);
}

const VISUAL_MAP: Record<string, FoodVisualSpec> = {
  biryani: {
    key: 'Biryani',
    label: 'Biryani',
    tagline: 'Saffron-layered royal dum',
    primaryColor: '#073B2B',
    secondaryColor: '#14583D',
    accentColor: '#F6B51B',
    gradientCss: 'linear-gradient(135deg, #073B2B 0%, #14583D 100%)',
    dataUri: buildFoodArtworkSvg({
      bg1: '#073B2B',
      bg2: '#14583D',
      plate: '#F7F5ED',
      accent: '#F6B51B',
      highlight: '#D97B29',
      motif: 'biryani',
    }),
  },
  chinese: {
    key: 'Chinese',
    label: 'Chinese',
    tagline: 'Wok-tossed aromatics',
    primaryColor: '#04291F',
    secondaryColor: '#1B5E42',
    accentColor: '#E55B3C',
    gradientCss: 'linear-gradient(135deg, #04291F 0%, #1B5E42 100%)',
    dataUri: buildFoodArtworkSvg({
      bg1: '#04291F',
      bg2: '#1B5E42',
      plate: '#FFFFFF',
      accent: '#E55B3C',
      highlight: '#83A95B',
      motif: 'chinese',
    }),
  },
  desserts: {
    key: 'Desserts',
    label: 'Desserts',
    tagline: 'Artisanal sweet craft',
    primaryColor: '#14583D',
    secondaryColor: '#2B6E4E',
    accentColor: '#F6B51B',
    gradientCss: 'linear-gradient(135deg, #14583D 0%, #2B6E4E 100%)',
    dataUri: buildFoodArtworkSvg({
      bg1: '#14583D',
      bg2: '#2B6E4E',
      plate: '#F7F5ED',
      accent: '#D9534F',
      highlight: '#F6B51B',
      motif: 'desserts',
    }),
  },
  healthy: {
    key: 'Healthy',
    label: 'Healthy',
    tagline: 'Fresh harvest bowls',
    primaryColor: '#0E4A35',
    secondaryColor: '#3B6E45',
    accentColor: '#83A95B',
    gradientCss: 'linear-gradient(135deg, #0E4A35 0%, #3B6E45 100%)',
    dataUri: buildFoodArtworkSvg({
      bg1: '#0E4A35',
      bg2: '#3B6E45',
      plate: '#FFFFFF',
      accent: '#F6B51B',
      highlight: '#83A95B',
      motif: 'healthy',
    }),
  },
  'north indian': {
    key: 'North Indian',
    label: 'North Indian',
    tagline: 'Slow-simmered tandoor classics',
    primaryColor: '#073B2B',
    secondaryColor: '#1B4D36',
    accentColor: '#F6B51B',
    gradientCss: 'linear-gradient(135deg, #073B2B 0%, #1B4D36 100%)',
    dataUri: buildFoodArtworkSvg({
      bg1: '#073B2B',
      bg2: '#1B4D36',
      plate: '#F7F5ED',
      accent: '#F6B51B',
      highlight: '#83A95B',
      motif: 'north_indian',
    }),
  },
  seafood: {
    key: 'Seafood',
    label: 'Seafood',
    tagline: 'Coastal spice & catch',
    primaryColor: '#04291F',
    secondaryColor: '#0F5347',
    accentColor: '#F6B51B',
    gradientCss: 'linear-gradient(135deg, #04291F 0%, #0F5347 100%)',
    dataUri: buildFoodArtworkSvg({
      bg1: '#04291F',
      bg2: '#0F5347',
      plate: '#F7F5ED',
      accent: '#E07A3D',
      highlight: '#F6B51B',
      motif: 'seafood',
    }),
  },
  'south indian': {
    key: 'South Indian',
    label: 'South Indian',
    tagline: 'Crisp dosas & filter roast',
    primaryColor: '#073B2B',
    secondaryColor: '#255E3E',
    accentColor: '#83A95B',
    gradientCss: 'linear-gradient(135deg, #073B2B 0%, #255E3E 100%)',
    dataUri: buildFoodArtworkSvg({
      bg1: '#073B2B',
      bg2: '#255E3E',
      plate: '#F7F5ED',
      accent: '#F6B51B',
      highlight: '#83A95B',
      motif: 'south_indian',
    }),
  },
  'street food': {
    key: 'Street Food',
    label: 'Street Food',
    tagline: 'Tangy chaat & evening bites',
    primaryColor: '#0A4431',
    secondaryColor: '#1E6346',
    accentColor: '#F6B51B',
    gradientCss: 'linear-gradient(135deg, #0A4431 0%, #1E6346 100%)',
    dataUri: buildFoodArtworkSvg({
      bg1: '#0A4431',
      bg2: '#1E6346',
      plate: '#F7F5ED',
      accent: '#E55B3C',
      highlight: '#83A95B',
      motif: 'street_food',
    }),
  },
  burgers: {
    key: 'Burgers',
    label: 'Burgers',
    tagline: 'Brioche stacks & melts',
    primaryColor: '#073B2B',
    secondaryColor: '#244B32',
    accentColor: '#F6B51B',
    gradientCss: 'linear-gradient(135deg, #073B2B 0%, #244B32 100%)',
    dataUri: buildFoodArtworkSvg({
      bg1: '#073B2B',
      bg2: '#244B32',
      plate: '#F7F5ED',
      accent: '#F6B51B',
      highlight: '#83A95B',
      motif: 'burgers',
    }),
  },
  pizza: {
    key: 'Pizza',
    label: 'Pizza',
    tagline: 'Stone-baked sourdough',
    primaryColor: '#04291F',
    secondaryColor: '#14583D',
    accentColor: '#F6B51B',
    gradientCss: 'linear-gradient(135deg, #04291F 0%, #14583D 100%)',
    dataUri: buildFoodArtworkSvg({
      bg1: '#04291F',
      bg2: '#14583D',
      plate: '#F7F5ED',
      accent: '#F6B51B',
      highlight: '#83A95B',
      motif: 'pizza',
    }),
  },
};

const ALIAS_MAP: Record<string, string> = {
  indian: 'north indian',
  asian: 'chinese',
  burger: 'burgers',
  pizzas: 'pizza',
  dessert: 'desserts',
  chaat: 'street food',
  bowl: 'healthy',
  salads: 'healthy',
};

const ORDERED_KEYS = Object.keys(VISUAL_MAP);

export interface ShowcaseCategory extends FoodVisualSpec {
  displayTitle: string;
  cuisineFilter: string | null;
  queryFilter: string | null;
}

export const CUISINE_VISUALS: readonly FoodVisualSpec[] = [
  VISUAL_MAP['biryani'],
  VISUAL_MAP['north indian'],
  VISUAL_MAP['south indian'],
  VISUAL_MAP['chinese'],
  VISUAL_MAP['street food'],
  VISUAL_MAP['healthy'],
  VISUAL_MAP['seafood'],
  VISUAL_MAP['desserts'],
] as const;

export const SHOWCASE_CATEGORIES: readonly ShowcaseCategory[] = [
  {
    ...VISUAL_MAP['biryani'],
    displayTitle: 'Biryani',
    cuisineFilter: 'Biryani',
    queryFilter: null,
  },
  {
    ...VISUAL_MAP['north indian'],
    displayTitle: 'North Indian',
    cuisineFilter: 'North Indian',
    queryFilter: null,
  },
  {
    ...VISUAL_MAP['south indian'],
    displayTitle: 'South Indian',
    cuisineFilter: 'South Indian',
    queryFilter: null,
  },
  {
    ...VISUAL_MAP['chinese'],
    displayTitle: 'Chinese',
    cuisineFilter: 'Chinese',
    queryFilter: null,
  },
  {
    ...VISUAL_MAP['healthy'],
    displayTitle: 'Healthy',
    cuisineFilter: 'Healthy',
    queryFilter: null,
  },
  {
    ...VISUAL_MAP['desserts'],
    displayTitle: 'Desserts',
    cuisineFilter: 'Desserts',
    queryFilter: null,
  },
] as const;

function hashIndex(seed: string, length: number): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return hash % length;
}

export function getFoodVisual(cuisineOrCategory?: string | null, seed?: string): FoodVisualSpec {
  const normalized = (cuisineOrCategory ?? '').trim().toLowerCase();
  const mappedKey = ALIAS_MAP[normalized] ?? normalized;
  if (mappedKey && VISUAL_MAP[mappedKey]) {
    return VISUAL_MAP[mappedKey];
  }

  for (const key of ORDERED_KEYS) {
    if (normalized.includes(key)) {
      return VISUAL_MAP[key];
    }
  }

  const fallbackKey = ORDERED_KEYS[hashIndex(seed || normalized || 'twiggy', ORDERED_KEYS.length)];
  return VISUAL_MAP[fallbackKey];
}

export function getDishVisual(dishName: string, cuisine?: string | null): FoodVisualSpec {
  const lower = dishName.toLowerCase();
  if (lower.includes('burger') || lower.includes('slider')) {
    return VISUAL_MAP['burgers'];
  }
  if (lower.includes('pizza') || lower.includes('margherita')) {
    return VISUAL_MAP['pizza'];
  }
  if (lower.includes('biryani') || lower.includes('pulao')) {
    return VISUAL_MAP['biryani'];
  }
  if (lower.includes('dosa') || lower.includes('idli') || lower.includes('uttapam')) {
    return VISUAL_MAP['south indian'];
  }
  if (lower.includes('noodle') || lower.includes('manchurian') || lower.includes('dim sum') || lower.includes('fried rice')) {
    return VISUAL_MAP['chinese'];
  }
  if (lower.includes('salad') || lower.includes('quinoa') || lower.includes('bowl')) {
    return VISUAL_MAP['healthy'];
  }
  if (lower.includes('cake') || lower.includes('jamun') || lower.includes('halwa') || lower.includes('ice cream') || lower.includes('brownie')) {
    return VISUAL_MAP['desserts'];
  }
  if (lower.includes('prawn') || lower.includes('fish') || lower.includes('crab')) {
    return VISUAL_MAP['seafood'];
  }
  if (lower.includes('chaat') || lower.includes('samosa') || lower.includes('pav') || lower.includes('vada')) {
    return VISUAL_MAP['street food'];
  }
  return getFoodVisual(cuisine, dishName);
}
