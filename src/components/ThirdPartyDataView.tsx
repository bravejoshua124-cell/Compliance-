import React, { useMemo, useState } from 'react';
import { Upload, AlertTriangle, CheckCircle2 } from 'lucide-react';
import type { ExternalDataset, ExternalSourceType } from '../types/externalData';
import { importExternalFile, reconcileEfrisAndWht, sourceLabel, validateWhtRecords } from '../engine/externalDataEngine';

interface Props {
  datasets: ExternalDataset[];
  onChange: (datasets: ExternalDataset[]) => void;
  taxpayerTin: string;
}
const sources: { id: ExternalSourceType; label: string }[] = [
  { id: 'efris_sales', label: 'EFRIS sales report' },
  { id: 'efris_purchases', label: 'EFRIS purchase report' },
  { id: 'wht', label: 'WHT third-party report' },
  { id: 'vat', label: 'VAT declaration report' },
];
const money = (value: number | null) => value === null ? '—' : value.toLocaleString('en-UG', { maximumFractionDigits: 2 });

export const ThirdPartyDataView: React.FC<Props> = ({ datasets, onChange, taxpayerTin }) => {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const summary = useMemo(() => reconcileEfrisAndWht(datasets), [datasets]);
  const whtChecks = useMemo(() => validateWhtRecords(datasets), [datasets]);

  const upload = async (source: ExternalSourceType, file?: File) => {
    if (!file) return;
    setBusy(true);
    try {
      const dataset = await importExternalFile(file, source);
      if (dataset.transactions.some((item) => item.taxpayerTin && taxpayerTin && item.taxpayerTin !== taxpayerTin)) {
        dataset.warnings.push('Some rows identify a different taxpayer TIN. Confirm that the report belongs to the active taxpayer.');
      }
      onChange([...datasets, dataset]);
      setMessage(`Imported ${dataset.rowCount} row(s) from ${file.name}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Import failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <section className="border border-slate-200 bg-white p-5">
        <h2 className="text-base font-semibold">Third-party data and transaction reconciliation</h2>
        <p className="mt-1 text-xs text-slate-600">Import EFRIS, WHT and VAT records. Files are processed locally in this browser.</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {sources.map((source) => (
            <label key={source.id} className="flex cursor-pointer items-center justify-between gap-3 border border-slate-200 p-3 hover:bg-slate-50">
              <span className="text-xs font-semibold">{source.label}<span className="block font-normal text-slate-500">Excel or CSV</span></span>
              <span className="rounded bg-slate-900 px-3 py-2 text-[11px] text-white"><Upload className="mr-1 inline h-3 w-3" />Choose file</span>
              <input type="file" accept=".xlsx,.xls,.csv" className="hidden" disabled={busy} onChange={(event) => { void upload(source.id, event.target.files?.[0]); event.target.value = ''; }} />
            </label>
          ))}
        </div>
        {message && <p role="status" className="mt-3 text-xs text-slate-700">{message}</p>}
        {busy && <p className="mt-2 text-xs text-slate-500">Reading and validating file…</p>}
      </section>

      {datasets.length > 0 && (
        <section className="border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-4 py-3 text-xs font-semibold">Imported datasets and data-quality warnings</div>
          {datasets.map((dataset) => (
            <div key={dataset.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 text-xs">
              <div className="min-w-0">
                <div className="font-medium">{sourceLabel(dataset.source)} · {dataset.fileName}</div>
                <div className="text-slate-500">{dataset.rowCount} rows · {new Date(dataset.importedAt).toLocaleString()}</div>
                {dataset.warnings.map((warning, index) => <p key={index} className="mt-1 flex items-start gap-1 text-amber-700"><AlertTriangle className="h-3 w-3 shrink-0" />{warning}</p>)}
                {dataset.source === 'vat' && <p className="mt-1 text-slate-600">Headers retained: {dataset.rawHeaders.join(' · ')}</p>}
              </div>
              <button type="button" onClick={() => onChange(datasets.filter((item) => item.id !== dataset.id))} className="rounded border border-slate-200 px-2 py-1 text-slate-600">Remove</button>
            </div>
          ))}
        </section>
      )}

      <section className="border border-slate-200 bg-white p-5">
        <h3 className="text-sm font-semibold">EFRIS sales vs WHT payments</h3>
        <p className="mt-1 text-xs text-slate-600">Matching uses supplier/payer TINs, date proximity and amount comparison. WHT return numbers are retained separately and are not treated as invoice numbers. Partial payments and timing differences require officer review.</p>
        <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[['EFRIS sales rows', summary.salesCount], ['WHT payment rows', summary.whtCount], ['Potential matches', summary.matched], ['Unmatched WHT', summary.unmatched]].map(([label, value]) => (
            <div key={label} className="bg-slate-50 p-3"><div className="text-[11px] text-slate-500">{label}</div><div className="mt-1 text-lg font-semibold tabular-nums">{value}</div></div>
          ))}
        </div>
        {summary.matches.length > 0 ? (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50"><tr>{['Payment date', 'Payer', 'Amount paid', 'WHT deducted', 'EFRIS invoice', 'Match result'].map((label) => <th key={label} className="p-2">{label}</th>)}</tr></thead>
              <tbody>{summary.matches.slice(0, 100).map(({ payment, matched, status }) => (
                <tr key={payment.id} className="border-t border-slate-100">
                  <td className="p-2">{payment.transactionDate || '—'}</td><td className="p-2">{payment.counterpartyName || payment.counterpartyTin || '—'}</td>
                  <td className="p-2 tabular-nums">{money(payment.grossAmount)}</td><td className="p-2 tabular-nums">{money(payment.taxDeducted)}</td>
                  <td className="p-2">{matched?.reference || '—'}</td><td className="p-2">{status}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : <p className="mt-3 text-xs text-slate-500">Import both EFRIS sales and WHT reports to view transaction matching.</p>}
      </section>

      {whtChecks.length > 0 && (
        <section className="border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4 text-slate-600" /><h3 className="text-sm font-semibold">WHT arithmetic and remittance checks</h3></div>
          <p className="mt-1 text-xs text-slate-600">Checks reported tax deducted against Amount Paid × Tax Rate and compares Tax Remitted with Tax Deducted. These are arithmetic checks only; legal rate applicability is not determined here.</p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50"><tr>{['Supplier', 'Return number', 'Amount paid', 'Rate', 'Expected WHT', 'Tax deducted', 'Tax remitted', 'Result'].map((label) => <th key={label} className="p-2">{label}</th>)}</tr></thead>
              <tbody>{whtChecks.slice(0, 100).map(({ payment, expectedTax, taxVariance, remittanceVariance, status }) => (
                <tr key={payment.id} className="border-t border-slate-100">
                  <td className="p-2">{payment.taxpayerName || payment.taxpayerTin}</td><td className="p-2">{payment.returnNumber || '—'}</td>
                  <td className="p-2 tabular-nums">{money(payment.grossAmount)}</td><td className="p-2">{payment.taxRate === null ? '—' : `${payment.taxRate}%`}</td>
                  <td className="p-2 tabular-nums">{money(expectedTax)}</td><td className="p-2 tabular-nums">{money(payment.taxDeducted)}</td>
                  <td className="p-2 tabular-nums">{money(payment.taxRemitted)}</td>
                  <td className="p-2"><span title={`Tax calculation variance: ${money(taxVariance)}; remittance variance: ${money(remittanceVariance)}`}>{status}</span></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </section>
      )}

      {datasets.some((dataset) => dataset.source === 'vat') && (
        <section className="border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
          <div className="flex items-center gap-2 font-semibold"><AlertTriangle className="h-4 w-4" />VAT data awaiting column mapping</div>
          <p className="mt-1">Raw VAT rows and headers are retained, but no figures are used until the officer confirms the amount and tax columns. This prevents incorrect VAT comparisons from flattened multi-level headings.</p>
        </section>
      )}
    </div>
  );
};
