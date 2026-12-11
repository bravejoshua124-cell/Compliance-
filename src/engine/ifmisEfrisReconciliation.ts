import type { ExternalSummaryRecord, ExternalTransactionRecord } from '../types/ura';

export type IfmisMatchStatus =
  | 'Invoice issued – exclusive amounts agree'
  | 'Possible different / omitted transaction – amounts differ'
  | 'Payer not shown on the FDN invoice'
  | 'FDN not found in EFRIS – review'
  | 'FDN amount unavailable'
  | 'EFRIS VAT amount or net amount unavailable'
  | 'No FDN – potential un-fiscalised payment';

export interface IfmisEfrisMatch {
  id: string;
  payment: ExternalTransactionRecord;
  invoice: ExternalTransactionRecord | null;
  status: IfmisMatchStatus;
  fdnAmountInclusive: number | null;
  efrisAmountExclusive: number | null;
  exclusiveDifference: number | null;
  payerAppears: boolean | null;
  potentialUndeclaredSales: boolean;
  potentialSalesAmountInclusive: number | null;
}

export interface IfmisEfrisReconciliation {
  payments: number;
  payerAppears: number;
  amountsAgree: number;
  amountDifferences: number;
  notFound: number;
  potentialUndeclaredCount: number;
  potentialUndeclaredAmountInclusive: number;
  rows: IfmisEfrisMatch[];
  truncated: boolean;
}

function normalized(value: string | null | undefined): string {
  return String(value ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function potentialPaymentAmount(payment: ExternalTransactionRecord): number | null {
  const value = payment.ifmisInvoiceAmountPaid ?? payment.amount ?? payment.ifmisEftAmount ?? null;
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * IFMIS FDN amount is VAT-inclusive. Link only by the FDN, confirm that the
 * IFMIS paying entity is the buyer on that EFRIS invoice, then compare exclusive
 * bases. Payments with no FDN, an untraceable FDN, or no matching payer on the
 * invoice are flagged as potential un-fiscalised sales using the IFMIS payment
 * value (gross/payment basis). This is an examination lead, not an assessment.
 */
export function buildIfmisEfrisReconciliation(records: ExternalSummaryRecord[]): IfmisEfrisReconciliation {
  const payments = records.filter((record) => record.sourceType === 'ifmis')
    .flatMap((record) => record.transactionRows ?? []);
  const invoices = records.filter((record) => record.sourceType === 'efris_sales')
    .flatMap((record) => record.transactionRows ?? []);

  const rows = payments.map((payment): IfmisEfrisMatch => {
    const fdn = normalized(payment.ifmisFdn);
    const fdnAmountInclusive = payment.ifmisFdnAmount ?? null;
    const potentialSalesAmountInclusive = potentialPaymentAmount(payment);
    if (!fdn) return {
      id: payment.id, payment, invoice: null, status: 'No FDN – potential un-fiscalised payment',
      fdnAmountInclusive, efrisAmountExclusive: null, exclusiveDifference: null, payerAppears: null,
      potentialUndeclaredSales: true, potentialSalesAmountInclusive,
    };

    const matches = invoices.filter((invoice) => normalized(invoice.reference) === fdn);
    if (matches.length !== 1) return {
      id: payment.id, payment, invoice: null, status: 'FDN not found in EFRIS – review',
      fdnAmountInclusive, efrisAmountExclusive: null, exclusiveDifference: null, payerAppears: null,
      potentialUndeclaredSales: true, potentialSalesAmountInclusive,
    };

    const invoice = matches[0];
    const payerTin = normalized(payment.ifmisBuyerTin || payment.counterpartyTin);
    const invoiceBuyerTin = normalized(invoice.counterpartyTin);
    const payerAppears = Boolean(payerTin && invoiceBuyerTin && payerTin === invoiceBuyerTin);
    if (!payerAppears) return {
      id: payment.id, payment, invoice, status: 'Payer not shown on the FDN invoice',
      fdnAmountInclusive, efrisAmountExclusive: invoice.netAmount ?? null,
      exclusiveDifference: null, payerAppears: false,
      potentialUndeclaredSales: true, potentialSalesAmountInclusive,
    };

    if (fdnAmountInclusive === null || !Number.isFinite(fdnAmountInclusive)) return {
      id: payment.id, payment, invoice, status: 'FDN amount unavailable',
      fdnAmountInclusive: null, efrisAmountExclusive: invoice.netAmount ?? null,
      exclusiveDifference: null, payerAppears: true,
      potentialUndeclaredSales: false, potentialSalesAmountInclusive: null,
    };

    if (invoice.taxAmount === null || invoice.netAmount === null ||
        !Number.isFinite(invoice.taxAmount) || !Number.isFinite(invoice.netAmount)) return {
      id: payment.id, payment, invoice, status: 'EFRIS VAT amount or net amount unavailable',
      fdnAmountInclusive, efrisAmountExclusive: invoice.netAmount ?? null,
      exclusiveDifference: null, payerAppears: true,
      potentialUndeclaredSales: false, potentialSalesAmountInclusive: null,
    };

    const fdnAmountExclusive = Number((fdnAmountInclusive - invoice.taxAmount).toFixed(2));
    const exclusiveDifference = Number((fdnAmountExclusive - invoice.netAmount).toFixed(2));
    return {
      id: payment.id, payment, invoice,
      status: Math.abs(exclusiveDifference) <= 1
        ? 'Invoice issued – exclusive amounts agree'
        : 'Possible different / omitted transaction – amounts differ',
      fdnAmountInclusive, efrisAmountExclusive: invoice.netAmount,
      exclusiveDifference, payerAppears: true,
      potentialUndeclaredSales: false, potentialSalesAmountInclusive: null,
    };
  });

  return {
    payments: payments.length,
    payerAppears: rows.filter((row) => row.payerAppears === true).length,
    amountsAgree: rows.filter((row) => row.status === 'Invoice issued – exclusive amounts agree').length,
    amountDifferences: rows.filter((row) => row.status === 'Possible different / omitted transaction – amounts differ').length,
    notFound: rows.filter((row) => row.status === 'FDN not found in EFRIS – review').length,
    potentialUndeclaredCount: rows.filter((row) => row.potentialUndeclaredSales).length,
    potentialUndeclaredAmountInclusive: rows.reduce((sum, row) =>
      sum + (row.potentialUndeclaredSales ? row.potentialSalesAmountInclusive ?? 0 : 0), 0),
    rows,
    truncated: records.some((record) =>
      (record.sourceType === 'ifmis' || record.sourceType === 'efris_sales') &&
      record.transactionRowsTruncated === true
    ),
  };
}
