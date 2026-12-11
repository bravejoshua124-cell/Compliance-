import type { ExternalSummaryRecord, ExternalTransactionRecord } from '../types/ura';

export interface ThirdPartyOverlap {
  ifmis: ExternalTransactionRecord;
  wht: ExternalTransactionRecord;
  amountDifference: number;
  dayDifference: number;
}

export interface ThirdPartyOverlapSummary {
  pairs: ThirdPartyOverlap[];
  ambiguousWhtIds: string[];
  unmatchedWhtCount: number;
}

/** Identify likely duplicate evidence across IFMIS and WHT; never add the two amounts. */
export function findIfmisWhtOverlaps(
  records: ExternalSummaryRecord[],
  dateWindowDays = 30,
  amountTolerancePct = 1,
  absoluteTolerance = 5000
): ThirdPartyOverlapSummary {
  const ifmis = records.filter((record) => record.sourceType === 'ifmis')
    .flatMap((record) => record.transactionRows ?? []);
  const wht = records.filter((record) => record.sourceType === 'wht_sales')
    .flatMap((record) => record.transactionRows ?? []);
  const usedIfmis = new Set<string>();
  const pairedWht = new Set<string>();
  const pairs: ThirdPartyOverlap[] = [];
  const ambiguousWhtIds: string[] = [];

  const tin = (value: string | null | undefined) => String(value ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const date = (value: string | null) => {
    if (!value) return null;
    const match = value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (!match) return null;
    const [, d, m, y] = match;
    const ms = Date.UTC(Number(y), Number(m) - 1, Number(d));
    const parsed = new Date(ms);
    return parsed.getUTCDate() === Number(d) && parsed.getUTCMonth() === Number(m) - 1 && parsed.getUTCFullYear() === Number(y) ? ms : null;
  };
  const amount = (row: ExternalTransactionRecord) => row.ifmisInvoiceAmountPaid ?? row.amount ?? row.grossAmount;
  for (const whtRow of wht) {
    const whtTin = tin(whtRow.taxpayerTin);
    const payerTin = tin(whtRow.counterpartyTin);
    const whtAmount = amount(whtRow);
    const whtDate = date(whtRow.transactionDate);
    if (!whtTin || !payerTin || whtAmount === null || whtAmount === undefined || whtDate === null) continue;

    const candidates = ifmis.filter((row) => {
      if (usedIfmis.has(row.id)) return false;
      const ifmisAmount = amount(row);
      const ifmisDate = date(row.transactionDate);
      if (!ifmisAmount || ifmisDate === null) return false;
      if (tin(row.taxpayerTin) !== whtTin || tin(row.ifmisBuyerTin || row.counterpartyTin) !== payerTin) return false;
      const days = Math.abs(ifmisDate - whtDate) / 86400000;
      const tolerance = Math.max(absoluteTolerance, Math.max(Math.abs(ifmisAmount), Math.abs(whtAmount)) * amountTolerancePct / 100);
      return days <= dateWindowDays && Math.abs(ifmisAmount - whtAmount) <= tolerance;
    });

    if (candidates.length === 1) {
      const match = candidates[0];
      const ifmisDate = date(match.transactionDate)!;
      pairs.push({
        ifmis: match,
        wht: whtRow,
        amountDifference: Number(((amount(match) ?? 0) - whtAmount).toFixed(2)),
        dayDifference: Math.abs(ifmisDate - whtDate) / 86400000,
      });
      usedIfmis.add(match.id);
      pairedWht.add(whtRow.id);
    } else if (candidates.length > 1) {
      ambiguousWhtIds.push(whtRow.id);
    }
  }
  return {
    pairs,
    ambiguousWhtIds,
    unmatchedWhtCount: wht.length - pairedWht.size - ambiguousWhtIds.length,
  };
}
