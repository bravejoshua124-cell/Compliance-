import { test, expect } from '@playwright/test';

test.describe('URA analysis application', () => {
  test('loads a clean, usable empty state and supports display-mode switching', async ({ page }) => {
    await page.goto('/');
    await expect(
      page.getByRole('heading', { name: /URA Financial Statements Extractor & Tax Analysis System/i })
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Upload URA HTML Returns' })).toBeVisible();

    const detailedMode = page.getByRole('button', { name: 'Detailed Review View' });
    await detailedMode.click();
    await expect(detailedMode).toHaveClass(/bg-white/);

    const cleanMode = page.getByRole('button', { name: 'Clean Report View' });
    await cleanMode.click();
    await expect(cleanMode).toHaveClass(/bg-white/);

    await page.screenshot({ path: 'test-results/empty-dashboard-desktop.png', fullPage: true });
  });

  test('opens the upload workspace and accepts a synthetic HTML file in the browser', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Upload URA HTML Returns' }).first().click();
    await expect(
      page.getByRole('heading', { name: 'Upload URA Income Tax Return HTML Files' })
    ).toBeVisible();

    await page.locator('input[type="file"]').setInputFiles({
      name: 'synthetic-ura-return.html',
      mimeType: 'text/html',
      buffer: Buffer.from('<!doctype html><html><head><title>Synthetic URA Return</title></head><body><p>Test fixture only</p></body></html>'),
    });

    await expect(page.locator('main').getByRole('heading', { name: 'Unknown Taxpayer' })).toBeVisible();
    await expect(page.locator('main').getByText(/1 Financial Year/)).toBeVisible();
    await page.screenshot({ path: 'test-results/upload-results-desktop.png', fullPage: true });
  });

  test('loads sample returns and renders cash-flow assumptions and supporting notes', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /Load Sample Returns \(Ductus Pharmaceuticals\)/ }).click();
    await expect(page.locator('main').getByRole('heading', { name: /DUCTUS PHARMACEUTICALS LIMITED/i })).toBeVisible();

    await page.getByRole('button', { name: 'Statement of Cash Flows' }).click();
    await expect(page.getByRole('heading', { name: /Statement of Cash Flows \(Indirect Method/i })).toBeVisible();
    await expect(page.getByText('Reported = filed-return figure. Calc. = arithmetic from reported inputs. Est. = an indicative proxy, not confirmed cash movement.')).toBeVisible();
    await expect(page.getByText('Est.', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Assumptions & Notes')).toHaveCount(0);
    await page.screenshot({ path: 'test-results/cash-flow-clean.png', fullPage: true });

    await page.getByRole('button', { name: 'Detailed Review View' }).click();
    await expect(page.getByText('Assumptions & Notes')).toBeVisible();
    await expect(page.getByText('Basis / Classification')).toBeVisible();
    await page.screenshot({ path: 'test-results/cash-flow-detailed.png', fullPage: true });
  });

  test('keeps the navigation usable at a mobile viewport', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await page.getByRole('button', { name: 'Open navigation' }).click();
    await expect(page.locator('aside')).toHaveClass(/translate-x-0/);
    await expect(page.getByRole('navigation')).toBeVisible();
    expect(await page.evaluate(() => window.scrollX)).toBe(0);
    await page.screenshot({ path: 'test-results/mobile-navigation-open.png', fullPage: false });
    const mobileDetailed = page.getByRole('button', { name: 'Detailed', exact: true });
    await mobileDetailed.click();
    await expect(mobileDetailed).toHaveClass(/bg-slate-900/);
    await page.getByRole('button', { name: 'Close navigation menu' }).click({ position: { x: 350, y: 400 } });
    await expect(page.locator('aside')).toHaveClass(/-translate-x-full/);

    await page.getByRole('button', { name: 'Open navigation' }).click();
    await page.getByRole('button', { name: 'Upload Returns' }).first().click();
    await expect(page.locator('aside')).toHaveClass(/-translate-x-full/);
    await expect(
      page.getByRole('heading', { name: 'Upload URA Income Tax Return HTML Files' })
    ).toBeVisible();
    await page.screenshot({ path: 'test-results/upload-mobile.png', fullPage: false });
  });
});
