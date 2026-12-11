import type { ExternalSummaryRecord, ParsedReturn } from '../types/ura';

export interface PurchasesVarianceRow {
  financialYear: string;
  efrisPurchases: number | null;
  vatPurchases: number | null;
  itPurchases: number | null;
  efrisStatus: string;
  vatStatus: string;
  itStatus: string;
  vatLessEfris: number | null;
  itLessEfris: number | null;
  itLessVat: number | null;
}

function uniqueAmount(records: ExternalSummaryRecord[], source: 'efris_purchases' | 'vat_return', fy: string): { amount: number | null; status: string } {
  const matches = records.filter((record) => record.sourceType === source && record.financialYear === fy);
  if (matches.length > 1) return { amount: null, status: 'Multiple uploads' };
  if (matches.length === 0) return { amount: null, status: 'Not uploaded' };
  if (typeof matches[0].purchasesAmount !== 'number' || !Number.isFinite(matches[0].purchasesAmount)) return { amount: null, status: 'Incomplete' };
  return { amount: matches[0].purchasesAmount, status: 'Available' };
}

export function buildPurchasesVarianceAnalysis(returns: ParsedReturn[], records: ExternalSummaryRecord[]): PurchasesVarianceRow[] {
  const years = Array.from(new Set([
    ...returns.map((ret) => ret.metadata.financialYear),
    ...records.filter((record) => record.sourceType === 'efris_purchases' || record.sourceType === 'vat_return').map((record) => record.financialYear),
  ])).sort((a, b) => Number(a.slice(0, 4)) - Number(b.slice(0, 4)));

  return years.map((financialYear) => {
    const efris = uniqueAmount(records, 'efris_purchases', financialYear);
    const vat = uniqueAmount(records, 'vat_return', financialYear);
    const ret = returns.find((item) => item.metadata.financialYear === financialYear);
    const rawIt = ret?.fields?.prftLossTotalPrchs?.value;
    const it = typeof rawIt === 'number' && Number.isFinite(rawIt)
      ? { amount: rawIt, status: 'Available' }
      : { amount: null, status: 'Not available' };
    return {
      financialYear,
      efrisPurchases: efris.amount,
      vatPurchases: vat.amount,
      itPurchases: it.amount,
      efrisStatus: efris.status,
      vatStatus: vat.status,
      itStatus: it.status,
      vatLessEfris: vat.amount !== null && efris.amount !== null ? vat.amount - efris.amount : null,
      itLessEfris: it.amount !== null && efris.amount !== null ? it.amount - efris.amount : null,
      itLessVat: it.amount !== null && vat.amount !== null ? it.amount - vat.amount : null,
    };
  });
}
