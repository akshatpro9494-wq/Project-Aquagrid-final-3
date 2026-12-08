import type { LocalizedText } from '../data/types';

/**
 * Baseline emergency survival water norms (litres per person per day),
 * aligned with standard 15 L/person/day Sphere/WHO minimum emergency guidance.
 */
export const EMERGENCY_WATER_NORMS = {
  drinkingLPerPersonPerDay: 3,
  cookingLPerPersonPerDay: 3,
  hygieneLPerPersonPerDay: 9,
  infantBufferLPerDay: 5,
  elderlyBufferLPerDay: 3,
  medicalBufferLPerDay: 7,
  safetyMarginMultiplier: 1.15,
} as const;

export interface HouseholdWaterInput {
  /** Number of people in the household (`>= 1`). */
  householdSize: number;
  /** Expected or planned outage duration in hours (`>= 1`). */
  outageHours: number;
  /** Current household water reserve in litres (`>= 0`). */
  storedLitres: number;
  hasInfants: boolean;
  hasElderly: boolean;
  hasMedicalNeed: boolean;
}

export interface NormalizedHouseholdWaterInput extends HouseholdWaterInput {
  provenance: 'USER_ENTERED';
}

export interface HouseholdWaterBreakdown {
  drinkingL: number;
  cookingL: number;
  hygieneL: number;
  infantBufferL: number;
  elderlyBufferL: number;
  medicalBufferL: number;
  specialNeedsBufferL: number;
  totalRequiredL: number;
  perPersonPerDayBaseL: number;
  provenance: 'MODEL_OUTPUT';
}

export type HouseholdReserveStatus = 'sufficient_for_window' | 'tight' | 'deficit';

export type ConservationTipKey =
  | 'prioritize_drinking_cooking'
  | 'verify_and_treat_before_drinking'
  | 'reuse_greywater_flushing'
  | 'pause_non_essential_washing'
  | 'cover_clean_storage_containers'
  | 'protect_infant_water_supply'
  | 'support_elderly_hydration'
  | 'reserve_medical_sanitation_water'
  | 'plan_early_refill';

export interface ConservationTip {
  key: ConservationTipKey;
  text: LocalizedText;
}

export interface HouseholdWaterResult {
  inputs: NormalizedHouseholdWaterInput;
  breakdown: HouseholdWaterBreakdown;
  storedLitres: number;
  storedLitresProvenance: 'USER_ENTERED';
  /** Positive = surplus above minimum requirement; negative = deficit. */
  netBalanceL: number;
  surplusL: number;
  deficitL: number;
  /** Recommended reserve target including a 15% contingency buffer. */
  recommendedReserveTargetL: number;
  hourlyConsumptionL: number;
  estimatedHoursRemaining: number;
  reserveStatus: HouseholdReserveStatus;
  conservationTipKeys: ConservationTipKey[];
  conservationTips: ConservationTip[];
  /** Reminder that calculations do not certify water quality or safety to drink. */
  safetyNotice: LocalizedText;
  provenance: 'MODEL_OUTPUT';
}

