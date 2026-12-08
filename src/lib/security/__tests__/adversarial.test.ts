import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { POST as directionsPost } from '../../../app/api/directions/route';
import { GET as nearbyLandmarksGet } from '../../../app/api/nearby-landmarks/route';
import { POST as settlementEmailPost } from '../../../app/api/settlement-email/route';
import { sanitizeCsvCell } from '../../finance/csv';
import { parseIsoDateStrict } from '../../finance/date';
import { parseCurrencyToMinor } from '../../finance/splitter';
import {
  detectImageMagicMime,
  isValidCoordinatePair,
  MAX_RECEIPT_BYTES,
  requireJsonContentType,
} from '../requestGuards';
import { getAvatarGrapheme } from '../../unicode';

describe('Adversarial Input, Upload, SSRF, CSV, Date & Unicode Fuzz Suite', () => {
  it('enforces HTTP 415 on non-JSON POSTs and accepts case-insensitive Application/JSON', async () => {
    const textReq = new NextRequest('http://localhost/api/settlement-email', {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: JSON.stringify({ tripId: '00000000-0000-0000-0000-000000000000' }),
    });
    const res415 = await settlementEmailPost(textReq);
    expect(res415.status).toBe(415);

    const xmlDirReq = new NextRequest('http://localhost/api/directions', {
      method: 'POST',
      headers: { 'content-type': 'application/xml' },
      body: '<xml/>',
    });
    const dir415 = await directionsPost(xmlDirReq);
    expect(dir415.status).toBe(415);

    const upperJsonReq = new Request('http://localhost/api/test', {
      method: 'POST',
      headers: { 'Content-Type': 'Application/JSON; charset=utf-8' },
    });
    expect(requireJsonContentType(upperJsonReq)).toBeNull();
  });

  it('rejects spoofed receipt binaries (SVG, HTML, ELF) and enforces 4 MB cap', () => {
    const svgPayload = new TextEncoder().encode('<svg onload="alert(1)"></svg>');
    const htmlPayload = new TextEncoder().encode('<!DOCTYPE html><html><script>alert(1)</script></html>');
    const elfPayload = new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00, 0, 0, 0, 0]);

    expect(detectImageMagicMime(svgPayload)).toBeNull();
    expect(detectImageMagicMime(htmlPayload)).toBeNull();
    expect(detectImageMagicMime(elfPayload)).toBeNull();

    const jpegHeader = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const pngHeader = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const webpHeader = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
    ]);

    expect(detectImageMagicMime(jpegHeader)).toBe('image/jpeg');
    expect(detectImageMagicMime(pngHeader)).toBe('image/png');
    expect(detectImageMagicMime(webpHeader)).toBe('image/webp');
    expect(MAX_RECEIPT_BYTES).toBe(4 * 1024 * 1024);
  });

  it('blocks SSRF / out-of-range coordinates on /api/nearby-landmarks and /api/directions', async () => {
    const badCoords = [
      ['91', '75'],
      ['-90.1', '75'],
      ['26.9', '181'],
      ['26.9', '-180.5'],
      ['NaN', '75'],
      ['Infinity', '75'],
      ['http://169.254.169.254', '75'],
    ];

    for (const [lat, lon] of badCoords) {
      const lmRes = await nearbyLandmarksGet(
        new Request(`http://localhost/api/nearby-landmarks?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`)
      );
      expect(lmRes.status).toBe(400);

      const dirReq = new NextRequest('http://localhost/api/directions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: { lat: Number(lat), lng: Number(lon) },
          to: { lat: 26.9, lng: 75.7 },
          mode: 'car',
        }),
      });
      const dirRes = await directionsPost(dirReq);
      expect(dirRes.status).toBe(400);
    }

    expect(isValidCoordinatePair(26.9124, 75.7873)).toBe(true);
    expect(isValidCoordinatePair(NaN, 75.7873)).toBe(false);
    expect(isValidCoordinatePair(95, 75.7873)).toBe(false);
  });

  it('neutralizes OWASP CWE-1236 CSV formula injection payloads including leading spaces', () => {
    const dangerous = [
      '=CMD("calc")',
      '+1+1',
      '-1+1',
      '@SUM(1+1)*cmd',
      '\t=1+1',
      '\r=1+1',
      '   =HYPERLINK("http://evil.example","click")',
      '  +cmd',
    ];
    for (const payload of dangerous) {
      const cell = sanitizeCsvCell(payload);
      expect(cell.startsWith(`"'`)).toBe(true);
    }
    expect(sanitizeCsvCell('Jaipur Dinner')).toBe('"Jaipur Dinner"');
  });

  it('rejects impossible calendar date rollover traps strictly', () => {
    for (const bad of ['2026-02-29', '2026-02-30', '2026-04-31', '2026-13-01', '2026-00-10']) {
      expect(() => parseIsoDateStrict(bad)).toThrow();
    }
    expect(parseIsoDateStrict('2024-02-29').iso).toBe('2024-02-29');
  });

  it('handles multi-codepoint emojis, XSS strings, and 200-char unbroken names safely', () => {
    expect(getAvatarGrapheme('👨‍👩‍👧‍👦 Family')).toBe('👨‍👩‍👧‍👦');
    expect(getAvatarGrapheme('🇮🇳 India')).toBe('🇮🇳');
    expect(getAvatarGrapheme('Aman Sharma')).toBe('AS');
    expect(getAvatarGrapheme('<img src=x onerror=alert(1)>')).toBe('<S');
    expect(getAvatarGrapheme('A'.repeat(200))).toBe('A');
    expect(getAvatarGrapheme('   ')).toBe('TS');

    expect(() => parseCurrencyToMinor('0')).not.toThrow();
    expect(() => parseCurrencyToMinor('1e20')).toThrow();
  });
});
