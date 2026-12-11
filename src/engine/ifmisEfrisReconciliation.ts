import type { ExternalSummaryRecord, ExternalTransactionRecord } from '../types/ura';

export type IfmisMatchStatus =
  | 'Matched by FDN'
  | 'FDN matched – amount differs'
  | 'Matched by supplier, buyer, amount and date'
  | 'Possible match – review amount or timing'
  | 'Multiple possible EFRIS invoices'
  | 'No EFRIS invoice found – review'
  | 'FDN not found in EFRIS – review';

export interface IfmisEfrisMatch {
  id: string;
  payment: ExternalTransactionRecord;
  invoice: ExternalTransactionRecord | null;
  status: IfmisMatchStatus;
  amountDifference: number | null;
  candidateCount: number;
  matchBasis: string;
}

export interface IfmisEfrisReconciliation {
  payments: number;
  withFdn: number;
  withoutFdn: number;
  matched: number;
  amountDifferences: number;
  unmatched: number;
  ambiguous: number;
  rows: IfmisEfrisMatch[];
  truncated: boolean;
}

function normalized(value: string | null | undefined): string {
  return String(value ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function parseDmy(value: string | null): number | null {
  if (!value) return null;
  const match = value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) return null;
  const [, d, m, y] = match;
  const timestamp = Date.UTC(Number(y), Number(m) - 1, Number(d));
  const date = new Date(timestamp);
  return date.getUTCFullYear() === Number(y) && date.getUTCMonth() === Number(m) - 1
    && date.getUTCDate() === Number(d) ? timestamp : null;
}

function comparableAmounts(invoice: ExternalTransactionRecord): number[] {
  return [invoice.grossAmount, invoice.netAmount, invoice.amount]
    .filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
}

function nearestDifference(paymentAmount: number | null, invoice: ExternalTransactionRecord): number | null {
  if (paymentAmount === null) return null;
  const amounts = comparableAmounts(invoice);
  if (!amounts.length) return null;
  return amounts.reduce((best, value) =>
    Math.abs(value - paymentAmount) < Math.abs(best - paymentAmount) ? value : best
  , amounts[0]) - paymentAmount;
}

function withinAmountTolerance(paymentAmount: number | null, invoice: ExternalTransactionRecord, pct: number, absolute: number): boolean {
  const difference = nearestDifference(paymentAmount, invoice);
  if (difference === null || paymentAmount === null) return false;
  const basis = Math.max(...comparableAmounts(invoice).map(Math.abs), Math.abs(paymentAmount));
  return Math.abs(difference) <= Math.max(absolute, basis * pct / 100);
}

/**
 * Match IFMIS payments to the active taxpayer's EFRIS sales.
 * FDN is the primary key. Fallback matching is deliberately conservative and
 * produces review statuses rather than asserting that a payment is undeclared.
 */
export function buildIfmisEfrisReconciliation(
  records: ExternalSummaryRecord[],
  dateWindowDays = 180,
  amountTolerancePct = 2,
  absoluteTolerance = 5000
): IfmisEfrisReconciliation {
  const payments = records.filter((record) => record.sourceType === 'ifmis')
    .flatMap((record) => record.transactionRows ?? []);
  const invoices = records.filter((record) => record.sourceType === 'efris_sales')
    .flatMap((record) => record.transactionRows ?? []);
  const usedFallbackInvoices = new Set<string>();

  const rows = payments.map((payment): IfmisEfrisMatch => {
    const fdn = normalized(payment.ifmisFdn);
    const paymentAmount = payment.ifmisInvoiceAmountPaid ?? payment.amount;
    if (fdn) {
      const direct = invoices.filter((invoice) => normalized(invoice.reference) === fdn);
      if (direct.length === 1) {
        const invoice = direct[0];
        const difference = nearestDifference(paymentAmount, invoice);
        const agrees = withinAmountTolerance(paymentAmount, invoice, amountTolerancePct, absoluteTolerance);
        return {
          id: payment.id, payment, invoice,
          status: agrees ? 'Matched by FDN' : 'FDN matched – amount differs',
          amountDifference: difference, candidateCount: 1,
          matchBasis: 'Exact FDN reference',
        };
      }
      if (direct.length > 1) {
        return { id: payment.id, payment, invoice: null, status: 'Multiple possible EFRIS invoices',
          amountDifference: null, candidateCount: direct.length, matchBasis: 'FDN returned more than one EFRIS row' };
      }
      return { id: payment.id, payment, invoice: null, status: 'FDN not found in EFRIS – review',
        amountDifference: null, candidateCount: 0, matchBasis: 'FDN not present in uploaded EFRIS sales extract' };
    }

    const buyerTin = normalized(payment.ifmisBuyerTin || payment.counterpartyTin);
    const supplierMatches = invoices.filter((invoice) =>
      buyerTin && normalized(invoice.counterpartyTin) === buyerTin
    );
    const paymentDate = parseDmy(payment.transactionDate);
    const dateMatches = supplierMatches.filter((invoice) => {
      const invoiceDate = parseDmy(invoice.transactionDate);
      return paymentDate !== null && invoiceDate !== null
        && Math.abs(paymentDate - invoiceDate) / 86400000 <= dateWindowDays;
    });
    const amountMatches = dateMatches.filter((invoice) =>
      withinAmountTolerance(paymentAmount, invoice, amountTolerancePct, absoluteTolerance)
    );
    const available = amountMatches.filter((invoice) => !usedFallbackInvoices.has(invoice.id));

    if (available.length === 1) {
      const invoice = available[0];
      usedFallbackInvoices.add(invoice.id);
      return { id: payment.id, payment, invoice, status: 'Matched by supplier, buyer, amount and date',
        amountDifference: nearestDifference(paymentAmount, invoice), candidateCount: 1,
        matchBasis: 'Buyer TIN, amount within tolerance and date within ' + dateWindowDays + ' days' };
    }
    if (available.length > 1) {
      return { id: payment.id, payment, invoice: null, status: 'Multiple possible EFRIS invoices',
        amountDifference: null, candidateCount: available.length, matchBasis: 'Buyer TIN, amount and date produced multiple candidates' };
    }
    if (dateMatches.length > 0) {
      return { id: payment.id, payment, invoice: null, status: 'Possible match – review amount or timing',
        amountDifference: null, candidateCount: dateMatches.length, matchBasis: 'Same buyer and date window; payment may be partial, net of retention or otherwise on a different amount basis' };
    }
    return { id: payment.id, payment, invoice: null, status: 'No EFRIS invoice found – review',
      amountDifference: null, candidateCount: supplierMatches.length,
      matchBasis: supplierMatches.length ? 'Buyer TIN exists, but no invoice falls within the date window' : 'No invoice for the IFMIS buyer TIN in the uploaded EFRIS extract' };
  });

  return {
    payments: payments.length,
    withFdn: payments.filter((payment) => Boolean(normalized(payment.ifmisFdn))).length,
    withoutFdn: payments.filter((payment) => !normalized(payment.ifmisFdn)).length,
    matched: rows.filter((row) => row.invoice !== null).length,
    amountDifferences: rows.filter((row) => row.status === 'FDN matched – amount differs').length,
    unmatched: rows.filter((row) => row.status === 'No EFRIS invoice found – review' || row.status === 'FDN not found in EFRIS – review').length,
    ambiguous: rows.filter((row) => row.status === 'Multiple possible EFRIS invoices' || row.status === 'Possible match – review amount or timing').length,
    rows,
    truncated: records.some((record) => (record.sourceType === 'ifmis' || record.sourceType === 'efris_sales') && record.transactionRowsTruncated === true),
  };
}
