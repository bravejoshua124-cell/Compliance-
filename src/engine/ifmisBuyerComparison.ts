import type { ExternalSummaryRecord, ExternalTransactionRecord } from '../types/ura';

export interface IfmisBuyerYearComparisonRow {
  id: string;
  buyerName: string;
  buyerTin: string | null;
  financialYear: string;
  ifmisPayments: number | null;
  efrisSales: number | null;
  paymentsNotMatchedToEfris: number | null;
  efrisExcessOverIfmis: number | null;
  ifmisTransactionCount: number;
  efrisTransactionCount: number;
  currency: string;
  currencyNeedsConfirmation: boolean;
  reviewStatus: 'Comparable' | 'IFMIS not uploaded' | 'EFRIS not uploaded' | 'Both sources incomplete';
}

export interface IfmisBuyerYearComparison {
  rows: IfmisBuyerYearComparisonRow[];
  financialYears: string[];
  totalsByYear: Array<{
    financialYear: string;
    ifmisPayments: number | null;
    efrisSales: number | null;
    paymentsNotMatchedToEfris: number | null;
    efrisExcessOverIfmis: number | null;
    ifmisTransactionCount: number;
    efrisTransactionCount: number;
    ifmisUploaded: boolean;
    efrisUploaded: boolean;
    incomplete: boolean;
  }>;
  truncated: boolean;
}

