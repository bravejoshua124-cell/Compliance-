import * as XLSX from 'xlsx';
import type {
  ExternalDataSampleRow,
  ExternalSourceType,
  ExternalSummaryRecord,
  ParsedReturn,
} from '../types/ura';
import { deriveFinancialYearFromDates, parseNumericValue } from './uraHtmlParser';

export interface ExternalSourceMeta {
  type: ExternalSourceType;
  label: string;
  shortLabel: string;
  description: string;
  tracksSales: boolean;
  tracksPurchases: boolean;
}

export const EXTERNAL_SOURCE_CATALOG: Record<ExternalSourceType, ExternalSourceMeta> = {
  vat_return: {
    type: 'vat_return',
    label: 'VAT Return Summary (Sales & Purchases)',
    shortLabel: 'VAT Return',
    description: 'Monthly or annual VAT return totals for taxable/zero-rated/exempt sales and input purchases.',
    tracksSales: true,
    tracksPurchases: true,
  },
  efris_sales: {
    type: 'efris_sales',
    label: 'EFRIS Sales (Fiscalised Invoices)',
    shortLabel: 'EFRIS Sales',
    description: 'Issued EFRIS e-Invoices and credit notes used to verify declared P&L sales turnover.',
    tracksSales: true,
    tracksPurchases: false,
  },
  efris_purchases: {
    type: 'efris_purchases',
    label: 'EFRIS Purchases (Incoming e-Invoices)',
    shortLabel: 'EFRIS Purchases',
    description: 'Incoming EFRIS supplier invoices used to substantiate P&L purchases and claimed expenses.',
    tracksSales: false,
    tracksPurchases: true,
  },
  ifmis: {
    type: 'ifmis',
    label: 'IFMIS Government Payments',
    shortLabel: 'IFMIS Govt Payments',
    description: 'MDA/Government contract payments made to the taxpayer to verify declared sales floor.',
    tracksSales: true,
    tracksPurchases: false,
  },
  wht_sales: {
    type: 'wht_sales',
    label: 'WHT Third-Party Data (Supplies / Sales)',
    shortLabel: 'WHT 3rd-Party Sales',
    description: 'Withholding tax schedules filed by customers/agents on supplies made by the taxpayer.',
    tracksSales: true,
    tracksPurchases: false,
  },
  wht_purchases: {
    type: 'wht_purchases',
    label: 'WHT Purchases & Supplier Payments',
    shortLabel: 'WHT Purchases',
    description: 'Supplier purchases & service expenses subject to WHT / third-party purchase schedules.',
    tracksSales: false,
    tracksPurchases: true,
  },
  paye: {
    type: 'paye',
    label: 'PAYE Payroll & Remittance Schedule',
    shortLabel: 'PAYE Payroll',
    description: 'Employer payroll records used to compare gross emoluments with P&L staff costs and verify tax deducted against remittances.',
    tracksSales: false,
    tracksPurchases: false,
  },
};

export interface ColumnMappingConfig {
  fyCol: string;
  dateCol: string;
  salesCol: string;
  purchasesCol: string;
  taxCol: string;
  counterpartyCol: string;
  refCol: string;
  taxpayerTinCol: string;
  taxpayerNameCol: string;
  counterpartyTinCol: string;
  taxRateCol: string;
  taxRemittedCol: string;
  descriptionCol: string;
  returnNumberCol: string;
  grossUpWhtSalesAt6Pct: boolean;
  vatStandardRatedSalesCol?: string;
  vatZeroRatedLocalSalesCol?: string;
  vatZeroRatedExportSalesCol?: string;
  vatStandardRatedChargedSalesCol?: string;
  vatStandardRatedDeemedSalesCol?: string;
  vatStandardRatedChargedTaxCol?: string;
  vatStandardRatedDeemedTaxCol?: string;
  vatCapitalGoodsChargedSalesCol?: string;
  vatCapitalGoodsDeemedSalesCol?: string;
  vatZeroRatedSalesCol?: string;
  vatExemptSalesCol?: string;
  vatCapitalGoodsSalesCol?: string;
  vatOutputTaxCol?: string;
  vatDeemedSalesCol?: string;
  vatLocalPurchasesCol?: string;
  vatImportPurchasesCol?: string;
  vatInputTaxCol?: string;
  vatImportedServicesCol?: string;
  payeGrossPayCol?: string;
  payeTaxablePayCol?: string;
  ifmisInvoiceNumberCol?: string;
  ifmisFdnCol?: string;
  ifmisFdnAmountCol?: string;
  ifmisEftAmountCol?: string;
  ifmisPaidAmountCol?: string;
  ifmisBuyerTinCol?: string;
  ifmisBuyerNameCol?: string;
  ifmisStationCol?: string;
  ifmisCurrencyCol?: string;
  purchaseDocumentTypeCol?: string;
}

export interface InspectedExternalSheet {
  sheetName: string;
  headers: string[];
  rows: Array<Record<string, unknown>>;
  suggestedMapping: ColumnMappingConfig;
  detectedFys: string[];
  reportTaxpayerTin?: string;
}

export interface InspectedExternalFile {
  fileName: string;
  fileFormat: 'excel' | 'csv' | 'html';
  suggestedSourceType: ExternalSourceType;
  sheets: InspectedExternalSheet[];
}

function normalizeHeader(h: unknown): string {
  return String(h ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseFlexibleDateToDmy(val: unknown): string | null {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number' && val > 25000 && val < 80000) {
    // Excel serial date
    const utcDays = Math.floor(val - 25569);
    const dt = new Date(utcDays * 86400 * 1000);
    if (!Number.isNaN(dt.getTime())) {
      const dd = String(dt.getUTCDate()).padStart(2, '0');
      const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
      const yyyy = dt.getUTCFullYear();
      return `${dd}/${mm}/${yyyy}`;
    }
  }
  const s = String(val).trim();
  // DD/MM/YYYY or DD-MM-YYYY
  let m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?$/);
  if (m) {
    const p1 = Number(m[1]);
    const p2 = Number(m[2]);
    // Assume DD/MM/YYYY unless middle > 12
    const dd = p2 > 12 ? p2 : p1;
    const mm = p2 > 12 ? p1 : p2;
    return `${String(dd).padStart(2, '0')}/${String(mm).padStart(2, '0')}/${m[3]}`;
  }
  // YYYY-MM-DD or YYYY/MM/DD
  m = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (m) {
    return `${String(Number(m[3])).padStart(2, '0')}/${String(Number(m[2])).padStart(2, '0')}/${m[1]}`;
  }
  // Month-Year e.g. Jan-2025, July 2024, 2024-07, Jul-24
  const monthNames: Record<string, number> = {
    jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3,
    apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7,
    aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10,
    nov: 11, november: 11, dec: 12, december: 12,
  };
  m = s.match(/^([A-Za-z]{3,9})[\s\-/]+(\d{2,4})$/);
  if (m) {
    const mon = monthNames[m[1].toLowerCase()];
    if (mon) {
      const yr = m[2].length === 2 ? Number(`20${m[2]}`) : Number(m[2]);
      return `15/${String(mon).padStart(2, '0')}/${yr}`;
    }
  }
  m = s.match(/^(\d{4})[\-\/](\d{1,2})$/);
  if (m) {
    return `15/${String(Number(m[2])).padStart(2, '0')}/${m[1]}`;
  }
  return null;
}

function dmyToUtcMs(dmy: string): number | null {
  const m = dmy.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return null;
  return Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
}

export function normalizeFyLabel(raw: unknown): string | null {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  // e.g. 2023/24, 2023/2024, 2023-24, 2023-2024, FY 2023/24
  const m = s.match(/(?:FY\s*)?(\d{4})\s*[\/\-]\s*(\d{2,4})/i);
  if (m) {
    const y1 = Number(m[1]);
    const y2Short = m[2].length === 4 ? m[2].slice(2) : m[2].padStart(2, '0');
    return `${y1}/${y2Short}`;
  }
  return null;
}

function resolveFinancialYear(
  fyVal: unknown,
  dateVal: unknown,
  workspaceReturns: ParsedReturn[],
  fallbackFy: string
): string {
  const explicitFy = normalizeFyLabel(fyVal);
  if (explicitFy) return explicitFy;

  const dmy = parseFlexibleDateToDmy(dateVal) || parseFlexibleDateToDmy(fyVal);
  if (dmy) {
    const ms = dmyToUtcMs(dmy);
    if (ms !== null) {
      for (const ret of workspaceReturns) {
        const start = ret.metadata.periodFrom ? dmyToUtcMs(ret.metadata.periodFrom) : null;
        const end = ret.metadata.periodTo ? dmyToUtcMs(ret.metadata.periodTo) : null;
        if (start !== null && end !== null && ms >= start && ms <= end) {
          return ret.metadata.financialYear;
        }
      }
    }
    const derived = deriveFinancialYearFromDates('', dmy);
    if (derived.financialYear && derived.financialYear !== 'Unknown FY') {
      return derived.financialYear;
    }
  }

  return fallbackFy;
}

