export interface ModelProfile {
  id: string;
  det: string;
  rec: string;
  /** Longest side of the detection input. Higher finds smaller text, costs more time. */
  detMaxSide: number;
}

export const MODEL_PROFILES: Record<string, ModelProfile> = {
  "v6-tiny": { id: "v6-tiny", det: "PP-OCRv6_tiny_det", rec: "PP-OCRv6_tiny_rec", detMaxSide: 2560 },
  "v6-tiny-en": { id: "v6-tiny-en", det: "PP-OCRv6_tiny_det", rec: "en_PP-OCRv5_mobile_rec", detMaxSide: 2560 },
  "v6-small": { id: "v6-small", det: "PP-OCRv6_small_det", rec: "PP-OCRv6_small_rec", detMaxSide: 2560 },
};

export const DEFAULT_PROFILE = MODEL_PROFILES["v6-tiny"];
