import type {
  CashFlowLineItem,
  CashFlowStatement,
  ChangesInEquityYear,
  OpeningClosingCheck,
  OpeningClosingNoteState,
  ParsedReturn,
  ManualStatementEntry,
  ReconciliationCheck,
  ReportValidationSummaryItem,
  TaxpayerExaminationProfile,
} from '../types/ura';
import {
  formatSignedUgx,
  formatUgx,
  getEffectiveFieldStatus,
  getEffectiveFieldValue,
} from './comparativeEngine';

const TOLERANCE_EXACT = 0.01;

function isConsecutiveFinancialYear(previousYear: string, currentYear: string): boolean {
  const getStartYear = (label: string): number | null => {
    const match = label.trim().match(/^(20\d{2})(?:\s*\/\s*(?:\d{2}|20\d{2}))?$/);
    return match ? Number(match[1]) : null;
  };
  const previousStart = getStartYear(previousYear);
  const currentStart = getStartYear(currentYear);
  return previousStart !== null && currentStart !== null && currentStart === previousStart + 1;
}

export type StandardCheckStatus = 'PASS' | 'REVIEW' | 'FAILED' | 'INSUFFICIENT DATA' | 'NOT APPLICABLE';

export interface PivotedOpeningClosingCell {
  returnId: string;
  financialYear: string;
  previousFinancialYear: string | null;
  previousClosingBalance: number | null;
  currentOpeningBalance: number | null;
  difference: number | null;
  status: StandardCheckStatus;
  displayText: string;
  checkId?: string;
}

export interface PivotedOpeningClosingRow {
  canonicalKey: string;
  accountItem: string;
  checkDescription: string;
  cellsByReturnId: Record<string, PivotedOpeningClosingCell>;
  latestCheckId: string | null;
  latestDifference: number | null;
  latestStatus: StandardCheckStatus;
  explanationAdjustment: string;
  reviewComments: string;
}

export function buildOpeningClosingChecks(
  sortedReturns: ParsedReturn[],
  continuityNotes: Record<string, OpeningClosingNoteState> = {}
): OpeningClosingCheck[] {
  const checks: OpeningClosingCheck[] = [];
  if (sortedReturns.length < 2) return checks;

  const pushCheck = (
    id: string,
    canonicalKey: string,
    financialYear: string,
    previousFinancialYear: string,
    accountItem: string,
    previousClosingBalance: number | null,
    currentOpeningBalance: number | null,
    basisNote: string
  ) => {
    let status: OpeningClosingCheck['status'];
    let difference: number | null = null;

    if (currentOpeningBalance === null || previousClosingBalance === null) {
      status = 'Opening balance not available';
    } else {
      difference = Number((currentOpeningBalance - previousClosingBalance).toFixed(2));
      status =
        Math.abs(difference) <= TOLERANCE_EXACT
          ? 'Passed'
          : 'Failed – reconciliation required';
    }

    const savedNote = continuityNotes[id];
    checks.push({
      id,
      canonicalKey,
      financialYear,
      previousFinancialYear,
      accountItem,
      previousClosingBalance,
      currentOpeningBalance,
      difference,
      status,
      basisNote,
      explanationAdjustment: savedNote?.explanationAdjustment || '',
      reviewComments: savedNote?.reviewComments || '',
    });
  };

  for (let i = 1; i < sortedReturns.length; i++) {
    const prev = sortedReturns[i - 1];
    const curr = sortedReturns[i];
    const prevFy = prev.metadata.financialYear;
    const currFy = curr.metadata.financialYear;
    if (!isConsecutiveFinancialYear(prevFy, currFy)) continue;
    const pv = (k: string) => getEffectiveFieldValue(prev.fields[k]);
    const cv = (k: string) => getEffectiveFieldValue(curr.fields[k]);

    // 1. Inventory continuity (BS closing inventory vs next year P&L opening stock)
    pushCheck(
      `oc_inv_${prev.id}_${curr.id}`,
      'inv_bs_pl',
      currFy,
      prevFy,
      'Inventory (BS Closing → P&L Opening)',
      pv('appFundTotalInventory'),
      cv('prftLossOpenStock'),
      'Prior BS Total Inventory vs current P&L Opening Stock'
    );

    // 2. P&L Closing Stock vs next year P&L Opening Stock
    pushCheck(
      `oc_pl_inv_${prev.id}_${curr.id}`,
      'inv_pl_pl',
      currFy,
      prevFy,
      'Inventory (P&L Closing → P&L Opening)',
      pv('prftLossClsStock'),
      cv('prftLossOpenStock'),
      'Prior P&L Closing Stock vs current P&L Opening Stock'
    );

    // 3. Retained Earnings continuity (BS Retained Earnings vs P&L Profit Brought Forward)
    pushCheck(
      `oc_re_bs_${prev.id}_${curr.id}`,
      're_bs_pl',
      currFy,
      prevFy,
      'Retained Earnings (BS Closing → P&L B/F)',
      pv('scrFundProfitLoss'),
      cv('prftLossBalProfitBfwd'),
      'Prior BS Retained Earnings vs current P&L Profit/(Loss) B/F'
    );

    // 4. P&L Profit Carried Forward vs next year P&L Profit Brought Forward
    pushCheck(
      `oc_re_pl_${prev.id}_${curr.id}`,
      're_pl_pl',
      currFy,
      prevFy,
      'Retained Profit (P&L C/F → P&L B/F)',
      pv('prftLossNetBalance'),
      cv('prftLossBalProfitBfwd'),
      'Prior P&L Net Profit C/F vs current P&L Profit B/F'
    );

    // 5. Wear & Tear Part 3 Written-Down Values (Classes I-IV & Total) — only for active asset classes
    if (prev.sectionAvailability.wearAndTear || curr.sectionAvailability.wearAndTear) {
      const classMap: Array<{ key: '40' | '35' | '30' | '20' | 'Total'; label: string }> = [
        { key: '40', label: 'Wear & Tear WDV — Class I (40%)' },
        { key: '35', label: 'Wear & Tear WDV — Class II (35%)' },
        { key: '30', label: 'Wear & Tear WDV — Class III (30%)' },
        { key: '20', label: 'Wear & Tear WDV — Class IV (20%)' },
        { key: 'Total', label: 'Wear & Tear WDV — Reported Total' },
      ];
      for (const cm of classMap) {
        const prevCls = prev.wearAndTearClasses.find((c) => c.classKey === cm.key);
        const currCls = curr.wearAndTearClasses.find((c) => c.classKey === cm.key);
        const prevClose = prevCls ? getEffectiveFieldValue(prevCls.closingWdv) : null;
        const currOpen = currCls ? getEffectiveFieldValue(currCls.openingWdv) : null;
        const currClose = currCls ? getEffectiveFieldValue(currCls.closingWdv) : null;
        // Skip empty/inactive classes with zero balance in all checked positions
        const hasActivity =
          (prevClose !== null && prevClose !== 0) ||
          (currOpen !== null && currOpen !== 0) ||
          (currClose !== null && currClose !== 0);
        if (!hasActivity && cm.key !== 'Total') continue;

        pushCheck(
          `oc_wdv_${cm.key}_${prev.id}_${curr.id}`,
          `wdv_${cm.key}`,
          currFy,
          prevFy,
          cm.label,
          prevClose,
          currOpen,
          cm.key === 'Total'
            ? 'Prior Sch. 2 Closing WDV Total vs current Opening WDV Total'
            : 'Prior Sch. 2 Closing WDV vs current Opening WDV'
        );
      }
    }
  }

  return checks;
}

export function buildPivotedOpeningClosingRows(
  sortedReturns: ParsedReturn[],
  checks: OpeningClosingCheck[]
): PivotedOpeningClosingRow[] {
  if (sortedReturns.length === 0) return [];

  const getOpeningForBaseReturn = (ret: ParsedReturn, canonicalKey: string): number | null => {
    if (canonicalKey === 'inv_bs_pl' || canonicalKey === 'inv_pl_pl') {
      return getEffectiveFieldValue(ret.fields['prftLossOpenStock']);
    }
    if (canonicalKey === 're_bs_pl' || canonicalKey === 're_pl_pl') {
      return getEffectiveFieldValue(ret.fields['prftLossBalProfitBfwd']);
    }
    if (canonicalKey.startsWith('wdv_')) {
      const classKey = canonicalKey.replace('wdv_', '');
      const cls = ret.wearAndTearClasses.find((c) => c.classKey === classKey);
      return cls ? getEffectiveFieldValue(cls.openingWdv) : null;
    }
    return null;
  };

  // Collect distinct canonical categories in order of appearance, skipping categories with no disclosed opening balance across all transitions
  const categoryOrder: Array<{ canonicalKey: string; accountItem: string; checkDescription: string }> = [];
  const seen = new Set<string>();
  for (const chk of checks) {
    const cKey = chk.canonicalKey || chk.accountItem;
    if (!seen.has(cKey)) {
      seen.add(cKey);
      categoryOrder.push({
        canonicalKey: cKey,
        accountItem: chk.accountItem,
        checkDescription: chk.basisNote,
      });
    }
  }

  const mapStatus = (s: OpeningClosingCheck['status']): StandardCheckStatus => {
    if (s === 'Passed') return 'PASS';
    if (s === 'Failed – reconciliation required') return 'FAILED';
    return 'INSUFFICIENT DATA';
  };

  const rows: PivotedOpeningClosingRow[] = [];

  for (const cat of categoryOrder) {
    const matchingChecks = checks.filter((c) => (c.canonicalKey || c.accountItem) === cat.canonicalKey);
    // Avoid displaying rows where neither opening nor closing balances are available across all transitions
    const hasAnyMeaningfulData = matchingChecks.some(
      (c) => c.currentOpeningBalance !== null || (c.previousClosingBalance !== null && c.previousClosingBalance !== 0)
    );
    if (!hasAnyMeaningfulData) continue;

    const cellsByReturnId: Record<string, PivotedOpeningClosingCell> = {};

    sortedReturns.forEach((ret, idx) => {
      if (idx === 0) {
        const openVal = getOpeningForBaseReturn(ret, cat.canonicalKey);
        cellsByReturnId[ret.id] = {
          returnId: ret.id,
          financialYear: ret.metadata.financialYear,
          previousFinancialYear: null,
          previousClosingBalance: null,
          currentOpeningBalance: openVal,
          difference: null,
          status: 'NOT APPLICABLE',
          displayText:
            openVal !== null
              ? `BASELINE | Open: ${formatUgx(openVal)} | No preceding return in uploaded set`
              : 'BASELINE | No preceding return in uploaded set',
        };
      } else {
        const prevRet = sortedReturns[idx - 1];
        const chk = matchingChecks.find(
          (c) =>
            c.financialYear === ret.metadata.financialYear &&
            c.previousFinancialYear === prevRet.metadata.financialYear
        );
        if (!chk) {
          cellsByReturnId[ret.id] = {
            returnId: ret.id,
            financialYear: ret.metadata.financialYear,
            previousFinancialYear: prevRet.metadata.financialYear,
            previousClosingBalance: null,
            currentOpeningBalance: null,
            difference: null,
            status: 'NOT APPLICABLE',
            displayText: 'NOT APPLICABLE',
          };
        } else {
          const st = mapStatus(chk.status);
          const prevTxt = chk.previousClosingBalance !== null ? formatUgx(chk.previousClosingBalance) : 'N/A';
          const openTxt = chk.currentOpeningBalance !== null ? formatUgx(chk.currentOpeningBalance) : 'Blank';
          let displayText = '';
          if (st === 'PASS') {
            displayText = `PASS | Prev: ${prevTxt} | Open: ${openTxt}`;
          } else if (st === 'FAILED') {
            displayText = `FAILED (Diff: ${formatSignedUgx(chk.difference)}) | Prev: ${prevTxt} | Open: ${openTxt}`;
          } else {
            displayText = `INSUFFICIENT DATA | Prev: ${prevTxt} | Open: ${openTxt}`;
          }
          cellsByReturnId[ret.id] = {
            returnId: ret.id,
            financialYear: chk.financialYear,
            previousFinancialYear: chk.previousFinancialYear,
            previousClosingBalance: chk.previousClosingBalance,
            currentOpeningBalance: chk.currentOpeningBalance,
            difference: chk.difference,
            status: st,
            displayText,
            checkId: chk.id,
          };
        }
      }
    });

    const latestCheck = matchingChecks[matchingChecks.length - 1] ?? null;
    const latestStatus = latestCheck ? mapStatus(latestCheck.status) : 'INSUFFICIENT DATA';

    rows.push({
      canonicalKey: cat.canonicalKey,
      accountItem: cat.accountItem,
      checkDescription: cat.checkDescription,
      cellsByReturnId,
      latestCheckId: latestCheck?.id ?? null,
      latestDifference: latestCheck?.difference ?? null,
      latestStatus,
      explanationAdjustment: latestCheck?.explanationAdjustment || '',
      reviewComments: latestCheck?.reviewComments || '',
    });
  }

  return rows;
}

