import type { ExternalSummaryRecord, ExternalTransactionRecord } from '../types/ura';

const STANDARD_VAT_RATE = 0.18;
const VAT_INCLUSIVE_DIVISOR = 1 + STANDARD_VAT_RATE;

export interface IfmisBuyerVariance {
  id: string;
  buyerTin: string;
  buyerName: string;
  financialYear: string;
  ifmisPaymentTotalInclusive: number;
  ifmisVatAmount: number;
  ifmisPaymentTotalExclusive: number;
  efrisInvoiceTotalExclusive: number;
  varianceExclusive: number;
  positiveVarianceExclusive: number;
  ifmisFdnCount: number;
  efrisInvoiceCount: number;
  unmatchedFdnCount: number;
  duplicateFdnRows: number;
  complete: boolean;
  vatBasisMethod: 'Matched EFRIS VAT' | 'Standard VAT-inclusive fallback (18%)' | 'Mixed matched and standard-rate fallback';
  verificationStatus: 'Requires debtor/timing verification' | 'No positive variance' | 'Incomplete evidence';
  reviewReasons: string[];
}

export interface IfmisEfrisReconciliation {
  payments: number;
  buyerGroups: number;
  completeBuyerGroups: number;
  incompleteBuyerGroups: number;
  potentialUndeclaredCount: number;
  potentialUndeclaredAmountExclusive: number;
  rows: IfmisBuyerVariance[];
  truncated: boolean;
}

