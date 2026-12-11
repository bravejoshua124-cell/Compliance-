import type { ExternalSummaryRecord, ExternalTransactionRecord } from '../types/ura';

export interface IfmisTinVariance {
  id: string;
  taxpayerTin: string;
  financialYear: string;
  ifmisFdnCount: number;
  efrisInvoiceCount: number;
  duplicateFdnRows: number;
  ifmisFdnAmountInclusive: number;
  ifmisVatAmount: number;
  ifmisAmountExclusive: number;
  efrisAmountExclusive: number;
  varianceExclusive: number;
  positiveVarianceExclusive: number;
  complete: boolean;
  reviewReasons: string[];
}

export interface IfmisEfrisReconciliation {
  payments: number;
  taxpayerGroups: number;
  matchedFdnCount: number;
  unmatchedFdnCount: number;
  duplicateFdnRows: number;
  potentialUndeclaredCount: number;
  potentialUndeclaredAmountExclusive: number;
  rows: IfmisTinVariance[];
  truncated: boolean;
}

function normalized(value: string | null | undefined): string {
  return String(value ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function finiteAmount(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * Reconciles IFMIS FDN values to issued EFRIS invoices at taxpayer-TIN and
 * financial-year level. The supplier's TIN is the unique taxpayer key.
 *
 * IFMIS FDN Amount is VAT-inclusive. Its VAT-exclusive base is calculated
 * only where the same FDN is found exactly once in the EFRIS extract for the
 * same supplier TIN and financial year; the invoice's actual VAT amount is
 * deducted. No standard-rate assumption is made. Repeated IFMIS rows for the
 * same TIN/FDN/FY are counted once to avoid duplicate invoice values.
 *
 * A positive variance means the VAT-exclusive IFMIS FDN base exceeds the
 * VAT-exclusive value of issued EFRIS invoices for that TIN/FY. Incomplete
 * identity or FDN/VAT evidence is disclosed and is not silently treated as 0.
 */
export function buildIfmisEfrisReconciliation(records: ExternalSummaryRecord[]): IfmisEfrisReconciliation {
  const payments = records.filter((record) => record.sourceType === 'ifmis')
    .flatMap((record) => record.transactionRows ?? []);
  const invoices = records.filter((record) => record.sourceType === 'efris_sales')
    .flatMap((record) => record.transactionRows ?? []);

  const invoiceGroups = new Map<string, ExternalTransactionRecord[]>();
  for (const invoice of invoices) {
    const tin = normalized(invoice.taxpayerTin);
    if (!tin) continue;
    const key = [tin, invoice.financialYear, normalized(invoice.reference)].join('|');
    const group = invoiceGroups.get(key) ?? [];
    group.push(invoice);
    invoiceGroups.set(key, group);
  }

  type TinFyGroup = {
    tin: string;
    fy: string;
    efrisInvoices: ExternalTransactionRecord[];
    ifmisFdnKeys: Set<string>;
    ifmisFdnInclusive: number;
    ifmisVat: number;
    ifmisExclusive: number;
    matchedFdnCount: number;
    unmatchedFdnCount: number;
    duplicateFdnRows: number;
    reasons: Set<string>;
  };
  const groups = new Map<string, TinFyGroup>();

  for (const payment of payments) {
    const tin = normalized(payment.taxpayerTin);
    const fy = payment.financialYear;
    if (!tin) continue;
    const groupKey = [tin, fy].join('|');
    let group = groups.get(groupKey);
    if (!group) {
      group = {
        tin, fy, efrisInvoices: [], ifmisFdnKeys: new Set(),
        ifmisFdnInclusive: 0, ifmisVat: 0, ifmisExclusive: 0,
        matchedFdnCount: 0, unmatchedFdnCount: 0, duplicateFdnRows: 0,
        reasons: new Set(),
      };
      groups.set(groupKey, group);
    }

    const fdn = normalized(payment.ifmisFdn);
    const fdnAmount = finiteAmount(payment.ifmisFdnAmount);
    if (!fdn) {
      group.reasons.add('One or more IFMIS rows have no FDN; the FDN amount cannot be reconciled.');
      continue;
    }
    const fdnKey = [tin, fy, fdn].join('|');
    if (group.ifmisFdnKeys.has(fdnKey)) {
      group.duplicateFdnRows += 1;
      continue;
    }
    group.ifmisFdnKeys.add(fdnKey);
    if (fdnAmount === null) {
      group.reasons.add('One or more IFMIS FDN amounts are unavailable.');
      continue;
    }

    const invoiceMatches = invoiceGroups.get(fdnKey) ?? [];
    if (invoiceMatches.length !== 1) {
      group.unmatchedFdnCount += 1;
      group.reasons.add(invoiceMatches.length === 0
        ? 'An IFMIS FDN could not be matched to an issued EFRIS invoice for the same taxpayer TIN and financial year.'
        : 'An IFMIS FDN matched multiple EFRIS invoices; manual review is required.');
      continue;
    }

    const invoice = invoiceMatches[0];
    const vat = finiteAmount(invoice.taxAmount);
    const net = finiteAmount(invoice.netAmount);
    if (vat === null || net === null) {
      group.unmatchedFdnCount += 1;
      group.reasons.add('The matched EFRIS invoice has no complete VAT-exclusive amount and VAT amount.');
      continue;
    }

    const exclusive = Number((fdnAmount - vat).toFixed(2));
    if (exclusive < 0) {
      group.unmatchedFdnCount += 1;
      group.reasons.add('The EFRIS VAT amount exceeds the IFMIS FDN amount; verify source values.');
      continue;
    }
    group.ifmisFdnInclusive = Number((group.ifmisFdnInclusive + fdnAmount).toFixed(2));
    group.ifmisVat = Number((group.ifmisVat + vat).toFixed(2));
    group.ifmisExclusive = Number((group.ifmisExclusive + exclusive).toFixed(2));
    group.matchedFdnCount += 1;
  }

  for (const invoice of invoices) {
    const tin = normalized(invoice.taxpayerTin);
    if (!tin) continue;
    const group = groups.get([tin, invoice.financialYear].join('|'));
    if (group) group.efrisInvoices.push(invoice);
  }

  const rows: IfmisTinVariance[] = Array.from(groups.values()).map((group) => {
    const efrisAmounts = group.efrisInvoices.map((invoice) => finiteAmount(invoice.netAmount));
    const efrisComplete = efrisAmounts.every((amount) => amount !== null);
    const efrisAmountExclusive = efrisComplete
      ? Number((efrisAmounts.reduce<number>((sum, amount) => sum + (amount ?? 0), 0)).toFixed(2))
      : 0;
    if (!efrisComplete) group.reasons.add('One or more EFRIS invoices have no VAT-exclusive net amount.');
    const complete = group.reasons.size === 0 && group.matchedFdnCount > 0 && efrisComplete;
    const varianceExclusive = complete
      ? Number((group.ifmisExclusive - efrisAmountExclusive).toFixed(2))
      : 0;
    return {
      id: [group.tin, group.fy].join('-'),
      taxpayerTin: group.tin,
      financialYear: group.fy,
      ifmisFdnCount: group.matchedFdnCount,
      efrisInvoiceCount: group.efrisInvoices.length,
      duplicateFdnRows: group.duplicateFdnRows,
      ifmisFdnAmountInclusive: group.ifmisFdnInclusive,
      ifmisVatAmount: group.ifmisVat,
      ifmisAmountExclusive: group.ifmisExclusive,
      efrisAmountExclusive,
      varianceExclusive,
      positiveVarianceExclusive: complete ? Math.max(0, varianceExclusive) : 0,
      complete,
      reviewReasons: Array.from(group.reasons),
    };
  });

  const allIfmisTins = new Set(payments.map((payment) => normalized(payment.taxpayerTin)).filter(Boolean));
  const matchedFdnCount = rows.reduce((sum, row) => sum + row.ifmisFdnCount, 0);
  const unmatchedFdnCount = rows.reduce((sum, row) => sum + (row.complete ? 0 : 1), 0);
  const duplicateFdnRows = rows.reduce((sum, row) => sum + row.duplicateFdnRows, 0);
  return {
    payments: payments.length,
    taxpayerGroups: allIfmisTins.size,
    matchedFdnCount,
    unmatchedFdnCount,
    duplicateFdnRows,
    potentialUndeclaredCount: rows.filter((row) => row.complete && row.varianceExclusive > 1).length,
    potentialUndeclaredAmountExclusive: Number(rows.reduce((sum, row) => sum + row.positiveVarianceExclusive, 0).toFixed(2)),
    rows,
    truncated: records.some((record) =>
      (record.sourceType === 'ifmis' || record.sourceType === 'efris_sales') &&
      record.transactionRowsTruncated === true
    ),
  };
}