export function buildCashFlowStatements(
  sortedReturns: ParsedReturn[],
  manualEntries: ManualStatementEntry[] = [],
  examinationProfile?: TaxpayerExaminationProfile
): CashFlowStatement[] {
  const statements: CashFlowStatement[] = [];
  const resolveCashTaxPaid = (getValue: (key: string) => number | null) => {
    const selfAssessmentPaid = getValue('compuTaxLiaSelfAss');
    const provisionalTaxPaid = getValue('compuTaxLiaTotProvTax');
    const totalCreditsPaid = getValue('compuTaxLiaTotTaxPaid');
    const withholdingSummary = getValue('compuTaxLiaTaxWithHeld');
    const withholdingSchedule = getValue('schWthdGrossTax');
    const sectionCTaxAssessed = getValue('chrgIncmTaxAsetLossSTaxAssed');

    if (selfAssessmentPaid !== null && provisionalTaxPaid !== null) {
      const cashPaid = Number((selfAssessmentPaid + provisionalTaxPaid).toFixed(2));
      return { amount: Number((-cashPaid).toFixed(2)), basis: 'Reported' as const,
        note: 'Section H: provisional tax paid + self-assessment tax paid; WHT credits excluded.' };
    }
    if ((totalCreditsPaid === 0 || (totalCreditsPaid !== null && totalCreditsPaid > 0)) &&
      withholdingSummary === 0 && (withholdingSchedule === 0 || withholdingSchedule === null)) {
      return { amount: Number((-totalCreditsPaid).toFixed(2)), basis: 'Reported' as const,
        note: 'Section H total tax credits/paid; withholding credits confirmed nil.' };
    }
    return {
      amount: null,
      basis: 'Requires supporting information' as const,
      note: sectionCTaxAssessed !== null
        ? `Section C tax assessed: ${formatUgx(sectionCTaxAssessed)}. Assessment is not proof of cash paid; Section H payment components are incomplete.`
        : 'Section H cash-payment components are incomplete; confirm actual tax payments from receipts or the tax ledger.',
    };
  };
  const manualCashFlowEntry = (financialYear: string, itemKey: string) =>
    manualEntries.find((entry) => entry.statementType === 'Cash Flow' && entry.financialYear === financialYear && entry.itemKey === itemKey);
  const applyManualCashFlowValue = (financialYear: string, itemKey: string, fallback: number | null) => {
    const entry = manualCashFlowEntry(financialYear, itemKey);
    if (!entry) return fallback;
    return entry.status === 'confirmed_unavailable' ? null : entry.value;
  };

  for (let i = 0; i < sortedReturns.length; i++) {
    const curr = sortedReturns[i];
    const candidatePrev = i > 0 ? sortedReturns[i - 1] : null;
    const prev = candidatePrev && isConsecutiveFinancialYear(candidatePrev.metadata.financialYear, curr.metadata.financialYear)
      ? candidatePrev
      : null;
    const skippedComparativeYear = candidatePrev !== null && prev === null;
    const cv = (k: string) => getEffectiveFieldValue(curr.fields[k]);
    const pv = (k: string) => (prev ? getEffectiveFieldValue(prev.fields[k]) : null);

    const fy = curr.metadata.financialYear;
    const prevFy = prev ? prev.metadata.financialYear : null;
    const snapshotInitialYear = i === 0 && (
      examinationProfile?.returnHistory === 'snapshot_initial_year' ||
      examinationProfile?.returnHistory === 'first_return_ever'
    );
    const lines: CashFlowLineItem[] = [];
    const warnings: string[] = [];

    const pbt = cv('prftLossProfitBfrTax');
    const deprAdmin = cv('prftLossDepreciation');
    const deprFact = cv('prftLossFactDepr');
    const totalDepr =
      deprAdmin !== null && deprFact !== null
        ? Number((deprAdmin + deprFact).toFixed(2))
        : null;
    const disposalLoss = cv('prftLossAssetDisposalLoss');
    const disposalProfit = cv('prftLossDispDeprcbleProfit');
    const unrealFxLoss = cv('prftLossUnRealExchng');
    const unrealFxGain = cv('prftLossOthrUnRealizedGain');
    const nonCashAdjustmentsComplete =
      totalDepr !== null &&
      disposalLoss !== null &&
      disposalProfit !== null &&
      unrealFxLoss !== null &&
      unrealFxGain !== null;
    if (!nonCashAdjustmentsComplete) {
      warnings.push('One or more non-cash adjustment fields are missing; operating cash flow before working-capital changes is incomplete.');
    }

    lines.push({
      id: 'cf_pbt',
      section: 'Operating Activities',
      label: 'Profit / (Loss) Before Tax',
      amount: pbt,
      basis: pbt !== null ? 'Reported' : 'Not available',
      assumptionNote: 'Section F Profit & Loss',
    });

    lines.push({
      id: 'cf_depr',
      section: 'Operating Activities',
      label: 'Add: Accounting Depreciation',
      amount: totalDepr,
      basis: totalDepr !== null ? 'Reported' : 'Not available',
      assumptionNote: 'Non-cash depreciation (Admin & Factory)',
    });

    if (disposalLoss !== null && disposalProfit !== null && (disposalLoss !== 0 || disposalProfit !== 0)) {
      lines.push({
        id: 'cf_disp_gl',
        section: 'Operating Activities',
        label: 'Adjustment: (Gain) / Loss on Disposal of Assets',
        amount: Number((disposalLoss - disposalProfit).toFixed(2)),
        basis: 'Reported',
        assumptionNote: 'Non-operating disposal gain/loss',
      });
    }

    if (unrealFxLoss !== null && unrealFxGain !== null && (unrealFxLoss !== 0 || unrealFxGain !== 0)) {
      lines.push({
        id: 'cf_ufx',
        section: 'Operating Activities',
        label: 'Adjustment: Unrealized Foreign Exchange Loss / (Gain)',
        amount: Number((unrealFxLoss - unrealFxGain).toFixed(2)),
        basis: 'Reported',
        assumptionNote: 'Non-cash unrealized FX',
      });
    }

    let opBeforeWc: number | null = null;
    if (pbt !== null && nonCashAdjustmentsComplete) {
      opBeforeWc = Number(
        (
          pbt +
          totalDepr +
          disposalLoss -
          disposalProfit +
          unrealFxLoss -
          unrealFxGain
        ).toFixed(2)
      );
    }

    lines.push({
      id: 'cf_op_before_wc',
      section: 'Operating Activities',
      label: 'Operating Cash Flow Before Working Capital Changes',
      amount: opBeforeWc,
      basis: opBeforeWc !== null ? 'Calculated' : 'Not available',
      assumptionNote: 'PBT + non-cash adjustments',
      isSubtotal: true,
    });

    let wcNetChange: number | null = null;
    let netOperatingCashFlow: number | null = null;
    let netInvestingCashFlow: number | null = null;
    let netFinancingCashFlow: number | null = null;

    if (!prev) {
      if (!snapshotInitialYear) warnings.push(skippedComparativeYear
        ? `The immediately preceding financial year before ${fy} is not included; comparative working-capital movements and opening cash require supporting information.`
        : 'No preceding return is included; opening balances and comparative working-capital movements require supporting information.');
      lines.push({
        id: 'cf_wc_missing',
        section: 'Operating Activities',
        label: 'Working Capital Changes (Inventory, Debtors, Creditors)',
        amount: null,
        basis: snapshotInitialYear ? 'Not applicable' : 'Requires supporting information',
        assumptionNote: snapshotInitialYear
          ? examinationProfile?.returnHistory === 'first_return_ever'
            ? 'First year of operations as classified in the verified taxpayer profile. No preceding operating year is available for a year-on-year movement; opening balances at commencement still require evidence.'
            : 'Initial year in the examination dataset. No preceding return is in scope, so year-on-year movements are not assessed; this does not establish the taxpayer’s commencement date.'
          : skippedComparativeYear
            ? 'The immediately preceding financial year is not included in the uploaded dataset.'
            : 'No preceding Balance Sheet is included in the examination dataset.',
      });
      const firstYearTax = resolveCashTaxPaid(cv);
      const taxPaidSingle = applyManualCashFlowValue(fy, 'cf_tax_paid', firstYearTax.amount);
      lines.push({
        id: 'cf_tax_paid',
        section: 'Operating Activities',
        label: 'Income Tax Paid',
        amount: taxPaidSingle,
        basis: manualCashFlowEntry(fy, 'cf_tax_paid') ? (taxPaidSingle !== null ? 'Officer-provided' : 'Not available') : firstYearTax.basis,
        assumptionNote: manualCashFlowEntry(fy, 'cf_tax_paid')?.note || firstYearTax.note,
      });
      lines.push({
        id: 'cf_net_op_partial',
        section: 'Operating Activities',
        label: 'Net Cash from Operating Activities (Incomplete)',
        amount: null,
        basis: 'Not available',
        assumptionNote: 'Working capital changes excluded',
        isSubtotal: true,
      });

      // Investing: check Schedule 2 Part 3 additions & disposals if present
      const s2Add = cv('addDurInitAllowTotal');
      const s2Disp = cv('dispDurYearTotal');
      const hasS2Add = s2Add !== null;
      const hasS2Disp = s2Disp !== null;
      const s2AddCash = applyManualCashFlowValue(fy, 'cf_inv_ppe', hasS2Add ? Number((-s2Add!).toFixed(2)) : null);
      const s2DispCash = applyManualCashFlowValue(fy, 'cf_inv_disp', hasS2Disp ? s2Disp : null);
      lines.push({
        id: 'cf_inv_ppe',
        section: 'Investing Activities',
        label: 'Purchase of Property, Plant & Equipment (per Schedule 2 Additions)',
        amount: s2AddCash,
        basis: manualCashFlowEntry(fy, 'cf_inv_ppe') ? (s2AddCash !== null ? 'Officer-provided' : 'Not available') : hasS2Add ? (s2Add === 0 ? 'Reported' : 'Estimated') : 'Requires supporting information',
        assumptionNote: manualCashFlowEntry(fy, 'cf_inv_ppe')?.note || (hasS2Add
          ? 'Schedule 2 additions are an indicative PPE outflow only; payment and timing are not verified.'
          : 'Prior BS unavailable; Schedule 2 additions not extracted'),
      });
      if (hasS2Disp || manualCashFlowEntry(fy, 'cf_inv_disp')) {
        lines.push({
          id: 'cf_inv_disp',
          section: 'Investing Activities',
          label: 'Indicative Fixed-Asset Disposal Amount (Schedule 2; proceeds unverified)',
          amount: s2DispCash,
          basis: manualCashFlowEntry(fy, 'cf_inv_disp') ? (s2DispCash !== null ? 'Officer-provided' : 'Not available') : 'Estimated',
          assumptionNote: manualCashFlowEntry(fy, 'cf_inv_disp')?.note || 'Schedule 2 disposal amount is not evidence of cash proceeds; verify sale contracts and receipts.',
        });
      }
      if (hasS2Add && s2Add !== 0 && !manualCashFlowEntry(fy, 'cf_inv_ppe')) {
        warnings.push('Schedule 2 PPE additions are an estimated cash outflow; verify payment and timing.');
      }
      if (hasS2Disp && s2Disp !== 0 && !manualCashFlowEntry(fy, 'cf_inv_disp')) {
        warnings.push('Schedule 2 disposal amount is not verified cash proceeds; obtain sale and receipt evidence.');
      }
      netInvestingCashFlow =
        s2AddCash !== null && s2DispCash !== null
          ? Number((s2AddCash + s2DispCash).toFixed(2))
          : null;
      const firstYearInvestingEstimated =
        (hasS2Add && s2Add !== 0 && !manualCashFlowEntry(fy, 'cf_inv_ppe')) ||
        (hasS2Disp && s2Disp !== 0 && !manualCashFlowEntry(fy, 'cf_inv_disp'));
      lines.push({
        id: 'cf_net_inv',
        section: 'Investing Activities',
        label: 'Net Cash Used in Investing Activities (Estimated / Partial)',
        amount: netInvestingCashFlow,
        basis: netInvestingCashFlow !== null ? (firstYearInvestingEstimated ? 'Estimated' : 'Calculated') : 'Not available',
        assumptionNote: 'Sch. 2 additions/disposals only; estimates require payment evidence.',
        isSubtotal: true,
      });

      // Financing
      const shareCap = cv('srcFundTotalShareCapital');
      const divPaid = cv('prftLossPropsdDividend');
      const firstYearShareCash = applyManualCashFlowValue(fy, 'cf_fin_sc', null);
      const firstYearLoanCash = applyManualCashFlowValue(fy, 'cf_fin_loans', null);
      const firstYearDividendCash = applyManualCashFlowValue(fy, 'cf_fin_div', null);
      lines.push({
        id: 'cf_fin_sc',
        section: 'Financing Activities',
        label: 'Share Capital Issued / Financing Movements',
        amount: firstYearShareCash,
        basis: manualCashFlowEntry(fy, 'cf_fin_sc') ? (firstYearShareCash !== null ? 'Officer-provided' : 'Not available') : 'Requires supporting information',
        assumptionNote: manualCashFlowEntry(fy, 'cf_fin_sc')?.note || `Closing share capital: ${formatUgx(shareCap)}; opening N/A`,
      });
      lines.push({
        id: 'cf_fin_loans',
        section: 'Financing Activities',
        label: 'Loan Drawdowns / (Repayments)',
        amount: firstYearLoanCash,
        basis: manualCashFlowEntry(fy, 'cf_fin_loans') ? (firstYearLoanCash !== null ? 'Officer-provided' : 'Not available') : 'Requires supporting information',
        assumptionNote: manualCashFlowEntry(fy, 'cf_fin_loans')?.note || 'Opening loan balances are unavailable; obtain loan statements and repayment schedules.',
      });
      lines.push({
        id: 'cf_fin_div',
        section: 'Financing Activities',
        label: 'Dividends Paid',
        amount: firstYearDividendCash,
        basis: manualCashFlowEntry(fy, 'cf_fin_div') ? (firstYearDividendCash !== null ? 'Officer-provided' : 'Not available') : 'Requires supporting information',
        assumptionNote: manualCashFlowEntry(fy, 'cf_fin_div')?.note || 'Obtain dividend declarations and payment evidence.',
      });
      netFinancingCashFlow = firstYearShareCash !== null && firstYearLoanCash !== null && firstYearDividendCash !== null
        ? Number((firstYearShareCash + firstYearLoanCash + firstYearDividendCash).toFixed(2))
        : null;
      lines.push({
        id: 'cf_net_fin',
        section: 'Financing Activities',
        label: 'Net Cash from Financing Activities',
        amount: netFinancingCashFlow,
        basis: netFinancingCashFlow !== null ? 'Calculated' : 'Not available',
        assumptionNote: 'Net financing cash flow requires verified share capital, loan and dividend cash movements.',
        isSubtotal: true,
      });

      // Reconciliation
      const repCloseCash = cv('appFundTotBalAvailable');
      lines.push({
        id: 'cf_net_change',
        section: 'Cash and Cash Equivalents Reconciliation',
        label: 'Net Increase / (Decrease) in Cash and Cash Equivalents',
        amount: null,
        basis: 'Not available',
        assumptionNote: 'Requires prior BS comparatives',
      });
      lines.push({
        id: 'cf_open_cash',
        section: 'Cash and Cash Equivalents Reconciliation',
        label: 'Opening Cash and Cash Equivalents',
        amount: null,
        basis: snapshotInitialYear ? 'Not applicable' : 'Not available',
        assumptionNote: snapshotInitialYear
          ? 'Opening cash is outside the selected examination snapshot; obtain opening bank/cash records if a full cash reconciliation is required.'
          : skippedComparativeYear
            ? 'Opening cash from the immediately preceding financial year is not included in the uploaded dataset.'
            : 'Opening cash is not available from a preceding return.',
      });
      lines.push({
        id: 'cf_calc_close_cash',
        section: 'Cash and Cash Equivalents Reconciliation',
        label: 'Calculated Closing Cash and Cash Equivalents',
        amount: null,
        basis: 'Not available',
        assumptionNote: 'Opening cash unavailable',
      });
      lines.push({
        id: 'cf_rep_close_cash',
        section: 'Cash and Cash Equivalents Reconciliation',
        label: 'Reported Closing Cash & Bank (Balance Sheet)',
        amount: repCloseCash,
        basis: repCloseCash !== null ? 'Reported' : 'Not available',
        assumptionNote: 'Section E Cash & Bank',
        isSubtotal: true,
      });

      statements.push({
        returnId: curr.id,
        financialYear: fy,
        previousFinancialYear: null,
        completenessStatus: 'Draft / Partial — Requires Supporting Information',
        warnings,
        lines,
        baselinePeriod: snapshotInitialYear,
        netOperatingCashFlow: null,
        netInvestingCashFlow,
        netFinancingCashFlow: null,
        netChangeInCash: null,
        openingCash: null,
        calculatedClosingCash: null,
        reportedClosingCash: repCloseCash,
        cashVariance: null,
      });
      continue;
    }

    // Comparative year (prev exists!)
    const invPrev = pv('appFundTotalInventory');
    const invCurr = cv('appFundTotalInventory');
    const dInv =
      invPrev !== null && invCurr !== null ? Number((invPrev - invCurr).toFixed(2)) : null;

    const recPrev = pv('appFundAcntRcvble');
    const recCurr = cv('appFundAcntRcvble');
    const dRec =
      recPrev !== null && recCurr !== null ? Number((recPrev - recCurr).toFixed(2)) : null;

    const ocaPrev =
      pv('appFundOthrCurrAsset') !== null && pv('appFundTotLoanAdvncs') !== null
        ? pv('appFundOthrCurrAsset')! + pv('appFundTotLoanAdvncs')!
        : null;
    const ocaCurr =
      cv('appFundOthrCurrAsset') !== null && cv('appFundTotLoanAdvncs') !== null
        ? cv('appFundOthrCurrAsset')! + cv('appFundTotLoanAdvncs')!
        : null;
    const dOca =
      ocaPrev !== null && ocaCurr !== null ? Number((ocaPrev - ocaCurr).toFixed(2)) : null;

    const payPrev = pv('appFundSundryCrdtrs');
    const payCurr = cv('appFundSundryCrdtrs');
    const dPay =
      payPrev !== null && payCurr !== null ? Number((payCurr - payPrev).toFixed(2)) : null;

    const oclPrevParts = [
      pv('appFundTotCurrLiab'), payPrev, pv('appFundTotalProvision'),
      pv('appFundProvisionForIT'), pv('appFundProvDividend'),
    ];
    const oclCurrParts = [
      cv('appFundTotCurrLiab'), payCurr, cv('appFundTotalProvision'),
      cv('appFundProvisionForIT'), cv('appFundProvDividend'),
    ];
    const oclPrev = oclPrevParts.every((value) => value !== null)
      ? oclPrevParts[0]! - oclPrevParts[1]! + oclPrevParts[2]! - oclPrevParts[3]! - oclPrevParts[4]!
      : null;
    const oclCurr = oclCurrParts.every((value) => value !== null)
      ? oclCurrParts[0]! - oclCurrParts[1]! + oclCurrParts[2]! - oclCurrParts[3]! - oclCurrParts[4]!
      : null;
    const dOcl =
      oclPrev !== null && oclCurr !== null
        ? Number((oclCurr - oclPrev).toFixed(2))
        : null;

    lines.push({
      id: 'cf_wc_inv',
      section: 'Operating Activities',
      label: '(Increase) / Decrease in Inventory',
      amount: dInv,
      basis: dInv !== null ? 'Calculated' : 'Not available',
      assumptionNote: `BS Inventory: ${formatUgx(invPrev)} → ${formatUgx(invCurr)}`,
    });
    lines.push({
      id: 'cf_wc_rec',
      section: 'Operating Activities',
      label: '(Increase) / Decrease in Trade Receivables',
      amount: dRec,
      basis: dRec !== null ? 'Calculated' : 'Not available',
      assumptionNote: `BS Debtors: ${formatUgx(recPrev)} → ${formatUgx(recCurr)}`,
    });
    if (dOca !== null && dOca !== 0) {
      lines.push({
        id: 'cf_wc_oca',
        section: 'Operating Activities',
        label: '(Increase) / Decrease in Other Current Assets & Advances',
        amount: dOca,
        basis: 'Calculated',
        assumptionNote: 'BS Other Current Assets & Advances delta',
      });
    }
    lines.push({
      id: 'cf_wc_pay',
      section: 'Operating Activities',
      label: 'Increase / (Decrease) in Trade Payables',
      amount: dPay,
      basis: dPay !== null ? 'Calculated' : 'Not available',
      assumptionNote: `BS Creditors: ${formatUgx(payPrev)} → ${formatUgx(payCurr)}`,
    });
    if (dOcl !== null && dOcl !== 0) {
      lines.push({
        id: 'cf_wc_ocl',
        section: 'Operating Activities',
        label: 'Increase / (Decrease) in Other Current Liabilities & Non-Tax Provisions',
        amount: dOcl,
        basis: 'Calculated',
        assumptionNote: 'Other current liabilities & non-tax provisions delta',
      });
    }

    const coreWorkingCapitalComplete = dInv !== null && dRec !== null && dPay !== null;
    const includedAdditionalWc = [dOca, dOcl].filter((value): value is number => value !== null);
    if (coreWorkingCapitalComplete) {
      wcNetChange = Number((dInv! + dRec! + dPay! + includedAdditionalWc.reduce((sum, value) => sum + value, 0)).toFixed(2));
      if (dOca === null || dOcl === null) {
        warnings.push('Working-capital subtotal includes inventory, trade receivables and trade payables only where additional current-asset/liability movements could not be established; review the omitted components.');
      }
    } else {
      warnings.push('Working-capital subtotal is unavailable because one or more of inventory, trade receivables or trade payables movements could not be calculated.');
    }

    lines.push({
      id: 'cf_wc_missing',
      section: 'Operating Activities',
      label: 'Working Capital Changes (Inventory, Debtors, Creditors)',
      amount: wcNetChange,
      basis: wcNetChange !== null ? 'Calculated' : 'Requires supporting information',
      assumptionNote: wcNetChange !== null
        ? `Core movement: inventory ${formatUgx(dInv)} + receivables ${formatUgx(dRec)} + payables ${formatUgx(dPay)}. ${dOca !== null ? 'Other current assets/advances included.' : 'Other current assets/advances excluded — movement unavailable.'} ${dOcl !== null ? 'Other current liabilities/provisions included.' : 'Other current liabilities/provisions excluded — movement unavailable.'}`
        : 'Requires inventory, trade receivables and trade payables movements for both years.',
      isSubtotal: true,
    });

    const cashFromOps =
      opBeforeWc !== null && wcNetChange !== null
        ? Number((opBeforeWc + wcNetChange).toFixed(2))
        : null;
    lines.push({
      id: 'cf_cash_ops',
      section: 'Operating Activities',
      label: 'Cash Generated from Operations',
      amount: cashFromOps,
      basis: cashFromOps !== null ? 'Calculated' : 'Not available',
      assumptionNote: 'Operating CF before WC + WC delta',
      isSubtotal: true,
    });

    // Section C records tax assessed; it is not evidence of cash payment.
    // Section H payment components are used, excluding WHT credits.
    const plTaxExp = cv('prftLossProvIncmTax');
    const taxResult = resolveCashTaxPaid(cv);
    let taxPaidCash: number | null = taxResult.amount;
    let taxBasis: CashFlowLineItem['basis'] = taxResult.basis;
    let taxNote = taxResult.note;
    if (taxPaidCash === null) warnings.push(`Income tax cash payment requires verification. ${taxNote}`);

    taxPaidCash = applyManualCashFlowValue(fy, 'cf_tax_paid', taxPaidCash);
    if (manualCashFlowEntry(fy, 'cf_tax_paid')) {
      taxBasis = taxPaidCash !== null ? 'Officer-provided' : 'Not available';
      taxNote = manualCashFlowEntry(fy, 'cf_tax_paid')?.note || 'Officer-provided cash tax payment';
      if (taxPaidCash !== null) {
        for (let warningIndex = warnings.length - 1; warningIndex >= 0; warningIndex--) {
          if (warnings[warningIndex].startsWith('Tax cash outflow unconfirmed') || warnings[warningIndex].startsWith('Income tax cash payment requires verification.')) warnings.splice(warningIndex, 1);
        }
      } else if (!warnings.some((warning) => warning.startsWith('Tax cash outflow unconfirmed'))) {
        warnings.push('Tax cash outflow remains unavailable after officer review.');
      }
    }

    lines.push({
      id: 'cf_tax_paid',
      section: 'Operating Activities',
      label: 'Income Tax Paid',
      amount: taxPaidCash,
      basis: taxBasis,
      assumptionNote: taxNote,
    });

    netOperatingCashFlow =
      cashFromOps !== null && taxPaidCash !== null
        ? Number((cashFromOps + taxPaidCash).toFixed(2))
        : null;

    lines.push({
      id: 'cf_net_op',
      section: 'Operating Activities',
      label: 'Net Cash Generated from / (Used in) Operating Activities',
      amount: netOperatingCashFlow,
      basis: taxPaidCash === null ? 'Not available' : 'Calculated',
      assumptionNote:
        taxPaidCash === null
          ? 'Net operating cash flow is incomplete because cash tax paid is unconfirmed'
          : 'Cash from operations less reported tax paid',
      isSubtotal: true,
    });

    // Investing Activities
    const grossFaPrev = pv('appFundTotFixedAsset');
    const grossFaCurr = cv('appFundTotFixedAsset');
    const grossFaDelta =
      grossFaPrev !== null && grossFaCurr !== null
        ? Number((grossFaCurr - grossFaPrev).toFixed(2))
        : null;
    const s2Add = cv('addDurInitAllowTotal');
    const s2Disp = cv('dispDurYearTotal');
    const invstPrev = pv('appFundTotalInvest');
    const invstCurr = cv('appFundTotalInvest');
    const dInvst =
      invstPrev !== null && invstCurr !== null
        ? Number((invstCurr - invstPrev).toFixed(2))
        : null;

    let ppeAdditionsCash: number | null = null;
    let ppeBasis: CashFlowLineItem['basis'] = 'Calculated';
    let ppeNote = '';

    if (grossFaDelta !== null) {
      if (grossFaDelta === 0 && s2Add === 0 && s2Disp === 0) {
        ppeAdditionsCash = 0;
        ppeBasis = 'Calculated';
        ppeNote = `Gross PPE unchanged (${formatUgx(grossFaCurr)})`;
      } else if (s2Add !== null && s2Add > 0) {
        ppeAdditionsCash = Number((-s2Add).toFixed(2));
        ppeBasis = 'Estimated';
        ppeNote = `Sch. 2 additions (${formatUgx(s2Add)}); BS PPE change ${formatUgx(grossFaDelta)} — cash settlement unverified`;
        warnings.push('PPE additions unverified for cash settlement');
      } else if (s2Add === 0 && s2Disp === 0) {
        ppeAdditionsCash = Number((-grossFaDelta).toFixed(2));
        ppeBasis = 'Estimated';
        ppeNote = `BS Gross PPE delta (${formatUgx(grossFaPrev)} → ${formatUgx(grossFaCurr)})`;
        warnings.push('Gross PPE movement used as cash estimate');
      }
    }

    ppeAdditionsCash = applyManualCashFlowValue(fy, 'cf_inv_ppe', ppeAdditionsCash);
    if (manualCashFlowEntry(fy, 'cf_inv_ppe')) {
      ppeBasis = ppeAdditionsCash !== null ? 'Officer-provided' : 'Not available';
      ppeNote = manualCashFlowEntry(fy, 'cf_inv_ppe')?.note || 'Officer-provided verified cash payment for PPE';
      if (ppeAdditionsCash !== null) {
        for (let warningIndex = warnings.length - 1; warningIndex >= 0; warningIndex--) {
          if (warnings[warningIndex].startsWith('PPE additions unverified') || warnings[warningIndex].startsWith('Gross PPE movement used as cash estimate')) {
            warnings.splice(warningIndex, 1);
          }
        }
      }
    }

    lines.push({
      id: 'cf_inv_ppe',
      section: 'Investing Activities',
      label: 'Purchase of Property, Plant & Equipment',
      amount: ppeAdditionsCash,
      basis: ppeAdditionsCash !== null ? ppeBasis : 'Not available',
      assumptionNote: ppeNote || 'Gross PPE unavailable',
    });

    const disposalCash = applyManualCashFlowValue(fy, 'cf_inv_disp', s2Disp !== null ? s2Disp : null);
    if (s2Disp !== null && s2Disp !== 0 && !manualCashFlowEntry(fy, 'cf_inv_disp')) {
      warnings.push('Fixed-asset disposal amount is not verified cash proceeds; obtain sale and receipt evidence.');
    }
    if ((s2Disp !== null && s2Disp !== 0) || manualCashFlowEntry(fy, 'cf_inv_disp')) {
      lines.push({
        id: 'cf_inv_disp',
        section: 'Investing Activities',
        label: 'Indicative Fixed-Asset Disposal Amount (Schedule 2; proceeds unverified)',
        amount: disposalCash,
        basis: manualCashFlowEntry(fy, 'cf_inv_disp') ? (disposalCash !== null ? 'Officer-provided' : 'Not available') : 'Estimated',
        assumptionNote: manualCashFlowEntry(fy, 'cf_inv_disp')?.note || 'Schedule 2 disposal amount is not evidence of cash proceeds; verify sale contracts and receipts.',
      });
    }

    const investmentCash = applyManualCashFlowValue(fy, 'cf_inv_invest', dInvst !== null ? Number((-dInvst).toFixed(2)) : null);
    if (dInvst !== null && dInvst !== 0 && !manualCashFlowEntry(fy, 'cf_inv_invest')) {
      warnings.push('Investment balance movement is an estimate; verify actual cash receipts and payments.');
    }
    if ((dInvst !== null && dInvst !== 0) || manualCashFlowEntry(fy, 'cf_inv_invest')) {
      lines.push({
        id: 'cf_inv_invest',
        section: 'Investing Activities',
        label: '(Acquisition) / Disposal of Investments',
        amount: investmentCash,
        basis: manualCashFlowEntry(fy, 'cf_inv_invest') ? (investmentCash !== null ? 'Officer-provided' : 'Not available') : 'Estimated',
        assumptionNote: manualCashFlowEntry(fy, 'cf_inv_invest')?.note || `Balance-sheet movement: ${formatUgx(invstPrev)} → ${formatUgx(invstCurr)}; used as a cash proxy, not verified cash flow.`,
      });
    }

    netInvestingCashFlow =
      ppeAdditionsCash !== null && disposalCash !== null && investmentCash !== null
        ? Number((ppeAdditionsCash + disposalCash + investmentCash).toFixed(2))
        : null;

    lines.push({
      id: 'cf_net_inv',
      section: 'Investing Activities',
      label: 'Net Cash Generated from / (Used in) Investing Activities',
      amount: netInvestingCashFlow,
      basis: netInvestingCashFlow !== null ? (ppeBasis === 'Estimated' || (s2Disp !== null && s2Disp !== 0 && !manualCashFlowEntry(fy, 'cf_inv_disp')) || (dInvst !== null && dInvst !== 0 && !manualCashFlowEntry(fy, 'cf_inv_invest')) ? 'Estimated' : 'Calculated') : 'Not available',
      assumptionNote: 'Subtotal investing cash flows',
      isSubtotal: true,
    });

    // Financing Activities
    const scPrev = pv('srcFundTotalShareCapital');
    const scCurr = cv('srcFundTotalShareCapital');
    const dSc = applyManualCashFlowValue(
      fy,
      'cf_fin_sc',
      scPrev !== null && scCurr !== null ? Number((scCurr - scPrev).toFixed(2)) : null
    );

    const loanPrev = pv('srcFundTotLoanFund');
    const loanCurr = cv('srcFundTotLoanFund');
    const dLoan = applyManualCashFlowValue(
      fy,
      'cf_fin_loans',
      loanPrev !== null && loanCurr !== null ? Number((loanCurr - loanPrev).toFixed(2)) : null
    );

    const divProp = cv('prftLossPropsdDividend');
    const divProvPrev = pv('appFundProvDividend');
    const divProvCurr = cv('appFundProvDividend');
    const calculatedDivCash =
      divProp !== null && divProvPrev !== null && divProvCurr !== null
        ? Number((divProvPrev + divProp - divProvCurr).toFixed(2))
        : null;
    const divCashEst = applyManualCashFlowValue(
      fy,
      'cf_fin_div',
      calculatedDivCash !== null ? Number((-calculatedDivCash).toFixed(2)) : null
    );
    if (dSc !== null && dSc !== 0 && !manualCashFlowEntry(fy, 'cf_fin_sc')) {
      warnings.push('Share capital balance movement is an estimate; verify actual cash receipts and non-cash movements.');
    }
    if (dLoan !== null && dLoan !== 0 && !manualCashFlowEntry(fy, 'cf_fin_loans')) {
      warnings.push('Loan balance movement is an estimate; verify drawdowns and repayments.');
    }
    if (calculatedDivCash !== null && calculatedDivCash !== 0 && !manualCashFlowEntry(fy, 'cf_fin_div')) {
      warnings.push('Dividend provision movement is an estimate; verify actual dividend payments.');
    }

    lines.push({
      id: 'cf_fin_sc',
      section: 'Financing Activities',
      label: 'Share Capital Movement (Balance-Sheet Proxy)',
      amount: dSc,
      basis: manualCashFlowEntry(fy, 'cf_fin_sc') ? (dSc !== null ? 'Officer-provided' : 'Not available') : dSc !== null ? (dSc === 0 ? 'Calculated' : 'Estimated') : 'Not available',
      assumptionNote: manualCashFlowEntry(fy, 'cf_fin_sc')?.note || `Balance-sheet movement: ${formatUgx(scPrev)} → ${formatUgx(scCurr)}; cash receipt and non-cash movements are unverified.`,
    });
    lines.push({
      id: 'cf_fin_loans',
      section: 'Financing Activities',
      label: 'Movement in Borrowings & Loans (Balance-Sheet Proxy)',
      amount: dLoan,
      basis: manualCashFlowEntry(fy, 'cf_fin_loans') ? (dLoan !== null ? 'Officer-provided' : 'Not available') : dLoan !== null ? (dLoan === 0 ? 'Calculated' : 'Estimated') : 'Not available',
      assumptionNote: manualCashFlowEntry(fy, 'cf_fin_loans')?.note || `Balance-sheet movement: ${formatUgx(loanPrev)} → ${formatUgx(loanCurr)}; cash drawdowns, repayments and non-cash movements are unverified.`,
    });
    lines.push({
      id: 'cf_fin_div',
      section: 'Financing Activities',
      label: 'Dividends Paid',
      amount: divCashEst,
      basis: manualCashFlowEntry(fy, 'cf_fin_div') ? (divCashEst !== null ? 'Officer-provided' : 'Not available') : divCashEst === null ? 'Not available' : divCashEst === 0 ? 'Calculated' : 'Estimated',
      assumptionNote: manualCashFlowEntry(fy, 'cf_fin_div')?.note || 'Estimate: opening dividend provision + proposed dividend - closing dividend provision. Verify declarations, actual payments and non-cash adjustments.',
    });

    netFinancingCashFlow =
      dSc !== null && dLoan !== null && divCashEst !== null
        ? Number((dSc + dLoan + divCashEst).toFixed(2))
        : null;

    lines.push({
      id: 'cf_net_fin',
      section: 'Financing Activities',
      label: 'Net Cash Generated from / (Used in) Financing Activities',
      amount: netFinancingCashFlow,
      basis: netFinancingCashFlow !== null ? ((dSc !== null && dSc !== 0 && !manualCashFlowEntry(fy, 'cf_fin_sc')) || (dLoan !== null && dLoan !== 0 && !manualCashFlowEntry(fy, 'cf_fin_loans')) || (calculatedDivCash !== null && calculatedDivCash !== 0 && !manualCashFlowEntry(fy, 'cf_fin_div')) ? 'Estimated' : 'Calculated') : 'Not available',
      assumptionNote: 'Subtotal financing cash flows',
      isSubtotal: true,
    });

    // Cash Reconciliation
    const openingCash = pv('appFundTotBalAvailable');
    const reportedClosingCash = cv('appFundTotBalAvailable');
    const netChangeInCash =
      netOperatingCashFlow !== null && netInvestingCashFlow !== null && netFinancingCashFlow !== null
        ? Number((netOperatingCashFlow + netInvestingCashFlow + netFinancingCashFlow).toFixed(2))
        : null;
    const calculatedClosingCash =
      openingCash !== null && netChangeInCash !== null
        ? Number((openingCash + netChangeInCash).toFixed(2))
        : null;
    const cashVariance =
      calculatedClosingCash !== null && reportedClosingCash !== null
        ? Number((calculatedClosingCash - reportedClosingCash).toFixed(2))
        : null;

    if (cashVariance !== null && Math.abs(cashVariance) > 1) {
      warnings.push(
        `Cash variance: UGX ${formatUgx(cashVariance)}${
          taxPaidCash === null && plTaxExp !== null && plTaxExp > 0 ? ' (matches unconfirmed P&L tax)' : ''
        }`
      );
    }

    lines.push({
      id: 'cf_net_change',
      section: 'Cash and Cash Equivalents Reconciliation',
      label: 'Net Increase / (Decrease) in Cash and Cash Equivalents',
      amount: netChangeInCash,
      basis: netChangeInCash !== null ? 'Calculated' : 'Not available',
      assumptionNote: 'Operating + Investing + Financing CF',
      isSubtotal: true,
    });
    lines.push({
      id: 'cf_open_cash',
      section: 'Cash and Cash Equivalents Reconciliation',
      label: `Opening Cash & Bank (per ${prevFy} Balance Sheet)`,
      amount: openingCash,
      basis: openingCash !== null ? 'Reported' : 'Not available',
      assumptionNote: `${prevFy} BS closing cash`,
    });
    lines.push({
      id: 'cf_calc_close',
      section: 'Cash and Cash Equivalents Reconciliation',
      label: 'Calculated Closing Cash and Cash Equivalents',
      amount: calculatedClosingCash,
      basis: calculatedClosingCash !== null ? 'Calculated' : 'Not available',
      assumptionNote: 'Opening cash + Net change',
    });
    lines.push({
      id: 'cf_rep_close',
      section: 'Cash and Cash Equivalents Reconciliation',
      label: 'Reported Closing Cash & Bank (Balance Sheet)',
      amount: reportedClosingCash,
      basis: reportedClosingCash !== null ? 'Reported' : 'Not available',
      assumptionNote: 'Section E Cash & Bank',
      isSubtotal: true,
    });
    lines.push({
      id: 'cf_variance',
      section: 'Cash and Cash Equivalents Reconciliation',
      label: 'Reconciliation Difference (Calculated vs Reported Cash)',
      amount: cashVariance,
      basis: cashVariance !== null ? 'Calculated' : 'Not available',
      assumptionNote:
        cashVariance !== null && Math.abs(cashVariance) <= 1
          ? 'Reconciles to BS cash'
          : 'Unreconciled cash difference',
      isSubtotal: true,
    });

    const isComplete =
      warnings.length === 0 &&
      cashVariance !== null &&
      Math.abs(cashVariance) <= 1 &&
      taxPaidCash !== null;

    statements.push({
      returnId: curr.id,
      financialYear: fy,
      previousFinancialYear: prevFy,
      completenessStatus: isComplete
        ? 'Complete'
        : 'Draft / Partial — Requires Supporting Information',
      warnings,
      lines,
      netOperatingCashFlow,
      netInvestingCashFlow,
      netFinancingCashFlow,
      netChangeInCash,
      openingCash,
      calculatedClosingCash,
      reportedClosingCash,
      cashVariance,
    });
  }

  return statements;
}

