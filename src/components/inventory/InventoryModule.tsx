import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Download,
  Edit3,
  Package,
  PackagePlus,
  Plus,
  Power,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { getTranslations } from '../../i18n/translations';
import { getNextNumericCode } from '../../lib/gymCalculations';
import { buildStockOnlyInventoryCsv } from '../../lib/modules4to10';
import { useRagnosStore } from '../../stores/useRagnosStore';
import type { InventoryAdjustment, InventoryCategory, InventoryItem } from '../../types/ragnos';
import { ArabicSuggestHelper } from '../shared/ArabicSuggestHelper';
import { ConfirmModal, EmptyState, ModalDialog, StatusText } from '../shared/UiPrimitives';

const CATEGORIES: Array<'ALL' | InventoryCategory> = [
  'ALL',
  'Protein',
  'Creatine',
  'Supplements',
  'Accessories',
  'Other',
];

export function InventoryModule() {
  const {
    language,
    inventory,
    inventoryAdjustments,
    addInventoryItem,
    updateInventoryItem,
    toggleInventoryItemActive,
    deleteInventoryItem,
    adjustInventoryStock,
    cancelInventoryAdjustment,
    deleteInventoryAdjustment,
  } = useRagnosStore();
  const t = getTranslations(language);
  const isAr = language === 'ar';

  const [category, setCategory] = useState<'ALL' | InventoryCategory>('ALL');
  const [lowStockOnly, setLowStockOnly] = useState(false);

  // Add / Edit Product modal (Module 8: strictly stock quantities — NO price/cost inputs)
  const [addOpen, setAddOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [sku, setSku] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [nameAr, setNameAr] = useState('');
  const [prodCat, setProdCat] = useState<InventoryCategory>('Protein');
  const [stock, setStock] = useState('12');
  const [lowThreshold, setLowThreshold] = useState('5');
  const [batchNumber, setBatchNumber] = useState('KW-26-NEW');
  const [expiryDate, setExpiryDate] = useState('2027-12-31');

  // Stock Adjustment modal
  const [adjTarget, setAdjTarget] = useState<InventoryItem | null>(null);
  const [adjDelta, setAdjDelta] = useState('5');
  const [adjReason, setAdjReason] = useState('Supplier Restock');

  const [confirmDeleteItem, setConfirmDeleteItem] = useState<InventoryItem | null>(null);
  const [confirmDeleteAdj, setConfirmDeleteAdj] = useState<InventoryAdjustment | null>(null);

  const filtered = useMemo(
    () =>
      inventory.filter((item) => {
        if (category !== 'ALL' && item.category !== category) return false;
        if (lowStockOnly && item.stock > item.lowStockThreshold) return false;
        return true;
      }),
    [inventory, category, lowStockOnly]
  );

  const lowStockCount = inventory.filter(
    (i) => i.isActive !== false && i.stock <= i.lowStockThreshold
  ).length;
  const totalUnitsOnHand = inventory.reduce((sum, i) => sum + (i.stock || 0), 0);

  const openAddProduct = () => {
    setEditingItem(null);
    setSku(getNextNumericCode(inventory.map((i) => i.sku), 4001));
    setNameEn('');
    setNameAr('');
    setProdCat('Protein');
    setStock('12');
    setLowThreshold('5');
    setBatchNumber('KW-26-NEW');
    setExpiryDate('2027-12-31');
    setAddOpen(true);
  };

  const openEditProduct = (item: InventoryItem) => {
    setEditingItem(item);
    setSku(item.sku);
    setNameEn(item.nameEn);
    setNameAr(item.nameAr);
    setProdCat(item.category);
    setStock(String(item.stock));
    setLowThreshold(String(item.lowStockThreshold));
    setBatchNumber(item.batchNumber);
    setExpiryDate(item.expiryDate);
    setAddOpen(true);
  };

  const handleSaveProduct = (e: React.FormEvent) => {
    e.preventDefault();
    if (!sku.trim() || !nameEn.trim()) {
      toast.error(
        isAr ? 'يرجى إدخال رمز المنتج والاسم.' : 'Provide SKU and product name.'
      );
      return;
    }
    const payload = {
      sku: sku.trim(),
      nameEn: nameEn.trim(),
      nameAr: nameAr.trim() || nameEn.trim(),
      category: prodCat,
      stock: Math.max(0, Math.round(Number(stock) || 0)),
      lowStockThreshold: Math.max(0, Math.round(Number(lowThreshold) || 0)),
      batchNumber: batchNumber.trim(),
      expiryDate,
    };
    if (editingItem) {
      updateInventoryItem(editingItem.id, payload);
      toast.success(t.inventory.editProduct);
    } else {
      addInventoryItem(payload);
      toast.success(t.inventory.addProduct);
    }
    setAddOpen(false);
    setEditingItem(null);
  };

  const handleExportStockCsv = () => {
    const csv = buildStockOnlyInventoryCsv(filtered);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `inventory-stock-quantities.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(isAr ? 'تم تصدير تقرير الكميات (CSV)' : 'Stock quantities exported to CSV');
  };

  return (
    <div className="space-y-5" data-testid="inventory-stock-module">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
            <Package className="h-5 w-5 text-[#00AEEF]" />
            <span>{t.inventory.title}</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {inventory.length} {isAr ? 'صنف' : 'SKUs'} · {totalUnitsOnHand}{' '}
            {isAr ? 'وحدة متوفرة' : 'units on hand'} · {lowStockCount} {t.inventory.lowStock}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportStockCsv}
            data-testid="export-stock-csv-btn"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#11161F] hover:border-[#00D9F5] text-xs font-semibold transition-colors whitespace-nowrap"
          >
            <Download className="h-4 w-4 text-[#00AEEF]" />
            <span>{isAr ? 'تصدير الكميات (CSV)' : 'Export Stock CSV'}</span>
          </button>

          <button
            type="button"
            onClick={openAddProduct}
            data-testid="add-inventory-btn"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#00AEEF] hover:bg-[#00D9F5] text-[#090D14] text-xs font-semibold transition-colors whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>{t.inventory.addProduct}</span>
          </button>
        </div>
      </div>

      {/* Stock Summary Strip (Quantities Only — No Monetary Valuation) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {isAr ? 'إجمالي الأصناف' : 'Total Products (SKUs)'}
          </div>
          <div className="text-2xl font-extrabold mt-1 tabular-nums text-slate-900 dark:text-white">
            {inventory.length}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {isAr ? 'إجمالي الكمية المتوفرة' : 'Total Quantity On Hand'}
          </div>
          <div className="text-2xl font-extrabold mt-1 tabular-nums text-[#00AEEF]">
            {totalUnitsOnHand.toLocaleString()}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {isAr ? 'أصناف منخفضة المخزون' : 'Low Stock Alerts'}
          </div>
          <div className="text-2xl font-extrabold mt-1 tabular-nums text-amber-600 dark:text-amber-400">
            {lowStockCount}
          </div>
        </div>
      </div>

      {/* Category & Low Stock Filter */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#090D14]">
          {CATEGORIES.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCategory(c)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
                category === c
                  ? 'bg-white dark:bg-[#1A2230] text-slate-900 dark:text-[#00D9F5] shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {c === 'ALL' ? t.common.all : c}
            </button>
          ))}
        </div>

        <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
          <input
            type="checkbox"
            checked={lowStockOnly}
            onChange={(e) => setLowStockOnly(e.target.checked)}
            className="rounded border-slate-300 dark:border-slate-700"
          />
          <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-medium">
            <AlertTriangle className="h-3.5 w-3.5" />
            <span>{t.inventory.lowStockOnly}</span>
          </span>
        </label>
      </div>

      {/* Inventory Stock Table (NO Price / Cost / Value columns) */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] overflow-hidden">
        {filtered.length === 0 ? (
          <EmptyState title={t.common.emptyTitle} description={t.common.emptyDesc} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-[#0E1116]">
                  <th className="py-3 px-4 text-start">{t.inventory.sku}</th>
                  <th className="py-3 px-4 text-start">{t.billing.description}</th>
                  <th className="py-3 px-4 text-start">{t.inventory.category}</th>
                  <th className="py-3 px-4 text-end">{isAr ? 'الكمية المتوفرة' : 'Qty On Hand'}</th>
                  <th className="py-3 px-4 text-end">{isAr ? 'حد التنبيه' : 'Low Threshold'}</th>
                  <th className="py-3 px-4 text-start">{t.common.status}</th>
                  <th className="py-3 px-4 text-start">{t.inventory.batch}</th>
                  <th className="py-3 px-4 text-start">{t.inventory.expiryDate}</th>
                  <th className="py-3 px-4 text-end">{t.common.actions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80 text-xs">
                {filtered.map((item) => {
                  const isLow = item.stock <= item.lowStockThreshold;
                  const discontinued = item.isActive === false;
                  return (
                    <tr
                      key={item.id}
                      className={`hover:bg-slate-50 dark:hover:bg-[#161D29]/70 ${
                        discontinued ? 'opacity-65' : ''
                      }`}
                    >
                      <td className="py-3 px-4 font-mono text-[#00AEEF] font-semibold">{item.sku}</td>
                      <td className="py-3 px-4 font-medium">
                        <div>{isAr ? item.nameAr : item.nameEn}</div>
                      </td>
                      <td className="py-3 px-4">{item.category}</td>
                      <td className="py-3 px-4 text-end font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                        {item.stock}
                      </td>
                      <td className="py-3 px-4 text-end font-mono tabular-nums text-slate-500">
                        {item.lowStockThreshold}
                      </td>
                      <td className="py-3 px-4">
                        {discontinued ? (
                          <StatusText status="neutral" label={t.common.discontinued} />
                        ) : isLow ? (
                          <StatusText status="warning" label={t.inventory.lowStock} />
                        ) : (
                          <StatusText status="success" label={isAr ? 'متوفر' : 'In Stock'} />
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-500">{item.batchNumber}</td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-500">
                        {item.expiryDate}
                      </td>
                      <td className="py-3 px-4 text-end">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setAdjTarget(item);
                              setAdjDelta('5');
                              setAdjReason('Restock');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-[#00D9F5] text-[11px] font-medium"
                          >
                            <ArrowUpDown className="h-3 w-3" />
                            <span>{t.inventory.adjustStock}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditProduct(item)}
                            data-testid={`edit-inv-${item.sku}`}
                            aria-label={`${t.inventory.editProduct} ${item.nameEn}`}
                            title={t.inventory.editProduct}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-[#00D9F5]"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              toggleInventoryItemActive(item.id);
                              toast.info(
                                discontinued
                                  ? `${t.common.reactivate}: ${item.sku}`
                                  : `${t.inventory.discontinueProduct}: ${item.sku}`
                              );
                            }}
                            aria-label={`${discontinued ? t.common.reactivate : t.inventory.discontinueProduct} ${item.nameEn}`}
                            title={
                              discontinued ? t.common.reactivate : t.inventory.discontinueProduct
                            }
                            className={`p-1.5 rounded-lg border ${
                              discontinued
                                ? 'border-emerald-200 dark:border-emerald-900/60 text-emerald-600 dark:text-emerald-400'
                                : 'border-amber-200 dark:border-amber-900/60 text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            <Power className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteItem(item)}
                            data-testid={`delete-inv-${item.sku}`}
                            aria-label={`${t.inventory.deleteProduct} ${item.nameEn}`}
                            title={t.inventory.deleteProduct}
                            className="p-1.5 rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Stock Movement History */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold">
          {t.inventory.history}
        </div>
        <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
          {inventoryAdjustments.map((adj) => (
            <div
              key={adj.id}
              className={`px-5 py-3 flex flex-wrap items-center justify-between gap-2 ${
                adj.cancelled ? 'opacity-60' : ''
              }`}
            >
              <div>
                <span className="font-medium">
                  {isAr ? adj.itemNameAr : adj.itemNameEn}
                </span>
                <span className="text-slate-500 mx-2">·</span>
                <span className="text-slate-500 dark:text-slate-400">{adj.reason}</span>
                {adj.cancelled && (
                  <span className="ms-2">
                    <StatusText status="neutral" label={t.common.cancelled} />
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3 font-mono tabular-nums">
                <span
                  className={
                    adj.delta >= 0
                      ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                      : 'text-red-600 dark:text-red-400 font-semibold'
                  }
                >
                  {adj.delta >= 0 ? `+${adj.delta}` : adj.delta}
                </span>
                <span className="text-slate-400">{adj.adjustedBy}</span>
                {!adj.cancelled && (
                  <button
                    type="button"
                    onClick={() => {
                      cancelInventoryAdjustment(adj.id);
                      toast.info(t.inventory.revertAdj);
                    }}
                    title={t.inventory.revertAdj}
                    aria-label={`${t.inventory.revertAdj} ${adj.itemNameEn}`}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-amber-200 dark:border-amber-900/60 text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30 font-sans text-[11px]"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>{t.inventory.revertAdj}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setConfirmDeleteAdj(adj)}
                  title={t.inventory.deleteAdj}
                  aria-label={`${t.inventory.deleteAdj} ${adj.itemNameEn}`}
                  className="p-1.5 rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Add / Edit Product Modal (NO Price / Cost fields) */}
      <ModalDialog
        open={addOpen}
        onClose={() => {
          setAddOpen(false);
          setEditingItem(null);
        }}
        title={editingItem ? t.inventory.editProduct : t.inventory.addProduct}
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSaveProduct} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="inv-sku" className="block text-xs font-medium mb-1">
                {t.inventory.sku}
              </label>
              <input
                id="inv-sku"
                type="text"
                required
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label htmlFor="inv-cat" className="block text-xs font-medium mb-1">
                {t.inventory.category}
              </label>
              <select
                id="inv-cat"
                value={prodCat}
                onChange={(e) => setProdCat(e.target.value as InventoryCategory)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
              >
                <option value="Protein">Protein</option>
                <option value="Creatine">Creatine</option>
                <option value="Supplements">Supplements</option>
                <option value="Accessories">Accessories</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div>
              <label htmlFor="inv-name-en" className="block text-xs font-medium mb-1">
                {t.billing.description} (EN) *
              </label>
              <input
                id="inv-name-en"
                type="text"
                required
                value={nameEn}
                onChange={(e) => setNameEn(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label htmlFor="inv-name-ar" className="block text-xs font-medium mb-1">
                {t.billing.description} (AR)
              </label>
              <input
                id="inv-name-ar"
                type="text"
                dir="rtl"
                value={nameAr}
                onChange={(e) => setNameAr(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
              />
              <ArabicSuggestHelper
                englishValue={nameEn}
                arabicValue={nameAr}
                onApply={setNameAr}
              />
            </div>
            <div>
              <label htmlFor="inv-stock" className="block text-xs font-medium mb-1">
                {isAr ? 'الكمية المتوفرة' : 'Quantity On Hand'}
              </label>
              <input
                id="inv-stock"
                type="number"
                min={0}
                value={stock}
                onChange={(e) => setStock(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label htmlFor="inv-threshold" className="block text-xs font-medium mb-1">
                {isAr ? 'حد تنبيه انخفاض المخزون' : 'Low Stock Threshold'}
              </label>
              <input
                id="inv-threshold"
                type="number"
                min={0}
                value={lowThreshold}
                onChange={(e) => setLowThreshold(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label htmlFor="inv-batch" className="block text-xs font-medium mb-1">
                {t.inventory.batch}
              </label>
              <input
                id="inv-batch"
                type="text"
                value={batchNumber}
                onChange={(e) => setBatchNumber(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label htmlFor="inv-exp" className="block text-xs font-medium mb-1">
                {t.inventory.expiryDate}
              </label>
              <input
                id="inv-exp"
                type="date"
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setAddOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              data-testid="save-inventory-btn"
              className="px-4 py-2 rounded-xl bg-[#00AEEF] text-[#090D14] text-xs font-semibold"
            >
              {t.common.save}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Adjust Stock Modal */}
      <ModalDialog
        open={Boolean(adjTarget)}
        onClose={() => setAdjTarget(null)}
        title={t.inventory.adjustStock}
        maxWidth="max-w-sm"
      >
        {adjTarget && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const d = Math.round(Number(adjDelta));
              if (!Number.isFinite(d) || d === 0) return;
              adjustInventoryStock(adjTarget.id, d, adjReason);
              toast.success(t.inventory.adjustStock);
              setAdjTarget(null);
            }}
            className="space-y-4"
          >
            <div className="text-xs font-medium">
              {isAr ? adjTarget.nameAr : adjTarget.nameEn} ({isAr ? 'الحالي:' : 'Current:'}{' '}
              {adjTarget.stock})
            </div>
            <div>
              <label htmlFor="adj-delta" className="block text-xs font-medium mb-1">
                {t.inventory.delta}
              </label>
              <input
                id="adj-delta"
                type="number"
                value={adjDelta}
                onChange={(e) => setAdjDelta(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label htmlFor="adj-reason" className="block text-xs font-medium mb-1">
                {t.inventory.reason}
              </label>
              <input
                id="adj-reason"
                type="text"
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAdjTarget(null)}
                className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-4 py-1.5 rounded-xl bg-[#00AEEF] text-[#090D14] text-xs font-semibold"
              >
                <PackagePlus className="h-3.5 w-3.5" />
                <span>{t.common.save}</span>
              </button>
            </div>
          </form>
        )}
      </ModalDialog>

      <ConfirmModal
        open={Boolean(confirmDeleteItem)}
        onClose={() => setConfirmDeleteItem(null)}
        onConfirm={() => {
          if (!confirmDeleteItem) return;
          deleteInventoryItem(confirmDeleteItem.id);
          toast.success(`${t.inventory.deleteProduct}: ${confirmDeleteItem.sku}`);
        }}
        title={t.common.confirmDeleteTitle}
        description={t.common.confirmDeleteDesc}
        confirmLabel={t.inventory.deleteProduct}
        cancelLabel={t.common.cancel}
        tone="danger"
        confirmTestId="confirm-delete-inv-btn"
      />

      <ConfirmModal
        open={Boolean(confirmDeleteAdj)}
        onClose={() => setConfirmDeleteAdj(null)}
        onConfirm={() => {
          if (!confirmDeleteAdj) return;
          deleteInventoryAdjustment(confirmDeleteAdj.id);
          toast.success(t.inventory.deleteAdj);
        }}
        title={t.common.confirmDeleteTitle}
        description={t.common.confirmDeleteDesc}
        confirmLabel={t.inventory.deleteAdj}
        cancelLabel={t.common.cancel}
        tone="danger"
        confirmTestId="confirm-delete-inv-adj-btn"
      />
    </div>
  );
}