const TIP_CATALOG: Record<ConservationTipKey, LocalizedText> = {
  prioritize_drinking_cooking: {
    en: 'Set aside drinking and cooking water first in clearly labelled closed containers.',
    hi: 'पीने और खाना पकाने का पानी पहले अलग साफ और ढके बर्तनों में रखें।',
  },
  verify_and_treat_before_drinking: {
    en: 'Do not assume stored or newly restored tap water is safe to drink; boil or treat according to official health guidance if unsure.',
    hi: 'संग्रहित या नई आई सप्लाई के पानी को बिना जांच के पीने योग्य न मानें; संदेह होने पर उबालकर या आधिकारिक सलाह के अनुसार शुद्ध करें।',
  },
  reuse_greywater_flushing: {
    en: 'Reuse rinse water from vegetables or washing for toilet flushing and mopping.',
    hi: 'सब्जियां या बर्तन धोने का बचा पानी शौचालय और फर्श की सफाई में दोबारा उपयोग करें।',
  },
  pause_non_essential_washing: {
    en: 'Defer laundry, vehicle washing, and outdoor watering until supply is officially confirmed.',
    hi: 'कपड़े धोने, वाहन धोने और बगीचे में पानी देने जैसे गैर-जरूरी काम आपूर्ति की पुष्टि होने तक टालें।',
  },
  cover_clean_storage_containers: {
    en: 'Keep buckets and drums covered tightly and use a clean ladle instead of dipping hands.',
    hi: 'बाल्टियों और ड्रमों को कसकर ढककर रखें और हाथ डालने के बजाय साफ डोंगे का उपयोग करें।',
  },
  protect_infant_water_supply: {
    en: 'Maintain a dedicated sealed reserve for infant feeding and bottle hygiene.',
    hi: 'शिशु के आहार और बोतल की सफाई के लिए अलग सीलबंद पानी का भंडार रखें।',
  },
  support_elderly_hydration: {
    en: 'Keep drinking water easily reachable for elderly family members to prevent dehydration.',
    hi: 'बुजुर्ग सदस्यों के लिए पीने का पानी आसानी से उपलब्ध रखें ताकि निर्जलीकरण न हो।',
  },
  reserve_medical_sanitation_water: {
    en: 'Protect an untouched reserve for medication, wound care, and critical hygiene needs.',
    hi: 'दवाइयों, घाव की सफाई और आवश्यक चिकित्सा स्वच्छता के लिए अलग पानी सुरक्षित रखें।',
  },
  plan_early_refill: {
    en: 'Your current storage is below the outage window estimate; coordinate community refill or request a municipal tanker early.',
    hi: 'आपका वर्तमान भंडारण अनुमानित आवश्यकता से कम है; समय रहते सामुदायिक भराव या नगर निगम टैंकर का समन्वय करें।',
  },
};

export const DEFAULT_HOUSEHOLD_WATER_INPUT: HouseholdWaterInput = {
  householdSize: 4,
  outageHours: 24,
  storedLitres: 60,
  hasInfants: false,
  hasElderly: false,
  hasMedicalNeed: false,
};

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function sanitizeNumber(value: number, min: number, fallback: number): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(min, value);
}

/**
 * Calculate household emergency water needs, net surplus/deficit, estimated storage duration,
 * and tailored bilingual conservation tips.
 */