export function buildChangesInEquity(
  sortedReturns: ParsedReturn[],
  manualEntries: ManualStatementEntry[] = []
): ChangesInEquityYear[] {
  const results: ChangesInEquityYear[] = [];
  const manualEquityValue = (financialYear: string, itemKey: string, fallback: number | null) => {
    const entry = manualEntries.find((candidate) => candidate.statementType === 'Changes in Equity' && candidate.financialYear === financialYear && candidate.itemKey === itemKey);
    if (!entry) return fallback;
    return entry.status === 'confirmed_unavailable' ? null : entry.value;
  };

  for (let i = 0; i < sortedReturns.length; i++) {
    const curr = sortedReturns[i];
    const candidatePrev = i > 0 ? sortedReturns[i - 1] : null;
    const prev = candidatePrev && isConsecutiveFinancialYear(candidatePrev.metadata.financialYear, curr.metadata.financialYear)
      ? candidatePrev
      : null;
    const cv = (k: string) => getEffectiveFieldValue(curr.fields[k]);
    const pv = (k: string) => (prev ? getEffectiveFieldValue(prev.fields[k]) : null);
    const notes: string[] = [];

    const fy = curr.metadata.financialYear;
    const prevFy = prev ? prev.metadata.financialYear : null;

    const repCloseSc = manualEquityValue(fy, 'Issued Share Capital:Reported Closing Share Capital (Balance Sheet)', cv('srcFundTotalShareCapital'));
    const repCloseTotReserves = cv('srcFundTotalReserve');
    const repCloseRe = manualEquityValue(fy, 'Retained Earnings:Reported Closing Retained Earnings (Balance Sheet)', cv('scrFundProfitLoss'));
    const repCloseEquity = manualEquityValue(fy, 'Total Shareholders\' Equity:Reported Total Shareholders’ Equity (Balance Sheet)', cv('srcFundTotFund'));

    // Other reserves excluding retained earnings (Share Premium, Capital Reserve, Statutory, Revaluation, General, etc.)
    const otherResKeys = [
      'scrFundPremiumAccount',
      'srcFundCapitalResrve',
      'scrFundCapitalRedemption',
      'scrFundStatutoryReserve',
      'srcFundRevalResrve',
      'srcFundTransResrve',
      'srcFundAnyOthResrve',
      'scrGenReserve',
    ];
    const sumOtherReservesIfComplete = (getValue: (key: string) => number | null): number | null => {
      const values = otherResKeys.map(getValue);
      return values.every((value): value is number => value !== null)
        ? Number(values.reduce((sum, value) => sum + value, 0).toFixed(2))
        : null;
    };
    const deriveOtherReserves = (getValue: (key: string) => number | null): number | null => {
      const totalReserves = getValue('srcFundTotalReserve');
      const retainedEarnings = getValue('scrFundProfitLoss');
      if (totalReserves !== null && retainedEarnings !== null) {
        return Number((totalReserves - retainedEarnings).toFixed(2));
      }
      return sumOtherReservesIfComplete(getValue);
    };
    const repCloseOtherRes = deriveOtherReserves((key) =>
      key === 'scrFundProfitLoss' ? repCloseRe : cv(key)
    );

    const profitForYear = manualEquityValue(fy, 'Retained Earnings:Profit / (Loss) After Tax for the Year', cv('prftLossProfitAfterTax'));
    const dividendEntry = manualEntries.find((entry) => entry.statementType === 'Changes in Equity' && entry.financialYear === fy && entry.itemKey === 'Retained Earnings:Dividends Declared / Proposed');
    const dividendsDeclared = dividendEntry
      ? dividendEntry.status === 'confirmed_unavailable' ? null : -dividendEntry.value!
      : cv('prftLossPropsdDividend');
    const plBfwd = manualEquityValue(fy, 'Retained Earnings:Opening Retained Earnings (P&L Profit Brought Forward)', cv('prftLossBalProfitBfwd'));

    // Share Capital opening/introduced:
    // URA Section E reports closing share capital only; when prior return exists, compare prior closing share capital
    const prevCloseSc = prev
      ? manualEquityValue(prevFy!, 'Issued Share Capital:Reported Closing Share Capital (Balance Sheet)', pv('srcFundTotalShareCapital'))
      : null;
    const openSc: number | null = manualEquityValue(fy, 'Issued Share Capital:Opening Share Capital', prev ? prevCloseSc : null);
    const scIntroduced: number | null =
      openSc !== null && repCloseSc !== null
        ? Number((repCloseSc - openSc).toFixed(2))
        : null;
    if (!prev) {
      notes.push('Opening share capital undisclosed in Sec. E');
    } else if (scIntroduced !== 0) {
      notes.push(`Share capital delta: ${formatSignedUgx(scIntroduced)}`);
    }

    // Other Reserves opening/movement
    const prevCloseOtherRes = prev
      ? deriveOtherReserves((key) => key === 'scrFundProfitLoss'
        ? manualEquityValue(prevFy!, 'Retained Earnings:Reported Closing Retained Earnings (Balance Sheet)', pv(key))
        : pv(key))
      : null;
    const openOtherRes: number | null = manualEquityValue(fy, 'Other Reserves:Opening Other Reserves', prev ? prevCloseOtherRes : null);
    const otherResMov: number | null =
      openOtherRes !== null && repCloseOtherRes !== null
        ? Number((repCloseOtherRes - openOtherRes).toFixed(2))
        : null;

    // Retained Earnings: prefer explicitly reported P&L Profit Brought Forward (prftLossBalProfitBfwd)
    const openingRe = plBfwd;
    const prevCloseRe = prev
      ? manualEquityValue(prevFy!, 'Retained Earnings:Reported Closing Retained Earnings (Balance Sheet)', pv('scrFundProfitLoss'))
      : null;
    const continuityVar =
      prev && prevCloseRe !== null && openingRe !== null
        ? Number((openingRe - prevCloseRe).toFixed(2))
        : null;

    if (continuityVar !== null && Math.abs(continuityVar) > TOLERANCE_EXACT) {
      notes.push(
        `Opening RE (${formatUgx(openingRe)}) vs ${prevFy} Closing RE (${formatUgx(prevCloseRe)}): Diff ${formatSignedUgx(continuityVar)}`
      );
    }

    const priorPeriodAdjustments = manualEquityValue(
      fy,
      'Retained Earnings:Prior-Period Adjustments',
      null
    );
    const calcCloseRe =
      openingRe !== null && profitForYear !== null && dividendsDeclared !== null && priorPeriodAdjustments !== null
        ? Number((openingRe + profitForYear - dividendsDeclared + priorPeriodAdjustments).toFixed(2))
        : null;

    const reVariance =
      calcCloseRe !== null && repCloseRe !== null
        ? Number((repCloseRe - calcCloseRe).toFixed(2))
        : null;

    if (reVariance !== null && Math.abs(reVariance) > TOLERANCE_EXACT) {
      notes.push(
        `Closing RE variance (Reported - Calc): ${formatSignedUgx(reVariance)}`
      );
    }

    const calcCloseSc =
      openSc !== null && scIntroduced !== null
        ? Number((openSc + scIntroduced).toFixed(2))
        : null;
    const calcCloseOtherRes =
      openOtherRes !== null && otherResMov !== null
        ? Number((openOtherRes + otherResMov).toFixed(2))
        : null;

    const openTotalEquity =
      openSc !== null && openOtherRes !== null && openingRe !== null
        ? Number((openSc + openOtherRes + openingRe).toFixed(2))
        : null;

    const calcCloseEquity =
      calcCloseSc !== null && calcCloseOtherRes !== null && calcCloseRe !== null
        ? Number((calcCloseSc + calcCloseOtherRes + calcCloseRe).toFixed(2))
        : null;

    const totalEquityVariance =
      calcCloseEquity !== null && repCloseEquity !== null
        ? Number((repCloseEquity - calcCloseEquity).toFixed(2))
        : null;

    // Also check srcFundTotalReserve vs scrFundProfitLoss + other reserves
    if (repCloseTotReserves !== null && repCloseRe !== null && repCloseOtherRes !== null) {
      const resDiff = Number((repCloseTotReserves - (repCloseRe + repCloseOtherRes)).toFixed(2));
      if (Math.abs(resDiff) > TOLERANCE_EXACT) {
        notes.push(`BS Reserves vs RE rounding diff: ${formatSignedUgx(resDiff)}`);
      }
    }

    let affectedComponent = 'None';
    let validationStatus: ChangesInEquityYear['validationStatus'] = 'Passed';

    if (
      (reVariance !== null && Math.abs(reVariance) > 1) ||
      (totalEquityVariance !== null && Math.abs(totalEquityVariance) > 1) ||
      (continuityVar !== null && Math.abs(continuityVar) > 1)
    ) {
      validationStatus = 'Failed';
      affectedComponent = 'Retained Earnings';
    } else if (
      (reVariance !== null && Math.abs(reVariance) > TOLERANCE_EXACT) ||
      (totalEquityVariance !== null && Math.abs(totalEquityVariance) > TOLERANCE_EXACT) ||
      openSc === null || calcCloseRe === null || calcCloseSc === null
      || calcCloseOtherRes === null || calcCloseEquity === null
    ) {
      validationStatus = 'Requires Review';
      affectedComponent =
        reVariance !== null && Math.abs(reVariance) > TOLERANCE_EXACT
          ? 'Retained Earnings (Rounding / Precision)'
          : 'Opening balances / dividends / reserves information incomplete';
      if (dividendsDeclared === null) notes.push('Dividends declared were not extracted or confirmed; retained earnings closing balance cannot be calculated.');
      if (priorPeriodAdjustments === null) notes.push('Prior-period adjustments were not entered or confirmed as nil; retained earnings closing balance cannot be fully reconciled.');
      if (repCloseOtherRes === null) notes.push('Other reserves could not be derived from complete reported totals or component balances.');
      if (!prev) notes.push('No preceding return is available to establish opening equity balances; this is a baseline period.');
    }

    results.push({
      returnId: curr.id,
      financialYear: fy,
      previousFinancialYear: prevFy,
      openingShareCapital: openSc,
      shareCapitalIntroduced: scIntroduced,
      otherCapitalMovements: null,
      closingShareCapitalCalculated: calcCloseSc,
      closingShareCapitalReported: repCloseSc,
      openingOtherReserves: openOtherRes,
      otherReservesMovements: otherResMov,
      closingOtherReservesCalculated: calcCloseOtherRes,
      closingOtherReservesReported: repCloseOtherRes,
      openingRetainedEarnings: openingRe,
      profitForYear,
      dividendsDeclared,
      priorPeriodAdjustments,
      closingRetainedEarningsCalculated: calcCloseRe,
      closingRetainedEarningsReported: repCloseRe,
      retainedEarningsVariance: reVariance,
      openingTotalEquity: openTotalEquity,
      closingTotalEquityCalculated: calcCloseEquity,
      closingTotalEquityReported: repCloseEquity,
      totalEquityVariance,
      continuityVarianceFromPriorClosing: continuityVar,
      affectedComponent,
      validationStatus,
      notes,
    });
  }

  return results;
}

