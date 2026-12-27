import React, { useCallback, useEffect, useRef, useState } from 'react';
import { jsPDF } from 'jspdf';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  Calculator,
  Check,
  ChevronDown,
  ChevronUp,
  Delete,
  Download,
  Eye,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Stamp,
  Trash2,
  X,
} from 'lucide-react';
import {
  OperationType,
  auth,
  db,
  formatFirestoreWriteError,
  handleFirestoreError,
} from '../firebase';
import {
  BANK_DETAILS,
  BRANCHES,
  BranchId,
  CompanyProfile,
  DEFAULT_COMPANY_PROFILE,
  INDIA_STATES_UT,
  clampStr,
  getBranchLabel,
  getBranchShortLabel,
  makeSafeDocId,
  numberToWordsINR,
  todayISO,
} from '../types/inventory';

interface QuoteLine {
  id: number;
  desc: string;
  qty: number;
  unit: string;
  rate: number;
  discountPct: number;
  gst: number;
}

interface SavedQuotation {
  id: string;
  quoteNo: string;
  quoteType: 'Customer' | 'Vendor';
  quoteDate: string;
  branch: BranchId;
  party: string;
  phone: string;
  address: string;
  gstin: string;
  place: string;
  rows: QuoteLine[];
  subTotal: number;
  taxTotal: number;
  grandTotal: number;
  updatedBy?: string;
  updatedByUid: string;
  includeStamp?: boolean;
  autoRoundOff?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

const QUOTE_UNITS = ['NOS', 'PCS', 'SET', 'KWP', 'MTR', 'BOX', 'KG'];

// Permanent public asset (never stripped by vite build's dist/assets/aistudio cleanup)
// Already cropped with crisp transparent alpha background.
const STAMP_IMAGE_PATH = '/assets/firm-stamp.png';
const STAMP_FALLBACK_ASPECT_RATIO = 496 / 854;

const QUOTATION_TERMS: Array<[string, string]> = [
  [
    'Payment',
    '100% advance payment along with confirmed order approval, unless otherwise agreed in writing.',
  ],
  [
    'Taxes & Duties',
    'GST and applicable statutory levies are charged as specified above; any revision in government tax rates at the time of invoicing shall apply.',
  ],
  [
    'Delivery & Freight',
    'Dispatch schedule will be confirmed upon receipt of payment. Freight, loading/unloading, and transit insurance are extra unless explicitly included.',
  ],
  [
    'Warranty',
    'Standard manufacturer warranty applies against manufacturing defects. Physical damage, electrical surges, or improper handling are excluded.',
  ],
  [
    'Validity',
    'This quotation is valid for 30 days from the date of issue and is subject to stock availability and market price revisions.',
  ],
  [
    'Jurisdiction',
    'Goods once sold will not be taken back or exchanged. All disputes are subject to Kannauj jurisdiction only.',
  ],
];

interface ProcessedStamp {
  dataUrl: string;
  aspectRatio: number; // height / width
}

function computeRoundOffTotals(rawTotal: number, enabled: boolean) {
  const cleanRaw = Math.round(rawTotal * 100) / 100;
  if (!enabled) {
    return { rawTotal: cleanRaw, roundOff: 0, finalTotal: cleanRaw };
  }
  const rounded = Math.round(cleanRaw);
  const diff = Math.round((rounded - cleanRaw) * 100) / 100;
  return { rawTotal: cleanRaw, roundOff: diff, finalTotal: rounded };
}

function formatRoundOffValue(val: number): string {
  const fixed = Math.abs(val).toFixed(2);
  return val >= 0 ? `+${fixed}` : `-${fixed}`;
}

let cachedStampPromise: Promise<ProcessedStamp | null> | null = null;

/**
 * Loads the pre-cropped transparent firm rubber stamp PNG as a data URL
 * for instant embedding inside jsPDF documents.
 */
function getTransparentStampDataUrl(): Promise<ProcessedStamp | null> {
  if (cachedStampPromise) return cachedStampPromise;

  cachedStampPromise = (async () => {
    try {
      const res = await fetch(STAMP_IMAGE_PATH);
      if (!res.ok) return null;
      const blob = await res.blob();
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Failed to read stamp image'));
        reader.readAsDataURL(blob);
      });
      const aspectRatio = await new Promise<number>((resolve) => {
        const img = new Image();
        img.onload = () => {
          resolve(img.naturalWidth > 0 ? img.naturalHeight / img.naturalWidth : STAMP_FALLBACK_ASPECT_RATIO);
        };
        img.onerror = () => resolve(STAMP_FALLBACK_ASPECT_RATIO);
        img.src = dataUrl;
      });
      return { dataUrl, aspectRatio };
    } catch {
      return null;
    }
  })();

  return cachedStampPromise;
}

/**
 * Safe recursive-descent arithmetic expression parser (+, -, *, /, parentheses).
 * Never uses eval() or Function().
 */
function evaluateSafeMath(rawInput: string): number | null {
  const normalized = rawInput
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/,/g, '')
    .trim();

  if (!normalized) return null;

  type Token =
    | { type: 'num'; value: number }
    | { type: 'op'; value: '+' | '-' | '*' | '/' | '(' | ')' };

  const tokens: Token[] = [];
  let i = 0;

  while (i < normalized.length) {
    const ch = normalized[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if ((ch >= '0' && ch <= '9') || ch === '.') {
      let numStr = '';
      let dotCount = 0;
      while (i < normalized.length && ((normalized[i] >= '0' && normalized[i] <= '9') || normalized[i] === '.')) {
        if (normalized[i] === '.') dotCount += 1;
        if (dotCount > 1) return null;
        numStr += normalized[i];
        i += 1;
      }
      if (numStr === '.') return null;
      const num = Number(numStr);
      if (!Number.isFinite(num)) return null;
      tokens.push({ type: 'num', value: num });
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '(' || ch === ')') {
      tokens.push({ type: 'op', value: ch });
      i += 1;
      continue;
    }
    return null;
  }

  if (tokens.length === 0) return null;

  let pos = 0;

  const parseExpression = (): number | null => {
    let left = parseTerm();
    if (left === null) return null;
    while (pos < tokens.length) {
      const tok = tokens[pos];
      if (tok.type === 'op' && (tok.value === '+' || tok.value === '-')) {
        pos += 1;
        const right = parseTerm();
        if (right === null) return null;
        left = tok.value === '+' ? left + right : left - right;
      } else {
        break;
      }
    }
    return left;
  };

  const parseTerm = (): number | null => {
    let left = parseFactor();
    if (left === null) return null;
    while (pos < tokens.length) {
      const tok = tokens[pos];
      if (tok.type === 'op' && (tok.value === '*' || tok.value === '/')) {
        pos += 1;
        const right = parseFactor();
        if (right === null) return null;
        if (tok.value === '/') {
          if (right === 0) return null;
          left = left / right;
        } else {
          left = left * right;
        }
      } else {
        break;
      }
    }
    return left;
  };

  const parseFactor = (): number | null => {
    if (pos >= tokens.length) return null;
    const tok = tokens[pos];
    if (tok.type === 'op' && (tok.value === '+' || tok.value === '-')) {
      pos += 1;
      const inner = parseFactor();
      if (inner === null) return null;
      return tok.value === '-' ? -inner : inner;
    }
    if (tok.type === 'op' && tok.value === '(') {
      pos += 1;
      const inner = parseExpression();
      if (inner === null) return null;
      const closeTok = tokens[pos];
      if (!closeTok || closeTok.type !== 'op' || closeTok.value !== ')') return null;
      pos += 1;
      return inner;
    }
    if (tok.type === 'num') {
      pos += 1;
      return tok.value;
    }
    return null;
  };

  const result = parseExpression();
  if (result === null || pos !== tokens.length || !Number.isFinite(result)) {
    return null;
  }
  return Math.round(result * 100) / 100;
}