function findBestHeaderCol(headers: string[], patterns: RegExp[]): string {
  for (const pat of patterns) {
    const match = headers.find((h) => pat.test(h));
    if (match) return match;
  }
  return '';
}

function detectSourceTypeFromMeta(fileName: string, sheetName: string, headers: string[]): ExternalSourceType {
  const combined = `${fileName} ${sheetName} ${headers.join(' ')}`.toLowerCase();
  const hasWhtSource = /wht|withhold/i.test(fileName) ||
    (/tax\s*deducted/i.test(combined) && /tax\s*rate/i.test(combined) && /supplier\s*identification\s*number/i.test(combined));
  if (hasWhtSource) {
    return /purchase|payables|supplier\s*payments/i.test(fileName) ? 'wht_purchases' : 'wht_sales';
  }
  if (/paye|pay\s*as\s*you\s*earn|payroll/i.test(combined) && /employee|gross\s*pay|emoluments|taxable\s*pay/i.test(combined)) {
    return 'paye';
  }
  // EFRIS extracts often contain VAT Amount / Vat Charged columns. Detect the
  // fiscal document identifiers before the generic VAT schedule heuristic.
  if (/efris|fiscal|fisical|fdn|device\s*no|invoice\s*kind/i.test(combined)) {
    const sourceLabel = `${fileName} ${sheetName}`;
    if (/purchase|supplier\s*payments|input\s*invoice/i.test(sourceLabel)) return 'efris_purchases';
    return 'efris_sales';
  }
  if (!/wht|withhold/i.test(fileName) && /\bvat\b|value\s*added|output\s*vat|input\s*vat|taxable\s*sales|vat\s*return/i.test(combined)) {
    return 'vat_return';
  }
  if (/ifmis|government\s*payment|ministry|mda|treasury|vote\s*name/i.test(combined)) {
    return 'ifmis';
  }
  if (/wht|withhold/i.test(combined)) {
    const purchaseFile = /purchase|payables|supplier\s*payments/i.test(fileName);
    const thirdPartySupplierExtract =
      /supplier\s*identification\s*number/i.test(combined) &&
      /taxpayer\s*identification\s*number/i.test(combined);
    if (purchaseFile) return 'wht_purchases';
    if (thirdPartySupplierExtract) return 'wht_sales';
    if (/purchas|payee|expense|paid\s*to/i.test(combined) && !/sales|receipt|agent|withheld\s*by/i.test(combined)) {
      return 'wht_purchases';
    }
    return 'wht_sales';
  }
  if (/purchas|expense|cost/i.test(combined) && !/sales|revenue|turnover/i.test(combined)) {
    return 'efris_purchases';
  }
  return 'vat_return';
}

