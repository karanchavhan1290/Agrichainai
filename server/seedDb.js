import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath, pathToFileURL } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

const dbDir = path.join(__dirname, 'data');
const uploadsDir = path.join(__dirname, 'uploads');

export function buildSeedDatabase() {
  return {
    users: [
      {
        id: 'usr_farmer_01',
        name: 'Ramesh Patil',
        email: 'ramesh@agrichain.in',
        passwordHash: hashPassword('password123'),
        role: 'farmer',
        terminal: 'Hubballi APMC Yard',
        createdAt: '2026-11-01T08:00:00.000Z'
      },
      {
        id: 'usr_manager_01',
        name: 'Suresh Deshmukh',
        email: 'suresh@apmc.in',
        passwordHash: hashPassword('password123'),
        role: 'manager',
        terminal: 'Hubballi Cold Terminal WH-HUB-01',
        createdAt: '2026-11-01T08:00:00.000Z'
      }
    ],
    sessions: [],
    notifications: [],
    chambers,
    prices,
    batches
  };
}

export function ensureSeededDatabase(targetFile = path.join(dbDir, 'db.json')) {
  fs.mkdirSync(path.dirname(targetFile), { recursive: true });
  fs.mkdirSync(uploadsDir, { recursive: true });
  const seeded = buildSeedDatabase();
  fs.writeFileSync(targetFile, JSON.stringify(seeded, null, 2), 'utf-8');
  return seeded;
}

// 2. Initial Chambers aligned strictly with Pomegranate (5–7°C), Onion (0–2°C dry), and Grapes (0–2°C high-RH) zones
const chambers = [
  { id: 'Bay A1', name: 'Chamber Bay A1', zone: 'Pomegranate Zone', temp: '5.8°C', targetTemp: '6°C', humidity: '92%', capacityTon: 30, usedTon: 1.5, crop: 'Pomegranate', status: 'Optimal' },
  { id: 'Bay A2', name: 'Chamber Bay A2', zone: 'Pomegranate Zone', temp: '6.0°C', targetTemp: '6°C', humidity: '91%', capacityTon: 30, usedTon: 0, crop: 'Empty / Ready', status: 'Ready' },
  { id: 'Bay A3', name: 'Chamber Bay A3', zone: 'Onion Zone', temp: '1.6°C', targetTemp: '1.5°C', humidity: '68%', capacityTon: 40, usedTon: 3.2, crop: 'Onion', status: 'Optimal' },
  { id: 'Bay A4', name: 'Chamber Bay A4', zone: 'Onion Zone', temp: '1.5°C', targetTemp: '1.5°C', humidity: '66%', capacityTon: 30, usedTon: 0, crop: 'Empty / Ready', status: 'Ready' },
  { id: 'Bay B1', name: 'Chamber Bay B1', zone: 'Grapes Zone', temp: '1.2°C', targetTemp: '1.0°C', humidity: '92%', capacityTon: 35, usedTon: 0, crop: 'Empty / Ready', status: 'Ready' },
  { id: 'Bay B2', name: 'Chamber Bay B2', zone: 'Grapes Zone', temp: '1.4°C', targetTemp: '1.0°C', humidity: '93%', capacityTon: 50, usedTon: 4.5, crop: 'Grapes', status: 'Optimal' },
  { id: 'Bay B3', name: 'Chamber Bay B3', zone: 'Pomegranate Zone', temp: '6.2°C', targetTemp: '6°C', humidity: '93%', capacityTon: 35, usedTon: 0, crop: 'Empty / Ready', status: 'Ready' },
  { id: 'Bay B4', name: 'Chamber Bay B4', zone: 'Grapes Zone', temp: '1.1°C', targetTemp: '1.0°C', humidity: '91%', capacityTon: 30, usedTon: 0, crop: 'Empty / Ready', status: 'Ready' }
];

