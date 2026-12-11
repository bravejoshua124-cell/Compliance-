import ExcelJS from 'exceljs';
import type {
  ComparativeRow,
  ExcelExportOptions,
  FieldStatus,
  ParsedReturn,
  ReconciliationCheck,
  RiskFlag,
  RiskReviewState,
  TaxpayerWorkspace,
} from '../types/ura';
import {
  buildComparativeOtherExpenses,
  buildComparativeRows,
  computeYearIndicators,
  getEffectiveFieldStatus,
  getEffectiveFieldValue,
  sortReturnsChronologically,
} from './comparativeEngine';
import {
  buildCashFlowStatements,
  buildChangesInEquity,
  buildOpeningClosingChecks,
  buildPivotedCashFlowRows,
  buildPivotedOpeningClosingRows,
  buildReportValidationSummary,
} from './financialStatementsEngine';
import {
  buildExternalVarianceAnalysis,
  buildPivotedReconciliationRows,
  getPeriodDurationDays,
  runReconciliationChecks,
  runRiskAnalysis,
} from './riskAndValidationEngine';

const UGX_NUM_FMT = '#,##0.00;(#,##0.00);"0.00"';
const PCT_NUM_FMT = '0.00"%"';

const HEADER_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FF0F172A' },
};

const SUBHEADER_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFE2E8F0' },
};

const TOTAL_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFF1F5F9' },
};

const MISSING_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFFEF3C7' },
};

const FAILED_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFFEE2E2' },
};

const PASSED_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFDCFCE7' },
};

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
};

const DEFAULT_EXPORT_OPTIONS: ExcelExportOptions = {
  includeTechnicalAuditTrail: false,
  includeTinInHeaders: false,
};

function sanitizeTechnicalText(text: string): string {
  // Remove parenthetical internal HTML IDs/tokens in standard client-ready sheets
  return text
    .replace(/\s*\([a-z]+[A-Z][A-Za-z0-9_]*(?::[^)]*)?\)/g, '')
    .replace(/\(Source ID:\s*[^)]+\)/gi, '')
    .replace(/Source HTML field\s+[A-Za-z0-9_]+\s+is blank\s*\(""\)/gi, 'Reported total field is blank')
    .replace(/\bwdvValBegOfYearTotal\b/gi, 'Opening WDV Total field')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function formatFyLabel(ret: ParsedReturn): string {
  const days = getPeriodDurationDays(ret.metadata.periodFrom, ret.metadata.periodTo);
  const isShort = days !== null && days < 330;
  return isShort
    ? `${ret.metadata.financialYear} (Short Period: ${days}d)`
    : ret.metadata.financialYear;
}

function formatFyColumnHeader(ret: ParsedReturn): string {
  return `${formatFyLabel(ret)} (UGX)`;
}

function buildCleanHeaderLine(
  workspace: TaxpayerWorkspace,
  sortedReturns: ParsedReturn[],
  options: ExcelExportOptions
): string {
  const fys = sortedReturns.map((r) => formatFyLabel(r)).join(', ');
  const dateStr = new Date().toISOString().slice(0, 10);
  const parts = [
    `Taxpayer: ${workspace.name}`,
    ...(options.includeTinInHeaders && workspace.tin ? [`TIN: ${workspace.tin}`] : []),
    `Financial Year(s): ${fys}`,
    `Currency: UGX`,
    `Date Generated: ${dateStr}`,
  ];
  return parts.join('  |  ');
}

function styleTitleBanner(
  ws: ExcelJS.Worksheet,
  reportTitle: string,
  headerLine: string,
  colCount: number
) {
  const r1 = ws.addRow([reportTitle]);
  r1.font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FF0F172A' } };
  const r2 = ws.addRow([headerLine]);
  r2.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } };
  ws.addRow([]);
  if (colCount > 1) {
    ws.mergeCells(1, 1, 1, Math.min(colCount, 12));
    ws.mergeCells(2, 1, 2, Math.min(colCount, 12));
  }
}

function styleHeaderRow(row: ExcelJS.Row) {
  row.height = 24;
  row.eachCell((cell) => {
    cell.fill = HEADER_FILL;
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
    cell.border = THIN_BORDER;
  });
}

function formatStatusFallback(status: FieldStatus): string {
  switch (status) {
    case 'blank':
      return 'Missing (Blank)';
    case 'not_extracted':
      return 'Not Extracted';
    case 'section_unavailable':
      return 'Section Unavailable';
    default:
      return 'N/A';
  }
}

function setNumericOrStatusCell(
  cell: ExcelJS.Cell,
  value: number | null,
  fallbackTextOrStatus: FieldStatus | string,
  isBold = false
) {
  cell.border = THIN_BORDER;
  if (value !== null) {
    cell.value = value;
    cell.numFmt = UGX_NUM_FMT;
    cell.alignment = { vertical: 'middle', horizontal: 'right' };
    cell.font = { name: 'Calibri', size: 10, bold: isBold, color: { argb: 'FF0F172A' } };
  } else {
    const label =
      fallbackTextOrStatus === 'blank' ||
      fallbackTextOrStatus === 'not_extracted' ||
      fallbackTextOrStatus === 'section_unavailable' ||
      fallbackTextOrStatus === 'reported' ||
      fallbackTextOrStatus === 'zero'
        ? formatStatusFallback(fallbackTextOrStatus)
        : fallbackTextOrStatus;
    cell.value = label;
    cell.fill = MISSING_FILL;
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.font = { name: 'Calibri', size: 9, italic: true, color: { argb: 'FF92400E' } };
  }
}

function applyStatusStyle(cell: ExcelJS.Cell, status: string) {
  const lower = status.toLowerCase();
  if (lower.startsWith('pass') || lower === 'complete') {
    cell.fill = PASSED_FILL;
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF166534' } };
  } else if (lower.startsWith('fail') || lower.includes('failed')) {
    cell.fill = FAILED_FILL;
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF991B1B' } };
  } else if (lower.startsWith('not applicable')) {
    cell.fill = TOTAL_FILL;
    cell.font = { name: 'Calibri', size: 9, italic: true, color: { argb: 'FF475569' } };
  } else if (
    lower.startsWith('review') ||
    lower.startsWith('insufficient') ||
    lower.includes('review') ||
    lower.includes('draft') ||
    lower.includes('partial') ||
    lower.includes('not available') ||
    lower.includes('requires')
  ) {
    cell.fill = MISSING_FILL;
    cell.font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FF92400E' } };
  }
}

function autoFitColumns(ws: ExcelJS.Worksheet, maxCols: number) {
  for (let c = 1; c <= maxCols; c++) {
    const col = ws.getColumn(c);
    let maxLen = 13;
    col.eachCell({ includeEmpty: false }, (cell, rowNum) => {
      if (rowNum <= 2) return;
      const valStr = cell.value === null || cell.value === undefined ? '' : String(cell.value);
      const longestLine = valStr.split('\n').reduce((m, line) => Math.max(m, line.length), 0);
      const len = longestLine + 3;
      if (len > maxLen) maxLen = len;
    });
    col.width = Math.min(Math.max(maxLen, 14), 52);
  }
}

function finalizeSheet(ws: ExcelJS.Worksheet, headerRowIdx: number, colCount: number) {
  ws.views = [{ state: 'frozen', ySplit: headerRowIdx }];
  if (colCount > 0 && ws.rowCount >= headerRowIdx) {
    ws.autoFilter = {
      from: { row: headerRowIdx, column: 1 },
      to: { row: headerRowIdx, column: colCount },
    };
  }
  autoFitColumns(ws, colCount);
}

const PCT_SIGNED_FMT = '0.00"%";-0.00"%";"0.00%"';

