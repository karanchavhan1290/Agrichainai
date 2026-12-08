/**
 * Canonical Single Source of Truth for Supported APMC Crops (Tomato, Onion, Grapes)
 */

export const SUPPORTED_CROPS = [
  {
    name: 'Tomato',
    code: 'TOM',
    variety: 'Hybrid Vaishali / Roma',
    image: '/images/crops/tomato.jpg',
    optimalTemp: '10–12°C',
    tempTargetC: 11,
    humidity: '85–90%',
    ambientShelfDays: 4,
    coldShelfDays: 21,
    baseRatePerQuintal: 2200,
    rateRange: [1800, 2800],
  },
  {
    name: 'Onion',
    code: 'ONI',
    variety: 'Bellary Red / Nashik Red',
    image: '/images/crops/onion.jpg',
    optimalTemp: '0–2°C',
    tempTargetC: 1.5,
    humidity: '65–70%',
    ambientShelfDays: 30,
    coldShelfDays: 120,
    baseRatePerQuintal: 2700,
    rateRange: [2200, 3400],
  },
  {
    name: 'Grapes',
    code: 'GRP',
    variety: 'Thompson Seedless / Sonaka',
    image: '/images/crops/grapes.jpg',
    optimalTemp: '0–2°C',
    tempTargetC: 1.0,
    humidity: '90–95%',
    ambientShelfDays: 4,
    coldShelfDays: 45,
    baseRatePerQuintal: 6800,
    rateRange: [5800, 7800],
  },
];

export const CROP_NAMES = SUPPORTED_CROPS.map((c) => c.name);

export function getCropConfig(cropName) {
  if (!cropName) return SUPPORTED_CROPS[0];
  const normalized = String(cropName).trim().toLowerCase();
  return (
    SUPPORTED_CROPS.find((c) => c.name.toLowerCase() === normalized || c.code.toLowerCase() === normalized) ||
    SUPPORTED_CROPS[0]
  );
}

export const CROP_APMC_PRICE_SERIES = {
  Tomato: [
    { day: '16 Nov', Hubballi: 2100, Dharwad: 2080, Belagavi: 2050, 'Bengaluru Yeshwanthpur': 2350 },
    { day: '17 Nov', Hubballi: 2150, Dharwad: 2120, Belagavi: 2080, 'Bengaluru Yeshwanthpur': 2380 },
    { day: '18 Nov', Hubballi: 2200, Dharwad: 2170, Belagavi: 2120, 'Bengaluru Yeshwanthpur': 2420 },
    { day: '19 Nov', Hubballi: 2280, Dharwad: 2230, Belagavi: 2160, 'Bengaluru Yeshwanthpur': 2450 },
    { day: '20 Nov', Hubballi: 2350, Dharwad: 2310, Belagavi: 2210, 'Bengaluru Yeshwanthpur': 2490 },
    { day: '21 Nov', Hubballi: 2410, Dharwad: 2360, Belagavi: 2260, 'Bengaluru Yeshwanthpur': 2540 },
    { day: 'Today', Hubballi: 2450, Dharwad: 2400, Belagavi: 2300, 'Bengaluru Yeshwanthpur': 2580 },
  ],
  Onion: [
    { day: '16 Nov', Hubballi: 2500, Dharwad: 2540, Belagavi: 2480, 'Bengaluru Yeshwanthpur': 2700 },
    { day: '17 Nov', Hubballi: 2550, Dharwad: 2590, Belagavi: 2520, 'Bengaluru Yeshwanthpur': 2750 },
    { day: '18 Nov', Hubballi: 2620, Dharwad: 2660, Belagavi: 2580, 'Bengaluru Yeshwanthpur': 2800 },
    { day: '19 Nov', Hubballi: 2680, Dharwad: 2710, Belagavi: 2640, 'Bengaluru Yeshwanthpur': 2850 },
    { day: '20 Nov', Hubballi: 2740, Dharwad: 2780, Belagavi: 2700, 'Bengaluru Yeshwanthpur': 2900 },
    { day: '21 Nov', Hubballi: 2780, Dharwad: 2820, Belagavi: 2740, 'Bengaluru Yeshwanthpur': 2950 },
    { day: 'Today', Hubballi: 2800, Dharwad: 2850, Belagavi: 2760, 'Bengaluru Yeshwanthpur': 2980 },
  ],
  Grapes: [
    { day: '16 Nov', Hubballi: 6200, Dharwad: 6350, Belagavi: 6500, 'Bengaluru Yeshwanthpur': 7100 },
    { day: '17 Nov', Hubballi: 6300, Dharwad: 6420, Belagavi: 6600, 'Bengaluru Yeshwanthpur': 7180 },
    { day: '18 Nov', Hubballi: 6450, Dharwad: 6550, Belagavi: 6720, 'Bengaluru Yeshwanthpur': 7240 },
    { day: '19 Nov', Hubballi: 6550, Dharwad: 6680, Belagavi: 6850, 'Bengaluru Yeshwanthpur': 7300 },
    { day: '20 Nov', Hubballi: 6650, Dharwad: 6750, Belagavi: 6920, 'Bengaluru Yeshwanthpur': 7350 },
    { day: '21 Nov', Hubballi: 6720, Dharwad: 6820, Belagavi: 7000, 'Bengaluru Yeshwanthpur': 7380 },
    { day: 'Today', Hubballi: 6800, Dharwad: 6900, Belagavi: 7080, 'Bengaluru Yeshwanthpur': 7400 },
  ],
};

