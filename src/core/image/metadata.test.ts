import { describe, expect, it } from "vitest";
import { inspectMetadata } from "./metadata";

const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
const u16 = (n: number) => [n & 0xff, n >> 8];
const u32 = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, n >>> 24];
const be32 = (n: number) => [n >>> 24, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];

/** Little-endian TIFF: IFD0 { Make="Apple", GPS pointer } → GPS IFD { GPSLatitude }. */
function exifBlock(): number[] {
  const ifd0 = 8;
  const ifd0Size = 2 + 2 * 12 + 4;
  const gps = ifd0 + ifd0Size;
  const gpsSize = 2 + 12 + 4;
  const make = gps + gpsSize;
  return [
    ...ascii("II"), ...u16(42), ...u32(ifd0),
    ...u16(2),
    ...u16(0x010f), ...u16(2), ...u32(6), ...u32(make),
    ...u16(0x8825), ...u16(4), ...u32(1), ...u32(gps),
    ...u32(0),
    ...u16(1),
    ...u16(0x0002), ...u16(5), ...u32(3), ...u32(0),
    ...u32(0),
    ...ascii("Apple\0"),
  ];
}

function jpegWithExif(): Uint8Array {
  const payload = [...ascii("Exif\0\0"), ...exifBlock()];
  const len = payload.length + 2;
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe1, len >> 8, len & 0xff, ...payload, 0xff, 0xda, 0, 2, 0xff, 0xd9]);
}

function pngWithXmp(): Uint8Array {
  const chunk = (type: string, data: number[]) => [...be32(data.length), ...ascii(type), ...data, 0, 0, 0, 0];
  const xmp = [...ascii("XML:com.adobe.xmp"), 0, 0, 0, 0, 0, ...ascii("<exif:UserComment>Screenshot</exif:UserComment>")];
  return new Uint8Array([0x89, ...ascii("PNG\r\n"), 0x1a, 0x0a, ...chunk("IHDR", new Array(13).fill(0)), ...chunk("iTXt", xmp), ...chunk("IEND", [])]);
}

describe("inspectMetadata", () => {
  it("finds device and GPS location in JPEG EXIF", () => {
    const report = inspectMetadata(jpegWithExif());
    expect(report.container).toBe("jpeg");
    expect(report.entries.map((e) => e.label)).toEqual(["Device: Apple", "GPS location"]);
  });

  it("finds macOS screenshot XMP in PNG", () => {
    const report = inspectMetadata(pngWithXmp());
    expect(report.container).toBe("png");
    expect(report.entries).toEqual([{ kind: "xmp", label: "XMP metadata (screenshot info)" }]);
  });

  it("reports nothing for a bare PNG and survives garbage", () => {
    expect(inspectMetadata(new Uint8Array([0x89, ...ascii("PNG\r\n"), 0x1a, 0x0a])).entries).toEqual([]);
    expect(inspectMetadata(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff, 1, 2, 3])).container).toBe("jpeg");
  });
});
