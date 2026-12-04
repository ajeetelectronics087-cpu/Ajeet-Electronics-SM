import React, { useEffect, useState } from 'react';
import {
  BLUEPRINT_LIMITS,
  BRANCHES,
  BranchId,
  CATEGORIES,
  Product,
  ProductCategory,
  clampStr,
  normalizeBranch,
} from '../types/inventory';

export interface ConfirmState {
  open: boolean;
  title: string;
  subject?: string;
  description: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel?: () => void;
}

export const ConfirmModal: React.FC<{
  state: ConfirmState | null;
  onClose: () => void;
}> = ({ state, onClose }) => {
  const [busy, setBusy] = useState(false);

  if (!state || !state.open) return null;

  const handleConfirm = async () => {
    setBusy(true);
    try {
      await state.onConfirm();
    } catch {
      // Caller handles error reporting through its promise chain
    } finally {
      setBusy(false);
      onClose();
    }
  };

  return (
    <div
      className="ae-modal-backdrop fixed inset-0 z-[100001] grid place-items-center bg-slate-900/60 p-4 backdrop-blur-[3px]"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) {
          state.onCancel?.();
          onClose();
        }
      }}
    >
      <div className="ae-modal-panel w-full max-w-[430px] rounded-[20px] border border-red-100 bg-white px-5 py-6 text-center shadow-2xl">
        <div
          className={`mx-auto mb-3.5 grid h-14 w-14 place-items-center rounded-full text-2xl ${
            state.danger !== false ? 'bg-[#fff0f0] text-[#d33]' : 'bg-blue-50 text-blue-600'
          }`}
        >
          {state.danger !== false ? '⌫' : '✓'}
        </div>
        <h3 className="m-0 text-[19px] font-extrabold leading-snug text-[#202938]">
          {state.title}
        </h3>
        {state.subject && (
          <div className="mt-3 inline-block max-w-full break-words rounded-[10px] border border-red-100 bg-[#fff6f6] px-3 py-2 text-[13px] font-bold text-[#344054]">
            {state.subject}
          </div>
        )}
        <p className="mt-2.5 text-[13px] leading-relaxed text-[#64748b]">{state.description}</p>
        <div className="mt-5 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              state.onCancel?.();
              onClose();
            }}
            className="rounded-[11px] bg-[#eef2f7] px-4 py-3 text-sm font-extrabold text-[#334155] hover:bg-[#e2e8f0]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleConfirm}
            className={`rounded-[11px] px-4 py-3 text-sm font-extrabold text-white ${
              state.danger !== false
                ? 'bg-[#dc3f3f] hover:bg-[#c53232]'
                : 'bg-[#347ee8] hover:bg-[#2768c5]'
            }`}
          >
            {busy ? 'Processing…' : state.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

export interface EditTransactionModalProps {
  open: boolean;
  initialQty: number;
  initialDetails: string;
  onClose: () => void;
  onSave: (qty: number, details: string) => Promise<void>;
}

export const EditTransactionModal: React.FC<EditTransactionModalProps> = ({
  open,
  initialQty,
  initialDetails,
  onClose,
  onSave,
}) => {
  const [qty, setQty] = useState(String(initialQty));
  const [details, setDetails] = useState(initialDetails);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setQty(String(initialQty));
      setDetails(initialDetails);
    }
  }, [open, initialQty, initialDetails]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const numQty = Number(qty);
    if (!Number.isInteger(numQty) || numQty < 1) return;
    setSaving(true);
    try {
      await onSave(numQty, details.trim());
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="ae-modal-backdrop fixed inset-0 z-[100001] grid place-items-center bg-slate-900/60 p-4 backdrop-blur-[3px]"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="ae-modal-panel w-full max-w-md rounded-2xl border border-[#e9eef4] bg-white p-6 shadow-2xl"
      >
        <h3 className="text-lg font-extrabold text-[#202938]">Edit Transaction Record</h3>
        <p className="mt-1 text-xs text-[#7b8796]">
          Correct the logged quantity or remarks. Product stock totals remain separate.
        </p>
        <div className="mt-4 space-y-3">
          <div>
            <label className="mb-1 block text-xs font-bold text-[#475569]">Quantity *</label>
            <input
              type="number"
              min={1}
              step={1}
              required
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              className="w-full rounded-xl border border-[#dfe5ed] px-3 py-2.5 text-sm focus:border-[#6da0ef] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold text-[#475569]">Details / Remarks</label>
            <textarea
              rows={3}
              maxLength={2000}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              className="w-full rounded-xl border border-[#dfe5ed] px-3 py-2.5 text-sm focus:border-[#6da0ef] focus:outline-none"
            />
          </div>
        </div>
        <div className="mt-5 flex justify-end gap-2.5">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-xl bg-[#e9eef7] px-4 py-2.5 text-sm font-bold text-[#26364b]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-xl bg-[#347ee8] px-4 py-2.5 text-sm font-bold text-white"
          >
            {saving ? 'Saving…' : 'Save Changes'}
          </button>
        </div>
      </form>
    </div>
  );
};