function normalized(value: string | null | undefined): string {
  return String(value ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function finiteAmount(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function buyerTinFromIfmis(payment: ExternalTransactionRecord): string {
  return normalized(payment.ifmisBuyerTin || payment.counterpartyTin);
}

function paymentGrossAmount(payment: ExternalTransactionRecord): number | null {
  // Prefer the FDN value. If it is absent, use the available IFMIS payment
  // amount in descending order of specificity; these are treated as VAT-inclusive.
  return finiteAmount(payment.ifmisFdnAmount)
    ?? finiteAmount(payment.ifmisInvoiceAmountPaid)
    ?? finiteAmount(payment.ifmisEftAmount)
    ?? finiteAmount(payment.amount)
    ?? finiteAmount(payment.grossAmount);
}

/**
 * Compare IFMIS payments made by each buyer/payor with EFRIS invoices issued
 * by the active taxpayer to that same buyer, grouped by buyer TIN and FY.
 * IFMIS records are filtered to the active taxpayer as supplier by import.
 *
 * Where a unique same-buyer/FY/FDN EFRIS invoice exists, use its actual VAT
 * amount. If the FDN is absent or no unique corresponding EFRIS invoice is
 * available, treat the IFMIS amount as VAT-inclusive and extract VAT at the
 * standard 18% rate (gross / 1.18). This is an explicit working assumption,
 * disclosed in the metadata; it does not establish that a supply was
 * standard-rated. Officers must validate exemptions, zero-rating, mixed
 * supplies and other tax treatments before final conclusions.
 *
 * A positive variance is an examination lead and must be checked against
 * opening debtors, payment allocations, advances, retentions, part-payments
 * and payment/invoice timing differences.
 */
export function buildIfmisEfrisReconciliation(records: ExternalSummaryRecord[]): IfmisEfrisReconciliation {
  const payments = records.filter((record) => record.sourceType === 'ifmis')
    .flatMap((record) => record.transactionRows ?? []);
  const invoices = records.filter((record) => record.sourceType === 'efris_sales')
    .flatMap((record) => record.transactionRows ?? []);

  const invoiceByFdn = new Map<string, ExternalTransactionRecord[]>();
  for (const invoice of invoices) {
    const buyerTin = normalized(invoice.counterpartyTin);
    const fdn = normalized(invoice.reference);
    if (!buyerTin || !fdn) continue;
    const key = [buyerTin, invoice.financialYear, fdn].join('|');
    const matches = invoiceByFdn.get(key) ?? [];
    matches.push(invoice);
    invoiceByFdn.set(key, matches);
  }

  type BuyerGroup = {
    tin: string;
    name: string;
    fy: string;
    paymentInclusive: number;
    vatAmount: number;
    paymentExclusive: number;
    matchedVatCount: number;
    fallbackVatCount: number;
    ifmisFdns: Set<string>;
    efrisInvoices: ExternalTransactionRecord[];
    unmatchedFdnCount: number;
    duplicateFdnRows: number;
    incompletePaymentCount: number;
    reasons: Set<string>;
  };
  const groups = new Map<string, BuyerGroup>();

  for (const payment of payments) {
    const buyerTin = buyerTinFromIfmis(payment);
    if (!buyerTin) continue;
    const fy = payment.financialYear;
    const key = [buyerTin, fy].join('|');
    let group = groups.get(key);
    if (!group) {
      group = {
        tin: buyerTin,
        name: String(payment.ifmisBuyerName || payment.counterpartyName || '').trim(),
        fy,
        paymentInclusive: 0,
        vatAmount: 0,
        paymentExclusive: 0,
        matchedVatCount: 0,
        fallbackVatCount: 0,
        ifmisFdns: new Set(),
        efrisInvoices: [],
        unmatchedFdnCount: 0,
        duplicateFdnRows: 0,
        incompletePaymentCount: 0,
        reasons: new Set(),
      };
      groups.set(key, group);
    } else if (!group.name) {
      group.name = String(payment.ifmisBuyerName || payment.counterpartyName || '').trim();
    }

    const fdn = normalized(payment.ifmisFdn);
    if (fdn && group.ifmisFdns.has(fdn)) {
      group.duplicateFdnRows += 1;
      continue;
    }
    if (fdn) group.ifmisFdns.add(fdn);
    else {
      group.unmatchedFdnCount += 1;
      group.reasons.add('One or more IFMIS payments have no FDN; the available payment amount has been treated as VAT-inclusive at 18%.');
    }

    const gross = paymentGrossAmount(payment);
    if (gross === null) {
      group.incompletePaymentCount += 1;
      group.reasons.add('An IFMIS payment has no usable FDN amount, invoice amount paid, EFT amount or payment amount.');
      continue;
    }
    group.paymentInclusive = Number((group.paymentInclusive + gross).toFixed(2));

    const matches = fdn ? (invoiceByFdn.get([buyerTin, fy, fdn].join('|')) ?? []) : [];
    if (matches.length === 1) {
      const actualVat = finiteAmount(matches[0].taxAmount);
      if (actualVat !== null && actualVat <= gross) {
        group.vatAmount = Number((group.vatAmount + actualVat).toFixed(2));
        group.paymentExclusive = Number((group.paymentExclusive + gross - actualVat).toFixed(2));
        group.matchedVatCount += 1;
        continue;
      }
      group.reasons.add('The matched EFRIS VAT amount is missing or inconsistent with the IFMIS payment; the 18% VAT-inclusive fallback has been applied.');
    } else if (fdn && matches.length > 1) {
      group.reasons.add('More than one EFRIS invoice matches this buyer TIN and FDN; the 18% VAT-inclusive fallback has been applied pending manual review.');
    } else if (fdn && matches.length === 0) {
      group.reasons.add('No EFRIS invoice with this buyer TIN and FDN was found; the IFMIS amount has been treated as VAT-inclusive at 18%.');
    }

    const extractedVat = gross - gross / VAT_INCLUSIVE_DIVISOR;
    const exclusive = gross / VAT_INCLUSIVE_DIVISOR;
    group.vatAmount = Number((group.vatAmount + extractedVat).toFixed(2));
    group.paymentExclusive = Number((group.paymentExclusive + exclusive).toFixed(2));
    group.fallbackVatCount += 1;
  }

  for (const invoice of invoices) {
    const buyerTin = normalized(invoice.counterpartyTin);
    if (!buyerTin) continue;
    const group = groups.get([buyerTin, invoice.financialYear].join('|'));
    if (group) group.efrisInvoices.push(invoice);
  }

  const rows: IfmisBuyerVariance[] = Array.from(groups.values()).map((group) => {
    const invoiceAmounts = group.efrisInvoices.map((invoice) => finiteAmount(invoice.netAmount));
    const efrisComplete = invoiceAmounts.every((amount) => amount !== null);
    const efrisTotal = efrisComplete
      ? Number(invoiceAmounts.reduce<number>((sum, amount) => sum + (amount ?? 0), 0).toFixed(2))
      : 0;
    if (!efrisComplete) group.reasons.add('One or more issued EFRIS invoices have no VAT-exclusive net amount.');
    if (group.efrisInvoices.length === 0) {
      group.reasons.add('No issued EFRIS invoice was found for this buyer in the financial year; the IFMIS payment is included using the 18% VAT-inclusive assumption.');
    }
    const complete = group.incompletePaymentCount === 0 && efrisComplete;
    const variance = Number((group.paymentExclusive - efrisTotal).toFixed(2));
    const positive = Math.max(0, variance);
    const verificationStatus: IfmisBuyerVariance['verificationStatus'] = !complete
      ? 'Incomplete evidence'
      : positive > 1
      ? 'Requires debtor/timing verification'
      : 'No positive variance';
    const vatBasisMethod = group.matchedVatCount > 0 && group.fallbackVatCount > 0
      ? 'Mixed matched and standard-rate fallback'
      : group.fallbackVatCount > 0
      ? 'Standard VAT-inclusive fallback (18%)'
      : 'Matched EFRIS VAT';
    return {
      id: [group.tin, group.fy].join('-'),
      buyerTin: group.tin,
      buyerName: group.name,
      financialYear: group.fy,
      ifmisPaymentTotalInclusive: Number(group.paymentInclusive.toFixed(2)),
      ifmisVatAmount: Number(group.vatAmount.toFixed(2)),
      ifmisPaymentTotalExclusive: Number(group.paymentExclusive.toFixed(2)),
      efrisInvoiceTotalExclusive: efrisTotal,
      varianceExclusive: variance,
      positiveVarianceExclusive: positive,
      ifmisFdnCount: group.ifmisFdns.size,
      efrisInvoiceCount: group.efrisInvoices.length,
      unmatchedFdnCount: group.unmatchedFdnCount,
      duplicateFdnRows: group.duplicateFdnRows,
      complete,
      vatBasisMethod,
      verificationStatus,
      reviewReasons: Array.from(group.reasons),
    };
  });

  const completeRows = rows.filter((row) => row.complete);
  return {
    payments: payments.length,
    buyerGroups: rows.length,
    completeBuyerGroups: completeRows.length,
    incompleteBuyerGroups: rows.length - completeRows.length,
    potentialUndeclaredCount: completeRows.filter((row) => row.positiveVarianceExclusive > 1).length,
    potentialUndeclaredAmountExclusive: Number(completeRows.reduce((sum, row) => sum + row.positiveVarianceExclusive, 0).toFixed(2)),
    rows,
    truncated: records.some((record) =>
      (record.sourceType === 'ifmis' || record.sourceType === 'efris_sales') &&
      record.transactionRowsTruncated === true
    ),
  };
}