function suggestMappingForHeaders(
  headers: string[],
  sourceType: ExternalSourceType
): ColumnMappingConfig {
  const fyCol = findBestHeaderCol(headers, [
    /^financial\s*year$/i,
    /^fiscal\s*year$/i,
    /\bfy\b/i,
    /year\s*of\s*income/i,
    /tax\s*period/i,
    /return\s*period/i,
    /^period$/i,
    /month/i,
  ]);
  const dateCol = findBestHeaderCol(headers, sourceType === 'ifmis'
    ? [/payment\s*date/i, /invoice\s*date/i, /transaction\s*date/i]
    : [
    /invoice\s*date/i,
    /payment\s*date/i,
    /transaction\s*date/i,
    /filing\s*date/i,
    /^date$/i,
    /period\s*to/i,
    /period/i,
  ]);
  const efrisSalesCol = sourceType === 'efris_sales'
    ? findBestHeaderCol(headers, [
        /^net\s*amount\s*ugx\s*\+\s*led\s*payable$/i,
        /net\s*amount.*led\s*payable/i,
        /efris\s*sales\s*amount/i,
        /net\s*amount/i,
      ])
    : '';
  const salesCol = efrisSalesCol || findBestHeaderCol(headers, [
    /vat\s*sales/i,
    /efris\s*sales/i,
    /total\s*sales/i,
    /taxable\s*sales/i,
    /gross\s*sales/i,
    /net\s*sales/i,
    /turnover/i,
    /revenue/i,
    /government\s*payment/i,
    /gross\s*payment/i,
    /gross\s*amount/i,
    /sales/i,
    ...(sourceType === 'ifmis' || sourceType === 'efris_sales' || sourceType === 'wht_sales'
      ? [/amount\s*paid/i, /net\s*amount/i, /invoice\s*amount/i, /total\s*amount/i, /^amount$/i, /^value$/i]
      : []),
  ]);
  const purchasesCol = findBestHeaderCol(headers, [
    /vat\s*purchas/i,
    /efris\s*purchas/i,
    /wht\s*purchas/i,
    /total\s*purchas/i,
    /taxable\s*purchas/i,
    /gross\s*purchas/i,
    /purchas/i,
    /expense/i,
    /claimed\s*cost/i,
    ...(sourceType === 'efris_purchases' || sourceType === 'wht_purchases'
      ? [/amount\s*paid/i, /gross\s*amount/i, /net\s*amount/i, /invoice\s*amount/i, /total\s*amount/i, /^amount$/i, /^value$/i]
      : []),
  ]);
  const taxCol = findBestHeaderCol(headers, [
    /tax\s*deducted/i,
    /wht\s*amount/i,
    /withholding\s*tax/i,
    /\bwht\b/i,
    /output\s*vat/i,
    /vat\s*amount/i,
    /tax\s*withheld/i,
    /tax\s*amount/i,
    /\bvat\b/i,
  ]);
  const counterpartyCol = sourceType === 'paye'
    ? findBestHeaderCol(headers, [/employee\s*name/i, /^employee$/i, /staff\s*name/i])
    : sourceType === 'wht_sales'
    ? findBestHeaderCol(headers, [/^taxpayer\s*name$/i, /tax\s*payer\s*name/i, /withholding\s*agent/i])
    : sourceType === 'wht_purchases'
    ? findBestHeaderCol(headers, [/^supplier\s*name$/i, /supplier|vendor|payee/i])
    : sourceType === 'efris_sales'
    ? findBestHeaderCol(headers, [/tax\s*payer\s*buyer\s*name/i, /buyer|customer|client/i])
    : sourceType === 'efris_purchases'
    ? findBestHeaderCol(headers, [/^legal\s*name$/i, /^(?:seller|supplier|vendor)\s*name$/i, /seller|supplier|vendor/i])
    : findBestHeaderCol(headers, [/ministry|mda|agency|entity/i, /counterparty|party\s*name/i, /description|particulars/i]);
  const refCol = findBestHeaderCol(headers, [
    /fdn|fiscal document|invoice\s*no|voucher|receipt|reference|ref\s*no|employee\s*(number|id)/i,
  ]);
  const taxpayerTinCol = sourceType === 'paye'
    ? findBestHeaderCol(headers, [/employer\s*tin/i, /employer\s*identification\s*number/i, /taxpayer\s*tin/i])
    : sourceType === 'efris_sales'
    ? findBestHeaderCol(headers, [/^seller\s*tin$/i, /^supplier\s*tin$/i, /supplier\s*identification\s*number/i])
    : sourceType === 'efris_purchases'
    ? findBestHeaderCol(headers, [/taxpayer\s*buyer\s*tin/i, /^buyer\s*tin$/i])
    : sourceType === 'wht_sales'
    ? findBestHeaderCol(headers, [/supplier\s*identification\s*number/i, /^supplier\s*tin$/i])
    : sourceType === 'wht_purchases'
    ? findBestHeaderCol(headers, [/taxpayer\s*identification\s*number/i, /^taxpayer\s*tin$/i])
    : findBestHeaderCol(headers, [/taxpayer\s*tin|supplier\s*(?:tin|identification\s*number)|seller\s*tin/i]);
  const taxpayerNameCol = sourceType === 'paye'
    ? findBestHeaderCol(headers, [/employer\s*name/i, /employer\s*legal\s*name/i])
    : sourceType === 'efris_sales'
    ? findBestHeaderCol(headers, [/^legal\s*name$/i, /seller\s*name/i])
    : sourceType === 'efris_purchases'
    ? findBestHeaderCol(headers, [/tax\s*payer\s*buyer\s*name/i, /buyer\s*name/i])
    : sourceType === 'wht_sales'
    ? findBestHeaderCol(headers, [/^supplier\s*name$/i])
    : sourceType === 'wht_purchases'
    ? findBestHeaderCol(headers, [/^taxpayer\s*name$/i])
    : findBestHeaderCol(headers, [/taxpayer\s*name|supplier\s*name|seller\s*name/i]);
  const counterpartyTinCol = sourceType === 'paye'
    ? findBestHeaderCol(headers, [/employee\s*tin/i, /employee\s*identification\s*number/i, /employee\s*nin/i])
    : sourceType === 'efris_sales'
    ? findBestHeaderCol(headers, [/taxpayer\s*buyer\s*tin/i, /^buyer\s*tin$/i])
    : sourceType === 'efris_purchases'
    ? findBestHeaderCol(headers, [/^seller\s*tin$/i, /^supplier\s*tin$/i, /supplier\s*identification\s*number/i])
    : sourceType === 'wht_sales'
    ? findBestHeaderCol(headers, [/taxpayer\s*identification\s*number/i, /^taxpayer\s*tin$/i])
    : sourceType === 'wht_purchases'
    ? findBestHeaderCol(headers, [/supplier\s*identification\s*number/i, /^supplier\s*tin$/i])
    : findBestHeaderCol(headers, [/counterparty\s*tin|buyer\s*tin|supplier\s*tin/i]);
  const taxRateCol = findBestHeaderCol(headers, [/^tax\s*rate$/i, /wht\s*rate/i, /withholding\s*rate/i]);
  const taxRemittedCol = findBestHeaderCol(headers, [/tax\s*remitted/i, /amount\s*remitted/i]);
  const payeGrossPayCol = sourceType === 'paye' ? findBestHeaderCol(headers, [/gross\s*emoluments/i, /gross\s*pay/i, /total\s*emoluments/i]) : '';
  const payeTaxablePayCol = sourceType === 'paye' ? findBestHeaderCol(headers, [/taxable\s*pay/i, /chargeable\s*pay/i]) : '';
  const descriptionCol = findBestHeaderCol(headers, [/item\s*name/i, /business\s*activity/i, /payment\s*nature/i, /^description$/i]);
  const purchaseDocumentTypeCol = sourceType === 'efris_purchases' ? findBestHeaderCol(headers, [/document\s*type/i, /invoice\s*type/i, /transaction\s*type/i, /^type$/i, /fiscal\s*document\s*type/i]) : '';
  const returnNumberCol = findBestHeaderCol(headers, [/return\s*number/i, /wht\s*return\s*no/i]);
  const ifmisInvoiceNumberCol = sourceType === 'ifmis' ? findBestHeaderCol(headers, [/^ifms\s*supplier\s*invoice\s*number$/i, /^ifms\s*invoice\s*number$/i, /ifms.*invoice.*number/i]) : '';
  const ifmisFdnCol = sourceType === 'ifmis' ? findBestHeaderCol(headers, [/^fdn$/i, /fiscal\s*document\s*number/i]) : '';
  const ifmisFdnAmountCol = sourceType === 'ifmis' ? findBestHeaderCol(headers, [/fdn\s*amount/i]) : '';
  const ifmisEftAmountCol = sourceType === 'ifmis' ? findBestHeaderCol(headers, [/^eft\s*amount$/i]) : '';
  const ifmisPaidAmountCol = sourceType === 'ifmis' ? findBestHeaderCol(headers, [/^invoice\s*amount\s*paid$/i]) : '';
  const ifmisBuyerTinCol = sourceType === 'ifmis' ? findBestHeaderCol(headers, [/^buyer\s*\/\s*vote\s*tin$/i]) : '';
  const ifmisBuyerNameCol = sourceType === 'ifmis' ? findBestHeaderCol(headers, [/^buyer\s*\/\s*vote\s*name$/i]) : '';
  const ifmisStationCol = sourceType === 'ifmis' ? findBestHeaderCol(headers, [/^station\s*name$/i]) : '';
  const ifmisCurrencyCol = sourceType === 'ifmis' ? findBestHeaderCol(headers, [/^invoice\s*currency$/i]) : '';

  const isVat = sourceType === 'vat_return';
  return {
    fyCol,
    dateCol,
    // VAT returns contain distinct tax bases. Do not auto-map a single category as total turnover.
    salesCol: isVat ? '' : salesCol === purchasesCol && sourceType === 'efris_purchases' ? '' : salesCol,
    purchasesCol: isVat ? '' : purchasesCol === salesCol && (sourceType === 'efris_sales' || sourceType === 'ifmis' || sourceType === 'wht_sales') ? '' : purchasesCol,
    taxCol: isVat ? '' : taxCol,
    counterpartyCol,
    refCol,
    taxpayerTinCol,
    taxpayerNameCol,
    counterpartyTinCol,
    taxRateCol,
    taxRemittedCol,
    descriptionCol,
    returnNumberCol,
    grossUpWhtSalesAt6Pct: sourceType === 'wht_sales' && !salesCol && Boolean(taxCol),
    vatStandardRatedSalesCol: isVat ? findBestHeaderCol(headers, [/^standard[\s_-]*rated[\s_-]*sales$/i, /standard[\s_-]*rated[\s_-]*sales.*amount/i]) : '',
    vatZeroRatedLocalSalesCol: isVat ? findBestHeaderCol(headers, [/zero[\s_-]*rated[\s_-]*sales.*local/i]) : '',
    vatZeroRatedExportSalesCol: isVat ? findBestHeaderCol(headers, [/zero[\s_-]*rated[\s_-]*sales.*export/i]) : '',
    vatStandardRatedChargedSalesCol: isVat ? findBestHeaderCol(headers, [/standard[\s_-]*rated.*vat[\s_-]*charged.*amount/i]) : '',
    vatStandardRatedDeemedSalesCol: isVat ? findBestHeaderCol(headers, [/standard[\s_-]*rated.*vat[\s_-]*deemed.*amount/i]) : '',
    vatStandardRatedChargedTaxCol: isVat ? findBestHeaderCol(headers, [/standard[\s_-]*rated.*vat[\s_-]*charged.*tax/i]) : '',
    vatStandardRatedDeemedTaxCol: isVat ? findBestHeaderCol(headers, [/standard[\s_-]*rated.*vat[\s_-]*deemed.*tax/i]) : '',
    vatCapitalGoodsChargedSalesCol: isVat ? findBestHeaderCol(headers, [/capital[\s_-]*goods.*vat[\s_-]*charged.*amount/i]) : '',
    vatCapitalGoodsDeemedSalesCol: isVat ? findBestHeaderCol(headers, [/capital[\s_-]*goods.*vat[\s_-]*deemed.*amount/i]) : '',
    vatZeroRatedSalesCol: isVat ? findBestHeaderCol(headers, [/zero[\s_-]*rated[\s_-]*sales/i, /zero[\s_-]*rated.*amount/i]) : '',
    vatExemptSalesCol: isVat ? findBestHeaderCol(headers, [/exempt.*sales/i, /exempt.*local/i]) : '',
    vatCapitalGoodsSalesCol: isVat ? findBestHeaderCol(headers, [/capital[\s_-]*goods.*sold/i, /capital[\s_-]*goods[\s_-]*sales/i]) : '',
    vatOutputTaxCol: isVat ? findBestHeaderCol(headers, [/output[\s_-]*vat/i, /vat[\s_-]*charged/i, /vat[\s_-]*on[\s_-]*sales/i]) : '',
    vatDeemedSalesCol: isVat ? findBestHeaderCol(headers, [/deemed.*sales/i, /deemed.*suppl/i]) : '',
    vatLocalPurchasesCol: isVat ? findBestHeaderCol(headers, [/local.*purchases/i, /domestic.*purchases/i]) : '',
    vatImportPurchasesCol: isVat ? findBestHeaderCol(headers, [/import.*purchases/i, /purchases.*import/i]) : '',
    vatInputTaxCol: isVat ? findBestHeaderCol(headers, [/input[\s_-]*vat/i, /vat[\s_-]*on[\s_-]*purchases/i]) : '',
    vatImportedServicesCol: isVat ? findBestHeaderCol(headers, [/imported[\s_-]*services/i]) : '',
    payeGrossPayCol,
    payeTaxablePayCol,
    ifmisInvoiceNumberCol,
    ifmisFdnCol,
    ifmisFdnAmountCol,
    ifmisEftAmountCol,
    ifmisPaidAmountCol,
    ifmisBuyerTinCol,
    ifmisBuyerNameCol,
    ifmisStationCol,
    ifmisCurrencyCol,
    purchaseDocumentTypeCol,
  };
}

