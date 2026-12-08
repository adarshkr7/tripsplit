import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const PORT = 3123;
const BASE_URL = process.env.SCREENSHOT_URL || `http://127.0.0.1:${PORT}`;
const OUT_DIR = path.resolve(process.cwd(), 'docs/screenshots');

async function waitForServer(url, timeoutMs = 45000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Wait for server
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true });

  let serverProc = null;
  if (!process.env.SCREENSHOT_URL) {
    const nextBin = path.resolve(process.cwd(), 'node_modules/next/dist/bin/next');
    serverProc = spawn(process.execPath, [nextBin, 'start', '-p', String(PORT)], {
      stdio: 'ignore',
    });
    await waitForServer(BASE_URL);
  }

  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 2,
    });
    const page = await context.newPage();

    // 1. Hero Bento + Demo CTA
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.screenshot({ path: path.join(OUT_DIR, 'hero-demo.png') });

    // 2. Launch Rajasthan Demo -> Desktop 6-Card Overview Bento
    await page.getByRole('button', { name: /Try Pre-Filled Rajasthan Demo/i }).click();
    await page.waitForURL(/\/trip\/.+/, { timeout: 20000 });
    await page.waitForTimeout(2200);
    await page.screenshot({ path: path.join(OUT_DIR, 'overview-bento.png') });

    // 2b. Toggle Sage Presentation Frame on Overview Bento for showcase
    await page.getByRole('button', { name: /Switch to sage presentation frame/i }).click();
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT_DIR, 'overview-sage.png') });
    await page.getByRole('button', { name: /Switch to dark presentation frame/i }).click();

    // 3. Route & Map tab (give Esri satellite & label tiles time to settle)
    await page.getByRole('tab', { name: 'Route & Map' }).first().click();
    await page.waitForTimeout(3000);
    await page.screenshot({ path: path.join(OUT_DIR, 'route-map.png') });

    // 4. Expenses tab + Balance Time Slider + Neha's "Why do I owe this?" Audit Drawer
    await page.getByRole('tab', { name: 'Expenses' }).first().click();
    await page.waitForTimeout(600);
    await page.locator('#main-content button').filter({ hasText: 'Neha' }).filter({ hasText: 'Paid' }).first().click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(OUT_DIR, 'balance-slider-why.png') });
    await page.getByLabel('Close audit drawer').click();

    // 5. Settlement & Charts tab -> Debt Graph + Triple-Mode UPI QR Drawer
    await page.getByRole('tab', { name: 'Settlement & Charts' }).first().click();
    await page.waitForTimeout(700);
    await page.getByRole('button', { name: /Settle \/ QR/i }).first().click();
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(OUT_DIR, 'settlement-graph-upi.png') });
    await page.getByLabel('Close UPI drawer').click();
    await page.waitForTimeout(300);

    // 6. Analytics Charts
    await page.evaluate(() => window.scrollTo(0, 820));
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(OUT_DIR, 'analytics-dark.png') });

    // 7. Mobile 375x812 Viewport (Overview + Floating Bottom Pill Nav)
    await page.setViewportSize({ width: 375, height: 812 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByRole('tab', { name: 'Overview' }).last().click();
    await page.waitForTimeout(900);
    await page.screenshot({ path: path.join(OUT_DIR, 'mobile-view.png') });

    console.log('Captured updated screenshots into docs/screenshots/');
  } finally {
    await browser.close();
    if (serverProc && !serverProc.killed) {
      serverProc.kill();
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
