import * as XLSX from 'xlsx';
import type {
  DynamicExpenseRow,
  DynamicTableRecord,
  ExtractedField,
  FieldStatus,
  ParsedReturn,
  ReturnMetadata,
  SectionAvailability,
  SourceMappingRow,
  TaxComputationItem,
  WearAndTearClassRow,
} from '../types/ura';

export interface FieldDescriptor {
  key: string;
  label: string;
  section: string;
  subsection: string;
  ids: string[];
}

export const STANDARD_FIELD_CATALOG: FieldDescriptor[] = [
  // ================= SECTION E: BALANCE SHEET - APPLICATION OF FUNDS =================
  { key: 'appFundLandBuild', label: 'Land and Buildings', section: 'Balance Sheet', subsection: 'Fixed Assets', ids: ['appFundLandBuild'] },
  { key: 'appFundPlantMach', label: 'Plant and Machinery', section: 'Balance Sheet', subsection: 'Fixed Assets', ids: ['appFundPlantMach'] },
  { key: 'appFundMotorVeh', label: 'Motor Vehicles', section: 'Balance Sheet', subsection: 'Fixed Assets', ids: ['appFundMotorVeh'] },
  { key: 'appFundFurnFixture', label: 'Furniture and Fixtures', section: 'Balance Sheet', subsection: 'Fixed Assets', ids: ['appFundFurnFixture'] },
  { key: 'appFundOthrDeprAssets', label: 'Other Depreciable Fixed Assets', section: 'Balance Sheet', subsection: 'Fixed Assets', ids: ['appFundOthrDeprAssets'] },
  { key: 'appFundIntangAssets', label: 'Intangible Assets', section: 'Balance Sheet', subsection: 'Fixed Assets', ids: ['appFundIntangAssets'] },
  { key: 'appFundTotFixedAsset', label: 'Total Fixed Assets (Gross Cost)', section: 'Balance Sheet', subsection: 'Fixed Assets', ids: ['appFundTotFixedAsset'] },
  { key: 'appFundDepreciation', label: 'Less: Accumulated Depreciation', section: 'Balance Sheet', subsection: 'Fixed Assets', ids: ['appFundDepreciation'] },
  { key: 'appFundDeprNetValFixAsset', label: 'Net Book Value of Fixed Assets', section: 'Balance Sheet', subsection: 'Fixed Assets', ids: ['appFundDeprNetValFixAsset'] },

  { key: 'appFundEquityShare', label: 'Investments - Equity Shares', section: 'Balance Sheet', subsection: 'Investments', ids: ['appFundEquityShare'] },
  { key: 'appFundDebentures', label: 'Investments - Debentures / Bonds', section: 'Balance Sheet', subsection: 'Investments', ids: ['appFundDebentures'] },
  { key: 'appFundFixDeposit', label: 'Investments - Fixed Deposits', section: 'Balance Sheet', subsection: 'Investments', ids: ['appFundFixDeposit'] },
  { key: 'appFundGovSec', label: 'Investments - Government Securities', section: 'Balance Sheet', subsection: 'Investments', ids: ['appFundGovSec'] },
  { key: 'appFundOthrInvest', label: 'Other Investments', section: 'Balance Sheet', subsection: 'Investments', ids: ['appFundOthrInvest'] },
  { key: 'appFundTotalInvest', label: 'Total Investments', section: 'Balance Sheet', subsection: 'Investments', ids: ['appFundTotalInvest'] },

  { key: 'appFundInvntrStores', label: 'Inventory - Stores & Spares', section: 'Balance Sheet', subsection: 'Current Assets - Inventory', ids: ['appFundInvntrStores'] },
  { key: 'appFundRawMtrlInvntry', label: 'Inventory - Raw Materials', section: 'Balance Sheet', subsection: 'Current Assets - Inventory', ids: ['appFundRawMtrlInvntry'] },
  { key: 'appFundStockInProgress', label: 'Inventory - Work in Progress', section: 'Balance Sheet', subsection: 'Current Assets - Inventory', ids: ['appFundStockInProgress'] },
  { key: 'appFundTradeGoods', label: 'Inventory - Finished / Trade Goods', section: 'Balance Sheet', subsection: 'Current Assets - Inventory', ids: ['appFundTradeGoods'] },
  { key: 'appFundTotalInventory', label: 'Total Inventory', section: 'Balance Sheet', subsection: 'Current Assets', ids: ['appFundTotalInventory'] },

  { key: 'accontReceivableOverSixMonth', label: 'Trade Receivables / Debtors', section: 'Balance Sheet', subsection: 'Current Assets - Receivables', ids: ['accontReceivableOverSixMonth'] },
  { key: 'accontReceivablePrePymt', label: 'Prepayments', section: 'Balance Sheet', subsection: 'Current Assets - Receivables', ids: ['accontReceivablePrePymt'] },
  { key: 'accontReceivableOthers', label: 'Other Receivables', section: 'Balance Sheet', subsection: 'Current Assets - Receivables', ids: ['accontReceivableOthers'] },
  { key: 'appFundAcntRcvble', label: 'Total Trade Receivables / Debtors', section: 'Balance Sheet', subsection: 'Current Assets', ids: ['appFundAcntRcvble'] },

  { key: 'appFundBankBalance', label: 'Cash at Bank', section: 'Balance Sheet', subsection: 'Current Assets - Cash & Bank', ids: ['appFundBankBalance'] },
  { key: 'appFundCashInHand', label: 'Cash in Hand', section: 'Balance Sheet', subsection: 'Current Assets - Cash & Bank', ids: ['appFundCashInHand'] },
  { key: 'appFundTotBalAvailable', label: 'Total Cash and Bank Balances', section: 'Balance Sheet', subsection: 'Current Assets', ids: ['appFundTotBalAvailable'] },
  { key: 'appFundOthrCurrAsset', label: 'Other Current Assets', section: 'Balance Sheet', subsection: 'Current Assets', ids: ['appFundOthrCurrAsset'] },
  { key: 'appFundTotCurrAsset', label: 'Total Current Assets', section: 'Balance Sheet', subsection: 'Current Assets', ids: ['appFundTotCurrAsset'] },

  { key: 'appFundAdvncLoansSubsidiary', label: 'Advances & Loans to Subsidiaries', section: 'Balance Sheet', subsection: 'Loans & Advances', ids: ['appFundAdvncLoansSubsidiary'] },
  { key: 'appFundAdvncRecvrble', label: 'Advances Recoverable in Cash or Kind', section: 'Balance Sheet', subsection: 'Loans & Advances', ids: ['appFundAdvncRecvrble'] },
  { key: 'appFundDeposits', label: 'Security & Other Deposits', section: 'Balance Sheet', subsection: 'Loans & Advances', ids: ['appFundDeposits'] },
  { key: 'appFundAdvncsToOthrs', label: 'Advances to Others', section: 'Balance Sheet', subsection: 'Loans & Advances', ids: ['appFundAdvncsToOthrs'] },
  { key: 'appFundBalWithRevnAuth', label: 'Balance with Revenue Authorities', section: 'Balance Sheet', subsection: 'Loans & Advances', ids: ['appFundBalWithRevnAuth'] },
  { key: 'appFundTotLoanAdvncs', label: 'Total Loans and Advances', section: 'Balance Sheet', subsection: 'Loans & Advances', ids: ['appFundTotLoanAdvncs'] },
  { key: 'appFundTotCurrAsstLoanAdvncs', label: 'Total Current Assets, Loans & Advances', section: 'Balance Sheet', subsection: 'Current Assets', ids: ['appFundTotCurrAsstLoanAdvncs'] },

  { key: 'appFundSundryCrdtrs', label: 'Trade Payables / Sundry Creditors', section: 'Balance Sheet', subsection: 'Current Liabilities & Provisions', ids: ['appFundSundryCrdtrs'] },
  { key: 'appFundLiabLeasedAsset', label: 'Liability for Leased Assets', section: 'Balance Sheet', subsection: 'Current Liabilities & Provisions', ids: ['appFundLiabLeasedAsset'] },
  { key: 'appFundIntrAcrdOnLeasAset', label: 'Interest Accrued on Leased Assets', section: 'Balance Sheet', subsection: 'Current Liabilities & Provisions', ids: ['appFundIntrAcrdOnLeasAset'] },
  { key: 'appFundOthrCurrLiab', label: 'Other Current Liabilities', section: 'Balance Sheet', subsection: 'Current Liabilities & Provisions', ids: ['appFundOthrCurrLiab'] },
  { key: 'appFundUnpaidMatured', label: 'Unpaid / Matured Liabilities', section: 'Balance Sheet', subsection: 'Current Liabilities & Provisions', ids: ['appFundUnpaidMatured'] },
  { key: 'appFundTotCurrLiab', label: 'Total Current Liabilities', section: 'Balance Sheet', subsection: 'Current Liabilities & Provisions', ids: ['appFundTotCurrLiab'] },

  { key: 'appFundProvisionForIT', label: 'Provision for Income Tax', section: 'Balance Sheet', subsection: 'Provisions', ids: ['appFundProvisionForIT'] },
  { key: 'appFundProvBadDebt', label: 'Provision for Bad & Doubtful Debts', section: 'Balance Sheet', subsection: 'Provisions', ids: ['appFundProvBadDebt'] },
  { key: 'appFundProvDividend', label: 'Provision for Proposed Dividend', section: 'Balance Sheet', subsection: 'Provisions', ids: ['appFundProvDividend'] },
  { key: 'appFundOthrProvision', label: 'Other Provisions', section: 'Balance Sheet', subsection: 'Provisions', ids: ['appFundOthrProvision'] },
  { key: 'appFundTotalProvision', label: 'Total Provisions', section: 'Balance Sheet', subsection: 'Provisions', ids: ['appFundTotalProvision'] },
  { key: 'appFundTotCurrLiabProvision', label: 'Total Current Liabilities and Provisions', section: 'Balance Sheet', subsection: 'Current Liabilities & Provisions', ids: ['appFundTotCurrLiabProvision'] },

  { key: 'appFundNetCurrAsset', label: 'Net Current Assets (Working Capital)', section: 'Balance Sheet', subsection: 'Net Assets Summary', ids: ['appFundNetCurrAsset'] },
  { key: 'appFundDefrdTaxAsset', label: 'Deferred Tax Assets', section: 'Balance Sheet', subsection: 'Net Assets Summary', ids: ['appFundDefrdTaxAsset'] },
  { key: 'appFundTotApplicationFund', label: 'Total Application of Funds (Net Assets)', section: 'Balance Sheet', subsection: 'Net Assets Summary', ids: ['appFundTotApplicationFund'] },

  // ================= SECTION E: BALANCE SHEET - SOURCE OF FUNDS =================
  { key: 'srcFundShareIssuedSubPaid', label: 'Issued, Subscribed & Paid-up Share Capital', section: 'Balance Sheet', subsection: 'Shareholder Funds', ids: ['srcFundShareIssuedSubPaid'] },
  { key: 'srcFundAdditionalShares', label: 'Additional Share Capital / Share Application', section: 'Balance Sheet', subsection: 'Shareholder Funds', ids: ['srcFundAdditionalShares'] },
  { key: 'srcFundTotalShareCapital', label: 'Total Share Capital', section: 'Balance Sheet', subsection: 'Shareholder Funds', ids: ['srcFundTotalShareCapital'] },
  { key: 'scrFundPremiumAccount', label: 'Share Premium Account', section: 'Balance Sheet', subsection: 'Reserves & Surplus', ids: ['scrFundPremiumAccount'] },
  { key: 'srcFundCapitalResrve', label: 'Capital Reserve', section: 'Balance Sheet', subsection: 'Reserves & Surplus', ids: ['srcFundCapitalResrve'] },
  { key: 'scrFundCapitalRedemption', label: 'Capital Redemption Reserve', section: 'Balance Sheet', subsection: 'Reserves & Surplus', ids: ['scrFundCapitalRedemption'] },
  { key: 'scrFundStatutoryReserve', label: 'Statutory Reserve', section: 'Balance Sheet', subsection: 'Reserves & Surplus', ids: ['scrFundStatutoryReserve'] },
  { key: 'srcFundRevalResrve', label: 'Revaluation Reserve', section: 'Balance Sheet', subsection: 'Reserves & Surplus', ids: ['srcFundRevalResrve'] },
  { key: 'srcFundTransResrve', label: 'Translation / Other Reserve', section: 'Balance Sheet', subsection: 'Reserves & Surplus', ids: ['srcFundTransResrve'] },
  { key: 'srcFundAnyOthResrve', label: 'Any Other Reserves', section: 'Balance Sheet', subsection: 'Reserves & Surplus', ids: ['srcFundAnyOthResrve'] },
  { key: 'scrGenReserve', label: 'General Reserve', section: 'Balance Sheet', subsection: 'Reserves & Surplus', ids: ['scrGenReserve'] },
  { key: 'scrFundProfitLoss', label: 'Retained Earnings / Profit & Loss Balance', section: 'Balance Sheet', subsection: 'Reserves & Surplus', ids: ['scrFundProfitLoss'] },
  { key: 'srcFundTotalReserve', label: 'Total Reserves and Surplus', section: 'Balance Sheet', subsection: 'Reserves & Surplus', ids: ['srcFundTotalReserve'] },
  { key: 'srcFundTotFund', label: 'Total Shareholder Funds (Equity)', section: 'Balance Sheet', subsection: 'Shareholder Funds', ids: ['srcFundTotFund'] },

  { key: 'srcFundScrdLoanFrmBank', label: 'Secured Loans from Banks', section: 'Balance Sheet', subsection: 'Loan Funds', ids: ['srcFundScrdLoanFrmBank'] },
  { key: 'srcFundScrdLoanFrmOthers', label: 'Secured Loans from Others', section: 'Balance Sheet', subsection: 'Loan Funds', ids: ['srcFundScrdLoanFrmOthers'] },
  { key: 'srcFundScrdDebt', label: 'Secured Debentures / Debt', section: 'Balance Sheet', subsection: 'Loan Funds', ids: ['srcFundScrdDebt'] },
  { key: 'scrFundScrdDueRelParties', label: 'Secured Loans Due to Related Parties', section: 'Balance Sheet', subsection: 'Loan Funds', ids: ['scrFundScrdDueRelParties'] },
  { key: 'srcFundScrdTot', label: 'Total Secured Loans', section: 'Balance Sheet', subsection: 'Loan Funds', ids: ['srcFundScrdTot'] },
  { key: 'srcFundUnScrdLoanFrmBank', label: 'Unsecured Loans from Banks', section: 'Balance Sheet', subsection: 'Loan Funds', ids: ['srcFundUnScrdLoanFrmBank'] },
  { key: 'srcFundUnScrdLoanFrmOthers', label: 'Unsecured Loans from Others', section: 'Balance Sheet', subsection: 'Loan Funds', ids: ['srcFundUnScrdLoanFrmOthers'] },
  { key: 'srcFundUnScrdCreditorLoan', label: 'Unsecured Creditor / Director Loans', section: 'Balance Sheet', subsection: 'Loan Funds', ids: ['srcFundUnScrdCreditorLoan'] },
  { key: 'scrFundUnScrdDueRelParties', label: 'Unsecured Loans Due to Related Parties', section: 'Balance Sheet', subsection: 'Loan Funds', ids: ['scrFundUnScrdDueRelParties'] },
  { key: 'srcFundUnScrdTot', label: 'Total Unsecured Loans', section: 'Balance Sheet', subsection: 'Loan Funds', ids: ['srcFundUnScrdTot'] },
  { key: 'srcFundTotLoanFund', label: 'Total Loan Funds', section: 'Balance Sheet', subsection: 'Loan Funds', ids: ['srcFundTotLoanFund'] },
  { key: 'srcFundDfrdTaxLiability', label: 'Deferred Tax Liabilities', section: 'Balance Sheet', subsection: 'Loan & Deferred Tax Liabilities', ids: ['srcFundDfrdTaxLiability'] },
  { key: 'srcFundSourceOfFund', label: 'Total Source of Funds (Equity & Long-Term Liabilities)', section: 'Balance Sheet', subsection: 'Source of Funds Summary', ids: ['srcFundSourceOfFund'] },

  // ================= SECTION F: PROFIT AND LOSS ACCOUNT =================
  { key: 'prftLossCrdtSales', label: 'Sales of Goods / Services', section: 'Profit and Loss', subsection: 'Revenue', ids: ['prftLossCrdtSales'] },
  { key: 'prftLossCrdtGrossRcpt', label: 'Other Gross Receipts', section: 'Profit and Loss', subsection: 'Revenue', ids: ['prftLossCrdtGrossRcpt'] },
  { key: 'prftLossCrdtTotSales', label: 'Total Sales and Gross Receipts', section: 'Profit and Loss', subsection: 'Revenue', ids: ['prftLossCrdtTotSales'] },

  { key: 'prftLossRawMat', label: 'Opening Stock - Raw Materials', section: 'Profit and Loss', subsection: 'Cost of Sales', ids: ['prftLossRawMat'] },
  { key: 'prftLossWorkInProg', label: 'Opening Stock - Work in Progress', section: 'Profit and Loss', subsection: 'Cost of Sales', ids: ['prftLossWorkInProg'] },
  { key: 'prftLossTradManGoods', label: 'Opening Stock - Finished / Trade Goods', section: 'Profit and Loss', subsection: 'Cost of Sales', ids: ['prftLossTradManGoods'] },
  { key: 'prftLossOpenStock', label: 'Total Opening Stock', section: 'Profit and Loss', subsection: 'Cost of Sales', ids: ['prftLossOpenStock'] },
  { key: 'prftLossLocalPrchs', label: 'Local Purchases', section: 'Profit and Loss', subsection: 'Cost of Sales', ids: ['prftLossLocalPrchs'] },
  { key: 'prftLossImports', label: 'Imported Purchases', section: 'Profit and Loss', subsection: 'Cost of Sales', ids: ['prftLossImports'] },
  { key: 'prftLossTotalPrchs', label: 'Total Purchases', section: 'Profit and Loss', subsection: 'Cost of Sales', ids: ['prftLossTotalPrchs'] },
  { key: 'prftLossDirWages', label: 'Direct Wages', section: 'Profit and Loss', subsection: 'Cost of Sales', ids: ['prftLossDirWages'] },
  { key: 'prftLossDirExpenses', label: 'Direct Expenses', section: 'Profit and Loss', subsection: 'Cost of Sales', ids: ['prftLossDirExpenses'] },
  { key: 'prftLossTotDirCosts', label: 'Total Direct Costs', section: 'Profit and Loss', subsection: 'Cost of Sales', ids: ['prftLossTotDirCosts'] },
  { key: 'prftLossFactRent', label: 'Factory Rent', section: 'Profit and Loss', subsection: 'Cost of Sales', ids: ['prftLossFactRent'] },
  { key: 'prftLossFactRate', label: 'Factory Rates & Taxes', section: 'Profit and Loss', subsection: 'Cost of Sales', ids: ['prftLossFactRate'] },
  { key: 'prftLossFuelPower', label: 'Factory Fuel & Power', section: 'Profit and Loss', subsection: 'Cost of Sales', ids: ['prftLossFuelPower'] },
  { key: 'prftLossInDirWages', label: 'Indirect Wages', section: 'Profit and Loss', subsection: 'Cost of Sales', ids: ['prftLossInDirWages'] },
  { key: 'prftLossConsumables', label: 'Factory Consumables', section: 'Profit and Loss', subsection: 'Cost of Sales', ids: ['prftLossConsumables'] },
  { key: 'prftLossFactDepr', label: 'Factory Depreciation', section: 'Profit and Loss', subsection: 'Cost of Sales', ids: ['prftLossFactDepr'] },
  { key: 'prftLossOthrFactOverHead', label: 'Other Factory Overheads', section: 'Profit and Loss', subsection: 'Cost of Sales', ids: ['prftLossOthrFactOverHead'] },
  { key: 'prftLossTotFactOverHead', label: 'Total Factory Overheads', section: 'Profit and Loss', subsection: 'Cost of Sales', ids: ['prftLossTotFactOverHead'] },
  { key: 'prftLossClsRawMat', label: 'Closing Stock - Raw Materials', section: 'Profit and Loss', subsection: 'Cost of Sales', ids: ['prftLossClsRawMat'] },
  { key: 'prftLossClsWorkInProg', label: 'Closing Stock - Work in Progress', section: 'Profit and Loss', subsection: 'Cost of Sales', ids: ['prftLossClsWorkInProg'] },
  { key: 'prftLossClsTradManGoods', label: 'Closing Stock - Finished / Trade Goods', section: 'Profit and Loss', subsection: 'Cost of Sales', ids: ['prftLossClsTradManGoods'] },
  { key: 'prftLossClsStock', label: 'Total Closing Stock', section: 'Profit and Loss', subsection: 'Cost of Sales', ids: ['prftLossClsStock'] },
  { key: 'prftLossCostofSales', label: 'Cost of Sales', section: 'Profit and Loss', subsection: 'Cost of Sales', ids: ['prftLossCostofSales'] },
  { key: 'prftLossGrossProfit', label: 'Gross Profit', section: 'Profit and Loss', subsection: 'Gross Profit', ids: ['prftLossGrossProfit'] },

  { key: 'prftLossIntInsideUgnd', label: 'Interest Income Inside Uganda', section: 'Profit and Loss', subsection: 'Other Income', ids: ['prftLossIntInsideUgnd'] },
  { key: 'prftLossIntOutsideUgnd', label: 'Interest Income Outside Uganda', section: 'Profit and Loss', subsection: 'Other Income', ids: ['prftLossIntOutsideUgnd'] },
  { key: 'prftLossDividend', label: 'Dividend Income', section: 'Profit and Loss', subsection: 'Other Income', ids: ['prftLossDividend'] },
  { key: 'prftLossOthrCommission', label: 'Commission Income', section: 'Profit and Loss', subsection: 'Other Income', ids: ['prftLossOthrCommission'] },
  { key: 'prftLossOthrNetTrade', label: 'Net Trading Other Income', section: 'Profit and Loss', subsection: 'Other Income', ids: ['prftLossOthrNetTrade'] },
  { key: 'prftLossOtherReceipt', label: 'Other Receipts', section: 'Profit and Loss', subsection: 'Other Income', ids: ['prftLossOtherReceipt'] },
  { key: 'prftLossOthrRealizedGain', label: 'Realized Foreign Exchange Gain', section: 'Profit and Loss', subsection: 'Other Income', ids: ['prftLossOthrRealizedGain'] },
  { key: 'prftLossOthrUnRealizedGain', label: 'Unrealized Foreign Exchange Gain', section: 'Profit and Loss', subsection: 'Other Income', ids: ['prftLossOthrUnRealizedGain'] },
  { key: 'prftLossDispDeprcbleProfit', label: 'Profit on Disposal of Depreciable Assets', section: 'Profit and Loss', subsection: 'Other Income', ids: ['prftLossDispDeprcbleProfit'] },
  { key: 'prftLossOthrProvBadDebts', label: 'Bad Debts Provision Written Back', section: 'Profit and Loss', subsection: 'Other Income', ids: ['prftLossOthrProvBadDebts'] },
  { key: 'prftLossOtherTotalIncm', label: 'Total Other Income', section: 'Profit and Loss', subsection: 'Other Income', ids: ['prftLossOtherTotalIncm'] },

  { key: 'prftLossAdvertisement', label: 'Advertisement', section: 'Profit and Loss', subsection: 'Operating Expenses', ids: ['prftLossAdvertisement'] },
  { key: 'prftLossAuditExp', label: 'Audit & Accountancy Fees', section: 'Profit and Loss', subsection: 'Operating Expenses', ids: ['prftLossAuditExp'] },
  { key: 'prftLossBadDebts', label: 'Bad Debts Written Off', section: 'Profit and Loss', subsection: 'Operating Expenses', ids: ['prftLossBadDebts'] },
  { key: 'prftLossCommission', label: 'Commission Paid', section: 'Profit and Loss', subsection: 'Operating Expenses', ids: ['prftLossCommission'] },
  { key: 'prftLossCompExp', label: 'Computer & IT Expenses', section: 'Profit and Loss', subsection: 'Operating Expenses', ids: ['prftLossCompExp'] },
  { key: 'prftLossConsumptnStores', label: 'Consumption of Stores & Spares', section: 'Profit and Loss', subsection: 'Operating Expenses', ids: ['prftLossConsumptnStores'] },
  { key: 'prftLossConveyanceExp', label: 'Conveyance Expenses', section: 'Profit and Loss', subsection: 'Operating Expenses', ids: ['prftLossConveyanceExp'] },
  { key: 'prftLossDonations', label: 'Donations', section: 'Profit and Loss', subsection: 'Operating Expenses', ids: ['prftLossDonations'] },
  { key: 'prftLossEntrtnmnt', label: 'Entertainment', section: 'Profit and Loss', subsection: 'Operating Expenses', ids: ['prftLossEntrtnmnt'] },
  { key: 'prftLossFreightTrnsprt', label: 'Freight, Transport and Fuel', section: 'Profit and Loss', subsection: 'Operating Expenses', ids: ['prftLossFreightTrnsprt'] },
  { key: 'prftLossGift', label: 'Gifts', section: 'Profit and Loss', subsection: 'Operating Expenses', ids: ['prftLossGift'] },
  { key: 'prftLossHotelExp', label: 'Hotel, Boarding & Lodging', section: 'Profit and Loss', subsection: 'Operating Expenses', ids: ['prftLossHotelExp'] },
  { key: 'prftLossLegalExp', label: 'Legal & Professional Charges', section: 'Profit and Loss', subsection: 'Operating Expenses', ids: ['prftLossLegalExp'] },
  { key: 'prftLossPowerFuel', label: 'Utilities (Power & Fuel)', section: 'Profit and Loss', subsection: 'Operating Expenses', ids: ['prftLossPowerFuel'] },
  { key: 'prftLossProvDoubtDebts', label: 'Provision for Doubtful Debts', section: 'Profit and Loss', subsection: 'Operating Expenses', ids: ['prftLossProvDoubtDebts'] },
  { key: 'prftLossRentRates', label: 'Rent & Rates', section: 'Profit and Loss', subsection: 'Operating Expenses', ids: ['prftLossRentRates'] },
  { key: 'prftLossOperateRates', label: 'Operating Rates & Taxes', section: 'Profit and Loss', subsection: 'Operating Expenses', ids: ['prftLossOperateRates'] },
  { key: 'prftLossReprBuildng', label: 'Repairs & Maintenance - Buildings', section: 'Profit and Loss', subsection: 'Operating Expenses', ids: ['prftLossReprBuildng'] },
  { key: 'prftLossReprMachnry', label: 'Repairs & Maintenance - Machinery', section: 'Profit and Loss', subsection: 'Operating Expenses', ids: ['prftLossReprMachnry'] },
  { key: 'prftLossSalesPromotn', label: 'Sales Promotion', section: 'Profit and Loss', subsection: 'Operating Expenses', ids: ['prftLossSalesPromotn'] },
  { key: 'prftLossStaffWelfrExp', label: 'Staff Welfare Expenses', section: 'Profit and Loss', subsection: 'Operating Expenses', ids: ['prftLossStaffWelfrExp'] },
  { key: 'prftLossPreOpExpense', label: 'Pre-Operational Expenses', section: 'Profit and Loss', subsection: 'Operating Expenses', ids: ['prftLossPreOpExpense'] },
  { key: 'prftLossStationaryPrint', label: 'Stationery and Printing', section: 'Profit and Loss', subsection: 'Operating Expenses', ids: ['prftLossStationaryPrint'] },
  { key: 'prftLossSubsAllownce', label: 'Subsistence Allowance', section: 'Profit and Loss', subsection: 'Operating Expenses', ids: ['prftLossSubsAllownce'] },
  { key: 'prftLossTelePhnExp', label: 'Telephone & Communication', section: 'Profit and Loss', subsection: 'Operating Expenses', ids: ['prftLossTelePhnExp'] },
  { key: 'prftLossTrainingExpd', label: 'Training Expenses', section: 'Profit and Loss', subsection: 'Operating Expenses', ids: ['prftLossTrainingExpd'] },
  { key: 'prftLossTravelExp', label: 'Travel Expenses', section: 'Profit and Loss', subsection: 'Operating Expenses', ids: ['prftLossTravelExp'] },
  { key: 'prftLossWorkShopConfExp', label: 'Workshops & Conferences', section: 'Profit and Loss', subsection: 'Operating Expenses', ids: ['prftLossWorkShopConfExp'] },
  { key: 'prftLossTotalOprtnlExp', label: 'Total Operating Expenses (Schedule F1)', section: 'Profit and Loss', subsection: 'Operating Expenses', ids: ['prftLossTotalOprtnlExp'] },
  { key: 'prftLossTotalOthrExpd', label: 'Total Other Expenses (Itemized Schedule)', section: 'Profit and Loss', subsection: 'Other Expenses', ids: ['total_prftLossOtherExpns_4', 'prftLossTotalOthrExpd'] },

  { key: 'prftLossDepreciation', label: 'Accounting Depreciation (Admin / P&L)', section: 'Profit and Loss', subsection: 'Administrative & Employee Expenses', ids: ['prftLossDepreciation'] },
  { key: 'prftLossAssetDisposalLoss', label: 'Loss on Disposal of Assets', section: 'Profit and Loss', subsection: 'Administrative & Employee Expenses', ids: ['prftLossAssetDisposalLoss'] },
  { key: 'prftLossMgmtFee', label: 'Management Fees', section: 'Profit and Loss', subsection: 'Administrative & Employee Expenses', ids: ['prftLossMgmtFee'] },
  { key: 'prftLossScntificResrchExp', label: 'Scientific Research Expenditure', section: 'Profit and Loss', subsection: 'Administrative & Employee Expenses', ids: ['prftLossScntificResrchExp'] },
  { key: 'prftLossBasicSal', label: 'Basic Salaries and Wages', section: 'Profit and Loss', subsection: 'Administrative & Employee Expenses', ids: ['prftLossBasicSal'] },
  { key: 'prftLossBonus', label: 'Bonus', section: 'Profit and Loss', subsection: 'Administrative & Employee Expenses', ids: ['prftLossBonus'] },
  { key: 'prftLossMedicalRembrsmnt', label: 'Medical Reimbursements', section: 'Profit and Loss', subsection: 'Administrative & Employee Expenses', ids: ['prftLossMedicalRembrsmnt'] },
  { key: 'prftLossLeaveEncash', label: 'Leave Encashment', section: 'Profit and Loss', subsection: 'Administrative & Employee Expenses', ids: ['prftLossLeaveEncash'] },
  { key: 'prftLossLeaveTravelBenefit', label: 'Leave Travel Benefits', section: 'Profit and Loss', subsection: 'Administrative & Employee Expenses', ids: ['prftLossLeaveTravelBenefit'] },
  { key: 'prftLossHouseAllwnce', label: 'Housing Allowance', section: 'Profit and Loss', subsection: 'Administrative & Employee Expenses', ids: ['prftLossHouseAllwnce'] },
  { key: 'prftLossRetrmntFund', label: 'Retirement / NSSF Fund Contributions', section: 'Profit and Loss', subsection: 'Administrative & Employee Expenses', ids: ['prftLossRetrmntFund'] },
  { key: 'prftLossOtherFund', label: 'Other Staff Funds', section: 'Profit and Loss', subsection: 'Administrative & Employee Expenses', ids: ['prftLossOtherFund'] },
  { key: 'prftLossOtherBenefits', label: 'Other Staff Benefits', section: 'Profit and Loss', subsection: 'Administrative & Employee Expenses', ids: ['prftLossOtherBenefits'] },
  { key: 'prftLossTotalCompenstn', label: 'Total Employee Compensation', section: 'Profit and Loss', subsection: 'Administrative & Employee Expenses', ids: ['prftLossTotalCompenstn'] },
  { key: 'prftLossTotalAdminExp', label: 'Total Administrative Expenses', section: 'Profit and Loss', subsection: 'Administrative & Employee Expenses', ids: ['prftLossTotalAdminExp'] },

  { key: 'prftLossInterestExp', label: 'Interest Expense', section: 'Profit and Loss', subsection: 'Financial Expenses', ids: ['prftLossInterestExp'] },
  { key: 'prftLossBankCharges', label: 'Bank Charges', section: 'Profit and Loss', subsection: 'Financial Expenses', ids: ['prftLossBankCharges'] },
  { key: 'prftLossCommitmntFees', label: 'Commitment Fees', section: 'Profit and Loss', subsection: 'Financial Expenses', ids: ['prftLossCommitmntFees'] },
  { key: 'prftLossInsurance', label: 'Insurance Expense', section: 'Profit and Loss', subsection: 'Financial Expenses', ids: ['prftLossInsurance'] },
  { key: 'prftLossRealExchng', label: 'Realized Foreign Exchange Loss', section: 'Profit and Loss', subsection: 'Financial Expenses', ids: ['prftLossRealExchng'] },
  { key: 'prftLossUnRealExchng', label: 'Unrealized Foreign Exchange Loss', section: 'Profit and Loss', subsection: 'Financial Expenses', ids: ['prftLossUnRealExchng'] },
  { key: 'prftLossTotalFinclExp', label: 'Total Financial Expenses', section: 'Profit and Loss', subsection: 'Financial Expenses', ids: ['prftLossTotalFinclExp'] },

  { key: 'prftLossProfitBfrTax', label: 'Profit / (Loss) Before Tax', section: 'Profit and Loss', subsection: 'Profit & Appropriations', ids: ['prftLossProfitBfrTax'] },
  { key: 'prftLossProvIncmTax', label: 'Income Tax Expense / Provision', section: 'Profit and Loss', subsection: 'Profit & Appropriations', ids: ['prftLossProvIncmTax'] },
  { key: 'prftLossProfitAfterTax', label: 'Profit / (Loss) After Tax', section: 'Profit and Loss', subsection: 'Profit & Appropriations', ids: ['prftLossProfitAfterTax'] },
  { key: 'prftLossPropsdDividend', label: 'Proposed Dividends', section: 'Profit and Loss', subsection: 'Profit & Appropriations', ids: ['prftLossPropsdDividend'] },
  { key: 'prftLossProfitAfterTaxDiv', label: 'Profit After Tax and Dividends', section: 'Profit and Loss', subsection: 'Profit & Appropriations', ids: ['prftLossProfitAfterTaxDiv'] },
  { key: 'prftLossBalProfitBfwd', label: 'Profit / (Loss) Brought Forward', section: 'Profit and Loss', subsection: 'Profit & Appropriations', ids: ['prftLossBalProfitBfwd'] },
  { key: 'prftLossNetBalance', label: 'Net Profit / (Loss) Carried Forward', section: 'Profit and Loss', subsection: 'Profit & Appropriations', ids: ['prftLossNetBalance'] },

  // ================= SECTION C & H: TAX LIABILITY & ASSESSMENT =================
  { key: 'chrgIncmTaxAsetBusiness', label: 'Section C: Chargeable Business Income', section: 'Tax Liability', subsection: 'Section C - Chargeable Income', ids: ['chrgIncmTaxAsetBusiness'] },
  { key: 'chrgIncmTaxAsetBsnsTaxRate', label: 'Section C: Business Income Tax Rate (%)', section: 'Tax Liability', subsection: 'Section C - Chargeable Income', ids: ['chrgIncmTaxAsetBsnsTaxRate'] },
  { key: 'chrgIncmTaxAsetBsnsTaxAmnt', label: 'Section C: Tax Amount on Business Income', section: 'Tax Liability', subsection: 'Section C - Chargeable Income', ids: ['chrgIncmTaxAsetBsnsTaxAmnt'] },
  { key: 'chrgIncmTaxAsetLossAmnt', label: 'Section C: Total Chargeable Income / (Loss)', section: 'Tax Liability', subsection: 'Section C - Summary', ids: ['chrgIncmTaxAsetLossAmnt'] },
  { key: 'chrgIncmTaxAsetLossTaxAmnt', label: 'Section C: Tax on Total Chargeable Income', section: 'Tax Liability', subsection: 'Section C - Summary', ids: ['chrgIncmTaxAsetLossTaxAmnt'] },
  { key: 'chrgIncmTaxAsetLossSec151', label: 'Section C: Less Section 151 Penalty', section: 'Tax Liability', subsection: 'Section C - Summary', ids: ['chrgIncmTaxAsetLossSec151'] },
  { key: 'chrgIncmTaxAsetLossSec154', label: 'Section C: Less Section 154 Penalty', section: 'Tax Liability', subsection: 'Section C - Summary', ids: ['chrgIncmTaxAsetLossSec154'] },
  { key: 'chrgIncmTaxAsetLossSTaxAssed', label: 'Section C: Total Tax Assessed', section: 'Tax Liability', subsection: 'Section C - Summary', ids: ['chrgIncmTaxAsetLossSTaxAssed'] },

  { key: 'compuTaxLiaAggregateTaxLia', label: 'Section H: Aggregate Tax Liability', section: 'Tax Liability', subsection: 'Section H - Self Assessment', ids: ['compuTaxLiaAggregateTaxLia', 'incomeTaxNewlyAdded'] },
  { key: 'compuTaxLiaTotProvTax', label: 'Section H: Less Provisional Tax Paid', section: 'Tax Liability', subsection: 'Section H - Self Assessment', ids: ['total_compuOfTax_7', 'compuTaxLiaTotProvTax'] },
  { key: 'compuTaxLiaTaxWithHeld', label: 'Section H: Less Tax Withheld (WHT)', section: 'Tax Liability', subsection: 'Section H - Self Assessment', ids: ['compuTaxLiaTaxWithHeld'] },
  { key: 'schWthdGrossTax', label: 'Schedule: Total Withholding Tax Credit', section: 'Tax Liability', subsection: 'Section H - Self Assessment', ids: ['total_withholdingTaxTbl_7', 'schWthdGrossTax'] },
  { key: 'compuTaxLiaSelfAss', label: 'Section H: Less Self-Assessment Tax Paid', section: 'Tax Liability', subsection: 'Section H - Self Assessment', ids: ['compuTaxLiaSelfAss', 'incomeTaxSelfAssNewlyAdded'] },
  { key: 'compuTaxLiaTotTaxPaid', label: 'Section H: Total Tax Credits / Paid', section: 'Tax Liability', subsection: 'Section H - Self Assessment', ids: ['compuTaxLiaTotTaxPaid', 'incomeTaxTotalNewlyAdded'] },
  { key: 'incomeTaxPayableNewlyAdded', label: 'Section H: Net Tax Payable', section: 'Tax Liability', subsection: 'Section H - Self Assessment', ids: ['incomeTaxPayableNewlyAdded', 'compuTaxLiaAmtOfTaxPayable'] },
  { key: 'compuTaxLiaRefund', label: 'Section H: Tax Refundable', section: 'Tax Liability', subsection: 'Section H - Self Assessment', ids: ['compuTaxLiaRefund', 'incomeTaxRefundNewlyAdded'] },

  // ================= SCHEDULE 1: TAX COMPUTATION =================
  { key: 'profitLossBeforeTax', label: 'Profit / (Loss) Before Tax (per Accounts)', section: 'Tax Computation', subsection: 'Starting Point', ids: ['profitLossBeforeTax'] },
  { key: 'addDepreciation', label: 'Add: Accounting Depreciation', section: 'Tax Computation', subsection: 'Non-Allowable Additions', ids: ['addDepreciation'] },
  { key: 'entertainExpense', label: 'Add: Entertainment Expenses', section: 'Tax Computation', subsection: 'Non-Allowable Additions', ids: ['entertainmentExp', 'entertainExpense'] },
  { key: 'exmptIncmExpense', label: 'Add: Expenditure Relating to Exempt Income', section: 'Tax Computation', subsection: 'Non-Allowable Additions', ids: ['exmptIncmExpense'] },
  { key: 'lossDepreciateAsset', label: 'Add: Loss on Disposal of Depreciable Assets', section: 'Tax Computation', subsection: 'Non-Allowable Additions', ids: ['lossDepreciateAsset'] },
  { key: 'balancingChrg', label: 'Add: Balancing Charge', section: 'Tax Computation', subsection: 'Non-Allowable Additions', ids: ['balancingChrg'] },
  { key: 'donation', label: 'Add: Non-Allowable Donations', section: 'Tax Computation', subsection: 'Non-Allowable Additions', ids: ['donation'] },
  { key: 'provBadDebtCredited', label: 'Add: Provision for Bad Debts', section: 'Tax Computation', subsection: 'Non-Allowable Additions', ids: ['provBadDebtCredited'] },
  { key: 'addStrtUpCost', label: 'Add: Start-Up Costs Added Back', section: 'Tax Computation', subsection: 'Non-Allowable Additions', ids: ['addStrtUpCost'] },
  { key: 'unRealForiegnExcLoss', label: 'Add: Unrealized Foreign Exchange Loss', section: 'Tax Computation', subsection: 'Non-Allowable Additions', ids: ['unRealForiegnExcLoss'] },
  { key: 'insuranceExpense', label: 'Add: Insurance Business Expenses', section: 'Tax Computation', subsection: 'Non-Allowable Additions', ids: ['insuranceExpense'] },
  { key: 'miningExpense', label: 'Add: Mining Expenses', section: 'Tax Computation', subsection: 'Non-Allowable Additions', ids: ['miningExpense'] },
  { key: 'aprTotalExpns', label: 'Add: Total Apportioned Expenses', section: 'Tax Computation', subsection: 'Non-Allowable Additions', ids: ['aprTotalExpns'] },
  { key: 'othrNonAllowDeduct', label: 'Add: Other Non-Allowable Expenses (Schedule 1A)', section: 'Tax Computation', subsection: 'Non-Allowable Additions', ids: ['total_otherNonAllowbleExpns_4', 'othrNonAllowDeduct'] },
  { key: 'totAmtAdded', label: 'Total Additions (Non-Allowable Items)', section: 'Tax Computation', subsection: 'Non-Allowable Additions', ids: ['totAmtAdded'] },

  { key: 'exmptIncmLess', label: 'Less: Exempt Income', section: 'Tax Computation', subsection: 'Allowable Deductions', ids: ['exmptIncmLess'] },
  { key: 'insuranceIncm', label: 'Less: Insurance Business Income', section: 'Tax Computation', subsection: 'Allowable Deductions', ids: ['insuranceIncm'] },
  { key: 'miningIncm', label: 'Less: Mining Income', section: 'Tax Computation', subsection: 'Allowable Deductions', ids: ['miningIncm'] },
  { key: 'profitDepreciateAsset', label: 'Less: Profit on Disposal of Depreciable Assets', section: 'Tax Computation', subsection: 'Allowable Deductions', ids: ['profitDepreciateAsset'] },
  { key: 'capitalDeduct', label: 'Less: Capital Allowances / Wear & Tear Deduction', section: 'Tax Computation', subsection: 'Allowable Deductions', ids: ['capitalDeduct'] },
  { key: 'researchExpense', label: 'Less: Scientific Research Expenditure', section: 'Tax Computation', subsection: 'Allowable Deductions', ids: ['researchExpense'] },
  { key: 'unRealForiegnExcGain', label: 'Less: Unrealized Foreign Exchange Gain', section: 'Tax Computation', subsection: 'Allowable Deductions', ids: ['unRealForiegnExcGain'] },
  { key: 'provBadDebtsLess', label: 'Less: Bad Debts Written Back / Recovered', section: 'Tax Computation', subsection: 'Allowable Deductions', ids: ['provBadDebtsLess'] },
  { key: 'totalWithHeldIncm', label: 'Less: Final Withholding Tax Income', section: 'Tax Computation', subsection: 'Allowable Deductions', ids: ['totalWithHeldIncm'] },
  { key: 'totalOthrAllowDed', label: 'Less: Other Allowable Deductions (Schedule 1B)', section: 'Tax Computation', subsection: 'Allowable Deductions', ids: ['total_othrAllowbleDed_4', 'totalOthrAllowDed'] },
  { key: 'totDeduct', label: 'Total Deductions', section: 'Tax Computation', subsection: 'Allowable Deductions', ids: ['totDeduct'] },

  { key: 'adjDepreciateCapitl', label: 'Adjusted Business Income / (Loss) Before Capital Gains', section: 'Tax Computation', subsection: 'Adjusted Profit & Loss Relief', ids: ['adj_depreciate_capitl', 'adjDepreciateCapitl'] },
  { key: 'incmCapitalGain', label: 'Add: Capital Gains', section: 'Tax Computation', subsection: 'Adjusted Profit & Loss Relief', ids: ['incmCapitalGain'] },
  { key: 'capitalLoss', label: 'Less: Capital Losses', section: 'Tax Computation', subsection: 'Adjusted Profit & Loss Relief', ids: ['capitalLoss'] },
  { key: 'chrgIncProfitBsns', label: 'Total Business Income / (Loss) Before Prior Losses', section: 'Tax Computation', subsection: 'Adjusted Profit & Loss Relief', ids: ['chrgIncProfitBsns'] },
  { key: 'lossPrvsYear', label: 'Less: Assessed Losses Brought Forward', section: 'Tax Computation', subsection: 'Adjusted Profit & Loss Relief', ids: ['lossPrvsYear'] },
  { key: 'incmBsnsActvty', label: 'Chargeable Income from Business Activities', section: 'Tax Computation', subsection: 'Adjusted Profit & Loss Relief', ids: ['incmBsnsActvty'] },
  { key: 'lossCrdtFrwd', label: 'Assessed Tax Loss Carried Forward', section: 'Tax Computation', subsection: 'Adjusted Profit & Loss Relief', ids: ['lossCrdtFrwd'] },

  // ================= SCHEDULE 2: CAPITAL ALLOWANCE SUMMARY =================
  { key: 'initialAllowPlantMachine', label: 'Initial Allowance on Plant & Machinery (Part 1)', section: 'Wear and Tear', subsection: 'Schedule 2 Summary', ids: ['initialAllowPlantMachine'] },
  { key: 'depreciationAllowance', label: 'Wear and Tear Depreciation Allowance (Part 3)', section: 'Wear and Tear', subsection: 'Schedule 2 Summary', ids: ['depreciationAllowance'] },
  { key: 'initialAllowIndstryBuild', label: 'Initial Allowance on Industrial Buildings (Part 2)', section: 'Wear and Tear', subsection: 'Schedule 2 Summary', ids: ['initialAllowIndstryBuild'] },
  { key: 'indusBuildDed', label: 'Industrial Building Deduction (Part 2)', section: 'Wear and Tear', subsection: 'Schedule 2 Summary', ids: ['indusBuildDed'] },
  { key: 'startUpCostMain', label: 'Start-Up Costs Deduction (Part 4)', section: 'Wear and Tear', subsection: 'Schedule 2 Summary', ids: ['startUpCostMain'] },
  { key: 'intangibleAssets', label: 'Intangible Assets Deduction (Part 5)', section: 'Wear and Tear', subsection: 'Schedule 2 Summary', ids: ['intangibleAssets'] },
  { key: 'dedcOnAcquisition', label: 'Horticulture / Greenhouse Deduction (Part 6)', section: 'Wear and Tear', subsection: 'Schedule 2 Summary', ids: ['dedcOnAcquisition'] },
  { key: 'totalDedcAllow', label: 'Total Capital Allowances Deducted', section: 'Wear and Tear', subsection: 'Schedule 2 Summary', ids: ['totalDedcAllow'] },
  { key: 'miningInsurance', label: 'Mining & Insurance Capital Allowance', section: 'Wear and Tear', subsection: 'Schedule 2 Summary', ids: ['miningInsurance'] },
  { key: 'totalAllowance', label: 'Total Capital Allowances Claimed (Schedule 2)', section: 'Wear and Tear', subsection: 'Schedule 2 Summary', ids: ['totalAllowance'] },
];

