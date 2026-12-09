import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  ClipboardCheck,
  Download,
  FilePlus2,
  History,
  Package,
  Pencil,
  Plus,
  Search,
  ShoppingCart,
  Sparkles,
  Trash2,
  TrendingDown,
  Truck,
  X,
  Copy,
} from 'lucide-react';
import { POPULAR_FNB_INGREDIENTS, stripVietnameseAccents } from '../data/recipeSuggestions';
import { dopiBackend } from '../services/backend';
import type {
  AuthSession,
  Ingredient,
  MenuItem,
  PurchaseOrder,
  PurchaseOrderLine,
  RecipeIngredient,
  StockMovementType,
  StoreSnapshot,
  Supplier,
} from '../types/pos';
import {
  buildCsvContent,
  computeIngredientUnitCost,
  computeInventoryValuation,
  computePurchaseOrderTotals,
  computeRecipeCogs,
  downloadCsvFile,
  formatDateTime,
  formatVnd,
  generateNextCode,
} from '../utils/posMath';
import { computeShoppingList, formatShoppingListForZalo } from '../utils/posFeatureMath';

interface InventoryViewProps {
  snapshot: StoreSnapshot;
  session: AuthSession;
  onNotify: (kind: 'success' | 'info' | 'warning' | 'error' | 'order', title: string, description?: string) => void;
}

const MOVEMENT_META: Record<StockMovementType, { label: string; cls: string; bg: string }> = {
  import: { label: 'Nhập kho', cls: 'text-[#059669]', bg: 'bg-[#ECFDF5]' },
  sale: { label: 'Xuất bán POS', cls: 'text-slate-700', bg: 'bg-slate-100' },
  adjustment: { label: 'Xuất hủy / Kiểm kho', cls: 'text-[#D97706]', bg: 'bg-[#FFFBEB]' },
};

const PO_PAYMENT_LABELS: Record<'cash' | 'transfer' | 'debt', string> = {
  cash: 'Tiền mặt',
  transfer: 'Chuyển khoản',
  debt: 'Công nợ NCC',
};

const PURCHASE_UNIT_PRESETS: Array<{ unit: string; defaultBase: string; defaultConv: number }> = [
  { unit: 'kg', defaultBase: 'g', defaultConv: 1000 },
  { unit: 'lít', defaultBase: 'ml', defaultConv: 1000 },
  { unit: 'hộp', defaultBase: 'ml', defaultConv: 380 },
  { unit: 'cây', defaultBase: 'cái', defaultConv: 50 },
  { unit: 'bịch', defaultBase: 'g', defaultConv: 1000 },
  { unit: 'chai', defaultBase: 'ml', defaultConv: 750 },
  { unit: 'gói', defaultBase: 'g', defaultConv: 500 },
  { unit: 'thùng', defaultBase: 'gói', defaultConv: 30 },
  { unit: 'cái', defaultBase: 'cái', defaultConv: 1 },
];

function formatUnitCostDisplay(unitCost: number, baseUnit: string): string {
  const rounded = unitCost >= 10 ? Math.round(unitCost) : Math.round(unitCost * 10) / 10;
  return `${rounded.toLocaleString('vi-VN')}đ / 1 ${baseUnit}`;
}