export function buildReportValidationSummary(
  sortedReturns: ParsedReturn[],
  reconChecks: ReconciliationCheck[],
  openingClosingChecks: OpeningClosingCheck[],
  cashFlows: CashFlowStatement[],
  equityChanges: ChangesInEquityYear[]
): ReportValidationSummaryItem[] {
  const summarizeReconGroup = (
    id: string,
    area: string,
    checkScope: string,
    predicate: (c: ReconciliationCheck) => boolean,
    emptyStatus: ReportValidationSummaryItem['status'] = 'Not Applicable'
  ): ReportValidationSummaryItem => {
    const matched = reconChecks.filter(predicate);
    if (matched.length === 0) {
      return {
        id,
        area,
        checkScope,
        status: emptyStatus,
        summary: 'No applicable checks for current uploaded returns.',
        details: '',
      };
    }
    const failed = matched.filter((c) => c.status === 'Failed');
    const review = matched.filter((c) => c.status === 'Requires manual review');
    if (failed.length > 0) {
      return {
        id,
        area,
        checkScope,
        status: 'Failed',
        summary: `${failed.length}/${matched.length} failed`,
        details: failed.map((f) => `${f.financialYear}: ${f.checkName} (${f.details})`).join(' | '),
      };
    }
    if (review.length > 0) {
      return {
        id,
        area,
        checkScope,
        status: 'Requires Review',
        summary: `${review.length}/${matched.length} review`,
        details: review.map((r) => `${r.financialYear}: ${r.checkName} (${r.details})`).join(' | '),
      };
    }
    return {
      id,
      area,
      checkScope,
      status: 'Passed',
      summary: `${matched.length}/${matched.length} passed`,
      details: 'All checks passed',
    };
  };

  const items: ReportValidationSummaryItem[] = [];

  // 1. Balance sheet balances
  items.push(
    summarizeReconGroup(
      'val_bs',
      'Balance Sheet',
      'Equilibrium, NBV, working capital, inventory sum',
      (c) => c.category === 'Balance Sheet',
      'Not Available'
    )
  );

  // 2. Opening and closing balance continuity
  if (sortedReturns.length < 2) {
    items.push({
      id: 'val_oc',
      area: 'Opening & Closing Continuity',
      checkScope: 'Prior closing vs current opening balances',
      status: 'Not Applicable',
      summary: 'Requires 2+ years',
      details: 'Single-period return',
    });
  } else {
    const failedOc = openingClosingChecks.filter(
      (c) => c.status === 'Failed – reconciliation required'
    );
    const unavailableOc = openingClosingChecks.filter(
      (c) => c.status === 'Opening balance not available'
    );
    const passedOc = openingClosingChecks.filter((c) => c.status === 'Passed');
    items.push({
      id: 'val_oc',
      area: 'Opening & Closing Continuity',
      checkScope: 'Inventory, Retained Earnings & WDV continuity',
      status:
        failedOc.length > 0
          ? 'Failed'
          : unavailableOc.length > 0
          ? 'Requires Review'
          : 'Passed',
      summary: `${passedOc.length} PASS · ${failedOc.length} FAILED · ${unavailableOc.length} INSUFFICIENT`,
      details:
        failedOc.length > 0
          ? failedOc.map((f) => `${f.accountItem} (${f.financialYear}): Diff ${formatSignedUgx(f.difference)}`).join(' | ')
          : unavailableOc.length > 0
          ? unavailableOc.map((u) => `${u.accountItem} (${u.financialYear}): Opening N/A`).join(' | ')
          : 'All continuity checks passed',
    });
  }

  // 3. Inventory continuity
  const invOc = openingClosingChecks.filter((c) => /inventory/i.test(c.accountItem));
  items.push(
    sortedReturns.length < 2
      ? {
          id: 'val_inv',
          area: 'Inventory Continuity',
          checkScope: 'Prior closing inventory vs opening stock',
          status: 'Not Applicable',
          summary: 'Requires 2+ years',
          details: '',
        }
      : {
          id: 'val_inv',
          area: 'Inventory Continuity',
          checkScope: 'BS & P&L stock vs next opening stock',
          status: invOc.some((c) => c.status === 'Failed – reconciliation required')
            ? 'Failed'
            : invOc.some((c) => c.status === 'Opening balance not available')
            ? 'Requires Review'
            : 'Passed',
          summary: `${invOc.filter((c) => c.status === 'Passed').length}/${invOc.length} PASS`,
          details: invOc.every((c) => c.status === 'Passed')
            ? 'Stock rolls forward cleanly'
            : invOc.map((c) => `${c.financialYear}: ${c.status}`).join(' | '),
        }
  );

  // 4. Retained earnings continuity
  const reOc = openingClosingChecks.filter((c) => /retained/i.test(c.accountItem));
  items.push(
    sortedReturns.length < 2
      ? {
          id: 'val_re',
          area: 'Retained Earnings Continuity',
          checkScope: 'Prior closing RE vs P&L brought forward',
          status: 'Not Applicable',
          summary: 'Requires 2+ years',
          details: '',
        }
      : {
          id: 'val_re',
          area: 'Retained Earnings Continuity',
          checkScope: 'BS RE & P&L C/F vs P&L B/F',
          status: reOc.some((c) => c.status === 'Failed – reconciliation required')
            ? 'Failed'
            : reOc.some((c) => c.status === 'Opening balance not available')
            ? 'Requires Review'
            : 'Passed',
          summary: `${reOc.filter((c) => c.status === 'Passed').length} PASS · ${reOc.filter((c) => c.status === 'Failed – reconciliation required').length} FAILED`,
          details: reOc
            .filter((c) => c.status !== 'Passed')
            .map(
              (c) =>
                `${c.accountItem} (${c.financialYear}): Diff ${formatSignedUgx(c.difference)}`
            )
            .join(' | ') || 'Retained earnings roll forward cleanly',
        }
  );

  // 5. Wear and Tear continuity
  const wtOc = openingClosingChecks.filter((c) => /wear & tear/i.test(c.accountItem));
  items.push(
    sortedReturns.length < 2
      ? {
          id: 'val_wt',
          area: 'Wear and Tear Continuity',
          checkScope: 'Prior closing WDV vs opening WDV',
          status: 'Not Applicable',
          summary: 'Requires 2+ years',
          details: '',
        }
      : {
          id: 'val_wt',
          area: 'Wear and Tear Continuity',
          checkScope: 'Classes I–IV & Total WDV',
          status: wtOc.some((c) => c.status === 'Failed – reconciliation required')
            ? 'Failed'
            : wtOc.some((c) => c.status === 'Opening balance not available')
            ? 'Requires Review'
            : 'Passed',
          summary: `${wtOc.filter((c) => c.status === 'Passed').length} PASS · ${wtOc.filter((c) => c.status === 'Opening balance not available').length} INSUFFICIENT`,
          details:
            wtOc.some((c) => c.status === 'Opening balance not available')
              ? 'Classes I–IV PASS; Total Opening WDV field blank'
              : 'WDV continuity: PASS',
        }
  );

  // 6. Cash flow reconciliation
  const cfIncomplete = cashFlows.filter((c) => c.completenessStatus !== 'Complete');
  const cfVariance = cashFlows.filter((c) => c.cashVariance !== null && Math.abs(c.cashVariance) > 1);
  items.push({
    id: 'val_cf',
    area: 'Cash Flow Reconciliation',
    checkScope: 'Indirect Cash Flow vs BS Cash',
    status:
      cashFlows.length === 0
        ? 'Not Available'
        : cfVariance.length > 0 || cfIncomplete.length > 0
        ? 'Requires Review'
        : 'Passed',
    summary:
      cfIncomplete.length > 0
        ? `${cfIncomplete.length}/${cashFlows.length} Draft / Partial`
        : 'Reconciled',
    details: cashFlows
      .map(
        (c) =>
          `${c.financialYear}: ${c.completenessStatus === 'Complete' ? 'PASS' : 'Partial'}${
            c.cashVariance !== null ? ` (Diff: ${formatUgx(c.cashVariance)})` : ''
          }`
      )
      .join(' | '),
  });

  // 7. Statement of changes in equity reconciliation
  const eqFailed = equityChanges.filter((e) => e.validationStatus === 'Failed');
  const eqReview = equityChanges.filter((e) => e.validationStatus === 'Requires Review');
  items.push({
    id: 'val_eq',
    area: 'Changes in Equity',
    checkScope: 'Calculated vs BS equity',
    status:
      equityChanges.length === 0
        ? 'Not Available'
        : eqFailed.length > 0
        ? 'Failed'
        : eqReview.length > 0
        ? 'Requires Review'
        : 'Passed',
    summary:
      eqFailed.length > 0
        ? `${eqFailed.length} FAILED`
        : eqReview.length > 0
        ? `${eqReview.length} REVIEW`
        : 'PASS',
    details: equityChanges
      .map(
        (e) =>
          `${e.financialYear}: ${e.validationStatus}${
            e.retainedEarningsVariance !== null && Math.abs(e.retainedEarningsVariance) > 0.01
              ? ` (Diff: ${formatUgx(e.retainedEarningsVariance)})`
              : ''
          }`
      )
      .join(' | '),
  });

  // 8. Profit and loss arithmetic
  items.push(
    summarizeReconGroup(
      'val_pl',
      'Profit & Loss Arithmetic',
      'Gross profit, expenses, PBT arithmetic',
      (c) => c.category === 'Profit & Loss',
      'Not Available'
    )
  );

  // 9. Tax computation arithmetic
  items.push(
    summarizeReconGroup(
      'val_tc',
      'Tax Computation Arithmetic',
      'Sch. 1 PBT, adjustments, Sec. C chargeable income',
      (c) => c.category === 'Tax Computation',
      'Not Available'
    )
  );

  // 10. Missing financial statement information
  const blankFields = sortedReturns.flatMap((r) =>
    Object.values(r.fields).filter((f) => getEffectiveFieldStatus(f) === 'blank')
  );
  const blankCount = blankFields.length;
  const missingScheds = sortedReturns.filter(
    (r) => !r.sectionAvailability.taxComputation || !r.sectionAvailability.wearAndTear
  );
  const missingOpeningCount = openingClosingChecks.filter(
    (c) => c.status === 'Opening balance not available'
  ).length;
  items.push({
    id: 'val_missing',
    area: 'Missing Return Data',
    checkScope: 'Blank inputs & missing schedules',
    status:
      missingScheds.length > 0 || blankCount > 0 || missingOpeningCount > 0
        ? 'Requires Review'
        : 'Passed',
    summary: `${blankCount} blank input(s), ${missingOpeningCount} missing opening, ${missingScheds.length} missing schedule(s)`,
    details:
      blankCount > 0 || missingOpeningCount > 0
        ? 'Blank fields preserved as missing (never zeroed)'
        : 'Complete',
  });

  return items;
}

