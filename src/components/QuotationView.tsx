import React, { useCallback, useEffect, useRef, useState } from 'react';
import { jsPDF } from 'jspdf';
import {
  Calculator,
  Check,
  ChevronDown,
  ChevronUp,
  Delete,
  Sparkles,
  X,
} from 'lucide-react';
import {
  BANK_DETAILS,
  BRANCHES,
  BranchId,
  CompanyProfile,
  DEFAULT_COMPANY_PROFILE,
  INDIA_STATES_UT,
  getBranchLabel,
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

const QUOTE_UNITS = ['NOS', 'PCS', 'SET', 'KWP', 'MTR', 'BOX', 'KG'];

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
  const grandTotal = baseSum + taxSum;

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

  const handleDownloadPDF = async () => {
    if (!validateQuote()) return;
    try {
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const left = 10;
      const width = 190;
      let y = 10;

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
      pdf.text(effectiveCompany.name.toUpperCase(), left + 95, y + 7.5, { align: 'center' });

      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(9.5);
      pdf.setTextColor(20, 20, 20);
      pdf.text(effectiveCompany.address, left + 95, y + 13.5, { align: 'center', maxWidth: 94 });
      pdf.text(`Mob: ${effectiveCompany.phone} | ${effectiveCompany.branchLabel}`, left + 95, y + 21, { align: 'center' });
      pdf.text(`Email Id : ${effectiveCompany.email}`, left + 95, y + 26.8, { align: 'center' });

      pdf.setFontSize(9);
      pdf.text(`GSTIN: ${effectiveCompany.gst}`, left + width - 3, y + 7, { align: 'right' });
      pdf.text(`Quotation# ${quoteNo}`, left + width - 3, y + 13.5, { align: 'right' });
      pdf.text(`Date: ${formattedDate}`, left + width - 3, y + 20, { align: 'right' });
      pdf.text(`For: ${quoteType}`, left + width - 3, y + 26.5, { align: 'right' });
      y += 30;

      // Party grid
      pdf.setDrawColor(55, 65, 81);
      pdf.setTextColor(15, 23, 42);
      pdf.rect(left, y, width / 2, 24, 'S');
      pdf.rect(left + width / 2, y, width / 2, 24, 'S');
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(10);
      pdf.text('Customer Details:', left + 3, y + 5.5);
      pdf.text('Shipping Address:', left + width / 2 + 3, y + 5.5);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(9.5);
      pdf.text(`Name: ${party.trim()}`, left + 3, y + 11, { maxWidth: 88 });
      pdf.text(`Mob: ${mobile || '—'}`, left + 3, y + 16.5);
      pdf.text(`GSTIN: ${gstin || '—'}`, left + 3, y + 21.8);
      pdf.text(address || '—', left + width / 2 + 3, y + 11, { maxWidth: 88 });
      pdf.text(`Place of Supply: ${place || '—'}`, left + width / 2 + 3, y + 21.8);
      y += 24;

      // Scheme Bar & Title
      pdf.rect(left, y, width, 7.5, 'S');
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(10.5);
      pdf.setTextColor(15, 23, 42);
      pdf.text('PM SURYA GHAR MUFT BIJLI YOJNA SOLAR ROOFTOP', left + width / 2, y + 5.2, {
        align: 'center',
      });
      y += 7.5;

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

      // Items header (fill entire header strip first, then draw borders & text cleanly so pdf.text never turns subsequent cells black)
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
      validRows.forEach((r, idx) => {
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
      pdf.text(baseSum.toFixed(2), totX + totW - 3, y + 5, { align: 'right' });
      y += 7.2;

      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(9.5);
      gstSlabs.forEach((rate) => {
        const slabBase = validRows.filter((r) => r.gst === rate).reduce((s, r) => s + r.base, 0);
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

      pdf.setFillColor(187, 247, 208);
      pdf.rect(totX, y, totW, 8.5, 'F');
      pdf.setDrawColor(55, 65, 81);
      pdf.rect(totX, y, totW, 8.5, 'S');
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(11);
      pdf.setTextColor(15, 23, 42);
      pdf.text('GRAND TOTAL', totX + 3, y + 5.8);
      pdf.text(grandTotal.toFixed(2), totX + totW - 3, y + 5.8, { align: 'right' });
      y += 13;

      // Amount in words
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(10);
      pdf.setTextColor(15, 23, 42);
      pdf.text(
        `Total amount in words: INR ${numberToWordsINR(Math.round(grandTotal))} Only.`,
        left + width / 2,
        y,
        { align: 'center', maxWidth: 184 }
      );
      y += 11;

      // Bank Details & Signature
      const bankY = Math.max(y, 182);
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
      pdf.setFontSize(9.5);
      pdf.setTextColor(15, 23, 42);
      pdf.text('Authorized Signatory', left + 157, bankY + 30.5, { align: 'center' });

      const termsY = bankY + 40;
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(10.5);
      pdf.text('Term & Conditions', left + 4, termsY);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(9.5);
      const terms = [
        ['Payment', '100% advance against the quotation.'],
        ['Taxes', 'All applicable taxes are included in the quoted amount.'],
        ['Installation Timeline', 'Plant installation will be completed within 10 to 15 days from the date of payment.'],
        ['Validity', 'This quotation is valid for 30 days from the date of issue.'],
      ];
      terms.forEach(([k, v], idx) => {
        pdf.text(`${k}: ${v}`, left + 4, termsY + 6.2 + idx * 5.6, { maxWidth: 182 });
      });

      pdf.save(`${quoteNo.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`);
      onNotify('Quotation PDF downloaded');
    } catch (err) {
      console.error(err);
      onNotify('Could not generate PDF. Try Print Preview instead.');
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
            Customer / Vendor Name *
          </label>
          <input
            required
            value={party}
            onChange={(e) => setParty(e.target.value)}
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
          <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">GSTIN</label>
          <input
            value={gstin}
            onChange={(e) => setGstin(e.target.value.toUpperCase())}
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
          &nbsp; SGST: <b>₹{sgst.toFixed(2)}</b> &nbsp;{' '}
          <b>Grand Total: ₹{grandTotal.toFixed(2)}</b>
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

      <div className="flex flex-wrap gap-2.5">
        <button
          type="button"
          onClick={handleDownloadPDF}
          className="rounded-[10px] bg-[#347ee8] px-4 py-2.5 text-sm font-bold text-white shadow hover:bg-[#276ad1]"
        >
          Download Quotation PDF
        </button>
        <button
          type="button"
          onClick={() => {
            if (validateQuote()) setPreviewOpen(true);
          }}
          className="rounded-[10px] bg-[#e9eef7] px-4 py-2.5 text-sm font-bold text-[#26364b] hover:bg-[#dce4f2]"
        >
          Print Preview
        </button>
      </div>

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
          <div className="mx-auto max-w-[205mm] rounded-xl bg-white p-6 text-[#111] shadow-2xl">
            <div className="no-print mb-4 flex justify-between gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="rounded-lg bg-[#347ee8] px-4 py-2 text-xs font-bold text-white"
              >
                Print / Save PDF
              </button>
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
              </div>
            </div>

            <div className="grid grid-cols-2 border-[1.5px] border-t-0 border-[#111] text-xs leading-relaxed">
              <div className="p-2.5">
                <b>Customer Details:</b>
                <div>Name: {party}</div>
                <div>Mob: {mobile || '—'}</div>
                <div>GSTIN: {gstin || '—'}</div>
              </div>
              <div className="border-l border-[#111] p-2.5">
                <b>Shipping Address:</b>
                <div>{address || '—'}</div>
                <div>Place of Supply: {place || '—'}</div>
              </div>
            </div>

            <div className="border-[1.5px] border-t-0 border-[#111] py-1.5 text-center text-sm font-bold">
              PM SURYA GHAR MUFT BIJLI YOJNA SOLAR ROOFTOP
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
              <div className="w-48 text-center">
                <div className="border-t border-[#333] pt-1 font-semibold">Authorized Signatory</div>
              </div>
            </div>

            <div className="mt-6 text-xs leading-relaxed">
              <h4 className="m-0 mb-1 text-sm font-bold underline">Term &amp; Conditions</h4>
              <div>
                <b>Payment:</b> 100% advance against the quotation.
              </div>
              <div>
                <b>Taxes:</b> All applicable taxes are included in the quoted amount.
              </div>
              <div>
                <b>Installation Timeline:</b> Plant installation will be completed within 10 to 15 days from the date of payment.
              </div>
              <div>
                <b>Validity:</b> This quotation is valid for 30 days from the date of issue.
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