export function suggestExternalColumnMapping(
  headers: string[],
  sourceType: ExternalSourceType
): ColumnMappingConfig {
  return suggestMappingForHeaders(headers, sourceType);
}

function buildPeriodwiseVatRows(grid: unknown[][]): { headers: string[]; rows: Array<Record<string, unknown>>; reportTaxpayerTin?: string } | null {
  const monthHeaderIndex = grid.findIndex((row) =>
    row.some((cell) => /month[- ]year/i.test(String(cell ?? '')))
  );
  if (monthHeaderIndex < 2) return null;
  const hasSerialHeader = grid.slice(0, monthHeaderIndex + 1).some((row) =>
    row.some((cell) => /sr\.?\s*no/i.test(String(cell ?? '')))
  );
  if (!hasSerialHeader) return null;
  let headerIndex = monthHeaderIndex;
  for (let r = monthHeaderIndex + 1; r < Math.min(grid.length, monthHeaderIndex + 3); r++) {
    const rowText = (grid[r] || []).map((cell) => String(cell ?? '')).join(' ');
    if (/amount/i.test(rowText) && /tax/i.test(rowText)) headerIndex = r;
  }
  const metadataText = grid.slice(0, monthHeaderIndex).flat().map((v) => String(v ?? '')).join(' ');
  const tinMatch = metadataText.match(/TIN\s*of\s*Taxpayer\s*[:\-]?\s*(\d{8,12})/i);
  const headerRows = grid.slice(Math.max(0, headerIndex - 2), headerIndex + 1);
  const width = Math.max(...headerRows.map((row) => row.length));
  const parentLabels = headerRows.map(() => '');
  const headers: string[] = [];
  for (let c = 0; c < width; c++) {
    const parts: string[] = [];
    for (let r = 0; r < headerRows.length; r++) {
      const value = normalizeHeader(headerRows[r][c]);
      if (value) {
        if (!/amount|tax|local|exports?|number|month-year/i.test(value)) parentLabels[r] = value;
        parts.push(value);
      } else if (parentLabels[r]) {
        parts.push(parentLabels[r]);
      }
    }
    headers.push([...new Set(parts)].join(' ').replace(/\s+/g, ' ').trim() || `Column_${c + 1}`);
  }
  const rows: Array<Record<string, unknown>> = [];
  for (let r = headerIndex + 1; r < grid.length; r++) {
    const values = grid[r] || [];
    if (!values.some((value) => String(value ?? '').trim() !== '')) continue;
    if (!parseFlexibleDateToDmy(values[1])) continue;
    const obj: Record<string, unknown> = {};
    headers.forEach((header, c) => { obj[header] = values[c] ?? ''; });
    rows.push(obj);
  }
  return rows.length ? { headers, rows, reportTaxpayerTin: tinMatch?.[1] } : null;
}

function buildRowsFrom2DGrid(grid: unknown[][]): {
  headers: string[];
  rows: Array<Record<string, unknown>>;
} {
  // Scan first 15 rows to locate the best header row
  let headerRowIdx = 0;
  let bestScore = -1;
  for (let i = 0; i < Math.min(15, grid.length); i++) {
    const row = grid[i] || [];
    const nonEmpty = row.filter((c) => String(c ?? '').trim() !== '');
    if (nonEmpty.length < 2) continue;
    const textCells = nonEmpty.filter((c) => typeof c === 'string' && !/^[\d,.\-()]+$/.test(c.trim()));
    const keywordMatches = nonEmpty.filter((c) =>
      /date|period|year|fy|sales|purchas|amount|gross|net|vat|wht|tax|tin|invoice|mda|vendor|supplier|expense|total/i.test(
        String(c)
      )
    ).length;
    const score = textCells.length + keywordMatches * 3;
    if (score > bestScore) {
      bestScore = score;
      headerRowIdx = i;
    }
  }

  const rawHeaders = grid[headerRowIdx] || [];
  const usedNames = new Map<string, number>();
  const headers: string[] = rawHeaders.map((h, idx) => {
    const base = normalizeHeader(h) || `Column_${idx + 1}`;
    const count = usedNames.get(base) ?? 0;
    usedNames.set(base, count + 1);
    return count === 0 ? base : `${base}_${count + 1}`;
  });

  const rows: Array<Record<string, unknown>> = [];
  for (let r = headerRowIdx + 1; r < grid.length; r++) {
    const arr = grid[r] || [];
    const hasAny = arr.some((c) => String(c ?? '').trim() !== '');
    if (!hasAny) continue;
    // Skip grand total footer lines if first cell explicitly says Total / Grand Total
    const firstText = String(arr[0] ?? '').trim();
    const secondText = String(arr[1] ?? '').trim();
    if (/^(grand\s*)?total\b/i.test(firstText) || /^(grand\s*)?total\b/i.test(secondText)) {
      continue;
    }
    const obj: Record<string, unknown> = {};
    headers.forEach((h, idx) => {
      obj[h] = arr[idx] ?? '';
    });
    rows.push(obj);
  }

  return { headers, rows };
}

function parseHtmlExternalTables(htmlText: string): Array<{
  sheetName: string;
  headers: string[];
  rows: Array<Record<string, unknown>>;
}> {
  const parser = new DOMParser();
  const doc = parser.parseFromString(htmlText, 'text/html');
  const results: Array<{
    sheetName: string;
    headers: string[];
    rows: Array<Record<string, unknown>>;
  }> = [];

  // 1. Check for standard HTML tables with >= 2 rows and >= 2 columns
  const tables = Array.from(doc.querySelectorAll('table'));
  tables.forEach((tbl, tIdx) => {
    const trs = Array.from(tbl.querySelectorAll('tr'));
    if (trs.length < 2) return;
    const grid: unknown[][] = [];
    for (const tr of trs) {
      const cells = Array.from(tr.querySelectorAll('th, td')).map((cell) => {
        const inp = cell.querySelector('input, select') as HTMLInputElement | null;
        if (inp) return inp.value ?? '';
        return (cell.textContent || '').replace(/\s+/g, ' ').trim();
      });
      if (cells.length >= 2 && cells.some(Boolean)) {
        grid.push(cells);
      }
    }
    if (grid.length >= 2) {
      const { headers, rows } = buildRowsFrom2DGrid(grid);
      if (rows.length > 0) {
        results.push({ sheetName: `HTML Table ${tIdx + 1}`, headers, rows });
      }
    }
  });

  // 2. Check URA VAT HTML form fields if no clean multi-row table worked or as an extra summary sheet
  const vatSalesIds = ['totalSales', 'totTaxableSales', 'totOutputSales', 'standardRatedSales', 'totSupplyValue'];
  const vatPurchIds = ['totalPurchases', 'totTaxablePurchases', 'totInputPurchases', 'localPurchases'];
  let foundVatSales: number | null = null;
  let foundVatPurch: number | null = null;
  for (const id of vatSalesIds) {
    const el = doc.getElementById(id) as HTMLInputElement | null;
    if (el) {
      const parsed = parseNumericValue(el.value || el.textContent);
      if (parsed.value !== null) {
        foundVatSales = parsed.value;
        break;
      }
    }
  }
  for (const id of vatPurchIds) {
    const el = doc.getElementById(id) as HTMLInputElement | null;
    if (el) {
      const parsed = parseNumericValue(el.value || el.textContent);
      if (parsed.value !== null) {
        foundVatPurch = parsed.value;
        break;
      }
    }
  }
  if (foundVatSales !== null || foundVatPurch !== null) {
    results.unshift({
      sheetName: 'VAT HTML Form Summary',
      headers: ['Period', 'VAT Sales', 'VAT Purchases'],
      rows: [
        {
          Period: 'Extracted VAT HTML',
          'VAT Sales': foundVatSales ?? '',
          'VAT Purchases': foundVatPurch ?? '',
        },
      ],
    });
  }

  return results;
}

