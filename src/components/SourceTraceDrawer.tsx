import React, { useState, useEffect } from 'react';
import { X, RotateCcw, Check } from 'lucide-react';
import type { ExtractedField } from '../types/ura';
import { formatUgx } from '../engine/comparativeEngine';

interface SourceTraceDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  field: ExtractedField | null;
  financialYear: string;
  onApplyOverride: (fieldKey: string, value: number | null, note: string, status?: 'entered' | 'confirmed_unavailable') => void;
}

export const SourceTraceDrawer: React.FC<SourceTraceDrawerProps> = ({
  isOpen,
  onClose,
  field,
  financialYear,
  onApplyOverride,
}) => {
  const [valInput, setValInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [confirmedUnavailable, setConfirmedUnavailable] = useState(false);

  useEffect(() => {
    if (field) {
      const current =
        field.manualOverride !== undefined && field.manualOverride !== null
          ? String(field.manualOverride)
          : field.value !== null
          ? String(field.value)
          : '';
      setValInput(current);
      setNoteInput(field.manualOverrideNote || '');
      setConfirmedUnavailable(field.manualEntryStatus === 'confirmed_unavailable');
    }
  }, [field]);

  if (!isOpen || !field) return null;

  const hasOverride = field.manualOverride !== undefined && field.manualOverride !== null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = valInput.trim().replace(/,/g, '');
    if (confirmedUnavailable) {
      onApplyOverride(field.key, null, noteInput.trim() || 'Officer confirmed information unavailable after review', 'confirmed_unavailable');
      onClose();
      return;
    }
    if (trimmed === '') {
      onApplyOverride(field.key, null, noteInput.trim(), confirmedUnavailable ? 'confirmed_unavailable' : 'entered');
      onClose();
      return;
    }
    const num = Number(trimmed);
    if (Number.isFinite(num)) {
      onApplyOverride(
        field.key,
        num,
        noteInput.trim() || 'Manual officer verification override',
        'entered'
      );
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/30">
      <div className="flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <p className="text-xs font-medium text-slate-500">
              Source Traceability · {financialYear}
            </p>
            <h3 className="text-base font-semibold text-slate-900">{field.label}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50 hover:text-slate-900"
            aria-label="Close source inspector"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          <div className="border border-slate-200 bg-slate-50 p-4 space-y-2.5 text-xs">
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Source HTML File</span>
              <span className="font-medium text-slate-900 text-right">{field.sourceFile}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Section / Subsection</span>
              <span className="font-medium text-slate-900 text-right">
                {field.section} / {field.subsection}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">HTML Element ID</span>
              <span className="font-mono text-slate-900">{field.sourceId}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">HTML Input Name</span>
              <span className="font-mono text-slate-900">{field.sourceName}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Original Raw String</span>
              <span className="font-mono text-slate-900">
                {field.originalRawValue === '' ? '(empty string "")' : `"${field.originalRawValue}"`}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Original Parsed Status</span>
              <span className="font-medium text-slate-900">{field.originalStatus}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Original Value (UGX)</span>
              <span className="font-mono-num font-semibold text-slate-900">
                {field.originalValue !== null ? formatUgx(field.originalValue) : 'Missing / Null'}
              </span>
            </div>
          </div>

          <form onSubmit={handleSave} className="space-y-4">
            <div>
              <h4 className="text-sm font-semibold text-slate-900">
                Manual Data Completion / Verification
              </h4>
              <p className="mt-1 text-xs text-slate-500">
                Enter the verified amount where source extraction is missing or incomplete, or record that the item was reviewed and is genuinely unavailable. The original extracted value is preserved.
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">
                Corrected Value (UGX)
              </label>
              <input
                type="text"
                value={valInput}
                onChange={(e) => setValInput(e.target.value)}
                placeholder="e.g. 15000000.00 (leave blank to clear)"
                className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm font-mono-num text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>

            <label className="flex items-start gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={confirmedUnavailable}
                onChange={(e) => setConfirmedUnavailable(e.target.checked)}
                className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300"
              />
              <span>
                I have reviewed this item and confirmed that the information is unavailable.
                This records the review status; it does not create a zero value.
              </span>
            </label>

            <div>
              <label className="block text-xs font-medium text-slate-700">
                Verification / Audit Note
              </label>
              <textarea
                rows={3}
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                placeholder="State reason for adjustment or source document reference..."
                className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-between gap-3 pt-2">
              {hasOverride ? (
                <button
                  type="button"
                  onClick={() => {
                    onApplyOverride(field.key, null, 'Reverted to original extracted HTML value');
                    onClose();
                  }}
                  className="inline-flex items-center gap-1.5 rounded border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Revert to Original
                </button>
              ) : (
                <span />
              )}
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <Check className="h-3.5 w-3.5" />
                Save Override
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
