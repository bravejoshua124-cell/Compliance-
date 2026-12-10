import { test, expect } from '@playwright/test';

test.describe('URA Return Examination workspace', () => {
  test('loads the integrated workspace and supports display-mode switching', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('URA Return Examination & Tax Analysis', { exact: true })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Return examination workspace sections' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Upload Returns', exact: true })).toBeVisible();

    const detailedMode = page.getByRole('button', { name: 'Detailed', exact: true });
    await detailedMode.click();
    await expect(detailedMode).toHaveClass(/bg-white/);

    const cleanMode = page.getByRole('button', { name: 'Clean', exact: true });
    await cleanMode.click();
    await expect(cleanMode).toHaveClass(/bg-white/);

    await page.screenshot({ path: 'test-results/empty-dashboard-desktop.png', fullPage: true });
  });

  test('opens the upload section and accepts a synthetic HTML file in the browser', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Upload Returns', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Upload URA Income Tax Return HTML Files' })).toBeVisible();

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
    await page.getByRole('button', { name: /Load Sample URA Returns \(Ductus Pharmaceuticals\)/ }).click();
    await expect(page.locator('main').getByRole('heading', { name: /DUCTUS PHARMACEUTICALS LIMITED/i })).toBeVisible();

    await page.getByRole('button', { name: 'Cash Flow', exact: true }).click();
    await expect(page.getByRole('heading', { name: /Statement of Cash Flows \(Indirect Method/i })).toBeVisible();
    await expect(page.getByText('Reported = filed-return figure. Calc. = arithmetic from reported inputs. Est. = an indicative proxy, not confirmed cash movement.')).toBeVisible();
    await expect(page.getByText('Est.', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Assumptions & Notes')).toHaveCount(0);
    await page.screenshot({ path: 'test-results/cash-flow-clean.png', fullPage: true });

    await page.getByRole('button', { name: 'Detailed', exact: true }).click();
    await expect(page.getByText('Assumptions & Notes')).toBeVisible();
    await expect(page.getByText('Basis / Classification')).toBeVisible();
    await page.screenshot({ path: 'test-results/cash-flow-detailed.png', fullPage: true });
  });

  test('keeps the horizontal section navigation usable at a mobile viewport', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    const navigation = page.getByRole('navigation', { name: 'Return examination workspace sections' });
    await expect(navigation).toBeVisible();
    await expect(page.getByRole('button', { name: 'Upload Returns', exact: true })).toBeVisible();

    const cashFlowTab = page.getByRole('button', { name: 'Cash Flow', exact: true });
    await cashFlowTab.scrollIntoViewIfNeeded();
    await cashFlowTab.click();
    await expect(page.getByRole('heading', { name: /Statement of Cash Flows \(Indirect Method/i })).toBeVisible();
    expect(await page.evaluate(() => window.scrollX)).toBe(0);

    const uploadTab = page.getByRole('button', { name: 'Upload Returns', exact: true });
    await uploadTab.click();
    await expect(page.getByRole('heading', { name: 'Upload URA Income Tax Return HTML Files' })).toBeVisible();
    await page.screenshot({ path: 'test-results/upload-mobile.png', fullPage: false });
  });
});
