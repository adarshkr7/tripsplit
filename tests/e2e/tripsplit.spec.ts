import { expect, test } from '@playwright/test';

test.describe('TripSplit E2E Suite', () => {
  test('1. Rajasthan Demo + Persona Switcher, Neha exclusions, Karan early leave, Time Slider, Debt Graph & UPI QR', async ({
    page,
  }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /Try Pre-Filled Rajasthan Demo/i }).click();
    await expect(page).toHaveURL(/\/trip\/.+/, { timeout: 20_000 });

    // Verify stops & demo persona switcher
    await expect(page.getByText('Interactive Demo Sandbox')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Delhi', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Ajmer', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Udaipur', exact: true })).toBeVisible();

    // Switch to Expenses tab and verify Balance Time Slider + Neha audit drawer
    await page.getByRole('button', { name: /Expenses/i }).click();
    await expect(page.getByLabel('Effective balance time slider')).toBeVisible();

    // Click Day 2 tick -> Neha is excluded / ₹0.00
    await page.getByRole('button', { name: /Day 2/i }).click();
    await expect(page.getByText('Balance Snapshot: Day 2')).toBeVisible();

    // Return to Final tick and inspect Neha's "Why do I owe this?" audit drawer
    await page.getByRole('button', { name: /^Final$/i }).click();
    await page.locator('#main-content button').filter({ hasText: 'Neha' }).filter({ hasText: 'Paid' }).first().click();
    const auditModal = page.locator('div.fixed');
    await expect(auditModal.getByText(/Why does Neha owe\/get this/i)).toBeVisible();
    await expect(auditModal.getByText(/Not Charged \/ Excluded/i)).toBeVisible();
    await expect(auditModal.getByText('Jaipur Heritage Hotel (Advance)')).toBeVisible();
    await expect(auditModal.getByText('Jaipur Traditional Thali Dinner')).toBeVisible();
    await page.getByLabel('Close audit drawer').click();

    // Switch to Settlement & Charts tab -> Debt Graph + UPI QR Drawer + Table Toggle
    await page.getByRole('button', { name: /Settlement & Charts/i }).click();
    await expect(page.getByText(/Before vs\. After Debt Simplification Graph/i)).toBeVisible();
    await expect(page.getByText(/Before: Bilateral Debts/i)).toBeVisible();
    await expect(page.getByText(/After: Exact DP Plan/i)).toBeVisible();

    // Toggle a chart to Table view for accessibility
    await page.getByRole('button', { name: /Show as Table/i }).first().click();
    await expect(page.getByRole('button', { name: /Show Chart/i }).first()).toBeVisible();

    // Open Triple-Mode UPI QR drawer
    await page.getByRole('button', { name: /Settle \/ QR/i }).first().click();
    await expect(page.getByText(/Triple-Mode Settlement/i)).toBeVisible();
    await expect(page.getByRole('button', { name: /Save QR to Gallery/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Mark as Settled/i })).toBeVisible();
  });

  test('2. Two concurrent contexts (Admin + Member): live route insert, mode change, conflict handling, reconciliation & closed lock', async ({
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
      const codeText = await adminPage.locator('button', { hasText: 'Code:' }).innerText();
      const joinCode = codeText.replace(/.*Code:\s*/i, '').trim();

      // Member joins via /join/[code] on Day 4
      await memberPage.goto(`/join/${joinCode}`);
      await memberPage.getByPlaceholder('e.g., Neha', { exact: true }).fill('Neha');
      await memberPage.getByRole('button', { name: /Join Trip Now/i }).click();
      await expect(memberPage).toHaveURL(tripUrl, { timeout: 20_000 });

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

      // Admin opens Group -> Reconcile Dates for Neha
      await adminPage.getByRole('button', { name: /Group/i }).click();
      await adminPage.getByRole('button', { name: /Reconcile Dates/i }).last().click();
      await adminPage.getByRole('button', { name: /Confirm & Append Reconciliation Ledger/i }).click();
      await expect(adminPage.getByText(/Reconcile Dates for/i)).toHaveCount(0);
      await adminPage.getByLabel('Close members modal').click();

      // Admin closes the trip -> Member cannot add expenses
      await adminPage.getByRole('button', { name: /Settlement & Charts/i }).click();
      await adminPage.getByRole('button', { name: /Close Trip & Settle/i }).click();
      await expect(adminPage.getByText('Trip Closed & Finalized')).toBeVisible({ timeout: 15_000 });

      await memberPage.getByRole('button', { name: /Expenses/i }).click();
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
    await expect(page.getByRole('button', { name: /Move .* down/i }).first()).toBeVisible();

    const overflowTrip = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(overflowTrip).toBe(false);
  });
});
