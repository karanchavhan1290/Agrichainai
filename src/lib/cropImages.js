/**
 * Authentic Local Agricultural Harvest & Facility Photography (Pomegranate, Onion, Grapes)
 * Derived from canonical src/config/crops.js with fallback to /images/grains-warehouse-bg.jpg
 */
import { SUPPORTED_CROPS, getCropConfig } from '../config/crops.js';

export const APMC_MANDI_BG = '/images/apmc-mandi-bg.jpg';
export const INDIAN_FARMER_BG = '/images/indian-farmer-grains-bg.jpg';
export const GRAINS_WAREHOUSE_BG = '/images/grains-warehouse-bg.jpg';

export const FARM_HERO_IMAGE = INDIAN_FARMER_BG;
export const COLD_STORAGE_IMAGE = GRAINS_WAREHOUSE_BG;

export const CROP_IMAGES = Object.fromEntries(
  SUPPORTED_CROPS.map((crop) => [crop.name, crop.image])
);

export const FACILITY_IMAGES = {
  warehouseDock: GRAINS_WAREHOUSE_BG,
  mandiAuction: APMC_MANDI_BG,
};

export const POMEGRANATE_SCAN_IMAGE = CROP_IMAGES.Pomegranate;

export function getCropImage(cropName) {
  return getCropConfig(cropName).image;
}

export function handleImageFallback(e, fallbackUrl = GRAINS_WAREHOUSE_BG) {
  if (e?.target) {
    e.target.onerror = null;
    e.target.src = fallbackUrl;
  }
}
