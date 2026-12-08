// src/lib/cropVisionAnalyzer.js
import {
  AutoTokenizer,
  CLIPTextModelWithProjection,
  AutoProcessor,
  CLIPVisionModelWithProjection,
  RawImage,
  env,
} from '@huggingface/transformers';
import { getCropConfig } from '../config/crops.js';

env.allowLocalModels = false;
env.useBrowserCache = true;

const CLIP_MODEL_ID = 'Xenova/clip-vit-base-patch32';
const CLIP_LOAD_TIMEOUT_MS = 12000;

const CLIP_LABELS = [
  // ACCEPTED INDIAN APMC PRODUCE CROPS (max 2 balanced prompts per crop)
  { crop: 'Tomato', accepted: true, text: 'a close-up photo of fresh tomatoes' },
  { crop: 'Tomato', accepted: true, text: 'a crate of ripe or semi-ripe tomatoes' },

  { crop: 'Onion', accepted: true, text: 'a close-up photo of fresh red or purple onions' },
  { crop: 'Onion', accepted: true, text: 'a pile of harvested dry onions' },

  { crop: 'Grapes', accepted: true, text: 'a bunch of fresh green seedless grapes' },
  { crop: 'Grapes', accepted: true, text: 'a bunch of fresh purple or black grapes' },

  // DEDICATED UNSUPPORTED PRODUCE & NON-CROP PROMPTS (1 item = 1 prompt)
  { crop: null, accepted: false, shortName: 'potatoes', text: 'a photo of raw brown potatoes' },
  { crop: null, accepted: false, shortName: 'sprouting potatoes', text: 'a photo of sprouting potatoes' },
  { crop: null, accepted: false, shortName: 'oranges or citrus fruit', text: 'a photo of fresh oranges or citrus fruit' },
  { crop: null, accepted: false, shortName: 'apples', text: 'a photo of fresh apples' },
  { crop: null, accepted: false, shortName: 'bananas', text: 'a photo of fresh bananas' },
  { crop: null, accepted: false, shortName: 'mangoes', text: 'a photo of fresh mangoes' },
  { crop: null, accepted: false, shortName: 'carrots or ginger', text: 'a photo of fresh carrots or ginger' },
  { crop: null, accepted: false, shortName: 'lemons, limes, or watermelon', text: 'a photo of fresh lemons, limes, or watermelon' },
  { crop: null, accepted: false, shortName: 'leafy vegetables, cabbage, or cauliflower', text: 'a photo of green leafy vegetables, cabbage, or cauliflower' },
  { crop: null, accepted: false, shortName: 'non-produce object or screen', text: 'a photo of a person, selfie, text, screen, or non-food object' },
];

const CROP_SPECS = {
  Tomato: {
    optimalTemp: '10–12°C',
    optimalHumidity: '85–90%',
    ambientShelfDays: 4,
    coldShelfDays: 21,
  },
  Onion: {
    optimalTemp: '0–2°C',
    optimalHumidity: '65–70%',
    ambientShelfDays: 30,
    coldShelfDays: 120,
  },
  Grapes: {
    optimalTemp: '0–2°C',
    optimalHumidity: '90–95%',
    ambientShelfDays: 4,
    coldShelfDays: 45,
  },
};

let splitClipPromise = null;
let clipTimedOut = false;
let modelState = 'idle'; // 'idle' | 'loading' | 'ready' | 'fallback'
const warmupListeners = new Set();