export interface PivotedCashFlowRow {
  canonicalId: string;
  section: CashFlowLineItem['section'];
  label: string;
  isSubtotal: boolean;
  cellsByReturnId: Record<string, CashFlowLineItem | null>;
  basisSummary: string;
  notesSummary: string;
}

const CASH_FLOW_CANONICAL_MAP: Record<
  string,
  { canonicalId: string; label?: string; orderRank: number }
> = {
  cf_pbt: { canonicalId: 'cf_pbt', orderRank: 10 },
  cf_depr: { canonicalId: 'cf_depr', orderRank: 20 },
  cf_disp_gl: { canonicalId: 'cf_disp_gl', orderRank: 30 },
  cf_ufx: { canonicalId: 'cf_ufx', orderRank: 40 },
  cf_op_before_wc: { canonicalId: 'cf_op_before_wc', orderRank: 50 },
  cf_wc_missing: { canonicalId: 'cf_wc_missing', orderRank: 60 },
  cf_wc_inv: { canonicalId: 'cf_wc_inv', orderRank: 61 },
  cf_wc_rec: { canonicalId: 'cf_wc_rec', orderRank: 62 },
  cf_wc_oca: { canonicalId: 'cf_wc_oca', orderRank: 63 },
  cf_wc_pay: { canonicalId: 'cf_wc_pay', orderRank: 64 },
  cf_wc_ocl: { canonicalId: 'cf_wc_ocl', orderRank: 65 },
  cf_cash_ops: { canonicalId: 'cf_cash_ops', orderRank: 70 },
  cf_tax_paid_single: { canonicalId: 'cf_tax_paid', label: 'Income Tax Paid', orderRank: 80 },
  cf_tax_paid: { canonicalId: 'cf_tax_paid', label: 'Income Tax Paid', orderRank: 80 },
  cf_net_op_partial: {
    canonicalId: 'cf_net_op',
    label: 'Net Cash Generated from / (Used in) Operating Activities',
    orderRank: 90,
  },
  cf_net_op: {
    canonicalId: 'cf_net_op',
    label: 'Net Cash Generated from / (Used in) Operating Activities',
    orderRank: 90,
  },
  cf_inv_s2_add: {
    canonicalId: 'cf_inv_ppe',
    label: 'PPE Additions (Cash Payment Unverified)',
    orderRank: 110,
  },
  cf_inv_ppe: {
    canonicalId: 'cf_inv_ppe',
    label: 'PPE Additions (Cash Payment Unverified)',
    orderRank: 110,
  },
  cf_inv_s2_disp: {
    canonicalId: 'cf_inv_disp',
    label: 'Fixed-Asset Disposal Amount (Cash Proceeds Unverified)',
    orderRank: 120,
  },
  cf_inv_disp: {
    canonicalId: 'cf_inv_disp',
    label: 'Fixed-Asset Disposal Amount (Cash Proceeds Unverified)',
    orderRank: 120,
  },
  cf_inv_invest: { canonicalId: 'cf_inv_invest', orderRank: 130 },
  cf_net_inv: {
    canonicalId: 'cf_net_inv',
    label: 'Net Cash Generated from / (Used in) Investing Activities',
    orderRank: 140,
  },
  cf_fin_shares: {
    canonicalId: 'cf_fin_sc',
    label: 'Share Capital Movement (Cash Receipt Unverified)',
    orderRank: 210,
  },
  cf_fin_sc: {
    canonicalId: 'cf_fin_sc',
    label: 'Share Capital Movement (Cash Receipt Unverified)',
    orderRank: 210,
  },
  cf_fin_loans: { canonicalId: 'cf_fin_loans', orderRank: 220 },
  cf_fin_div: { canonicalId: 'cf_fin_div', orderRank: 230 },
  cf_net_fin: {
    canonicalId: 'cf_net_fin',
    label: 'Net Cash Generated from / (Used in) Financing Activities',
    orderRank: 240,
  },
  cf_net_change: { canonicalId: 'cf_net_change', orderRank: 310 },
  cf_open_cash: {
    canonicalId: 'cf_open_cash',
    label: 'Opening Cash and Cash Equivalents',
    orderRank: 320,
  },
  cf_calc_close_cash: {
    canonicalId: 'cf_calc_close',
    label: 'Calculated Closing Cash and Cash Equivalents',
    orderRank: 330,
  },
  cf_calc_close: {
    canonicalId: 'cf_calc_close',
    label: 'Calculated Closing Cash and Cash Equivalents',
    orderRank: 330,
  },
  cf_rep_close_cash: {
    canonicalId: 'cf_rep_close',
    label: 'Reported Closing Cash & Bank (Balance Sheet)',
    orderRank: 340,
  },
  cf_rep_close: {
    canonicalId: 'cf_rep_close',
    label: 'Reported Closing Cash & Bank (Balance Sheet)',
    orderRank: 340,
  },
  cf_variance: { canonicalId: 'cf_variance', orderRank: 350 },
};