// 3. 7-Day Karnataka APMC Prices strictly for Pomegranate, Onion, and Grapes
const prices = {
  Pomegranate: [
    { day: '16 Nov', Hubballi: 7600, Dharwad: 7500, Belagavi: 7700, 'Bengaluru Yeshwanthpur': 8100 },
    { day: '17 Nov', Hubballi: 7750, Dharwad: 7650, Belagavi: 7850, 'Bengaluru Yeshwanthpur': 8250 },
    { day: '18 Nov', Hubballi: 7900, Dharwad: 7800, Belagavi: 8000, 'Bengaluru Yeshwanthpur': 8450 },
    { day: '19 Nov', Hubballi: 8050, Dharwad: 7950, Belagavi: 8180, 'Bengaluru Yeshwanthpur': 8650 },
    { day: '20 Nov', Hubballi: 8200, Dharwad: 8080, Belagavi: 8320, 'Bengaluru Yeshwanthpur': 8820 },
    { day: '21 Nov', Hubballi: 8320, Dharwad: 8180, Belagavi: 8450, 'Bengaluru Yeshwanthpur': 8980 },
    { day: 'Today', Hubballi: 8400, Dharwad: 8250, Belagavi: 8550, 'Bengaluru Yeshwanthpur': 9100 }
  ],
  Onion: [
    { day: '16 Nov', Hubballi: 2500, Dharwad: 2540, Belagavi: 2480, 'Bengaluru Yeshwanthpur': 2700 },
    { day: '17 Nov', Hubballi: 2550, Dharwad: 2590, Belagavi: 2520, 'Bengaluru Yeshwanthpur': 2750 },
    { day: '18 Nov', Hubballi: 2620, Dharwad: 2660, Belagavi: 2580, 'Bengaluru Yeshwanthpur': 2800 },
    { day: '19 Nov', Hubballi: 2680, Dharwad: 2710, Belagavi: 2640, 'Bengaluru Yeshwanthpur': 2850 },
    { day: '20 Nov', Hubballi: 2740, Dharwad: 2780, Belagavi: 2700, 'Bengaluru Yeshwanthpur': 2900 },
    { day: '21 Nov', Hubballi: 2780, Dharwad: 2820, Belagavi: 2740, 'Bengaluru Yeshwanthpur': 2950 },
    { day: 'Today', Hubballi: 2800, Dharwad: 2850, Belagavi: 2760, 'Bengaluru Yeshwanthpur': 2980 }
  ],
  Grapes: [
    { day: '16 Nov', Hubballi: 6200, Dharwad: 6350, Belagavi: 6500, 'Bengaluru Yeshwanthpur': 7100 },
    { day: '17 Nov', Hubballi: 6300, Dharwad: 6420, Belagavi: 6600, 'Bengaluru Yeshwanthpur': 7180 },
    { day: '18 Nov', Hubballi: 6450, Dharwad: 6550, Belagavi: 6720, 'Bengaluru Yeshwanthpur': 7240 },
    { day: '19 Nov', Hubballi: 6550, Dharwad: 6680, Belagavi: 6850, 'Bengaluru Yeshwanthpur': 7300 },
    { day: '20 Nov', Hubballi: 6650, Dharwad: 6750, Belagavi: 6920, 'Bengaluru Yeshwanthpur': 7350 },
    { day: '21 Nov', Hubballi: 6720, Dharwad: 6820, Belagavi: 7000, 'Bengaluru Yeshwanthpur': 7380 },
    { day: 'Today', Hubballi: 6800, Dharwad: 6900, Belagavi: 7080, 'Bengaluru Yeshwanthpur': 7400 }
  ]
};

// 4. Batches (3 active multi-week stored lots + 1 dispatched reference lot owned by Ramesh Patil)
const daysAgoIso = (days, hourOffset = 0) =>
  new Date(Date.now() - days * 86400000 - hourOffset * 3600000).toISOString();
const hoursAgoIso = (hours) => new Date(Date.now() - hours * 3600000).toISOString();

