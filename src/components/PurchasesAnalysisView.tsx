import React, { useMemo, useState } from 'react';
import type { AppView, ExternalSummaryRecord, ParsedReturn, TaxpayerWorkspace } from '../types/ura';
import { formatSignedUgx, formatUgx, getEffectiveFieldValue } from '../engine/comparativeEngine';

interface Props {
  workspace: TaxpayerWorkspace | null;
  sortedReturns: ParsedReturn[];
  externalRecords: ExternalSummaryRecord[];
  onNavigate: (view: AppView) => void;
  onAddExternalRecords: (records: ExternalSummaryRecord[]) => void;
  onInspectItPurchases: (field: import('../types/ura').ExtractedField, financialYear: string, returnId: string) => void;
}

type AmountState = { amount: number | null; duplicate: boolean; incomplete: boolean; missing: boolean; reviewedUnavailable: boolean; manual: boolean };

export const PurchasesAnalysisView: React.FC<Props> = ({ workspace, sortedReturns, externalRecords, onNavigate, onAddExternalRecords, onInspectItPurchases }) => {
  const [manualTarget, setManualTarget] = useState<{ source: 'efris_purchases' | 'vat_return'; financialYear: string } | null>(null);
  const [invoicePurchases, setInvoicePurchases] = useState('');
  const [discounts, setDiscounts] = useState('');
  const [creditNotes, setCreditNotes] = useState('');
  const [creditMemoIncome, setCreditMemoIncome] = useState('');
  const [vatPurchases, setVatPurchases] = useState('');
  const [manualNote, setManualNote] = useState('');
  const [manualConfirmedUnavailable, setManualConfirmedUnavailable] = useState(false);
  const [manualSource, setManualSource] = useState('');
  const years = useMemo(() => Array.from(new Set([
    ...sortedReturns.map((ret) => ret.metadata.financialYear),
    ...externalRecords.filter((record) => ['vat_return', 'efris_purchases'].includes(record.sourceType)).map((record) => record.financialYear),
  ])).sort((a, b) => Number(a.slice(0, 4)) - Number(b.slice(0, 4))), [sortedReturns, externalRecords]);

  const getItPurchases = (fy: string): number | null => {
    const ret = sortedReturns.find((item) => item.metadata.financialYear === fy);
    const value = getEffectiveFieldValue(ret?.fields?.prftLossTotalPrchs);
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  };
  const getEfrisPurchaseBreakdown = (fy: string) => {
    const rows = externalRecords.filter((record) => record.sourceType === 'efris_purchases' && record.financialYear === fy);
    return rows.length === 1 ? rows[0].purchaseBreakdown ?? null : null;
  };
  const getEvidence = (source: 'efris_purchases' | 'vat_return', fy: string): AmountState => {
    const rows = externalRecords.filter((record) => record.sourceType === source && record.financialYear === fy);
    const amount = source === 'vat_return' ? rows[0]?.purchasesAmount : rows[0]?.purchasesAmount;
    const reviewedUnavailable = rows.length === 1 && rows[0].manualReviewStatus === 'confirmed_unavailable';
    return { amount: rows.length === 1 && typeof amount === 'number' ? amount : null, duplicate: rows.length > 1, incomplete: rows.length === 1 && amount === null && !reviewedUnavailable, missing: rows.length === 0, reviewedUnavailable, manual: rows.length === 1 && rows[0].entryMode === 'manual_entry' };
  };
  const openManualEntry = (source: 'efris_purchases' | 'vat_return', financialYear: string) => {
    setManualTarget({ source, financialYear });
    setInvoicePurchases('');
    setDiscounts('');
    setCreditNotes('');
    setCreditMemoIncome('');
    setVatPurchases('');
    setManualNote('');
    setManualSource('');
    setManualConfirmedUnavailable(false);
  };
  const saveManualEvidence = (event: React.FormEvent) => {
    event.preventDefault();
    if (!workspace || !manualTarget) return;
    const parseAmount = (raw: string) => {
      const value = Number(raw.replace(/,/g, '').trim());
      return Number.isFinite(value) && raw.trim() !== '' ? value : null;
    };
    let purchasesAmount: number | null = null;
    let purchaseBreakdown: ExternalSummaryRecord['purchaseBreakdown'];
    if (!manualConfirmedUnavailable && manualTarget.source === 'efris_purchases') {
      const invoices = parseAmount(invoicePurchases);
      const discountValue = parseAmount(discounts);
      const creditNoteValue = parseAmount(creditNotes);
      const memoValue = parseAmount(creditMemoIncome);
      if (invoices === null || discountValue === null || creditNoteValue === null || memoValue === null || invoices < 0 || discountValue < 0 || creditNoteValue < 0 || memoValue < 0) return;
      purchasesAmount = Number((invoices - discountValue - creditNoteValue).toFixed(2));
      purchaseBreakdown = { invoicePurchases: invoices, discounts: discountValue, creditNotes: creditNoteValue, creditMemoIncome: memoValue };
    } else if (!manualConfirmedUnavailable) {
      purchasesAmount = parseAmount(vatPurchases);
      if (purchasesAmount === null || purchasesAmount < 0) return;
    }
    const record: ExternalSummaryRecord = {
      id: `manual_${manualTarget.source}_${manualTarget.financialYear}`,
      sourceType: manualTarget.source,
      financialYear: manualTarget.financialYear,
      fileName: 'Officer manual entry',
      uploadedAt: new Date().toISOString(),
      entryMode: 'manual_entry',
      manualReviewStatus: manualConfirmedUnavailable ? 'confirmed_unavailable' : 'entered',
      salesAmount: null,
      purchasesAmount,
      purchaseBreakdown,
      taxAmount: null,
      recordCount: 0,
      periodCoverage: 'Officer-entered annual summary',
      notes: [manualNote.trim(), manualSource.trim() ? `Source: ${manualSource.trim()}` : '', manualConfirmedUnavailable ? 'Officer confirmed information unavailable after review.' : 'Manual officer entry; verify against supporting records.'].filter(Boolean).join(' | '),
    };
    onAddExternalRecords([record]);
    setManualTarget(null);
  };

  const cell = (state: AmountState) => state.duplicate
    ? <span className="font-semibold text-amber-800">Multiple uploads</span>
    : state.reviewedUnavailable ? <span className="text-slate-500">Officer reviewed — unavailable</span>
    : state.incomplete ? <span className="font-semibold text-amber-800">Incomplete</span>
    : state.amount === null ? <span className="text-slate-400">Not uploaded</span>
    : <span className="tabular-nums">{formatUgx(state.amount)}{state.manual && <span className="ml-1 text-[10px] font-semibold text-sky-700">Manual</span>}</span>;
  const difference = (left: AmountState, right: AmountState) => left.amount === null || right.amount === null
    ? <span className="text-slate-400">—</span>
    : <span className={'tabular-nums font-medium ' + (left.amount - right.amount < 0 ? 'text-rose-700' : 'text-slate-800')}>{formatSignedUgx(left.amount - right.amount)}</span>;

  if (!workspace) return <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">Upload an Income Tax return first to establish the taxpayer identity and financial years.</div>;

  return <div className="space-y-5">
    <section className="rounded-lg border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-blue-700">Data & Evidence · Analysis 02</div>
          <h2 className="mt-1 text-lg font-semibold text-slate-900">Purchases reconciliation</h2>
          <p className="mt-1 max-w-3xl text-sm leading-relaxed text-slate-600">EFRIS incoming invoices are the starting evidence population. VAT purchases and Income Tax purchases are compared against that population for each financial year.</p>
        </div>
        <div className="rounded-md bg-slate-50 px-3 py-2 text-right">
          <div className="text-xs text-slate-500">Active taxpayer</div><div className="text-sm font-semibold text-slate-900">{workspace.name}</div><div className="font-mono text-xs text-slate-600">{workspace.tin}</div>
        </div>
      </div>
      <div className="mt-4 grid gap-3 md:grid-cols-3">
        <div className="rounded-md bg-slate-50 p-3"><div className="text-xs text-slate-500">EFRIS purchase datasets</div><div className="mt-1 text-xl font-semibold tabular-nums">{externalRecords.filter((r) => r.sourceType === 'efris_purchases').length}</div></div>
        <div className="rounded-md bg-slate-50 p-3"><div className="text-xs text-slate-500">VAT purchase datasets</div><div className="mt-1 text-xl font-semibold tabular-nums">{externalRecords.filter((r) => r.sourceType === 'vat_return').length}</div></div>
        <div className="rounded-md bg-slate-50 p-3"><div className="text-xs text-slate-500">Financial years compared</div><div className="mt-1 text-xl font-semibold tabular-nums">{years.length}</div></div>
      </div>
    </section>
    <section className="rounded-lg border border-slate-200 bg-white">
      <div className="border-b border-slate-200 px-4 py-3">
        <h3 className="text-sm font-semibold text-slate-900">Annual purchases comparison</h3>
        <p className="mt-1 text-xs text-slate-600">Financial years are columns. EFRIS is presented first because its incoming invoices form the evidence base; the differences are examination indicators, not automatic disallowances or assessments.</p>
      </div>
      {years.length === 0 ? <div className="p-5 text-sm text-slate-600">No financial years are available. Load Income Tax returns and upload EFRIS purchase invoices and VAT periodwise summaries.</div> :
      <div className="overflow-x-auto"><table className="min-w-full border-collapse text-xs">
        <thead className="bg-slate-50"><tr><th className="sticky left-0 min-w-52 border-b border-r border-slate-200 bg-slate-50 px-3 py-3 text-left font-semibold text-slate-700">Comparison measure</th>{years.map((fy) => <th key={fy} className="min-w-40 border-b border-slate-200 px-3 py-3 text-right font-semibold text-slate-800">FY {fy}</th>)}</tr></thead>
        <tbody>
          <tr className="border-b border-slate-100 bg-blue-50/40"><th className="sticky left-0 border-r border-slate-100 bg-blue-50/40 px-3 py-3 text-left font-semibold text-slate-800">EFRIS purchases (evidence base)</th>{years.map((fy) => { const state = getEvidence('efris_purchases', fy); return <td key={fy} className="px-3 py-3 text-right">{cell(state)}{!state.duplicate && (state.missing || state.incomplete || state.reviewedUnavailable) && <div className="flex justify-end"><button type="button" onClick={() => openManualEntry('efris_purchases', fy)} className="mt-1 rounded border border-slate-300 px-2 py-1 text-[10px] font-medium text-slate-700 hover:bg-slate-50">Enter manually</button></div>}</td>; })}</tr>
          <tr className="border-b border-slate-100 bg-blue-50/20"><th className="sticky left-0 border-r border-slate-100 bg-blue-50/20 px-3 py-2 pl-6 text-left font-normal text-slate-600">EFRIS purchase invoices (before adjustments)</th>{years.map((fy) => { const b = getEfrisPurchaseBreakdown(fy); return <td key={fy} className="px-3 py-2 text-right tabular-nums">{b ? formatUgx(b.invoicePurchases) : <span className="text-slate-400">—</span>}</td>; })}</tr>
          <tr className="border-b border-slate-100 bg-blue-50/20"><th className="sticky left-0 border-r border-slate-100 bg-blue-50/20 px-3 py-2 pl-6 text-left font-normal text-slate-600">Less: Discounts</th>{years.map((fy) => { const b = getEfrisPurchaseBreakdown(fy); return <td key={fy} className="px-3 py-2 text-right tabular-nums">{b ? formatUgx(b.discounts) : <span className="text-slate-400">—</span>}</td>; })}</tr>
          <tr className="border-b border-slate-100 bg-blue-50/20"><th className="sticky left-0 border-r border-slate-100 bg-blue-50/20 px-3 py-2 pl-6 text-left font-normal text-slate-600">Less: Credit notes</th>{years.map((fy) => { const b = getEfrisPurchaseBreakdown(fy); return <td key={fy} className="px-3 py-2 text-right tabular-nums">{b ? formatUgx(b.creditNotes) : <span className="text-slate-400">—</span>}</td>; })}</tr>
          <tr className="border-b border-slate-100 bg-amber-50/30"><th className="sticky left-0 border-r border-slate-100 bg-amber-50/30 px-3 py-2 pl-6 text-left font-normal text-slate-700">Credit memos (income; excluded from purchases)</th>{years.map((fy) => { const b = getEfrisPurchaseBreakdown(fy); return <td key={fy} className="px-3 py-2 text-right tabular-nums">{b ? formatUgx(b.creditMemoIncome) : <span className="text-slate-400">—</span>}</td>; })}</tr>
          <tr className="border-b border-slate-100"><th className="sticky left-0 border-r border-slate-100 bg-white px-3 py-3 text-left font-medium text-slate-700">VAT declared purchases</th>{years.map((fy) => { const state = getEvidence('vat_return', fy); return <td key={fy} className="px-3 py-3 text-right">{cell(state)}{!state.duplicate && (state.missing || state.incomplete) && <div className="flex justify-end"><button type="button" onClick={() => openManualEntry('vat_return', fy)} className="mt-1 rounded border border-slate-300 px-2 py-1 text-[10px] font-medium text-slate-700 hover:bg-slate-50">Enter manually</button></div>}</td>; })}</tr>
          <tr className="border-b border-slate-100"><th className="sticky left-0 border-r border-slate-100 bg-white px-3 py-3 text-left font-medium text-slate-700">Income Tax declared purchases</th>{years.map((fy) => { const ret = sortedReturns.find((item) => item.metadata.financialYear === fy); const value = getItPurchases(fy); const field = ret?.fields?.prftLossTotalPrchs || { key: 'prftLossTotalPrchs', label: 'Total purchases claimed for Income Tax', section: 'Profit and Loss', subsection: 'Cost of Sales', sourceId: 'not_extracted', sourceName: 'No source field was extracted', sourceFile: ret?.fileName || 'No return source', rawValue: '', value: null, status: 'not_extracted' as const, originalValue: null, originalRawValue: '', originalStatus: 'not_extracted' as const }; return <td key={fy} className="px-3 py-3 text-right">{value === null ? <span className="text-slate-400">Not available</span> : <span className="tabular-nums">{formatUgx(value)}</span>}{ret && value === null && <div className="flex justify-end"><button type="button" onClick={() => onInspectItPurchases(field, fy, ret.id)} className="mt-1 rounded border border-slate-300 px-2 py-1 text-[10px] font-medium text-slate-700 hover:bg-slate-50">Enter manually</button></div>}</td>; })}</tr>
          <tr className="border-b border-slate-100 bg-slate-50/70"><th className="sticky left-0 border-r border-slate-100 bg-slate-50 px-3 py-3 text-left font-semibold text-slate-800">VAT less EFRIS</th>{years.map((fy) => <td key={fy} className="px-3 py-3 text-right">{difference(getEvidence('vat_return', fy), getEvidence('efris_purchases', fy))}</td>)}</tr>
          <tr className="border-b border-slate-100 bg-slate-50/70"><th className="sticky left-0 border-r border-slate-100 bg-slate-50 px-3 py-3 text-left font-semibold text-slate-800">IT less EFRIS</th>{years.map((fy) => { const it = getItPurchases(fy); const ef = getEvidence('efris_purchases', fy); return <td key={fy} className="px-3 py-3 text-right">{it === null || ef.amount === null ? <span className="text-slate-400">—</span> : <span className={'tabular-nums font-medium ' + (it - ef.amount < 0 ? 'text-rose-700' : 'text-slate-800')}>{formatSignedUgx(it - ef.amount)}</span>}</td>; })}</tr>
          <tr className="border-b border-slate-100 bg-slate-50/70"><th className="sticky left-0 border-r border-slate-100 bg-slate-50 px-3 py-3 text-left font-semibold text-slate-800">IT less VAT</th>{years.map((fy) => { const it = getItPurchases(fy); const vat = getEvidence('vat_return', fy); return <td key={fy} className="px-3 py-3 text-right">{it === null || vat.amount === null ? <span className="text-slate-400">—</span> : <span className={'tabular-nums font-medium ' + (it - vat.amount < 0 ? 'text-rose-700' : 'text-slate-800')}>{formatSignedUgx(it - vat.amount)}</span>}</td>; })}</tr>
        </tbody>
      </table></div>}
      <div className="border-t border-slate-100 px-4 py-3 text-xs leading-relaxed text-slate-600">
        <strong>Comparison basis:</strong> EFRIS purchase invoices are aggregated first, then discounts and credit notes are deducted. Credit memos are treated as income and excluded from purchases. The resulting net EFRIS purchases (excluding VAT) are compared with VAT-return local plus imported purchase bases and Income Tax total purchases. Input VAT is not added to purchase cost. Missing values remain incomplete; multiple uploads are not aggregated.
      </div>
    </section>
    <section className="rounded-lg border border-slate-200 bg-white p-4">
      <h3 className="text-sm font-semibold text-slate-900">Officer examination considerations</h3>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-xs leading-relaxed text-slate-600">
        <li>EFRIS purchases are the starting evidence population, not an automatic deduction. Verify supplier identity, invoice validity, business purpose, receipt of goods/services and accounting treatment.</li>
        <li>Reconcile EFRIS invoice dates and financial years to the VAT tax periods and the Income Tax accounting period; timing differences may arise.</li>
        <li>Check whether VAT purchases include exempt, non-creditable, capital, imported or other categories that are not directly comparable to ordinary EFRIS purchases.</li>
        <li>Do not treat input VAT as a purchase expense or assume every EFRIS invoice is deductible for Income Tax or eligible for input VAT recovery.</li>
        <li>Differences are review leads. Verify the document-type mapping and source amounts for discounts, credit notes and credit memos; consider opening creditors, accruals, advances, debit notes, imports, non-EFRIS purchases and omitted/duplicate invoices before drawing a conclusion.</li>
      </ul>
      <button type="button" onClick={() => onNavigate('external-data')} className="mt-3 rounded-md border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50">Upload / manage supporting evidence</button>
    </section>
    {manualTarget && (
      <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/40 p-4">
        <form onSubmit={saveManualEvidence} className="w-full max-w-lg space-y-4 border border-slate-200 bg-white p-5 shadow-xl">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-medium text-slate-500">Manual purchase evidence · FY {manualTarget.financialYear}</p>
              <h3 className="mt-1 text-base font-semibold text-slate-900">{manualTarget.source === 'efris_purchases' ? 'EFRIS purchase summary' : 'VAT declared purchases'}</h3>
              <p className="mt-1 text-xs text-slate-500">Enter figures from a verified return, schedule or supporting document. This record will be labelled as an officer manual entry.</p>
            </div>
            <button type="button" onClick={() => setManualTarget(null)} className="rounded border border-slate-200 px-2 py-1 text-xs text-slate-600">Close</button>
          </div>
          <label className="flex items-start gap-2 text-xs text-slate-700">
            <input type="checkbox" checked={manualConfirmedUnavailable} onChange={(e) => setManualConfirmedUnavailable(e.target.checked)} className="mt-0.5 h-3.5 w-3.5" />
            <span>Reviewed and confirmed that the source information is unavailable. This records the review outcome without treating the amount as zero.</span>
          </label>
          {!manualConfirmedUnavailable && manualTarget.source === 'efris_purchases' ? (
            <>
              <label className="block text-xs font-medium text-slate-700">Purchase invoices before adjustments (UGX)<input required min="0" type="number" step="0.01" value={invoicePurchases} onChange={(e) => setInvoicePurchases(e.target.value)} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm" /></label>
              <label className="block text-xs font-medium text-slate-700">Less: Discounts (UGX)<input required min="0" type="number" step="0.01" value={discounts} onChange={(e) => setDiscounts(e.target.value)} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm" /></label>
              <label className="block text-xs font-medium text-slate-700">Less: Credit notes (UGX)<input required min="0" type="number" step="0.01" value={creditNotes} onChange={(e) => setCreditNotes(e.target.value)} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm" /></label>
              <label className="block text-xs font-medium text-slate-700">Credit memos — income, excluded from purchases (UGX)<input required min="0" type="number" step="0.01" value={creditMemoIncome} onChange={(e) => setCreditMemoIncome(e.target.value)} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm" /></label>
              <p className="text-xs text-slate-600">Net EFRIS purchases = invoices − discounts − credit notes. Credit memos are recorded separately as income.</p>
            </>
          ) : !manualConfirmedUnavailable ? (
            <label className="block text-xs font-medium text-slate-700">VAT purchase base — local plus imported purchases, excluding input VAT (UGX)<input required min="0" type="number" step="0.01" value={vatPurchases} onChange={(e) => setVatPurchases(e.target.value)} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm" /></label>
          ) : null}
          <label className="block text-xs font-medium text-slate-700">Source / document reference<input value={manualSource} onChange={(e) => setManualSource(e.target.value)} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm" placeholder="e.g. signed ledger, VAT return, supplier schedule" /></label>
          <label className="block text-xs font-medium text-slate-700">Officer note<textarea value={manualNote} onChange={(e) => setManualNote(e.target.value)} rows={2} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm" placeholder="Explain the source and basis for the manual figure." /></label>
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setManualTarget(null)} className="rounded border border-slate-300 px-3 py-2 text-xs text-slate-700">Cancel</button><button type="submit" className="rounded bg-slate-900 px-3 py-2 text-xs font-medium text-white">Save manual evidence</button></div>
        </form>
      </div>
    )}
  </div>;
};
