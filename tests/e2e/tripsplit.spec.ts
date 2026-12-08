import { expect, test } from '@playwright/test';

test.describe('TripSplit E2E Suite', () => {
  test('1. Rajasthan Demo Overview Bento, Route Stops, Neha exclusions, Time Slider, Debt Graph & UPI QR', async ({
    page,
  }) => {
    const workerErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error' && /Worker failed to load/i.test(msg.text())) {
        workerErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      if (/Worker failed to load/i.test(err.message)) {
        workerErrors.push(err.message);
      }
    });

    await page.goto('/');
    await page.getByRole('button', { name: /Try Pre-Filled Rajasthan Demo/i }).click();
    await expect(page).toHaveURL(/\/trip\/.+/, { timeout: 20_000 });

    // Verify Overview Bento & Persona Switcher
    await expect(page.getByText(/Demo Persona:/i)).toBeVisible();
    await expect(page.getByRole('heading', { name: 'TRIP SPEND' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'BALANCE TIMELINE' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'AI TRIP COPILOT' })).toBeVisible();

    // Navigate to Route & Map tab and verify stops + clean MapLibre worker load
    await page.getByRole('tab', { name: 'Route & Map' }).first().click();
    await expect(page.getByRole('heading', { name: 'Delhi', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Ajmer', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Udaipur', exact: true })).toBeVisible();
    expect(workerErrors).toEqual([]);

    // Switch to Expenses tab and verify Balance Time Slider + Neha audit drawer
    await page.getByRole('tab', { name: 'Expenses' }).first().click();
    await expect(page.getByLabel('Effective balance time slider')).toBeVisible();

    // Click Day 2 tick -> inspect historical snapshot
    await page.getByRole('button', { name: /Day 2/i }).click();
    await expect(page.getByText(/Day 2 \(/)).toBeVisible();

    // Return to Final tick and inspect Neha's "Why do I owe this?" audit drawer
    await page.getByRole('button', { name: /^Final$/i }).click();
    await page
      .locator('#main-content button')
      .filter({ hasText: 'Neha' })
      .filter({ hasText: 'Paid' })
      .first()
      .click();
    const auditModal = page.getByRole('dialog');
    await expect(auditModal.getByText(/Why does Neha owe\/get this/i)).toBeVisible();
    await expect(auditModal.getByText(/NOT CHARGED \/ EXCLUDED/i)).toBeVisible();
    await expect(auditModal.getByText('Jaipur Heritage Hotel (Advance)')).toBeVisible();
    await expect(auditModal.getByText('Jaipur Traditional Thali Dinner')).toBeVisible();
    await page.getByLabel('Close audit drawer').click();

    // Switch to Settlement & Charts tab -> Debt Graph + UPI QR Drawer + Table Toggle
    await page.getByRole('tab', { name: 'Settlement & Charts' }).first().click();
    await expect(page.getByText(/BEFORE VS\. AFTER DEBT SIMPLIFICATION/i)).toBeVisible();
    await expect(page.getByRole('heading', { name: /BEFORE: BILATERAL DEBTS/i })).toBeVisible();
    await expect(page.getByRole('heading', { name: /AFTER: EXACT DP PLAN/i })).toBeVisible();

    // Toggle a chart to Table view for accessibility
    await page.getByRole('button', { name: /Show as Table/i }).first().click();
    await expect(page.getByRole('button', { name: /Show (?:Chart|Graph)/i }).first()).toBeVisible();

    // Open Triple-Mode UPI QR drawer
    await page.getByRole('button', { name: /Settle \/ QR/i }).first().click();
    await expect(page.getByText(/TRIPLE-MODE SETTLEMENT/i)).toBeVisible();
    await expect(page.getByRole('button', { name: /Save QR to Gallery/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Mark as Settled/i })).toBeVisible();
  });

  test('2. Two concurrent contexts (Admin + Member): live route insert, mode change, reconciliation & closed lock', async ({
    browser,
  }) => {
    const adminCtx = await browser.newContext();
    const memberCtx = await browser.newContext();
    const adminPage = await adminCtx.newPage();
    const memberPage = await memberCtx.newPage();

    try {
      // Admin creates a fresh trip
      await adminPage.goto('/');
      await adminPage.getByRole('button', { name: /New Trip/i }).click();
      await adminPage.getByPlaceholder('e.g., Spiti Valley Roadtrip').fill('Concurrent E2E Trip');
      await adminPage.getByPlaceholder('Starting city').fill('Delhi');
      await adminPage.getByPlaceholder('Final city').fill('Pushkar');
      await adminPage.getByPlaceholder('e.g., Aman', { exact: true }).fill('Aman');
      await adminPage.getByRole('button', { name: /Create Trip & Get Share Link/i }).click();
      await expect(adminPage).toHaveURL(/\/trip\/.+/, { timeout: 20_000 });

      const tripUrl = adminPage.url();
      const codeBtn = adminPage.getByRole('button', { name: /^[A-Z0-9]{5,10}$/ }).first();
      const joinCode = (await codeBtn.innerText()).trim();

      // Member joins via /join/[code]
      await memberPage.goto(`/join/${joinCode}`);
      await memberPage.getByPlaceholder('e.g., Neha', { exact: true }).fill('Neha');
      await memberPage.getByRole('button', { name: /Join Trip Now/i }).click();
      await expect(memberPage).toHaveURL(tripUrl, { timeout: 20_000 });

      // Switch both contexts to Route & Map
      await adminPage.getByRole('tab', { name: 'Route & Map' }).first().click();
      await memberPage.getByRole('tab', { name: 'Route & Map' }).first().click();

      // Admin inserts Ajmer mid-route -> Member sees it live
      await adminPage.getByRole('button', { name: /Insert stop here/i }).first().click();
      await adminPage.getByPlaceholder('e.g., Ajmer').fill('Ajmer');
      await adminPage.getByRole('button', { name: /Insert Stop$/i }).click();
      await expect(memberPage.getByRole('heading', { name: 'Ajmer', exact: true })).toBeVisible({
        timeout: 15_000,
      });

      // Admin changes travel mode -> Member sees updated mode
      const firstModeSelect = adminPage.locator('select[aria-label*="Travel mode"]').first();
      await firstModeSelect.selectOption('train');
      await expect(memberPage.locator('select[aria-label*="Travel mode"]').first()).toHaveValue(
        'train',
        { timeout: 15_000 }
      );

      // Admin opens Members tab -> Reconcile Dates for Neha
      await adminPage.getByRole('tab', { name: 'Members' }).first().click();
      await adminPage.getByRole('button', { name: /Reconcile Dates/i }).last().click();
      await adminPage.getByRole('button', { name: /Confirm & Append Reconciliation Ledger/i }).click();
      await expect(adminPage.getByText(/Reconcile Dates for/i)).toHaveCount(0);

      // Admin closes the trip -> Member cannot add expenses
      await adminPage.getByRole('tab', { name: 'Settlement & Charts' }).first().click();
      await adminPage.getByRole('button', { name: /Close Trip & Settle/i }).click();
      await expect(adminPage.getByText('Trip Closed & Finalized')).toBeVisible({ timeout: 15_000 });

      await memberPage.getByRole('tab', { name: 'Expenses' }).first().click();
      await expect(memberPage.getByRole('button', { name: /Add Expense/i })).toHaveCount(0);
    } finally {
      await adminCtx.close();
      await memberCtx.close();
    }
  });

  test('3. Mobile 320px & 375px zero horizontal overflow and keyboard route controls', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 680 });
    await page.goto('/');
    const overflow320 = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(overflow320).toBe(false);

    await page.setViewportSize({ width: 375, height: 812 });
    await page.getByRole('button', { name: /Try Pre-Filled Rajasthan Demo/i }).click();
    await expect(page).toHaveURL(/\/trip\/.+/, { timeout: 20_000 });

    const overflowOverview = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(overflowOverview).toBe(false);

    // Switch to Route & Map on mobile pill nav -> check Move controls & zero overflow
    await page.getByRole('tab', { name: 'Route & Map' }).last().click();
    await expect(page.getByRole('button', { name: /Move .* down/i }).first()).toBeVisible();

    const overflowTrip = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(overflowTrip).toBe(false);
  });
});