const batches = [
  {
    id: 'POM-HUB-2026-0041',
    cropName: 'Pomegranate',
    variety: 'Bhagwa / Ganesh',
    farmerId: 'usr_farmer_01',
    farmerName: 'Ramesh Patil',
    farmerEmail: 'ramesh@agrichain.in',
    mandi: 'Hubballi APMC',
    quantityQuintals: 15,
    durationMonths: 1,
    chamberId: 'Bay A1',
    chamber: 'Chamber Bay A1',
    optimalTemp: '5–7°C',
    currentTemp: '5.8°C',
    humidity: '92%',
    aiGrade: 'Grade A',
    grade: 'Grade A',
    freshnessScore: 96,
    blemishPct: 1.8,
    shelfLifeDays: 60,
    status: 'IN_STORAGE',
    photoUrl: '/images/crops/pomegranate.jpg',
    requestedAt: daysAgoIso(5, 6),
    approvedAt: daysAgoIso(5, 3),
    storedAt: daysAgoIso(5, 0),
    dispatchedAt: null,
    inspectorNotes: 'Deep ruby-red Bhagwa rind, intact crown, zero sun-scald, export Grade A confirmed.',
    inspectorName: 'Suresh Deshmukh',
    monthlyRent: 1875,
    activityHistory: [
      { step: 1, title: 'Harvest Photo Scanned & Booked', time: '5 days ago', actor: 'Ramesh Patil (Farmer)', completed: true, detail: 'AI quality scan complete — Grade A, 96% freshness verified by APMC system.' },
      { step: 2, title: 'Storage Approved & Graded', time: '5 days ago', actor: 'Suresh Deshmukh (APMC Inspector)', completed: true, detail: 'Physical inspection confirmed Grade A export quality.' },
      { step: 3, title: 'Cold Chamber Stored', time: '5 days ago', actor: 'Chamber Bay A1', completed: true, detail: 'Assigned to Chamber Bay A1 maintained at 5.8°C, 92% RH.' },
      { step: 4, title: 'Dispatched to Market', time: 'Awaiting Order', actor: 'Wholesale Buyer', completed: false, detail: 'Produce preserved in optimal cold storage awaiting market dispatch.' }
    ]
  },
  {
    id: 'ONI-DHW-2026-0042',
    cropName: 'Onion',
    variety: 'Bellary Red / Nashik Red',
    farmerId: 'usr_farmer_01',
    farmerName: 'Ramesh Patil',
    farmerEmail: 'ramesh@agrichain.in',
    mandi: 'Dharwad APMC',
    quantityQuintals: 32,
    durationMonths: 3,
    chamberId: 'Bay A3',
    chamber: 'Chamber Bay A3',
    optimalTemp: '0–2°C',
    currentTemp: '1.6°C',
    humidity: '68%',
    aiGrade: 'Grade A',
    grade: 'Grade A',
    freshnessScore: 94,
    blemishPct: 2.1,
    shelfLifeDays: 120,
    status: 'IN_STORAGE',
    photoUrl: '/images/crops/onion.jpg',
    requestedAt: daysAgoIso(26, 6),
    approvedAt: daysAgoIso(26, 3),
    storedAt: daysAgoIso(26, 0),
    dispatchedAt: null,
    inspectorNotes: 'Dry outer scales intact, firm bulbs, Grade A certification approved.',
    inspectorName: 'Suresh Deshmukh',
    monthlyRent: 4000,
    activityHistory: [
      { step: 1, title: 'Harvest Photo Scanned & Booked', time: '26 days ago', actor: 'Ramesh Patil (Farmer)', completed: true, detail: 'AI quality scan complete — Grade A, 94% freshness verified by APMC system.' },
      { step: 2, title: 'Storage Approved & Graded', time: '26 days ago', actor: 'Suresh Deshmukh (APMC Inspector)', completed: true, detail: 'Official Grade A certified for commercial cold preservation.' },
      { step: 3, title: 'Cold Chamber Stored', time: '26 days ago', actor: 'Chamber Bay A3', completed: true, detail: 'Stored in low-humidity Chamber Bay A3 at 1.6°C, 68% RH.' },
      { step: 4, title: 'Dispatched to Market', time: 'Awaiting Order', actor: 'Marketplace Buyer', completed: false, detail: 'Held for peak seasonal market arbitrage.' }
    ]
  },
  {
    id: 'GRP-BLG-2026-0043',
    cropName: 'Grapes',
    variety: 'Thompson Seedless / Sonaka',
    farmerId: 'usr_farmer_01',
    farmerName: 'Ramesh Patil',
    farmerEmail: 'ramesh@agrichain.in',
    mandi: 'Belagavi APMC',
    quantityQuintals: 45,
    durationMonths: 2,
    chamberId: 'Bay B2',
    chamber: 'Chamber Bay B2',
    optimalTemp: '0–2°C',
    currentTemp: '1.4°C',
    humidity: '93%',
    aiGrade: 'Grade A',
    grade: 'Grade A',
    freshnessScore: 95,
    blemishPct: 1.9,
    shelfLifeDays: 45,
    status: 'IN_STORAGE',
    photoUrl: '/images/crops/grapes.jpg',
    requestedAt: daysAgoIso(14, 6),
    approvedAt: daysAgoIso(14, 3),
    storedAt: daysAgoIso(14, 0),
    dispatchedAt: null,
    inspectorNotes: 'Crisp berries, intact green stems, zero shattering or mold, high-humidity storage confirmed.',
    inspectorName: 'Suresh Deshmukh',
    monthlyRent: 5625,
    activityHistory: [
      { step: 1, title: 'Harvest Photo Scanned & Booked', time: '14 days ago', actor: 'Ramesh Patil (Farmer)', completed: true, detail: 'AI quality scan complete — Grade A, 95% freshness verified by APMC system.' },
      { step: 2, title: 'Storage Approved & Graded', time: '14 days ago', actor: 'Suresh Deshmukh (APMC Inspector)', completed: true, detail: 'Confirmed Grade A. High-humidity cold storage assigned.' },
      { step: 3, title: 'Cold Chamber Stored', time: '14 days ago', actor: 'Chamber Bay B2', completed: true, detail: 'Stored at 1.4°C with 93% high-humidity grape preservation control.' },
      { step: 4, title: 'Dispatched to Market', time: 'Awaiting Order', actor: 'Wholesale Fruit Buyer', completed: false, detail: 'Held in high-humidity cold bay for table-grape auction dispatch.' }
    ]
  },
  {
    id: 'POM-HUB-2026-0039',
    cropName: 'Pomegranate',
    variety: 'Bhagwa / Ganesh',
    farmerId: 'usr_farmer_01',
    farmerName: 'Ramesh Patil',
    farmerEmail: 'ramesh@agrichain.in',
    mandi: 'Hubballi APMC',
    quantityQuintals: 20,
    durationMonths: 1,
    chamberId: 'Bay A2',
    chamber: 'Chamber Bay A2',
    optimalTemp: '5–7°C',
    currentTemp: '6.0°C',
    humidity: '91%',
    aiGrade: 'Grade A',
    grade: 'Grade A',
    freshnessScore: 95,
    blemishPct: 1.4,
    shelfLifeDays: 60,
    status: 'DISPATCHED',
    photoUrl: '/images/crops/pomegranate.jpg',
    requestedAt: daysAgoIso(18, 6),
    approvedAt: daysAgoIso(18, 3),
    storedAt: daysAgoIso(18, 0),
    dispatchedAt: daysAgoIso(13, 0),
    dispatchedFreshness: 91,
    dispatchedCondition: 'Fresh & Firm',
    daysStored: 5,
    buyerName: 'Bengaluru Fresh Retailers Ltd',
    destinationMandi: 'Bengaluru Yeshwanthpur APMC',
    finalPricePerQuintal: 8400,
    vehicleNumber: 'KA-25-AB-4821',
    dispatchDetails: {
      dispatchId: 'DSP-HUB-4821',
      vehicleNumber: 'KA-25-AB-4821',
      buyerName: 'Bengaluru Fresh Retailers Ltd',
      destinationMandi: 'Bengaluru Yeshwanthpur APMC',
      finalPricePerQuintal: 8400,
      grossSettlementValue: 168000,
      dispatchedFreshness: 91,
      dispatchedCondition: 'Fresh & Firm',
      daysStored: 5,
      releasedFromChamber: 'Chamber Bay A2',
      releasedTons: 2.0,
      dispatchedAt: daysAgoIso(13, 0),
      dispatchedBy: 'Suresh Deshmukh',
      deliveryStatus: 'DELIVERED',
      deliveredAt: daysAgoIso(12, 16)
    },
    inspectorNotes: 'Export Grade A Bhagwa pomegranates, uniform glossy ruby rind verified prior to cold-chain loading.',
    inspectorName: 'Suresh Deshmukh',
    monthlyRent: 2500,
    activityHistory: [
      { step: 1, title: 'Harvest Photo Scanned & Booked', time: '18 days ago', actor: 'Ramesh Patil (Farmer)', completed: true, detail: 'AI quality scan complete — Grade A, 95% freshness verified by APMC system.' },
      { step: 2, title: 'Storage Approved & Graded', time: '18 days ago', actor: 'Suresh Deshmukh (APMC Inspector)', completed: true, detail: 'Physical inspection confirmed official Grade A quality.' },
      { step: 3, title: 'Cold Chamber Stored', time: '18 days ago', actor: 'Chamber Bay A2', completed: true, detail: 'Stored in Chamber Bay A2 maintained at 6.0°C, 91% RH.' },
      { step: 4, title: 'Dispatched to Market', time: '13 days ago', actor: 'Suresh Deshmukh · KA-25-AB-4821', completed: true, detail: 'Dispatched via KA-25-AB-4821 to Bengaluru Yeshwanthpur APMC (Bengaluru Fresh Retailers Ltd) · Gate Pass DSP-HUB-4821 · ₹8400/qtl' },
      { step: 5, title: 'Delivered at Destination Mandi', time: '12 days ago', actor: 'Suresh Deshmukh · KA-25-AB-4821', completed: true, detail: 'Confirmed Delivered at Bengaluru Yeshwanthpur APMC via KA-25-AB-4821 · Gate Pass DSP-HUB-4821' }
    ]
  },
  {
    id: 'GRP-HUB-2026-0044',
    cropName: 'Grapes',
    variety: 'Thompson Seedless / Sonaka',
    farmerId: 'usr_farmer_01',
    farmerName: 'Ramesh Patil',
    farmerEmail: 'ramesh@agrichain.in',
    mandi: 'Hubballi APMC',
    quantityQuintals: 30,
    durationMonths: 1,
    chamberId: 'Bay B1',
    chamber: 'Chamber Bay B1',
    optimalTemp: '0–2°C',
    currentTemp: '1.2°C',
    humidity: '92%',
    aiGrade: 'Grade A',
    grade: 'Grade A',
    freshnessScore: 95,
    blemishPct: 1.6,
    shelfLifeDays: 45,
    status: 'DISPATCHED',
    photoUrl: '/images/crops/grapes.jpg',
    requestedAt: daysAgoIso(4, 5),
    approvedAt: daysAgoIso(4, 2),
    storedAt: daysAgoIso(4, 0),
    dispatchedAt: hoursAgoIso(3.5),
    dispatchedFreshness: 91,
    dispatchedCondition: 'Fresh & Firm',
    daysStored: 3.9,
    buyerName: 'Yeshwanthpur Fruit Merchants',
    destinationMandi: 'Bengaluru Yeshwanthpur APMC',
    finalPricePerQuintal: 6950,
    vehicleNumber: 'KA-25-TN-9101',
    dispatchDetails: {
      dispatchId: 'DSP-HUB-9101',
      vehicleNumber: 'KA-25-TN-9101',
      buyerName: 'Yeshwanthpur Fruit Merchants',
      destinationMandi: 'Bengaluru Yeshwanthpur APMC',
      finalPricePerQuintal: 6950,
      grossSettlementValue: 208500,
      dispatchedFreshness: 91,
      dispatchedCondition: 'Fresh & Firm',
      daysStored: 3.9,
      releasedFromChamber: 'Chamber Bay B1',
      releasedTons: 3.0,
      dispatchedAt: hoursAgoIso(3.5),
      dispatchedBy: 'Suresh Deshmukh',
      deliveryStatus: 'IN_TRANSIT',
      deliveredAt: null
    },
    inspectorNotes: 'Crisp seedless grape clusters packed in ventilated cartons prior to reefer loading.',
    inspectorName: 'Suresh Deshmukh',
    monthlyRent: 3750,
    activityHistory: [
      { step: 1, title: 'Harvest Photo Scanned & Booked', time: '4 days ago', actor: 'Ramesh Patil (Farmer)', completed: true, detail: 'AI quality scan complete — Grade A, 95% freshness verified by APMC system.' },
      { step: 2, title: 'Storage Approved & Graded', time: '4 days ago', actor: 'Suresh Deshmukh (APMC Inspector)', completed: true, detail: 'Physical inspection confirmed official Grade A quality.' },
      { step: 3, title: 'Cold Chamber Stored', time: '4 days ago', actor: 'Chamber Bay B1', completed: true, detail: 'Stored in Chamber Bay B1 maintained at 1.2°C, 92% RH.' },
      { step: 4, title: 'Dispatched to Market', time: '3.5 hours ago', actor: 'Suresh Deshmukh · KA-25-TN-9101', completed: true, detail: 'Dispatched via KA-25-TN-9101 to Bengaluru Yeshwanthpur APMC (Yeshwanthpur Fruit Merchants) · Gate Pass DSP-HUB-9101 · ₹6950/qtl' }
    ]
  }
];

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const database = ensureSeededDatabase();
  console.log('Seeded database successfully with', database.users.length, 'users and', database.batches.length, 'batches.');
}