function notifyWarmupState(state) {
  modelState = state;
  for (const listener of warmupListeners) {
    try {
      listener(state);
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function getCropVisionModelStatus() {
  return modelState;
}

export function subscribeCropVisionStatus(listener) {
  if (typeof listener !== 'function') return () => { };
  warmupListeners.add(listener);
  listener(modelState);
  return () => warmupListeners.delete(listener);
}

function emitProgress(onProgress, step, message) {
  if (typeof onProgress !== 'function') return;
  onProgress({ step, stage: `stage${step}`, message });
}

function normalizeVector(rawArray) {
  const len = rawArray.length;
  const out = new Float32Array(len);
  let sumSq = 0;
  for (let i = 0; i < len; i += 1) {
    sumSq += rawArray[i] * rawArray[i];
  }
  const norm = Math.sqrt(sumSq) || 1e-8;
  for (let i = 0; i < len; i += 1) {
    out[i] = rawArray[i] / norm;
  }
  return out;
}

function dotProduct(vecA, vecB) {
  const len = Math.min(vecA.length, vecB.length);
  let dot = 0;
  for (let i = 0; i < len; i += 1) {
    dot += vecA[i] * vecB[i];
  }
  return dot;
}

function softmaxLogits(logits) {
  let maxLogit = -Infinity;
  for (let i = 0; i < logits.length; i += 1) {
    if (logits[i] > maxLogit) maxLogit = logits[i];
  }
  const exps = new Float64Array(logits.length);
  let sumExp = 0;
  for (let i = 0; i < logits.length; i += 1) {
    const e = Math.exp(logits[i] - maxLogit);
    exps[i] = e;
    sumExp += e;
  }
  return Array.from(exps, (e) => e / (sumExp || 1));
}

async function initSplitClipWithBackend(device, dtype, progress_callback) {
  const [tokenizer, processor, textModel, visionModel] = await Promise.all([
    AutoTokenizer.from_pretrained(CLIP_MODEL_ID),
    AutoProcessor.from_pretrained(CLIP_MODEL_ID),
    CLIPTextModelWithProjection.from_pretrained(CLIP_MODEL_ID, {
      device,
      dtype,
      progress_callback,
    }),
    CLIPVisionModelWithProjection.from_pretrained(CLIP_MODEL_ID, {
      device,
      dtype,
      progress_callback,
    }),
  ]);

  const promptTexts = CLIP_LABELS.map((item) => item.text);
  const textInputs = tokenizer(promptTexts, { padding: true, truncation: true });
  const { text_embeds } = await textModel(textInputs);

  const dims = text_embeds.dims || [promptTexts.length, 512];
  const embedDim = dims[dims.length - 1] || 512;
  const flatData = text_embeds.data;

  const cachedTextEmbeddings = promptTexts.map((_, idx) => {
    const start = idx * embedDim;
    return normalizeVector(flatData.slice(start, start + embedDim));
  });

  try {
    await textModel.dispose?.();
  } catch {
    // Ignore cleanup errors
  }

  return {
    backend: device === 'webgpu' ? 'WebGPU' : 'WASM',
    processor,
    visionModel,
    cachedTextEmbeddings,
  };
}

async function getSplitClipEngine(onProgress = null) {
  if (!splitClipPromise) {
    notifyWarmupState('loading');
    splitClipPromise = (async () => {
      const progress_callback = (info) => {
        if (info?.status === 'progress' && typeof info.progress === 'number') {
          emitProgress(
            onProgress,
            2,
            `Loading CLIP vision model (${Math.round(info.progress)}%)...`
          );
        }
      };

      const hasWebGpu = typeof navigator !== 'undefined' && Boolean(navigator.gpu);
      if (hasWebGpu) {
        try {
          const engine = await initSplitClipWithBackend('webgpu', 'q8', progress_callback);
          clipTimedOut = false;
          notifyWarmupState('ready');
          return engine;
        } catch {
          try {
            const engine = await initSplitClipWithBackend('webgpu', 'fp16', progress_callback);
            clipTimedOut = false;
            notifyWarmupState('ready');
            return engine;
          } catch {
            // Fall through to WASM backend
          }
        }
      }

      const engine = await initSplitClipWithBackend('wasm', 'q8', progress_callback);
      clipTimedOut = false;
      notifyWarmupState('ready');
      return engine;
    })().catch((err) => {
      splitClipPromise = null;
      notifyWarmupState('fallback');
      throw err;
    });
  }
  return splitClipPromise;
}

export async function warmupCropVisionModel(onProgress = null) {
  try {
    const engine = await getSplitClipEngine(onProgress);
    return { ready: true, backend: engine.backend };
  } catch (err) {
    console.warn('CLIP background warmup deferred to Canvas HSV fallback:', err?.message || err);
    return { ready: false, backend: 'Canvas-HSV' };
  }
}

function loadImageFromUrl(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

function rgbToHsv(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;

  let hue = 0;
  if (delta !== 0) {
    if (max === rn) {
      hue = ((gn - bn) / delta + (gn < bn ? 6 : 0)) * 60;
    } else if (max === gn) {
      hue = ((bn - rn) / delta + 2) * 60;
    } else {
      hue = ((rn - gn) / delta + 4) * 60;
    }
  }

  const sat = max === 0 ? 0 : delta / max;
  return { hue, sat, val: max };
}

/**
 * Deterministic Canvas HSV color, blue/text rejection, and local edge texture analyzer.
 * Serves both pre-flight quality checks and the offline presentation-safe fallback classifier.
 */
function analyzeCanvasHsvAndTexture(canvas) {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d');
  const { data } = ctx.getImageData(0, 0, w, h);

  let sampleCount = 0;
  let extremeBWCount = 0;
  let lumSum = 0;
  let lumSqSum = 0;
  let satSum = 0;
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let rSqSum = 0;
  let gSqSum = 0;
  let bSqSum = 0;
  let edgeSum = 0;

  let fgSampleCount = 0;
  let redTomatoPixels = 0;
  let pureTomatoRedPixels = 0;
  let crimsonTomatoPixels = 0;
  let brightPureOrangePixels = 0;
  let citrusOrangeYellowPixels = 0;
  let citrusOrangeBananaPixels = 0;
  let orangeYellowPixels = 0;
  let strongCrimsonPixels = 0;
  let greenYellowPixels = 0;
  let greenGrapePixels = 0;
  let vividGreenPixels = 0;
  let purpleGrapePixels = 0;
  let tanBrownPotatoPixels = 0;
  let magentaOnionPixels = 0;
  let paperyRedBrownPixels = 0;
  let blueScreenPixels = 0;

  for (let y = 0; y < h; y += 2) {
    for (let x = 0; x < w; x += 2) {
      const i = (y * w + x) * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const { hue, sat, val } = rgbToHsv(r, g, b);

      sampleCount += 1;
      if ((r > 240 && g > 240 && b > 240) || (r < 15 && g < 15 && b < 15)) {
        extremeBWCount += 1;
      }
      if (!((val > 0.94 && sat < 0.1) || (val < 0.07 && sat < 0.12))) {
        fgSampleCount += 1;
      }

      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      lumSum += lum;
      lumSqSum += lum * lum;
      satSum += sat;

      rSum += r;
      gSum += g;
      bSum += b;
      rSqSum += r * r;
      gSqSum += g * g;
      bSqSum += b * b;

      if (x < w - 2) {
        const rightIdx = (y * w + (x + 2)) * 4;
        edgeSum +=
          Math.abs(r - data[rightIdx]) +
          Math.abs(g - data[rightIdx + 1]) +
          Math.abs(b - data[rightIdx + 2]);
      }

      if ((hue <= 20 || hue >= 340) && sat >= 0.35 && val >= 0.16) {
        redTomatoPixels += 1;
      }
      if ((hue <= 15 || hue >= 345) && sat >= 0.28 && val >= 0.15) {
        pureTomatoRedPixels += 1;
      }
      if ((hue <= 16 || hue >= 342) && sat >= 0.42 && val >= 0.16) {
        crimsonTomatoPixels += 1;
      }
      if (hue >= 22 && hue <= 38 && sat >= 0.65 && val >= 0.25) {
        brightPureOrangePixels += 1;
      }
      if (hue >= 22 && hue <= 60 && sat >= 0.52 && val >= 0.3) {
        citrusOrangeYellowPixels += 1;
      }
      if (hue > 17 && hue <= 56 && sat >= 0.38 && val >= 0.25) {
        citrusOrangeBananaPixels += 1;
      }
      if (hue > 20 && hue <= 50 && sat >= 0.35 && val >= 0.2) {
        orangeYellowPixels += 1;
      }
      if ((hue <= 14 || hue >= 344) && sat >= 0.45 && val >= 0.16) {
        strongCrimsonPixels += 1;
      }
      if (hue > 24 && hue <= 105 && sat >= 0.25 && val >= 0.2) {
        greenYellowPixels += 1;
      }
      // Genuine grape green (62°-148°, S >= 22%)
      if (hue >= 62 && hue <= 148 && sat >= 0.22 && val >= 0.14) {
        greenGrapePixels += 1;
      }
      if (hue >= 62 && hue <= 150 && sat >= 0.32 && val >= 0.18) {
        vividGreenPixels += 1;
      }
      // Genuine purple / black-indigo grape pixels (245°-330° or glossy dark purple)
      if (
        (hue >= 245 && hue <= 330 && sat >= 0.14 && val >= 0.06 && val <= 0.72) ||
        (hue >= 235 && hue <= 335 && sat >= 0.12 && val >= 0.04 && val <= 0.24)
      ) {
        purpleGrapePixels += 1;
      }
      // Earthy tan/brown potato-skin pixels (Hue 18°-48°, Sat 15%-62%, Val 28%-82%)
      if (hue >= 18 && hue <= 48 && sat >= 0.15 && sat <= 0.62 && val >= 0.28 && val <= 0.82) {
        tanBrownPotatoPixels += 1;
      }
      if (hue >= 295 && hue <= 344 && sat >= 0.18 && val >= 0.12 && val <= 0.85) {
        magentaOnionPixels += 1;
      }
      if ((hue <= 20 || hue >= 325) && sat >= 0.22 && sat <= 0.72 && val >= 0.15 && val <= 0.75) {
        paperyRedBrownPixels += 1;
      }
      if (hue >= 175 && hue <= 245 && sat >= 0.16 && val >= 0.22) {
        blueScreenPixels += 1;
      }
    }
  }

  const total = Math.max(1, sampleCount);
  const fgTotal = Math.max(1, fgSampleCount);
  const extremeWhiteBlackRatio = extremeBWCount / total;
  const meanLum = lumSum / total;
  const lumStdDev = Math.sqrt(Math.max(0, lumSqSum / total - meanLum * meanLum));
  const avgSat = satSum / total;
  const edgeAvg = edgeSum / (total * 3);

  const rStd = Math.sqrt(Math.max(0, rSqSum / total - (rSum / total) ** 2));
  const gStd = Math.sqrt(Math.max(0, gSqSum / total - (gSum / total) ** 2));
  const bStd = Math.sqrt(Math.max(0, bSqSum / total - (bSum / total) ** 2));
  const colorVariance = (rStd + gStd + bStd) / 3;

  const redRatio = redTomatoPixels / total;
  const pureTomatoRedFgRatio = pureTomatoRedPixels / fgTotal;
  const crimsonRatio = crimsonTomatoPixels / total;
  const brightPureOrangeFgRatio = brightPureOrangePixels / fgTotal;
  const citrusOrangeYellowFgRatio = citrusOrangeYellowPixels / fgTotal;
  const citrusBananaRatio = citrusOrangeBananaPixels / total;
  const orangeRatio = orangeYellowPixels / total;
  const strongCrimsonRatio = strongCrimsonPixels / total;
  const greenYellowRatio = greenYellowPixels / total;
  const greenGrapeRatio = greenGrapePixels / total;
  const vividGreenFgRatio = vividGreenPixels / fgTotal;
  const purpleGrapeRatio = purpleGrapePixels / total;
  const grapeHueRatio = Math.min(1, greenGrapeRatio + purpleGrapeRatio);
  const genuineGrapeFgRatio = Math.min(1, (greenGrapePixels + purpleGrapePixels) / fgTotal);
  const tanBrownPotatoFgRatio = tanBrownPotatoPixels / fgTotal;
  const magentaRatio = magentaOnionPixels / total;
  const magentaFgRatio = magentaOnionPixels / fgTotal;
  const paperyRatio = paperyRedBrownPixels / total;
  const blueScreenRatio = blueScreenPixels / total;

  // Onion: magenta/purple-red bulbs + papery brown-crimson skin
  const onionScore = Math.min(
    1,
    Math.max(
      0,
      magentaRatio * 5.2 +
        paperyRatio * 2.2 +
        (strongCrimsonRatio >= 0.18 && magentaRatio >= 0.03 ? 0.22 : 0) -
        purpleGrapeRatio * 0.6
    )
  );

  // Grapes: crisp green grape clusters (low red/orange/tan potato) or deep violet-purple/black table grapes
  let grapesScore = 0;
  if (
    tanBrownPotatoFgRatio <= genuineGrapeFgRatio &&
    genuineGrapeFgRatio >= 0.18 &&
    greenGrapeRatio >= 0.18 &&
    redRatio < 0.12 &&
    orangeRatio < 0.16
  ) {
    grapesScore = Math.min(1, greenGrapeRatio * 1.9 + avgSat * 0.28 - redRatio * 1.1);
  } else if (
    tanBrownPotatoFgRatio <= genuineGrapeFgRatio &&
    genuineGrapeFgRatio >= 0.18 &&
    purpleGrapeRatio >= 0.14 &&
    paperyRatio < 0.18
  ) {
    grapesScore = Math.min(1, purpleGrapeRatio * 2.5 + avgSat * 0.18 - paperyRatio * 0.7);
  } else {
    grapesScore = Math.min(0.35, grapeHueRatio * 0.75);
  }

  // Tomato: ripe crimson/scarlet red OR glossy green/orange semi-ripe crate tomatoes (rejects citrus oranges & bananas)
  let tomatoScore;
  if (crimsonRatio >= 0.15 && avgSat >= 0.42) {
    tomatoScore = Math.min(1, crimsonRatio * 2.4 + (greenYellowRatio >= 0.2 ? greenYellowRatio * 0.3 : 0));
  } else if (greenYellowRatio >= 0.4 && (orangeRatio >= 0.1 || redRatio >= 0.08) && crimsonRatio >= 0.04 && avgSat >= 0.55) {
    tomatoScore = Math.min(0.95, greenYellowRatio * 0.7 + orangeRatio * 1.1 + crimsonRatio * 1.8 + avgSat * 0.18);
  } else {
    tomatoScore = Math.min(0.4, crimsonRatio * 1.6);
  }

  return {
    extremeWhiteBlackRatio,
    lumStdDev,
    avgSat,
    colorVariance,
    edgeAvg,
    blueScreenRatio,
    tomatoScore,
    onionScore,
    grapesScore,
    tomatoRatio: Math.min(1, redRatio + (orangeRatio >= 0.1 ? greenYellowRatio * 0.4 : 0)),
    onionRatio: Math.min(1, magentaRatio + paperyRatio),
    grapesRatio: grapeHueRatio,
    redRatio,
    pureTomatoRedFgRatio,
    crimsonRatio,
    brightPureOrangeFgRatio,
    citrusOrangeYellowFgRatio,
    citrusBananaRatio,
    greenYellowRatio,
    vividGreenFgRatio,
    grapeHueRatio,
    genuineGrapeFgRatio,
    tanBrownPotatoFgRatio,
    magentaFgRatio,
  };
}

/**
 * Mandatory post-CLIP / post-classification pixel color sanity gate.
 * Blocks earthy brown/sprouting potatoes misclassified as Grapes, citrus oranges as Tomato,
 * and vivid green / bright orange-yellow produce misclassified as Onion.
 */
function validatePredictedCropPixels(predictedCrop, stats) {
  if (predictedCrop === 'Grapes') {
    if (stats.tanBrownPotatoFgRatio > stats.genuineGrapeFgRatio || stats.genuineGrapeFgRatio < 0.18) {
      return {
        valid: false,
        detectedLabel:
          stats.tanBrownPotatoFgRatio > stats.genuineGrapeFgRatio
            ? 'potatoes or earthy brown produce'
            : 'non-grape foliage or produce',
        reason:
          'Unsupported produce detected (earthy tan/brown skin or insufficient grape coloration). This APMC terminal only accepts Tomato, Onion, and Grapes.',
      };
    }
  } else if (predictedCrop === 'Tomato') {
    if (
      stats.brightPureOrangeFgRatio >= 0.2 &&
      stats.pureTomatoRedFgRatio < 0.12 &&
      stats.brightPureOrangeFgRatio > stats.pureTomatoRedFgRatio
    ) {
      return {
        valid: false,
        detectedLabel: 'oranges or citrus fruit',
        reason:
          'Unsupported produce detected (bright orange citrus coloration). This APMC terminal only accepts Tomato, Onion, and Grapes.',
      };
    }
    if (
      stats.citrusOrangeYellowFgRatio >= 0.28 &&
      stats.pureTomatoRedFgRatio < 0.08 &&
      stats.greenYellowRatio < 0.25
    ) {
      return {
        valid: false,
        detectedLabel: 'citrus or yellow fruit',
        reason:
          'Unsupported produce detected (bright yellow/orange coloration). This APMC terminal only accepts Tomato, Onion, and Grapes.',
      };
    }
  } else if (predictedCrop === 'Onion') {
    if (stats.vividGreenFgRatio >= 0.28 && stats.magentaFgRatio < 0.1) {
      return {
        valid: false,
        detectedLabel: 'green vegetables or fruit',
        reason:
          'Unsupported produce detected (vivid green coloration does not match dry onions). This APMC terminal only accepts Tomato, Onion, and Grapes.',
      };
    }
    if (stats.citrusOrangeYellowFgRatio >= 0.24 && stats.magentaFgRatio < 0.1) {
      return {
        valid: false,
        detectedLabel: 'oranges or yellow produce',
        reason:
          'Unsupported produce detected (bright citrus-orange or yellow coloration). This APMC terminal only accepts Tomato, Onion, and Grapes.',
      };
    }
  }
  return { valid: true };
}

function gradeForegroundPixels(canvas200, cropType = null) {
  const w = canvas200.width;
  const h = canvas200.height;
  const cx = Math.floor(w * 0.12);
  const cy = Math.floor(h * 0.12);
  const cw = Math.max(1, Math.floor(w * 0.76));
  const ch = Math.max(1, Math.floor(h * 0.76));

  const ctx = canvas200.getContext('2d');
  const { data } = ctx.getImageData(cx, cy, cw, ch);

  const isGrapes = String(cropType || '').toLowerCase().includes('grape');

  let fgCount = 0;
  let blemishCount = 0;
  let stemDefectCount = 0;
  let satSum = 0;
  let valSum = 0;
  let valSqSum = 0;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const { hue, sat, val } = rgbToHsv(r, g, b);

    if ((val > 0.94 && sat < 0.1) || (val < 0.08 && sat < 0.14)) continue;

    fgCount += 1;
    satSum += sat;
    valSum += val;
    valSqSum += val * val;

    if (isGrapes) {
      if (val < 0.15 && sat < 0.35) {
        blemishCount += 1;
      } else if (hue >= 15 && hue <= 42 && sat >= 0.3 && val >= 0.16 && val <= 0.46) {
        stemDefectCount += 1;
      }
    } else if (val < 0.2 && sat < 0.45) {
      blemishCount += 1;
    }
  }

  const total = Math.max(1, fgCount);
  const stemDefectRatio = isGrapes ? stemDefectCount / total : 0;
  const weightedDefectRatio =
    blemishCount / total + (stemDefectRatio >= 0.08 ? stemDefectRatio * 0.35 : 0);
  const rawBlemishPct = weightedDefectRatio * 100;
  const blemishPct = Number(Math.max(1.0, Math.min(35.0, rawBlemishPct)).toFixed(1));

  const meanVal = valSum / total;
  const valStd = Math.sqrt(Math.max(0, valSqSum / total - meanVal * meanVal));
  const colorUniformity = Math.round(Math.max(62, Math.min(98, 100 - valStd * 115)));

  const avgSatPct = Number(((satSum / total) * 100).toFixed(1));
  const rawFreshness = 62 + avgSatPct * 0.26 + colorUniformity * 0.22 - blemishPct * 1.4;
  const freshnessScore = Math.round(Math.max(45, Math.min(98, rawFreshness)));

  let aiGrade = 'Grade C';
  if (freshnessScore >= 85 && blemishPct <= 6.0) {
    aiGrade = 'Grade A';
  } else if (freshnessScore >= 70 && blemishPct <= 14.0) {
    aiGrade = 'Grade B';
  }

  return {
    blemishPct,
    blemishRatio: Number((blemishPct / 100).toFixed(3)),
    colorUniformity,
    uniformityPct: colorUniformity,
    avgSatPct,
    freshnessScore,
    aiGrade,
  };
}

export function getGradeExplanation(grade, options = {}) {
  if (options.cropName === 'Grapes' && grade !== 'Grade A') {
    return 'Minor berry softening or stem browning detected — recommend prompt high-humidity cold storage or dispatch.';
  }
  if (grade === 'Grade A') {
    return 'Healthy skin color, minimal surface blemishes — eligible for full cold-chain storage.';
  }
  if (grade === 'Grade B') {
    return 'Moderate surface variation — suitable for medium-duration cold storage or wholesale processing.';
  }
  return 'Elevated surface blemish ratio — recommended for priority local mandi dispatch rather than extended storage.';
}

export function recalculateScanForCrop(existingScan, targetCropName) {
  if (!existingScan || (!existingScan.isCrop && !existingScan.accepted)) return existingScan;
  const config = getCropConfig(targetCropName);
  const spec = CROP_SPECS[config.name] || CROP_SPECS.Tomato;
  const aiGrade = existingScan.aiGrade || existingScan.grade || 'Grade A';
  const gradeFactor = aiGrade === 'Grade A' ? 1.0 : aiGrade === 'Grade B' ? 0.72 : 0.42;

  const coldShelfDays = Math.max(
    3,
    Math.round(spec.coldShelfDays * gradeFactor * (0.78 + (existingScan.freshnessScore || 85) / 450))
  );
  const ambientShelfDays = Math.max(2, Math.round(spec.ambientShelfDays * gradeFactor));

  return {
    ...existingScan,
    crop: config.name,
    cropType: config.name,
    cropName: config.name,
    variety: config.variety,
    optimalTemp: spec.optimalTemp,
    optimalHumidity: spec.optimalHumidity,
    humidity: spec.optimalHumidity,
    ambientShelfDays,
    coldShelfDays,
    shelfLifeDays: coldShelfDays,
    shelfLifeCold: coldShelfDays,
    gradeExplanation: getGradeExplanation(aiGrade, {
      cropName: config.name,
    }),
  };
}

/**
 * Presentation-safe Canvas HSV Color & Texture Analyzer fallback.
 * Never depends on external ImageNet models or labels.
 */
function runCanvasHsvFallback(canvas200, preStats, photoDataUrl, natW, natH, fileMeta, onProgress, startTime) {
  emitProgress(onProgress, 2, 'Running Canvas HSV color & texture classification...');

  // Guard against blue/screen UI screenshots, high-contrast documents, and wide landscapes/selfies
  if (preStats.blueScreenRatio > 0.38 && preStats.redRatio < 0.12 && preStats.grapesScore < 0.42) {
    return {
      accepted: false,
      isCrop: false,
      isValidCrop: false,
      stageFailed: 'canvas_hsv_noncrop',
      detectedLabel: 'Screen or cool-toned non-crop image',
      confidence: 92,
      reason: 'Screen, UI, or non-produce image detected. Only real Tomato, Onion, and Grapes harvest photos are accepted.',
      photoDataUrl,
    };
  }

  if (preStats.extremeWhiteBlackRatio > 0.45 && preStats.avgSat < 0.22) {
    return {
      accepted: false,
      isCrop: false,
      isValidCrop: false,
      stageFailed: 'canvas_hsv_document',
      detectedLabel: 'Document or monochrome graphic',
      confidence: 94,
      reason: 'Document, text screenshot, or monochrome image detected. Please upload a real Tomato, Onion, or Grapes harvest photo.',
      photoDataUrl,
    };
  }

  if (
    preStats.extremeWhiteBlackRatio > 0.18 &&
    preStats.avgSat < 0.45 &&
    preStats.grapeHueRatio < 0.18 &&
    preStats.onionRatio < 0.12 &&
    preStats.redRatio < 0.12
  ) {
    return {
      accepted: false,
      isCrop: false,
      isValidCrop: false,
      stageFailed: 'canvas_hsv_scene',
      detectedLabel: 'Non-produce outdoor scene or background',
      confidence: 88,
      reason: 'Could not verify this image as a close-up of fresh Tomato, Onion, or Grapes harvest.',
      photoDataUrl,
    };
  }

  // Reject earthy tan/brown potatoes (including sprouting potatoes), citrus oranges, and bananas
  if (
    preStats.tanBrownPotatoFgRatio >= 0.28 &&
    preStats.pureTomatoRedFgRatio < 0.1 &&
    preStats.magentaFgRatio < 0.08 &&
    preStats.genuineGrapeFgRatio < 0.28
  ) {
    return {
      accepted: false,
      isCrop: false,
      isValidCrop: false,
      stageFailed: 'canvas_hsv_potato_or_root',
      detectedLabel: 'potatoes or earthy root produce',
      confidence: 91,
      reason: 'Unsupported produce detected (potatoes or earthy brown produce). This APMC terminal only accepts Tomato, Onion, and Grapes.',
      photoDataUrl,
    };
  }

  if (
    preStats.citrusBananaRatio >= 0.25 &&
    preStats.crimsonRatio < 0.08 &&
    preStats.grapesScore < 0.45 &&
    preStats.onionScore < 0.45
  ) {
    return {
      accepted: false,
      isCrop: false,
      isValidCrop: false,
      stageFailed: 'canvas_hsv_unsupported_fruit',
      detectedLabel: 'Non-supported fruit or produce',
      confidence: 90,
      reason: 'Unsupported produce detected (such as orange, banana, apple, or potato). This APMC terminal only accepts Tomato, Onion, and Grapes.',
      photoDataUrl,
    };
  }

  const candidates = [
    { crop: 'Tomato', score: preStats.tomatoScore },
    { crop: 'Onion', score: preStats.onionScore },
    { crop: 'Grapes', score: preStats.grapesScore },
  ].sort((a, b) => b.score - a.score);

  const winner = candidates[0];
  if (!winner || winner.score < 0.42 || preStats.edgeAvg < 2.2) {
    return {
      accepted: false,
      isCrop: false,
      isValidCrop: false,
      stageFailed: 'canvas_hsv_unmatched',
      detectedLabel: 'Unverified non-produce subject',
      confidence: Math.max(55, Math.round((1 - (winner?.score || 0)) * 100)),
      reason: 'Photo does not match Tomato, Onion, or Grapes harvest characteristics. Please upload a clear produce photograph.',
      photoDataUrl,
    };
  }

  const fallbackSanity = validatePredictedCropPixels(winner.crop, preStats);
  if (!fallbackSanity.valid) {
    return {
      accepted: false,
      isCrop: false,
      isValidCrop: false,
      stageFailed: 'canvas_hsv_sanity_gate',
      detectedLabel: fallbackSanity.detectedLabel,
      confidence: 90,
      reason: fallbackSanity.reason,
      photoDataUrl,
    };
  }

  emitProgress(onProgress, 3, 'Measuring pixel freshness, blemishes & grade...');
  const gradeStats = gradeForegroundPixels(canvas200, winner.crop);
  const matchPct = Math.min(96, Math.max(74, Math.round(winner.score * 100)));
  const endTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const scanDurationMs = Math.round(endTime - startTime);

  const baseScan = {
    accepted: true,
    isCrop: true,
    isValidCrop: true,
    grade: gradeStats.aiGrade,
    aiGrade: gradeStats.aiGrade,
    freshnessScore: gradeStats.freshnessScore,
    blemishPct: gradeStats.blemishPct,
    blemishRatio: gradeStats.blemishRatio,
    colorUniformity: gradeStats.colorUniformity,
    uniformityPct: gradeStats.uniformityPct,
    avgSatPct: gradeStats.avgSatPct,
    confidence: matchPct,
    detectedLabel: `${winner.crop} (${matchPct}% Canvas HSV match)`,
    photoDataUrl,
    photoUrl: photoDataUrl,
    fileName: fileMeta.fileName || 'uploaded-crop.jpg',
    resolution: `${natW}×${natH}px`,
    scanDurationMs,
    pixelMetrics: {
      tomatoRatio: preStats.tomatoRatio,
      onionRatio: preStats.onionRatio,
      grapesRatio: preStats.grapesRatio,
      blemishRatio: gradeStats.blemishRatio,
    },
    aiMeta: {
      engine: 'Canvas HSV Color & Texture Engine',
      backend: 'Canvas',
      latencyMs: scanDurationMs,
      clipMatchPct: matchPct,
      embeddingMatchPct: matchPct,
      topSignals: [winner.crop],
    },
    scannedAt: new Date().toISOString(),
  };

  return recalculateScanForCrop(baseScan, winner.crop);
}

/**
 * Primary Split CLIP Zero-Shot Vision + Deterministic Canvas HSV Fallback Engine
 */
export async function analyzeCropImage(imageElementOrDataUrl, onProgress = null, fileMeta = {}) {
  const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();

  if (!imageElementOrDataUrl) {
    return {
      accepted: false,
      isCrop: false,
      isValidCrop: false,
      stageFailed: 'preflight',
      detectedLabel: 'No image',
      confidence: 0,
      reason: 'No image provided for verification.',
    };
  }

  emitProgress(onProgress, 1, 'Checking image size, texture & preparing 224×224 frame...');
  let imgEl = imageElementOrDataUrl;
  if (typeof imageElementOrDataUrl === 'string') {
    imgEl = await loadImageFromUrl(imageElementOrDataUrl);
  }

  const natW = imgEl.naturalWidth || imgEl.width || 0;
  const natH = imgEl.naturalHeight || imgEl.height || 0;

  if (natW < 64 || natH < 64) {
    return {
      accepted: false,
      isCrop: false,
      isValidCrop: false,
      stageFailed: 'preflight',
      detectedLabel: 'Tiny / corrupt image',
      confidence: 99,
      reason: 'Uploaded image is smaller than 64×64px or invalid. Please upload a clear photograph of Tomato, Onion, or Grapes harvest.',
    };
  }

  const uploadScale = natW > 640 ? 640 / natW : 1;
  const uploadCanvas = document.createElement('canvas');
  uploadCanvas.width = Math.max(1, Math.round(natW * uploadScale));
  uploadCanvas.height = Math.max(1, Math.round(natH * uploadScale));
  uploadCanvas.getContext('2d').drawImage(imgEl, 0, 0, uploadCanvas.width, uploadCanvas.height);
  const photoDataUrl = uploadCanvas.toDataURL('image/jpeg', 0.85);

  const canvas224 = document.createElement('canvas');
  canvas224.width = 224;
  canvas224.height = 224;
  canvas224.getContext('2d').drawImage(imgEl, 0, 0, 224, 224);

  const canvas200 = document.createElement('canvas');
  canvas200.width = 200;
  canvas200.height = 200;
  canvas200.getContext('2d').drawImage(imgEl, 0, 0, 200, 200);

  const preStats = analyzeCanvasHsvAndTexture(canvas200);

  if (
    (preStats.extremeWhiteBlackRatio > 0.88 && preStats.colorVariance < 14) ||
    (preStats.lumStdDev < 0.045 && preStats.avgSat < 0.08) ||
    preStats.colorVariance < 10 ||
    preStats.edgeAvg < 1.8
  ) {
    return {
      accepted: false,
      isCrop: false,
      isValidCrop: false,
      stageFailed: 'preflight',
      detectedLabel: 'Blank or flat synthetic image',
      confidence: 99,
      reason: 'Image appears blank, near-uniform, or synthetic with no organic produce texture. Please upload a real Tomato, Onion, or Grapes harvest photo.',
      photoDataUrl,
    };
  }

  // Stage 2: Split CLIP Zero-Shot Classification (with clean timeout fallback to Canvas HSV)
  try {
    if (clipTimedOut && modelState !== 'ready') {
      throw new Error('CLIP model unavailable in offline/slow session; using Canvas HSV analyzer');
    }
    emitProgress(onProgress, 2, 'Running CLIP zero-shot vision classification...');
    const { backend, processor, visionModel, cachedTextEmbeddings } = await Promise.race([
      getSplitClipEngine(onProgress),
      new Promise((_, reject) =>
        setTimeout(() => {
          clipTimedOut = true;
          notifyWarmupState('fallback');
          reject(new Error('CLIP engine initialization timed out'));
        }, CLIP_LOAD_TIMEOUT_MS)
      ),
    ]);

    const rawImg = RawImage.fromCanvas(canvas224);
    const imageInputs = await processor(rawImg);
    const { image_embeds } = await visionModel(imageInputs);
    const normImageEmbed = normalizeVector(image_embeds.data);

    const logits = cachedTextEmbeddings.map(
      (textEmbed) => dotProduct(normImageEmbed, textEmbed) * 100.0
    );
    const probs = softmaxLogits(logits);

    // Compare winning single prompt vs single prompt (never sum multiple prompt probabilities)
    const results = CLIP_LABELS.map((meta, idx) => ({
      ...meta,
      score: probs[idx] || 0,
    })).sort((a, b) => b.score - a.score);

    const topPrompt = results[0];
    const topSupportedPrompt = results.find((item) => item.accepted && item.crop);
    const topUnsupportedPrompt = results.find((item) => !item.accepted);

    if (
      !topPrompt ||
      !topPrompt.accepted ||
      !topSupportedPrompt ||
      topSupportedPrompt.score < 0.45 ||
      (topUnsupportedPrompt && topSupportedPrompt.score < topUnsupportedPrompt.score * 1.45)
    ) {
      const rejectedItem = !topPrompt?.accepted ? topPrompt : topUnsupportedPrompt;
      const detectedLabel = rejectedItem?.shortName || 'unsupported produce';
      const pct = Math.max(55, Math.min(99, Math.round((rejectedItem?.score || 0) * 100)));
      const reason =
        !topPrompt?.accepted ||
        (topUnsupportedPrompt && topSupportedPrompt && topSupportedPrompt.score < topUnsupportedPrompt.score * 1.45)
          ? `Unsupported produce detected (${detectedLabel}). This APMC terminal only accepts Tomato, Onion, and Grapes.`
          : `Could not verify this photo as Tomato, Onion, or Grapes (${Math.round(
              (topSupportedPrompt?.score || 0) * 100
            )}% confidence). This APMC terminal only accepts Tomato, Onion, and Grapes.`;

      return {
        accepted: false,
        isCrop: false,
        isValidCrop: false,
        stageFailed: 'clip_zeroshot',
        detectedLabel,
        confidence: pct,
        reason,
        photoDataUrl,
      };
    }

    const winnerCrop = topSupportedPrompt.crop;

    // Mandatory Post-CLIP Pixel Color Sanity Gate
    const pixelSanity = validatePredictedCropPixels(winnerCrop, preStats);
    if (!pixelSanity.valid) {
      return {
        accepted: false,
        isCrop: false,
        isValidCrop: false,
        stageFailed: 'pixel_color_sanity_gate',
        detectedLabel: pixelSanity.detectedLabel,
        confidence: 92,
        reason: pixelSanity.reason,
        photoDataUrl,
      };
    }

    // Stage 3: Pixel Freshness, Blemish & Color Uniformity Grading
    emitProgress(onProgress, 3, 'Measuring pixel freshness, blemishes & grade...');
    const gradeStats = gradeForegroundPixels(canvas200, winnerCrop);
    const clipMatchPct = Math.min(99, Math.round(topSupportedPrompt.score * 100));
    const endTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const scanDurationMs = Math.round(endTime - startTime);
    const topSignals = results
      .filter((item) => item.crop === winnerCrop)
      .slice(0, 2)
      .map((item) => item.text);

    const baseScan = {
      accepted: true,
      isCrop: true,
      isValidCrop: true,
      grade: gradeStats.aiGrade,
      aiGrade: gradeStats.aiGrade,
      freshnessScore: gradeStats.freshnessScore,
      blemishPct: gradeStats.blemishPct,
      blemishRatio: gradeStats.blemishRatio,
      colorUniformity: gradeStats.colorUniformity,
      uniformityPct: gradeStats.uniformityPct,
      avgSatPct: gradeStats.avgSatPct,
      confidence: clipMatchPct,
      detectedLabel: `${winnerCrop} (${clipMatchPct}% CLIP match)`,
      photoDataUrl,
      photoUrl: photoDataUrl,
      fileName: fileMeta.fileName || 'uploaded-crop.jpg',
      resolution: `${natW}×${natH}px`,
      scanDurationMs,
      pixelMetrics: {
        tomatoRatio: preStats.tomatoRatio,
        onionRatio: preStats.onionRatio,
        grapesRatio: preStats.grapesRatio,
        blemishRatio: gradeStats.blemishRatio,
      },
      aiMeta: {
        engine: `CLIP Zero-Shot (${backend})`,
        backend,
        latencyMs: scanDurationMs,
        clipMatchPct,
        embeddingMatchPct: clipMatchPct,
        topSignals,
      },
      scannedAt: new Date().toISOString(),
    };

    return recalculateScanForCrop(baseScan, winnerCrop);
  } catch (clipErr) {
    console.warn('CLIP vision unavailable, using Canvas HSV analyzer:', clipErr?.message || clipErr);
    return runCanvasHsvFallback(
      canvas200,
      preStats,
      photoDataUrl,
      natW,
      natH,
      fileMeta,
      onProgress,
      startTime
    );
  }
}

export async function analyzeUploadedCropImage(imgElement, fileMeta = {}, onProgress = null) {
  return analyzeCropImage(imgElement, onProgress, fileMeta);
}
