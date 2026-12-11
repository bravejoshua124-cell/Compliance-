import type { ExternalSummaryRecord, ExternalTransactionRecord } from '../types/ura';

export interface IfmisBuyerVariance {
  id: string;
  buyerTin: string;
  buyerName: string;
  financialYear: string;
  ifmisPaymentTotalInclusive: number;
  ifmisVatAmount: number | null;
  ifmisPaymentTotalExclusive: number | null;
  efrisInvoiceTotalExclusive: number;
  varianceExclusive: number | null;
  positiveVarianceExclusive: number;
  ifmisFdnCount: number;
  efrisInvoiceCount: number;
  unmatchedFdnCount: number;
  duplicateFdnRows: number;
  complete: boolean;
  verificationStatus: 'Requires VAT-basis verification' | 'Requires debtor/timing verification' | 'No positive variance' | 'Incomplete evidence';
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
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function buyerTinFromIfmis(payment: ExternalTransactionRecord): string {
  return normalized(payment.ifmisBuyerTin || payment.counterpartyTin);
}

/**
 * Third-party sales verification at buyer/payor TIN and financial-year level.
 * IFMIS rows are first restricted to the active taxpayer as supplier by the
 * importer. Here, IFMIS buyer TIN is matched to the EFRIS buyer/counterparty
 * TIN; EFRIS rows belong to the active taxpayer as seller.
 *
 * FDN is used only to establish the VAT component of an IFMIS amount where a
 * unique corresponding EFRIS invoice exists for the same buyer and FY. No
 * VAT rate is assumed. Where there is no invoice (or VAT evidence is
 * incomplete), the buyer is retained in metadata but excluded from the
 * VAT-exclusive headline total until the VAT basis is substantiated.
 *
 * A positive difference is an examination lead. It must be tested against
 * opening debtors, payment allocations, advances, retentions and timing
 * differences before being treated as undeclared sales.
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
    vatKnown: boolean;
    paymentExclusive: number;
    ifmisFdns: Set<string>;
    efrisInvoices: ExternalTransactionRecord[];
    unmatchedFdnCount: number;
    duplicateFdnRows: number;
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
        vatKnown: true,
        paymentExclusive: 0,
        ifmisFdns: new Set(),
        efrisInvoices: [],
        unmatchedFdnCount: 0,
        duplicateFdnRows: 0,
        reasons: new Set(),
      };
      groups.set(key, group);
    } else if (!group.name) {
      group.name = String(payment.ifmisBuyerName || payment.counterpartyName || '').trim();
    }

    const fdn = normalized(payment.ifmisFdn);
    const amount = finiteAmount(payment.ifmisFdnAmount);
    if (!fdn) {
      group.vatKnown = false;
      group.unmatchedFdnCount += 1;
      group.reasons.add('An IFMIS payment has no FDN, so its VAT component cannot be verified.');
      continue;
    }
    if (group.ifmisFdns.has(fdn)) {
      group.duplicateFdnRows += 1;
      continue;
    }
    group.ifmisFdns.add(fdn);
    if (amount === null) {
      group.vatKnown = false;
      group.unmatchedFdnCount += 1;
      group.reasons.add('An IFMIS FDN amount is unavailable.');
      continue;
    }
    group.paymentInclusive = Number((group.paymentInclusive + amount).toFixed(2));

    const matches = invoiceByFdn.get([buyerTin, fy, fdn].join('|')) ?? [];
    if (matches.length !== 1) {
      group.vatKnown = false;
      group.unmatchedFdnCount += 1;
      group.reasons.add(matches.length === 0
        ? 'No EFRIS invoice with this buyer TIN and FDN was found; VAT-exclusive basis is unverified.'
        : 'More than one EFRIS invoice matches this buyer TIN and FDN; manual review is required.');
      continue;
    }
    const vat = finiteAmount(matches[0].taxAmount);
    if (vat === null || vat < 0 || vat > amount) {
      group.vatKnown = false;
      group.unmatchedFdnCount += 1;
      group.reasons.add('The matched EFRIS VAT amount is missing or inconsistent with the IFMIS FDN amount.');
      continue;
    }
    group.vatAmount = Number((group.vatAmount + vat).toFixed(2));
    group.paymentExclusive = Number((group.paymentExclusive + amount - vat).toFixed(2));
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
      group.reasons.add('No issued EFRIS invoice was found for this buyer in the financial year.');
    }
    const complete = group.vatKnown && group.ifmisFdns.size > 0 && efrisComplete;
    const variance = complete ? Number((group.paymentExclusive - efrisTotal).toFixed(2)) : null;
    const positive = variance === null ? 0 : Math.max(0, variance);
    const verificationStatus: IfmisBuyerVariance['verificationStatus'] = !complete
      ? 'Requires VAT-basis verification'
      : positive > 1
      ? 'Requires debtor/timing verification'
      : 'No positive variance';
    return {
      id: [group.tin, group.fy].join('-'),
      buyerTin: group.tin,
      buyerName: group.name,
      financialYear: group.fy,
      ifmisPaymentTotalInclusive: Number(group.paymentInclusive.toFixed(2)),
      ifmisVatAmount: group.vatKnown ? Number(group.vatAmount.toFixed(2)) : null,
      ifmisPaymentTotalExclusive: group.vatKnown ? Number(group.paymentExclusive.toFixed(2)) : null,
      efrisInvoiceTotalExclusive: efrisTotal,
      varianceExclusive: variance,
      positiveVarianceExclusive: positive,
      ifmisFdnCount: group.ifmisFdns.size,
      efrisInvoiceCount: group.efrisInvoices.length,
      unmatchedFdnCount: group.unmatchedFdnCount,
      duplicateFdnRows: group.duplicateFdnRows,
      complete,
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
