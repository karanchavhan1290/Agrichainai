/**
 * Produce Cold-Storage Thermal & Humidity Compatibility Rules & Evaluator
 */

const CROP_THERMAL_RULES = {
  Pomegranate: {
    crop: 'Pomegranate',
    zoneLabel: 'Pomegranate Zone',
    targetLabel: '5–7°C · 90–95% RH',
    minTemp: 4.5,
    maxTemp: 8.0,
    minHumidity: 85,
    maxHumidity: 98,
    humidityLabel: '90–95% RH',
    totalColdDays: 60,
    dotClass: 'bg-[#DC2626]',
  },
  Grapes: {
    crop: 'Grapes',
    zoneLabel: 'Grapes Zone',
    targetLabel: '0–2°C · 90–95% RH',
    minTemp: -0.5,
    maxTemp: 2.5,
    minHumidity: 85,
    maxHumidity: 98,
    humidityLabel: '90–95% RH',
    totalColdDays: 45,
    dotClass: 'bg-[#16A34A]',
  },
  Onion: {
    crop: 'Onion',
    zoneLabel: 'Onion Zone',
    targetLabel: '0–2°C · 65–70% RH',
    minTemp: -0.5,
    maxTemp: 2.5,
    minHumidity: 60,
    maxHumidity: 75,
    humidityLabel: '65–70% RH',
    totalColdDays: 120,
    dotClass: 'bg-[#7C3AED]',
  },
};

export function getCropThermalRule(cropName) {
  const key = String(cropName || 'Pomegranate').trim().toLowerCase();
  if (key.includes('grape')) return CROP_THERMAL_RULES.Grapes;
  if (key.includes('onion')) return CROP_THERMAL_RULES.Onion;
  return CROP_THERMAL_RULES.Pomegranate;
}

export function evaluateChamberCompatibility(cropName, chamber) {
  const cropRule = getCropThermalRule(cropName);
  const rawTemp = chamber?.temp ?? chamber?.currentTemp ?? chamber?.targetTemp;
  const chamberTemp = parseFloat(rawTemp);
  const rawHumidity = chamber?.humidity ?? chamber?.currentHumidity;
  const chamberHumidity = parseFloat(rawHumidity);
  const chamberZoneText = String(chamber?.zone || '').toLowerCase();

  const tempCompatible = Number.isFinite(chamberTemp)
    ? chamberTemp >= cropRule.minTemp && chamberTemp <= cropRule.maxTemp
    : true;

  const humidityCompatible = Number.isFinite(chamberHumidity)
    ? chamberHumidity >= cropRule.minHumidity && chamberHumidity <= cropRule.maxHumidity
    : chamberZoneText
    ? chamberZoneText.includes(cropRule.crop.toLowerCase())
    : true;

  const isCompatible = tempCompatible && humidityCompatible;
  return {
    isCompatible,
    tempCompatible,
    humidityCompatible,
    chamberTemp: Number.isFinite(chamberTemp) ? chamberTemp : null,
    chamberHumidity: Number.isFinite(chamberHumidity) ? chamberHumidity : null,
    cropRule,
  };
}