export function parseNumericValue(raw: string | null | undefined): {
  value: number | null;
  status: FieldStatus;
  cleanedRaw: string;
} {
  const cleanedRaw = (raw ?? '').replace(/\u00a0/g, ' ').trim();
  if (cleanedRaw === '') {
    return { value: null, status: 'blank', cleanedRaw };
  }

  // URA exports and supporting schedules may format negatives in brackets,
  // include UGX labels, or use accounting suffixes such as "/-".
  let normalized = cleanedRaw
    .replace(/[\u2212\u2012\u2013\u2014]/g, '-')
    .replace(/^(?:UGX|UShs?)\s*:?\s*/i, '')
    .replace(/\s*(?:UGX|UShs?)$/i, '')
    .replace(/\s*\/-$/, '')
    .replace(/,/g, '')
    .replace(/\s+/g, '');
  const parentheticalNegative = /^\(.*\)$/.test(normalized);
  if (parentheticalNegative) normalized = normalized.slice(1, -1);
  if (normalized.startsWith('+')) normalized = normalized.slice(1);

  if (/^-?\d+(\.\d+)?$/.test(normalized)) {
    const parsedNumber = Number(normalized);
    const num = parentheticalNegative ? -Math.abs(parsedNumber) : parsedNumber;
    if (!Number.isFinite(num)) {
      return { value: null, status: 'not_extracted', cleanedRaw };
    }
    return {
      value: num,
      status: num === 0 ? 'zero' : 'reported',
      cleanedRaw,
    };
  }
  // A dash, blank marker, or unrecognised text is never silently treated as zero.
  return { value: null, status: 'not_extracted', cleanedRaw };
}

