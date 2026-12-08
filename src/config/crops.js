/**
 * Canonical Single Source of Truth for Supported APMC Crops (Pomegranate, Onion, Grapes)
 */

export const SUPPORTED_CROPS = [
  {
    name: 'Pomegranate',
    code: 'POM',
    variety: 'Bhagwa / Ganesh',
    image: '/images/crops/pomegranate.jpg',
    optimalTemp: '5–7°C',
    tempTargetC: 6.0,
    humidity: '90–95%',
    ambientShelfDays: 10,
    coldShelfDays: 60,
    baseRatePerQuintal: 8200,
    rateRange: [7000, 9800],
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
  Pomegranate: [
    { day: '16 Nov', Hubballi: 7600, Dharwad: 7500, Belagavi: 7700, 'Bengaluru Yeshwanthpur': 8100 },
    { day: '17 Nov', Hubballi: 7750, Dharwad: 7650, Belagavi: 7850, 'Bengaluru Yeshwanthpur': 8250 },
    { day: '18 Nov', Hubballi: 7900, Dharwad: 7800, Belagavi: 8000, 'Bengaluru Yeshwanthpur': 8450 },
    { day: '19 Nov', Hubballi: 8050, Dharwad: 7950, Belagavi: 8180, 'Bengaluru Yeshwanthpur': 8650 },
    { day: '20 Nov', Hubballi: 8200, Dharwad: 8080, Belagavi: 8320, 'Bengaluru Yeshwanthpur': 8820 },
    { day: '21 Nov', Hubballi: 8320, Dharwad: 8180, Belagavi: 8450, 'Bengaluru Yeshwanthpur': 8980 },
    { day: 'Today', Hubballi: 8400, Dharwad: 8250, Belagavi: 8550, 'Bengaluru Yeshwanthpur': 9100 },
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
