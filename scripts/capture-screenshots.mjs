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

    // 1. Hero + Demo CTA
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.screenshot({ path: path.join(OUT_DIR, 'hero-demo.png') });

    // 2. Launch Rajasthan Demo -> Route & Map
    await page.getByRole('button', { name: /Try Pre-Filled Rajasthan Demo/i }).click();
    await page.waitForURL(/\/trip\/.+/, { timeout: 20000 });
    await page.waitForTimeout(2200);
    await page.screenshot({ path: path.join(OUT_DIR, 'route-map.png') });

    // 3. Balance Time Slider + Neha's "Why do I owe this?" Audit Drawer
    await page.getByRole('button', { name: /Expenses/i }).click();
    await page.waitForTimeout(500);
    await page.locator('#main-content button').filter({ hasText: 'Neha' }).filter({ hasText: 'Paid' }).first().click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(OUT_DIR, 'balance-slider-why.png') });
    await page.getByLabel('Close audit drawer').click();

    // 4. Before/After Debt Graph + Triple-Mode UPI QR Drawer
    await page.getByRole('button', { name: /Settlement & Charts/i }).click();
    await page.waitForTimeout(700);
    await page.getByRole('button', { name: /Settle \/ QR/i }).first().click();
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(OUT_DIR, 'settlement-graph-upi.png') });
    await page.getByLabel('Close UPI drawer').click();
    await page.waitForTimeout(300);

    // 5. Analytics Charts in Dark Mode
    await page.getByRole('button', { name: /Switch to dark theme/i }).click();
    await page.evaluate(() => window.scrollTo(0, 720));
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(OUT_DIR, 'analytics-dark.png') });

    // 6. Mobile 375x812 Viewport
    await page.getByRole('button', { name: /Switch to light theme/i }).click();
    await page.setViewportSize({ width: 375, height: 812 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByRole('button', { name: /Route & Map/i }).click();
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(OUT_DIR, 'mobile-view.png') });

    console.log('Captured all 6 screenshots into docs/screenshots/');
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
