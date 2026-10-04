import type { RawFinding, Severity } from "../types";

interface DetectedBarcode {
  rawValue: string;
  format: string;
  boundingBox: DOMRectReadOnly;
}

interface BarcodeDetectorLike {
  detect(source: ImageBitmapSource): Promise<DetectedBarcode[]>;
}

interface BarcodeDetectorCtor {
  new (opts: { formats: string[] }): BarcodeDetectorLike;
  getSupportedFormats(): Promise<string[]>;
}

const FORMATS = ["qr_code", "aztec", "data_matrix", "pdf417"];

function classify(value: string): { severity: Severity; reason: string } {
  if (/^otpauth:/i.test(value)) return { severity: "high", reason: "QR code containing a 2FA secret" };
  if (/^WIFI:/i.test(value)) return { severity: "high", reason: "QR code containing a Wi-Fi password" };
  if (/^upi:/i.test(value)) return { severity: "high", reason: "UPI payment QR code" };
  if (/^https?:\/\//i.test(value)) {
    const host = value.replace(/^https?:\/\//i, "").split(/[/?#]/)[0];
    return { severity: "medium", reason: `QR code linking to ${host}` };
  }
  return { severity: "medium", reason: "QR code / barcode" };
}

/**
 * QR codes and 2D barcodes, via the browser's built-in (on-device) BarcodeDetector.
 * Unsupported browsers simply return nothing.
 */
export async function detectCodes(source: ImageBitmap): Promise<RawFinding[]> {
  const Detector = (globalThis as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  if (!Detector) return [];
  try {
    const supported = await Detector.getSupportedFormats();
    const formats = FORMATS.filter((f) => supported.includes(f));
    if (!formats.length) return [];
    const codes = await new Detector({ formats }).detect(source);
    return codes.map((c) => ({
      type: "qr_code",
      confidence: 0.99,
      text: c.rawValue,
      boundingBox: { x: c.boundingBox.x, y: c.boundingBox.y, width: c.boundingBox.width, height: c.boundingBox.height },
      ...classify(c.rawValue),
    }));
  } catch {
    return [];
  }
}
