import type {
  AuditLogEntry,
  ExtractedField,
  OpeningClosingNoteState,
  ParsedReturn,
  ReturnMetadata,
  RiskReviewState,
  TaxpayerWorkspace,
} from '../types/ura';
import { parseUraHtmlString } from './uraHtmlParser';

const STORAGE_KEY_WORKSPACES = 'ura_extractor_workspaces_v1';
const STORAGE_KEY_AUDIT_LOG = 'ura_extractor_audit_log_v1';
const STORAGE_KEY_ACTIVE_TP = 'ura_extractor_active_tp_v1';

export function loadWorkspaces(): TaxpayerWorkspace[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_WORKSPACES);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as TaxpayerWorkspace[];
    return parsed.map((ws) => {
      const seenRefIds = new Set<string>();
      const deduped: ParsedReturn[] = [];
      for (const r of ws.returns || []) {
        const refId = (r.metadata?.refId || '').trim();
        if (refId) {
          if (seenRefIds.has(refId)) continue;
          seenRefIds.add(refId);
        }
        deduped.push(r);
      }
      return { ...ws, returns: deduped };
    });
  } catch {
    return [];
  }
}

export function saveWorkspaces(workspaces: TaxpayerWorkspace[]): void {
  try {
    localStorage.setItem(STORAGE_KEY_WORKSPACES, JSON.stringify(workspaces));
  } catch (err) {
    console.warn('Unable to persist workspaces to localStorage:', err);
  }
}

export function loadActiveTaxpayerId(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY_ACTIVE_TP);
  } catch {
    return null;
  }
}

export function saveActiveTaxpayerId(id: string | null): void {
  try {
    if (id) localStorage.setItem(STORAGE_KEY_ACTIVE_TP, id);
    else localStorage.removeItem(STORAGE_KEY_ACTIVE_TP);
  } catch {
    // ignore
  }
}

export function loadAuditLog(): AuditLogEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_AUDIT_LOG);
    if (!raw) return [];
    return JSON.parse(raw) as AuditLogEntry[];
  } catch {
    return [];
  }
}

export function saveAuditLog(entries: AuditLogEntry[]): void {
  try {
    localStorage.setItem(STORAGE_KEY_AUDIT_LOG, JSON.stringify(entries.slice(0, 250)));
  } catch {
    // ignore
  }
}

export function createAuditEntry(
  actionType: AuditLogEntry['actionType'],
  taxpayerTin: string,
  taxpayerName: string,
  summary: string,
  extra?: { returnId?: string; financialYear?: string; details?: string }
): AuditLogEntry {
  return {
    id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    actionType,
    taxpayerTin,
    taxpayerName,
    returnId: extra?.returnId,
    financialYear: extra?.financialYear,
    summary,
    details: extra?.details,
  };
}

export function upsertReturnIntoWorkspaces(
  workspaces: TaxpayerWorkspace[],
  parsedReturn: ParsedReturn
): { updated: TaxpayerWorkspace[]; workspaceId: string } {
  const tinKey = (parsedReturn.metadata.tin || 'UNKNOWN-TIN').trim().toUpperCase();
  const next = [...workspaces];
  const existingIdx = next.findIndex((w) => w.tin.toUpperCase() === tinKey);

  if (existingIdx >= 0) {
    const ws = { ...next[existingIdx] };
    // Deduplicate identical URA return by non-empty refId, or exact fileName + financialYear
    const incomingRef = (parsedReturn.metadata.refId || '').trim();
    const dupIdx = ws.returns.findIndex((r) => {
      const existingRef = (r.metadata.refId || '').trim();
      if (incomingRef && existingRef) {
        return existingRef === incomingRef;
      }
      return (
        r.fileName === parsedReturn.fileName &&
        r.metadata.financialYear === parsedReturn.metadata.financialYear &&
        existingRef === incomingRef
      );
    });
    const updatedReturns = [...ws.returns];
    if (dupIdx >= 0) {
      updatedReturns[dupIdx] = parsedReturn;
    } else {
      updatedReturns.push(parsedReturn);
    }
    ws.returns = updatedReturns;
    if (parsedReturn.metadata.taxpayerName !== 'Unknown Taxpayer') {
      ws.name = parsedReturn.metadata.taxpayerName;
    }
    if (parsedReturn.metadata.tradeName) ws.tradeName = parsedReturn.metadata.tradeName;
    if (parsedReturn.metadata.entityType) ws.entityType = parsedReturn.metadata.entityType;
    next[existingIdx] = ws;
    return { updated: next, workspaceId: ws.id };
  }

  const newWs: TaxpayerWorkspace = {
    id: `tp_${tinKey}_${Date.now()}`,
    tin: tinKey,
    name: parsedReturn.metadata.taxpayerName,
    tradeName: parsedReturn.metadata.tradeName,
    entityType: parsedReturn.metadata.entityType,
    returns: [parsedReturn],
    riskReviews: {},
    continuityNotes: {},
  };
  next.push(newWs);
  return { updated: next, workspaceId: newWs.id };
}

