import { NextResponse } from 'next/server';

export const MAX_RECEIPT_BYTES = 4 * 1024 * 1024; // 4 MB

/**
 * Validates that a POST request carries an `application/json` Content-Type
 * (case-insensitive, allowing charset parameters). Returns a 415 response on
 * mismatch, or `null` when valid.
 */
export function requireJsonContentType(req: Request): NextResponse | null {
  const raw = req.headers.get('content-type') ?? '';
  const mime = raw.split(';', 1)[0].trim().toLowerCase();
  if (mime !== 'application/json') {
    return NextResponse.json(
      { error: 'Unsupported Media Type: expected application/json' },
      { status: 415 }
    );
  }
  return null;
}

/**
 * Inspects image magic bytes directly in memory so spoofed extensions (e.g.
 * `.jpg` containing `<svg>`, HTML, or ELF binaries) are rejected cleanly.
 */
export function detectImageMagicMime(
  buf: Uint8Array
): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (buf.length < 12) return null;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  // WebP: RIFF....WEBP
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

/**
 * Validates finite WGS84 coordinates to prevent SSRF / malformed upstream queries.
 */
export function isValidCoordinatePair(lat: unknown, lng: unknown): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}