export const QuotationPage: React.FC<{
  company: CompanyProfile;
  isAdmin: boolean;
  defaultBranch?: BranchId;
  onNotify: (msg: string) => void;
}> = ({ company, isAdmin, defaultBranch = 'gursahaiganj', onNotify }) => {
  const [branch, setBranch] = useState<BranchId>(defaultBranch);
  const [quoteType, setQuoteType] = useState<'Customer' | 'Vendor'>('Customer');
  const [quoteNumber, setQuoteNumber] = useState('');
  const [quoteDate, setQuoteDate] = useState(todayISO());
  const [party, setParty] = useState('');
  const [mobile, setMobile] = useState('');
  const [address, setAddress] = useState('');
  const [gstin, setGstin] = useState('');
  const [place, setPlace] = useState('');

  useEffect(() => {
    setBranch(defaultBranch);
  }, [defaultBranch]);

  const [rows, setRows] = useState<QuoteLine[]>([
    { id: 1, desc: '', qty: 1, unit: 'NOS', rate: 0, discountPct: 0, gst: 18 },
  ]);

  const [activeRowId, setActiveRowId] = useState<number>(1);
  const [unitModalRowId, setUnitModalRowId] = useState<number | null>(null);
  const [justFilledRowId, setJustFilledRowId] = useState<number | null>(null);

  // Busy-style Floating / Collapsible Calculator state
  const [calcOpen, setCalcOpen] = useState(false);
  const [calcMinimized, setCalcMinimized] = useState(false);
  const [calcExpr, setCalcExpr] = useState('');
  const [calcFormulaNote, setCalcFormulaNote] = useState('');
  const calcInputRef = useRef<HTMLInputElement | null>(null);
  const pulseTimerRef = useRef<number | null>(null);

  const [previewOpen, setPreviewOpen] = useState(false);
  const [includeStamp, setIncludeStamp] = useState(true);
  const [autoRoundOff, setAutoRoundOff] = useState(true);
  const [stampAsset, setStampAsset] = useState<ProcessedStamp | null>(null);
  const [togglingStampId, setTogglingStampId] = useState<string | null>(null);
  const [togglingRoundOffId, setTogglingRoundOffId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void getTransparentStampDataUrl().then((res) => {
      if (active && res) setStampAsset(res);
    });
    return () => {
      active = false;
    };
  }, []);

  // Saved quotations & auto-save state
  const [editingQuoteId, setEditingQuoteId] = useState<string | null>(null);
  const [savedQuotes, setSavedQuotes] = useState<SavedQuotation[]>([]);
  const [loadingQuotes, setLoadingQuotes] = useState(false);
  const [savingQuote, setSavingQuote] = useState(false);
  const [confirmDeleteQuote, setConfirmDeleteQuote] = useState<SavedQuotation | null>(null);
  const [viewingQuote, setViewingQuote] = useState<SavedQuotation | null>(null);
  const [deletingQuoteId, setDeletingQuoteId] = useState<string | null>(null);

  const loadSavedQuotes = useCallback(async () => {
    if (!isAdmin) return;
    setLoadingQuotes(true);
    try {
      const q = query(collection(db, 'quotations'), orderBy('updatedAt', 'desc'), limit(100));
      const snap = await getDocs(q);
      const list: SavedQuotation[] = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          quoteNo: String(data.quoteNo || 'AJE/QUO/001'),
          quoteType: data.quoteType === 'Vendor' ? 'Vendor' : 'Customer',
          quoteDate: String(data.quoteDate || todayISO()),
          branch: data.branch === 'kanpur' ? 'kanpur' : 'gursahaiganj',
          party: String(data.party || ''),
          phone: String(data.phone || ''),
          address: String(data.address || ''),
          gstin: String(data.gstin || ''),
          place: String(data.place || ''),
          rows: Array.isArray(data.rows) ? (data.rows as QuoteLine[]) : [],
          subTotal: Number(data.subTotal) || 0,
          taxTotal: Number(data.taxTotal) || 0,
          grandTotal: Number(data.grandTotal) || 0,
          updatedBy: String(data.updatedBy || ''),
          updatedByUid: String(data.updatedByUid || ''),
          includeStamp: data.includeStamp !== false,
          autoRoundOff: data.autoRoundOff !== false,
          createdAt: data.createdAt,
          updatedAt: data.updatedAt,
        };
      });
      setSavedQuotes(list);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.LIST, 'quotations');
      } catch (wrapped) {
        console.warn('Could not load quotations:', wrapped);
      }
    } finally {
      setLoadingQuotes(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    void loadSavedQuotes();
  }, [loadSavedQuotes]);

  const computedRows = rows.map((r) => {
    const discPct = Math.max(0, Math.min(100, Number(r.discountPct) || 0));
    const effectiveRate = (Number(r.rate) || 0) * (1 - discPct / 100);
    const base = (Number(r.qty) || 0) * effectiveRate;
    const tax = (base * (Number(r.gst) || 0)) / 100;
    return { ...r, effectiveRate, base, tax, total: base + tax };
  });

  const baseSum = computedRows.reduce((s, r) => s + r.base, 0);
  const taxSum = computedRows.reduce((s, r) => s + r.tax, 0);
  const cgst = taxSum / 2;
  const sgst = taxSum / 2;
  const rawGrandTotal = baseSum + taxSum;
  const { roundOff, finalTotal: grandTotal } = computeRoundOffTotals(rawGrandTotal, autoRoundOff);

  const targetRowId =
    unitModalRowId && rows.some((r) => r.id === unitModalRowId)
      ? unitModalRowId
      : rows.some((r) => r.id === activeRowId)
        ? activeRowId
        : rows[rows.length - 1]?.id ?? 1;

  const targetRowIndex = Math.max(
    0,
    rows.findIndex((r) => r.id === targetRowId)
  );
  const targetRow = rows[targetRowIndex];
  const unitModalRow = unitModalRowId
    ? computedRows.find((r) => r.id === unitModalRowId) || null
    : null;

  const evaluatedValue = evaluateSafeMath(calcExpr);

  const openCalculatorForRow = useCallback(
    (rowId?: number, prefillRate?: number) => {
      const chosenId =
        rowId && rows.some((r) => r.id === rowId)
          ? rowId
          : rows.some((r) => r.id === activeRowId)
            ? activeRowId
            : rows[rows.length - 1]?.id;

      if (chosenId) {
        setActiveRowId(chosenId);
        const found = rows.find((r) => r.id === chosenId);
        if (prefillRate !== undefined && prefillRate > 0) {
          setCalcExpr(String(prefillRate));
        } else if (!calcExpr && found && found.rate > 0) {
          setCalcExpr(String(found.rate));
        }
      }
      setCalcFormulaNote('');
      setCalcOpen(true);
      setCalcMinimized(false);
      window.setTimeout(() => {
        calcInputRef.current?.focus();
        calcInputRef.current?.select();
      }, 60);
    },
    [activeRowId, calcExpr, rows]
  );

  // Global F10 shortcut inside Quotation (Busy Accounting Software style)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F10') {
        e.preventDefault();
        if (calcOpen && !calcMinimized) {
          setCalcOpen(false);
        } else {
          openCalculatorForRow(unitModalRowId ?? activeRowId);
        }
      } else if (e.key === 'Escape') {
        if (calcOpen) {
          setCalcOpen(false);
        } else if (unitModalRowId !== null) {
          setUnitModalRowId(null);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeRowId, calcMinimized, calcOpen, openCalculatorForRow, unitModalRowId]);

  useEffect(() => {
    return () => {
      if (pulseTimerRef.current) window.clearTimeout(pulseTimerRef.current);
    };
  }, []);

  const addRow = () => {
    const newId = Date.now() + Math.floor(Math.random() * 1000);
    setRows((prev) => [
      ...prev,
      { id: newId, desc: '', qty: 1, unit: 'NOS', rate: 0, discountPct: 0, gst: 18 },
    ]);
    setActiveRowId(newId);
  };

  const updateRow = (id: number, patch: Partial<QuoteLine>) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const removeRow = (id: number) => {
    setRows((prev) => {
      if (prev.length <= 1) {
        onNotify('At least one quotation row is required');
        return prev;
      }
      const next = prev.filter((r) => r.id !== id);
      if (activeRowId === id && next.length > 0) {
        setActiveRowId(next[next.length - 1].id);
      }
      if (unitModalRowId === id) {
        setUnitModalRowId(null);
      }
      return next;
    });
  };

  const applyReverseGstShortcut = (gstRate: number) => {
    const current = evaluateSafeMath(calcExpr);
    if (current === null || current <= 0) {
      onNotify('Enter an inclusive amount first (e.g. 15500 or 35500)');
      calcInputRef.current?.focus();
      return;
    }
    const divisor = Number((1 + gstRate / 100).toFixed(2));
    const exclusive = Math.round((current / divisor) * 100) / 100;
    setCalcExpr(`${current}/${divisor}`);
    setCalcFormulaNote(`${current} ÷ ${divisor} (-${gstRate}% GST) = ₹${exclusive.toFixed(2)}`);
    calcInputRef.current?.focus();
  };

  const handleEvaluateOnly = () => {
    const val = evaluateSafeMath(calcExpr);
    if (val === null) {
      onNotify('Invalid math expression. Example: 35500/1.05');
      return;
    }
    setCalcFormulaNote(`${calcExpr} = ₹${val.toFixed(2)}`);
    setCalcExpr(val.toFixed(2));
  };

  const handleApplyCalculatorToRow = (closeAfter = true) => {
    const val = evaluateSafeMath(calcExpr);
    if (val === null || val < 0) {
      onNotify('Enter a valid amount or expression (e.g. 15500/1.05)');
      calcInputRef.current?.focus();
      return;
    }
    const finalRate = Math.round(val * 100) / 100;
    updateRow(targetRowId, { rate: finalRate });
    setJustFilledRowId(targetRowId);
    if (pulseTimerRef.current) window.clearTimeout(pulseTimerRef.current);
    pulseTimerRef.current = window.setTimeout(() => setJustFilledRowId(null), 1300);

    onNotify(`Rate ₹${finalRate.toFixed(2)} autofilled in Row #${targetRowIndex + 1}`);
    if (closeAfter) {
      setCalcOpen(false);
    }
  };

  const appendCalcToken = (tok: string) => {
    setCalcFormulaNote('');
    setCalcExpr((prev) => `${prev}${tok}`);
    calcInputRef.current?.focus();
  };

  const effectiveCompany = {
    name: company.name || DEFAULT_COMPANY_PROFILE.name,
    address:
      branch === 'kanpur'
        ? company.kanpurAddress || DEFAULT_COMPANY_PROFILE.kanpurAddress || company.address || DEFAULT_COMPANY_PROFILE.address
        : company.address || DEFAULT_COMPANY_PROFILE.address,
    phone:
      branch === 'kanpur'
        ? company.kanpurPhone || DEFAULT_COMPANY_PROFILE.kanpurPhone || company.phone || DEFAULT_COMPANY_PROFILE.phone
        : company.phone || DEFAULT_COMPANY_PROFILE.phone,
    email: company.email || DEFAULT_COMPANY_PROFILE.email,
    gst: company.gst || DEFAULT_COMPANY_PROFILE.gst,
    branchLabel: getBranchLabel(branch),
  };

  const quoteNo = quoteNumber.trim() || 'AJE/QUO/001';
  const formattedDate = quoteDate.includes('-') ? quoteDate.split('-').reverse().join('/') : quoteDate;
  const validRows = computedRows.filter((r) => r.desc.trim() && r.qty > 0);
  const gstSlabs = [...new Set(validRows.filter((r) => r.gst > 0).map((r) => r.gst))].sort(
    (a, b) => a - b
  );

  const validateQuote = () => {
    if (!isAdmin) {
      onNotify('Only Admin can generate quotations');
      return false;
    }
    if (!party.trim() || validRows.length === 0) {
      onNotify('Enter party name and at least one valid item');
      return false;
    }
    return true;
  };

  const persistQuotation = async (opts?: { silent?: boolean }): Promise<string | null> => {
    const uid = auth.currentUser?.uid;
    if (!isAdmin || !uid) return null;
    if (!party.trim() || validRows.length === 0) return null;

    setSavingQuote(true);
    const id = editingQuoteId || makeSafeDocId('quo');
    const cleanRows: QuoteLine[] = validRows.slice(0, 100).map((r, i) => ({
      id: i + 1,
      desc: clampStr(r.desc, 220),
      qty: Math.max(0, Number(r.qty) || 0),
      unit: clampStr(r.unit || 'NOS', 20),
      rate: Math.max(0, Number(r.rate) || 0),
      discountPct: Math.max(0, Math.min(100, Number(r.discountPct) || 0)),
      gst: Math.max(0, Math.min(100, Number(r.gst) || 0)),
    }));
    const payload = {
      quoteNo: clampStr(quoteNo, 64) || 'AJE/QUO/001',
      quoteType,
      quoteDate: clampStr(quoteDate, 20),
      branch,
      party: clampStr(party, 200),
      phone: clampStr(mobile, 40),
      address: clampStr(address, 400),
      gstin: clampStr(gstin, 40),
      place: clampStr(place, 80),
      rows: cleanRows,
      subTotal: Math.max(0, Number(baseSum.toFixed(2))),
      taxTotal: Math.max(0, Number(taxSum.toFixed(2))),
      grandTotal: Math.max(0, Number(grandTotal.toFixed(2))),
      updatedBy: clampStr(auth.currentUser?.displayName || auth.currentUser?.email || 'Admin', 120),
      updatedByUid: uid,
      includeStamp,
      autoRoundOff,
      updatedAt: serverTimestamp(),
      ...(editingQuoteId ? {} : { createdAt: serverTimestamp() }),
    };

    try {
      await setDoc(doc(db, 'quotations', id), payload, { merge: true });
      setEditingQuoteId(id);
      if (!opts?.silent) {
        onNotify(editingQuoteId ? 'Quotation updated.' : 'Quotation saved.');
      }
      void loadSavedQuotes();
      return id;
    } catch (err) {
      onNotify(formatFirestoreWriteError(err));
      return null;
    } finally {
      setSavingQuote(false);
    }
  };

  const handleLoadQuoteForEdit = (q: SavedQuotation) => {
    setEditingQuoteId(q.id);
    setBranch(q.branch);
    setQuoteType(q.quoteType);
    setQuoteNumber(q.quoteNo);
    setQuoteDate(q.quoteDate || todayISO());
    setParty(q.party);
    setMobile(q.phone);
    setAddress(q.address);
    setGstin(q.gstin);
    setPlace(q.place);
    setIncludeStamp(q.includeStamp !== false);
    setAutoRoundOff(q.autoRoundOff !== false);
    const loadedRows =
      q.rows.length > 0
        ? q.rows.map((r, i) => ({
            id: i + 1,
            desc: String(r.desc || ''),
            qty: Number(r.qty) || 1,
            unit: String(r.unit || 'NOS'),
            rate: Number(r.rate) || 0,
            discountPct: Number(r.discountPct) || 0,
            gst: Number(r.gst) || 0,
          }))
        : [{ id: 1, desc: '', qty: 1, unit: 'NOS', rate: 0, discountPct: 0, gst: 18 }];
    setRows(loadedRows);
    setActiveRowId(1);
    onNotify(`Loaded ${q.quoteNo} for editing.`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleResetNewQuote = () => {
    setEditingQuoteId(null);
    setQuoteNumber('');
    setQuoteDate(todayISO());
    setParty('');
    setMobile('');
    setAddress('');
    setGstin('');
    setPlace('');
    setIncludeStamp(true);
    setAutoRoundOff(true);
    setRows([{ id: 1, desc: '', qty: 1, unit: 'NOS', rate: 0, discountPct: 0, gst: 18 }]);
    setActiveRowId(1);
    onNotify('Ready for a new quotation.');
  };

  const handleConfirmDeleteQuote = async () => {
    if (!confirmDeleteQuote) return;
    const target = confirmDeleteQuote;
    setDeletingQuoteId(target.id);
    try {
      await deleteDoc(doc(db, 'quotations', target.id));
      setSavedQuotes((prev) => prev.filter((item) => item.id !== target.id));
      if (editingQuoteId === target.id) {
        setEditingQuoteId(null);
      }
      if (viewingQuote?.id === target.id) {
        setViewingQuote(null);
      }
      setConfirmDeleteQuote(null);
      onNotify(`Deleted quotation ${target.quoteNo}.`);
    } catch (err) {
      onNotify(formatFirestoreWriteError(err));
    } finally {
      setDeletingQuoteId(null);
    }
  };

  const generateAndSavePdf = async (params: {
    branch: BranchId;
    quoteType: 'Customer' | 'Vendor';
    quoteNo: string;
    formattedDate: string;
    party: string;
    mobile: string;
    address: string;
    gstin: string;
    place: string;
    includeStamp: boolean;
    autoRoundOff: boolean;
    rows: Array<QuoteLine & { effectiveRate: number; base: number; tax: number; total: number }>;
    baseSum: number;
    rawGrandTotal: number;
  }) => {
    try {
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const left = 10;
      const width = 190;
      let y = 10;

      const comp = {
        name: company.name || DEFAULT_COMPANY_PROFILE.name,
        address:
          params.branch === 'kanpur'
            ? company.kanpurAddress || DEFAULT_COMPANY_PROFILE.kanpurAddress || company.address || DEFAULT_COMPANY_PROFILE.address
            : company.address || DEFAULT_COMPANY_PROFILE.address,
        phone:
          params.branch === 'kanpur'
            ? company.kanpurPhone || DEFAULT_COMPANY_PROFILE.kanpurPhone || company.phone || DEFAULT_COMPANY_PROFILE.phone
            : company.phone || DEFAULT_COMPANY_PROFILE.phone,
        email: company.email || DEFAULT_COMPANY_PROFILE.email,
        gst: company.gst || DEFAULT_COMPANY_PROFILE.gst,
        branchLabel: getBranchLabel(params.branch),
      };

      const slabs = [...new Set(params.rows.filter((r) => r.gst > 0).map((r) => r.gst))].sort(
        (a, b) => a - b
      );

      // Header box (larger executive fonts)
      pdf.setLineWidth(0.45);
      pdf.rect(left, y, width, 30);
      try {
        const res = await fetch('/assets/logo.png');
        const blob = await res.blob();
        const dataUrl = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(String(reader.result));
          reader.readAsDataURL(blob);
        });
        pdf.addImage(dataUrl, 'PNG', left + 3, y + 3, 28, 24);
      } catch {
        // continue without image if offline
      }

      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(16.5);
      pdf.setTextColor(109, 37, 43);
      pdf.text(comp.name.toUpperCase(), left + 95, y + 7.5, { align: 'center' });

      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(9.5);
      pdf.setTextColor(20, 20, 20);
      pdf.text(comp.address, left + 95, y + 13.5, { align: 'center', maxWidth: 94 });
      pdf.text(`Mob: ${comp.phone} | ${comp.branchLabel}`, left + 95, y + 21, { align: 'center' });
      pdf.text(`Email Id : ${comp.email}`, left + 95, y + 26.8, { align: 'center' });

      pdf.setFontSize(9);
      pdf.text(`GSTIN: ${comp.gst}`, left + width - 3, y + 7, { align: 'right' });
      pdf.text(`Quotation# ${params.quoteNo}`, left + width - 3, y + 13.5, { align: 'right' });
      pdf.text(`Date: ${params.formattedDate}`, left + width - 3, y + 20, { align: 'right' });
      pdf.text(`For: ${params.quoteType}`, left + width - 3, y + 26.5, { align: 'right' });
      y += 30;

      // Party grid
      pdf.setDrawColor(55, 65, 81);
      pdf.setTextColor(15, 23, 42);
      pdf.rect(left, y, width / 2, 24, 'S');
      pdf.rect(left + width / 2, y, width / 2, 24, 'S');
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(10);
      pdf.text(
        params.quoteType === 'Vendor' ? 'Vendor Details:' : 'Customer Details:',
        left + 3,
        y + 5.5
      );
      pdf.text('Shipping Address:', left + width / 2 + 3, y + 5.5);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(9.5);
      pdf.text(
        `${params.quoteType === 'Vendor' ? 'Vendor Name' : 'Customer Name'}: ${params.party.trim()}`,
        left + 3,
        y + 11,
        { maxWidth: 88 }
      );
      pdf.text(`Mob: ${params.mobile || '—'}`, left + 3, y + 16.5);
      if (params.gstin.trim()) {
        pdf.text(`GSTIN: ${params.gstin.trim()}`, left + 3, y + 21.8);
      }
      pdf.text(params.address || '—', left + width / 2 + 3, y + 11, { maxWidth: 88 });
      pdf.text(`Place of Supply: ${params.place || '—'}`, left + width / 2 + 3, y + 21.8);
      y += 24;

      // QUOTATION banner (single filled rect, then stroke & dark readable text)
      pdf.setFillColor(203, 213, 225);
      pdf.rect(left, y, width, 8.5, 'F');
      pdf.setDrawColor(55, 65, 81);
      pdf.rect(left, y, width, 8.5, 'S');
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(13.5);
      pdf.setTextColor(15, 23, 42);
      pdf.text('QUOTATION', left + width / 2, y + 5.8, { align: 'center' });
      y += 8.5;

      // Items header
      const cols = [13, 61, 15, 24, 14, 26, 13, 24];
      const headers = ['SR', 'ITEM', 'UNIT', 'RATE/ITEM', 'QTY', 'TAXABLE', 'GST', 'AMOUNT'];
      pdf.setFillColor(226, 232, 240);
      pdf.rect(left, y, width, 8, 'F');
      pdf.setDrawColor(55, 65, 81);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(8.5);
      pdf.setTextColor(15, 23, 42);
      let x = left;
      headers.forEach((h, idx) => {
        pdf.rect(x, y, cols[idx], 8, 'S');
        pdf.text(h, x + cols[idx] / 2, y + 5.4, { align: 'center' });
        x += cols[idx];
      });
      y += 8;

      // Items rows
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(9.5);
      pdf.setDrawColor(75, 85, 99);
      pdf.setTextColor(15, 23, 42);
      params.rows.forEach((r, idx) => {
        const descLines = pdf.splitTextToSize(r.desc, cols[1] - 4) as string[];
        const rowH = Math.max(8.5, descLines.length * 4.6 + 3.5);
        if (y + rowH > 265) {
          pdf.addPage();
          y = 14;
        }
        x = left;
        const vals = [
          String(idx + 1),
          descLines,
          r.unit || 'NOS',
          Number(r.effectiveRate).toFixed(2),
          String(r.qty),
          r.base.toFixed(2),
          `${r.gst}%`,
          r.total.toFixed(2),
        ];
        vals.forEach((v, cIdx) => {
          pdf.rect(x, y, cols[cIdx], rowH, 'S');
          pdf.setTextColor(15, 23, 42);
          if (cIdx === 0 || cIdx === 2 || cIdx === 4 || cIdx === 6) {
            pdf.text(String(v), x + cols[cIdx] / 2, y + 5.6, { align: 'center' });
          } else if (cIdx === 1) {
            pdf.text(v as string[], x + 2, y + 5.6);
          } else {
            pdf.text(String(v), x + cols[cIdx] - 2, y + 5.6, { align: 'right' });
          }
          x += cols[cIdx];
        });
        y += rowH;
      });

      if (y > 225) {
        pdf.addPage();
        y = 14;
      }

      // Totals Box on right
      const totX = left + width - 86;
      const totW = 86;
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(9.5);
      pdf.setDrawColor(75, 85, 99);
      pdf.setTextColor(15, 23, 42);
      pdf.rect(totX, y, totW, 7.2, 'S');
      pdf.text('Taxable Amount', totX + 3, y + 5);
      pdf.text(params.baseSum.toFixed(2), totX + totW - 3, y + 5, { align: 'right' });
      y += 7.2;

      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(9.5);
      slabs.forEach((rate) => {
        const slabBase = params.rows.filter((r) => r.gst === rate).reduce((s, r) => s + r.base, 0);
        const halfTax = (slabBase * rate) / 200;
        pdf.rect(totX, y, totW, 6.8, 'S');
        pdf.text(`SGST ${(rate / 2).toFixed(2)}%`, totX + 3, y + 4.8);
        pdf.text(halfTax.toFixed(2), totX + totW - 3, y + 4.8, { align: 'right' });
        y += 6.8;
        pdf.rect(totX, y, totW, 6.8, 'S');
        pdf.text(`CGST ${(rate / 2).toFixed(2)}%`, totX + 3, y + 4.8);
        pdf.text(halfTax.toFixed(2), totX + totW - 3, y + 4.8, { align: 'right' });
        y += 6.8;
      });

      const { roundOff: pdfRoundOff, finalTotal: pdfFinalTotal } = computeRoundOffTotals(
        params.rawGrandTotal,
        params.autoRoundOff
      );
      if (params.autoRoundOff && Math.abs(pdfRoundOff) >= 0.005) {
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(9.5);
        pdf.setDrawColor(75, 85, 99);
        pdf.setTextColor(15, 23, 42);
        pdf.rect(totX, y, totW, 6.8, 'S');
        pdf.text('Round Off', totX + 3, y + 4.8);
        pdf.text(formatRoundOffValue(pdfRoundOff), totX + totW - 3, y + 4.8, { align: 'right' });
        y += 6.8;
      }

      pdf.setFillColor(187, 247, 208);
      pdf.rect(totX, y, totW, 8.5, 'F');
      pdf.setDrawColor(55, 65, 81);
      pdf.rect(totX, y, totW, 8.5, 'S');
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(11);
      pdf.setTextColor(15, 23, 42);
      pdf.text('GRAND TOTAL', totX + 3, y + 5.8);
      pdf.text(pdfFinalTotal.toFixed(2), totX + totW - 3, y + 5.8, { align: 'right' });
      y += 12.5;

      // Amount in words
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(10);
      pdf.setTextColor(15, 23, 42);
      pdf.text(
        `Total amount in words: INR ${numberToWordsINR(Math.round(pdfFinalTotal))} Only.`,
        left + width / 2,
        y,
        { align: 'center', maxWidth: 184 }
      );
      y += 13;

      // Bank Details & Authorized Signatory (with optional realistic transparent stamp)
      const bankY = Math.max(y, 178);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(10.5);
      pdf.setTextColor(15, 23, 42);
      pdf.text('Vendor Bank Details :', left + 4, bankY);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(9.5);
      const bankRows = [
        ['Bank Name', BANK_DETAILS.name],
        ['Account Holder Name', BANK_DETAILS.holder],
        ['Account Number', BANK_DETAILS.account],
        ['IFSC Code', BANK_DETAILS.ifsc],
        ['Branch', BANK_DETAILS.branch],
      ];
      bankRows.forEach(([k, v], i) => {
        pdf.text(k, left + 4, bankY + 6.5 + i * 5.8);
        pdf.text(v, left + 54, bankY + 6.5 + i * 5.8);
      });

      pdf.setDrawColor(55, 65, 81);
      pdf.line(left + 132, bankY + 25, left + 182, bankY + 25);

      if (params.includeStamp) {
        try {
          const stamp = stampAsset || (await getTransparentStampDataUrl());
          if (stamp) {
            const stampW = 54;
            const stampH = stampW * stamp.aspectRatio;
            // Center circular seal directly above "Authorized Signatory"
            const stampX = left + 125;
            const stampY = bankY + 26.5 - stampH;
            pdf.addImage(stamp.dataUrl, 'PNG', stampX, stampY, stampW, stampH, undefined, 'FAST');
          }
        } catch {
          // continue without stamp if unavailable
        }
      }

      pdf.setFontSize(9.5);
      pdf.setTextColor(15, 23, 42);
      pdf.text('Authorized Signatory', left + 157, bankY + 30.5, { align: 'center' });

      let termsY = bankY + 39;
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(10);
      pdf.setTextColor(15, 23, 42);
      pdf.text('Terms & Conditions', left + 4, termsY);
      termsY += 5.5;
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8.2);
      QUOTATION_TERMS.forEach(([k, v], idx) => {
        const line = `${idx + 1}. ${k}: ${v}`;
        const wrapped = pdf.splitTextToSize(line, 182) as string[];
        if (termsY + wrapped.length * 4 > 286) {
          pdf.addPage();
          termsY = 16;
        }
        pdf.text(wrapped, left + 4, termsY);
        termsY += wrapped.length * 3.9 + 1.1;
      });

      pdf.save(`${params.quoteNo.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`);
      onNotify('Quotation PDF downloaded');
    } catch (err) {
      console.error(err);
      onNotify('Could not generate PDF. Try Print Preview instead.');
    }
  };

  const handleDownloadPDF = async () => {
    if (!validateQuote()) return;
    void persistQuotation({ silent: true });
    await generateAndSavePdf({
      branch,
      quoteType,
      quoteNo,
      formattedDate,
      party,
      mobile,
      address,
      gstin,
      place,
      includeStamp,
      autoRoundOff,
      rows: validRows,
      baseSum,
      rawGrandTotal,
    });
  };

  const handleDownloadSavedQuotePDF = async (q: SavedQuotation) => {
    const qRows = (q.rows || []).map((r, i) => {
      const eff = r.rate * (1 - (r.discountPct || 0) / 100);
      const base = eff * (r.qty || 0);
      const tax = (base * (r.gst || 0)) / 100;
      return { ...r, id: i + 1, effectiveRate: eff, base, tax, total: base + tax };
    });
    const qBase = qRows.reduce((s, r) => s + r.base, 0);
    const qRawGrand = qRows.reduce((s, r) => s + r.total, 0);
    const qDate = q.quoteDate.includes('-') ? q.quoteDate.split('-').reverse().join('/') : q.quoteDate;
    await generateAndSavePdf({
      branch: q.branch,
      quoteType: q.quoteType,
      quoteNo: q.quoteNo,
      formattedDate: qDate,
      party: q.party,
      mobile: q.phone,
      address: q.address,
      gstin: q.gstin,
      place: q.place,
      includeStamp: q.includeStamp !== false,
      autoRoundOff: q.autoRoundOff !== false,
      rows: qRows,
      baseSum: qBase,
      rawGrandTotal: qRawGrand,
    });
  };

  const handleToggleSavedQuoteStamp = async (q: SavedQuotation) => {
    const current = q.includeStamp !== false;
    const next = !current;
    setTogglingStampId(q.id);
    // Update UI immediately so preview responds instantly
    setViewingQuote((prev) => (prev && prev.id === q.id ? { ...prev, includeStamp: next } : prev));
    setSavedQuotes((prev) =>
      prev.map((item) => (item.id === q.id ? { ...item, includeStamp: next } : item))
    );
    if (editingQuoteId === q.id) {
      setIncludeStamp(next);
    }
    try {
      await updateDoc(doc(db, 'quotations', q.id), {
        includeStamp: next,
        updatedAt: serverTimestamp(),
      });
      onNotify(next ? 'Authorized Signatory stamp added.' : 'Authorized Signatory stamp removed.');
    } catch (err) {
      // Revert if write fails
      setViewingQuote((prev) => (prev && prev.id === q.id ? { ...prev, includeStamp: current } : prev));
      setSavedQuotes((prev) =>
        prev.map((item) => (item.id === q.id ? { ...item, includeStamp: current } : item))
      );
      if (editingQuoteId === q.id) {
        setIncludeStamp(current);
      }
      onNotify(formatFirestoreWriteError(err));
    } finally {
      setTogglingStampId(null);
    }
  };

  const handleToggleSavedQuoteRoundOff = async (q: SavedQuotation) => {
    const current = q.autoRoundOff !== false;
    const next = !current;
    const qRawGrand = (q.rows || []).reduce((sum, r) => {
      const eff = r.rate * (1 - (r.discountPct || 0) / 100);
      const base = eff * (r.qty || 0);
      const tax = (base * (r.gst || 0)) / 100;
      return sum + base + tax;
    }, 0);
    const prevTotal = computeRoundOffTotals(qRawGrand, current).finalTotal;
    const nextTotal = computeRoundOffTotals(qRawGrand, next).finalTotal;

    setTogglingRoundOffId(q.id);
    setViewingQuote((prev) =>
      prev && prev.id === q.id ? { ...prev, autoRoundOff: next, grandTotal: nextTotal } : prev
    );
    setSavedQuotes((prev) =>
      prev.map((item) =>
        item.id === q.id ? { ...item, autoRoundOff: next, grandTotal: nextTotal } : item
      )
    );
    if (editingQuoteId === q.id) {
      setAutoRoundOff(next);
    }
    try {
      await updateDoc(doc(db, 'quotations', q.id), {
        autoRoundOff: next,
        grandTotal: Math.max(0, Number(nextTotal.toFixed(2))),
        updatedAt: serverTimestamp(),
      });
      onNotify(next ? 'Auto Round Off enabled.' : 'Auto Round Off disabled.');
    } catch (err) {
      setViewingQuote((prev) =>
        prev && prev.id === q.id ? { ...prev, autoRoundOff: current, grandTotal: prevTotal } : prev
      );
      setSavedQuotes((prev) =>
        prev.map((item) =>
          item.id === q.id ? { ...item, autoRoundOff: current, grandTotal: prevTotal } : item
        )
      );
      if (editingQuoteId === q.id) {
        setAutoRoundOff(current);
      }
      onNotify(formatFirestoreWriteError(err));
    } finally {
      setTogglingRoundOffId(null);
    }
  };

  return (
    <div className="rounded-[17px] border border-[#e9eef4] bg-white p-5 shadow-[0_3px_14px_rgba(20,35,55,0.035)] space-y-5">
      <div>
        <h2 className="mb-3 text-xl font-extrabold text-[#202938]">Create Quotation</h2>
        <div className="rounded-xl bg-[#eef5ff] p-3.5 text-[13px] text-[#315d96]">
          Create a customer or vendor quotation. Click <b>Unit</b> on any row to adjust Unit/Rate, or press <kbd className="rounded border border-[#b9d0ef] bg-white px-1.5 py-0.5 text-[11px] font-bold text-[#1d4e89]">F10</kbd> anytime to open the Busy-style Reverse GST Calculator.
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
        <div>
          <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">Branch *</label>
          <select
            value={branch}
            onChange={(e) => setBranch(e.target.value as BranchId)}
            className="w-full rounded-[11px] border border-[#dfe5ed] bg-white px-3 py-2.5 text-sm font-semibold text-[#1e293b]"
          >
            {BRANCHES.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">Quotation For</label>
          <select
            value={quoteType}
            onChange={(e) => setQuoteType(e.target.value as 'Customer' | 'Vendor')}
            className="w-full rounded-[11px] border border-[#dfe5ed] bg-white px-3 py-2.5 text-sm"
          >
            <option>Customer</option>
            <option>Vendor</option>
          </select>
        </div>
        <div>
          <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">Quotation Number</label>
          <input
            value={quoteNumber}
            onChange={(e) => setQuoteNumber(e.target.value)}
            placeholder="e.g. AKE/QUO/001"
            className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm"
          />
        </div>
        <div>
          <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">Date</label>
          <input
            type="date"
            value={quoteDate}
            onChange={(e) => setQuoteDate(e.target.value)}
            className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm"
          />
        </div>
        <div>
          <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">
            {quoteType === 'Vendor' ? 'Vendor Name *' : 'Customer Name *'}
          </label>
          <input
            required
            value={party}
            onChange={(e) => setParty(e.target.value)}
            placeholder={quoteType === 'Vendor' ? 'Enter vendor name' : 'Enter customer name'}
            className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm"
          />
        </div>
        <div>
          <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">Mobile</label>
          <input
            value={mobile}
            onChange={(e) => setMobile(e.target.value)}
            className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm"
          />
        </div>
        <div>
          <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">Address</label>
          <input
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm"
          />
        </div>
        <div>
          <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">
            GSTIN <span className="font-normal text-[#94a3b8]">(Optional)</span>
          </label>
          <input
            value={gstin}
            onChange={(e) => setGstin(e.target.value.toUpperCase())}
            placeholder="Optional"
            className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm"
          />
        </div>
        <div>
          <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">
            Place of Supply (State) *
          </label>
          <select
            value={place}
            onChange={(e) => setPlace(e.target.value)}
            className="w-full rounded-[11px] border border-[#dfe5ed] bg-white px-3 py-2.5 text-sm"
          >
            <option value="">Select State / UT</option>
            {INDIA_STATES_UT.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <h3 className="m-0 text-base font-bold text-[#202938]">Quotation Items</h3>
          <button
            type="button"
            onClick={() => openCalculatorForRow(targetRowId)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#c7daf6] bg-[#eef5ff] px-3 py-1.5 text-xs font-bold text-[#1d4e89] transition hover:bg-[#e1edff] active:scale-[0.98]"
          >
            <Calculator className="h-3.5 w-3.5" />
            <span>Calculator (F10)</span>
          </button>
        </div>

        <div className="space-y-2.5">
          {computedRows.map((row, idx) => {
            const isTarget = row.id === targetRowId && calcOpen;
            const isFilled = justFilledRowId === row.id;
            return (
              <div
                key={row.id}
                className={`grid grid-cols-2 gap-2 rounded-xl border p-2.5 transition-all duration-200 sm:grid-cols-[2fr_0.65fr_0.7fr_1.05fr_0.75fr_0.95fr_auto] sm:items-end sm:border-0 sm:p-0 ${
                  isTarget ? 'border-sky-300 bg-sky-50/40 sm:bg-transparent' : 'border-[#edf1f7]'
                }`}
              >
                <div className="col-span-2 sm:col-span-1">
                  <label className="mb-1 block text-xs font-bold text-[#475569]">
                    #{idx + 1} Product / Description
                  </label>
                  <input
                    value={row.desc}
                    onFocus={() => setActiveRowId(row.id)}
                    onChange={(e) => updateRow(row.id, { desc: e.target.value })}
                    placeholder="Product name"
                    className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-[#475569]">Qty</label>
                  <input
                    type="number"
                    min={1}
                    value={row.qty}
                    onFocus={() => setActiveRowId(row.id)}
                    onChange={(e) => updateRow(row.id, { qty: Number(e.target.value) || 0 })}
                    className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-[#475569]">Unit</label>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveRowId(row.id);
                      setUnitModalRowId(row.id);
                    }}
                    title="Click to edit Unit, Price & Discount (or press F10 for Calculator)"
                    className="flex w-full items-center justify-between rounded-[11px] border border-[#cfd9e8] bg-[#f8fbff] px-3 py-2 text-sm font-bold text-[#1d4e89] transition hover:border-[#347ee8] hover:bg-[#eef5ff] active:scale-[0.98]"
                  >
                    <span>{row.unit || 'NOS'}</span>
                    <ChevronDown className="h-3.5 w-3.5 opacity-70" />
                  </button>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-[#475569]">
                    Rate (₹)
                    {row.discountPct > 0 && (
                      <span className="ml-1 text-[10px] font-semibold text-emerald-700">
                        (-{row.discountPct}%)
                      </span>
                    )}
                  </label>
                  <div className="relative">
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={row.rate}
                      onFocus={() => setActiveRowId(row.id)}
                      onChange={(e) => updateRow(row.id, { rate: Number(e.target.value) || 0 })}
                      className={`w-full rounded-[11px] border px-3 py-2 pr-9 text-sm tabular-nums transition-all duration-300 ${
                        isFilled
                          ? 'border-emerald-500 bg-emerald-50 ring-2 ring-emerald-400/40 font-bold text-emerald-950'
                          : 'border-[#dfe5ed] bg-white'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => openCalculatorForRow(row.id, row.rate)}
                      title={`Calculate rate for Row #${idx + 1} (F10)`}
                      aria-label={`Open calculator for Row ${idx + 1}`}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-[#347ee8] transition hover:bg-[#eef5ff] active:scale-95"
                    >
                      <Calculator className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-[#475569]">GST</label>
                  <select
                    value={row.gst}
                    onFocus={() => setActiveRowId(row.id)}
                    onChange={(e) => updateRow(row.id, { gst: Number(e.target.value) })}
                    className="w-full rounded-[11px] border border-[#dfe5ed] bg-white px-2.5 py-2 text-sm"
                  >
                    {[0, 5, 12, 18, 28].map((g) => (
                      <option key={g} value={g}>
                        {g}%
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-[#475569]">Amount</label>
                  <input
                    readOnly
                    value={`₹${row.total.toFixed(2)}`}
                    className="w-full rounded-[11px] border border-[#dfe5ed] bg-[#f8fafc] px-3 py-2 text-sm font-semibold tabular-nums"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => removeRow(row.id)}
                  aria-label={`Remove row ${idx + 1}`}
                  className="rounded-lg bg-[#fff0f0] px-3 py-2 text-xs font-bold text-[#c03939] hover:bg-[#ffe1e1]"
                >
                  ×
                </button>
              </div>
            );
          })}
        </div>

        <button
          type="button"
          onClick={addRow}
          className="mt-3 rounded-[10px] bg-[#e9eef7] px-4 py-2 text-sm font-bold text-[#26364b] hover:bg-[#dce4f2]"
        >
          + Add Item
        </button>

        <div className="mt-3.5 rounded-xl bg-[#eef5ff] p-3.5 text-sm text-[#315d96] tabular-nums">
          Taxable Amount: <b>₹{baseSum.toFixed(2)}</b> &nbsp; CGST: <b>₹{cgst.toFixed(2)}</b>{' '}
          &nbsp; SGST: <b>₹{sgst.toFixed(2)}</b>
          {autoRoundOff && Math.abs(roundOff) >= 0.005 && (
            <>
              {' '}
              &nbsp; Round Off: <b>{formatRoundOffValue(roundOff)}</b>
            </>
          )}{' '}
          &nbsp; <b>Grand Total: ₹{grandTotal.toFixed(2)}</b>
        </div>
      </div>

      {/* Collapsible / Enterprise Bottom Calculator Drawer Trigger */}
      <div className="rounded-2xl border border-[#dbe5f2] bg-[#f8fbff] overflow-hidden transition-all duration-250">
        <button
          type="button"
          onClick={() => {
            if (!calcOpen) {
              openCalculatorForRow(targetRowId);
            } else {
              setCalcMinimized((v) => !v);
            }
          }}
          className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-[#eff5ff]"
        >
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#1b3044] text-white shadow-sm">
              <Calculator className="h-4 w-4" />
            </span>
            <div>
              <div className="text-sm font-extrabold text-[#1c2938]">
                Busy-Style GST &amp; Rate Calculator
                <span className="ml-2 text-xs font-semibold text-[#347ee8]">
                  Target: Row #{targetRowIndex + 1}
                </span>
              </div>
              <div className="text-xs text-[#64748b]">
                Press F10 or tap to calculate reverse GST (e.g. 35500/1.05) &amp; autofill Rate with Enter
              </div>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-xs font-bold text-[#26364b] border border-[#dce4f2]">
            {calcOpen && !calcMinimized ? (
              <>
                <ChevronDown className="h-3.5 w-3.5" />
                <span>Hide</span>
              </>
            ) : (
              <>
                <ChevronUp className="h-3.5 w-3.5" />
                <span>Open (F10)</span>
              </>
            )}
          </span>
        </button>

        {calcOpen && !calcMinimized && (
          <div className="ae-fade-up border-t border-[#dbe5f2] p-4 bg-white">
            <div className="mx-auto max-w-[680px] space-y-3.5">
              {/* Target Row selector + quick hint */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#eef5ff] px-2.5 py-1 text-xs font-extrabold text-[#1d4e89]">
                    <Sparkles className="h-3.5 w-3.5" />
                    Target: Row #{targetRowIndex + 1}
                  </span>
                  {rows.length > 1 && (
                    <select
                      value={targetRowId}
                      onChange={(e) => setActiveRowId(Number(e.target.value))}
                      className="rounded-lg border border-[#dce3eb] bg-white px-2.5 py-1 text-xs font-semibold text-[#26364b]"
                    >
                      {rows.map((r, idx) => (
                        <option key={r.id} value={r.id}>
                          Row #{idx + 1} {r.desc ? `— ${r.desc.slice(0, 24)}` : ''}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setCalcOpen(false)}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#f1f5f9] px-2.5 py-1 text-xs font-bold text-[#475569] hover:bg-[#e2e8f0]"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>Close</span>
                </button>
              </div>

              {/* Expression Input & Result Display */}
              <div className="rounded-xl border border-[#cfd9e8] bg-[#f8fbff] p-3">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <input
                    ref={calcInputRef}
                    type="text"
                    inputMode="decimal"
                    value={calcExpr}
                    onChange={(e) => {
                      setCalcFormulaNote('');
                      setCalcExpr(e.target.value);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleApplyCalculatorToRow(true);
                      }
                    }}
                    placeholder="Type amount or expression (e.g. 35500/1.05 or 15500/1.05)"
                    className="w-full flex-1 rounded-lg border border-[#d6e0ee] bg-white px-3.5 py-2.5 font-mono text-base font-bold text-[#111c2b] focus:border-[#347ee8] focus:outline-none"
                  />
                  <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0 rounded-lg bg-[#111c2b] px-3.5 py-2 text-white">
                    <span className="text-[11px] uppercase tracking-wider text-slate-300">Result</span>
                    <span className="font-mono text-base font-extrabold tabular-nums text-sky-300">
                      {evaluatedValue !== null ? `₹${evaluatedValue.toFixed(2)}` : '—'}
                    </span>
                  </div>
                </div>
                {calcFormulaNote && (
                  <div className="mt-1.5 text-xs font-semibold text-[#315d96] tabular-nums">
                    {calcFormulaNote}
                  </div>
                )}
              </div>

              {/* Quick 1-Tap Reverse GST Shortcuts */}
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-[#475569]">Reverse GST:</span>
                {[5, 12, 18, 28].map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => applyReverseGstShortcut(g)}
                    className="rounded-lg border border-[#c7daf6] bg-[#eef5ff] px-3 py-1.5 text-xs font-bold text-[#1d4e89] transition hover:border-[#347ee8] hover:bg-[#dcebff] active:scale-[0.97]"
                  >
                    -{g}% (/1.{g < 10 ? `0${g}` : g})
                  </button>
                ))}
              </div>

              {/* Busy-style Keypad + Enter / Apply CTA */}
              <div className="grid grid-cols-4 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setCalcExpr('');
                    setCalcFormulaNote('');
                    calcInputRef.current?.focus();
                  }}
                  className="rounded-xl border border-red-200 bg-red-50 py-2.5 text-sm font-bold text-red-700 hover:bg-red-100 active:scale-[0.97]"
                >
                  C
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCalcExpr('');
                    setCalcFormulaNote('');
                    calcInputRef.current?.focus();
                  }}
                  className="rounded-xl border border-[#dfe5ed] bg-[#f8fafc] py-2.5 text-sm font-bold text-[#334155] hover:bg-[#eef2f7] active:scale-[0.97]"
                >
                  CE
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCalcExpr((p) => p.slice(0, -1));
                    calcInputRef.current?.focus();
                  }}
                  aria-label="Backspace"
                  className="flex items-center justify-center rounded-xl border border-[#dfe5ed] bg-[#f8fafc] py-2.5 text-sm font-bold text-[#334155] hover:bg-[#eef2f7] active:scale-[0.97]"
                >
                  <Delete className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => appendCalcToken('/')}
                  className="rounded-xl border border-[#c7daf6] bg-[#eef5ff] py-2.5 text-base font-extrabold text-[#1d4e89] hover:bg-[#dcebff] active:scale-[0.97]"
                >
                  ÷
                </button>

                {['7', '8', '9'].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => appendCalcToken(d)}
                    className="rounded-xl border border-[#dfe5ed] bg-white py-2.5 text-base font-bold text-[#1e293b] shadow-xs hover:bg-[#f8fafc] active:scale-[0.97]"
                  >
                    {d}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => appendCalcToken('*')}
                  className="rounded-xl border border-[#c7daf6] bg-[#eef5ff] py-2.5 text-base font-extrabold text-[#1d4e89] hover:bg-[#dcebff] active:scale-[0.97]"
                >
                  ×
                </button>

                {['4', '5', '6'].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => appendCalcToken(d)}
                    className="rounded-xl border border-[#dfe5ed] bg-white py-2.5 text-base font-bold text-[#1e293b] shadow-xs hover:bg-[#f8fafc] active:scale-[0.97]"
                  >
                    {d}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => appendCalcToken('-')}
                  className="rounded-xl border border-[#c7daf6] bg-[#eef5ff] py-2.5 text-base font-extrabold text-[#1d4e89] hover:bg-[#dcebff] active:scale-[0.97]"
                >
                  −
                </button>

                {['1', '2', '3'].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => appendCalcToken(d)}
                    className="rounded-xl border border-[#dfe5ed] bg-white py-2.5 text-base font-bold text-[#1e293b] shadow-xs hover:bg-[#f8fafc] active:scale-[0.97]"
                  >
                    {d}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => appendCalcToken('+')}
                  className="rounded-xl border border-[#c7daf6] bg-[#eef5ff] py-2.5 text-base font-extrabold text-[#1d4e89] hover:bg-[#dcebff] active:scale-[0.97]"
                >
                  +
                </button>

                <button
                  type="button"
                  onClick={() => appendCalcToken('0')}
                  className="rounded-xl border border-[#dfe5ed] bg-white py-2.5 text-base font-bold text-[#1e293b] shadow-xs hover:bg-[#f8fafc] active:scale-[0.97]"
                >
                  0
                </button>
                <button
                  type="button"
                  onClick={() => appendCalcToken('.')}
                  className="rounded-xl border border-[#dfe5ed] bg-white py-2.5 text-base font-bold text-[#1e293b] shadow-xs hover:bg-[#f8fafc] active:scale-[0.97]"
                >
                  .
                </button>
                <button
                  type="button"
                  onClick={handleEvaluateOnly}
                  className="rounded-xl border border-[#dfe5ed] bg-[#f1f5f9] py-2.5 text-base font-extrabold text-[#1e293b] hover:bg-[#e2e8f0] active:scale-[0.97]"
                >
                  =
                </button>
                <button
                  type="button"
                  onClick={() => handleApplyCalculatorToRow(true)}
                  className="inline-flex items-center justify-center gap-1 rounded-xl bg-[#1b3044] py-2.5 px-2 text-xs sm:text-sm font-extrabold text-white shadow hover:bg-[#284d6c] active:scale-[0.97]"
                >
                  <Check className="h-4 w-4 shrink-0" />
                  <span>Apply / Enter</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={handleDownloadPDF}
            disabled={savingQuote}
            className="rounded-[10px] bg-[#347ee8] px-4 py-2.5 text-sm font-bold text-white shadow hover:bg-[#276ad1] disabled:opacity-60"
          >
            Download Quotation PDF
          </button>
          <button
            type="button"
            onClick={() => {
              if (validateQuote()) {
                void persistQuotation({ silent: true });
                setPreviewOpen(true);
              }
            }}
            className="rounded-[10px] bg-[#e9eef7] px-4 py-2.5 text-sm font-bold text-[#26364b] hover:bg-[#dce4f2]"
          >
            Print Preview
          </button>
          <button
            type="button"
            disabled={savingQuote}
            onClick={() => {
              if (validateQuote()) {
                void persistQuotation();
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-[10px] bg-[#16a34a] px-4 py-2.5 text-sm font-bold text-white shadow hover:bg-[#15803d] disabled:opacity-60"
          >
            <Save className="h-4 w-4" />
            {savingQuote ? 'Saving…' : editingQuoteId ? 'Update Quotation' : 'Save Quotation'}
          </button>
          {editingQuoteId && (
            <button
              type="button"
              onClick={handleResetNewQuote}
              className="inline-flex items-center gap-1.5 rounded-[10px] border border-[#d6dfe9] bg-white px-4 py-2.5 text-sm font-bold text-[#334155] hover:bg-[#f8fafc]"
            >
              <Plus className="h-4 w-4" />
              New Quotation
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex cursor-pointer select-none items-center gap-2 rounded-[10px] border border-[#bbf7d0] bg-[#f0fdf4] px-3 py-2 text-xs font-bold text-[#14532d] transition hover:bg-[#dcfce7]">
            <input
              type="checkbox"
              checked={autoRoundOff}
              onChange={(e) => setAutoRoundOff(e.target.checked)}
              className="h-4 w-4 accent-[#16a34a]"
            />
            <span>Auto Round Off</span>
            <span
              className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold ${
                autoRoundOff ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-600'
              }`}
            >
              {autoRoundOff ? 'ON' : 'OFF'}
            </span>
          </label>

          <label className="inline-flex cursor-pointer select-none items-center gap-2 rounded-[10px] border border-[#cfe0f7] bg-[#f4f8ff] px-3 py-2 text-xs font-bold text-[#1e3a5f] transition hover:bg-[#eaf2ff]">
            <input
              type="checkbox"
              checked={includeStamp}
              onChange={(e) => setIncludeStamp(e.target.checked)}
              className="h-4 w-4 accent-[#1d4ed8]"
            />
            <Stamp className="h-3.5 w-3.5 text-[#1d4ed8]" />
            <span>Authorised Stamp</span>
            <span
              className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold ${
                includeStamp ? 'bg-blue-600 text-white' : 'bg-slate-200 text-slate-600'
              }`}
            >
              {includeStamp ? 'ON' : 'OFF'}
            </span>
          </label>
        </div>
      </div>

      {/* Saved Quotations List */}
      <div className="mt-6 rounded-2xl border border-[#e6ecf2] bg-[#f8fafc] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="m-0 text-base font-extrabold text-[#111c2b]">Saved Quotations</h3>
            <p className="m-0 text-xs text-[#64748b]">
              Quotations auto-save when you preview, download PDF, or click Save.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadSavedQuotes()}
            disabled={loadingQuotes}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#d6dfe9] bg-white px-3 py-1.5 text-xs font-bold text-[#334155] hover:bg-[#f1f5f9]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingQuotes ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        <div className="overflow-x-auto rounded-xl border border-[#e6ecf2] bg-white">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead className="bg-[#f4f7fb] font-bold uppercase tracking-wide text-[#5b697a]">
              <tr>
                <th className="px-3.5 py-2.5">Quote #</th>
                <th className="px-3.5 py-2.5">Date</th>
                <th className="px-3.5 py-2.5">Customer / Vendor</th>
                <th className="px-3.5 py-2.5">Branch</th>
                <th className="px-3.5 py-2.5 text-right">Total</th>
                <th className="px-3.5 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#edf2f7]">
              {savedQuotes.map((q) => (
                <tr
                  key={q.id}
                  className={`hover:bg-[#f9fbfd] ${editingQuoteId === q.id ? 'bg-[#eef5ff]' : ''}`}
                >
                  <td className="px-3.5 py-2.5 font-extrabold text-[#111c2b]">{q.quoteNo}</td>
                  <td className="px-3.5 py-2.5 whitespace-nowrap text-[#475569]">
                    {q.quoteDate.includes('-') ? q.quoteDate.split('-').reverse().join('/') : q.quoteDate}
                  </td>
                  <td className="px-3.5 py-2.5">
                    <div className="flex flex-wrap items-center gap-1.5 font-bold text-[#1e293b]">
                      <span>{q.party}</span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          q.quoteType === 'Vendor'
                            ? 'bg-amber-50 text-amber-800 border border-amber-200'
                            : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                        }`}
                      >
                        {q.quoteType === 'Vendor' ? 'Vendor' : 'Customer'}
                      </span>
                    </div>
                    {q.gstin && <div className="text-[11px] text-[#64748b]">GSTIN: {q.gstin}</div>}
                  </td>
                  <td className="px-3.5 py-2.5 text-[#475569]">{getBranchShortLabel(q.branch)}</td>
                  <td className="px-3.5 py-2.5 text-right font-extrabold tabular-nums text-[#111c2b]">
                    ₹{computeRoundOffTotals(q.grandTotal, q.autoRoundOff !== false).finalTotal.toFixed(2)}
                  </td>
                  <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setViewingQuote(q)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#d6dfe9] bg-white px-2.5 py-1 text-[11px] font-bold text-[#334155] hover:bg-[#f1f5f9]"
                      >
                        <Eye className="h-3 w-3" />
                        View
                      </button>
                      <button
                        type="button"
                        onClick={() => handleLoadQuoteForEdit(q)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#cfe0f7] bg-[#eef5ff] px-2.5 py-1 text-[11px] font-bold text-[#1d4ed8] hover:bg-[#dcebff]"
                      >
                        <Pencil className="h-3 w-3" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteQuote(q)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#fecaca] bg-[#fff1f2] px-2.5 py-1 text-[11px] font-bold text-[#be123c] hover:bg-[#ffe4e6]"
                      >
                        <Trash2 className="h-3 w-3" />
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {savedQuotes.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-[#64748b]">
                    {loadingQuotes ? 'Loading saved quotations…' : 'No saved quotations yet.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Confirm Delete Quotation Modal */}
      {confirmDeleteQuote && (
        <div
          className="fixed inset-0 z-[100002] flex items-center justify-center bg-[#0b131f]/50 p-4 backdrop-blur-sm"
          onClick={() => !deletingQuoteId && setConfirmDeleteQuote(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-[#e2e8f0] bg-white p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-extrabold text-[#111c2b]">Delete Quotation?</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-[#64748b]">
              Permanently delete quotation{' '}
              <span className="font-bold text-[#1e293b]">{confirmDeleteQuote.quoteNo}</span> for{' '}
              <span className="font-bold text-[#1e293b]">{confirmDeleteQuote.party}</span>?
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={Boolean(deletingQuoteId)}
                onClick={() => setConfirmDeleteQuote(null)}
                className="rounded-xl border border-[#d6dfe9] bg-white px-4 py-2 text-xs font-bold text-[#334155] hover:bg-[#f8fafc]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(deletingQuoteId)}
                onClick={handleConfirmDeleteQuote}
                className="rounded-xl bg-[#be123c] px-4 py-2 text-xs font-bold text-white hover:bg-[#9f1239] disabled:opacity-60"
              >
                {deletingQuoteId ? 'Deleting…' : 'Yes, Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Busy-Style Item Price, Unit & Discount Modal (opens on clicking Unit) */}
      {unitModalRow && (
        <div
          className="ae-modal-backdrop fixed inset-0 z-[100000] flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget && !calcOpen) {
              setUnitModalRowId(null);
            }
          }}
        >
          <div className="ae-modal-panel w-full max-w-md rounded-2xl border border-[#dbe5f2] bg-white p-5 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-[#edf1f7] pb-3">
              <div>
                <h3 className="m-0 text-base font-extrabold text-[#1c2938]">
                  Item Price, Unit &amp; Discount
                </h3>
                <p className="m-0 mt-0.5 text-xs text-[#64748b]">
                  Row #{rows.findIndex((r) => r.id === unitModalRow.id) + 1}{' '}
                  {unitModalRow.desc ? `· ${unitModalRow.desc}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setUnitModalRowId(null)}
                className="rounded-lg p-1 text-[#64748b] hover:bg-slate-100"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-bold text-[#475569]">Unit</label>
                <select
                  value={unitModalRow.unit || 'NOS'}
                  onChange={(e) => updateRow(unitModalRow.id, { unit: e.target.value })}
                  className="w-full rounded-xl border border-[#dfe5ed] bg-white px-3 py-2 text-sm font-bold text-[#1e293b]"
                >
                  {QUOTE_UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#475569]">GST Slab</label>
                <select
                  value={unitModalRow.gst}
                  onChange={(e) => updateRow(unitModalRow.id, { gst: Number(e.target.value) })}
                  className="w-full rounded-xl border border-[#dfe5ed] bg-white px-3 py-2 text-sm font-bold text-[#1e293b]"
                >
                  {[0, 5, 12, 18, 28].map((g) => (
                    <option key={g} value={g}>
                      {g}%
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-xs font-bold text-[#475569]">
                  Price / {unitModalRow.unit || 'NOS'} (₹)
                </label>
                <button
                  type="button"
                  onClick={() => openCalculatorForRow(unitModalRow.id, unitModalRow.rate)}
                  className="inline-flex items-center gap-1 rounded-md bg-[#eef5ff] px-2 py-0.5 text-[11px] font-bold text-[#1d4e89] hover:bg-[#dcebff]"
                >
                  <Calculator className="h-3 w-3" />
                  <span>F10 · Calculator</span>
                </button>
              </div>
              <input
                type="number"
                min={0}
                step="0.01"
                value={unitModalRow.rate}
                onChange={(e) => updateRow(unitModalRow.id, { rate: Number(e.target.value) || 0 })}
                className="w-full rounded-xl border border-[#dfe5ed] px-3.5 py-2.5 text-base font-bold tabular-nums text-[#111c2b]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-bold text-[#475569]">Discount (%)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  value={unitModalRow.discountPct}
                  onChange={(e) =>
                    updateRow(unitModalRow.id, { discountPct: Number(e.target.value) || 0 })
                  }
                  className="w-full rounded-xl border border-[#dfe5ed] px-3 py-2 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#475569]">
                  Effective Price
                </label>
                <div className="rounded-xl border border-[#e2e8f0] bg-[#f8fafc] px-3 py-2 text-sm font-bold tabular-nums text-[#1e293b]">
                  ₹{unitModalRow.effectiveRate.toFixed(2)}
                </div>
              </div>
            </div>

            <div className="rounded-xl bg-[#eef5ff] px-3.5 py-2.5 text-xs font-semibold text-[#315d96] flex items-center justify-between tabular-nums">
              <span>Line Total (incl. {unitModalRow.gst}% GST):</span>
              <strong className="text-sm font-extrabold text-[#111c2b]">
                ₹{unitModalRow.total.toFixed(2)}
              </strong>
            </div>

            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => openCalculatorForRow(unitModalRow.id, unitModalRow.rate)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#c7daf6] bg-[#eef5ff] py-2.5 text-xs font-bold text-[#1d4e89] hover:bg-[#dcebff]"
              >
                <Calculator className="h-4 w-4" />
                <span>Open Calculator (F10)</span>
              </button>
              <button
                type="button"
                onClick={() => setUnitModalRowId(null)}
                className="flex-1 rounded-xl bg-[#1b3044] py-2.5 text-xs font-bold text-white shadow hover:bg-[#284d6c]"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {previewOpen && (
        <div
          className="fixed inset-0 z-[100001] overflow-auto bg-slate-900/70 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPreviewOpen(false);
          }}
        >
          <div className="ae-quote-paper mx-auto max-w-[205mm] rounded-xl bg-white p-6 text-[#111] shadow-2xl">
            <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="rounded-lg bg-[#347ee8] px-4 py-2 text-xs font-bold text-white hover:bg-[#276ad1]"
                >
                  Print / Save PDF
                </button>
                <button
                  type="button"
                  onClick={() => void handleDownloadPDF()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#cfe0f7] bg-[#eef5ff] px-3.5 py-2 text-xs font-bold text-[#1d4ed8] hover:bg-[#dcebff]"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download PDF
                </button>
                <button
                  type="button"
                  onClick={() => setAutoRoundOff((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-bold transition ${
                    autoRoundOff
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                      : 'border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {autoRoundOff ? 'Round Off: ON' : 'Round Off: OFF'}
                </button>
                <button
                  type="button"
                  onClick={() => setIncludeStamp((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-bold transition ${
                    includeStamp
                      ? 'border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100'
                      : 'border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  <Stamp className="h-3.5 w-3.5" />
                  {includeStamp ? 'Remove Stamp' : 'Add Stamp'}
                </button>
              </div>
              <button
                type="button"
                onClick={() => setPreviewOpen(false)}
                className="rounded-lg bg-[#e9eef7] px-4 py-2 text-xs font-bold text-[#26364b]"
              >
                Close Preview
              </button>
            </div>

            <div className="border-[1.5px] border-[#111] p-3 grid grid-cols-[28mm_1fr_44mm] items-center">
              <img src="/assets/logo.png" alt="Logo" className="h-[24mm] w-[28mm] object-contain" />
              <div className="text-center">
                <h1 className="m-0 text-xl font-extrabold text-[#6d252b]">
                  {effectiveCompany.name.toUpperCase()}
                </h1>
                <p className="m-0 text-xs">{effectiveCompany.address}</p>
                <p className="m-0 text-xs">
                  Mob: {effectiveCompany.phone} | {effectiveCompany.branchLabel}
                </p>
                <p className="m-0 text-xs">Email Id : {effectiveCompany.email}</p>
              </div>
              <div className="text-right text-xs leading-relaxed">
                <div>GSTIN: {effectiveCompany.gst}</div>
                <div>Quotation# {quoteNo}</div>
                <div>Date: {formattedDate}</div>
                <div>For: {quoteType}</div>
              </div>
            </div>

            <div className="grid grid-cols-2 border-[1.5px] border-t-0 border-[#111] text-xs leading-relaxed">
              <div className="p-2.5">
                <b>{quoteType === 'Vendor' ? 'Vendor Details:' : 'Customer Details:'}</b>
                <div>
                  {quoteType === 'Vendor' ? 'Vendor Name' : 'Customer Name'}: {party}
                </div>
                <div>Mob: {mobile || '—'}</div>
                {gstin.trim() && <div>GSTIN: {gstin.trim()}</div>}
              </div>
              <div className="border-l border-[#111] p-2.5">
                <b>Shipping Address:</b>
                <div>{address || '—'}</div>
                <div>Place of Supply: {place || '—'}</div>
              </div>
            </div>

            <div className="border-[1.5px] border-t-0 border-[#111] bg-[#8797a9] py-1.5 text-center text-base font-bold">
              QUOTATION
            </div>

            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="bg-[#dce2e9]">
                  {['SR', 'ITEM', 'UNIT', 'RATE/ITEM', 'QTY', 'TAXABLE VALUE', 'GST', 'AMOUNT'].map((h) => (
                    <th key={h} className="border border-[#111] p-1.5 text-center">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {validRows.map((r, i) => (
                  <tr key={r.id}>
                    <td className="border border-[#111] p-1.5 text-center">{i + 1}</td>
                    <td className="border border-[#111] p-1.5">{r.desc}</td>
                    <td className="border border-[#111] p-1.5 text-center">{r.unit || 'NOS'}</td>
                    <td className="border border-[#111] p-1.5 text-right tabular-nums">
                      {r.effectiveRate.toFixed(2)}
                    </td>
                    <td className="border border-[#111] p-1.5 text-center">{r.qty}</td>
                    <td className="border border-[#111] p-1.5 text-right tabular-nums">
                      {r.base.toFixed(2)}
                    </td>
                    <td className="border border-[#111] p-1.5 text-center">{r.gst}%</td>
                    <td className="border border-[#111] p-1.5 text-right tabular-nums">
                      {r.total.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="flex justify-end text-xs">
              <div className="w-[86mm] border border-t-0 border-[#111]">
                <div className="flex justify-between border-b border-[#aaa] px-2.5 py-1.5 font-bold">
                  <span>Taxable Amount</span>
                  <span className="tabular-nums">{baseSum.toFixed(2)}</span>
                </div>
                {gstSlabs.map((rate) => {
                  const slabBase = validRows
                    .filter((r) => r.gst === rate)
                    .reduce((s, r) => s + r.base, 0);
                  const halfTax = (slabBase * rate) / 200;
                  return (
                    <React.Fragment key={rate}>
                      <div className="flex justify-between border-b border-[#aaa] px-2.5 py-1">
                        <span>SGST {(rate / 2).toFixed(2)}%</span>
                        <span className="tabular-nums">{halfTax.toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between border-b border-[#aaa] px-2.5 py-1">
                        <span>CGST {(rate / 2).toFixed(2)}%</span>
                        <span className="tabular-nums">{halfTax.toFixed(2)}</span>
                      </div>
                    </React.Fragment>
                  );
                })}
                {autoRoundOff && Math.abs(roundOff) >= 0.005 && (
                  <div className="flex justify-between border-b border-[#aaa] px-2.5 py-1">
                    <span>Round Off</span>
                    <span className="tabular-nums">{formatRoundOffValue(roundOff)}</span>
                  </div>
                )}
                <div className="flex justify-between bg-[#82b957] px-2.5 py-2 text-sm font-bold">
                  <span>GRAND TOTAL</span>
                  <span className="tabular-nums">{grandTotal.toFixed(2)}</span>
                </div>
              </div>
            </div>

            <div className="mt-3 text-center text-sm font-bold">
              Total amount in words: INR {numberToWordsINR(Math.round(grandTotal))} Only.
            </div>

            <div className="mt-6 flex items-end justify-between text-xs leading-relaxed">
              <div>
                <h4 className="m-0 mb-1 text-sm font-bold underline">Vendor Bank Details :</h4>
                <div>Bank Name: {BANK_DETAILS.name}</div>
                <div>Account Holder Name: {BANK_DETAILS.holder}</div>
                <div>Account Number: {BANK_DETAILS.account}</div>
                <div>IFSC Code: {BANK_DETAILS.ifsc}</div>
                <div>Branch: {BANK_DETAILS.branch}</div>
              </div>
              <div className="relative w-52 pt-20 text-center">
                {includeStamp && (
                  <img
                    src={STAMP_IMAGE_PATH}
                    alt="Authorized Signatory Stamp"
                    className="pointer-events-none absolute bottom-4 left-1/2 w-[54mm] max-w-none -translate-x-[58%] select-none object-contain opacity-95"
                  />
                )}
                <div className="relative border-t border-[#333] pt-1 font-semibold">
                  Authorized Signatory
                </div>
              </div>
            </div>

            <div className="mt-5 text-[11px] leading-snug space-y-1">
              <h4 className="m-0 mb-1 text-sm font-bold underline">Terms &amp; Conditions</h4>
              {QUOTATION_TERMS.map(([title, body], idx) => (
                <div key={title}>
                  <b>
                    {idx + 1}. {title}:
                  </b>{' '}
                  {body}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {viewingQuote && (() => {
        const vRows = (viewingQuote.rows || []).map((r, i) => {
          const eff = r.rate * (1 - (r.discountPct || 0) / 100);
          const base = eff * (r.qty || 0);
          const tax = (base * (r.gst || 0)) / 100;
          return { ...r, id: i + 1, effectiveRate: eff, base, tax, total: base + tax };
        });
        const vBase = vRows.reduce((s, r) => s + r.base, 0);
        const vRawGrand = vRows.reduce((s, r) => s + r.total, 0);
        const vAutoRoundOff = viewingQuote.autoRoundOff !== false;
        const { roundOff: vRoundOff, finalTotal: vGrand } = computeRoundOffTotals(
          vRawGrand,
          vAutoRoundOff
        );
        const vSlabs = [...new Set(vRows.filter((r) => r.gst > 0).map((r) => r.gst))].sort((a, b) => a - b);
        const vDate = viewingQuote.quoteDate.includes('-')
          ? viewingQuote.quoteDate.split('-').reverse().join('/')
          : viewingQuote.quoteDate;
        const vIsVendor = viewingQuote.quoteType === 'Vendor';
        const vCompany = {
          name: company.name || DEFAULT_COMPANY_PROFILE.name,
          address:
            viewingQuote.branch === 'kanpur'
              ? company.kanpurAddress || DEFAULT_COMPANY_PROFILE.kanpurAddress || company.address || DEFAULT_COMPANY_PROFILE.address
              : company.address || DEFAULT_COMPANY_PROFILE.address,
          phone:
            viewingQuote.branch === 'kanpur'
              ? company.kanpurPhone || DEFAULT_COMPANY_PROFILE.kanpurPhone || company.phone || DEFAULT_COMPANY_PROFILE.phone
              : company.phone || DEFAULT_COMPANY_PROFILE.phone,
          email: company.email || DEFAULT_COMPANY_PROFILE.email,
          gst: company.gst || DEFAULT_COMPANY_PROFILE.gst,
          branchLabel: getBranchLabel(viewingQuote.branch),
        };
        return (
          <div
            className="fixed inset-0 z-[100001] overflow-auto bg-slate-900/70 p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) setViewingQuote(null);
            }}
          >
            <div className="ae-quote-paper mx-auto max-w-[205mm] rounded-xl bg-white p-6 text-[#111] shadow-2xl">
              <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="rounded-lg bg-[#347ee8] px-4 py-2 text-xs font-bold text-white hover:bg-[#276ad1]"
                  >
                    Print / Save PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDownloadSavedQuotePDF(viewingQuote)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#cfe0f7] bg-[#eef5ff] px-3.5 py-2 text-xs font-bold text-[#1d4ed8] hover:bg-[#dcebff]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download PDF
                  </button>
                  <button
                    type="button"
                    disabled={togglingRoundOffId === viewingQuote.id}
                    onClick={() => void handleToggleSavedQuoteRoundOff(viewingQuote)}
                    className={`inline-flex items-center gap-1 rounded-lg border px-3.5 py-2 text-xs font-bold transition disabled:opacity-60 ${
                      vAutoRoundOff
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                        : 'border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {vAutoRoundOff ? 'Round Off: ON' : 'Round Off: OFF'}
                  </button>
                  <button
                    type="button"
                    disabled={togglingStampId === viewingQuote.id}
                    onClick={() => void handleToggleSavedQuoteStamp(viewingQuote)}
                    className={`inline-flex items-center gap-1 rounded-lg border px-3.5 py-2 text-xs font-bold transition disabled:opacity-60 ${
                      viewingQuote.includeStamp !== false
                        ? 'border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100'
                        : 'border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    <Stamp className="h-3.5 w-3.5" />
                    {viewingQuote.includeStamp !== false ? 'Remove Stamp' : 'Add Stamp'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const target = viewingQuote;
                      setViewingQuote(null);
                      handleLoadQuoteForEdit(target);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#cfe0f7] bg-[#eef5ff] px-3.5 py-2 text-xs font-bold text-[#1d4ed8] hover:bg-[#dcebff]"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Edit Quotation
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setViewingQuote(null)}
                  className="rounded-lg bg-[#e9eef7] px-4 py-2 text-xs font-bold text-[#26364b]"
                >
                  Close View
                </button>
              </div>

              <div className="border-[1.5px] border-[#111] p-3 grid grid-cols-[28mm_1fr_44mm] items-center">
                <img src="/assets/logo.png" alt="Logo" className="h-[24mm] w-[28mm] object-contain" />
                <div className="text-center">
                  <h1 className="m-0 text-xl font-extrabold text-[#6d252b]">
                    {vCompany.name.toUpperCase()}
                  </h1>
                  <p className="m-0 text-xs">{vCompany.address}</p>
                  <p className="m-0 text-xs">
                    Mob: {vCompany.phone} | {vCompany.branchLabel}
                  </p>
                  <p className="m-0 text-xs">Email Id : {vCompany.email}</p>
                </div>
                <div className="text-right text-xs leading-relaxed">
                  <div>GSTIN: {vCompany.gst}</div>
                  <div>Quotation# {viewingQuote.quoteNo}</div>
                  <div>Date: {vDate}</div>
                  <div>For: {viewingQuote.quoteType}</div>
                </div>
              </div>

              <div className="grid grid-cols-2 border-[1.5px] border-t-0 border-[#111] text-xs leading-relaxed">
                <div className="p-2.5">
                  <b>{vIsVendor ? 'Vendor Details:' : 'Customer Details:'}</b>
                  <div>
                    {vIsVendor ? 'Vendor Name' : 'Customer Name'}: {viewingQuote.party}
                  </div>
                  <div>Mob: {viewingQuote.phone || '—'}</div>
                  {viewingQuote.gstin?.trim() && <div>GSTIN: {viewingQuote.gstin.trim()}</div>}
                </div>
                <div className="border-l border-[#111] p-2.5">
                  <b>Shipping Address:</b>
                  <div>{viewingQuote.address || '—'}</div>
                  <div>Place of Supply: {viewingQuote.place || '—'}</div>
                </div>
              </div>

              <div className="border-[1.5px] border-t-0 border-[#111] bg-[#8797a9] py-1.5 text-center text-base font-bold">
                QUOTATION
              </div>

              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="bg-[#dce2e9]">
                    {['SR', 'ITEM', 'UNIT', 'RATE/ITEM', 'QTY', 'TAXABLE VALUE', 'GST', 'AMOUNT'].map((h) => (
                      <th key={h} className="border border-[#111] p-1.5 text-center">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {vRows.map((r, i) => (
                    <tr key={r.id}>
                      <td className="border border-[#111] p-1.5 text-center">{i + 1}</td>
                      <td className="border border-[#111] p-1.5">{r.desc}</td>
                      <td className="border border-[#111] p-1.5 text-center">{r.unit || 'NOS'}</td>
                      <td className="border border-[#111] p-1.5 text-right tabular-nums">
                        {r.effectiveRate.toFixed(2)}
                      </td>
                      <td className="border border-[#111] p-1.5 text-center">{r.qty}</td>
                      <td className="border border-[#111] p-1.5 text-right tabular-nums">
                        {r.base.toFixed(2)}
                      </td>
                      <td className="border border-[#111] p-1.5 text-center">{r.gst}%</td>
                      <td className="border border-[#111] p-1.5 text-right tabular-nums">
                        {r.total.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="flex justify-end text-xs">
                <div className="w-[86mm] border border-t-0 border-[#111]">
                  <div className="flex justify-between border-b border-[#aaa] px-2.5 py-1.5 font-bold">
                    <span>Taxable Amount</span>
                    <span className="tabular-nums">{vBase.toFixed(2)}</span>
                  </div>
                  {vSlabs.map((rate) => {
                    const slabBase = vRows.filter((r) => r.gst === rate).reduce((s, r) => s + r.base, 0);
                    const halfTax = (slabBase * rate) / 200;
                    return (
                      <React.Fragment key={rate}>
                        <div className="flex justify-between border-b border-[#aaa] px-2.5 py-1">
                          <span>SGST {(rate / 2).toFixed(2)}%</span>
                          <span className="tabular-nums">{halfTax.toFixed(2)}</span>
                        </div>
                        <div className="flex justify-between border-b border-[#aaa] px-2.5 py-1">
                          <span>CGST {(rate / 2).toFixed(2)}%</span>
                          <span className="tabular-nums">{halfTax.toFixed(2)}</span>
                        </div>
                      </React.Fragment>
                    );
                  })}
                  {vAutoRoundOff && Math.abs(vRoundOff) >= 0.005 && (
                    <div className="flex justify-between border-b border-[#aaa] px-2.5 py-1">
                      <span>Round Off</span>
                      <span className="tabular-nums">{formatRoundOffValue(vRoundOff)}</span>
                    </div>
                  )}
                  <div className="flex justify-between bg-[#82b957] px-2.5 py-2 text-sm font-bold">
                    <span>GRAND TOTAL</span>
                    <span className="tabular-nums">{vGrand.toFixed(2)}</span>
                  </div>
                </div>
              </div>

              <div className="mt-3 text-center text-sm font-bold">
                Total amount in words: INR {numberToWordsINR(Math.round(vGrand))} Only.
              </div>

              <div className="mt-6 flex items-end justify-between text-xs leading-relaxed">
                <div>
                  <h4 className="m-0 mb-1 text-sm font-bold underline">Vendor Bank Details :</h4>
                  <div>Bank Name: {BANK_DETAILS.name}</div>
                  <div>Account Holder Name: {BANK_DETAILS.holder}</div>
                  <div>Account Number: {BANK_DETAILS.account}</div>
                  <div>IFSC Code: {BANK_DETAILS.ifsc}</div>
                  <div>Branch: {BANK_DETAILS.branch}</div>
                </div>
                <div className="relative w-52 pt-20 text-center">
                  {viewingQuote.includeStamp !== false && (
                    <img
                      src={STAMP_IMAGE_PATH}
                      alt="Authorized Signatory Stamp"
                      className="pointer-events-none absolute bottom-4 left-1/2 w-[54mm] max-w-none -translate-x-[58%] select-none object-contain opacity-95"
                    />
                  )}
                  <div className="relative border-t border-[#333] pt-1 font-semibold">
                    Authorized Signatory
                  </div>
                </div>
              </div>

              <div className="mt-5 text-[11px] leading-snug space-y-1">
                <h4 className="m-0 mb-1 text-sm font-bold underline">Terms &amp; Conditions</h4>
                {QUOTATION_TERMS.map(([title, body], idx) => (
                  <div key={title}>
                    <b>
                      {idx + 1}. {title}:
                    </b>{' '}
                    {body}
                  </div>
                ))}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