export function InventoryView({ snapshot, session, onNotify }: InventoryViewProps) {
  const [subTab, setSubTab] = useState<'stock' | 'shopping' | 'purchases' | 'movements' | 'recipes'>('stock');
  const [shoppingQtyOverrides, setShoppingQtyOverrides] = useState<Record<string, number>>({});
  const [deductMarketFromShift, setDeductMarketFromShift] = useState(false);
  const [bulkRestocking, setBulkRestocking] = useState(false);

  // Stock filters
  const [stockSearch, setStockSearch] = useState('');
  const [stockFilter, setStockFilter] = useState<'all' | 'low'>('all');

  // Movement filters (including Date Range)
  const [moveFilter, setMoveFilter] = useState<'all' | StockMovementType>('all');
  const [moveSearch, setMoveSearch] = useState('');
  const [moveFromDate, setMoveFromDate] = useState('');
  const [moveToDate, setMoveToDate] = useState('');

  // Quick FnB Starter Kit modal
  const [starterOpen, setStarterOpen] = useState(false);
  const [selectedStarterKeys, setSelectedStarterKeys] = useState<string[]>([]);

  // Add/Edit Ingredient modal
  const [editIng, setEditIng] = useState<Ingredient | null>(null);
  const [ingModalOpen, setIngModalOpen] = useState(false);
  const [ingCode, setIngCode] = useState('');
  const [ingName, setIngName] = useState('');
  const [baseUnit, setBaseUnit] = useState('g');
  const [purchaseUnit, setPurchaseUnit] = useState('kg');
  const [conversionRate, setConversionRate] = useState('1000');
  const [lastImportPrice, setLastImportPrice] = useState('220000');
  const [currentStock, setCurrentStock] = useState('1000');
  const [minThreshold, setMinThreshold] = useState('300');

  // Quick Import Stock modal
  const [importTarget, setImportTarget] = useState<Ingredient | null>(null);
  const [importQty, setImportQty] = useState('1');
  const [importPrice, setImportPrice] = useState('');
  const [importNote, setImportNote] = useState('');

  // Stocktake / Waste Adjustment modal
  const [adjustTarget, setAdjustTarget] = useState<Ingredient | null>(null);
  const [adjustMode, setAdjustMode] = useState<'waste' | 'stocktake'>('waste');
  const [adjustWasteQty, setAdjustWasteQty] = useState('');
  const [adjustActualStock, setAdjustActualStock] = useState('0');
  const [adjustReason, setAdjustReason] = useState('');

  // Multi-line Purchase Order modal
  const [poModalOpen, setPoModalOpen] = useState(false);
  const [poSupplierId, setPoSupplierId] = useState('');
  const [poPaymentMethod, setPoPaymentMethod] = useState<'cash' | 'transfer' | 'debt'>('cash');
  const [poDeductShift, setPoDeductShift] = useState(false);
  const [poDiscount, setPoDiscount] = useState('0');
  const [poShipping, setPoShipping] = useState('0');
  const [poNote, setPoNote] = useState('');
  const [poLines, setPoLines] = useState<PurchaseOrderLine[]>([]);
  const [poLineIngId, setPoLineIngId] = useState('');
  const [poLineQty, setPoLineQty] = useState('1');
  const [poLinePrice, setPoLinePrice] = useState('');
  const [poDetailTarget, setPoDetailTarget] = useState<PurchaseOrder | null>(null);

  // Supplier modal
  const [supplierModalOpen, setSupplierModalOpen] = useState(false);
  const [editSup, setEditSup] = useState<Supplier | null>(null);
  const [supName, setSupName] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supAddress, setSupAddress] = useState('');
  const [supCategory, setSupCategory] = useState('Nguyên liệu tổng hợp');
  const [supNote, setSupNote] = useState('');

  // Recipe Editor modal
  const [recipeTarget, setRecipeTarget] = useState<MenuItem | null>(null);
  const [draftRecipe, setDraftRecipe] = useState<RecipeIngredient[]>([]);
  const [newLineIngId, setNewLineIngId] = useState('');
  const [newLineQty, setNewLineQty] = useState('');
  const [busy, setBusy] = useState(false);

  const valuation = useMemo(() => computeInventoryValuation(snapshot.ingredients), [snapshot.ingredients]);

  const highCostMenuCount = useMemo(
    () =>
      snapshot.menuItems.filter(
        (m) => computeRecipeCogs(m, snapshot.ingredients, snapshot.menuItems).costRatioPercent > 45
      ).length,
    [snapshot.menuItems, snapshot.ingredients]
  );

  const monthlyPurchaseSpend = useMemo(() => {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    return snapshot.purchaseOrders
      .filter((po) => po.createdAt >= monthStart)
      .reduce((s, po) => s + po.totalAmount, 0);
  }, [snapshot.purchaseOrders]);

  const openShift = useMemo(() => snapshot.shifts.find((s) => s.status === 'open') || null, [snapshot.shifts]);

  const existingIngNameSet = useMemo(
    () => new Set(snapshot.ingredients.map((i) => stripVietnameseAccents(i.name))),
    [snapshot.ingredients]
  );

  const filteredIngredients = useMemo(() => {
    const q = stockSearch.trim().toLowerCase();
    return snapshot.ingredients.filter((ing) => {
      if (stockFilter === 'low' && ing.currentStock > ing.minThreshold) return false;
      if (
        q &&
        !ing.name.toLowerCase().includes(q) &&
        !(ing.code || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [snapshot.ingredients, stockSearch, stockFilter]);

  const filteredMovements = useMemo(() => {
    const q = moveSearch.trim().toLowerCase();
    const fromTs = moveFromDate ? new Date(`${moveFromDate}T00:00:00`).getTime() : 0;
    const toTs = moveToDate ? new Date(`${moveToDate}T23:59:59.999`).getTime() : Number.MAX_SAFE_INTEGER;
    return snapshot.stockMovements.filter((m) => {
      if (moveFilter !== 'all' && m.type !== moveFilter) return false;
      if (m.createdAt < fromTs || m.createdAt > toTs) return false;
      if (q && !m.ingredientName.toLowerCase().includes(q) && !m.note.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [snapshot.stockMovements, moveFilter, moveSearch, moveFromDate, moveToDate]);

  const poTotals = useMemo(
    () => computePurchaseOrderTotals(poLines, Number(poDiscount) || 0, Number(poShipping) || 0),
    [poLines, poDiscount, poShipping]
  );

  const liveModalUnitCost = useMemo(() => {
    const conv = Math.max(1, Number(conversionRate) || 1);
    const price = Math.max(0, Number(lastImportPrice) || 0);
    return price / conv;
  }, [conversionRate, lastImportPrice]);

  function openStarterModal() {
    const missingKeys = POPULAR_FNB_INGREDIENTS.filter(
      (t) => !existingIngNameSet.has(stripVietnameseAccents(t.name))
    ).map((t) => t.key);
    setSelectedStarterKeys(missingKeys);
    setStarterOpen(true);
  }

  async function handleConfirmStarterImport() {
    const chosen = POPULAR_FNB_INGREDIENTS.filter((t) => selectedStarterKeys.includes(t.key));
    if (chosen.length === 0) {
      onNotify('warning', 'Vui lòng tick chọn ít nhất 1 nguyên liệu để thêm.');
      return;
    }
    setBusy(true);
    try {
      const addedCount = await dopiBackend.bulkAddIngredients(
        snapshot.store.id,
        chosen.map((t) => ({
          name: t.name,
          baseUnit: t.baseUnit,
          purchaseUnit: t.purchaseUnit,
          conversionRate: t.conversionRate,
          lastImportPrice: t.defaultImportPrice,
          currentStock: t.defaultStock,
          minThreshold: t.minThreshold,
        }))
      );
      setStarterOpen(false);
      onNotify(
        'success',
        addedCount > 0 ? `Đã thêm nhanh ${addedCount} nguyên liệu FnB vào kho` : 'Các nguyên liệu đã chọn đều đã có sẵn trong kho'
      );
    } finally {
      setBusy(false);
    }
  }

  function openNewIngredient() {
    setEditIng(null);
    setIngCode(generateNextCode('NL', snapshot.ingredients.map((i) => i.code), 2));
    setIngName('');
    setPurchaseUnit('kg');
    setBaseUnit('g');
    setConversionRate('1000');
    setLastImportPrice('220000');
    setCurrentStock('1000');
    setMinThreshold('300');
    setIngModalOpen(true);
  }

  function openEditIngredient(ing: Ingredient) {
    setEditIng(ing);
    setIngCode(ing.code || generateNextCode('NL', snapshot.ingredients.map((i) => i.code), 2));
    setIngName(ing.name);
    setBaseUnit(ing.baseUnit);
    setPurchaseUnit(ing.purchaseUnit);
    setConversionRate(String(ing.conversionRate));
    setLastImportPrice(String(ing.lastImportPrice));
    setCurrentStock(String(ing.currentStock));
    setMinThreshold(String(ing.minThreshold));
    setIngModalOpen(true);
  }

  function handlePurchaseUnitChange(nextUnit: string) {
    setPurchaseUnit(nextUnit);
    const preset = PURCHASE_UNIT_PRESETS.find((p) => p.unit === nextUnit);
    if (preset && !editIng) {
      setBaseUnit(preset.defaultBase);
      setConversionRate(String(preset.defaultConv));
    }
  }

  async function handleSaveIngredient(e: FormEvent) {
    e.preventDefault();
    if (!ingName.trim()) {
      onNotify('warning', 'Vui lòng nhập tên nguyên vật liệu.');
      return;
    }
    const conv = Math.max(1, Number(conversionRate) || 1);
    setBusy(true);
    try {
      await dopiBackend.saveIngredient(snapshot.store.id, {
        id: editIng?.id || '',
        code: ingCode.trim().toUpperCase() || generateNextCode('NL', snapshot.ingredients.map((i) => i.code), 2),
        name: ingName.trim(),
        baseUnit: baseUnit.trim() || 'g',
        purchaseUnit: purchaseUnit.trim() || 'kg',
        conversionRate: conv,
        lastImportPrice: Math.max(0, Number(lastImportPrice) || 0),
        currentStock: Math.max(0, Number(currentStock) || 0),
        minThreshold: Math.max(0, Number(minThreshold) || 0),
        history: editIng?.history || [],
      });
      setIngModalOpen(false);
      onNotify('success', editIng ? `Đã cập nhật ${ingName.trim()}` : `Đã thêm nguyên liệu ${ingName.trim()}`);
    } finally {
      setBusy(false);
    }
  }

  function openImportModal(ing: Ingredient) {
    setImportTarget(ing);
    setImportQty('1');
    setImportPrice(String(ing.lastImportPrice));
    setImportNote('');
  }

  async function handleConfirmImport(e: FormEvent) {
    e.preventDefault();
    if (!importTarget) return;
    const qty = Number(importQty);
    const price = Number(importPrice);
    if (!Number.isFinite(qty) || qty <= 0) {
      onNotify('warning', 'Số lượng nhập kho phải lớn hơn 0.');
      return;
    }
    if (!Number.isFinite(price) || price < 0) {
      onNotify('warning', 'Giá nhập không hợp lệ.');
      return;
    }
    setBusy(true);
    try {
      await dopiBackend.importIngredientStock(
        snapshot.store.id,
        importTarget.id,
        qty,
        price,
        importNote,
        session.name
      );
      setImportTarget(null);
      onNotify(
        'success',
        `Đã nhập kho ${qty} ${importTarget.purchaseUnit} ${importTarget.name}`,
        `Tồn kho cộng thêm ${(qty * importTarget.conversionRate).toLocaleString('vi-VN')} ${importTarget.baseUnit}.`
      );
    } finally {
      setBusy(false);
    }
  }

  function openAdjustModal(ing: Ingredient) {
    setAdjustTarget(ing);
    setAdjustMode('waste');
    setAdjustWasteQty('');
    setAdjustActualStock(String(ing.currentStock));
    setAdjustReason('Hao hụt / hết hạn sử dụng');
  }

  async function handleConfirmAdjust(e: FormEvent) {
    e.preventDefault();
    if (!adjustTarget) return;
    let nextVal = adjustTarget.currentStock;
    let reasonText = adjustReason.trim();
    if (adjustMode === 'waste') {
      const waste = Number(adjustWasteQty);
      if (!Number.isFinite(waste) || waste <= 0) {
        onNotify('warning', 'Nhập số lượng xuất hủy lớn hơn 0.');
        return;
      }
      nextVal = Math.max(0, Math.round((adjustTarget.currentStock - waste) * 100) / 100);
      reasonText = `Xuất hủy -${waste} ${adjustTarget.baseUnit}${reasonText ? `: ${reasonText}` : ''}`;
    } else {
      nextVal = Math.max(0, Number(adjustActualStock) || 0);
      reasonText = reasonText || 'Kiểm kho thực tế';
    }

    setBusy(true);
    try {
      await dopiBackend.adjustIngredientStock(snapshot.store.id, {
        ingredientId: adjustTarget.id,
        newStock: nextVal,
        reason: reasonText,
        actor: session,
      });
      setAdjustTarget(null);
      onNotify(
        'success',
        adjustMode === 'waste' ? `Đã xuất hủy ${adjustTarget.name}` : `Đã chốt kiểm kho ${adjustTarget.name}`,
        `Tồn kho mới: ${nextVal.toLocaleString('vi-VN')} ${adjustTarget.baseUnit}.`
      );
    } catch (err) {
      onNotify('error', 'Không thể cập nhật tồn kho', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  function openCreatePoModal() {
    const firstIng = snapshot.ingredients[0];
    setPoSupplierId(snapshot.suppliers[0]?.id || '');
    setPoPaymentMethod('cash');
    setPoDeductShift(Boolean(openShift));
    setPoDiscount('0');
    setPoShipping('0');
    setPoNote('');
    setPoLines([]);
    setPoLineIngId(firstIng?.id || '');
    setPoLineQty('1');
    setPoLinePrice(firstIng ? String(firstIng.lastImportPrice) : '0');
    setPoModalOpen(true);
  }

  function handleSelectPoIngredient(ingId: string) {
    setPoLineIngId(ingId);
    const ing = snapshot.ingredients.find((i) => i.id === ingId);
    if (ing) setPoLinePrice(String(ing.lastImportPrice));
  }

  function handleAddPoLine() {
    const ing = snapshot.ingredients.find((i) => i.id === poLineIngId);
    const qty = Number(poLineQty);
    const price = Math.max(0, Number(poLinePrice) || 0);
    if (!ing || !Number.isFinite(qty) || qty <= 0) {
      onNotify('warning', 'Chọn nguyên liệu và nhập số lượng nhập lớn hơn 0.');
      return;
    }
    const lineTotal = Math.round(qty * price);
    setPoLines((prev) => {
      const existing = prev.find((l) => l.ingredientId === ing.id);
      if (existing) {
        return prev.map((l) =>
          l.ingredientId === ing.id
            ? {
                ...l,
                quantityPurchaseUnit: l.quantityPurchaseUnit + qty,
                unitPrice: price,
                lineTotal: Math.round((l.quantityPurchaseUnit + qty) * price),
              }
            : l
        );
      }
      return [
        ...prev,
        {
          ingredientId: ing.id,
          ingredientName: ing.name,
          purchaseUnit: ing.purchaseUnit,
          baseUnit: ing.baseUnit,
          conversionRate: ing.conversionRate,
          quantityPurchaseUnit: qty,
          unitPrice: price,
          lineTotal,
        },
      ];
    });
    setPoLineQty('1');
  }

  async function handleSubmitPo(e: FormEvent) {
    e.preventDefault();
    if (poLines.length === 0) {
      onNotify('warning', 'Phiếu nhập hàng cần có ít nhất 1 dòng nguyên liệu.');
      return;
    }
    const supplier = snapshot.suppliers.find((s) => s.id === poSupplierId);
    setBusy(true);
    try {
      const created = await dopiBackend.createPurchaseOrder(snapshot.store.id, {
        supplierId: supplier?.id || '',
        supplierName: supplier?.name || 'Nhà cung cấp lẻ',
        items: poLines,
        discountAmount: Math.max(0, Number(poDiscount) || 0),
        shippingFee: Math.max(0, Number(poShipping) || 0),
        paymentMethod: poPaymentMethod,
        deductFromOpenShift: poPaymentMethod === 'cash' && poDeductShift && Boolean(openShift),
        note: poNote.trim(),
        actor: session,
      });
      setPoModalOpen(false);
      onNotify(
        'success',
        `Đã lập phiếu nhập ${created.code}`,
        `Tổng tiền ${formatVnd(created.totalAmount)} · Đã cộng tồn kho tự động.`
      );
    } catch (err) {
      onNotify('error', 'Không thể lưu phiếu nhập hàng', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  function openNewSupplier() {
    setEditSup(null);
    setSupName('');
    setSupPhone('');
    setSupAddress('');
    setSupCategory('Nguyên liệu tổng hợp');
    setSupNote('');
    setSupplierModalOpen(true);
  }

  function openEditSupplier(sup: Supplier) {
    setEditSup(sup);
    setSupName(sup.name);
    setSupPhone(sup.phone);
    setSupAddress(sup.address);
    setSupCategory(sup.category || 'Nguyên liệu tổng hợp');
    setSupNote(sup.note);
    setSupplierModalOpen(true);
  }

  async function handleSaveSupplier(e: FormEvent) {
    e.preventDefault();
    if (!supName.trim()) {
      onNotify('warning', 'Vui lòng nhập tên nhà cung cấp.');
      return;
    }
    setBusy(true);
    try {
      await dopiBackend.saveSupplier(snapshot.store.id, {
        id: editSup?.id || '',
        name: supName.trim(),
        phone: supPhone.trim(),
        address: supAddress.trim(),
        category: supCategory.trim() || 'Nguyên liệu tổng hợp',
        note: supNote.trim(),
        createdAt: editSup?.createdAt || Date.now(),
      });
      setSupplierModalOpen(false);
      onNotify('success', editSup ? `Đã cập nhật ${supName.trim()}` : `Đã thêm NCC ${supName.trim()}`);
    } finally {
      setBusy(false);
    }
  }

  function openRecipeEditor(item: MenuItem) {
    setRecipeTarget(item);
    setDraftRecipe([...item.recipe]);
    setNewLineIngId(snapshot.ingredients[0]?.id || '');
    setNewLineQty('');
  }

  function addRecipeLine() {
    const qty = Number(newLineQty);
    if (!newLineIngId || !Number.isFinite(qty) || qty <= 0) {
      onNotify('warning', 'Chọn nguyên liệu và nhập định lượng lớn hơn 0.');
      return;
    }
    setDraftRecipe((prev) => {
      const exists = prev.find((l) => l.ingredientId === newLineIngId);
      if (exists) {
        return prev.map((l) => (l.ingredientId === newLineIngId ? { ...l, quantity: qty } : l));
      }
      return [...prev, { ingredientId: newLineIngId, quantity: qty }];
    });
    setNewLineQty('');
  }

  async function handleSaveRecipe() {
    if (!recipeTarget) return;
    setBusy(true);
    try {
      await dopiBackend.updateMenuRecipe(snapshot.store.id, recipeTarget.id, draftRecipe);
      setRecipeTarget(null);
      onNotify('success', `Đã lưu công thức định lượng cho ${recipeTarget.name}`);
    } finally {
      setBusy(false);
    }
  }

  const shoppingSummary = useMemo(
    () => computeShoppingList(snapshot.ingredients),
    [snapshot.ingredients]
  );

  const effectiveShoppingItems = useMemo(() => {
    return shoppingSummary.items.map((item) => {
      const override = shoppingQtyOverrides[item.ingredientId];
      const qty = override !== undefined ? Math.max(0, Math.round(override)) : item.suggestedPurchaseQty;
      return {
        ...item,
        suggestedPurchaseQty: qty,
        estimatedCost: Math.round(qty * item.unitPrice),
      };
    });
  }, [shoppingSummary.items, shoppingQtyOverrides]);

  const effectiveShoppingTotal = useMemo(
    () => effectiveShoppingItems.reduce((s, it) => s + it.estimatedCost, 0),
    [effectiveShoppingItems]
  );

  async function handleCopyZaloShoppingList() {
    const text = formatShoppingListForZalo(
      snapshot.store.name,
      effectiveShoppingItems.filter((i) => i.suggestedPurchaseQty > 0),
      effectiveShoppingTotal
    );
    try {
      await navigator.clipboard.writeText(text);
      onNotify('success', 'Đã copy Phiếu đi chợ chuẩn Zalo', 'Mở Zalo nhóm/bếp và bấm Dán để gửi ngay.');
    } catch {
      onNotify('info', 'Nội dung Phiếu đi chợ', text);
    }
  }

  async function handleBulkRestockAll() {
    const valid = effectiveShoppingItems.filter((i) => i.suggestedPurchaseQty > 0);
    if (valid.length === 0) {
      onNotify('warning', 'Không có mặt hàng nào cần nhập kho.');
      return;
    }
    setBulkRestocking(true);
    try {
      const updatedCount = await dopiBackend.bulkRestockIngredients(
        snapshot.store.id,
        valid.map((i) => ({
          ingredientId: i.ingredientId,
          quantityPurchaseUnit: i.suggestedPurchaseQty,
          unitPrice: i.unitPrice,
        })),
        session.name,
        deductMarketFromShift
      );
      setShoppingQtyOverrides({});
      onNotify(
        'success',
        `Đã nhập kho nhanh ${updatedCount} nguyên liệu!`,
        deductMarketFromShift
          ? `Đã trừ ${formatVnd(effectiveShoppingTotal)} vào phiếu chi ca đang mở.`
          : 'Tồn kho và Thẻ kho Xuất-Nhập-Tồn đã được cập nhật.'
      );
      setSubTab('stock');
    } catch (err) {
      onNotify(
        'error',
        'Không thể nhập kho nhanh toàn bộ',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setBulkRestocking(false);
    }
  }

  function handleExportMovementsCsv() {
    const headers = [
      'Thời gian',
      'Nguyên liệu',
      'Loại biến động',
      'Số lượng',
      'Tồn sau GD',
      'Người thực hiện',
      'Ghi chú',
    ];
    const rows = filteredMovements.map((m) => [
      formatDateTime(m.createdAt),
      m.ingredientName,
      MOVEMENT_META[m.type].label,
      `${m.deltaBaseQty > 0 ? '+' : ''}${m.deltaBaseQty} ${m.baseUnit}`,
      `${m.newStock} ${m.baseUnit}`,
      m.actorName,
      m.note,
    ]);
    downloadCsvFile(
      `the-kho-xuat-nhap-ton-${new Date().toISOString().slice(0, 10)}.csv`,
      buildCsvContent(headers, rows)
    );
    onNotify('success', 'Đã xuất Lịch sử Xuất-Nhập-Tồn ra Excel (.csv)');
  }

  return (
    <div className="space-y-4">
      {/* 4 Fintech KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">Giá trị tồn kho</p>
          <p className="mt-1.5 text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#0F172A]">
            {formatVnd(valuation.totalStockValue)}
          </p>
          <p className="mt-1 text-[11px] text-[#64748B] tabular-nums">
            {snapshot.ingredients.length} mã nguyên vật liệu
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">Sắp hết / Hết hàng</p>
          <p
            className={`mt-1.5 text-xl sm:text-2xl font-bold font-mono tabular-nums ${
              valuation.lowStockCount > 0 ? 'text-[#E11D48]' : 'text-[#059669]'
            }`}
          >
            {valuation.lowStockCount}
          </p>
          <p className="mt-1 text-[11px] text-[#64748B] tabular-nums">
            {valuation.outOfStockCount} mặt hàng đã hết sạch
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">Nhập hàng tháng này</p>
          <p className="mt-1.5 text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#0F172A]">
            {formatVnd(monthlyPurchaseSpend)}
          </p>
          <p className="mt-1 text-[11px] text-[#64748B] tabular-nums">
            {snapshot.purchaseOrders.length} phiếu nhập · {snapshot.suppliers.length} NCC
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">Món Cost &gt; 45%</p>
          <p
            className={`mt-1.5 text-xl sm:text-2xl font-bold font-mono tabular-nums ${
              highCostMenuCount > 0 ? 'text-[#E11D48]' : 'text-[#059669]'
            }`}
          >
            {highCostMenuCount}
          </p>
          <p className="mt-1 text-[11px] text-[#64748B] tabular-nums">
            Trên tổng {snapshot.menuItems.length} món thực đơn
          </p>
        </div>
      </div>

      {/* Sub-navigation + Primary Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0">
          <div className="inline-flex p-1 bg-slate-100 rounded-xl border border-slate-200/70">
            {[
              { id: 'stock', label: `Tồn kho (${snapshot.ingredients.length})`, icon: Package },
              {
                id: 'shopping',
                label: `Cần nhập hàng (${shoppingSummary.lowCount})`,
                icon: ShoppingCart,
                alert: shoppingSummary.lowCount > 0,
              },
              { id: 'purchases', label: `Phiếu nhập & NCC (${snapshot.purchaseOrders.length})`, icon: Truck },
              { id: 'movements', label: `Xuất-Nhập-Tồn (${snapshot.stockMovements.length})`, icon: History },
              { id: 'recipes', label: `Bảng Cost (${snapshot.menuItems.length})`, icon: BookOpen },
            ].map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSubTab(tab.id as typeof subTab)}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                    subTab === tab.id
                      ? 'bg-white text-[#0F172A] shadow-xs'
                      : tab.alert
                        ? 'text-rose-700 hover:bg-rose-50/80'
                        : 'text-[#64748B] hover:text-[#0F172A]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {subTab === 'stock' && (
            <>
              <button
                type="button"
                onClick={openStarterModal}
                className="h-10 px-3.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-[#2563EB] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Thêm nhanh bộ NL FnB</span>
              </button>
              <button
                type="button"
                onClick={openCreatePoModal}
                className="h-10 px-3.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[#0F172A] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <FilePlus2 className="w-3.5 h-3.5 text-[#2563EB]" aria-hidden="true" />
                <span>Phiếu nhập</span>
              </button>
              <button
                type="button"
                onClick={openNewIngredient}
                className="h-10 px-4 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Thêm NL</span>
              </button>
            </>
          )}
          {subTab === 'purchases' && (
            <>
              <button
                type="button"
                onClick={openNewSupplier}
                className="h-10 px-3.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[#0F172A] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Thêm NCC</span>
              </button>
              <button
                type="button"
                onClick={openCreatePoModal}
                className="h-10 px-4 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
              >
                <FilePlus2 className="w-4 h-4" aria-hidden="true" />
                <span>Tạo phiếu nhập</span>
              </button>
            </>
          )}
          {subTab === 'movements' && (
            <button
              type="button"
              onClick={handleExportMovementsCsv}
              className="h-10 px-4 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[#0F172A] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              <span>Xuất Excel (.csv)</span>
            </button>
          )}
        </div>
      </div>

      {/* TAB 1: STOCK LIST */}
      {subTab === 'stock' && (
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                type="search"
                value={stockSearch}
                onChange={(e) => setStockSearch(e.target.value)}
                placeholder="Tìm mã NL01 hoặc tên nguyên liệu..."
                className="w-full h-10 pl-9 pr-3 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg text-xs font-semibold w-fit">
              <button
                type="button"
                onClick={() => setStockFilter('all')}
                className={`px-3 py-1.5 rounded-md transition-colors ${
                  stockFilter === 'all' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#64748B]'
                }`}
              >
                Tất cả ({snapshot.ingredients.length})
              </button>
              <button
                type="button"
                onClick={() => setStockFilter('low')}
                className={`px-3 py-1.5 rounded-md transition-colors ${
                  stockFilter === 'low' ? 'bg-white text-[#E11D48] shadow-xs' : 'text-[#64748B]'
                }`}
              >
                Sắp hết ({valuation.lowStockCount})
              </button>
            </div>
          </div>

          {filteredIngredients.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <p className="text-sm font-semibold text-[#0F172A]">Chưa có nguyên vật liệu phù hợp</p>
              <p className="text-xs text-[#64748B]">
                Bấm &ldquo;Thêm nhanh bộ NL FnB&rdquo; để nạp sẵn 27 nguyên liệu phổ biến chỉ với 1 lần chọn.
              </p>
              <button
                type="button"
                onClick={openStarterModal}
                className="h-10 px-4 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Sparkles className="w-4 h-4" />
                <span>Thêm nhanh bộ nguyên liệu FnB phổ biến</span>
              </button>
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] uppercase tracking-wider text-[#64748B] font-semibold">
                        <th className="py-3 px-4">Mã &amp; Nguyên vật liệu</th>
                        <th className="py-3 px-4">Quy đổi</th>
                        <th className="py-3 px-4 text-right">Giá nhập &amp; Đơn giá lẻ</th>
                        <th className="py-3 px-4 text-right">Tồn kho</th>
                        <th className="py-3 px-4">Trạng thái</th>
                        <th className="py-3 px-4 text-right">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredIngredients.map((ing, idx) => {
                        const isLow = ing.currentStock <= ing.minThreshold;
                        const unitCost = computeIngredientUnitCost(ing);
                        const codeLabel = ing.code || `NL${String(idx + 1).padStart(2, '0')}`;
                        return (
                          <tr key={ing.id} className="hover:bg-slate-50/70 transition-colors">
                            <td className="py-3.5 px-4">
                              <div className="flex items-center gap-2">
                                <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[#64748B] font-mono text-[10px] font-bold">
                                  {codeLabel}
                                </span>
                                <span className="font-semibold text-[#0F172A]">{ing.name}</span>
                              </div>
                            </td>
                            <td className="py-3.5 px-4 font-mono text-[#64748B] tabular-nums whitespace-nowrap">
                              1 {ing.purchaseUnit} = {ing.conversionRate.toLocaleString('vi-VN')} {ing.baseUnit}
                            </td>
                            <td className="py-3.5 px-4 text-right whitespace-nowrap">
                              <p className="font-mono tabular-nums font-bold text-[#0F172A]">
                                {formatVnd(ing.lastImportPrice)}/{ing.purchaseUnit}
                              </p>
                              <p className="text-[11px] font-mono tabular-nums text-[#2563EB] font-medium">
                                Dùng: {formatUnitCostDisplay(unitCost, ing.baseUnit)}
                              </p>
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono tabular-nums font-bold text-[#0F172A] whitespace-nowrap">
                              {ing.currentStock.toLocaleString('vi-VN')} {ing.baseUnit}
                            </td>
                            <td className="py-3.5 px-4 whitespace-nowrap">
                              {isLow ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FFF1F2] text-[#E11D48] font-semibold">
                                  <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                                  {ing.currentStock <= 0 ? 'Hết hàng' : `Sắp hết`}
                                </span>
                              ) : (
                                <span className="inline-flex px-2 py-0.5 rounded-md bg-[#ECFDF5] text-[#059669] font-semibold">
                                  Đủ hàng
                                </span>
                              )}
                            </td>
                            <td className="py-3.5 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => openImportModal(ing)}
                                  className="px-2.5 py-1.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white font-semibold"
                                >
                                  Nhập kho
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openAdjustModal(ing)}
                                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 font-semibold inline-flex items-center gap-1"
                                >
                                  <ClipboardCheck className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Xuất hủy / Kiểm</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEditIngredient(ing)}
                                  aria-label={`Sửa ${ing.name}`}
                                  className="w-8 h-8 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-600 inline-flex items-center justify-center"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Mobile Smart Cards */}
              <div className="md:hidden space-y-2.5">
                {filteredIngredients.map((ing, idx) => {
                  const isLow = ing.currentStock <= ing.minThreshold;
                  const unitCost = computeIngredientUnitCost(ing);
                  const codeLabel = ing.code || `NL${String(idx + 1).padStart(2, '0')}`;
                  return (
                    <div
                      key={ing.id}
                      className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[#64748B] font-mono text-[10px] font-bold">
                              {codeLabel}
                            </span>
                            <h3 className="text-[14px] font-bold text-[#0F172A] truncate">{ing.name}</h3>
                          </div>
                          <p className="text-[11px] font-mono text-[#64748B] mt-1 tabular-nums">
                            1 {ing.purchaseUnit} = {ing.conversionRate.toLocaleString('vi-VN')} {ing.baseUnit} ·{' '}
                            <span className="text-[#2563EB] font-semibold">
                              {formatUnitCostDisplay(unitCost, ing.baseUnit)}
                            </span>
                          </p>
                        </div>
                        {isLow ? (
                          <span className="px-2 py-0.5 rounded-md bg-[#FFF1F2] text-[#E11D48] text-[10px] font-bold shrink-0">
                            {ing.currentStock <= 0 ? 'Hết' : 'Sắp hết'}
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-md bg-[#ECFDF5] text-[#059669] text-[10px] font-bold shrink-0">
                            Đủ
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 text-xs">
                        <div>
                          <p className="text-[10px] text-[#64748B]">Giá nhập gần nhất</p>
                          <p className="font-mono font-bold tabular-nums text-[#0F172A]">
                            {formatVnd(ing.lastImportPrice)}/{ing.purchaseUnit}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-[10px] text-[#64748B]">Tồn kho hiện tại</p>
                          <p className="font-mono font-bold tabular-nums text-[#0F172A]">
                            {ing.currentStock.toLocaleString('vi-VN')} {ing.baseUnit}
                          </p>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() => openImportModal(ing)}
                          className="h-9 rounded-lg bg-[#0F172A] text-white text-[11px] font-semibold"
                        >
                          Nhập kho
                        </button>
                        <button
                          type="button"
                          onClick={() => openAdjustModal(ing)}
                          className="h-9 rounded-lg border border-slate-200 text-slate-700 text-[11px] font-semibold"
                        >
                          Xuất/Kiểm
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditIngredient(ing)}
                          className="h-9 rounded-lg border border-slate-200 text-slate-700 text-[11px] font-semibold"
                        >
                          Sửa NL
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 1B: AUTO SHOPPING LIST (PHIẾU ĐI CHỢ TỰ ĐỘNG) */}
      {subTab === 'shopping' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <ShoppingCart className="w-4.5 h-4.5 text-blue-600" />
                <h3 className="text-sm sm:text-base font-bold text-[#0F172A]">
                  Phiếu dự trù đi chợ tự động ({effectiveShoppingItems.length} mặt hàng dưới định mức)
                </h3>
              </div>
              <p className="text-xs text-[#64748B]">
                Tự lọc mọi nguyên liệu có tồn kho &le; định mức cảnh báo · Ước tính tổng tiền cần chi:{' '}
                <strong className="text-sm font-extrabold text-[#2563EB] tabular-nums">
                  {formatVnd(effectiveShoppingTotal)}
                </strong>
              </p>
              <label className="inline-flex items-center gap-2 pt-1 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={deductMarketFromShift}
                  onChange={(e) => setDeductMarketFromShift(e.target.checked)}
                  className="w-4 h-4 accent-[#0F172A] rounded"
                />
                <span>Đồng thời ghi Phiếu Chi tiền đi chợ vào ca thu ngân đang mở (nếu có)</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopyZaloShoppingList}
                className="h-10 px-3.5 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-[#2563EB] text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy danh sách gửi Zalo</span>
              </button>
              <button
                type="button"
                disabled={bulkRestocking || effectiveShoppingItems.length === 0}
                onClick={handleBulkRestockAll}
                className="h-10 px-4 rounded-xl bg-[#059669] hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs"
              >
                <Check className="w-4 h-4" />
                <span>{bulkRestocking ? 'Đang nhập kho...' : 'Nhập kho nhanh toàn bộ'}</span>
              </button>
            </div>
          </div>

          {effectiveShoppingItems.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
              <ClipboardCheck className="w-8 h-8 text-emerald-500 mx-auto" />
              <p className="text-sm font-bold text-[#0F172A]">Kho đang ở trạng thái an toàn!</p>
              <p className="text-xs text-[#64748B]">
                Tất cả nguyên vật liệu đều lớn hơn định mức cảnh báo, chưa cần đi chợ bổ sung.
              </p>
            </div>
          ) : (
            <>
              <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] uppercase tracking-wider text-[#64748B] font-semibold">
                        <th className="py-3 px-4">Nguyên liệu</th>
                        <th className="py-3 px-4 text-right">Tồn / Định mức</th>
                        <th className="py-3 px-4 text-right">Giá nhập gần nhất</th>
                        <th className="py-3 px-4 text-right">SL đề xuất mua</th>
                        <th className="py-3 px-4 text-right">Ước tính chi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {effectiveShoppingItems.map((item) => (
                        <tr key={item.ingredientId} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4">
                            <p className="font-bold text-[#0F172A]">{item.name}</p>
                            <p className="text-[11px] text-slate-500">
                              1 {item.purchaseUnit} = {item.conversionRate} {item.baseUnit}
                            </p>
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-rose-600 font-semibold">
                            {item.currentStock} / {item.minThreshold} {item.baseUnit}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                            {formatVnd(item.unitPrice)} / {item.purchaseUnit}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <input
                                type="number"
                                min={0}
                                value={item.suggestedPurchaseQty}
                                onChange={(e) =>
                                  setShoppingQtyOverrides((prev) => ({
                                    ...prev,
                                    [item.ingredientId]: Math.max(0, Number(e.target.value) || 0),
                                  }))
                                }
                                className="w-20 h-8 px-2 text-right font-bold tabular-nums border border-slate-200 rounded-lg focus:border-blue-500 focus:outline-none"
                              />
                              <span className="text-slate-500 font-medium">{item.purchaseUnit}</span>
                            </div>
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-[#0F172A]">
                            {formatVnd(item.estimatedCost)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Mobile Smart Cards */}
              <div className="md:hidden space-y-2.5">
                {effectiveShoppingItems.map((item) => (
                  <div
                    key={item.ingredientId}
                    className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-[#0F172A]">{item.name}</p>
                        <p className="text-[11px] text-rose-600 font-mono tabular-nums">
                          Tồn {item.currentStock} / Định mức {item.minThreshold} {item.baseUnit}
                        </p>
                      </div>
                      <span className="text-sm font-bold text-[#0F172A] tabular-nums">
                        {formatVnd(item.estimatedCost)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
                      <span className="text-slate-500 tabular-nums">
                        ~{formatVnd(item.unitPrice)}/{item.purchaseUnit}
                      </span>
                      <div className="inline-flex items-center gap-1.5">
                        <span className="text-slate-600 font-medium">Mua:</span>
                        <input
                          type="number"
                          min={0}
                          value={item.suggestedPurchaseQty}
                          onChange={(e) =>
                            setShoppingQtyOverrides((prev) => ({
                              ...prev,
                              [item.ingredientId]: Math.max(0, Number(e.target.value) || 0),
                            }))
                          }
                          className="w-16 h-8 px-2 text-right font-bold tabular-nums border border-slate-200 rounded-lg"
                        />
                        <span className="text-slate-600">{item.purchaseUnit}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 2: PURCHASE ORDERS & SUPPLIERS */}
      {subTab === 'purchases' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200">
              <h3 className="text-sm font-bold text-[#0F172A]">Phiếu nhập kho ({snapshot.purchaseOrders.length})</h3>
              <p className="text-xs text-[#64748B] mt-0.5">Tự động cộng tồn kho và cập nhật đơn giá vốn mới nhất.</p>
            </div>

            {snapshot.purchaseOrders.length === 0 ? (
              <div className="p-10 text-center text-xs text-[#64748B]">Chưa có phiếu nhập kho nào.</div>
            ) : (
              <>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] uppercase tracking-wider text-[#64748B] font-semibold">
                        <th className="py-3 px-4">Mã phiếu</th>
                        <th className="py-3 px-4">Nhà cung cấp</th>
                        <th className="py-3 px-4">Thanh toán</th>
                        <th className="py-3 px-4 text-right">Tổng tiền</th>
                        <th className="py-3 px-4">Thời gian</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {snapshot.purchaseOrders.map((po) => (
                        <tr
                          key={po.id}
                          onClick={() => setPoDetailTarget(po)}
                          className="hover:bg-slate-50/80 cursor-pointer"
                        >
                          <td className="py-3 px-4 font-mono font-bold text-[#2563EB] whitespace-nowrap">{po.code}</td>
                          <td className="py-3 px-4">
                            <p className="font-semibold text-[#0F172A]">{po.supplierName}</p>
                            <p className="text-[11px] text-[#64748B]">{po.items.length} mặt hàng · NV: {po.createdByName}</p>
                          </td>
                          <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{PO_PAYMENT_LABELS[po.paymentMethod]}</td>
                          <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-[#0F172A] whitespace-nowrap">
                            {formatVnd(po.totalAmount)}
                          </td>
                          <td className="py-3 px-4 font-mono text-[11px] text-[#64748B] tabular-nums whitespace-nowrap">
                            {formatDateTime(po.createdAt)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="md:hidden divide-y divide-slate-100">
                  {snapshot.purchaseOrders.map((po) => (
                    <button
                      key={po.id}
                      type="button"
                      onClick={() => setPoDetailTarget(po)}
                      className="w-full p-4 text-left hover:bg-slate-50 space-y-1.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xs font-bold text-[#2563EB]">{po.code}</span>
                        <span className="font-mono text-sm font-bold tabular-nums text-[#0F172A]">
                          {formatVnd(po.totalAmount)}
                        </span>
                      </div>
                      <p className="text-xs font-semibold text-[#0F172A]">{po.supplierName}</p>
                      <p className="text-[11px] text-[#64748B] tabular-nums">
                        {PO_PAYMENT_LABELS[po.paymentMethod]} · {po.items.length} NL · {formatDateTime(po.createdAt)}
                      </p>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

          {/* Suppliers Directory */}
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#0F172A]">Nhà cung cấp ({snapshot.suppliers.length})</h3>
              <button
                type="button"
                onClick={openNewSupplier}
                className="text-xs font-semibold text-[#2563EB] hover:underline"
              >
                + Thêm NCC
              </button>
            </div>
            <div className="divide-y divide-slate-100 max-h-[460px] overflow-y-auto">
              {snapshot.suppliers.length === 0 ? (
                <p className="p-8 text-center text-xs text-[#64748B]">Chưa có nhà cung cấp nào.</p>
              ) : (
                snapshot.suppliers.map((sup) => (
                  <div key={sup.id} className="p-4 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#0F172A] truncate">{sup.name}</p>
                      {sup.phone && <p className="text-[11px] font-mono text-slate-600 mt-0.5">{sup.phone}</p>}
                      {sup.address && <p className="text-[11px] text-[#64748B] truncate mt-0.5">{sup.address}</p>}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditSupplier(sup)}
                        aria-label={`Sửa ${sup.name}`}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await dopiBackend.deleteSupplier(snapshot.store.id, sup.id);
                          onNotify('info', `Đã xóa nhà cung cấp ${sup.name}`);
                        }}
                        aria-label={`Xóa ${sup.name}`}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-[#E11D48] hover:bg-[#FFF1F2]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: STOCK MOVEMENT LEDGER (WITH DATE FILTER) */}
      {subTab === 'movements' && (
        <div className="space-y-3">
          <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 flex-1">
              <div className="relative flex-1 max-w-xs">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  type="search"
                  value={moveSearch}
                  onChange={(e) => setMoveSearch(e.target.value)}
                  placeholder="Tìm nguyên liệu, ghi chú..."
                  className="w-full h-9 pl-9 pr-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                />
              </div>
              <div className="flex items-center gap-1.5 text-xs">
                <input
                  type="date"
                  aria-label="Từ ngày"
                  value={moveFromDate}
                  onChange={(e) => setMoveFromDate(e.target.value)}
                  className="h-9 px-2.5 border border-slate-200 rounded-lg text-xs text-slate-700"
                />
                <span className="text-[#64748B]">→</span>
                <input
                  type="date"
                  aria-label="Đến ngày"
                  value={moveToDate}
                  onChange={(e) => setMoveToDate(e.target.value)}
                  className="h-9 px-2.5 border border-slate-200 rounded-lg text-xs text-slate-700"
                />
                {(moveFromDate || moveToDate) && (
                  <button
                    type="button"
                    onClick={() => {
                      setMoveFromDate('');
                      setMoveToDate('');
                    }}
                    className="h-9 px-2 rounded-lg text-[11px] font-semibold text-[#2563EB] hover:bg-blue-50"
                  >
                    Xóa ngày
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg text-xs font-semibold w-fit overflow-x-auto">
              {[
                { id: 'all', label: 'Tất cả' },
                { id: 'import', label: 'Nhập kho' },
                { id: 'sale', label: 'Xuất bán' },
                { id: 'adjustment', label: 'Xuất hủy / Kiểm' },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setMoveFilter(f.id as typeof moveFilter)}
                  className={`px-2.5 py-1 rounded-md whitespace-nowrap ${
                    moveFilter === f.id ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#64748B]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {filteredMovements.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-xs text-[#64748B]">
              Không có biến động xuất-nhập-tồn trong khoảng lọc này.
            </div>
          ) : (
            <>
              <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] uppercase tracking-wider text-[#64748B] font-semibold">
                        <th className="py-3 px-4">Thời gian</th>
                        <th className="py-3 px-4">Nguyên liệu</th>
                        <th className="py-3 px-4">Loại GD</th>
                        <th className="py-3 px-4 text-right">Biến động</th>
                        <th className="py-3 px-4 text-right">Tồn sau GD</th>
                        <th className="py-3 px-4">Thực hiện</th>
                        <th className="py-3 px-4">Lý do / Diễn giải</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredMovements.slice(0, 120).map((m) => {
                        const meta = MOVEMENT_META[m.type];
                        return (
                          <tr key={m.id} className="hover:bg-slate-50/70">
                            <td className="py-3 px-4 font-mono text-[11px] text-[#64748B] tabular-nums whitespace-nowrap">
                              {formatDateTime(m.createdAt)}
                            </td>
                            <td className="py-3 px-4 font-semibold text-[#0F172A]">{m.ingredientName}</td>
                            <td className="py-3 px-4 whitespace-nowrap">
                              <span className={`inline-flex px-2 py-0.5 rounded-md text-[11px] font-semibold ${meta.bg} ${meta.cls}`}>
                                {meta.label}
                              </span>
                            </td>
                            <td
                              className={`py-3 px-4 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                                m.deltaBaseQty > 0 ? 'text-[#059669]' : 'text-[#E11D48]'
                              }`}
                            >
                              {m.deltaBaseQty > 0 ? `+${m.deltaBaseQty.toLocaleString('vi-VN')}` : m.deltaBaseQty.toLocaleString('vi-VN')} {m.baseUnit}
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                              {m.newStock.toLocaleString('vi-VN')} {m.baseUnit}
                            </td>
                            <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{m.actorName}</td>
                            <td className="py-3 px-4 text-[#64748B]">{m.note}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="md:hidden space-y-2">
                {filteredMovements.slice(0, 80).map((m) => {
                  const meta = MOVEMENT_META[m.type];
                  return (
                    <div key={m.id} className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#0F172A] truncate">{m.ingredientName}</span>
                        <span
                          className={`font-mono text-xs font-bold tabular-nums shrink-0 ${
                            m.deltaBaseQty > 0 ? 'text-[#059669]' : 'text-[#E11D48]'
                          }`}
                        >
                          {m.deltaBaseQty > 0 ? '+' : ''}
                          {m.deltaBaseQty.toLocaleString('vi-VN')} {m.baseUnit}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-[#64748B]">
                        <span className={`px-1.5 py-0.5 rounded font-semibold ${meta.bg} ${meta.cls}`}>{meta.label}</span>
                        <span className="font-mono tabular-nums">
                          Tồn: {m.newStock.toLocaleString('vi-VN')} {m.baseUnit}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#64748B]">{m.note} · {m.actorName} · {formatDateTime(m.createdAt)}</p>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 4: RECIPE COSTING MATRIX */}
      {subTab === 'recipes' && (
        <div className="space-y-3">
          <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="px-5 py-4 border-b border-slate-200">
              <h3 className="text-sm font-bold text-[#0F172A]">Phân tích Giá vốn (COGS) &amp; Lợi nhuận gộp</h3>
              <p className="text-xs text-[#64748B] mt-0.5">
                Mẹo: Bạn cũng có thể định lượng &amp; áp dụng gợi ý tự động ngay trong Popup Thêm/Sửa Món ở mục Thực đơn.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] uppercase tracking-wider text-[#64748B] font-semibold">
                    <th className="py-3 px-4">Tên món</th>
                    <th className="py-3 px-4">Định lượng</th>
                    <th className="py-3 px-4 text-right">Giá bán</th>
                    <th className="py-3 px-4 text-right">Giá vốn</th>
                    <th className="py-3 px-4 text-right">Lãi gộp</th>
                    <th className="py-3 px-4 text-right">% Cost</th>
                    <th className="py-3 px-4 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {snapshot.menuItems.map((item) => {
                    const res = computeRecipeCogs(item, snapshot.ingredients, snapshot.menuItems);
                    const ingMap = new Map(snapshot.ingredients.map((i) => [i.id, i]));
                    const recipeText =
                      item.recipe.length === 0
                        ? item.isCombo
                          ? 'Tính theo món trong Combo'
                          : 'Chưa định lượng'
                        : item.recipe
                            .map((r) => {
                              const ing = ingMap.get(r.ingredientId);
                              return ing ? `${ing.name} (${r.quantity}${ing.baseUnit})` : '';
                            })
                            .filter(Boolean)
                            .join(' · ');
                    const costCls =
                      res.costRatioPercent > 45
                        ? 'bg-[#FFF1F2] text-[#E11D48]'
                        : res.costRatioPercent > 35
                          ? 'bg-[#FFFBEB] text-[#D97706]'
                          : 'bg-[#ECFDF5] text-[#059669]';

                    return (
                      <tr key={item.id} className="hover:bg-slate-50/70">
                        <td className="py-3.5 px-4">
                          <p className="font-semibold text-[#0F172A]">{item.name}</p>
                          <p className="text-[11px] text-[#64748B]">{item.category}</p>
                        </td>
                        <td className="py-3.5 px-4 text-[#64748B] max-w-xs truncate" title={recipeText}>
                          {recipeText}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-[#0F172A] whitespace-nowrap">
                          {formatVnd(item.price)}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {formatVnd(res.cogs)}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums font-bold text-[#059669] whitespace-nowrap">
                          +{formatVnd(res.grossProfit)}
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-mono font-bold tabular-nums ${costCls}`}>
                            {res.costRatioPercent > 45 && <TrendingDown className="w-3 h-3" aria-hidden="true" />}
                            {res.costRatioPercent}%
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          {!item.isCombo && (
                            <button
                              type="button"
                              onClick={() => openRecipeEditor(item)}
                              className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 font-semibold text-[#0F172A] whitespace-nowrap"
                            >
                              Định lượng
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="md:hidden space-y-2.5">
            {snapshot.menuItems.map((item) => {
              const res = computeRecipeCogs(item, snapshot.ingredients, snapshot.menuItems);
              const costCls =
                res.costRatioPercent > 45
                  ? 'bg-[#FFF1F2] text-[#E11D48]'
                  : res.costRatioPercent > 35
                    ? 'bg-[#FFFBEB] text-[#D97706]'
                    : 'bg-[#ECFDF5] text-[#059669]';
              return (
                <div key={item.id} className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#0F172A] truncate">{item.name}</p>
                      <p className="text-[11px] text-[#64748B]">{item.category}</p>
                    </div>
                    <span className={`px-2 py-0.5 rounded-md font-mono text-[11px] font-bold tabular-nums shrink-0 ${costCls}`}>
                      Cost {res.costRatioPercent}%
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-100">
                    <span className="font-mono tabular-nums text-[#64748B]">
                      Bán {formatVnd(item.price)} · Vốn {formatVnd(res.cogs)}
                    </span>
                    {!item.isCombo && (
                      <button
                        type="button"
                        onClick={() => openRecipeEditor(item)}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 text-xs font-semibold text-[#0F172A]"
                      >
                        Định lượng
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* QUICK FNB STARTER KIT MODAL */}
      {starterOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-900/55 overflow-y-auto">
          <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden my-auto flex flex-col max-h-[90vh]">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-[#0F172A]">Thêm nhanh bộ nguyên liệu FnB phổ biến</h3>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Tick chọn nguyên liệu quán bạn đang dùng để tự động tạo kho kèm hệ số quy đổi chuẩn.
                </p>
              </div>
              <button type="button" onClick={() => setStarterOpen(false)} aria-label="Đóng" className="p-1.5 text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
              <span className="font-semibold text-[#0F172A] tabular-nums">
                Đang chọn: {selectedStarterKeys.length} / {POPULAR_FNB_INGREDIENTS.length} nguyên liệu
              </span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() =>
                    setSelectedStarterKeys(
                      POPULAR_FNB_INGREDIENTS.filter(
                        (t) => !existingIngNameSet.has(stripVietnameseAccents(t.name))
                      ).map((t) => t.key)
                    )
                  }
                  className="font-semibold text-[#2563EB] hover:underline"
                >
                  Chọn tất cả chưa có
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedStarterKeys([])}
                  className="font-semibold text-[#64748B] hover:text-[#0F172A]"
                >
                  Bỏ chọn hết
                </button>
              </div>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto flex-1 grid grid-cols-1 sm:grid-cols-2 gap-2">
              {POPULAR_FNB_INGREDIENTS.map((tpl) => {
                const alreadyExists = existingIngNameSet.has(stripVietnameseAccents(tpl.name));
                const checked = selectedStarterKeys.includes(tpl.key);
                const unitCost = tpl.defaultImportPrice / tpl.conversionRate;
                return (
                  <button
                    key={tpl.key}
                    type="button"
                    disabled={alreadyExists}
                    onClick={() =>
                      setSelectedStarterKeys((prev) =>
                        prev.includes(tpl.key) ? prev.filter((k) => k !== tpl.key) : [...prev, tpl.key]
                      )
                    }
                    className={`p-3 rounded-lg border text-left flex items-start gap-2.5 transition-colors ${
                      alreadyExists
                        ? 'border-slate-100 bg-slate-50 opacity-60 cursor-not-allowed'
                        : checked
                          ? 'border-[#2563EB] bg-blue-50/50'
                          : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <span
                      className={`w-4 h-4 mt-0.5 rounded flex items-center justify-center shrink-0 border ${
                        alreadyExists
                          ? 'bg-emerald-100 border-emerald-200 text-[#059669]'
                          : checked
                            ? 'bg-[#2563EB] border-[#2563EB] text-white'
                            : 'border-slate-300 bg-white'
                      }`}
                    >
                      {(checked || alreadyExists) && <Check className="w-3 h-3" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <p className="text-xs font-bold text-[#0F172A] truncate">{tpl.name}</p>
                        {alreadyExists && (
                          <span className="text-[10px] font-semibold text-[#059669] shrink-0">Đã có</span>
                        )}
                      </div>
                      <p className="text-[11px] font-mono text-[#64748B] tabular-nums mt-0.5">
                        {formatVnd(tpl.defaultImportPrice)}/{tpl.purchaseUnit} ({formatUnitCostDisplay(unitCost, tpl.baseUnit)})
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-white flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setStarterOpen(false)}
                className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={busy || selectedStarterKeys.length === 0}
                onClick={handleConfirmStarterImport}
                className="h-10 px-5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold disabled:opacity-50"
              >
                {busy ? 'Đang thêm...' : `Thêm ${selectedStarterKeys.length} nguyên liệu vào kho`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ADD / EDIT INGREDIENT MODAL */}
      {ingModalOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-900/55 overflow-y-auto">
          <form onSubmit={handleSaveIngredient} className="w-full max-w-lg bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4 shadow-xl my-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#0F172A]">
                {editIng ? 'Cập nhật nguyên vật liệu' : 'Thêm nguyên vật liệu mới'}
              </h3>
              <button type="button" onClick={() => setIngModalOpen(false)} aria-label="Đóng" className="p-1 text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Mã NL</label>
                <input
                  type="text"
                  value={ingCode}
                  onChange={(e) => setIngCode(e.target.value)}
                  className="w-full h-10 px-3 text-sm font-mono uppercase border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Tên nguyên liệu</label>
                <input
                  type="text"
                  value={ingName}
                  onChange={(e) => setIngName(e.target.value)}
                  placeholder="VD: Cà phê bột, Sữa đặc..."
                  required
                  className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Đơn vị mua</label>
                <select
                  value={purchaseUnit}
                  onChange={(e) => handlePurchaseUnitChange(e.target.value)}
                  className="w-full h-10 px-2.5 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-[#2563EB]"
                >
                  {PURCHASE_UNIT_PRESETS.map((p) => (
                    <option key={p.unit} value={p.unit}>
                      {p.unit}
                    </option>
                  ))}
                  {!PURCHASE_UNIT_PRESETS.some((p) => p.unit === purchaseUnit) && (
                    <option value={purchaseUnit}>{purchaseUnit}</option>
                  )}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">ĐV định lượng</label>
                <input
                  type="text"
                  value={baseUnit}
                  onChange={(e) => setBaseUnit(e.target.value)}
                  placeholder="g / ml / cái"
                  required
                  className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Hệ số quy đổi</label>
                <input
                  type="number"
                  min="1"
                  value={conversionRate}
                  onChange={(e) => setConversionRate(e.target.value)}
                  required
                  className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Giá nhập cho 1 {purchaseUnit} (VNĐ)
              </label>
              <input
                type="number"
                min="0"
                step="500"
                value={lastImportPrice}
                onChange={(e) => setLastImportPrice(e.target.value)}
                required
                className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
              />
              {/* Auto-calculated Unit Cost Preview */}
              <div className="mt-2 px-3 py-2 rounded-lg bg-blue-50 border border-blue-100 flex items-center justify-between text-xs">
                <span className="text-slate-700">
                  1 {purchaseUnit} = {(Number(conversionRate) || 1).toLocaleString('vi-VN')} {baseUnit}
                </span>
                <span className="font-mono font-bold tabular-nums text-[#2563EB]">
                  Đơn giá dùng: {formatUnitCostDisplay(liveModalUnitCost, baseUnit || 'g')}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Tồn kho hiện tại ({baseUnit})
                </label>
                <input
                  type="number"
                  min="0"
                  value={currentStock}
                  onChange={(e) => setCurrentStock(e.target.value)}
                  required
                  className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Cảnh báo sắp hết ({baseUnit})
                </label>
                <input
                  type="number"
                  min="0"
                  value={minThreshold}
                  onChange={(e) => setMinThreshold(e.target.value)}
                  required
                  className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                />
              </div>
            </div>

            <div className="flex items-center justify-between pt-2">
              {editIng ? (
                <button
                  type="button"
                  onClick={async () => {
                    await dopiBackend.deleteIngredient(snapshot.store.id, editIng.id);
                    setIngModalOpen(false);
                    onNotify('info', `Đã xóa nguyên liệu ${editIng.name}`);
                  }}
                  className="h-10 px-3 rounded-lg text-xs font-semibold text-[#E11D48] hover:bg-[#FFF1F2]"
                >
                  Xóa nguyên liệu
                </button>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIngModalOpen(false)}
                  className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="h-10 px-5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold"
                >
                  {busy ? 'Đang lưu...' : 'Lưu nguyên liệu'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* QUICK IMPORT STOCK MODAL */}
      {importTarget && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-900/55">
          <form onSubmit={handleConfirmImport} className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-[#0F172A]">Nhập kho: {importTarget.name}</h3>
                <p className="text-xs text-[#64748B]">
                  1 {importTarget.purchaseUnit} = {importTarget.conversionRate.toLocaleString('vi-VN')} {importTarget.baseUnit}
                </p>
              </div>
              <button type="button" onClick={() => setImportTarget(null)} aria-label="Đóng" className="p-1 text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Số lượng ({importTarget.purchaseUnit})
                </label>
                <input
                  type="number"
                  min="0.1"
                  step="0.1"
                  value={importQty}
                  onChange={(e) => setImportQty(e.target.value)}
                  required
                  className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Giá nhập / 1 {importTarget.purchaseUnit}
                </label>
                <input
                  type="number"
                  min="0"
                  step="500"
                  value={importPrice}
                  onChange={(e) => setImportPrice(e.target.value)}
                  required
                  className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                />
              </div>
            </div>

            <div className="px-3 py-2 rounded-lg bg-[#ECFDF5] border border-emerald-200 text-xs text-[#059669] font-medium flex justify-between tabular-nums">
              <span>Cộng tồn: +{Math.round((Number(importQty) || 0) * importTarget.conversionRate).toLocaleString('vi-VN')} {importTarget.baseUnit}</span>
              <span>Đơn giá: {formatUnitCostDisplay((Number(importPrice) || 0) / Math.max(1, importTarget.conversionRate), importTarget.baseUnit)}</span>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Ghi chú nhập hàng</label>
              <input
                type="text"
                value={importNote}
                onChange={(e) => setImportNote(e.target.value)}
                placeholder="VD: Nhập chợ đầu mối sáng nay..."
                className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setImportTarget(null)} className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700">
                Hủy
              </button>
              <button type="submit" disabled={busy} className="h-10 px-5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold">
                {busy ? 'Đang nhập...' : 'Xác nhận nhập kho'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* WASTE / STOCKTAKE MODAL */}
      {adjustTarget && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-900/55">
          <form onSubmit={handleConfirmAdjust} className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-[#0F172A]">Xuất hủy / Kiểm kho: {adjustTarget.name}</h3>
                <p className="text-xs text-[#64748B] tabular-nums">
                  Tồn hiện tại: {adjustTarget.currentStock.toLocaleString('vi-VN')} {adjustTarget.baseUnit}
                </p>
              </div>
              <button type="button" onClick={() => setAdjustTarget(null)} aria-label="Đóng" className="p-1 text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg text-xs font-semibold">
              <button
                type="button"
                onClick={() => setAdjustMode('waste')}
                className={`py-2 rounded-md ${adjustMode === 'waste' ? 'bg-white text-[#E11D48] shadow-xs' : 'text-[#64748B]'}`}
              >
                Xuất hủy / Hao hụt
              </button>
              <button
                type="button"
                onClick={() => setAdjustMode('stocktake')}
                className={`py-2 rounded-md ${adjustMode === 'stocktake' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#64748B]'}`}
              >
                Chốt tồn thực tế
              </button>
            </div>

            {adjustMode === 'waste' ? (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Số lượng xuất hủy ({adjustTarget.baseUnit})
                </label>
                <input
                  type="number"
                  min="0.1"
                  step="any"
                  value={adjustWasteQty}
                  onChange={(e) => setAdjustWasteQty(e.target.value)}
                  placeholder="VD: 150"
                  required
                  className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                />
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Tồn kho thực tế đếm được ({adjustTarget.baseUnit})
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={adjustActualStock}
                  onChange={(e) => setAdjustActualStock(e.target.value)}
                  required
                  className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Lý do</label>
              <input
                type="text"
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
                placeholder="VD: Hết hạn, đổ vỡ, kiểm kho cuối ca..."
                required
                className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setAdjustTarget(null)} className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700">
                Hủy
              </button>
              <button type="submit" disabled={busy} className="h-10 px-5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold">
                {busy ? 'Đang lưu...' : 'Xác nhận'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MULTI-LINE PURCHASE ORDER MODAL */}
      {poModalOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-900/55 overflow-y-auto">
          <form onSubmit={handleSubmitPo} className="w-full max-w-2xl bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4 shadow-xl my-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#0F172A]">Lập phiếu nhập hàng nhiều mặt hàng</h3>
              <button type="button" onClick={() => setPoModalOpen(false)} aria-label="Đóng" className="p-1 text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nhà cung cấp</label>
                <select
                  value={poSupplierId}
                  onChange={(e) => setPoSupplierId(e.target.value)}
                  className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="">Nhà cung cấp lẻ</option>
                  {snapshot.suppliers.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Hình thức thanh toán</label>
                <select
                  value={poPaymentMethod}
                  onChange={(e) => setPoPaymentMethod(e.target.value as typeof poPaymentMethod)}
                  className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="cash">Tiền mặt</option>
                  <option value="transfer">Chuyển khoản</option>
                  <option value="debt">Công nợ NCC</option>
                </select>
              </div>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
              <p className="text-xs font-semibold text-[#0F172A]">Thêm dòng nguyên liệu vào phiếu</p>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <select
                  value={poLineIngId}
                  onChange={(e) => handleSelectPoIngredient(e.target.value)}
                  className="sm:col-span-5 h-9 px-2.5 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  {snapshot.ingredients.map((i) => (
                    <option key={i.id} value={i.id}>{i.name} ({i.purchaseUnit})</option>
                  ))}
                </select>
                <input
                  type="number"
                  min="0.1"
                  step="0.1"
                  value={poLineQty}
                  onChange={(e) => setPoLineQty(e.target.value)}
                  placeholder="SL"
                  className="sm:col-span-2 h-9 px-2.5 text-xs font-mono border border-slate-200 rounded-lg bg-white"
                />
                <input
                  type="number"
                  min="0"
                  step="500"
                  value={poLinePrice}
                  onChange={(e) => setPoLinePrice(e.target.value)}
                  placeholder="Đơn giá"
                  className="sm:col-span-3 h-9 px-2.5 text-xs font-mono border border-slate-200 rounded-lg bg-white"
                />
                <button
                  type="button"
                  onClick={handleAddPoLine}
                  className="sm:col-span-2 h-9 rounded-lg bg-[#0F172A] text-white text-xs font-semibold"
                >
                  + Thêm
                </button>
              </div>
            </div>

            {poLines.length > 0 && (
              <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-44 overflow-y-auto">
                {poLines.map((l) => (
                  <div key={l.ingredientId} className="px-3 py-2 flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#0F172A]">
                      {l.ingredientName} · {l.quantityPurchaseUnit} {l.purchaseUnit} × {formatVnd(l.unitPrice)}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold tabular-nums">{formatVnd(l.lineTotal)}</span>
                      <button
                        type="button"
                        onClick={() => setPoLines((prev) => prev.filter((x) => x.ingredientId !== l.ingredientId))}
                        className="text-slate-400 hover:text-[#E11D48]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Chiết khấu (VNĐ)</label>
                <input type="number" min="0" value={poDiscount} onChange={(e) => setPoDiscount(e.target.value)} className="w-full h-9 px-3 text-xs font-mono border border-slate-200 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Phí vận chuyển (VNĐ)</label>
                <input type="number" min="0" value={poShipping} onChange={(e) => setPoShipping(e.target.value)} className="w-full h-9 px-3 text-xs font-mono border border-slate-200 rounded-lg" />
              </div>
            </div>

            {poPaymentMethod === 'cash' && openShift && (
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input type="checkbox" checked={poDeductShift} onChange={(e) => setPoDeductShift(e.target.checked)} className="rounded" />
                <span>Tự động tạo phiếu chi trừ tiền mặt từ ca đang mở</span>
              </label>
            )}

            <div className="flex items-center justify-between pt-2 border-t border-slate-200">
              <div>
                <p className="text-[11px] text-[#64748B]">Tổng tiền phiếu nhập</p>
                <p className="text-lg font-bold font-mono tabular-nums text-[#0F172A]">{formatVnd(poTotals.totalAmount)}</p>
              </div>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => setPoModalOpen(false)} className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700">
                  Hủy
                </button>
                <button type="submit" disabled={busy || poLines.length === 0} className="h-10 px-5 rounded-lg bg-[#0F172A] text-white text-xs font-semibold disabled:opacity-50">
                  {busy ? 'Đang lưu...' : 'Lưu phiếu nhập'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* PO DETAIL MODAL */}
      {poDetailTarget && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-900/55">
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-[#0F172A]">Chi tiết phiếu nhập {poDetailTarget.code}</h3>
                <p className="text-xs text-[#64748B]">{poDetailTarget.supplierName} · {formatDateTime(poDetailTarget.createdAt)}</p>
              </div>
              <button type="button" onClick={() => setPoDetailTarget(null)} className="p-1 text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
              {poDetailTarget.items.map((l) => (
                <div key={l.ingredientId} className="px-3 py-2 flex justify-between text-xs">
                  <span>{l.ingredientName} ({l.quantityPurchaseUnit} {l.purchaseUnit})</span>
                  <span className="font-mono font-bold tabular-nums">{formatVnd(l.lineTotal)}</span>
                </div>
              ))}
            </div>
            <div className="flex justify-between text-sm font-bold pt-2 border-t border-slate-200">
              <span>Tổng thanh toán ({PO_PAYMENT_LABELS[poDetailTarget.paymentMethod]})</span>
              <span className="font-mono tabular-nums">{formatVnd(poDetailTarget.totalAmount)}</span>
            </div>
          </div>
        </div>
      )}

      {/* SUPPLIER MODAL */}
      {supplierModalOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-900/55">
          <form onSubmit={handleSaveSupplier} className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#0F172A]">{editSup ? 'Sửa nhà cung cấp' : 'Thêm nhà cung cấp'}</h3>
              <button type="button" onClick={() => setSupplierModalOpen(false)} className="p-1 text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-3">
              <input type="text" value={supName} onChange={(e) => setSupName(e.target.value)} placeholder="Tên nhà cung cấp *" required className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg" />
              <input type="tel" value={supPhone} onChange={(e) => setSupPhone(e.target.value)} placeholder="Số điện thoại" className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg" />
              <input type="text" value={supAddress} onChange={(e) => setSupAddress(e.target.value)} placeholder="Địa chỉ" className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg" />
              <input type="text" value={supNote} onChange={(e) => setSupNote(e.target.value)} placeholder="Ghi chú giao hàng / công nợ" className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setSupplierModalOpen(false)} className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold">Hủy</button>
              <button type="submit" disabled={busy} className="h-10 px-5 rounded-lg bg-[#0F172A] text-white text-xs font-semibold">Lưu NCC</button>
            </div>
          </form>
        </div>
      )}

      {/* RECIPE EDITOR MODAL */}
      {recipeTarget && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-900/55">
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-[#0F172A]">Định lượng: {recipeTarget.name}</h3>
                <p className="text-xs text-[#64748B]">Giá bán: {formatVnd(recipeTarget.price)}</p>
              </div>
              <button type="button" onClick={() => setRecipeTarget(null)} className="p-1 text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex items-center gap-2">
              <select
                value={newLineIngId}
                onChange={(e) => setNewLineIngId(e.target.value)}
                className="flex-1 h-10 px-3 text-xs border border-slate-200 rounded-lg bg-white"
              >
                {snapshot.ingredients.map((i) => (
                  <option key={i.id} value={i.id}>{i.name} ({i.baseUnit})</option>
                ))}
              </select>
              <input
                type="number"
                min="0.1"
                step="any"
                value={newLineQty}
                onChange={(e) => setNewLineQty(e.target.value)}
                placeholder="Định lượng"
                className="w-24 h-10 px-3 text-xs font-mono border border-slate-200 rounded-lg"
              />
              <button type="button" onClick={addRecipeLine} className="h-10 px-3.5 rounded-lg bg-[#0F172A] text-white text-xs font-semibold">
                + Thêm
              </button>
            </div>

            <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg max-h-56 overflow-y-auto">
              {draftRecipe.length === 0 ? (
                <p className="p-6 text-center text-xs text-[#64748B]">Chưa có nguyên liệu nào.</p>
              ) : (
                draftRecipe.map((line) => {
                  const ing = snapshot.ingredients.find((i) => i.id === line.ingredientId);
                  if (!ing) return null;
                  const lineCost = Math.round(computeIngredientUnitCost(ing) * line.quantity);
                  return (
                    <div key={line.ingredientId} className="px-3.5 py-2.5 flex items-center justify-between text-xs">
                      <div>
                        <p className="font-semibold text-[#0F172A]">{ing.name}</p>
                        <p className="text-[11px] font-mono text-[#64748B] tabular-nums">
                          {line.quantity} {ing.baseUnit} · {formatVnd(lineCost)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setDraftRecipe((prev) => prev.filter((x) => x.ingredientId !== line.ingredientId))}
                        className="p-1 text-slate-400 hover:text-[#E11D48]"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRecipeTarget(null)} className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold">Hủy</button>
              <button type="button" disabled={busy} onClick={handleSaveRecipe} className="h-10 px-5 rounded-lg bg-[#0F172A] text-white text-xs font-semibold">
                Lưu định lượng
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