function addComparativeStatementSheet(
  wb: ExcelJS.Workbook,
  sheetName: string,
  title: string,
  headerLine: string,
  sortedReturns: ParsedReturn[],
  rows: ComparativeRow[],
  includeVarianceCols = false
) {
  const ws = wb.addWorksheet(sheetName);
  const hasVarianceCols = includeVarianceCols && sortedReturns.length >= 2;
  const prevRet = hasVarianceCols ? sortedReturns[sortedReturns.length - 2] : null;
  const currRet = hasVarianceCols ? sortedReturns[sortedReturns.length - 1] : null;

  const headers = [
    'Section / Category',
    'Line Item Description',
    ...sortedReturns.map((r) => formatFyColumnHeader(r)),
    ...(hasVarianceCols && prevRet && currRet
      ? [
          `Absolute Change (${prevRet.metadata.financialYear} → ${currRet.metadata.financialYear}) (UGX)`,
          `Percentage Change (${prevRet.metadata.financialYear} → ${currRet.metadata.financialYear})`,
        ]
      : []),
  ];
  styleTitleBanner(ws, title, headerLine, headers.length);
  const hRow = ws.addRow(headers);
  styleHeaderRow(hRow);
  const headerIdx = hRow.number;

  for (let i = 0; i < sortedReturns.length + (hasVarianceCols ? 2 : 0); i++) {
    hRow.getCell(3 + i).alignment = { vertical: 'middle', horizontal: 'right', wrapText: true };
  }

  let currentSub = '';
  for (const r of rows) {
    if (r.subsection !== currentSub) {
      currentSub = r.subsection;
      const blankTail = Array.from(
        { length: sortedReturns.length + (hasVarianceCols ? 2 : 0) },
        () => ''
      );
      const subRow = ws.addRow([currentSub, '', ...blankTail]);
      subRow.eachCell((cell) => {
        cell.fill = SUBHEADER_FILL;
        cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF1E293B' } };
        cell.border = THIN_BORDER;
      });
    }

    const blankVals = Array.from(
      { length: sortedReturns.length + (hasVarianceCols ? 2 : 0) },
      () => null
    );
    const row = ws.addRow([r.subsection, r.label, ...blankVals]);
    row.getCell(1).font = { name: 'Calibri', size: 10, color: { argb: 'FF475569' } };
    row.getCell(2).font = {
      name: 'Calibri',
      size: 10,
      bold: Boolean(r.isTotal),
      color: { argb: 'FF0F172A' },
    };
    [1, 2].forEach((idx) => {
      row.getCell(idx).border = THIN_BORDER;
      if (r.isTotal) row.getCell(idx).fill = TOTAL_FILL;
    });

    sortedReturns.forEach((ret, idx) => {
      const cellData = r.valuesByReturnId[ret.id];
      const cell = row.getCell(3 + idx);
      if (r.isTotal && cellData.value !== null) cell.fill = TOTAL_FILL;
      setNumericOrStatusCell(cell, cellData.value, cellData.status, Boolean(r.isTotal));
    });

    if (hasVarianceCols && prevRet && currRet) {
      const prevVal = r.valuesByReturnId[prevRet.id]?.value ?? null;
      const currVal = r.valuesByReturnId[currRet.id]?.value ?? null;
      const absCell = row.getCell(3 + sortedReturns.length);
      const pctCell = row.getCell(4 + sortedReturns.length);

      absCell.border = THIN_BORDER;
      pctCell.border = THIN_BORDER;
      if (r.isTotal) {
        absCell.fill = TOTAL_FILL;
        pctCell.fill = TOTAL_FILL;
      }

      if (prevVal === null || currVal === null) {
        absCell.value = 'N/A';
        absCell.alignment = { vertical: 'middle', horizontal: 'center' };
        absCell.font = { name: 'Calibri', size: 9, italic: true, color: { argb: 'FF64748B' } };
        pctCell.value = 'N/A';
        pctCell.alignment = { vertical: 'middle', horizontal: 'center' };
        pctCell.font = { name: 'Calibri', size: 9, italic: true, color: { argb: 'FF64748B' } };
      } else {
        const absChange = Number((currVal - prevVal).toFixed(2));
        absCell.value = absChange;
        absCell.numFmt = UGX_NUM_FMT;
        absCell.alignment = { vertical: 'middle', horizontal: 'right' };
        absCell.font = {
          name: 'Calibri',
          size: 10,
          bold: Boolean(r.isTotal),
          color: { argb: 'FF0F172A' },
        };

        if (prevVal === 0) {
          pctCell.value = 'N/A';
          pctCell.alignment = { vertical: 'middle', horizontal: 'center' };
          pctCell.font = { name: 'Calibri', size: 9, italic: true, color: { argb: 'FF64748B' } };
        } else {
          // Keep the percentage-change denominator consistent with comparativeEngine,
          // including when the prior-year amount is negative (e.g. a loss/credit).
          const pctChange = Number(((absChange / Math.abs(prevVal)) * 100).toFixed(2));
          pctCell.value = pctChange;
          pctCell.numFmt = PCT_SIGNED_FMT;
          pctCell.alignment = { vertical: 'middle', horizontal: 'right' };
          pctCell.font = {
            name: 'Calibri',
            size: 10,
            bold: Boolean(r.isTotal),
            color: { argb: 'FF0F172A' },
          };
        }
      }
    }
  }

  finalizeSheet(ws, headerIdx, headers.length);
}

