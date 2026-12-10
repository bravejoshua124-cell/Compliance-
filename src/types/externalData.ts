export type ExternalSourceType = 'efris_sales' | 'efris_purchases' | 'wht' | 'vat';

export interface ExternalTransaction {
  id: string;
  source: ExternalSourceType;
  sourceFile: string;
  sourceRow: number;
  transactionDate: string;
  periodFrom?: string;
  periodTo?: string;
  financialYear?: string;
  taxpayerTin: string;
  taxpayerName: string;
  counterpartyTin: string;
  counterpartyName: string;
  reference: string;
  returnNumber?: string;
  netAmount: number | null;
  taxAmount: number | null;
  grossAmount: number | null;
  taxRate: number | null;
  taxDeducted: number | null;
  taxRemitted: number | null;
  description: string;
  invoiceCategory: string;
  raw: Record<string, string>;
}

export interface ExternalDataset {
  id: string;
  source: ExternalSourceType;
  fileName: string;
  importedAt: string;
  rowCount: number;
  warnings: string[];
  transactions: ExternalTransaction[];
  rawHeaders: string[];
  rawRows: Array<Record<string, string>>;
}

export interface ExternalDataWorkspace {
  datasets: ExternalDataset[];
}