export function applyMetadataOverride(
  workspaces: TaxpayerWorkspace[],
  workspaceId: string,
  returnId: string,
  patch: Partial<ReturnMetadata>,
  reason: string
): TaxpayerWorkspace[] {
  return workspaces.map((ws) => {
    if (ws.id !== workspaceId) return ws;
    const returns = ws.returns.map((r) => {
      if (r.id !== returnId) return r;
      return {
        ...r,
        metadata: {
          ...r.metadata,
          ...patch,
          manuallyCorrected: true,
          correctionTimestamp: new Date().toISOString(),
          correctionReason: reason,
        },
      };
    });
    const updatedName = patch.taxpayerName || ws.name;
    const updatedTin = patch.tin || ws.tin;
    return { ...ws, name: updatedName, tin: updatedTin, returns };
  });
}

export function applyFieldManualOverride(
  workspaces: TaxpayerWorkspace[],
  workspaceId: string,
  returnId: string,
  fieldKey: string,
  overrideValue: number | null,
  note: string,
  fieldContext?: Pick<ExtractedField, 'label' | 'section' | 'subsection'>,
  entryStatus: 'entered' | 'confirmed_unavailable' = 'entered'
): TaxpayerWorkspace[] {
  return workspaces.map((ws) => {
    if (ws.id !== workspaceId) return ws;
    const returns = ws.returns.map((r) => {
      if (r.id !== returnId) return r;
      const target = r.fields[fieldKey];
      const baseField: ExtractedField = target || {
        key: fieldKey,
        label: fieldContext?.label || fieldKey,
        section: fieldContext?.section || 'Manual Officer Entry',
        subsection: fieldContext?.subsection || 'Manually completed information',
        sourceId: 'manual_officer_entry',
        sourceName: 'Manual officer entry',
        sourceFile: 'Officer-provided information',
        rawValue: '',
        value: null,
        status: 'not_extracted',
        originalValue: null,
        originalRawValue: '',
        originalStatus: 'not_extracted',
      };
      const updatedField: ExtractedField = {
        ...baseField,
        manualOverride: overrideValue,
        manualOverrideNote: note,
        manualEntryStatus: entryStatus,
        manualEntrySource: 'Officer-provided information',
        sourceName: 'Manual officer entry',
        sourceFile: 'Officer-provided information',
      };
      return {
        ...r,
        fields: { ...r.fields, [fieldKey]: updatedField },
        orderedFields: target
          ? r.orderedFields.map((f) => (f.key === fieldKey ? updatedField : f))
          : [...r.orderedFields, updatedField],
      };
    });
    return { ...ws, returns };
  });
}

export function updateRiskReviewState(
  workspaces: TaxpayerWorkspace[],
  workspaceId: string,
  review: RiskReviewState
): TaxpayerWorkspace[] {
  return workspaces.map((ws) => {
    if (ws.id !== workspaceId) return ws;
    return {
      ...ws,
      riskReviews: {
        ...ws.riskReviews,
        [review.riskId]: review,
      },
    };
  });
}

export function updateContinuityNoteState(
  workspaces: TaxpayerWorkspace[],
  workspaceId: string,
  noteState: OpeningClosingNoteState
): TaxpayerWorkspace[] {
  return workspaces.map((ws) => {
    if (ws.id !== workspaceId) return ws;
    return {
      ...ws,
      continuityNotes: {
        ...(ws.continuityNotes || {}),
        [noteState.checkId]: noteState,
      },
    };
  });
}

export function upsertExternalRecordsIntoWorkspace(
  workspaces: TaxpayerWorkspace[],
  workspaceId: string,
  incoming: import('../types/ura').ExternalSummaryRecord[]
): TaxpayerWorkspace[] {
  return workspaces.map((ws) => {
    if (ws.id !== workspaceId) return ws;
    const existing = [...(ws.externalRecords || [])];
    for (const rec of incoming) {
      // Deduplicate identical fileName + sourceType + financialYear (or manual entry for same sourceType + FY)
      const idx = existing.findIndex((e) =>
        rec.entryMode === 'manual_entry'
          ? e.sourceType === rec.sourceType &&
            e.financialYear === rec.financialYear &&
            e.entryMode === 'manual_entry'
          : e.sourceType === rec.sourceType &&
            e.financialYear === rec.financialYear &&
            e.fileName === rec.fileName
      );
      if (idx >= 0) {
        existing[idx] = rec;
      } else {
        existing.push(rec);
      }
    }
    return { ...ws, externalRecords: existing };
  });
}

export function deleteExternalRecordFromWorkspace(
  workspaces: TaxpayerWorkspace[],
  workspaceId: string,
  recordId: string
): TaxpayerWorkspace[] {
  return workspaces.map((ws) => {
    if (ws.id !== workspaceId) return ws;
    return {
      ...ws,
      externalRecords: (ws.externalRecords || []).filter((r) => r.id !== recordId),
    };
  });
}

export async function loadSampleUraReturns(): Promise<ParsedReturn[]> {
  const sampleFiles = [
    {
      url: '/assets/aistudio/Uganda_Revenue_Authority2_4e90e170.html',
      displayName: 'Uganda Revenue Authority (FY 2023-24).html',
    },
    {
      url: '/assets/aistudio/Uganda_Revenue_Authority_49981558.html',
      displayName: 'Uganda Revenue Authority (FY 2024-25).html',
    },
  ];
  const results: ParsedReturn[] = [];
  for (const sf of sampleFiles) {
    const res = await fetch(sf.url);
    if (!res.ok) {
      throw new Error(`Could not load sample return from ${sf.url} (${res.status})`);
    }
    const html = await res.text();
    results.push(parseUraHtmlString(html, sf.displayName, html.length));
  }
  return results;
}
