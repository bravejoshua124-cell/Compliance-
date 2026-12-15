import React, { useEffect, useState } from 'react';
import { Edit3, Save, X } from 'lucide-react';
import type { ManualStatementEntry } from '../types/ura';

interface ManualStatementEntryControlProps {
  statementType: ManualStatementEntry['statementType'];
  financialYear: string;
  itemKey: string;
  itemLabel: string;
  existing?: ManualStatementEntry;
  onSave: (entry: Omit<ManualStatementEntry, 'id' | 'updatedAt'>) => void;
}

export const ManualStatementEntryControl: React.FC<ManualStatementEntryControlProps> = ({
  statementType, financialYear, itemKey, itemLabel, existing, onSave,
}) => {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('');
  const [note, setNote] = useState('');
  const [sourceReference, setSourceReference] = useState('');
  const [confirmedUnavailable, setConfirmedUnavailable] = useState(false);

  useEffect(() => {
    if (!open) return;
    setValue(existing?.value === null || existing?.value === undefined ? '' : String(existing.value));
    setNote(existing?.note || '');
    setSourceReference(existing?.sourceReference || '');
    setConfirmedUnavailable(existing?.status === 'confirmed_unavailable');
  }, [open, existing]);

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    const parsed = value.trim() === '' ? null : Number(value.replace(/,/g, ''));
    if (!confirmedUnavailable && (parsed === null || !Number.isFinite(parsed))) return;
    onSave({
      statementType, financialYear, itemKey, itemLabel,
      value: confirmedUnavailable ? null : parsed,
      status: confirmedUnavailable ? 'confirmed_unavailable' : 'entered',
      note: note.trim() || (confirmedUnavailable ? 'Officer confirmed information unavailable after review.' : 'Manual officer entry.'),
      sourceReference: sourceReference.trim() || undefined,
    });
    setOpen(false);
  };

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="mt-1 inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[10px] font-medium text-slate-700 hover:bg-slate-50">
        <Edit3 className="h-3 w-3" /> {existing ? 'Edit manual entry' : 'Enter / review'}
      </button>
      {open && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/40 p-4">
          <form onSubmit={save} className="w-full max-w-lg space-y-4 border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-medium text-slate-500">{statementType} · FY {financialYear}</p>
                <h3 className="mt-1 text-base font-semibold text-slate-900">{itemLabel}</h3>
                <p className="mt-1 text-xs text-slate-500">Manual entries are labelled as officer-provided information and retained with an audit note.</p>
              </div>
              <button type="button" onClick={() => setOpen(false)} className="rounded border border-slate-200 p-1.5 text-slate-500" aria-label="Close"><X className="h-4 w-4" /></button>
            </div>
            {!confirmedUnavailable && (
              <label className="block text-xs font-medium text-slate-700">
                {statementType === 'Cash Flow' ? 'Amount (UGX; enter outflows as negative values)' : 'Amount (UGX)'}
                <input value={value} onChange={(e) => setValue(e.target.value)} inputMode="decimal" required className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm font-mono-num" placeholder="Enter verified amount" />
              </label>
            )}
            <label className="block text-xs font-medium text-slate-700">
              Source / document reference
              <input value={sourceReference} onChange={(e) => setSourceReference(e.target.value)} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm" placeholder="e.g. bank statement, ledger, invoice schedule" />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Officer note / basis
              <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm" placeholder="Explain the basis for the entry or why the information is unavailable." />
            </label>
            <label className="flex items-start gap-2 text-xs text-slate-700">
              <input type="checkbox" checked={confirmedUnavailable} onChange={(e) => setConfirmedUnavailable(e.target.checked)} className="mt-0.5 h-3.5 w-3.5" />
              <span>Reviewed and confirmed unavailable. This records the review outcome and does not substitute zero.</span>
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setOpen(false)} className="rounded border border-slate-300 px-3 py-2 text-xs text-slate-700">Cancel</button>
              <button type="submit" className="inline-flex items-center gap-1.5 rounded bg-slate-900 px-3 py-2 text-xs font-medium text-white"><Save className="h-3.5 w-3.5" /> Save manual entry</button>
            </div>
          </form>
        </div>
      )}
    </>
  );
};
