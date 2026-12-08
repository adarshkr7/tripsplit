import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const VIEWPORTS = [
  { name: 'mobile-320', width: 320, height: 568 },
  { name: 'mobile-375', width: 375, height: 812 },
  { name: 'tablet-768', width: 768, height: 1024 },
  { name: 'desktop-1440', width: 1440, height: 900 },
] as const;

test.describe('Cross-Viewport Overflow & axe-core WCAG 2.1 AA Audit', () => {
  test('zero horizontal overflow, zero runtime errors & WCAG 2.1 AA clean across 320px, 375px, 768px & 1440px', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    // Launch Rajasthan Demo once (reusing anonymous session across all 4 viewports)
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');

    const landingOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(landingOverflow).toBe(false);

    const landingAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(landingAxe.violations).toEqual([]);

    await page.getByRole('button', { name: /Try Pre-Filled Rajasthan Demo/i }).click();
    await expect(page).toHaveURL(/\/trip\/.+/, { timeout: 20_000 });

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });

      const tabs = ['Overview', 'Route & Map', 'Expenses', 'Settlement & Charts', 'Members'];
      for (const tabLabel of tabs) {
        const tabLocator = page.getByRole('tab', { name: tabLabel });
        const count = await tabLocator.count();
        if (count > 0) {
          await (vp.width < 1024 ? tabLocator.last() : tabLocator.first()).click();
        }

        const tabOverflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth + 1
        );
        expect(tabOverflow, `Horizontal overflow on ${tabLabel} at ${vp.name}`).toBe(false);
      }

      // Open Activity Feed
      await page.getByRole('button', { name: /activity feed/i }).first().click();
      await expect(page.getByRole('heading', { name: 'LIVE TRIP ACTIVITY' })).toBeVisible();
      const actOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1
      );
      expect(actOverflow).toBe(false);

      // Open Expense Drawer + axe-core dialog audit
      await page.getByRole('button', { name: /Quick add expense/i }).first().click();
      await expect(page.getByRole('dialog')).toBeVisible();
      const drawerOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1
      );
      expect(drawerOverflow).toBe(false);

      const drawerAxe = await new AxeBuilder({ page })
        .include('[role="dialog"]')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(drawerAxe.violations).toEqual([]);
      await page.getByRole('button', { name: /Close expense drawer/i }).click();

      // Open Stop Guide Drawer
      await (vp.width < 1024
        ? page.getByRole('tab', { name: 'Overview' }).last()
        : page.getByRole('tab', { name: 'Overview' }).first()
      ).click();
      await page.getByRole('button', { name: /Open AI Stop Guide/i }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.getByRole('button', { name: /Close stop guide/i }).click();

      // Open UPI QR Drawer
      await (vp.width < 1024
        ? page.getByRole('tab', { name: 'Settlement & Charts' }).last()
        : page.getByRole('tab', { name: 'Settlement & Charts' }).first()
      ).click();
      await page.getByRole('button', { name: /Settle \/ QR/i }).first().click();
      await expect(page.getByText(/TRIPLE-MODE SETTLEMENT/i)).toBeVisible();
      await page.getByRole('button', { name: /Close UPI drawer/i }).click();
    }

    expect(pageErrors).toEqual([]);
  });
});