export interface EditProductPayload {
  branch: BranchId;
  category: ProductCategory;
  brand: string;
  model: string;
  spec: string;
  qty: number;
  serials: string[];
}

export const EditProductModal: React.FC<{
  product: Product | null;
  onClose: () => void;
  onSave: (product: Product, updates: EditProductPayload) => Promise<boolean>;
  onNotify: (msg: string) => void;
}> = ({ product, onClose, onSave, onNotify }) => {
  const [branch, setBranch] = useState<BranchId>('gursahaiganj');
  const [category, setCategory] = useState<ProductCategory>('Solar Panel');
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [spec, setSpec] = useState('');
  const [qtyText, setQtyText] = useState('0');
  const [serialsText, setSerialsText] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (product) {
      setBranch(normalizeBranch(product.branch));
      setCategory(product.category || 'Solar Panel');
      setBrand(product.brand || '');
      setModel(product.model || '');
      setSpec(product.spec || '');
      setQtyText(String(Number(product.qty) || 0));
      setSerialsText((product.serials || []).join('\n'));
    }
  }, [product]);

  if (!product) return null;

  const specLabel =
    category === 'Inverter'
      ? 'Wattage (kW)'
      : category === 'Solar Panel'
        ? 'Wattage (W)'
        : category === 'Battery'
          ? 'Capacity (Ah)'
          : 'Unit / Specification';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanBrand = clampStr(brand, BLUEPRINT_LIMITS.BRAND_MAX);
    const cleanModel = clampStr(model, BLUEPRINT_LIMITS.MODEL_MAX);
    const cleanSpec = clampStr(spec, BLUEPRINT_LIMITS.SPEC_MAX);
    const numQty = Number(qtyText);

    if (!cleanBrand) {
      onNotify('Brand name is required');
      return;
    }
    if (!Number.isInteger(numQty) || numQty < 0 || numQty > BLUEPRINT_LIMITS.QTY_MAX) {
      onNotify(`Enter a valid whole quantity (0 – ${BLUEPRINT_LIMITS.QTY_MAX})`);
      return;
    }

    const serials = serialsText
      .split(/\n|,/)
      .map((s) => clampStr(s, BLUEPRINT_LIMITS.SERIAL_ITEM_MAX))
      .filter(Boolean);

    if (serials.length > BLUEPRINT_LIMITS.SERIALS_MAX_COUNT) {
      onNotify(`Maximum ${BLUEPRINT_LIMITS.SERIALS_MAX_COUNT} serial numbers allowed`);
      return;
    }
    if (serials.length > 0 && new Set(serials).size !== serials.length) {
      onNotify('Duplicate serial numbers entered');
      return;
    }

    setSaving(true);
    try {
      const ok = await onSave(product, {
        branch,
        category,
        brand: cleanBrand,
        model: cleanModel,
        spec: cleanSpec,
        qty: numQty,
        serials,
      });
      if (ok) {
        onClose();
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="ae-modal-backdrop fixed inset-0 z-[100001] grid place-items-center bg-slate-900/60 p-4 backdrop-blur-[3px]"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="ae-modal-panel max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-[#e9eef4] bg-white p-5 sm:p-6 shadow-2xl space-y-4"
      >
        <div className="flex items-start justify-between gap-2 border-b border-[#f1f5f9] pb-3">
          <div>
            <h3 className="m-0 text-lg font-extrabold text-[#202938]">Edit Product Details</h3>
            <p className="m-0 mt-0.5 text-xs text-[#64748b]">
              Update category, brand, model, specification, quantity, or serial numbers.
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-lg px-2 py-1 text-sm font-bold text-[#64748b] hover:bg-[#f1f5f9]"
          >
            ✕
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-bold text-[#475569]">Branch *</label>
            <select
              value={branch}
              onChange={(e) => setBranch(e.target.value as BranchId)}
              className="w-full rounded-xl border border-[#dfe5ed] bg-white px-3 py-2.5 text-sm focus:border-[#6da0ef] focus:outline-none"
            >
              {BRANCHES.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-[#475569]">Category *</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as ProductCategory)}
              className="w-full rounded-xl border border-[#dfe5ed] bg-white px-3 py-2.5 text-sm focus:border-[#6da0ef] focus:outline-none"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-[#475569]">Brand *</label>
            <input
              required
              maxLength={BLUEPRINT_LIMITS.BRAND_MAX}
              value={brand}
              onChange={(e) => setBrand(e.target.value)}
              placeholder="e.g. Waaree, Luminous"
              className="w-full rounded-xl border border-[#dfe5ed] px-3 py-2.5 text-sm focus:border-[#6da0ef] focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-[#475569]">
              Model / Product Name
            </label>
            <input
              maxLength={BLUEPRINT_LIMITS.MODEL_MAX}
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder="Model name"
              className="w-full rounded-xl border border-[#dfe5ed] px-3 py-2.5 text-sm focus:border-[#6da0ef] focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-[#475569]">{specLabel}</label>
            <input
              maxLength={BLUEPRINT_LIMITS.SPEC_MAX}
              value={spec}
              onChange={(e) => setSpec(e.target.value)}
              placeholder="Specification"
              className="w-full rounded-xl border border-[#dfe5ed] px-3 py-2.5 text-sm focus:border-[#6da0ef] focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-[#475569]">
              Available Quantity *
            </label>
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={7}
              required
              value={qtyText}
              onChange={(e) => setQtyText(e.target.value.replace(/\D/g, ''))}
              className="w-full rounded-xl border border-[#dfe5ed] px-3 py-2.5 text-sm font-bold focus:border-[#6da0ef] focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-bold text-[#475569]">
            Serial Numbers (Optional)
          </label>
          <textarea
            rows={3}
            value={serialsText}
            onChange={(e) => setSerialsText(e.target.value)}
            placeholder="Optional — one serial number per line (or comma separated)"
            className="w-full rounded-xl border border-[#dfe5ed] px-3 py-2.5 text-sm focus:border-[#6da0ef] focus:outline-none"
          />
        </div>

        <div className="flex justify-end gap-2.5 pt-2">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-xl bg-[#e9eef7] px-4 py-2.5 text-sm font-bold text-[#26364b]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-xl bg-[#347ee8] px-5 py-2.5 text-sm font-bold text-white shadow hover:bg-[#276ad1] disabled:opacity-60"
          >
            {saving ? 'Saving…' : 'Save Product Changes'}
          </button>
        </div>
      </form>
    </div>
  );
};

export interface InfoModalState {
  open: boolean;
  title: string;
  lines: string[];
}

export const InfoModal: React.FC<{ state: InfoModalState | null; onClose: () => void }> = ({
  state,
  onClose,
}) => {
  if (!state || !state.open) return null;
  return (
    <div
      className="ae-modal-backdrop fixed inset-0 z-[100001] grid place-items-center bg-slate-900/60 p-4 backdrop-blur-[3px]"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="ae-modal-panel w-full max-w-lg rounded-2xl border border-[#e9eef4] bg-white p-6 shadow-2xl">
        <h3 className="text-lg font-extrabold text-[#202938]">{state.title}</h3>
        <div className="mt-3 max-h-64 overflow-auto rounded-xl bg-[#f8fafc] p-3 text-xs leading-relaxed text-[#475569] space-y-1">
          {state.lines.map((line, idx) => (
            <div key={idx}>{line}</div>
          ))}
        </div>
        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-[#347ee8] px-5 py-2 text-sm font-bold text-white"
          >
            OK
          </button>
        </div>
      </div>
    </div>
  );
};