export async function buildExcelWorkbookBuffer(
  workspace: TaxpayerWorkspace,
  options: ExcelExportOptions = DEFAULT_EXPORT_OPTIONS
): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'URA Financial Statements Extractor and Tax Analysis System';
  wb.created = new Date();

  const sortedReturns = sortReturnsChronologically(workspace.returns);
  const headerLine = buildCleanHeaderLine(workspace, sortedReturns, options);

  const externalRecords = workspace.externalRecords || [];
  const bsRows = buildComparativeRows(sortedReturns, 'Balance Sheet', true);
  const plRows = buildComparativeRows(sortedReturns, 'Profit and Loss', true);
  const tcRows = buildComparativeRows(sortedReturns, 'Tax Computation', true);
  const oeRows = buildComparativeOtherExpenses(sortedReturns);
  const reconChecks: ReconciliationCheck[] = runReconciliationChecks(sortedReturns, externalRecords);
  const risks: RiskFlag[] = runRiskAnalysis(sortedReturns, reconChecks, externalRecords);
  const openingClosingChecks = buildOpeningClosingChecks(
    sortedReturns,
    workspace.continuityNotes || {}
  );
  const cashFlows = buildCashFlowStatements(sortedReturns);
  const equityChanges = buildChangesInEquity(sortedReturns);
  const validationSummary = buildReportValidationSummary(
    sortedReturns,
    reconChecks,
    openingClosingChecks,
    cashFlows,
    equityChanges
  );
  const externalVariances =
    externalRecords.length > 0
      ? buildExternalVarianceAnalysis(sortedReturns, externalRecords)
      : [];

  // ==================== 1. Cover and Summary ====================
  {
    const ws = wb.addWorksheet('Cover and Summary');
    styleTitleBanner(
      ws,
      'Financial Statements & Tax Compliance Analysis Report',
      headerLine,
      5
    );

    // Engagement Profile Block
    const metaTitle = ws.addRow(['Taxpayer & Period Scope']);
    metaTitle.getCell(1).font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF0F172A' } };

    const metaHdr = ws.addRow([
      'Financial Year',
      'Period From',
      'Period To',
      'Period Duration',
      'Return Filing & Completeness Status',
    ]);
    styleHeaderRow(metaHdr);

    for (const ret of sortedReturns) {
      const days = getPeriodDurationDays(ret.metadata.periodFrom, ret.metadata.periodTo);
      const isShort = days !== null && days < 330;
      const durText = days !== null ? `${days} days${isShort ? ' (Short Accounting Period)' : ''}` : 'Not specified';
      const statusText = `${ret.metadata.returnType} | BS: ${
        ret.sectionAvailability.balanceSheet ? 'Yes' : 'No'
      }, P&L: ${ret.sectionAvailability.profitAndLoss ? 'Yes' : 'No'}, Tax Comp: ${
        ret.sectionAvailability.taxComputation ? 'Yes' : 'No'
      }, Wear & Tear: ${ret.sectionAvailability.wearAndTear ? 'Yes' : 'No'}`;

      const row = ws.addRow([
        ret.metadata.financialYear,
        ret.metadata.periodFrom || 'Not Specified',
        ret.metadata.periodTo || 'Not Specified',
        durText,
        statusText,
      ]);
      row.eachCell((c) => {
        c.border = THIN_BORDER;
        c.alignment = { vertical: 'middle', wrapText: true };
      });
      if (isShort) {
        row.getCell(4).fill = MISSING_FILL;
        row.getCell(4).font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF92400E' } };
      }
    }

    ws.addRow([]);

    // Key Financial Summary Block
    const finTitle = ws.addRow(['Key Financial & Tax Highlights (UGX)']);
    finTitle.getCell(1).font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF0F172A' } };

    const finHdr = ws.addRow([
      'Metric',
      ...sortedReturns.map((r) => formatFyColumnHeader(r)),
    ]);
    styleHeaderRow(finHdr);
    for (let i = 0; i < sortedReturns.length; i++) {
      finHdr.getCell(2 + i).alignment = { vertical: 'middle', horizontal: 'right', wrapText: true };
    }

    const indicators = sortedReturns.map((r) => computeYearIndicators(r));
    const highlightRows: Array<{ label: string; getter: (ind: (typeof indicators)[number]) => number | null; bold?: boolean }> = [
      { label: 'Total Sales / Revenue', getter: (d) => d.sales, bold: true },
      { label: 'Gross Profit', getter: (d) => d.grossProfit },
      { label: 'Profit / (Loss) Before Tax', getter: (d) => d.profitBeforeTax, bold: true },
      { label: 'Income Tax Expense', getter: (d) => d.incomeTaxExpense },
      { label: 'Profit / (Loss) After Tax', getter: (d) => d.profitAfterTax, bold: true },
      { label: 'Total Net Assets (Application of Funds)', getter: (d) => d.netAssetsApplicationOfFunds, bold: true },
      { label: 'Inventory', getter: (d) => d.inventory },
      { label: 'Cash and Bank Balances', getter: (d) => d.cashAndBank },
      { label: 'Retained Earnings (Balance Sheet)', getter: (d) => d.retainedEarnings },
      { label: 'Chargeable Business Income', getter: (d) => d.chargeableIncome },
      { label: 'Self-Assessed Tax Payable', getter: (d) => d.taxAssessed },
      { label: 'Tax Capital Allowances (Schedule 2)', getter: (d) => d.taxCapitalAllowances },
    ];

    for (const hr of highlightRows) {
      const r = ws.addRow([hr.label, ...indicators.map((ind) => hr.getter(ind))]);
      r.getCell(1).border = THIN_BORDER;
      r.getCell(1).font = { name: 'Calibri', size: 10, bold: Boolean(hr.bold) };
      indicators.forEach((ind, idx) => {
        setNumericOrStatusCell(r.getCell(2 + idx), hr.getter(ind), 'N/A', Boolean(hr.bold));
      });
    }

    ws.addRow([]);

    // Automated Report Validation Summary Block
    const valTitle = ws.addRow(['Automated Report Validation Summary']);
    valTitle.getCell(1).font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF0F172A' } };

    const valHdr = ws.addRow(['Validation Area', 'Scope', 'Status', 'Summary', 'Details']);
    styleHeaderRow(valHdr);
    const freezeIdx = valHdr.number;

    for (const v of validationSummary) {
      const r = ws.addRow([
        v.area,
        v.checkScope,
        v.status,
        v.summary,
        options.includeTechnicalAuditTrail ? v.details : sanitizeTechnicalText(v.details),
      ]);
      r.eachCell((c) => {
        c.border = THIN_BORDER;
        c.alignment = { vertical: 'top', wrapText: true };
      });
      applyStatusStyle(r.getCell(3), v.status);
    }

    ws.addRow([]);

    // Worksheet Contents Index
    const idxTitle = ws.addRow(['Workbook Contents']);
    idxTitle.getCell(1).font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF0F172A' } };
    const idxHdr = ws.addRow(['#', 'Worksheet Name', 'Scope', 'Presentation Notes']);
    styleHeaderRow(idxHdr);

    const sheetGuide: Array<[number, string, string, string]> = [
      [1, 'Cover and Summary', 'Taxpayer scope, highlights & validation', 'UGX; negatives in brackets'],
      [2, 'Comparative Balance Sheet', 'Pivoted multi-year Balance Sheet', 'Includes latest-year variances'],
      [3, 'Comparative Profit and Loss', 'Pivoted multi-year Profit & Loss', 'Includes latest-year variances'],
      [4, 'Statement of Cash Flows', 'Pivoted indirect Cash Flow', 'Labels Reported/Calculated/Estimated/Missing'],
      [5, 'Statement of Changes in Equity', 'Pivoted equity roll-forward', 'Flags continuity & RE variances'],
      [6, 'Tax Computation', 'Pivoted Schedule 1 & tax liability', 'Add-backs, deductions, chargeable income'],
      [7, 'Wear and Tear', 'Pivoted Schedule 2 (Classes I–IV)', 'Tax allowances vs accounting depreciation'],
      [8, 'Other Expenses', 'Pivoted itemized Other Expenses', 'Aligned by expense description'],
      [9, 'Opening-Closing Balance Checks', 'Pivoted prior-closing vs opening', '30-char Excel tab limit; never assumes missing = 0'],
      [10, 'Reconciliation Checks', 'Pivoted cross-statement & return checks', 'Standardized PASS / REVIEW / FAILED / INSUFFICIENT DATA'],
      [11, 'Tax Risk Indicators', 'Preliminary analytical risk signals', 'For officer verification'],
    ];

    if (externalVariances.length > 0) {
      sheetGuide.push([
        12,
        'External Variance Analysis',
        'Sales & Claimed Expenses vs VAT, EFRIS, IFMIS & WHT',
        'Includes variance UGX, % & status',
      ]);
    }

    if (options.includeTechnicalAuditTrail) {
      const baseNum = externalVariances.length > 0 ? 13 : 12;
      sheetGuide.push(
        [baseNum, 'Taxpayer Metadata', 'Return metadata & correction log', 'Technical Audit Trail'],
        [baseNum + 1, 'Source Field Mapping', 'HTML element IDs & raw inputs', 'Technical Audit Trail']
      );
    }

    for (const g of sheetGuide) {
      const r = ws.addRow(g);
      r.eachCell((c) => {
        c.border = THIN_BORDER;
        c.alignment = { vertical: 'top', wrapText: true };
      });
    }

    finalizeSheet(ws, freezeIdx, 5);
  }

  // ==================== 2. Comparative Balance Sheet ====================
  addComparativeStatementSheet(
    wb,
    'Comparative Balance Sheet',
    'Comparative Balance Sheet',
    headerLine,
    sortedReturns,
    bsRows,
    true
  );

  // ==================== 3. Comparative Profit and Loss ====================
  addComparativeStatementSheet(
    wb,
    'Comparative Profit and Loss',
    'Comparative Profit and Loss Account',
    headerLine,
    sortedReturns,
    plRows,
    true
  );

  // ==================== 4. Statement of Cash Flows ====================
  {
    const ws = wb.addWorksheet('Statement of Cash Flows');
    const headers = [
      'Section',
      'Line Item Description',
      ...sortedReturns.map((r) => formatFyColumnHeader(r)),
      'Basis / Classification',
      'Assumptions & Completeness Notes',
    ];
    styleTitleBanner(
      ws,
      'Statement of Cash Flows (Indirect Method)',
      headerLine,
      headers.length
    );
    const h = ws.addRow(headers);
    styleHeaderRow(h);
    for (let i = 0; i < sortedReturns.length; i++) {
      h.getCell(3 + i).alignment = { vertical: 'middle', horizontal: 'right', wrapText: true };
    }

    // Completeness Summary rows across financial years
    const statusSub = ws.addRow([
      'Statement Completeness',
      '',
      ...sortedReturns.map(() => ''),
      '',
      '',
    ]);
    statusSub.eachCell((c) => {
      c.fill = SUBHEADER_FILL;
      c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF1E293B' } };
      c.border = THIN_BORDER;
    });

    const stRow = ws.addRow([
      'Statement Completeness',
      'Completeness Status',
      ...cashFlows.map((cf) => (cf.completenessStatus === 'Complete' ? 'Complete' : 'Draft / Partial')),
      'Status',
      'Completeness of comparatives & cash tax',
    ]);
    stRow.eachCell((c) => {
      c.border = THIN_BORDER;
      c.alignment = { vertical: 'top', wrapText: true };
    });
    stRow.getCell(2).font = { name: 'Calibri', size: 10, bold: true };
    cashFlows.forEach((cf, idx) => {
      const cell = stRow.getCell(3 + idx);
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      applyStatusStyle(cell, cf.completenessStatus);
    });

    const warnRow = ws.addRow([
      'Statement Completeness',
      'Key Warnings',
      ...cashFlows.map((cf) =>
        cf.warnings.length > 0 ? cf.warnings.join(' | ') : 'Reconciled'
      ),
      'Audit Flag',
      'Missing comparatives or unconfirmed cash outflows',
    ]);
    warnRow.eachCell((c) => {
      c.border = THIN_BORDER;
      c.alignment = { vertical: 'top', wrapText: true };
      c.font = { name: 'Calibri', size: 9, color: { argb: 'FF475569' } };
    });
    warnRow.getCell(2).font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F172A' } };

    const pivotedRows = buildPivotedCashFlowRows(cashFlows);
    let currentSection = '';

    for (const pRow of pivotedRows) {
      if (pRow.section !== currentSection) {
        currentSection = pRow.section;
        const secRow = ws.addRow([
          currentSection,
          '',
          ...sortedReturns.map(() => ''),
          '',
          '',
        ]);
        secRow.eachCell((c) => {
          c.fill = SUBHEADER_FILL;
          c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF1E293B' } };
          c.border = THIN_BORDER;
        });
      }

      const r = ws.addRow([
        pRow.section,
        pRow.label,
        ...sortedReturns.map(() => null),
        pRow.basisSummary,
        pRow.notesSummary,
      ]);
      r.eachCell((c) => {
        c.border = THIN_BORDER;
        c.alignment = { vertical: 'top', wrapText: true };
        if (pRow.isSubtotal) c.fill = TOTAL_FILL;
      });
      r.getCell(1).font = { name: 'Calibri', size: 10, color: { argb: 'FF475569' } };
      r.getCell(2).font = {
        name: 'Calibri',
        size: 10,
        bold: pRow.isSubtotal,
        color: { argb: 'FF0F172A' },
      };

      sortedReturns.forEach((ret, idx) => {
        const line = pRow.cellsByReturnId[ret.id];
        const cell = r.getCell(3 + idx);
        if (pRow.isSubtotal && line && line.amount !== null) cell.fill = TOTAL_FILL;
        if (!line) {
          setNumericOrStatusCell(cell, null, 'N/A', pRow.isSubtotal);
        } else {
          setNumericOrStatusCell(cell, line.amount, line.basis, pRow.isSubtotal);
        }
      });
    }

    finalizeSheet(ws, h.number, headers.length);
  }

  // ==================== 5. Statement of Changes in Equity ====================
  {
    const ws = wb.addWorksheet('Statement of Changes in Equity');
    const headers = [
      'Equity Component',
      'Line Item Description',
      ...sortedReturns.map((r) => formatFyColumnHeader(r)),
      'Audit & Continuity Notes',
    ];
    styleTitleBanner(
      ws,
      'Statement of Changes in Equity',
      headerLine,
      headers.length
    );
    const h = ws.addRow(headers);
    styleHeaderRow(h);
    for (let i = 0; i < sortedReturns.length; i++) {
      h.getCell(3 + i).alignment = { vertical: 'middle', horizontal: 'right', wrapText: true };
    }

    type EqNumericRow = {
      component: string;
      label: string;
      getter: (eq: (typeof equityChanges)[number]) => number | null;
      fallback: string;
      note: string;
      isTotal?: boolean;
    };

    const equityRowSpecs: EqNumericRow[] = [
      {
        component: 'Issued Share Capital',
        label: 'Opening Share Capital',
        getter: (e) => e.openingShareCapital,
        fallback: 'Not Disclosed',
        note: 'Prior BS closing (undisclosed in standalone period)',
      },
      {
        component: 'Issued Share Capital',
        label: 'Issue of Share Capital / Capital Introduced',
        getter: (e) => e.shareCapitalIntroduced,
        fallback: 'N/A',
        note: 'Share capital delta vs prior BS',
      },
      {
        component: 'Issued Share Capital',
        label: 'Calculated Closing Share Capital',
        getter: (e) => e.closingShareCapitalCalculated,
        fallback: 'N/A',
        note: 'Opening + Capital Introduced',
        isTotal: true,
      },
      {
        component: 'Issued Share Capital',
        label: 'Reported Closing Share Capital (Balance Sheet)',
        getter: (e) => e.closingShareCapitalReported,
        fallback: 'Missing',
        note: 'Section E Balance Sheet',
        isTotal: true,
      },
      {
        component: 'Other Reserves',
        label: 'Opening Other Reserves',
        getter: (e) => e.openingOtherReserves,
        fallback: 'Not Disclosed',
        note: 'Prior BS non-RE reserves',
      },
      {
        component: 'Other Reserves',
        label: 'Other Reserve Movements',
        getter: (e) => e.otherReservesMovements,
        fallback: 'N/A',
        note: 'Net reserve movement',
      },
      {
        component: 'Other Reserves',
        label: 'Calculated Closing Other Reserves',
        getter: (e) => e.closingOtherReservesCalculated,
        fallback: 'N/A',
        note: 'Opening + Movements',
        isTotal: true,
      },
      {
        component: 'Other Reserves',
        label: 'Reported Closing Other Reserves (Balance Sheet)',
        getter: (e) => e.closingOtherReservesReported,
        fallback: 'Missing',
        note: 'Section E Balance Sheet',
        isTotal: true,
      },
      {
        component: 'Retained Earnings',
        label: 'Opening Retained Earnings (P&L Profit Brought Forward)',
        getter: (e) => e.openingRetainedEarnings,
        fallback: 'Not Disclosed',
        note: 'Section F Profit/(Loss) B/F',
      },
      {
        component: 'Retained Earnings',
        label: 'Profit / (Loss) After Tax for the Year',
        getter: (e) => e.profitForYear,
        fallback: 'Missing',
        note: 'Section F Profit After Tax',
      },
      {
        component: 'Retained Earnings',
        label: 'Dividends Declared / Proposed',
        getter: (e) => (e.dividendsDeclared !== null ? -e.dividendsDeclared : null),
        fallback: 'N/A',
        note: 'Section F Proposed Dividends',
      },
      {
        component: 'Retained Earnings',
        label: 'Prior Period Adjustments',
        getter: (e) => e.priorPeriodAdjustments,
        fallback: 'Not Disclosed',
        note: 'Not separately disclosed in return',
      },
      {
        component: 'Retained Earnings',
        label: 'Calculated Closing Retained Earnings',
        getter: (e) => e.closingRetainedEarningsCalculated,
        fallback: 'N/A',
        note: 'Opening + PAT - Dividends',
        isTotal: true,
      },
      {
        component: 'Retained Earnings',
        label: 'Reported Closing Retained Earnings (Balance Sheet)',
        getter: (e) => e.closingRetainedEarningsReported,
        fallback: 'Missing',
        note: 'Section E Balance Sheet',
        isTotal: true,
      },
      {
        component: 'Retained Earnings',
        label: 'Retained Earnings Variance (Reported - Calculated)',
        getter: (e) => e.retainedEarningsVariance,
        fallback: 'N/A',
        note: 'Unexplained equity / rounding diff',
        isTotal: true,
      },
      {
        component: 'Retained Earnings',
        label: 'Continuity Variance vs Prior Closing Retained Earnings',
        getter: (e) => e.continuityVarianceFromPriorClosing,
        fallback: 'N/A',
        note: 'Current Opening RE - Prior Closing RE',
      },
      {
        component: "Total Shareholders' Equity",
        label: 'Opening Total Equity',
        getter: (e) => e.openingTotalEquity,
        fallback: 'Not Disclosed',
        note: 'Sum of opening equity components',
      },
      {
        component: "Total Shareholders' Equity",
        label: 'Calculated Closing Total Equity',
        getter: (e) => e.closingTotalEquityCalculated,
        fallback: 'N/A',
        note: 'Sum of calculated closing equity',
        isTotal: true,
      },
      {
        component: "Total Shareholders' Equity",
        label: 'Reported Total Shareholders’ Equity (Balance Sheet)',
        getter: (e) => e.closingTotalEquityReported,
        fallback: 'Missing',
        note: 'Section E Total Shareholders’ Funds',
        isTotal: true,
      },
      {
        component: "Total Shareholders' Equity",
        label: 'Unexplained Total Equity Variance (Reported - Calculated)',
        getter: (e) => e.totalEquityVariance,
        fallback: 'N/A',
        note: 'Reported - Calculated Total Equity',
        isTotal: true,
      },
    ];

    let curComp = '';
    for (const spec of equityRowSpecs) {
      if (spec.component !== curComp) {
        curComp = spec.component;
        const subRow = ws.addRow([curComp, '', ...sortedReturns.map(() => ''), '']);
        subRow.eachCell((c) => {
          c.fill = SUBHEADER_FILL;
          c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF1E293B' } };
          c.border = THIN_BORDER;
        });
      }

      const r = ws.addRow([
        spec.component,
        spec.label,
        ...sortedReturns.map(() => null),
        spec.note,
      ]);
      r.eachCell((c) => {
        c.border = THIN_BORDER;
        c.alignment = { vertical: 'top', wrapText: true };
        if (spec.isTotal) c.fill = TOTAL_FILL;
      });
      r.getCell(1).font = { name: 'Calibri', size: 10, color: { argb: 'FF475569' } };
      r.getCell(2).font = {
        name: 'Calibri',
        size: 10,
        bold: Boolean(spec.isTotal),
        color: { argb: 'FF0F172A' },
      };

      equityChanges.forEach((eq, idx) => {
        const val = spec.getter(eq);
        const cell = r.getCell(3 + idx);
        if (spec.isTotal && val !== null) cell.fill = TOTAL_FILL;
        setNumericOrStatusCell(cell, val, spec.fallback, Boolean(spec.isTotal));
      });
    }

    // Validation & Audit Summary group
    const valSub = ws.addRow([
      'Validation & Continuity Status',
      '',
      ...sortedReturns.map(() => ''),
      '',
    ]);
    valSub.eachCell((c) => {
      c.fill = SUBHEADER_FILL;
      c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF1E293B' } };
      c.border = THIN_BORDER;
    });

    const valRow = ws.addRow([
      'Validation & Continuity Status',
      'Reconciliation Status',
      ...equityChanges.map((e) => e.validationStatus),
      'Passed / Failed / Requires Review',
    ]);
    valRow.eachCell((c) => {
      c.border = THIN_BORDER;
      c.alignment = { vertical: 'middle', wrapText: true };
    });
    valRow.getCell(2).font = { name: 'Calibri', size: 10, bold: true };
    equityChanges.forEach((eq, idx) => {
      const cell = valRow.getCell(3 + idx);
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      applyStatusStyle(cell, eq.validationStatus);
    });

    const affRow = ws.addRow([
      'Validation & Continuity Status',
      'Affected Equity Component',
      ...equityChanges.map((e) => e.affectedComponent),
      'Component with variance or missing opening',
    ]);
    affRow.eachCell((c) => {
      c.border = THIN_BORDER;
      c.alignment = { vertical: 'top', wrapText: true };
    });
    affRow.getCell(2).font = { name: 'Calibri', size: 10, bold: true };

    const notesRow = ws.addRow([
      'Validation & Continuity Status',
      'Continuity & Variance Flags',
      ...equityChanges.map((e) => (e.notes.length > 0 ? e.notes.join(' | ') : 'None')),
      'Preserved without auto-adjustment',
    ]);
    notesRow.eachCell((c) => {
      c.border = THIN_BORDER;
      c.alignment = { vertical: 'top', wrapText: true };
      c.font = { name: 'Calibri', size: 9, color: { argb: 'FF475569' } };
    });
    notesRow.getCell(2).font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F172A' } };

    finalizeSheet(ws, h.number, headers.length);
  }

  // ==================== 6. Tax Computation ====================
  {
    const ws = wb.addWorksheet('Tax Computation');
    const headers = [
      'Category',
      'Tax Computation Line Item',
      ...sortedReturns.map((r) => formatFyColumnHeader(r)),
    ];
    styleTitleBanner(ws, 'Tax Computation Schedule & Tax Assessment Summary', headerLine, headers.length);
    const h = ws.addRow(headers);
    styleHeaderRow(h);
    for (let i = 0; i < sortedReturns.length; i++) {
      h.getCell(3 + i).alignment = { vertical: 'middle', horizontal: 'right', wrapText: true };
    }

    let currentCat = '';
    for (const r of tcRows) {
      if (r.subsection !== currentCat) {
        currentCat = r.subsection;
        const subRow = ws.addRow([currentCat, '', ...sortedReturns.map(() => '')]);
        subRow.eachCell((c) => {
          c.fill = SUBHEADER_FILL;
          c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF1E293B' } };
          c.border = THIN_BORDER;
        });
      }
      const row = ws.addRow([r.subsection, r.label, ...sortedReturns.map(() => null)]);
      [1, 2].forEach((i) => {
        row.getCell(i).border = THIN_BORDER;
        if (r.isTotal) row.getCell(i).fill = TOTAL_FILL;
      });
      row.getCell(1).font = { name: 'Calibri', size: 10, color: { argb: 'FF475569' } };
      row.getCell(2).font = { name: 'Calibri', size: 10, bold: Boolean(r.isTotal) };
      sortedReturns.forEach((ret, idx) => {
        const cd = r.valuesByReturnId[ret.id];
        const cell = row.getCell(3 + idx);
        if (r.isTotal && cd.value !== null) cell.fill = TOTAL_FILL;
        setNumericOrStatusCell(cell, cd.value, cd.status, Boolean(r.isTotal));
      });
    }

    const secCHKeys = [
      'chrgIncmTaxAsetBusiness',
      'chrgIncmTaxAsetBsnsTaxRate',
      'chrgIncmTaxAsetBsnsTaxAmnt',
      'chrgIncmTaxAsetLossTaxAmnt',
      'compuTaxLiaAggregateTaxLia',
      'compuTaxLiaTotProvTax',
      'compuTaxLiaTaxWithHeld',
      'compuTaxLiaTotTaxPaid',
      'incomeTaxPayableNewlyAdded',
      'compuTaxLiaRefund',
    ];
    const hasSecCH = secCHKeys.some((k) => sortedReturns.some((r) => Boolean(r.fields[k])));
    if (hasSecCH) {
      const chSub = ws.addRow([
        'Tax Liability & Credits (Section C & H)',
        '',
        ...sortedReturns.map(() => ''),
      ]);
      chSub.eachCell((c) => {
        c.fill = SUBHEADER_FILL;
        c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF1E293B' } };
        c.border = THIN_BORDER;
      });
    }
    for (const k of secCHKeys) {
      const sampleField = sortedReturns.map((r) => r.fields[k]).find(Boolean);
      if (!sampleField) continue;
      const isTotal =
        k === 'compuTaxLiaAggregateTaxLia' || k === 'incomeTaxPayableNewlyAdded';
      const row = ws.addRow([
        sampleField.subsection,
        sampleField.label,
        ...sortedReturns.map(() => null),
      ]);
      [1, 2].forEach((i) => {
        row.getCell(i).border = THIN_BORDER;
        if (isTotal) row.getCell(i).fill = TOTAL_FILL;
      });
      row.getCell(1).font = { name: 'Calibri', size: 10, color: { argb: 'FF475569' } };
      row.getCell(2).font = { name: 'Calibri', size: 10, bold: isTotal };
      sortedReturns.forEach((ret, idx) => {
        const f = ret.fields[k];
        const cell = row.getCell(3 + idx);
        const val = getEffectiveFieldValue(f);
        if (isTotal && val !== null) cell.fill = TOTAL_FILL;
        setNumericOrStatusCell(cell, val, getEffectiveFieldStatus(f), isTotal);
        if (k === 'chrgIncmTaxAsetBsnsTaxRate' && val !== null) {
          cell.numFmt = PCT_NUM_FMT;
        }
      });
    }

    // Include Schedule 1A & 1B dynamic adjustments aligned by description if present
    const addDynamicTaxGroup = (
      groupLabel: string,
      selector: (r: ParsedReturn) => ParsedReturn['nonAllowableDynamic']
    ) => {
      const descMap = new Map<string, string>();
      for (const ret of sortedReturns) {
        for (const item of selector(ret)) {
          const norm = item.description.trim().toLowerCase().replace(/\s+/g, ' ');
          if (!descMap.has(norm)) descMap.set(norm, item.description.trim());
        }
      }
      if (descMap.size === 0) return;

      const subRow = ws.addRow([groupLabel, '', ...sortedReturns.map(() => '')]);
      subRow.eachCell((c) => {
        c.fill = SUBHEADER_FILL;
        c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF1E293B' } };
        c.border = THIN_BORDER;
      });

      for (const [norm, label] of descMap.entries()) {
        const row = ws.addRow([groupLabel, label, ...sortedReturns.map(() => null)]);
        [1, 2].forEach((i) => (row.getCell(i).border = THIN_BORDER));
        row.getCell(1).font = { name: 'Calibri', size: 10, color: { argb: 'FF475569' } };
        sortedReturns.forEach((ret, idx) => {
          const matches = selector(ret).filter(
            (d) => d.description.trim().toLowerCase().replace(/\s+/g, ' ') === norm
          );
          const cell = row.getCell(3 + idx);
          if (matches.length === 0) {
            setNumericOrStatusCell(
              cell,
              ret.sectionAvailability.taxComputation ? 0 : null,
              ret.sectionAvailability.taxComputation ? 'zero' : 'section_unavailable'
            );
          } else {
            const valid = matches.filter((m) => m.amount !== null);
            const sum =
              valid.length > 0
                ? Number(valid.reduce((s, m) => s + (m.amount ?? 0), 0).toFixed(2))
                : null;
            setNumericOrStatusCell(cell, sum, sum === null ? 'blank' : 'reported');
          }
        });
      }
    };

    addDynamicTaxGroup('Schedule 1A: Other Non-Allowable Expenses', (r) => r.nonAllowableDynamic);
    addDynamicTaxGroup('Schedule 1B: Other Allowable Deductions', (r) => r.allowableDynamic);

    finalizeSheet(ws, h.number, headers.length);
  }

  // ==================== 7. Wear and Tear ====================
  {
    const ws = wb.addWorksheet('Wear and Tear');
    const headers = [
      'Schedule Section / Asset Class',
      'Line Item Description',
      ...sortedReturns.map((r) => formatFyColumnHeader(r)),
    ];
    styleTitleBanner(
      ws,
      'Wear and Tear & Capital Allowances Schedule (Schedule 2)',
      headerLine,
      headers.length
    );
    const h = ws.addRow(headers);
    styleHeaderRow(h);
    for (let i = 0; i < sortedReturns.length; i++) {
      h.getCell(3 + i).alignment = { vertical: 'middle', horizontal: 'right', wrapText: true };
    }

    const addSectionHeader = (titleText: string) => {
      const subRow = ws.addRow([titleText, '', ...sortedReturns.map(() => '')]);
      subRow.eachCell((c) => {
        c.fill = SUBHEADER_FILL;
        c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF1E293B' } };
        c.border = THIN_BORDER;
      });
    };

    // Group 1: Depreciation vs Tax Capital Allowance Comparison
    addSectionHeader('Depreciation vs Tax Capital Allowances Comparison');
    const compSpecs: Array<{
      label: string;
      isTotal?: boolean;
      getter: (ret: ParsedReturn) => { value: number | null; status: FieldStatus };
    }> = [
      {
        label: 'Accounting Depreciation (P&L / Schedule 1)',
        getter: (ret) => {
          const fld = ret.fields['addDepreciation'] ?? ret.fields['prftLossDepreciation'];
          return { value: getEffectiveFieldValue(fld), status: getEffectiveFieldStatus(fld) };
        },
      },
      {
        label: 'Tax Capital Allowances Claimed (Schedule 2)',
        getter: (ret) => {
          const fld = ret.fields['totalAllowance'] ?? ret.fields['capitalDeduct'];
          return { value: getEffectiveFieldValue(fld), status: getEffectiveFieldStatus(fld) };
        },
      },
      {
        label: 'Timing / Rate Difference (Accounting Depr - Tax Capital Allowances)',
        isTotal: true,
        getter: (ret) => {
          const acc = getEffectiveFieldValue(
            ret.fields['addDepreciation'] ?? ret.fields['prftLossDepreciation']
          );
          const cap = getEffectiveFieldValue(
            ret.fields['totalAllowance'] ?? ret.fields['capitalDeduct']
          );
          if (acc === null || cap === null) {
            return { value: null, status: 'not_extracted' };
          }
          return { value: Number((acc - cap).toFixed(2)), status: 'reported' };
        },
      },
    ];

    for (const cs of compSpecs) {
      const r = ws.addRow([
        'Depreciation vs Capital Allowance Comparison',
        cs.label,
        ...sortedReturns.map(() => null),
      ]);
      [1, 2].forEach((i) => {
        r.getCell(i).border = THIN_BORDER;
        if (cs.isTotal) r.getCell(i).fill = TOTAL_FILL;
      });
      r.getCell(1).font = { name: 'Calibri', size: 10, color: { argb: 'FF475569' } };
      r.getCell(2).font = { name: 'Calibri', size: 10, bold: Boolean(cs.isTotal) };
      sortedReturns.forEach((ret, idx) => {
        const res = cs.getter(ret);
        const cell = r.getCell(3 + idx);
        if (cs.isTotal && res.value !== null) cell.fill = TOTAL_FILL;
        setNumericOrStatusCell(cell, res.value, res.status, Boolean(cs.isTotal));
      });
    }

    // Group 2: Part 3 Asset Classes (I-IV + Total)
    const classOrder: Array<{
      classKey: '40' | '35' | '30' | '20' | 'Total';
      defaultTitle: string;
    }> = [
      { classKey: '40', defaultTitle: 'Part 3: Class I — Computers & Data Handling (40%)' },
      { classKey: '35', defaultTitle: 'Part 3: Class II — Automobiles, Buses & Heavy Equipment (35%)' },
      { classKey: '30', defaultTitle: 'Part 3: Class III — Other Motor Vehicles & Machinery (30%)' },
      { classKey: '20', defaultTitle: 'Part 3: Class IV — Furniture, Fixtures & Other Assets (20%)' },
      { classKey: 'Total', defaultTitle: 'Part 3: Total Wear & Tear Schedule (Classes I–IV)' },
    ];

    const metricSpecs: Array<{
      label: string;
      isTotal?: boolean;
      pick: (cls: ParsedReturn['wearAndTearClasses'][number]) => ParsedReturn['wearAndTearClasses'][number]['openingWdv'];
    }> = [
      { label: 'Opening Written-Down Value (WDV)', pick: (c) => c.openingWdv },
      { label: 'Additions During the Year', pick: (c) => c.additions },
      { label: 'Disposals During the Year', pick: (c) => c.disposals },
      { label: 'Net Amount', pick: (c) => c.netAmount },
      { label: 'Wear & Tear Allowance', pick: (c) => c.wearAndTearAllowance, isTotal: true },
      { label: 'Closing Written-Down Value (WDV)', pick: (c) => c.closingWdv, isTotal: true },
    ];

    for (const cOrd of classOrder) {
      const sampleCls = sortedReturns
        .flatMap((ret) => ret.wearAndTearClasses)
        .find((c) => c.classKey === cOrd.classKey);
      const sectionTitle = sampleCls
        ? `Part 3: ${sampleCls.className}${sampleCls.rateLabel ? ` (${sampleCls.rateLabel})` : ''}`
        : cOrd.defaultTitle;

      addSectionHeader(sectionTitle);

      const isTotalClass = cOrd.classKey === 'Total';
      for (const mSpec of metricSpecs) {
        const rowIsBold = isTotalClass || Boolean(mSpec.isTotal);
        const r = ws.addRow([sectionTitle, mSpec.label, ...sortedReturns.map(() => null)]);
        [1, 2].forEach((i) => {
          r.getCell(i).border = THIN_BORDER;
          if (rowIsBold) r.getCell(i).fill = TOTAL_FILL;
        });
        r.getCell(1).font = { name: 'Calibri', size: 10, color: { argb: 'FF475569' } };
        r.getCell(2).font = { name: 'Calibri', size: 10, bold: rowIsBold };

        sortedReturns.forEach((ret, idx) => {
          const cell = r.getCell(3 + idx);
          if (!ret.sectionAvailability.wearAndTear || ret.wearAndTearClasses.length === 0) {
            setNumericOrStatusCell(cell, null, 'section_unavailable', rowIsBold);
            return;
          }
          const cls = ret.wearAndTearClasses.find((c) => c.classKey === cOrd.classKey);
          if (!cls) {
            setNumericOrStatusCell(cell, null, 'not_extracted', rowIsBold);
            return;
          }
          const fld = mSpec.pick(cls);
          const val = getEffectiveFieldValue(fld);
          const st = getEffectiveFieldStatus(fld);
          if (rowIsBold && val !== null) cell.fill = TOTAL_FILL;
          setNumericOrStatusCell(cell, val, st, rowIsBold);
        });
      }
    }

    // Group 3: Schedule 2 Capital Allowance Summary (Parts 1-6 Totals)
    addSectionHeader('Schedule 2 Capital Allowance Summary (Parts 1–6 Totals)');
    const summaryKeys = [
      'initialAllowPlantMachine',
      'depreciationAllowance',
      'initialAllowIndstryBuild',
      'indusBuildDed',
      'startUpCostMain',
      'intangibleAssets',
      'dedcOnAcquisition',
      'totalAllowance',
    ];
    for (const k of summaryKeys) {
      const sampleFld = sortedReturns.map((r) => r.fields[k]).find(Boolean);
      if (!sampleFld) continue;
      const isTot = k === 'totalAllowance';
      const r = ws.addRow([
        'Schedule 2 Summary',
        sampleFld.label,
        ...sortedReturns.map(() => null),
      ]);
      [1, 2].forEach((i) => {
        r.getCell(i).border = THIN_BORDER;
        if (isTot) r.getCell(i).fill = TOTAL_FILL;
      });
      r.getCell(1).font = { name: 'Calibri', size: 10, color: { argb: 'FF475569' } };
      r.getCell(2).font = { name: 'Calibri', size: 10, bold: isTot };
      sortedReturns.forEach((ret, idx) => {
        const fld = ret.fields[k];
        const cell = r.getCell(3 + idx);
        const val = getEffectiveFieldValue(fld);
        if (isTot && val !== null) cell.fill = TOTAL_FILL;
        setNumericOrStatusCell(cell, val, getEffectiveFieldStatus(fld), isTot);
      });
    }

    finalizeSheet(ws, h.number, headers.length);
  }

  // ==================== 10. Other Expenses ====================
  if (oeRows.length > 0) {
    addComparativeStatementSheet(
      wb,
      'Other Expenses',
      'Itemized Other Expenses Comparison',
      headerLine,
      sortedReturns,
      oeRows
    );
  } else {
    const ws = wb.addWorksheet('Other Expenses');
    styleTitleBanner(ws, 'Itemized Other Expenses Comparison', headerLine, 3);
    const h = ws.addRow(['Description', 'Financial Year', 'Amount (UGX)']);
    styleHeaderRow(h);
    ws.addRow(['No itemized Other Expenses rows extracted in uploaded returns.', '', '']);
    finalizeSheet(ws, h.number, 3);
  }

  // ==================== 9. Opening and Closing Balance Checks (Pivoted) ====================
  // Excel tab names are capped at 31 chars ("Opening-Closing Balance Checks" = 30 chars)
  {
    const ws = wb.addWorksheet('Opening-Closing Balance Checks');
    const pivotedOcRows = buildPivotedOpeningClosingRows(sortedReturns, openingClosingChecks);
    const headers = [
      'Balance Category / Item',
      'Continuity Check Basis',
      ...sortedReturns.map((r) => formatFyLabel(r)),
      'Latest Difference (UGX)',
      'Latest Status',
      'Officer Note / Adjustment',
    ];
    styleTitleBanner(
      ws,
      'Opening and Closing Balance Checks (Accounting Continuity)',
      headerLine,
      headers.length
    );
    const h = ws.addRow(headers);
    styleHeaderRow(h);
    h.getCell(3 + sortedReturns.length).alignment = {
      vertical: 'middle',
      horizontal: 'right',
      wrapText: true,
    };

    if (pivotedOcRows.length === 0) {
      const r = ws.addRow([
        'Continuity Check',
        'Requires 2+ consecutive financial years with disclosed opening balances',
        ...sortedReturns.map(() => 'INSUFFICIENT DATA'),
        null,
        'INSUFFICIENT DATA',
        '',
      ]);
      r.eachCell((c) => (c.border = THIN_BORDER));
    } else {
      for (const rowItem of pivotedOcRows) {
        const noteText = [rowItem.explanationAdjustment, rowItem.reviewComments]
          .filter(Boolean)
          .join(' | ');
        const r = ws.addRow([
          rowItem.accountItem,
          rowItem.checkDescription,
          ...sortedReturns.map((ret) => rowItem.cellsByReturnId[ret.id]?.displayText || 'N/A'),
          rowItem.latestDifference,
          rowItem.latestStatus,
          noteText,
        ]);
        r.eachCell((c) => {
          c.border = THIN_BORDER;
          c.alignment = { vertical: 'top', wrapText: true };
        });
        r.getCell(1).font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F172A' } };
        r.getCell(2).font = { name: 'Calibri', size: 9, color: { argb: 'FF475569' } };

        sortedReturns.forEach((ret, idx) => {
          const cellData = rowItem.cellsByReturnId[ret.id];
          if (cellData) {
            applyStatusStyle(r.getCell(3 + idx), cellData.status);
          }
        });

        const diffCell = r.getCell(3 + sortedReturns.length);
        setNumericOrStatusCell(diffCell, rowItem.latestDifference, 'N/A', true);
        const statusCell = r.getCell(4 + sortedReturns.length);
        statusCell.alignment = { vertical: 'middle', horizontal: 'center' };
        applyStatusStyle(statusCell, rowItem.latestStatus);
      }
    }

    finalizeSheet(ws, h.number, headers.length);
  }

  // ==================== 10. Reconciliation Checks (Pivoted) ====================
  {
    const ws = wb.addWorksheet('Reconciliation Checks');
    const pivotedReconRows = buildPivotedReconciliationRows(sortedReturns, reconChecks, cashFlows);
    const headers = [
      'Category',
      'Reconciliation Check',
      'Formula / Basis',
      ...sortedReturns.map((r) => formatFyLabel(r)),
    ];
    styleTitleBanner(ws, 'Reconciliation & Data-Quality Checks', headerLine, headers.length);
    const h = ws.addRow(headers);
    styleHeaderRow(h);

    for (const pRow of pivotedReconRows) {
      const r = ws.addRow([
        pRow.category,
        pRow.checkName,
        pRow.expectedFormula,
        ...sortedReturns.map((ret) => pRow.cellsByReturnId[ret.id]?.displayText || 'NOT APPLICABLE'),
      ]);
      r.eachCell((c) => {
        c.border = THIN_BORDER;
        c.alignment = { vertical: 'top', wrapText: true };
      });
      r.getCell(1).font = { name: 'Calibri', size: 10, color: { argb: 'FF475569' } };
      r.getCell(2).font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F172A' } };
      r.getCell(3).font = { name: 'Calibri', size: 9, color: { argb: 'FF475569' } };

      sortedReturns.forEach((ret, idx) => {
        const cellData = pRow.cellsByReturnId[ret.id];
        if (cellData) {
          applyStatusStyle(r.getCell(4 + idx), cellData.status);
        }
      });
    }
    finalizeSheet(ws, h.number, headers.length);
  }

  // ==================== 13. Tax Risk Indicators ====================
  {
    const ws = wb.addWorksheet('Tax Risk Indicators');
    const headers = [
      'Severity',
      'Category',
      'Risk Indicator',
      'Item',
      'Years Compared',
      'Amount Movement (UGX)',
      'Movement (%)',
      'Reason / Preliminary Rationale',
      'Supporting Figures',
      'Suggested Verification Step',
      'Reviewed',
      'Officer Comment',
      'Action Taken',
    ];
    styleTitleBanner(
      ws,
      'Preliminary Tax Compliance Risk Indicators',
      headerLine,
      headers.length
    );
    const h = ws.addRow(headers);
    styleHeaderRow(h);

    for (const rk of risks) {
      const rev: RiskReviewState | undefined = workspace.riskReviews[rk.id];
      const itemLabel = options.includeTechnicalAuditTrail ? rk.item : sanitizeTechnicalText(rk.item);
      const supportText = options.includeTechnicalAuditTrail
        ? rk.supportingFigures
        : sanitizeTechnicalText(rk.supportingFigures);

      const r = ws.addRow([
        rk.severity,
        rk.category,
        rk.title,
        itemLabel,
        rk.yearsCompared,
        rk.amountMovement,
        rk.percentMovement,
        rk.reason,
        supportText,
        rk.suggestedVerification,
        rev?.reviewed ? 'Yes' : 'No',
        rev?.comment || '',
        rev?.actionTaken || '',
      ]);
      r.eachCell((c) => {
        c.border = THIN_BORDER;
        c.alignment = { vertical: 'top', wrapText: true };
      });
      if (rk.amountMovement !== null) {
        r.getCell(6).numFmt = UGX_NUM_FMT;
        r.getCell(6).alignment = { horizontal: 'right', vertical: 'top' };
      } else {
        r.getCell(6).value = 'N/A';
      }
      if (rk.percentMovement !== null) {
        r.getCell(7).numFmt = PCT_NUM_FMT;
        r.getCell(7).alignment = { horizontal: 'right', vertical: 'top' };
      } else {
        r.getCell(7).value = 'N/A';
      }
    }
    finalizeSheet(ws, h.number, headers.length);
  }

  // ==================== OPTIONAL EXTERNAL VARIANCE ANALYSIS SHEET ====================
  if (externalVariances.length > 0) {
    const ws = wb.addWorksheet('External Variance Analysis');
    const headers = [
      'Financial Year',
      'Verification Domain',
      'External Source',
      'Return Baseline',
      'Return Amount (UGX)',
      'External Total (UGX)',
      'Variance (UGX)',
      'Variance (%)',
      'Status',
      'Audit Finding',
    ];
    styleTitleBanner(
      ws,
      'P&L, Balance Sheet & Tax Credits vs VAT, EFRIS, IFMIS & WHT',
      headerLine,
      headers.length
    );
    const h = ws.addRow(headers);
    styleHeaderRow(h);
    [5, 6, 7, 8].forEach((cIdx) => {
      h.getCell(cIdx).alignment = { vertical: 'middle', horizontal: 'right', wrapText: true };
    });

    for (const yr of externalVariances) {
      for (const item of [...yr.salesRows, ...yr.expenseRows, ...yr.balanceSheetAndTaxRows]) {
        const r = ws.addRow([
          yr.financialYear,
          item.domain,
          item.sourceLabel,
          item.returnBaselineLabel,
          item.returnAmount,
          item.externalAmount,
          item.varianceAmount,
          item.variancePct,
          item.status,
          item.finding,
        ]);
        r.eachCell((c) => {
          c.border = THIN_BORDER;
          c.alignment = { vertical: 'top', wrapText: true };
        });
        r.getCell(1).font = { name: 'Calibri', size: 10, bold: true };
        r.getCell(3).font = { name: 'Calibri', size: 10, bold: true };
        setNumericOrStatusCell(r.getCell(5), item.returnAmount, 'N/A', false);
        setNumericOrStatusCell(r.getCell(6), item.externalAmount, 'N/A', false);
        setNumericOrStatusCell(r.getCell(7), item.varianceAmount, 'N/A', true);
        if (item.variancePct !== null) {
          r.getCell(8).value = item.variancePct;
          r.getCell(8).numFmt = PCT_NUM_FMT;
          r.getCell(8).alignment = { horizontal: 'right', vertical: 'top' };
        } else {
          r.getCell(8).value = 'N/A';
          r.getCell(8).alignment = { horizontal: 'right', vertical: 'top' };
        }
        applyStatusStyle(r.getCell(9), item.status);
      }
    }
    finalizeSheet(ws, h.number, headers.length);
  }

  // ==================== OPTIONAL TECHNICAL AUDIT TRAIL SHEETS ====================
  if (options.includeTechnicalAuditTrail) {
    // 14. Taxpayer Metadata
    {
      const ws = wb.addWorksheet('Taxpayer Metadata');
      const headers = [
        'Return ID',
        'Financial Year',
        'Legal Name of Taxpayer',
        'TIN',
        'Trade Name',
        'Entity Type',
        'Form Title',
        'Return Type',
        'Period From',
        'Period To',
        'Receipt No',
        'Receipt Date',
        'URA Ref ID',
        'URA Taxpayer ID',
        'Source File',
        'Manual Correction Applied',
        'Correction Reason',
      ];
      styleTitleBanner(
        ws,
        'Technical Audit Trail — Taxpayer Identity & Return Metadata',
        headerLine,
        headers.length
      );
      const h = ws.addRow(headers);
      styleHeaderRow(h);

      for (const ret of sortedReturns) {
        const m = ret.metadata;
        const r = ws.addRow([
          ret.id,
          m.financialYear,
          m.taxpayerName,
          m.tin,
          m.tradeName || 'Not specified',
          m.entityType,
          m.returnFormTitle,
          m.returnType,
          m.periodFrom,
          m.periodTo,
          m.receiptNo || 'Not specified',
          m.receiptDate || 'Not specified',
          m.refId || 'Not specified',
          m.taxPayerId || 'Not specified',
          ret.fileName,
          m.manuallyCorrected ? 'Yes' : 'No',
          m.correctionReason || '',
        ]);
        r.eachCell((c) => {
          c.border = THIN_BORDER;
          c.alignment = { vertical: 'middle', wrapText: true };
        });
      }
      finalizeSheet(ws, h.number, headers.length);
    }

    // 15. Source Field Mapping
    {
      const ws = wb.addWorksheet('Source Field Mapping');
      const headers = [
        'Financial Year',
        'Section',
        'Subsection',
        'Standard Field Key',
        'Original Description',
        'HTML Element ID',
        'HTML Input Name',
        'Raw Reported String',
        'Parsed Numeric Value',
        'Extraction Status',
        'Source HTML File',
      ];
      styleTitleBanner(
        ws,
        'Technical Audit Trail — Source Field Mapping Log',
        headerLine,
        headers.length
      );
      const h = ws.addRow(headers);
      styleHeaderRow(h);

      for (const ret of sortedReturns) {
        for (const sm of ret.sourceMapping) {
          const r = ws.addRow([
            ret.metadata.financialYear,
            sm.section,
            sm.subsection,
            sm.standardKey,
            sm.description,
            sm.sourceId,
            sm.sourceName,
            sm.rawValue,
            sm.numericValue,
            sm.status,
            sm.sourceFile,
          ]);
          r.eachCell((c) => (c.border = THIN_BORDER));
          const valCell = r.getCell(9);
          if (typeof sm.numericValue === 'number') {
            valCell.numFmt = UGX_NUM_FMT;
            valCell.alignment = { horizontal: 'right' };
          } else {
            valCell.value = formatStatusFallback(sm.status);
            valCell.fill = MISSING_FILL;
          }
        }
      }
      finalizeSheet(ws, h.number, headers.length);
    }
  }

  const buffer = await wb.xlsx.writeBuffer();
  return new Uint8Array(buffer as ArrayBuffer);
}

export async function downloadExcelWorkbook(
  workspace: TaxpayerWorkspace,
  options: ExcelExportOptions = DEFAULT_EXPORT_OPTIONS
): Promise<string> {
  const bytes = await buildExcelWorkbookBuffer(workspace, options);
  const safeName = workspace.name.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '');
  const suffix = options.includeTechnicalAuditTrail ? '_With_Audit_Trail' : '';
  const fileName = `URA_Financial_Analysis_${safeName || 'Taxpayer'}${suffix}.xlsx`;
  const blob = new Blob([bytes.buffer as ArrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return fileName;
}
