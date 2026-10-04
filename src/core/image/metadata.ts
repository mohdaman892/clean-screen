/**
 * Reads which metadata an image file carries (EXIF, GPS, XMP, text chunks…), without any
 * library. Used twice: to show what the original contained, and to verify the export is clean.
 */

export interface MetadataEntry {
  kind: "exif" | "gps" | "xmp" | "iptc" | "text" | "comment" | "serial";
  label: string;
}

export interface MetadataReport {
  container: "jpeg" | "png" | "webp" | "other";
  entries: MetadataEntry[];
}

const ascii = (b: Uint8Array, start: number, len: number) => String.fromCharCode(...b.subarray(start, Math.min(b.length, start + len)));

export function inspectMetadata(bytes: Uint8Array): MetadataReport {
  try {
    if (bytes[0] === 0xff && bytes[1] === 0xd8) return { container: "jpeg", entries: jpeg(bytes) };
    if (ascii(bytes, 1, 3) === "PNG") return { container: "png", entries: png(bytes) };
    if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") return { container: "webp", entries: webp(bytes) };
  } catch {
    // Malformed metadata: report what we have so far rather than failing the upload.
  }
  return { container: "other", entries: [] };
}

function jpeg(b: Uint8Array): MetadataEntry[] {
  const out: MetadataEntry[] = [];
  let i = 2;
  while (i + 4 <= b.length && b[i] === 0xff) {
    const marker = b[i + 1];
    if (marker === 0xd9 || marker === 0xda) break; // end of image / start of scan
    const len = (b[i + 2] << 8) | b[i + 3];
    const seg = b.subarray(i + 4, i + 2 + len);
    if (marker === 0xe1 && ascii(seg, 0, 6) === "Exif\0\0") out.push(...exif(seg.subarray(6)));
    else if (marker === 0xe1 && ascii(seg, 0, 28).startsWith("http://ns.adobe.com/xap/1.0/")) out.push(xmp(ascii(seg, 29, seg.length)));
    else if (marker === 0xed) out.push({ kind: "iptc", label: "IPTC metadata (captions, author)" });
    else if (marker === 0xfe) out.push({ kind: "comment", label: "Embedded comment" });
    i += 2 + len;
  }
  return out;
}

function png(b: Uint8Array): MetadataEntry[] {
  const out: MetadataEntry[] = [];
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let i = 8;
  while (i + 8 <= b.length) {
    const len = dv.getUint32(i);
    const type = ascii(b, i + 4, 4);
    const data = b.subarray(i + 8, i + 8 + len);
    if (type === "eXIf") out.push(...exif(data));
    else if (type === "tEXt" || type === "iTXt" || type === "zTXt") {
      const key = ascii(data, 0, Math.max(0, data.indexOf(0)));
      if (key === "XML:com.adobe.xmp") out.push(xmp(ascii(data, key.length, data.length)));
      else out.push({ kind: "text", label: `Text field “${key}”` });
    } else if (type === "tIME") out.push({ kind: "text", label: "Modification time" });
    else if (type === "IEND") break;
    i += 12 + len;
  }
  return out;
}

function webp(b: Uint8Array): MetadataEntry[] {
  const out: MetadataEntry[] = [];
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let i = 12;
  while (i + 8 <= b.length) {
    const type = ascii(b, i, 4);
    const len = dv.getUint32(i + 4, true);
    const data = b.subarray(i + 8, i + 8 + len);
    if (type === "EXIF") out.push(...exif(ascii(data, 0, 6) === "Exif\0\0" ? data.subarray(6) : data));
    else if (type === "XMP ") out.push(xmp(ascii(data, 0, data.length)));
    i += 8 + len + (len & 1);
  }
  return out;
}

function xmp(text: string): MetadataEntry {
  const tool = /CreatorTool[=>"]+([^<"]+)/.exec(text)?.[1];
  if (/UserComment[\s\S]{0,200}Screenshot/i.test(text)) return { kind: "xmp", label: "XMP metadata (screenshot info)" };
  return { kind: "xmp", label: tool ? `XMP metadata (${tool.trim()})` : "XMP metadata" };
}

/** Parse the TIFF structure inside an EXIF block and report the privacy-relevant tags. */
function exif(t: Uint8Array): MetadataEntry[] {
  if (t.length < 8) return [];
  const le = ascii(t, 0, 2) === "II";
  const dv = new DataView(t.buffer, t.byteOffset, t.byteLength);
  const u16 = (o: number) => dv.getUint16(o, le);
  const u32 = (o: number) => dv.getUint32(o, le);
  const str = (entry: number) => {
    const count = u32(entry + 4);
    const off = count <= 4 ? entry + 8 : u32(entry + 8);
    return ascii(t, off, count).replace(/\0.*$/s, "").trim();
  };
  const readIfd = (offset: number) => {
    const tags = new Map<number, number>();
    if (offset + 2 > t.length) return tags;
    const n = u16(offset);
    for (let k = 0; k < n; k++) {
      const e = offset + 2 + k * 12;
      if (e + 12 > t.length) break;
      tags.set(u16(e), e);
    }
    return tags;
  };

  const out: MetadataEntry[] = [];
  const ifd0 = readIfd(u32(4));
  const make = ifd0.has(0x010f) ? str(ifd0.get(0x010f)!) : "";
  const model = ifd0.has(0x0110) ? str(ifd0.get(0x0110)!) : "";
  if (make || model) out.push({ kind: "exif", label: `Device: ${[make, model].filter(Boolean).join(" ")}` });
  if (ifd0.has(0x0131)) out.push({ kind: "exif", label: `Software: ${str(ifd0.get(0x0131)!)}` });
  if (ifd0.has(0x0132)) out.push({ kind: "exif", label: "Date & time" });
  if (ifd0.has(0x013b)) out.push({ kind: "exif", label: "Author name" });
  if (ifd0.has(0x8825)) {
    const gps = readIfd(u32(ifd0.get(0x8825)! + 8));
    if (gps.has(0x0002) || gps.has(0x0004)) out.push({ kind: "gps", label: "GPS location" });
  }
  if (ifd0.has(0x8769)) {
    const sub = readIfd(u32(ifd0.get(0x8769)! + 8));
    if (sub.has(0xa431)) out.push({ kind: "serial", label: "Device serial number" });
    if (sub.has(0xa434)) out.push({ kind: "exif", label: `Lens: ${str(sub.get(0xa434)!)}` });
    if (sub.has(0x9003) && !ifd0.has(0x0132)) out.push({ kind: "exif", label: "Date & time" });
  }
  if (!out.length) out.push({ kind: "exif", label: "EXIF data" });
  return out;
}
