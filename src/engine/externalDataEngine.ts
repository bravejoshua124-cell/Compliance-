import * as XLSX from 'xlsx';
import type { ExternalDataset, ExternalSourceType, ExternalTransaction } from '../types/externalData';

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const pick = (row: Record<string, string>, aliases: string[]) => {
  const keys = Object.keys(row);
  const exact = keys.find((key) => aliases.some((alias) => norm(key) === norm(alias)));
  const partial = keys.find((key) => aliases.some((alias) => norm(key).includes(norm(alias))));
  return row[exact ?? partial ?? ''] ?? '';
};
const num = (value: string): number | null => {
  if (!value.trim()) return null;
  const parsed = Number(value.replace(/[, UGX]/gi, '').trim());
  return Number.isFinite(parsed) ? parsed : null;
};

// WHT extracts use day/month/year. Preserve unrecognised values rather than guessing.
const date = (value: string) => {
  if (!value) return '';
  const match = value.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  if (match) return `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString().slice(0, 10);
};

export const sourceLabel = (source: ExternalSourceType) =>
  source === 'efris_sales' ? 'EFRIS sales' :
  source === 'efris_purchases' ? 'EFRIS purchases' :
  source === 'wht' ? 'WHT third-party' : 'VAT declaration';

export async function importExternalFile(file: File, source: ExternalSourceType): Promise<ExternalDataset> {
  const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: false });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!sheet) throw new Error('No worksheet found.');
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '', raw: false });
  if (!rows.length) throw new Error('No data rows found.');

  const rawRows = rows.map((row) =>
    Object.fromEntries(Object.entries(row).map(([key, value]) => [key, String(value ?? '')]))
  );
  const rawHeaders = Object.keys(rawRows[0]);
  const warnings: string[] = [];

  if (source === 'vat') {
    warnings.push('VAT headings require officer confirmation. No VAT values are used in reconciliation until mapped.');
    return {
      id: crypto.randomUUID(), source, fileName: file.name, importedAt: new Date().toISOString(),
      rowCount: rawRows.length, warnings, transactions: [], rawHeaders, rawRows,
    };
  }

  const transactions: ExternalTransaction[] = rawRows.map((row, index) => {
    const isWht = source === 'wht';
    const supplierTin = pick(row, ['Supplier Identification Number', 'Supplier TIN']);
    const supplierName = pick(row, ['Supplier Name']);
    const payerTin = pick(row, ['Taxpayer Identification Number', 'Taxpayer TIN']);
    const payerName = pick(row, ['Taxpayer Name']);
    const sellerTin = pick(row, ['Seller TIN']);
    const sellerName = pick(row, ['Legal Name', 'Seller Name']);
    const buyerTin = pick(row, ['Taxpayer Buyer TIN', 'Buyer TIN']);
    const buyerName = pick(row, ['Tax Payer Buyer Name', 'Taxpayer Buyer Name', 'Buyer Name']);
    const isSales = source === 'efris_sales';
    const taxpayerTin = isWht ? supplierTin : isSales ? sellerTin : buyerTin;
    const taxpayerName = isWht ? supplierName : isSales ? sellerName : buyerName;
    const counterpartyTin = isWht ? payerTin : isSales ? buyerTin : sellerTin;
    const counterpartyName = isWht ? payerName : isSales ? buyerName : sellerName;
    const paid = num(pick(row, ['Amount Paid']));
    const net = num(pick(row, ['Net Amount Ugx', 'Net Amount UGX', 'Net Amount']));
    const tax = num(pick(row, ['Tax Amount Ugx', 'Tax Amount', 'VAT Amount']));
    return {
      id: `${file.name}-row-${index + 2}`, source, sourceFile: file.name, sourceRow: index + 2,
      transactionDate: date(pick(row, isWht ? ['Payment Date'] : ['Date', 'Invoice Date'])),
      periodFrom: date(pick(row, ['Return From Date'])),
      periodTo: date(pick(row, ['Return To Date'])),
      financialYear: pick(row, ['Financial Year', 'Fiscal Year']),
      taxpayerTin, taxpayerName, counterpartyTin, counterpartyName,
      reference: isWht ? '' : pick(row, ['Fisical Document Number', 'Fiscal Document Number', 'Invoice Number']),
      returnNumber: isWht ? pick(row, ['Return Number']) : undefined,
      netAmount: net, taxAmount: tax,
      grossAmount: isWht ? paid : net !== null && tax !== null ? net + tax : net,
      taxRate: num(pick(row, ['Tax Rate'])),
      taxDeducted: num(pick(row, ['Tax Deducted'])),
      taxRemitted: num(pick(row, ['Tax Remitted'])),
      description: pick(row, ['Item Name (By the Client)', 'Business Activty Desc', 'Payment Nature Description']),
      invoiceCategory: pick(row, ['Invoice Category Nm', 'Tax Category Cd']),
      raw: row,
    };
  });

  const missingTin = transactions.filter((item) => !item.taxpayerTin || !item.counterpartyTin).length;
  if (missingTin) warnings.push(`${missingTin} row(s) have incomplete TINs and cannot be reliably matched.`);
  if (isNaN(transactions.length)) warnings.push('The imported row count could not be validated.');
  return {
    id: crypto.randomUUID(), source, fileName: file.name, importedAt: new Date().toISOString(),
    rowCount: transactions.length, warnings, transactions, rawHeaders, rawRows,
  };
}

export function validateWhtRecords(datasets: ExternalDataset[]) {
  return datasets.filter((dataset) => dataset.source === 'wht')
    .flatMap((dataset) => dataset.transactions)
    .map((payment) => {
      const expected = payment.grossAmount !== null && payment.taxRate !== null
        ? payment.grossAmount * payment.taxRate / 100 : null;
      const taxVariance = expected !== null && payment.taxDeducted !== null
        ? payment.taxDeducted - expected : null;
      const remittanceVariance = payment.taxDeducted !== null && payment.taxRemitted !== null
        ? payment.taxRemitted - payment.taxDeducted : null;
      const tolerance = 1;
      return {
        payment, expectedTax: expected, taxVariance, remittanceVariance,
        status: taxVariance === null || remittanceVariance === null ? 'Requires manual review' as const
          : Math.abs(taxVariance) <= tolerance && Math.abs(remittanceVariance) <= tolerance
            ? 'Arithmetic agrees' as const : 'Difference identified' as const,
      };
    });
}

export function reconcileEfrisAndWht(datasets: ExternalDataset[]) {
  const sales = datasets.filter((dataset) => dataset.source === 'efris_sales').flatMap((dataset) => dataset.transactions);
  const payments = datasets.filter((dataset) => dataset.source === 'wht').flatMap((dataset) => dataset.transactions);
  const usedInvoiceIds = new Set<string>();
  const matches = payments.map((payment) => {
    const sameParty = sales.filter((invoice) =>
      invoice.taxpayerTin === payment.taxpayerTin && invoice.counterpartyTin === payment.counterpartyTin
    );
    const withinWindow = sameParty.filter((invoice) => {
      if (!invoice.transactionDate || !payment.transactionDate) return false;
      const days = Math.abs(Date.parse(invoice.transactionDate) - Date.parse(payment.transactionDate)) / 86400000;
      return Number.isFinite(days) && days <= 180;
    });
    const amountCandidates = withinWindow.filter((invoice) => {
      const amounts = [invoice.netAmount, invoice.grossAmount].filter((value): value is number => value !== null);
      return payment.grossAmount !== null && amounts.some((value) =>
        Math.abs(value - payment.grossAmount!) <= Math.max(5000, value * 0.02)
      );
    });
    const availableAmountCandidates = amountCandidates.filter((invoice) => !usedInvoiceIds.has(invoice.id));
    const exactReferenceCandidates = availableAmountCandidates.filter((invoice) =>
      invoice.reference && payment.reference && invoice.reference === payment.reference
    );
    const chosen = exactReferenceCandidates.length === 1 ? exactReferenceCandidates[0]
      : availableAmountCandidates.length === 1 ? availableAmountCandidates[0] : undefined;
    if (chosen) usedInvoiceIds.add(chosen.id);
    const ambiguous = !chosen && availableAmountCandidates.length > 1;
    const status = chosen
      ? chosen.reference && payment.reference && chosen.reference === payment.reference
        ? 'Exact match' : 'Possible match – party, amount and date'
      : ambiguous ? 'Possible match – multiple candidates'
      : withinWindow.length ? 'Possible match – amount differs or partial payment'
      : sameParty.length ? 'Timing / date difference – review'
      : 'Unmatched – no same-party EFRIS sale';
    return { payment, matched: chosen ?? null, status };
  });
  return {
    salesCount: sales.length, whtCount: payments.length,
    matched: matches.filter((item) => item.matched).length,
    unmatched: matches.filter((item) => item.status.startsWith('Unmatched')).length,
    matches,
  };
}
