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

    await page.getByRole('button', { name: 'Examination', exact: true }).click();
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


  test('shows the external evidence examination workspace and its missing-data guidance', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /Load Sample Returns \(Ductus Pharmaceuticals\)/ }).click();
    await expect(page.getByRole('heading', { name: 'Income Tax sales vs EFRIS sales' })).toBeVisible();
    await expect(page.getByRole('heading', { name: '1. Upload EFRIS issued-sales report' })).toBeVisible();
    await expect(page.getByRole('heading', { name: '3. IT vs EFRIS sales result' })).toBeVisible();
    await expect(page.getByText(/currently performs this comparison only/)).toBeVisible();
  });

  test('records structured officer examination findings against a risk indicator', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /Load Sample Returns \(Ductus Pharmaceuticals\)/ }).click();
    await page.getByRole('button', { name: 'Examination', exact: true }).click();
    await page.getByRole('button', { name: 'Findings & Officer Review' }).click();
    await expect(page.getByText('Officer Findings Register:')).toBeVisible();

    const addNote = page.getByRole('button', { name: 'Add Note / Action' }).first();
    await expect(addNote).toBeVisible();
    await addNote.click();
    await page.getByPlaceholder('Record the checks performed and evidence examined.').fill('Compared declared purchases with the supporting schedules.');
    await page.getByPlaceholder('List the schedules, invoices, contracts or explanations requested.').fill('Purchase ledger, supplier invoices and delivery notes.');
    await page.getByPlaceholder("Summarise the taxpayer's response and any evidence provided.").fill('Taxpayer submitted selected invoices for verification.');
    await page.getByPlaceholder('State whether the issue is resolved, remains open, or requires further verification.').fill('Further verification is required for unmatched supplier invoices.');
    await page.getByPlaceholder('Record the action taken, referral or proposed follow-up.').fill('Issue a formal request for the outstanding documents.');
    await page.getByRole('button', { name: 'Save Examination Note' }).click();

    await expect(page.getByText(/Documents requested: Purchase ledger/).first()).toBeVisible();
    await expect(page.getByText(/Officer conclusion: Further verification/).first()).toBeVisible();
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
    const mobileNavigation = page.getByRole('navigation', { name: 'Main navigation' });
    await mobileNavigation.getByRole('button', { name: 'Data & Evidence' }).click();
    await mobileNavigation.getByRole('button', { name: 'Upload Returns', exact: true }).click();
    await expect(page.locator('aside')).toHaveClass(/-translate-x-full/);
    await expect(
      page.getByRole('heading', { name: 'Upload URA Income Tax Return HTML Files' })
    ).toBeVisible();
    await page.screenshot({ path: 'test-results/upload-mobile.png', fullPage: false });
  });
  test('generates a consolidated examination working paper and invokes print', async ({ page }) => {
    await page.addInitScript(() => {
      window.print = () => { (window as any).__printCalled = true; };
    });
    await page.goto('/');
    await page.getByRole('button', { name: /Load Sample Returns \(Ductus Pharmaceuticals\)/ }).click();
    await page.getByRole('button', { name: 'Reporting', exact: true }).click();
    await page.getByRole('button', { name: 'Examination Working Paper' }).click();
    await expect(page.getByRole('heading', { name: 'Return Examination Working Paper' })).toBeVisible();
    await expect(page.getByRole('heading', { name: '1. Examination overview' })).toBeVisible();
    await expect(page.getByRole('heading', { name: '2. Findings and officer review' })).toBeVisible();
    await expect(page.getByRole('heading', { name: '3. Reconciliation and validation exceptions' })).toBeVisible();
    await expect(page.getByRole('heading', { name: '4. External declarations & third-party reconciliation' })).toBeVisible();
    await expect(page.getByRole('heading', { name: '7. Application audit trail' })).toBeVisible();
    await expect(page.getByText(/Uploaded and extracted/).first()).toBeVisible();
    await expect(page.getByText(/Examination basis and limitation:/)).toBeVisible();
    await page.getByRole('button', { name: 'Print / Save as PDF' }).click();
    expect(await page.evaluate(() => (window as any).__printCalled)).toBe(true);
    await page.screenshot({ path: 'test-results/examination-working-paper.png', fullPage: true });
  });


  test('imports PAYE payroll evidence with separate gross, taxable, deducted and remitted totals', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /Load Sample Returns \(Ductus Pharmaceuticals\)/ }).click();
    await page.getByRole('button', { name: 'Upload third-party data' }).click();
    await page.getByRole('button', { name: 'PAYE Payroll' }).click();
    await expect(page.getByText(/PAYE note/)).toBeVisible();

    const csv = [
      'Financial Year,Payment Date,Employer TIN,Employer Name,Employee TIN,Employee Name,Employee Number,Gross Emoluments (UGX),Taxable Pay (UGX),PAYE Tax Deducted (UGX),PAYE Tax Remitted (UGX)',
      '2024/25,31/07/2024,,Example Employer Ltd,CM900000000001,Sample Employee,EMP-001,4500000,4200000,850000,850000',
    ].join('\n');
    await page.locator('input[type="file"]').last().setInputFiles({
      name: 'paye-payroll.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(csv),
    });

    await page.getByText('Check or change how the file columns were identified').click();
    await expect(page.getByText('PAYE payroll fields')).toBeVisible();
    await expect(page.getByText('PAYE payroll totals — separate bases')).toBeVisible();
    await expect(page.getByText('4,500,000').first()).toBeVisible();
    await expect(page.getByText('4,200,000').first()).toBeVisible();
    await expect(page.getByText('850,000').first()).toBeVisible();
  });


  test('imports synthetic EFRIS sales and shows only the IT vs EFRIS comparison', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /Load Sample Returns \(Ductus Pharmaceuticals\)/ }).click();
    await expect(page.getByRole('heading', { name: 'Income Tax sales vs EFRIS sales' })).toBeVisible();
    await page.getByRole('button', { name: 'Choose EFRIS sales file' }).click();
    const csv = [
      'Financial Year,Date,Seller TIN,Legal Name,Taxpayer Buyer TIN,Tax Payer Buyer Name,Fisical Document Number,Net Amount Ugx,LED Payable,Net Amount Ugx + LED Payable,Tax Amount Ugx',
      '2024/25,05/11/2024,1000358204,DUCTUS PHARMACEUTICALS LIMITED,1000211109,UNHCR,FDN-001,100000000,0,100000000,18000000',
    ].join('\\n');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'efris-sales-extract.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(csv),
    });
    await expect(page.getByText('Import preview')).toBeVisible();
    await expect(page.getByText('100,000,000').first()).toBeVisible();
    await page.getByRole('button', { name: 'Import matched EFRIS sales' }).click();
    await expect(page.getByRole('heading', { name: '3. IT vs EFRIS sales result' })).toBeVisible();
    await expect(page.getByText('EFRIS sales invoices', { exact: true })).toHaveCount(0);
    await expect(page.getByText(/Income Tax declared sales/)).toBeVisible();
    await expect(page.getByText(/EFRIS sales invoices/)).toBeVisible();
    await expect(page.getByText(/This is an examination indicator, not an assessment/)).toBeVisible();
  });

});