export function buildPivotedCashFlowRows(statements: CashFlowStatement[]): PivotedCashFlowRow[] {
  if (statements.length === 0) return [];

  const rowMap = new Map<
    string,
    {
      canonicalId: string;
      section: CashFlowLineItem['section'];
      label: string;
      isSubtotal: boolean;
      orderRank: number;
      cellsByReturnId: Record<string, CashFlowLineItem | null>;
    }
  >();

  for (const stmt of statements) {
    for (const line of stmt.lines) {
      const mapping = CASH_FLOW_CANONICAL_MAP[line.id] || {
        canonicalId: line.id,
        orderRank: 999,
      };
      let entry = rowMap.get(mapping.canonicalId);
      if (!entry) {
        entry = {
          canonicalId: mapping.canonicalId,
          section: line.section,
          label: mapping.label || line.label,
          isSubtotal: Boolean(line.isSubtotal),
          orderRank: mapping.orderRank,
          cellsByReturnId: {},
        };
        rowMap.set(mapping.canonicalId, entry);
      } else {
        if (mapping.label) entry.label = mapping.label;
        if (line.isSubtotal) entry.isSubtotal = true;
      }
      entry.cellsByReturnId[stmt.returnId] = line;
    }
  }

  const ordered = Array.from(rowMap.values()).sort((a, b) => a.orderRank - b.orderRank);

  return ordered.map((entry) => {
    const cellsByReturnId: Record<string, CashFlowLineItem | null> = {};
    const bases: string[] = [];
    const notes: string[] = [];

    for (const stmt of statements) {
      const cell = entry.cellsByReturnId[stmt.returnId] ?? null;
      cellsByReturnId[stmt.returnId] = cell;
      if (cell) {
        bases.push(`${stmt.financialYear}: ${cell.basis}`);
        if (cell.assumptionNote) {
          notes.push(
            statements.length > 1
              ? `${stmt.financialYear}: ${cell.assumptionNote}`
              : cell.assumptionNote
          );
        }
      }
    }

    const uniqueBases = Array.from(
      new Set(
        statements
          .map((s) => cellsByReturnId[s.returnId]?.basis)
          .filter((b): b is CashFlowLineItem['basis'] => Boolean(b))
      )
    );
    const basisSummary =
      uniqueBases.length === 1
        ? uniqueBases[0]
        : bases.length > 0
        ? bases.join(' | ')
        : 'Not available';

    const uniqueNotes = Array.from(
      new Set(
        statements
          .map((s) => cellsByReturnId[s.returnId]?.assumptionNote)
          .filter((n): n is string => Boolean(n))
      )
    );
    const notesSummary =
      uniqueNotes.length === 1
        ? uniqueNotes[0]
        : notes.join(' | ');

    return {
      canonicalId: entry.canonicalId,
      section: entry.section,
      label: entry.label,
      isSubtotal: entry.isSubtotal,
      cellsByReturnId,
      basisSummary,
      notesSummary,
    };
  });
}