const clean = (value: string | null | undefined) =>
  String(value ?? '').trim().toUpperCase().replace(/&/g, ' AND ').replace(/[^A-Z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');

const numeric = (value: number | null | undefined): value is number =>
  typeof value === 'number' && Number.isFinite(value);

function buyerIdentity(name: string, tin: string, rowId: string): { key: string; label: string; tin: string | null } {
  const normalizedName = clean(name);
  const normalizedTin = String(tin ?? '').replace(/\D/g, '');
  if (normalizedName) return { key: 'NAME:' + normalizedName, label: name.trim(), tin: normalizedTin || null };
  if (normalizedTin) return { key: 'TIN:' + normalizedTin, label: 'Buyer TIN ' + normalizedTin, tin: normalizedTin };
  return { key: 'UNKNOWN:' + rowId, label: 'Buyer not identified (' + rowId + ')', tin: null };
}

function ifmisAmount(row: ExternalTransactionRecord): number | null {
  const value = row.ifmisInvoiceAmountPaid ?? row.amount ?? row.ifmisEftAmount ?? null;
  return numeric(value) ? value : null;
}

/**
 * Reproduces a buyer/vote-name pivot: aggregate IFMIS payments and EFRIS sales
 * separately by buyer and financial year, then calculate only the positive
 * IFMIS-over-EFRIS residual. The residual is an examination lead, not proof
 * that the same-period payment is taxable turnover.
 */
export function buildIfmisBuyerYearComparison(records: ExternalSummaryRecord[]): IfmisBuyerYearComparison {
  type Aggregate = {
    identity: ReturnType<typeof buyerIdentity>;
    financialYear: string;
    ifmisTotal: number;
    efrisTotal: number;
    ifmisCount: number;
    efrisCount: number;
    ifmisHasRows: boolean;
    efrisHasRows: boolean;
    ifmisMissingAmount: boolean;
    efrisMissingAmount: boolean;
    currency: string;
    currencyNeedsConfirmation: boolean;
  };
  const aggregates = new Map<string, Aggregate>();
  const identities = new Map<string, ReturnType<typeof buyerIdentity>>();
  const sourceYears = new Map<string, { ifmis: boolean; efris: boolean; ifmisIncomplete: boolean; efrisIncomplete: boolean; ifmisUploads: number; efrisUploads: number }>();
  let truncated = false;

  const sourceRecords = records.filter((record) => record.sourceType === 'ifmis' || record.sourceType === 'efris_sales');
  for (const record of sourceRecords) {
    const source = record.sourceType === 'ifmis' ? 'ifmis' : 'efris';
    const year = record.financialYear;
    const yearState = sourceYears.get(year) ?? { ifmis: false, efris: false, ifmisIncomplete: false, efrisIncomplete: false, ifmisUploads: 0, efrisUploads: 0 };
    yearState[source] = true;
    if (source === 'ifmis') yearState.ifmisUploads += 1;
    else yearState.efrisUploads += 1;
    if (record.transactionRowsTruncated) {
      truncated = true;
      yearState[source === 'ifmis' ? 'ifmisIncomplete' : 'efrisIncomplete'] = true;
    }
    sourceYears.set(year, yearState);

    for (const row of record.transactionRows ?? []) {
      const buyerName = source === 'ifmis' ? (row.ifmisBuyerName || '') : row.counterpartyName;
      const buyerTin = source === 'ifmis' ? (row.ifmisBuyerTin || '') : row.counterpartyTin;
      const identity = buyerIdentity(buyerName, buyerTin, row.id);
      const financialYear = row.financialYear || year;
      identities.set(identity.key, identity);
      const key = financialYear + '|' + identity.key;
      const current = aggregates.get(key) ?? {
        identity, financialYear, ifmisTotal: 0, efrisTotal: 0, ifmisCount: 0, efrisCount: 0,
        ifmisHasRows: false, efrisHasRows: false, ifmisMissingAmount: false, efrisMissingAmount: false,
        currency: 'UGX', currencyNeedsConfirmation: false,
      };
      if (source === 'ifmis') {
        const currency = String(row.ifmisCurrency ?? '').trim().toUpperCase();
        if (currency && !['UGX', 'USH', 'UGANDAN SHILLING', 'UGANDA SHILLING'].includes(currency)) {
          current.currency = currency;
        } else if (!currency) {
          current.currencyNeedsConfirmation = true;
        }
        const amount = ifmisAmount(row);
        current.ifmisCount += 1;
        if (amount !== null) {
          current.ifmisTotal += amount;
          current.ifmisHasRows = true;
        } else current.ifmisMissingAmount = true;
      } else {
        current.efrisCount += 1;
        if (numeric(row.netAmount)) {
          current.efrisTotal += row.netAmount;
          current.efrisHasRows = true;
        } else current.efrisMissingAmount = true;
      }
      aggregates.set(key, current);
    }
  }

  for (const financialYear of sourceYears.keys()) {
    for (const identity of identities.values()) {
      const key = financialYear + '|' + identity.key;
      if (!aggregates.has(key)) aggregates.set(key, {
        identity, financialYear, ifmisTotal: 0, efrisTotal: 0, ifmisCount: 0, efrisCount: 0,
        ifmisHasRows: false, efrisHasRows: false, ifmisMissingAmount: false, efrisMissingAmount: false,
        currency: 'UGX', currencyNeedsConfirmation: false,
      });
    }
  }

  const rows = Array.from(aggregates.values()).map((item): IfmisBuyerYearComparisonRow => {
    const availability = sourceYears.get(item.financialYear);
    const ifmisUploaded = availability?.ifmis ?? false;
    const efrisUploaded = availability?.efris ?? false;
    const ifmisComplete = ifmisUploaded && !availability?.ifmisIncomplete && availability?.ifmisUploads === 1 && !item.ifmisMissingAmount;
    const efrisComplete = efrisUploaded && !availability?.efrisIncomplete && availability?.efrisUploads === 1 && !item.efrisMissingAmount;
    const ifmisAmount = ifmisComplete && item.currency === 'UGX' ? (item.ifmisHasRows ? item.ifmisTotal : 0) : null;
    const efrisAmount = efrisComplete ? (item.efrisHasRows ? item.efrisTotal : 0) : null;
    const comparable = ifmisAmount !== null && efrisAmount !== null && item.currency === 'UGX';
    const difference = comparable ? (ifmisAmount as number) - (efrisAmount as number) : null;
    return {
      id: item.financialYear + '|' + item.identity.key,
      buyerName: item.identity.label,
      buyerTin: item.identity.tin,
      financialYear: item.financialYear,
      ifmisPayments: ifmisAmount,
      efrisSales: efrisAmount,
      paymentsNotMatchedToEfris: difference === null ? null : Math.max(difference, 0),
      efrisExcessOverIfmis: difference === null ? null : Math.max(-difference, 0),
      ifmisTransactionCount: item.ifmisCount,
      efrisTransactionCount: item.efrisCount,
      currency: item.currency,
      currencyNeedsConfirmation: item.currencyNeedsConfirmation,
      reviewStatus: !ifmisUploaded ? 'IFMIS not uploaded' : !efrisUploaded ? 'EFRIS not uploaded' :
        (!ifmisComplete || !efrisComplete ? 'Both sources incomplete' : 'Comparable'),
    };
  }).sort((a, b) => a.financialYear.localeCompare(b.financialYear) || a.buyerName.localeCompare(b.buyerName));

  const financialYears = Array.from(sourceYears.keys()).sort((a, b) =>
    Number(a.slice(0, 4)) - Number(b.slice(0, 4)));
  const totalsByYear = financialYears.map((financialYear) => {
    const availability = sourceYears.get(financialYear)!;
    const yearRows = rows.filter((row) => row.financialYear === financialYear);
    const ifmisComplete = availability.ifmis && !availability.ifmisIncomplete && availability.ifmisUploads === 1;
    const efrisComplete = availability.efris && !availability.efrisIncomplete && availability.efrisUploads === 1;
    const ifmisPayments = ifmisComplete && yearRows.every((row) => row.ifmisPayments !== null)
      ? yearRows.reduce((sum, row) => sum + (row.ifmisPayments ?? 0), 0) : null;
    const efrisSales = efrisComplete && yearRows.every((row) => row.efrisSales !== null)
      ? yearRows.reduce((sum, row) => sum + (row.efrisSales ?? 0), 0) : null;
    const comparableRows = yearRows.filter((row) => row.paymentsNotMatchedToEfris !== null);
    return {
      financialYear,
      ifmisPayments,
      efrisSales,
      paymentsNotMatchedToEfris: ifmisPayments === null || efrisSales === null ? null :
        yearRows.some((row) => row.paymentsNotMatchedToEfris === null) ? null :
          yearRows.reduce((sum, row) => sum + (row.paymentsNotMatchedToEfris ?? 0), 0),
      efrisExcessOverIfmis: ifmisPayments === null || efrisSales === null ? null :
        yearRows.some((row) => row.efrisExcessOverIfmis === null) ? null :
          yearRows.reduce((sum, row) => sum + (row.efrisExcessOverIfmis ?? 0), 0),
      ifmisTransactionCount: yearRows.reduce((sum, row) => sum + row.ifmisTransactionCount, 0),
      efrisTransactionCount: yearRows.reduce((sum, row) => sum + row.efrisTransactionCount, 0),
      ifmisUploaded: availability.ifmis,
      efrisUploaded: availability.efris,
      incomplete: availability.ifmisIncomplete || availability.efrisIncomplete || availability.ifmisUploads !== 1 || availability.efrisUploads !== 1 || comparableRows.length !== yearRows.length,
    };
  });

  return { rows, financialYears, totalsByYear, truncated };
}