function cleanText(text: string | null | undefined): string {
  return (text ?? '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

function parseDmyDate(dmy: string): Date | null {
  const m = dmy.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  const year = Number(m[3]);
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
    return null;
  }
  return d;
}

export function deriveFinancialYearFromDates(
  periodFrom: string,
  periodTo: string,
  bsAsOn?: string,
  plLabel?: string
): { financialYear: string; sortDateIso: string } {
  const toDate = parseDmyDate(periodTo);
  const fromDate = parseDmyDate(periodFrom);

  if (toDate) {
    const toYear = toDate.getUTCFullYear();
    const toMonth = toDate.getUTCMonth() + 1; // 1..12
    const toDay = toDate.getUTCDate();
    const sortDateIso = `${toYear}-${String(toMonth).padStart(2, '0')}-${String(toDay).padStart(2, '0')}`;

    // Uganda fiscal year (July - June) or non-calendar split year
    if (toMonth <= 6) {
      const startYr = toYear - 1;
      return {
        financialYear: `${startYr}/${String(toYear).slice(-2)}`,
        sortDateIso,
      };
    }
    if (fromDate && fromDate.getUTCFullYear() === toYear && toMonth === 12) {
      return { financialYear: `${toYear}`, sortDateIso };
    }
    if (fromDate && fromDate.getUTCFullYear() < toYear) {
      return {
        financialYear: `${fromDate.getUTCFullYear()}/${String(toYear).slice(-2)}`,
        sortDateIso,
      };
    }
    return {
      financialYear: `${toYear}/${String(toYear + 1).slice(-2)}`,
      sortDateIso,
    };
  }

  // Fallback to Section E / F headers
  const yearMatch = (bsAsOn || plLabel || '').match(/(20\d{2})/);
  if (yearMatch) {
    const yr = Number(yearMatch[1]);
    return {
      financialYear: `${yr - 1}/${String(yr).slice(-2)}`,
      sortDateIso: `${yr}-06-30`,
    };
  }

  return { financialYear: 'Unknown FY', sortDateIso: '1900-01-01' };
}

function findInputElement(doc: Document, ids: string[]): Element | null {
  const controls = Array.from(doc.querySelectorAll('input, textarea, select'));
  for (const id of ids) {
    const byId = controls.find((el) => el.getAttribute('id') === id) || doc.getElementById(id);
    if (byId) return byId;
    const byName = controls.find((el) => el.getAttribute('name') === id);
    if (byName) return byName;
  }
  return null;
}

function getInputValueAttr(el: Element | null): string {
  if (!el) return '';
  const attributeValue = el.getAttribute('value');
  const liveValue = (el as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement).value;
  if (attributeValue !== null && attributeValue.trim() !== '') return attributeValue;
  if (typeof liveValue === 'string' && liveValue.trim() !== '') return liveValue;
  return attributeValue ?? cleanText(el.textContent);
}

function normalizeFieldLabel(value: string): string {
  return cleanText(value)
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/**
 * Resolve template-version differences by exact visible-label matching.
 * Only a unique label/value cell is accepted; ambiguous matches remain missing
 * and are surfaced for review rather than being mapped to the wrong account.
 */
function findDescriptorElement(doc: Document, descriptor: FieldDescriptor): Element | null {
  const exact = findInputElement(doc, descriptor.ids);
  if (exact) return exact;

  const expectedLabels = new Set([
    normalizeFieldLabel(descriptor.label),
    normalizeFieldLabel(descriptor.label.replace(/^(add|less):\s*/i, '')),
    normalizeFieldLabel(descriptor.label.replace(/\s*\([^)]*\)\s*/g, ' ')),
  ]);
  const candidates: Element[] = [];
  for (const row of Array.from(doc.querySelectorAll('tr'))) {
    const cells = Array.from(row.children).filter(
      (child) => child.tagName === 'TD' || child.tagName === 'TH'
    );
    const labelIndex = cells.findIndex((cell) => {
      const normalizedLabel = normalizeFieldLabel(cell.textContent || '');
      return Array.from(expectedLabels).some((expected) =>
        normalizedLabel === expected ||
        normalizedLabel.startsWith(`${expected} `) ||
        (expected.length >= 18 && expected.startsWith(`${normalizedLabel} `))
      );
    });
    if (labelIndex < 0) continue;

    for (const cell of cells.slice(labelIndex + 1)) {
      const control = cell.querySelector('input, textarea, select');
      if (control) {
        candidates.push(control);
        break;
      }
      const raw = cleanText(cell.textContent);
      if (raw && parseNumericValue(raw).value !== null) {
        candidates.push(cell);
        break;
      }
    }
  }
  return candidates.length === 1 ? candidates[0] : null;
}

function extractLabelCellForInput(el: Element): string {
  const tr = el.closest('tr');
  if (!tr) return '';
  const tds = Array.from(tr.children).filter((c) => c.tagName === 'TD' || c.tagName === 'TH');
  const myTd = el.closest('td, th');
  const myIndex = myTd ? tds.indexOf(myTd) : -1;
  if (myIndex > 0) {
    for (let i = myIndex - 1; i >= 0; i--) {
      const txt = cleanText(tds[i].textContent);
      if (txt && !/^[\d,.\-]+$/.test(txt)) {
        return txt;
      }
    }
  }
  const firstTxt = cleanText(tds[0]?.textContent);
  return firstTxt;
}

function parseEncodedDynamicField(encoded: string): Record<string, string> {
  const map: Record<string, string> = {};
  const pairs = encoded.split('@@').filter(Boolean);
  for (const pair of pairs) {
    const sep = pair.indexOf('****');
    if (sep !== -1) {
      const k = pair.slice(0, sep).trim();
      const v = pair.slice(sep + 4).trim();
      map[k] = v;
    }
  }
  return map;
}

function extractDynamicExpenseTable(
  doc: Document,
  tableId: string,
  descKey: string,
  amtKey: string,
  fileName: string
): DynamicExpenseRow[] {
  const table = doc.getElementById(tableId);
  if (!table) return [];
  const rows: DynamicExpenseRow[] = [];
  const trs = Array.from(table.querySelectorAll('tr'));
  let idx = 0;

  for (const tr of trs) {
    const rowText = cleanText(tr.textContent);
    if (!rowText || /not available/i.test(rowText)) continue;
    // Skip header/total rows
    if (tr.classList.contains('total') || tr.querySelector('th')) continue;
    const inputs = Array.from(tr.querySelectorAll('input'));
    const hiddenRowInput = inputs.find(
      (inp) =>
        (inp.id?.startsWith(`id_${tableId}_`) || inp.name?.startsWith(`${tableId}_`)) &&
        getInputValueAttr(inp).includes('****')
    );

    if (hiddenRowInput) {
      idx += 1;
      const attrs = parseEncodedDynamicField(getInputValueAttr(hiddenRowInput));
      const tds = Array.from(tr.querySelectorAll('td')).map((td) => cleanText(td.textContent));
      const description =
        attrs[descKey] ||
        tds.find((t) => t && !/^\d+$/.test(t) && !/^-?[\d,]+\.\d+$/.test(t)) ||
        `Entry ${idx}`;
      const rawAmount =
        attrs[amtKey] ||
        tds.find((t) => /^-?[\d,]+(\.\d+)?$/.test(t) && !/^\d{1,2}$/.test(t)) ||
        '';
      const parsed = parseNumericValue(rawAmount);
      rows.push({
        rowIndex: idx,
        description: cleanText(description),
        amount: parsed.value,
        rawAmount: parsed.cleanedRaw,
        status: parsed.status,
        sourceId: hiddenRowInput.id || `${tableId}_row_${idx}`,
        sourceName: hiddenRowInput.name || `${tableId}_${idx}`,
        sourceFile: fileName,
        rawAttributes: attrs,
      });
      continue;
    }

    // Fallback: visible <td> columns without hidden encoded payload
    const tds = Array.from(tr.querySelectorAll('td'));
    if (tds.length >= 2 && !tr.querySelector('input[id^="total_"]')) {
      const cells = tds.map((td) => {
        const inp = td.querySelector('input');
        return inp ? cleanText(getInputValueAttr(inp)) : cleanText(td.textContent);
      });
      const hasTotalLabel = cells.some((c) => /^total$/i.test(c));
      if (hasTotalLabel) continue;
      // Check if it looks like data row (e.g. SrNo, Description, Amount, or Description, Amount)
      const numericCells = cells.filter((c) => /^-?[\d,]+\.\d{2}$/.test(c));
      const textCells = cells.filter((c) => c && !/^\d+$/.test(c) && !/^-?[\d,]+\.\d{2}$/.test(c));
      if (textCells.length > 0 && numericCells.length > 0) {
        idx += 1;
        const rawAmount = numericCells[numericCells.length - 1];
        const parsed = parseNumericValue(rawAmount);
        rows.push({
          rowIndex: idx,
          description: textCells[0],
          amount: parsed.value,
          rawAmount: parsed.cleanedRaw,
          status: parsed.status,
          sourceId: `${tableId}_visible_${idx}`,
          sourceName: `${tableId}_${idx}`,
          sourceFile: fileName,
        });
      }
    }
  }
  return rows;
}

function extractGenericDynamicTable(
  doc: Document,
  tableId: string,
  section: string,
  title: string
): DynamicTableRecord {
  const table = doc.getElementById(tableId);
  if (!table) {
    return {
      tableId,
      section,
      title,
      headers: [],
      rows: [],
      totals: [],
      sourceRows: [],
      hasRows: false,
    };
  }

  const trs = Array.from(table.querySelectorAll('tr'));
  let headers: string[] = [];
  let headerRowIndex = -1;
  let secondaryHeaderRowIndex = -1;
  const rows: Array<Record<string, string>> = [];
  const totals: DynamicTableRecord['totals'] = [];
  const sourceRows: NonNullable<DynamicTableRecord['sourceRows']> = [];

  // Find the first heading row. Older eTax templates use TD, not TH, for headings.
  for (let i = 0; i < trs.length; i++) {
    const tr = trs[i];
    const hasEncodedPayload = Array.from(tr.querySelectorAll('input')).some(
      (inp) =>
        (inp.id?.startsWith(`id_${tableId}_`) || inp.name?.startsWith(`${tableId}_`)) &&
        getInputValueAttr(inp).includes('****')
    );
    if (hasEncodedPayload) continue;
    const cells = Array.from(tr.querySelectorAll('th, td'));
    if (cells.length === 0) continue;
    const candidate = cells.map((cell) => cleanText(cell.textContent));
    const hasNumericCell = candidate.some((cell) => parseNumericValue(cell).value !== null);
    if (hasNumericCell || !candidate.some(Boolean)) continue;

    const nextTr = trs[i + 1];
    const nextCells = nextTr ? Array.from(nextTr.querySelectorAll('th, td')) : [];
    const nextHasPayload = nextTr
      ? Array.from(nextTr.querySelectorAll('input')).some(
          (inp) =>
            (inp.id?.startsWith(`id_${tableId}_`) || inp.name?.startsWith(`${tableId}_`)) &&
            getInputValueAttr(inp).includes('****')
        )
      : false;
    const nextCandidate = nextCells.map((cell) => cleanText(cell.textContent));
    const nextIsSubheading =
      !nextHasPayload &&
      nextCells.length > 0 &&
      nextCandidate.every((cell) => cell && parseNumericValue(cell).value === null);

    const expanded: string[] = [];
    let subheadingIndex = 0;
    for (const cell of cells) {
      const label = cleanText(cell.textContent);
      const span = Math.max(1, Number(cell.getAttribute('colspan') || '1'));
      if (span > 1) {
        for (let part = 0; part < span; part++) {
          const subLabel = nextIsSubheading ? nextCandidate[subheadingIndex] : '';
          expanded.push(subLabel ? `${label} - ${subLabel}` : label);
          subheadingIndex++;
        }
      } else {
        expanded.push(label);
      }
    }
    headers = expanded;
    headerRowIndex = i;
    if (nextIsSubheading) secondaryHeaderRowIndex = i + 1;
    break;
  }

  for (let i = 0; i < trs.length; i++) {
    if (i === headerRowIndex || i === secondaryHeaderRowIndex) continue;
    const tr = trs[i];
    const rowTxt = cleanText(tr.textContent);
    if (!rowTxt || /not available/i.test(rowTxt)) continue;

    const inputs = Array.from(tr.querySelectorAll('input'));
    const encodedRowInput = inputs.find(
      (inp) =>
        (inp.id?.startsWith(`id_${tableId}_`) || inp.name?.startsWith(`${tableId}_`)) &&
        getInputValueAttr(inp).includes('****')
    );
    const tds = Array.from(tr.querySelectorAll('td'));

    const totalInputs = Array.from(tr.querySelectorAll('input[id^="total_"], input[id^="in_"]'));
    if (!encodedRowInput && (totalInputs.length > 0 || /^total\b/i.test(rowTxt))) {
      for (const inp of inputs) {
        if (inp.type === 'button' || inp.type === 'hidden') continue;
        const raw = getInputValueAttr(inp);
        const parsed = parseNumericValue(raw);
        totals.push({
          id: inp.id || inp.name,
          name: inp.name || inp.id,
          label: extractLabelCellForInput(inp) || inp.name || inp.id,
          rawValue: parsed.cleanedRaw,
          value: parsed.value,
          status: parsed.status,
        });
      }
      continue;
    }

    if (tds.length === 0) continue;
    const rowObj: Record<string, string> = {};
    let hasMeaningful = false;
    tds.forEach((td, cellIndex) => {
      const visibleInp = td.querySelector('input:not([type="hidden"]):not([type="button"])') as HTMLInputElement | null;
      const val = visibleInp ? cleanText(getInputValueAttr(visibleInp)) : cleanText(td.textContent);
      const colName = headers[cellIndex] || `Col ${cellIndex + 1}`;
      if (val) {
        rowObj[colName] = val;
        hasMeaningful = true;
      }
    });

    // URA serialises dynamic schedule rows in hidden id_<tableId>_<row> inputs.
    // Keep the decoded payload separately from display cells so the exact source
    // field names/codes remain available for audit and future field-level mapping.
    if (encodedRowInput) {
      const sourceFields = parseEncodedDynamicField(getInputValueAttr(encodedRowInput));
      sourceRows.push({
        sourceId: encodedRowInput.id || `${tableId}_row_${sourceRows.length + 1}`,
        sourceName: encodedRowInput.name || encodedRowInput.id || `${tableId}_${sourceRows.length + 1}`,
        fields: sourceFields,
      });
      if (!hasMeaningful) {
        for (const [key, value] of Object.entries(sourceFields)) {
          rowObj[key] = value;
          if (value) hasMeaningful = true;
        }
      }
    }

    if (hasMeaningful) rows.push(rowObj);
  }

  return {
    tableId,
    section,
    title,
    headers,
    rows,
    totals,
    sourceRows,
    hasRows: rows.length > 0 || sourceRows.length > 0,
  };
}
function findMetadataCellValue(doc: Document, labelPatterns: RegExp[]): string {
  const tds = Array.from(doc.querySelectorAll('td, th'));
  for (let i = 0; i < tds.length; i++) {
    const txt = cleanText(tds[i].textContent);
    if (labelPatterns.some((re) => re.test(txt))) {
      const next = tds[i + 1];
      if (next) {
        const inp = next.querySelector('input[type="text"], input[type="hidden"]') as HTMLInputElement | null;
        const strong = next.querySelector('strong');
        const candidate = cleanText(strong?.textContent || getInputValueAttr(inp) || next.textContent);
        if (candidate) return candidate;
      }
    }
  }
  return '';
}

function detectSectionAvailability(doc: Document, htmlText: string): SectionAvailability {
  const hasAny = (ids: string[], regex: RegExp): boolean => {
    for (const id of ids) {
      if (doc.getElementById(id) || doc.querySelector(`input[name="${id.replace(/"/g, '\\"')}"]`)) return true;
    }
    return regex.test(htmlText);
  };

  return {
    sectionC: hasAny(['chrgIncmTaxAsetBusiness', 'chrgIncmTaxAsetLossAmnt'], /section\s*c\s*:/i),
    sectionD: hasAny(['holdingCompany', 'holdingCompTab'], /section\s*d\s*:/i),
    balanceSheet: hasAny(['appFundTotApplicationFund', 'srcFundSourceOfFund', 'appFundTotCurrAsset'], /section\s*e\s*:\s*balance\s*sheet/i),
    profitAndLoss: hasAny(['prftLossCrdtTotSales', 'prftLossProfitBfrTax'], /section\s*f\s*:\s*profit\s*and\s*loss/i),
    otherExpenses: hasAny(['prftLossOtherExpns', 'total_prftLossOtherExpns_4'], /other\s+expenses/i),
    sectionH: hasAny(['compuTaxLiaAggregateTaxLia', 'incomeTaxPayableNewlyAdded'], /section\s*h\s*:/i),
    taxComputation: hasAny(['profitLossBeforeTax', 'incmBsnsActvty', 'totAmtAdded'], /schedule\s*1\s*:/i),
    wearAndTear: hasAny(['wdvValBegOfYear40', 'depForYearIncmTotal', 'totalAllowance'], /schedule\s*2\s*:|wear\s+and\s+tear/i),
  };
}

function makeField(
  key: string,
  label: string,
  section: string,
  subsection: string,
  el: Element | null,
  sectionAvailable: boolean,
  fileName: string
): ExtractedField {
  if (!sectionAvailable) {
    return {
      key,
      label,
      section,
      subsection,
      sourceId: key,
      sourceName: key,
      sourceFile: fileName,
      rawValue: '',
      value: null,
      status: 'section_unavailable',
      originalValue: null,
      originalRawValue: '',
      originalStatus: 'section_unavailable',
    };
  }
  if (!el) {
    return {
      key,
      label,
      section,
      subsection,
      sourceId: key,
      sourceName: key,
      sourceFile: fileName,
      rawValue: '',
      value: null,
      status: 'not_extracted',
      originalValue: null,
      originalRawValue: '',
      originalStatus: 'not_extracted',
    };
  }
  const raw = getInputValueAttr(el);
  const parsed = parseNumericValue(raw);
  return {
    key,
    label,
    section,
    subsection,
    sourceId: el.getAttribute('id') || el.getAttribute('name') || key,
    sourceName: el.getAttribute('name') || el.getAttribute('id') || key,
    sourceFile: fileName,
    rawValue: parsed.cleanedRaw,
    value: parsed.value,
    status: parsed.status,
    originalValue: parsed.value,
    originalRawValue: parsed.cleanedRaw,
    originalStatus: parsed.status,
  };
}

export function parseUraHtmlString(
  htmlText: string,
  fileName: string,
  fileSize = htmlText.length,
  parserImpl?: { parseFromString(str: string, type: DOMParserSupportedType): Document }
): ParsedReturn {
  const parser = parserImpl ?? new DOMParser();
  const doc = parser.parseFromString(htmlText, 'text/html');
  const warnings: string[] = [];

  const avail = detectSectionAvailability(doc, htmlText);

  // Extract metadata
  const taxpayerName =
    findMetadataCellValue(doc, [/^legal name of taxpayer$/i, /^taxpayer name$/i]) ||
    'Unknown Taxpayer';
  const tin =
    findMetadataCellValue(doc, [/^taxpayer identification number$/i, /^tin$/i]) ||
    'UNKNOWN-TIN';
  const tradeNameInput = findInputElement(doc, ['tradeName']);
  const tradeName =
    cleanText(getInputValueAttr(tradeNameInput)) ||
    findMetadataCellValue(doc, [/business name or trade name/i]);
  const entityInput = findInputElement(doc, ['taxPayerStatus']);
  const entityType = cleanText(getInputValueAttr(entityInput)) || 'Non-Individual (Corporate / Entity)';

  const origRadio = doc.getElementById('returnTypeOriginal') as HTMLInputElement | null;
  const amdRadio = doc.getElementById('returnTypeAmendment') as HTMLInputElement | null;
  let returnType: ReturnMetadata['returnType'] = 'Not specified in HTML';
  if (origRadio?.checked || origRadio?.hasAttribute('checked')) {
    returnType = 'Original';
  } else if (amdRadio?.checked || amdRadio?.hasAttribute('checked')) {
    returnType = 'Amended';
  }

  const receiptDate = cleanText(getInputValueAttr(findInputElement(doc, ['receiptDate'])));
  const receiptNo = cleanText(getInputValueAttr(findInputElement(doc, ['receiptNo'])));
  const periodFrom = cleanText(getInputValueAttr(findInputElement(doc, ['rtnFrmDatePr', 'rtnPeriodFrom'])));
  const periodTo = cleanText(getInputValueAttr(findInputElement(doc, ['rtnToDatePr', 'rtnPeriodTo'])));
  const refId = cleanText(getInputValueAttr(findInputElement(doc, ['refId'])));
  const taxPayerId = cleanText(getInputValueAttr(findInputElement(doc, ['taxPayerId'])));

  const bsHeadingMatch = htmlText.match(/Section\s*E\s*:\s*Balance\s*Sheet\s*as\s*on\s*([^<\n]+)/i);
  const plHeadingMatch = htmlText.match(/Section\s*F\s*:\s*Profit\s*and\s*Loss\s*Account\s*for\s*the\s*Year\s*Ended\s*([^<\n]*)/i);
  const formTitleMatch = htmlText.match(/INCOME\s+TAX\s+RETURN\s+FOR\s+[^<\n]+/i);

  const balanceSheetAsOn = cleanText(bsHeadingMatch?.[1] || '');
  const profitLossPeriodLabel = cleanText(plHeadingMatch?.[1] || '');
  const returnFormTitle = cleanText(formTitleMatch?.[0] || doc.title || 'URA Income Tax Return');

  const { financialYear, sortDateIso } = deriveFinancialYearFromDates(
    periodFrom,
    periodTo,
    balanceSheetAsOn,
    profitLossPeriodLabel
  );

  if (!periodFrom || !periodTo) {
    warnings.push('Return period start/end dates were not both found; verify financial year manually.');
  }
  if (tin === 'UNKNOWN-TIN') {
    warnings.push('TIN could not be automatically extracted; please verify Taxpayer Profile.');
  }

  const metadata: ReturnMetadata = {
    taxpayerName,
    tin,
    tradeName,
    entityType,
    returnFormTitle,
    returnType,
    receiptDate,
    receiptNo,
    periodFrom,
    periodTo,
    financialYear,
    sortDateIso,
    refId,
    taxPayerId,
    balanceSheetAsOn,
    profitLossPeriodLabel,
  };

  const fields: Record<string, ExtractedField> = {};
  const orderedFields: ExtractedField[] = [];
  const capturedIds = new Set<string>();

  const sectionAvailableFor = (sec: string): boolean => {
    if (sec === 'Balance Sheet') return avail.balanceSheet;
    if (sec === 'Profit and Loss') return avail.profitAndLoss;
    if (sec === 'Tax Computation') return avail.taxComputation;
    if (sec === 'Wear and Tear') return avail.wearAndTear;
    if (sec === 'Tax Liability') return avail.sectionC || avail.sectionH;
    return true;
  };

  for (const desc of STANDARD_FIELD_CATALOG) {
    const el = findDescriptorElement(doc, desc);
    const secAvail = sectionAvailableFor(desc.section);
    const extracted = makeField(
      desc.key,
      desc.label,
      desc.section,
      desc.subsection,
      el,
      secAvail,
      fileName
    );
    fields[desc.key] = extracted;
    orderedFields.push(extracted);
    desc.ids.forEach((id) => capturedIds.add(id));
    if (el?.getAttribute('id')) capturedIds.add(el.getAttribute('id') || '');
    if (el?.getAttribute('name')) capturedIds.add(el.getAttribute('name') || '');
  }

  // Dynamic discover additional text inputs not in catalog (resilience for variant URA forms)
  const allTextInputs = Array.from(
    doc.querySelectorAll('input, textarea, select')
  ) as Array<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>;

  for (const inp of allTextInputs) {
    const inputType = inp.tagName === 'INPUT' ? ((inp as HTMLInputElement).type || 'text').toLowerCase() : 'text';
    if (['radio', 'checkbox', 'button', 'submit', 'reset', 'file', 'hidden', 'image'].includes(inputType)) continue;
    const idOrName = inp.getAttribute('id') || inp.getAttribute('name') || '';
    const inputName = inp.getAttribute('name') || '';
    if (!idOrName || capturedIds.has(idOrName) || (inputName && capturedIds.has(inputName))) continue;
    // Skip Wear & Tear Part 3 matrix inputs (handled separately) and dynamic table totals
    if (/^(wdvValBegOfYear|addDurInitAllow|dispDurYear|netAmntFullRate|depForYearIncm|wdvAtEndYear)/i.test(idOrName)) {
      continue;
    }
    if (/^(taxPayerStatus|receiptDate|receiptNo|rtnFrmDatePr|rtnToDatePr)$/i.test(idOrName)) {
      continue;
    }
    const raw = getInputValueAttr(inp);
    const parsed = parseNumericValue(raw);
    if (parsed.value === null && parsed.status === 'not_extracted') continue;
    if (parsed.value === 0 || parsed.status === 'blank') {
      // Only include non-zero extra fields automatically so standard tables stay focused,
      // OR include non-zero/important extra Balance Sheet / P&L / Tax Comp fields
      const looksFinancial = /^(appFund|srcFund|scrFund|prftLoss|chrgIncm|compuTax|profit|loss|add|less)/i.test(idOrName);
      if (!looksFinancial) continue;
    }

    const label = extractLabelCellForInput(inp) || idOrName;
    let section = 'Additional Extracted Fields';
    let subsection = 'Unmapped Return Items';
    if (/^(appFund|srcFund|scrFund|accontReceivable|nonCurrAsst|currAsst|longTermLiablty|currLiablty)/i.test(idOrName)) {
      section = 'Balance Sheet';
      subsection = 'Additional Balance Sheet Items';
    } else if (/^prftLoss/i.test(idOrName)) {
      section = 'Profit and Loss';
      subsection = 'Additional Profit & Loss Items';
    } else if (/^(chrgIncme|apr|schedule1)/i.test(idOrName)) {
      section = 'Tax Computation';
      subsection = 'Additional Tax Computation Items';
    }

    const extraField: ExtractedField = {
      key: idOrName,
      label,
      section,
      subsection,
      sourceId: inp.getAttribute('id') || idOrName,
      sourceName: inp.getAttribute('name') || idOrName,
      sourceFile: fileName,
      rawValue: parsed.cleanedRaw,
      value: parsed.value,
      status: parsed.status,
      originalValue: parsed.value,
      originalRawValue: parsed.cleanedRaw,
      originalStatus: parsed.status,
    };
    fields[idOrName] = extraField;
    orderedFields.push(extraField);
    capturedIds.add(idOrName);
  }

  // Dynamic tables
  const otherExpenses = extractDynamicExpenseTable(
    doc,
    'prftLossOtherExpns',
    'prftLossOtherExpnsDesc',
    'prftLossOtherExpnsAmnt',
    fileName
  );
  const nonAllowableDynamic = extractDynamicExpenseTable(
    doc,
    'otherNonAllowbleExpns',
    'othrNonAllowbleDesc',
    'othrNonAllowbleAmnt',
    fileName
  );
  const allowableDynamic = extractDynamicExpenseTable(
    doc,
    'othrAllowbleDed',
    'othrAllowbleDesc',
    'othrAllowbleAmnt',
    fileName
  );

  // Schedule 2 Part 3: Wear & Tear Classes
  const wearPeriodStart = periodFrom.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  const wearPeriodStartTimestamp =
    wearPeriodStart !== null
      ? Date.UTC(Number(wearPeriodStart[3]), Number(wearPeriodStart[2]) - 1, Number(wearPeriodStart[1]))
      : null;
  const threeClassWearRegime =
    wearPeriodStartTimestamp !== null && wearPeriodStartTimestamp >= Date.UTC(2021, 6, 1);
  const fourClassWearRegime =
    wearPeriodStartTimestamp !== null && wearPeriodStartTimestamp < Date.UTC(2021, 6, 1);
  const classDefs: Array<{
    classKey: WearAndTearClassRow['classKey'];
    suffix: string;
    className: string;
    rateLabel: string;
  }> = [
    { classKey: '40', suffix: '40', className: 'Class I - Computers & Data Handling Equipment', rateLabel: '40%' },
    {
      classKey: '35',
      suffix: '35',
      className: threeClassWearRegime
        ? 'Class II - Plant & Machinery used in Farming, Manufacturing & Mining'
        : fourClassWearRegime
        ? 'Class II - Automobiles, Smaller Goods Vehicles & Construction Equipment'
        : 'Class II - Verify asset category and return period',
      rateLabel: threeClassWearRegime ? '30%' : fourClassWearRegime ? '35%' : 'Verify period',
    },
    {
      classKey: '30',
      suffix: '30',
      className: threeClassWearRegime
        ? 'Class III - Other Depreciable Assets'
        : fourClassWearRegime
        ? 'Class III - Heavy Vehicles, Tractors, Trailers & Qualifying Plant'
        : 'Class III - Verify asset category and return period',
      rateLabel: threeClassWearRegime ? '20%' : fourClassWearRegime ? '30%' : 'Verify period',
    },
    {
      classKey: '20',
      suffix: '20',
      className: threeClassWearRegime
        ? 'Legacy Class IV Column - Classification Review'
        : fourClassWearRegime
        ? 'Class IV - Railroad, Ships, Aircraft & Other'
        : 'Class IV - Verify whether this legacy column applies',
      rateLabel: threeClassWearRegime ? 'Legacy / Review' : fourClassWearRegime ? '20%' : 'Verify period',
    },
    { classKey: 'Total', suffix: 'Total', className: threeClassWearRegime ? 'Total Wear & Tear Schedule (Three Statutory Classes)' : fourClassWearRegime ? 'Total Wear & Tear Schedule (Classes I–IV)' : 'Total Wear & Tear Schedule (Verify Applicable Regime)', rateLabel: 'Total' },
  ];

  const wearAndTearClasses: WearAndTearClassRow[] = classDefs.map((cd) => ({
    classKey: cd.classKey,
    className: cd.className,
    rateLabel: cd.rateLabel,
    openingWdv: makeField(
      `wdvValBegOfYear${cd.suffix}`,
      `${cd.className} - Opening WDV`,
      'Wear and Tear',
      'Part 3 - Wear & Tear',
      findInputElement(doc, [`wdvValBegOfYear${cd.suffix}`]),
      avail.wearAndTear,
      fileName
    ),
    additions: makeField(
      `addDurInitAllow${cd.suffix}`,
      `${cd.className} - Additions (After Initial Allowance)`,
      'Wear and Tear',
      'Part 3 - Wear & Tear',
      findInputElement(doc, [`addDurInitAllow${cd.suffix}`]),
      avail.wearAndTear,
      fileName
    ),
    disposals: makeField(
      `dispDurYear${cd.suffix}`,
      `${cd.className} - Disposals`,
      'Wear and Tear',
      'Part 3 - Wear & Tear',
      findInputElement(doc, [`dispDurYear${cd.suffix}`]),
      avail.wearAndTear,
      fileName
    ),
    netAmount: makeField(
      `netAmntFullRate${cd.suffix}`,
      `${cd.className} - Net Amount Subject to Allowance`,
      'Wear and Tear',
      'Part 3 - Wear & Tear',
      findInputElement(doc, [`netAmntFullRate${cd.suffix}`]),
      avail.wearAndTear,
      fileName
    ),
    wearAndTearAllowance: makeField(
      `depForYearIncm${cd.suffix}`,
      `${cd.className} - Wear & Tear Allowance`,
      'Wear and Tear',
      'Part 3 - Wear & Tear',
      findInputElement(doc, [`depForYearIncm${cd.suffix}`]),
      avail.wearAndTear,
      fileName
    ),
    closingWdv: makeField(
      `wdvAtEndYear${cd.suffix}`,
      `${cd.className} - Closing WDV`,
      'Wear and Tear',
      'Part 3 - Wear & Tear',
      findInputElement(doc, [`wdvAtEndYear${cd.suffix}`]),
      avail.wearAndTear,
      fileName
    ),
  }));

  // Also store Wear & Tear Part 3 fields in fields map for traceability/audit lookup
  for (const row of wearAndTearClasses) {
    [
      row.openingWdv,
      row.additions,
      row.disposals,
      row.netAmount,
      row.wearAndTearAllowance,
      row.closingWdv,
    ].forEach((f) => {
      fields[f.key] = f;
    });
  }

  const wearAndTearSubSchedules: DynamicTableRecord[] = [
    extractGenericDynamicTable(doc, 'plantMachineryTbl', 'Wear and Tear', 'Part 1: Initial Allowance - Plant & Machinery'),
    extractGenericDynamicTable(doc, 'industrialBuildingTbl', 'Wear and Tear', 'Part 2: Industrial Building Deduction'),
    extractGenericDynamicTable(doc, 'Startupcost', 'Wear and Tear', 'Part 4: Start-Up Costs'),
    extractGenericDynamicTable(doc, 'depcIntangibleAssestsTbl', 'Wear and Tear', 'Part 5: Depreciation of Intangible Assets'),
    extractGenericDynamicTable(doc, 'hortiPlantConstnTbl', 'Wear and Tear', 'Part 6: Horticulture / Greenhouse Construction'),
  ];

  const dynamicTables: DynamicTableRecord[] = [
    ...wearAndTearSubSchedules,
    extractGenericDynamicTable(doc, 'compuOfTax', 'Section H', 'Provisional Tax Paid Details'),
    extractGenericDynamicTable(doc, 'withholdingTaxTbl', 'Section H', 'Withholding Tax Credits Schedule'),
    extractGenericDynamicTable(doc, 'tradingDtlsTbl', 'Section G', 'Quantitative Trading Details'),
    extractGenericDynamicTable(doc, 'manufactureDtlsTbl', 'Section G', 'Quantitative Manufacturing Details'),
    extractGenericDynamicTable(doc, 'capitalGain', 'Schedule 4', 'Capital Gains / Losses'),
    extractGenericDynamicTable(doc, 'incmLongtermContract', 'Schedule 5', 'Long-Term Contracts'),
    extractGenericDynamicTable(doc, 'rentPaidDtl', 'Section F', 'Rent Paid Details'),
    extractGenericDynamicTable(doc, 'holdingCompTab', 'Section D', 'Holding Company Details'),
    extractGenericDynamicTable(doc, 'holdingCompTab1', 'Section D', 'Subsidiary Company Details'),
    extractGenericDynamicTable(doc, 'holdingCompTab2', 'Section D', 'Associated / Related Parties'),
    extractGenericDynamicTable(doc, 'bankAccDtls', 'Section A', 'Bank Account Details'),
  ];

  // Tax Computation Items in statutory Schedule 1 sequence
  const taxCompKeys: Array<{ key: string; cat: TaxComputationItem['category'] }> = [
    { key: 'profitLossBeforeTax', cat: 'Starting Point' },
    { key: 'addDepreciation', cat: 'Add: Non-Allowable Expenses & Adjustments' },
    { key: 'entertainExpense', cat: 'Add: Non-Allowable Expenses & Adjustments' },
    { key: 'exmptIncmExpense', cat: 'Add: Non-Allowable Expenses & Adjustments' },
    { key: 'lossDepreciateAsset', cat: 'Add: Non-Allowable Expenses & Adjustments' },
    { key: 'balancingChrg', cat: 'Add: Non-Allowable Expenses & Adjustments' },
    { key: 'donation', cat: 'Add: Non-Allowable Expenses & Adjustments' },
    { key: 'provBadDebtCredited', cat: 'Add: Non-Allowable Expenses & Adjustments' },
    { key: 'addStrtUpCost', cat: 'Add: Non-Allowable Expenses & Adjustments' },
    { key: 'unRealForiegnExcLoss', cat: 'Add: Non-Allowable Expenses & Adjustments' },
    { key: 'insuranceExpense', cat: 'Add: Non-Allowable Expenses & Adjustments' },
    { key: 'miningExpense', cat: 'Add: Non-Allowable Expenses & Adjustments' },
    { key: 'aprTotalExpns', cat: 'Add: Non-Allowable Expenses & Adjustments' },
    { key: 'othrNonAllowDeduct', cat: 'Add: Non-Allowable Expenses & Adjustments' },
    { key: 'totAmtAdded', cat: 'Add: Non-Allowable Expenses & Adjustments' },

    { key: 'exmptIncmLess', cat: 'Less: Allowable Deductions & Exempt Income' },
    { key: 'insuranceIncm', cat: 'Less: Allowable Deductions & Exempt Income' },
    { key: 'miningIncm', cat: 'Less: Allowable Deductions & Exempt Income' },
    { key: 'profitDepreciateAsset', cat: 'Less: Allowable Deductions & Exempt Income' },
    { key: 'capitalDeduct', cat: 'Less: Allowable Deductions & Exempt Income' },
    { key: 'researchExpense', cat: 'Less: Allowable Deductions & Exempt Income' },
    { key: 'unRealForiegnExcGain', cat: 'Less: Allowable Deductions & Exempt Income' },
    { key: 'provBadDebtsLess', cat: 'Less: Allowable Deductions & Exempt Income' },
    { key: 'totalWithHeldIncm', cat: 'Less: Allowable Deductions & Exempt Income' },
    { key: 'totalOthrAllowDed', cat: 'Less: Allowable Deductions & Exempt Income' },
    { key: 'totDeduct', cat: 'Less: Allowable Deductions & Exempt Income' },

    { key: 'adjDepreciateCapitl', cat: 'Adjusted Profit & Loss Relief' },
    { key: 'incmCapitalGain', cat: 'Adjusted Profit & Loss Relief' },
    { key: 'capitalLoss', cat: 'Adjusted Profit & Loss Relief' },
    { key: 'chrgIncProfitBsns', cat: 'Adjusted Profit & Loss Relief' },
    { key: 'lossPrvsYear', cat: 'Adjusted Profit & Loss Relief' },
    { key: 'incmBsnsActvty', cat: 'Adjusted Profit & Loss Relief' },
    { key: 'lossCrdtFrwd', cat: 'Adjusted Profit & Loss Relief' },

    { key: 'chrgIncmTaxAsetBsnsTaxRate', cat: 'Tax Liability & Credits' },
    { key: 'chrgIncmTaxAsetBsnsTaxAmnt', cat: 'Tax Liability & Credits' },
    { key: 'chrgIncmTaxAsetLossTaxAmnt', cat: 'Tax Liability & Credits' },
    { key: 'compuTaxLiaAggregateTaxLia', cat: 'Tax Liability & Credits' },
    { key: 'compuTaxLiaTotProvTax', cat: 'Tax Liability & Credits' },
    { key: 'schWthdGrossTax', cat: 'Tax Liability & Credits' },
    { key: 'compuTaxLiaTotTaxPaid', cat: 'Tax Liability & Credits' },
    { key: 'incomeTaxPayableNewlyAdded', cat: 'Tax Liability & Credits' },
    { key: 'compuTaxLiaRefund', cat: 'Tax Liability & Credits' },
  ];

  const taxComputationItems: TaxComputationItem[] = taxCompKeys
    .filter((item) => Boolean(fields[item.key]))
    .map((item) => ({
      id: item.key,
      label: fields[item.key].label,
      category: item.cat,
      field: fields[item.key],
    }));

  if (!avail.taxComputation) {
    warnings.push('Tax computation schedule (Schedule 1) not found in uploaded file – manual review required.');
  }
  if (!avail.wearAndTear) {
    warnings.push('Wear and Tear schedule (Schedule 2) not found in uploaded file – manual review required.');
  }

  // Build full source field mapping table
  const sourceMapping: SourceMappingRow[] = [];
  for (const f of orderedFields) {
    sourceMapping.push({
      section: f.section,
      subsection: f.subsection,
      standardKey: f.key,
      description: f.label,
      sourceId: f.sourceId,
      sourceName: f.sourceName,
      rawValue: f.rawValue,
      numericValue: f.value,
      status: f.status,
      sourceFile: f.sourceFile,
    });
  }
  for (const row of wearAndTearClasses) {
    [
      row.openingWdv,
      row.additions,
      row.disposals,
      row.netAmount,
      row.wearAndTearAllowance,
      row.closingWdv,
    ].forEach((f) => {
      sourceMapping.push({
        section: f.section,
        subsection: f.subsection,
        standardKey: f.key,
        description: f.label,
        sourceId: f.sourceId,
        sourceName: f.sourceName,
        rawValue: f.rawValue,
        numericValue: f.value,
        status: f.status,
        sourceFile: f.sourceFile,
      });
    });
  }
  for (const exp of otherExpenses) {
    sourceMapping.push({
      section: 'Profit and Loss',
      subsection: 'Other Expenses (Dynamic)',
      standardKey: `otherExpense:${exp.description}`,
      description: exp.description,
      sourceId: exp.sourceId,
      sourceName: exp.sourceName,
      rawValue: exp.rawAmount,
      numericValue: exp.amount,
      status: exp.status,
      sourceFile: exp.sourceFile,
    });
  }

  const unmatchedFields = orderedFields.filter((field) => field.status === 'not_extracted');
  const blankFields = orderedFields.filter((field) => field.status === 'blank');
  if (unmatchedFields.length > 0) {
    warnings.push(
      `${unmatchedFields.length} standard return fields were not found or mapped in the saved HTML. Examples: ${unmatchedFields.slice(0, 12).map((field) => field.label).join('; ')}.`
    );
  }
  if (blankFields.length > 0) {
    warnings.push(
      `${blankFields.length} standard fields were found in the HTML but contained blank values. These have not been treated as zero.`
    );
  }

  return {
    id: `${tin}_${financialYear}_${refId || Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    fileName,
    fileSize,
    fileFormat: 'ura_html',
    uploadedAt: new Date().toISOString(),
    metadata,
    fields,
    orderedFields,
    otherExpenses,
    nonAllowableDynamic,
    allowableDynamic,
    wearAndTearClasses,
    wearAndTearSubSchedules,
    taxComputationItems,
    sectionAvailability: avail,
    dynamicTables,
    sourceMapping,
    extractionWarnings: warnings,
  };
}

/**
 * Parses supporting Excel (.xlsx/.xls) or CSV financial statement files where feasible,
 * mapping common Ugandan financial statement labels into standard URA keys when recognized.
 */
export function parseSpreadsheetReturn(
  buffer: ArrayBuffer,
  fileName: string,
  fileSize: number,
  defaultMeta?: { tin?: string; taxpayerName?: string; financialYear?: string }
): ParsedReturn {
  const wb = XLSX.read(buffer, { type: 'array' });
  const fields: Record<string, ExtractedField> = {};
  const orderedFields: ExtractedField[] = [];
  const otherExpenses: DynamicExpenseRow[] = [];
  const warnings: string[] = [
    'Imported from supporting Excel/CSV file (not an official URA eTax HTML file). Please verify period, TIN, and line mappings manually.',
  ];

  const labelToStandard: Array<{ re: RegExp; key: string; section: string; subsection: string }> = [
    { re: /total\s*sales|turnover|gross\s*receipts|revenue/i, key: 'prftLossCrdtTotSales', section: 'Profit and Loss', subsection: 'Revenue' },
    { re: /cost\s*of\s*sales|cogs/i, key: 'prftLossCostofSales', section: 'Profit and Loss', subsection: 'Cost of Sales' },
    { re: /gross\s*profit/i, key: 'prftLossGrossProfit', section: 'Profit and Loss', subsection: 'Gross Profit' },
    { re: /operating\s*expenses/i, key: 'prftLossTotalOprtnlExp', section: 'Profit and Loss', subsection: 'Operating Expenses' },
    { re: /depreciation/i, key: 'prftLossDepreciation', section: 'Profit and Loss', subsection: 'Administrative & Employee Expenses' },
    { re: /profit\s*before\s*tax|pbt/i, key: 'prftLossProfitBfrTax', section: 'Profit and Loss', subsection: 'Profit & Appropriations' },
    { re: /income\s*tax\s*expense|tax\s*expense/i, key: 'prftLossProvIncmTax', section: 'Profit and Loss', subsection: 'Profit & Appropriations' },
    { re: /profit\s*after\s*tax|net\s*profit|pat/i, key: 'prftLossProfitAfterTax', section: 'Profit and Loss', subsection: 'Profit & Appropriations' },
    { re: /^opening\s+(?:stock|inventory)$/i, key: 'prftLossOpenStock', section: 'Profit and Loss', subsection: 'Cost of Sales' },
    { re: /^closing\s+(?:stock|inventory)$/i, key: 'prftLossClsStock', section: 'Profit and Loss', subsection: 'Cost of Sales' },
    { re: /^(?:inventory|stock)(?:\s+on\s+hand)?$/i, key: 'appFundTotalInventory', section: 'Balance Sheet', subsection: 'Current Assets' },
    { re: /trade\s*receivables|debtors|accounts\s*receivable/i, key: 'appFundAcntRcvble', section: 'Balance Sheet', subsection: 'Current Assets' },
    { re: /cash\s*(and|&)?\s*bank/i, key: 'appFundTotBalAvailable', section: 'Balance Sheet', subsection: 'Current Assets' },
    { re: /total\s*current\s*assets/i, key: 'appFundTotCurrAsset', section: 'Balance Sheet', subsection: 'Current Assets' },
    { re: /net\s*book\s*value|fixed\s*assets|property.*equipment/i, key: 'appFundDeprNetValFixAsset', section: 'Balance Sheet', subsection: 'Fixed Assets' },
    { re: /trade\s*payables|creditors|accounts\s*payable/i, key: 'appFundSundryCrdtrs', section: 'Balance Sheet', subsection: 'Current Liabilities & Provisions' },
    { re: /total\s*current\s*liabilities/i, key: 'appFundTotCurrLiab', section: 'Balance Sheet', subsection: 'Current Liabilities & Provisions' },
    { re: /share\s*capital/i, key: 'srcFundTotalShareCapital', section: 'Balance Sheet', subsection: 'Shareholder Funds' },
    { re: /retained\s*earnings|accumulated\s*profit/i, key: 'scrFundProfitLoss', section: 'Balance Sheet', subsection: 'Reserves & Surplus' },
    { key: 'appFundTotApplicationFund', re: /total\s*net\s*assets|total\s*application\s*of\s*funds/i, section: 'Balance Sheet', subsection: 'Net Assets Summary' },
    { key: 'srcFundSourceOfFund', re: /total\s*equity\s*and\s*liabilities|total\s*source\s*of\s*funds/i, section: 'Balance Sheet', subsection: 'Source of Funds Summary' },
  ];

  const fileIdentity = fileName.replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9]+/g, '-').slice(0, 40) || 'unnamed-file';
  let detectedTin = defaultMeta?.tin || 'SUPPORTING-' + fileIdentity;
  let detectedName = defaultMeta?.taxpayerName || fileName.replace(/\.(xlsx|xls|csv)$/i, '');
  let detectedFy = defaultMeta?.financialYear || 'Unknown FY';

  for (const sheetName of wb.SheetNames) {
    const sheet = wb.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true });
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r] || [];
      const rowStr = row.map((c) => String(c ?? '')).join(' ');
      const tinMatch = rowStr.match(/\b(10\d{8})\b/);
      if (tinMatch) detectedTin = tinMatch[1];
      const fyMatch = rowStr.match(/\b(20\d{2}\/\d{2,4})\b/);
      if (fyMatch && detectedFy === 'Unknown FY') detectedFy = fyMatch[1];

      const label = cleanText(String(row[0] ?? ''));
      if (!label) continue;
      const numericCell = row.slice(1).find((c) => typeof c === 'number' || (typeof c === 'string' && /^-?[\d,]+(\.\d+)?$/.test(c.trim())));
      if (numericCell === undefined) continue;
      const rawVal = String(numericCell);
      const parsed = parseNumericValue(rawVal);

      const matched = labelToStandard.find((m) => m.re.test(label));
      const key = matched ? matched.key : `supp_${sheetName.replace(/\W+/g, '_')}_${r}`;
      const section = matched ? matched.section : 'Profit and Loss';
      const subsection = matched ? matched.subsection : `Imported Sheet: ${sheetName}`;

      if (!fields[key]) {
        const f: ExtractedField = {
          key,
          label,
          section,
          subsection,
          sourceId: `${sheetName}!R${r + 1}`,
          sourceName: `${sheetName}!R${r + 1}`,
          sourceFile: fileName,
          rawValue: parsed.cleanedRaw,
          value: parsed.value,
          status: parsed.status,
          originalValue: parsed.value,
          originalRawValue: parsed.cleanedRaw,
          originalStatus: parsed.status,
        };
        fields[key] = f;
        orderedFields.push(f);
      }
    }
  }

  let spreadsheetSortDateIso = '1900-01-01';
  const fiscalYearMatch = detectedFy.match(/(20\d{2})\s*\/\s*(\d{2}|20\d{2})/);
  const calendarYearMatch = detectedFy.match(/^(?:FY\s*)?(20\d{2})$/i);
  if (fiscalYearMatch) {
    const startYear = Number(fiscalYearMatch[1]);
    const suffix = fiscalYearMatch[2];
    let endYear = suffix.length === 2
      ? Math.floor(startYear / 100) * 100 + Number(suffix)
      : Number(suffix);
    if (endYear < startYear) endYear += 100;
    spreadsheetSortDateIso = String(endYear) + '-06-30';
  } else if (calendarYearMatch) {
    spreadsheetSortDateIso = calendarYearMatch[1] + '-12-31';
  }

  if (detectedTin.startsWith('SUPPORTING-')) {
    warnings.push('TIN was not identified in the spreadsheet or active taxpayer profile. A file-specific placeholder is used to prevent unrelated files being grouped under one false TIN; confirm the actual TIN in Taxpayer Profile.');
  }
  if (detectedFy === 'Unknown FY') {
    warnings.push('Financial year was not identified. Confirm the reporting period and financial year before using comparative analysis.');
  }

  return {
    id: `${detectedTin}_${detectedFy}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    fileName,
    fileSize,
    fileFormat: fileName.toLowerCase().endsWith('.csv') ? 'csv' : 'excel',
    uploadedAt: new Date().toISOString(),
    metadata: {
      taxpayerName: detectedName,
      tin: detectedTin,
      tradeName: '',
      entityType: 'Supporting Statement Upload',
      returnFormTitle: `Supporting Financial Statement (${wb.SheetNames.join(', ')})`,
      returnType: 'Not specified in HTML',
      receiptDate: '',
      receiptNo: '',
      periodFrom: '',
      periodTo: '',
      financialYear: detectedFy,
      sortDateIso: spreadsheetSortDateIso,
      refId: '',
      taxPayerId: '',
      balanceSheetAsOn: detectedFy,
      profitLossPeriodLabel: detectedFy,
    },
    fields,
    orderedFields,
    otherExpenses,
    nonAllowableDynamic: [],
    allowableDynamic: [],
    wearAndTearClasses: [],
    wearAndTearSubSchedules: [],
    taxComputationItems: [],
    sectionAvailability: {
      sectionC: false,
      sectionD: false,
      balanceSheet: orderedFields.some((f) => f.section === 'Balance Sheet'),
      profitAndLoss: orderedFields.some((f) => f.section === 'Profit and Loss'),
      otherExpenses: false,
      sectionH: false,
      taxComputation: false,
      wearAndTear: false,
    },
    dynamicTables: [],
    sourceMapping: orderedFields.map((f) => ({
      section: f.section,
      subsection: f.subsection,
      standardKey: f.key,
      description: f.label,
      sourceId: f.sourceId,
      sourceName: f.sourceName,
      rawValue: f.rawValue,
      numericValue: f.value,
      status: f.status,
      sourceFile: f.sourceFile,
    })),
    extractionWarnings: warnings,
  };
}