export async function inspectExternalFile(
  file: File,
  workspaceReturns: ParsedReturn[],
  preferredSourceType?: ExternalSourceType
): Promise<InspectedExternalFile> {
  const lower = file.name.toLowerCase();
  const fallbackFy =
    workspaceReturns[workspaceReturns.length - 1]?.metadata.financialYear || '2024/25';

  if (lower.endsWith('.html') || lower.endsWith('.htm')) {
    const text = await file.text();
    const rawSheets = parseHtmlExternalTables(text);
    const sourceType =
      preferredSourceType ||
      detectSourceTypeFromMeta(
        file.name,
        rawSheets[0]?.sheetName || '',
        rawSheets[0]?.headers || []
      );
    const sheets: InspectedExternalSheet[] = rawSheets.map((s) => {
      const mapping = suggestMappingForHeaders(s.headers, sourceType);
      const fySet = new Set<string>();
      s.rows.forEach((r) => {
        fySet.add(
          resolveFinancialYear(
            mapping.fyCol ? r[mapping.fyCol] : '',
            mapping.dateCol ? r[mapping.dateCol] : '',
            workspaceReturns,
            fallbackFy
          )
        );
      });
      return {
        sheetName: s.sheetName,
        headers: s.headers,
        rows: s.rows,
        suggestedMapping: mapping,
        detectedFys: Array.from(fySet),
      };
    });
    return {
      fileName: file.name,
      fileFormat: 'html',
      suggestedSourceType: sourceType,
      sheets,
    };
  }

  const buf = await file.arrayBuffer();
  const isCsv = lower.endsWith('.csv');
  const wb = XLSX.read(buf, { type: 'array', raw: isCsv });

  const sheets: InspectedExternalSheet[] = [];
  let firstType: ExternalSourceType | null = null;

  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName];
    if (!ws) continue;
    const grid = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });
    if (grid.length < 2) continue;
    const periodwiseVat = buildPeriodwiseVatRows(grid);
    const standardRows = periodwiseVat ? null : buildRowsFrom2DGrid(grid);
    const headers = periodwiseVat?.headers ?? standardRows!.headers;
    const rows = periodwiseVat?.rows ?? standardRows!.rows;
    if (rows.length === 0) continue;

    const inferredType =
      preferredSourceType || detectSourceTypeFromMeta(file.name, sheetName, headers);
    if (!firstType) firstType = inferredType;

    const mapping = suggestMappingForHeaders(headers, inferredType);
    const fySet = new Set<string>();
    rows.forEach((r) => {
      fySet.add(
        resolveFinancialYear(
          mapping.fyCol ? r[mapping.fyCol] : '',
          mapping.dateCol ? r[mapping.dateCol] : '',
          workspaceReturns,
          fallbackFy
        )
      );
    });

    sheets.push({
      sheetName,
      headers,
      rows,
      suggestedMapping: mapping,
      detectedFys: Array.from(fySet),
      reportTaxpayerTin: periodwiseVat?.reportTaxpayerTin,
    });
  }

  return {
    fileName: file.name,
    fileFormat: isCsv ? 'csv' : 'excel',
    suggestedSourceType: preferredSourceType || firstType || 'vat_return',
    sheets,
  };
}

function normalizeTinForMatch(raw: unknown): string {
  return String(raw ?? '').replace(/\D/g, '');
}

function toNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const parsed = parseNumericValue(String(raw));
  return parsed.value;
}