export function calculateHouseholdWater(
  input: HouseholdWaterInput,
): HouseholdWaterResult {
  const householdSize = Math.max(
    1,
    Math.round(sanitizeNumber(input.householdSize, 1, 1)),
  );
  const outageHours = sanitizeNumber(input.outageHours, 1, 1);
  const storedLitres = sanitizeNumber(input.storedLitres, 0, 0);
  const hasInfants = Boolean(input.hasInfants);
  const hasElderly = Boolean(input.hasElderly);
  const hasMedicalNeed = Boolean(input.hasMedicalNeed);

  const days = outageHours / 24;
  const drinkingL = roundTo(
    householdSize * EMERGENCY_WATER_NORMS.drinkingLPerPersonPerDay * days,
    2,
  );
  const cookingL = roundTo(
    householdSize * EMERGENCY_WATER_NORMS.cookingLPerPersonPerDay * days,
    2,
  );
  const hygieneL = roundTo(
    householdSize * EMERGENCY_WATER_NORMS.hygieneLPerPersonPerDay * days,
    2,
  );

  const infantBufferL = hasInfants
    ? roundTo(EMERGENCY_WATER_NORMS.infantBufferLPerDay * days, 2)
    : 0;
  const elderlyBufferL = hasElderly
    ? roundTo(EMERGENCY_WATER_NORMS.elderlyBufferLPerDay * days, 2)
    : 0;
  const medicalBufferL = hasMedicalNeed
    ? roundTo(EMERGENCY_WATER_NORMS.medicalBufferLPerDay * days, 2)
    : 0;

  const specialNeedsBufferL = roundTo(
    infantBufferL + elderlyBufferL + medicalBufferL,
    2,
  );
  const totalRequiredL = roundTo(
    drinkingL + cookingL + hygieneL + specialNeedsBufferL,
    2,
  );

  const netBalanceL = roundTo(storedLitres - totalRequiredL, 2);
  const surplusL = roundTo(Math.max(0, netBalanceL), 2);
  const deficitL = roundTo(Math.max(0, -netBalanceL), 2);
  const recommendedReserveTargetL = Math.ceil(
    totalRequiredL * EMERGENCY_WATER_NORMS.safetyMarginMultiplier,
  );

  const hourlyConsumptionL = roundTo(totalRequiredL / outageHours, 4);
  const estimatedHoursRemaining =
    hourlyConsumptionL > 0 ? roundTo(storedLitres / hourlyConsumptionL, 2) : 0;

  let reserveStatus: HouseholdReserveStatus;
  if (netBalanceL < 0) {
    reserveStatus = 'deficit';
  } else if (storedLitres < recommendedReserveTargetL) {
    reserveStatus = 'tight';
  } else {
    reserveStatus = 'sufficient_for_window';
  }

  const tipKeys: ConservationTipKey[] = [
    'prioritize_drinking_cooking',
    'verify_and_treat_before_drinking',
    'cover_clean_storage_containers',
  ];

  if (reserveStatus === 'deficit' || reserveStatus === 'tight') {
    tipKeys.push('plan_early_refill');
    tipKeys.push('pause_non_essential_washing');
    tipKeys.push('reuse_greywater_flushing');
  } else {
    tipKeys.push('reuse_greywater_flushing');
  }

  if (hasInfants) {
    tipKeys.push('protect_infant_water_supply');
  }
  if (hasElderly) {
    tipKeys.push('support_elderly_hydration');
  }
  if (hasMedicalNeed) {
    tipKeys.push('reserve_medical_sanitation_water');
  }

  const uniqueTipKeys = Array.from(new Set(tipKeys));
  const conservationTips: ConservationTip[] = uniqueTipKeys.map((key) => ({
    key,
    text: TIP_CATALOG[key],
  }));

  return {
    inputs: {
      householdSize,
      outageHours,
      storedLitres,
      hasInfants,
      hasElderly,
      hasMedicalNeed,
      provenance: 'USER_ENTERED',
    },
    breakdown: {
      drinkingL,
      cookingL,
      hygieneL,
      infantBufferL,
      elderlyBufferL,
      medicalBufferL,
      specialNeedsBufferL,
      totalRequiredL,
      perPersonPerDayBaseL:
        EMERGENCY_WATER_NORMS.drinkingLPerPersonPerDay +
        EMERGENCY_WATER_NORMS.cookingLPerPersonPerDay +
        EMERGENCY_WATER_NORMS.hygieneLPerPersonPerDay,
      provenance: 'MODEL_OUTPUT',
    },
    storedLitres,
    storedLitresProvenance: 'USER_ENTERED',
    netBalanceL,
    surplusL,
    deficitL,
    recommendedReserveTargetL,
    hourlyConsumptionL,
    estimatedHoursRemaining,
    reserveStatus,
    conservationTipKeys: uniqueTipKeys,
    conservationTips,
    safetyNotice: {
      en: 'Modeled quantity estimate only. AquaGrid cannot verify tap supply or certify water safe to drink.',
      hi: 'यह केवल अनुमानित मात्रा की गणना है। AquaGrid नल आपूर्ति की पुष्टि नहीं करता और न ही पानी के पीने योग्य होने का प्रमाण देता है।',
    },
    provenance: 'MODEL_OUTPUT',
  };
}