export function buildExternalRecordsFromSheet(params: {
  fileName: string;
  sourceType: ExternalSourceType;
  sheet: InspectedExternalSheet;
  mapping: ColumnMappingConfig;
  workspaceReturns: ParsedReturn[];
  activeTaxpayerTin?: string;
  overrideFinancialYear?: string; // if 'AUTO', group rows by detected FY; otherwise force specific FY
  notes?: string;
}): ExternalSummaryRecord[] {
  const {
    fileName,
    sourceType,
    sheet,
    mapping,
    workspaceReturns,
    activeTaxpayerTin,
    overrideFinancialYear = 'AUTO',
    notes,
  } = params;

  const fallbackFy =
    overrideFinancialYear !== 'AUTO'
      ? overrideFinancialYear
      : workspaceReturns[workspaceReturns.length - 1]?.metadata.financialYear || '2024/25';

  const grouped = new Map<
    string,
    {
      salesSum: number;
      hasSales: boolean;
      purchasesSum: number;
      hasPurchases: boolean;
      purchaseInvoiceSum: number;
      purchaseDiscountSum: number;
      purchaseCreditNoteSum: number;
      purchaseCreditMemoIncomeSum: number;
      hasPurchaseAdjustments: boolean;
      taxSum: number;
      hasTax: boolean;
      count: number;
      periods: Set<string>;
      samples: ExternalDataSampleRow[];
      transactions: import('../types/ura').ExternalTransactionRecord[];
      transactionsTruncated: boolean;
      vatBreakdown: import('../types/ura').VatReturnBreakdown;
      vatSalesComplete: boolean;
      vatPeriods: Map<string, import('../types/ura').VatReturnPeriodDetail>;
      payeSummary: import('../types/ura').PayeSummaryBreakdown;
    }
  >();

  const activeTin = normalizeTinForMatch(activeTaxpayerTin);
  if (sourceType === 'vat_return' && sheet.reportTaxpayerTin && activeTin &&
    normalizeTinForMatch(sheet.reportTaxpayerTin) !== activeTin) {
    return [];
  }

  const workspaceTins = new Set(
    (activeTin ? [activeTin] : workspaceReturns.map((ret) => normalizeTinForMatch(ret.metadata.tin))).filter(Boolean)
  );

  for (const [rowIndex, row] of sheet.rows.entries()) {
    // Third-party schedules can contain many taxpayers. Only import rows whose
    // taxpayer/payee TIN matches the active workspace when that identifier is present.
    const sourceTaxpayerTin = mapping.taxpayerTinCol
      ? normalizeTinForMatch(row[mapping.taxpayerTinCol])
      : '';
    if ((sourceType === 'efris_sales' || sourceType === 'efris_purchases' || sourceType === 'ifmis') && workspaceTins.size > 0 && (!sourceTaxpayerTin || !workspaceTins.has(sourceTaxpayerTin))) {
      continue;
    }
    if (sourceType !== 'efris_sales' && sourceType !== 'ifmis' && workspaceTins.size > 0 && sourceTaxpayerTin && !workspaceTins.has(sourceTaxpayerTin)) {
      continue;
    }

    const fy =
      overrideFinancialYear !== 'AUTO'
        ? overrideFinancialYear
        : resolveFinancialYear(
            mapping.fyCol ? row[mapping.fyCol] : '',
            mapping.dateCol ? row[mapping.dateCol] : '',
            workspaceReturns,
            fallbackFy
          );

    const salesRaw = mapping.salesCol ? toNumber(row[mapping.salesCol]) : null;
    let purchRaw = mapping.purchasesCol ? toNumber(row[mapping.purchasesCol]) : null;
    const taxRaw = mapping.taxCol ? toNumber(row[mapping.taxCol]) : null;
    const vatChargedSales = mapping.vatStandardRatedChargedSalesCol ? toNumber(row[mapping.vatStandardRatedChargedSalesCol]) : null;
    const vatDeemedSales = mapping.vatStandardRatedDeemedSalesCol ? toNumber(row[mapping.vatStandardRatedDeemedSalesCol]) : null;
    const vatColumns = {
      standardRatedSales: vatChargedSales !== null
        ? vatChargedSales
        : mapping.vatStandardRatedSalesCol ? toNumber(row[mapping.vatStandardRatedSalesCol]) : null,
      zeroRatedSales: mapping.vatZeroRatedLocalSalesCol && mapping.vatZeroRatedExportSalesCol
        ? (() => { const local = toNumber(row[mapping.vatZeroRatedLocalSalesCol]); const exports = toNumber(row[mapping.vatZeroRatedExportSalesCol]); return local !== null && exports !== null ? local + exports : null; })()
        : mapping.vatZeroRatedSalesCol ? toNumber(row[mapping.vatZeroRatedSalesCol]) : null,
      exemptSales: mapping.vatExemptSalesCol ? toNumber(row[mapping.vatExemptSalesCol]) : null,
      capitalGoodsSales: mapping.vatCapitalGoodsChargedSalesCol && mapping.vatCapitalGoodsDeemedSalesCol
        ? (() => { const charged = toNumber(row[mapping.vatCapitalGoodsChargedSalesCol]); const deemed = toNumber(row[mapping.vatCapitalGoodsDeemedSalesCol]); return charged !== null && deemed !== null ? charged + deemed : null; })()
        : mapping.vatCapitalGoodsSalesCol ? toNumber(row[mapping.vatCapitalGoodsSalesCol]) : null,
      outputVat: mapping.vatStandardRatedChargedTaxCol && mapping.vatStandardRatedDeemedTaxCol
        ? (() => { const charged = toNumber(row[mapping.vatStandardRatedChargedTaxCol]); const deemed = toNumber(row[mapping.vatStandardRatedDeemedTaxCol]); return charged !== null && deemed !== null ? charged + deemed : null; })()
        : mapping.vatOutputTaxCol ? toNumber(row[mapping.vatOutputTaxCol]) : null,
      deemedSales: vatDeemedSales,
      localPurchases: mapping.vatLocalPurchasesCol ? toNumber(row[mapping.vatLocalPurchasesCol]) : null,
      importPurchases: mapping.vatImportPurchasesCol ? toNumber(row[mapping.vatImportPurchasesCol]) : null,
      inputVat: mapping.vatInputTaxCol ? toNumber(row[mapping.vatInputTaxCol]) : null,
      importedServices: mapping.vatImportedServicesCol ? toNumber(row[mapping.vatImportedServicesCol]) : null,
    };
    // VAT purchases are the declared local and imported purchase bases. Require both
    // mapped values so a missing category is never silently treated as zero.
    if (sourceType === 'vat_return') {
      const localPurchases = vatColumns.localPurchases;
      const importPurchases = vatColumns.importPurchases;
      purchRaw = localPurchases !== null && importPurchases !== null
        ? Number((localPurchases + importPurchases).toFixed(2))
        : null;
    }
    const hasVatValues = Object.values(vatColumns).some((value) => value !== null);
    const payeGross = sourceType === 'paye' && mapping.payeGrossPayCol ? toNumber(row[mapping.payeGrossPayCol]) : null;
    const payeTaxable = sourceType === 'paye' && mapping.payeTaxablePayCol ? toNumber(row[mapping.payeTaxablePayCol]) : null;
    const payeRemitted = sourceType === 'paye' && mapping.taxRemittedCol ? toNumber(row[mapping.taxRemittedCol]) : null;
    const hasPayeValues = sourceType === 'paye' && [payeGross, payeTaxable, taxRaw, payeRemitted].some((value) => value !== null);

    const vatRequiredValues = [
      mapping.vatZeroRatedLocalSalesCol ? toNumber(row[mapping.vatZeroRatedLocalSalesCol]) : null,
      mapping.vatZeroRatedExportSalesCol ? toNumber(row[mapping.vatZeroRatedExportSalesCol]) : null,
      mapping.vatExemptSalesCol ? toNumber(row[mapping.vatExemptSalesCol]) : null,
      mapping.vatStandardRatedChargedSalesCol ? toNumber(row[mapping.vatStandardRatedChargedSalesCol]) : null,
      mapping.vatStandardRatedDeemedSalesCol ? toNumber(row[mapping.vatStandardRatedDeemedSalesCol]) : null,
    ];
    const vatComparableSales = sourceType === 'vat_return' &&
      vatRequiredValues.every((value) => value !== null)
      ? vatRequiredValues.reduce<number>((sum, value) => sum + (value ?? 0), 0)
      : null;
    const computedSales = sourceType === 'vat_return' ? vatComparableSales :
      salesRaw !== null
        ? salesRaw
        : mapping.grossUpWhtSalesAt6Pct && taxRaw !== null
        ? Number((taxRaw / 0.06).toFixed(2))
        : null;

    // Skip rows with no monetary data at all
    const isVatPeriodRow = sourceType === 'vat_return' && Boolean(mapping.fyCol && String(row[mapping.fyCol] ?? '').trim());
    if (computedSales === null && purchRaw === null && taxRaw === null && !hasVatValues && !hasPayeValues && !isVatPeriodRow) continue;

    let grp = grouped.get(fy);
    if (!grp) {
      grp = {
        salesSum: 0,
        hasSales: false,
        purchasesSum: 0,
        hasPurchases: false,
        purchaseInvoiceSum: 0,
        purchaseDiscountSum: 0,
        purchaseCreditNoteSum: 0,
        purchaseCreditMemoIncomeSum: 0,
        hasPurchaseAdjustments: false,
        taxSum: 0,
        hasTax: false,
        count: 0,
        periods: new Set<string>(),
        samples: [],
        transactions: [],
        transactionsTruncated: false,
        vatBreakdown: {
          standardRatedSales: null, zeroRatedSales: null, exemptSales: null,
          capitalGoodsSales: null, outputVat: null, deemedSales: null,
          localPurchases: null, importPurchases: null, inputVat: null, importedServices: null,
        },
        vatSalesComplete: true,
        vatPeriods: new Map(),
        payeSummary: { grossEmoluments: null, taxablePay: null, taxDeducted: null, taxRemitted: null, employeeCount: 0 },
      };
      grouped.set(fy, grp);
    }

    if (computedSales !== null) {
      grp.salesSum += computedSales;
      grp.hasSales = true;
    } else if (sourceType === 'vat_return' && isVatPeriodRow) {
      grp.vatSalesComplete = false;
    }
    let purchaseDocumentType = '';
    if (sourceType === 'efris_purchases' && purchRaw !== null) {
      purchaseDocumentType = [mapping.purchaseDocumentTypeCol ? row[mapping.purchaseDocumentTypeCol] : '', mapping.refCol ? row[mapping.refCol] : '', mapping.descriptionCol ? row[mapping.descriptionCol] : ''].map((value) => String(value ?? '').trim()).filter(Boolean).join(' ').toLowerCase();
      const absAmount = Math.abs(purchRaw);
      if (/credit\s*memo|credit\s*memorandum/.test(purchaseDocumentType)) {
        grp.purchaseCreditMemoIncomeSum += absAmount;
        grp.hasPurchaseAdjustments = true;
      } else if (/discount/.test(purchaseDocumentType)) {
        grp.purchaseDiscountSum += absAmount;
        grp.purchasesSum -= absAmount;
        grp.hasPurchases = true;
        grp.hasPurchaseAdjustments = true;
      } else if (/credit\s*note/.test(purchaseDocumentType)) {
        grp.purchaseCreditNoteSum += absAmount;
        grp.purchasesSum -= absAmount;
        grp.hasPurchases = true;
        grp.hasPurchaseAdjustments = true;
      } else {
        grp.purchaseInvoiceSum += purchRaw;
        grp.purchasesSum += purchRaw;
        grp.hasPurchases = true;
      }
    } else if (purchRaw !== null) {
      grp.purchasesSum += purchRaw;
      grp.hasPurchases = true;
    }
    if (taxRaw !== null) {
      grp.taxSum += taxRaw;
      grp.hasTax = true;
    }
    for (const key of Object.keys(vatColumns) as Array<keyof typeof vatColumns>) {
      const value = vatColumns[key];
      if (value !== null) {
        grp.vatBreakdown[key] = Number(((grp.vatBreakdown[key] ?? 0) + value).toFixed(2));
      }
    }
    if (sourceType === 'paye') {
      if (payeGross !== null) grp.payeSummary.grossEmoluments = Number(((grp.payeSummary.grossEmoluments ?? 0) + payeGross).toFixed(2));
      if (payeTaxable !== null) grp.payeSummary.taxablePay = Number(((grp.payeSummary.taxablePay ?? 0) + payeTaxable).toFixed(2));
      if (taxRaw !== null) grp.payeSummary.taxDeducted = Number(((grp.payeSummary.taxDeducted ?? 0) + taxRaw).toFixed(2));
      if (payeRemitted !== null) grp.payeSummary.taxRemitted = Number(((grp.payeSummary.taxRemitted ?? 0) + payeRemitted).toFixed(2));
      const employeeTin = mapping.counterpartyTinCol ? String(row[mapping.counterpartyTinCol] ?? '').trim() : '';
      const employeeName = mapping.counterpartyCol ? String(row[mapping.counterpartyCol] ?? '').trim() : '';
      if (employeeTin || employeeName || payeGross !== null || payeTaxable !== null) grp.payeSummary.employeeCount += 1;
    }
    grp.count += 1;

    const pLabel = String(
      (mapping.dateCol && row[mapping.dateCol]) ||
        (mapping.fyCol && row[mapping.fyCol]) ||
        ''
    ).trim();
    if (pLabel) grp.periods.add(pLabel);

    if (sourceType === 'vat_return' && pLabel) {
      const parsedPeriodDate = parseFlexibleDateToDmy(pLabel);
      const periodMatch = parsedPeriodDate?.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
      const periodKey = periodMatch ? `${periodMatch[3]}-${periodMatch[2]}` : null;
      const key = periodKey || pLabel.toLowerCase();
      let periodDetail = grp.vatPeriods.get(key);
      if (!periodDetail) {
        periodDetail = {
          periodLabel: pLabel,
          periodKey,
          salesAmount: 0,
          salesComplete: true,
          standardRatedSales: null,
          zeroRatedSales: null,
          exemptSales: null,
          deemedSales: null,
          outputVat: null,
          sourceFile: fileName,
          sourceRows: [],
        };
        grp.vatPeriods.set(key, periodDetail);
      }
      if (vatComparableSales === null) {
        periodDetail.salesComplete = false;
        periodDetail.salesAmount = null;
      } else if (periodDetail.salesComplete) {
        periodDetail.salesAmount = Number(((periodDetail.salesAmount ?? 0) + vatComparableSales).toFixed(2));
      }
      const addPeriodValue = (field: 'standardRatedSales' | 'zeroRatedSales' | 'exemptSales' | 'deemedSales' | 'outputVat', value: number | null) => {
        if (value !== null) {
          periodDetail![field] = Number(((periodDetail![field] ?? 0) + value).toFixed(2));
        }
      };
      addPeriodValue('standardRatedSales', vatColumns.standardRatedSales);
      addPeriodValue('zeroRatedSales', vatColumns.zeroRatedSales);
      addPeriodValue('exemptSales', vatColumns.exemptSales);
      addPeriodValue('deemedSales', vatColumns.deemedSales);
      addPeriodValue('outputVat', vatColumns.outputVat);
      periodDetail.sourceRows.push(rowIndex + 2);
    }

    if (grp.samples.length < 40) {
      grp.samples.push({
        period: pLabel || fy,
        counterparty: mapping.counterpartyCol
          ? String(row[mapping.counterpartyCol] ?? '').trim()
          : undefined,
        reference: mapping.refCol ? String(row[mapping.refCol] ?? '').trim() : undefined,
        salesAmount: computedSales,
        purchasesAmount: purchRaw,
        taxAmount: taxRaw,
      });
    }

    if (sourceType !== 'vat_return' && grp.transactions.length < 5000) {
      const sourceAmount = sourceType === 'paye'
        ? payeGross
        : sourceType === 'ifmis'
        ? (mapping.ifmisPaidAmountCol ? toNumber(row[mapping.ifmisPaidAmountCol]) : computedSales)
        : sourceType === 'wht_sales'
        ? computedSales
        : sourceType === 'wht_purchases' || sourceType === 'efris_purchases'
        ? purchRaw
        : computedSales ?? purchRaw;
      const isSalesSource = sourceType === 'efris_sales' || sourceType === 'wht_sales' || sourceType === 'ifmis';
      const baseAmount = sourceType === 'paye'
        ? payeGross
        : sourceType === 'efris_purchases' || sourceType === 'wht_purchases'
        ? purchRaw : computedSales;
      const taxpayerTinCol = mapping.taxpayerTinCol;
      const counterpartyTinCol = mapping.counterpartyTinCol;
      const counterpartyName = mapping.counterpartyCol ? String(row[mapping.counterpartyCol] ?? '').trim() : '';
      const rawDate = mapping.dateCol ? row[mapping.dateCol] : '';
      const normalizedDate = parseFlexibleDateToDmy(rawDate);
      const taxRate = mapping.taxRateCol ? toNumber(row[mapping.taxRateCol]) : null;
      const remitted = mapping.taxRemittedCol ? toNumber(row[mapping.taxRemittedCol]) : null;
      const taxDeducted = (sourceType === 'wht_sales' || sourceType === 'wht_purchases' || sourceType === 'paye') ? taxRaw : null;
      grp.transactions.push({
        id: `exttxn_${fileName}_${rowIndex + 2}`,
        sourceType,
        financialYear: fy,
        transactionDate: normalizedDate,
        taxpayerTin: taxpayerTinCol ? String(row[taxpayerTinCol] ?? '').trim() : '',
        taxpayerName: mapping.taxpayerNameCol ? String(row[mapping.taxpayerNameCol] ?? '').trim() : '',
        counterpartyTin: counterpartyTinCol ? String(row[counterpartyTinCol] ?? '').trim() : '',
        counterpartyName,
        reference: mapping.refCol ? String(row[mapping.refCol] ?? '').trim() : '',
        returnNumber: mapping.returnNumberCol ? String(row[mapping.returnNumberCol] ?? '').trim() : '',
        amount: sourceAmount,
        netAmount: sourceType === 'paye' ? payeTaxable : sourceType === 'efris_sales' || sourceType === 'efris_purchases' ? baseAmount : null,
        grossAmount: (sourceType === 'paye' || sourceType === 'wht_sales' || sourceType === 'wht_purchases' || sourceType === 'ifmis')
          ? baseAmount
          : baseAmount !== null && taxRaw !== null ? Number((baseAmount + taxRaw).toFixed(2)) : baseAmount,
        taxAmount: taxRaw,
        taxRate,
        taxDeducted,
        taxRemitted: remitted,
        description: mapping.descriptionCol ? String(row[mapping.descriptionCol] ?? '').trim() : '',
        ...(sourceType === 'efris_purchases' ? { purchaseDocumentType: purchaseDocumentType || 'invoice' } : {}),
        sourceFile: fileName,
        sourceRow: rowIndex + 2,
        ...(sourceType === 'ifmis' ? {
          ifmisInvoiceNumber: mapping.ifmisInvoiceNumberCol ? String(row[mapping.ifmisInvoiceNumberCol] ?? '').trim() : '',
          ifmisFdn: mapping.ifmisFdnCol ? String(row[mapping.ifmisFdnCol] ?? '').trim() : '',
          ifmisFdnAmount: mapping.ifmisFdnAmountCol ? toNumber(row[mapping.ifmisFdnAmountCol]) : null,
          ifmisEftAmount: mapping.ifmisEftAmountCol ? toNumber(row[mapping.ifmisEftAmountCol]) : null,
          ifmisInvoiceAmountPaid: mapping.ifmisPaidAmountCol ? toNumber(row[mapping.ifmisPaidAmountCol]) : null,
          ifmisBuyerTin: mapping.ifmisBuyerTinCol ? String(row[mapping.ifmisBuyerTinCol] ?? '').trim() : '',
          ifmisBuyerName: mapping.ifmisBuyerNameCol ? String(row[mapping.ifmisBuyerNameCol] ?? '').trim() : '',
          ifmisStation: mapping.ifmisStationCol ? String(row[mapping.ifmisStationCol] ?? '').trim() : '',
          ifmisCurrency: mapping.ifmisCurrencyCol ? String(row[mapping.ifmisCurrencyCol] ?? '').trim() : '',
        } : {}),
      });
    } else if (sourceType !== 'vat_return') {
      grp.transactionsTruncated = true;
    }
  }

  const results: ExternalSummaryRecord[] = [];
  const nowIso = new Date().toISOString();

  for (const [fy, g] of grouped.entries()) {
    const periodArr = Array.from(g.periods);
    const periodCoverage =
      periodArr.length === 0
        ? `${g.count} row(s)`
        : periodArr.length <= 2
        ? `${periodArr.join(' – ')} (${g.count} row${g.count === 1 ? '' : 's'})`
        : `${periodArr.length} periods/dates (${g.count} rows)`;

    // If user uploaded a file with BOTH sales & purchases under efris_sales/efris_purchases or wht_sales/wht_purchases,
    // allow splitting cleanly so both sales and purchases trackers receive their side.
    if (sourceType === 'efris_sales' && g.hasPurchases && !g.hasSales) {
      results.push({
        id: `ext_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        sourceType: 'efris_purchases',
        financialYear: fy,
        fileName,
        uploadedAt: nowIso,
        entryMode: 'file_upload',
        salesAmount: null,
        purchasesAmount: Number(g.purchasesSum.toFixed(2)),
        purchaseBreakdown: sourceType === 'efris_purchases' || g.hasPurchaseAdjustments ? {
          invoicePurchases: Number(g.purchaseInvoiceSum.toFixed(2)),
          discounts: Number(g.purchaseDiscountSum.toFixed(2)),
          creditNotes: Number(g.purchaseCreditNoteSum.toFixed(2)),
          creditMemoIncome: Number(g.purchaseCreditMemoIncomeSum.toFixed(2)),
        } : undefined,
        taxAmount: g.hasTax ? Number(g.taxSum.toFixed(2)) : null,
        recordCount: g.count,
        periodCoverage,
        notes,
        sampleRows: g.samples,
        transactionRows: g.transactions,
        transactionRowsTruncated: g.transactionsTruncated,
      });
      continue;
    }

    if (
      (sourceType === 'efris_sales' || sourceType === 'efris_purchases') &&
      g.hasSales &&
      g.hasPurchases
    ) {
      results.push({
        id: `ext_${Date.now()}_es_${Math.random().toString(36).slice(2, 6)}`,
        sourceType: 'efris_sales',
        financialYear: fy,
        fileName,
        uploadedAt: nowIso,
        entryMode: 'file_upload',
        salesAmount: Number(g.salesSum.toFixed(2)),
        purchasesAmount: null,
        taxAmount: g.hasTax ? Number(g.taxSum.toFixed(2)) : null,
        recordCount: g.count,
        periodCoverage,
        notes,
        sampleRows: g.samples,
        transactionRows: g.transactions,
        transactionRowsTruncated: g.transactionsTruncated,
      });
      results.push({
        id: `ext_${Date.now()}_ep_${Math.random().toString(36).slice(2, 6)}`,
        sourceType: 'efris_purchases',
        financialYear: fy,
        fileName,
        uploadedAt: nowIso,
        entryMode: 'file_upload',
        salesAmount: null,
        purchasesAmount: Number(g.purchasesSum.toFixed(2)),
        purchaseBreakdown: {
          invoicePurchases: Number(g.purchaseInvoiceSum.toFixed(2)),
          discounts: Number(g.purchaseDiscountSum.toFixed(2)),
          creditNotes: Number(g.purchaseCreditNoteSum.toFixed(2)),
          creditMemoIncome: Number(g.purchaseCreditMemoIncomeSum.toFixed(2)),
        },
        taxAmount: null,
        recordCount: g.count,
        periodCoverage,
        notes,
        sampleRows: g.samples,
        transactionRows: g.transactions,
        transactionRowsTruncated: g.transactionsTruncated,
      });
      continue;
    }

    if (
      (sourceType === 'wht_sales' || sourceType === 'wht_purchases') &&
      g.hasSales &&
      g.hasPurchases
    ) {
      results.push({
        id: `ext_${Date.now()}_ws_${Math.random().toString(36).slice(2, 6)}`,
        sourceType: 'wht_sales',
        financialYear: fy,
        fileName,
        uploadedAt: nowIso,
        entryMode: 'file_upload',
        salesAmount: Number(g.salesSum.toFixed(2)),
        purchasesAmount: null,
        taxAmount: g.hasTax ? Number(g.taxSum.toFixed(2)) : null,
        recordCount: g.count,
        periodCoverage,
        notes,
        sampleRows: g.samples,
        transactionRows: g.transactions,
        transactionRowsTruncated: g.transactionsTruncated,
      });
      results.push({
        id: `ext_${Date.now()}_wp_${Math.random().toString(36).slice(2, 6)}`,
        sourceType: 'wht_purchases',
        financialYear: fy,
        fileName,
        uploadedAt: nowIso,
        entryMode: 'file_upload',
        salesAmount: null,
        purchasesAmount: Number(g.purchasesSum.toFixed(2)),
        taxAmount: null,
        recordCount: g.count,
        periodCoverage,
        notes,
        sampleRows: g.samples,
        transactionRows: g.transactions,
        transactionRowsTruncated: g.transactionsTruncated,
      });
      continue;
    }

    results.push({
      id: `ext_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      sourceType,
      financialYear: fy,
      fileName,
      uploadedAt: nowIso,
      entryMode: 'file_upload',
      salesAmount: g.hasSales && (sourceType !== 'vat_return' || g.vatSalesComplete) ? Number(g.salesSum.toFixed(2)) : null,
      purchasesAmount: g.hasPurchases ? Number(g.purchasesSum.toFixed(2)) : null,
      purchaseBreakdown: sourceType === 'efris_purchases' ? {
        invoicePurchases: Number(g.purchaseInvoiceSum.toFixed(2)),
        discounts: Number(g.purchaseDiscountSum.toFixed(2)),
        creditNotes: Number(g.purchaseCreditNoteSum.toFixed(2)),
        creditMemoIncome: Number(g.purchaseCreditMemoIncomeSum.toFixed(2)),
      } : undefined,
      taxAmount: g.hasTax ? Number(g.taxSum.toFixed(2)) : null,
      recordCount: g.count,
      periodCoverage,
      notes,
      sampleRows: g.samples,
      transactionRows: g.transactions,
      transactionRowsTruncated: g.transactionsTruncated,
      vatBreakdown: sourceType === 'vat_return' ? g.vatBreakdown : undefined,
      vatPeriods: sourceType === 'vat_return' ? Array.from(g.vatPeriods.values()) : undefined,
      payeSummary: sourceType === 'paye' ? g.payeSummary : undefined,
    });
  }

  return results;
}

export function downloadExternalTemplate(sourceType: ExternalSourceType): void {
  const templates: Record<ExternalSourceType, { name: string; csv: string }> = {
    vat_return: {
      name: 'URA_VAT_Return_Summary_Template.csv',
      csv: [
        'Financial Year,Period,VAT Sales (UGX),VAT Purchases (UGX),Net VAT Paid (UGX)',
        '2024/25,Jul-2024,145000000,98000000,8460000',
        '2024/25,Aug-2024,152000000,104000000,8640000',
      ].join('\n'),
    },
    efris_sales: {
      name: 'URA_EFRIS_Sales_Template.csv',
      csv: [
        'Financial Year,Seller TIN,Legal Name,Invoice Date,FDN / Invoice No,Buyer TIN,Buyer Name,EFRIS Sales Amount (UGX),Output VAT (UGX)',
        '2024/25,1000358204,Example Taxpayer Ltd,15/08/2024,FDN-2024-001,1000000001,Ministry of Health,180000000,32400000',
        '2024/25,1000358204,Example Taxpayer Ltd,20/09/2024,FDN-2024-002,1000000002,City Pharmacy Ltd,95000000,17100000',
      ].join('\n'),
    },
    efris_purchases: {
      name: 'URA_EFRIS_Purchases_Template.csv',
      csv: [
        'Financial Year,Invoice Date,Buyer TIN,Buyer Name,FDN / Invoice No,Supplier TIN,Supplier Name,EFRIS Purchases Amount (UGX),Input VAT (UGX)',
        '2024/25,10/08/2024,1000358204,Example Taxpayer Ltd,SUP-8812,1000000001,Abacus Pharma Africa,220000000,39600000',
        '2024/25,18/10/2024,1000358204,Example Taxpayer Ltd,SUP-9041,1000000002,Kampala Logistics Ltd,42000000,7560000',
      ].join('\n'),
    },
    ifmis: {
      name: 'URA_IFMIS_Government_Payments_Template.csv',
      csv: [
        'Financial Year,Payment Date,Supplier TIN,Supplier Name,FDN,FDN Amount (VAT inclusive UGX),Invoice Amount Paid (UGX),Buyer / Vote TIN,Buyer / Vote Name',
        '2024/25,22/08/2024,1000358204,Example Supplier Ltd,FDN-IFMIS-001,250000000,250000000,1000000001,National Medical Stores',
        '2024/25,14/11/2024,1000358204,Example Supplier Ltd,FDN-IFMIS-002,110000000,110000000,1000000002,Mulago National Referral Hospital',
      ].join('\n'),
    },
    wht_sales: {
      name: 'URA_WHT_ThirdParty_Sales_Template.csv',
      csv: [
        'Financial Year,Payment Date,Reference,Withholding Agent,Gross Supplies Amount (UGX),WHT 6% Deducted (UGX)',
        '2024/25,05/09/2024,WHT-10091,National Medical Stores,250000000,15000000',
        '2024/25,19/12/2024,WHT-10412,Joint Medical Store,85000000,5100000',
      ].join('\n'),
    },
    wht_purchases: {
      name: 'URA_WHT_Purchases_Template.csv',
      csv: [
        'Financial Year,Payment Date,Reference,Supplier / Payee,Purchases / Expense Amount (UGX),WHT Deducted (UGX)',
        '2024/25,12/08/2024,PV-2024-11,Consultancy Associates Ltd,36000000,2160000',
        '2024/25,30/09/2024,PV-2024-28,TransAfrica Hauliers,64000000,3840000',
      ].join('\n'),
    },
    paye: {
      name: 'URA_PAYE_Payroll_Template.csv',
      csv: [
        'Financial Year,Payment Date,Employer TIN,Employer Name,Employee TIN,Employee Name,Employee Number,Gross Emoluments (UGX),Taxable Pay (UGX),PAYE Tax Deducted (UGX),PAYE Tax Remitted (UGX)',
        '2024/25,31/07/2024,1000358204,Example Employer Ltd,CM900000000001,Sample Employee,EMP-001,4500000,4200000,850000,850000',
        '2024/25,31/07/2024,1000358204,Example Employer Ltd,CM900000000002,Sample Employee 2,EMP-002,3200000,3000000,540000,540000',
      ].join('\n'),
    },

  };

  const tpl = templates[sourceType];
  const blob = new Blob([tpl.csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = tpl.name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
