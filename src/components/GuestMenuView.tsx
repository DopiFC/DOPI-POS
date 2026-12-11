import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Clock,
  Coffee,
  History,
  MapPin,
  Minus,
  PauseCircle,
  Phone,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShoppingBag,
  Sparkles,
  Store,
  Tag,
  Trash2,
  Truck,
  UtensilsCrossed,
  Wallet,
  X,
} from 'lucide-react';
import { ICE_LEVELS, SIZE_SURCHARGES, SUGAR_LEVELS } from '../config/firebaseConfig';
import { dopiBackend } from '../services/backend';
import type {
  PublicMenuItemSnapshot,
  PublicMenuSnapshot,
  PublicOrderFulfillment,
  PublicOrderPaymentMethod,
  QrOrderItemInput,
  SelectedTopping,
} from '../types/pos';
import { computeItemUnitPrice, formatVnd, resolveDeliverySettings } from '../utils/posMath';
import {
  computeDeliveryPricing,
  generatePublicOrderId,
  isValidVietnamPhone,
} from '../utils/posFeatureMath';
import {
  getPublicOrderCooldownRemaining,
  loadActiveTrackedOrder,
  loadCustomerLocalPrefs,
  loadRecentCustomerOrders,
  REMOTE_ORDER_COOLDOWN_SECONDS,
  saveActiveTrackedOrder,
  saveCustomerLocalPrefs,
  saveRecentCustomerOrder,
  setPublicOrderCooldown,
  type RecentCustomerOrderRecord,
} from '../utils/publicMenuCache';
import {
  buildTelegramOrderNotificationPayload,
  notifyTelegramNewOrder,
} from '../utils/telegramNotify';

interface GuestMenuViewProps {
  storeIdentifier: string;
  mode: 'table' | 'delivery';
  tableId?: string;
}

export function GuestMenuView({ storeIdentifier, mode, tableId }: GuestMenuViewProps) {
  const [snapshot, setSnapshot] = useState<PublicMenuSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');

  const [selectedCategory, setSelectedCategory] = useState('Tất cả');
  const [searchQuery, setSearchQuery] = useState('');

  // Customizer bottom-sheet state
  const [customizingItem, setCustomizingItem] = useState<PublicMenuItemSnapshot | null>(null);
  const [optSize, setOptSize] = useState<'S' | 'M' | 'L'>('M');
  const [optSugar, setOptSugar] = useState<string>('100%');
  const [optIce, setOptIce] = useState<string>('Bình thường');
  const [optToppings, setOptToppings] = useState<SelectedTopping[]>([]);
  const [optQty, setOptQty] = useState(1);
  const [optNote, setOptNote] = useState('');

  // Cart & Delivery/Table Checkout state
  const [cart, setCart] = useState<QrOrderItemInput[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [pendingOrderId, setPendingOrderId] = useState<string>(() => generatePublicOrderId());

  const [fulfillment, setFulfillment] = useState<PublicOrderFulfillment>(
    mode === 'table' ? 'table' : 'delivery'
  );
  const initialPrefs = useMemo(() => loadCustomerLocalPrefs(), []);
  const [customerName, setCustomerName] = useState(initialPrefs.name);
  const [customerPhone, setCustomerPhone] = useState(initialPrefs.phone);
  const [customerAddress, setCustomerAddress] = useState(initialPrefs.address);
  const [orderNote, setOrderNote] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PublicOrderPaymentMethod>('cod');
  const [voucherInput, setVoucherInput] = useState('');
  const [appliedVoucherCode, setAppliedVoucherCode] = useState('');
  const [voucherFeedback, setVoucherFeedback] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [infoNotice, setInfoNotice] = useState('');
  const [cooldownLeft, setCooldownLeft] = useState(0);

  const [recentOrders, setRecentOrders] = useState<RecentCustomerOrderRecord[]>([]);
  const [showRecentDrawer, setShowRecentDrawer] = useState(false);
  const [activeTracked, setActiveTracked] = useState(() => loadActiveTrackedOrder(storeIdentifier));

  const cooldownScope = `${storeIdentifier}_${mode === 'table' ? tableId || 'table' : 'delivery'}`;

  useEffect(() => {
    setFulfillment(mode === 'table' ? 'table' : 'delivery');
  }, [mode]);

  async function fetchMenu(forceRefresh = false) {
    if (forceRefresh) setRefreshing(true);
    else setLoading(true);
    setLoadError('');
    try {
      let data = await dopiBackend.loadPublicMenuSnapshot(storeIdentifier, { forceRefresh });
      if (mode === 'table' && tableId && !forceRefresh) {
        const hasTable = (data.tables || []).some((t) => t.id === tableId);
        if (!hasTable) {
          data = await dopiBackend.loadPublicMenuSnapshot(storeIdentifier, { forceRefresh: true });
        }
      }
      if (mode === 'table') {
        const tableExists = (data.tables || []).some((t) => t.id === tableId);
        if (!tableId || !tableExists) {
          throw new Error('Bàn này không còn tồn tại hoặc liên kết QR bàn đã thay đổi.');
        }
      }
      setSnapshot(data);
      setRecentOrders(loadRecentCustomerOrders(data.storeId));
      setActiveTracked(loadActiveTrackedOrder(data.storeCode || data.storeId) || loadActiveTrackedOrder(storeIdentifier));
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Không thể tải thực đơn quán. Vui lòng thử lại sau.'
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    void fetchMenu(false);
  }, [storeIdentifier, mode, tableId]);

  useEffect(() => {
    const syncRemaining = () => setCooldownLeft(getPublicOrderCooldownRemaining(cooldownScope));
    syncRemaining();
    const timer = setInterval(syncRemaining, 1000);
    return () => clearInterval(timer);
  }, [cooldownScope]);

  const currentTable = useMemo(() => {
    if (mode !== 'table' || !tableId || !snapshot) return null;
    return snapshot.tables.find((t) => t.id === tableId) || null;
  }, [mode, tableId, snapshot]);

  const deliverySettings = useMemo(
    () => resolveDeliverySettings(snapshot?.deliverySettings),
    [snapshot?.deliverySettings]
  );

  const onlinePaused = mode === 'delivery' && !deliverySettings.onlineOpen;

  const categories = useMemo(() => {
    if (!snapshot) return ['Tất cả'];
    const cats = Array.from(new Set(snapshot.menuItems.map((m) => m.category || 'Khác')));
    const hasPinned = snapshot.menuItems.some((m) => m.isPinned);
    return hasPinned ? ['Tất cả', '⭐ Bán chạy', ...cats] : ['Tất cả', ...cats];
  }, [snapshot]);

  const filteredItems = useMemo(() => {
    if (!snapshot) return [];
    const q = searchQuery.trim().toLowerCase();
    return snapshot.menuItems
      .filter((item) => {
        if (selectedCategory === '⭐ Bán chạy') {
          if (!item.isPinned) return false;
        } else if (selectedCategory !== 'Tất cả') {
          if ((item.category || 'Khác') !== selectedCategory) return false;
        }
        if (q) {
          return (
            item.name.toLowerCase().includes(q) ||
            (item.description || '').toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => Number(b.available) - Number(a.available) || Number(Boolean(b.isPinned)) - Number(Boolean(a.isPinned)));
  }, [snapshot, selectedCategory, searchQuery]);

  const availableToppings = useMemo(
    () => (snapshot?.toppings || []).filter((t) => t.available !== false),
    [snapshot?.toppings]
  );

  const hasBankTransfer = Boolean(snapshot?.bank?.bankBin && snapshot?.bank?.accountNo?.trim());

  const cartUnits = useMemo(() => cart.reduce((s, c) => s + c.quantity, 0), [cart]);
  const cartSubtotal = useMemo(() => cart.reduce((s, c) => s + c.lineTotal, 0), [cart]);

  const selectedVoucher = useMemo(() => {
    if (!appliedVoucherCode || !snapshot) return null;
    return (
      snapshot.vouchers.find(
        (v) => v.code.toUpperCase() === appliedVoucherCode.trim().toUpperCase()
      ) || null
    );
  }, [appliedVoucherCode, snapshot]);

  const pricing = useMemo(
    () =>
      computeDeliveryPricing({
        subtotal: cartSubtotal,
        fulfillment,
        settings: deliverySettings,
        voucher: selectedVoucher,
      }),
    [cartSubtotal, fulfillment, deliverySettings, selectedVoucher]
  );

  function openCustomizer(item: PublicMenuItemSnapshot) {
    if (!item.available) return;
    setCustomizingItem(item);
    setOptSize('M');
    setOptSugar('100%');
    setOptIce('Bình thường');
    setOptToppings([]);
    setOptQty(1);
    setOptNote('');
  }

  function toggleTopping(tp: { id: string; name: string; price: number }) {
    setOptToppings((prev) => {
      const exists = prev.some((p) => p.id === tp.id);
      if (exists) return prev.filter((p) => p.id !== tp.id);
      return [...prev, { id: tp.id, name: tp.name, price: tp.price }];
    });
  }

  function mergeItemsIntoCart(incoming: QrOrderItemInput[]) {
    setCart((prev) => {
      const clone = prev.slice();
      const sig = (x: QrOrderItemInput) =>
        `${x.menuItemId}|${x.size}|${x.sugar}|${x.ice}|${x.toppings.map((t) => t.id).sort().join(',')}|${x.note}`;
      for (const entry of incoming) {
        const targetSig = sig(entry);
        const idx = clone.findIndex((p) => sig(p) === targetSig);
        if (idx >= 0) {
          const nextQty = clone[idx].quantity + entry.quantity;
          clone[idx] = {
            ...clone[idx],
            quantity: nextQty,
            lineTotal: clone[idx].unitPrice * nextQty,
          };
        } else {
          clone.push(entry);
        }
      }
      return clone;
    });
    setPendingOrderId(generatePublicOrderId());
  }

  function handleAddToCart() {
    if (!customizingItem) return;
    const size = customizingItem.isDrink ? optSize : 'M';
    const sugar = customizingItem.isDrink ? optSugar : 'Không áp dụng';
    const ice = customizingItem.isDrink ? optIce : 'Không áp dụng';
    const toppings = customizingItem.isDrink ? optToppings : [];
    const unitPrice = computeItemUnitPrice(
      customizingItem.price,
      size,
      customizingItem.isDrink,
      toppings
    );
    const nextEntry: QrOrderItemInput = {
      menuItemId: customizingItem.id,
      menuItemName: customizingItem.name,
      category: customizingItem.category,
      unit: customizingItem.unit || (customizingItem.isDrink ? 'Ly' : 'Phần'),
      basePrice: customizingItem.price,
      quantity: optQty,
      size,
      sugar,
      ice,
      toppings,
      note: optNote.trim(),
      isDrink: customizingItem.isDrink,
      unitPrice,
      lineTotal: unitPrice * optQty,
    };

    mergeItemsIntoCart([nextEntry]);
    setCustomizingItem(null);
    setSubmitError('');
  }

  function handleReorderRecent(rec: RecentCustomerOrderRecord) {
    if (!snapshot) return;
    const menuMap = new Map(snapshot.menuItems.map((m) => [m.id, m]));
    const toppingsMap = new Map(availableToppings.map((t) => [t.id, t]));
    const validEntries: QrOrderItemInput[] = [];
    const unavailableNames: string[] = [];

    for (const line of rec.items) {
      const m = menuMap.get(line.menuItemId);
      if (!m || !m.available) {
        unavailableNames.push(line.menuItemName);
        continue;
      }
      const cleanToppings = (line.toppings || [])
        .map((t) => toppingsMap.get(t.id))
        .filter((t): t is NonNullable<typeof t> => Boolean(t))
        .map((t) => ({ id: t.id, name: t.name, price: t.price }));
      const unitPrice = computeItemUnitPrice(m.price, line.size, m.isDrink, cleanToppings);
      validEntries.push({
        menuItemId: m.id,
        menuItemName: m.name,
        category: m.category,
        unit: m.unit || (m.isDrink ? 'Ly' : 'Phần'),
        basePrice: m.price,
        quantity: line.quantity,
        size: line.size,
        sugar: line.sugar,
        ice: line.ice,
        toppings: cleanToppings,
        note: line.note || '',
        isDrink: m.isDrink,
        unitPrice,
        lineTotal: unitPrice * line.quantity,
      });
    }

    if (validEntries.length === 0) {
      setInfoNotice('Các món trong đơn trước hiện đang tạm hết hàng.');
      return;
    }

    mergeItemsIntoCart(validEntries);
    setShowRecentDrawer(false);
    setCartOpen(true);
    setInfoNotice(
      unavailableNames.length > 0
        ? `Đã thêm lại ${validEntries.length} món (bỏ qua món đang hết: ${unavailableNames.join(', ')}).`
        : `Đã thêm lại toàn bộ món từ đơn ${rec.orderId} vào giỏ.`
    );
  }

  function updateCartQty(idx: number, delta: number) {
    setCart((prev) => {
      const next = prev
        .map((item, i) => {
          if (i !== idx) return item;
          const q = item.quantity + delta;
          if (q <= 0) return null;
          return { ...item, quantity: q, lineTotal: item.unitPrice * q };
        })
        .filter((x): x is QrOrderItemInput => x !== null);
      if (next.length === 0) setCartOpen(false);
      return next;
    });
    setPendingOrderId(generatePublicOrderId());
  }

  function handleApplyVoucherCode(codeRaw: string) {
    if (!snapshot) return;
    const clean = codeRaw.trim().toUpperCase();
    if (!clean) {
      setAppliedVoucherCode('');
      setVoucherFeedback('');
      return;
    }
    const found = snapshot.vouchers.find((v) => v.code.toUpperCase() === clean);
    if (!found) {
      setAppliedVoucherCode('');
      setVoucherFeedback(`Mã "${clean}" không tồn tại hoặc đã hết hiệu lực.`);
      return;
    }
    setVoucherInput(found.code);
    setAppliedVoucherCode(found.code);
    const check = computeDeliveryPricing({
      subtotal: cartSubtotal,
      fulfillment,
      settings: deliverySettings,
      voucher: found,
    });
    setVoucherFeedback(
      check.voucherReason || `Đã áp dụng mã ${found.code} (${found.name}).`
    );
  }

  async function handleSubmitOrder() {
    if (!snapshot || cart.length === 0 || submitting || cooldownLeft > 0 || onlinePaused) return;
    setSubmitError('');

    if (fulfillment !== 'table') {
      if (!customerName.trim()) {
        setSubmitError('Vui lòng nhập họ tên người nhận.');
        return;
      }
      if (!isValidVietnamPhone(customerPhone)) {
        setSubmitError('Số điện thoại không hợp lệ (cần đúng 10 số, VD: 0901234567).');
        return;
      }
      if (fulfillment === 'delivery' && !customerAddress.trim()) {
        setSubmitError('Vui lòng nhập địa chỉ giao hàng chi tiết.');
        return;
      }
      if (fulfillment === 'delivery' && !pricing.meetsMinOrder) {
        setSubmitError(
          `Đơn giao tận nơi tối thiểu ${formatVnd(deliverySettings.minOrderAmount)} (còn thiếu ${formatVnd(pricing.minOrderShortfall)}).`
        );
        return;
      }
    }

    setSubmitting(true);
    try {
      const created = await dopiBackend.submitPublicOrder({
        orderId: pendingOrderId,
        storeId: snapshot.storeId,
        fulfillment,
        tableId: fulfillment === 'table' ? tableId : undefined,
        tableName: fulfillment === 'table' ? currentTable?.name : undefined,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        customerAddress: fulfillment === 'delivery' ? customerAddress.trim() : undefined,
        orderNote: orderNote.trim() || undefined,
        paymentMethod: fulfillment === 'table' ? 'cod' : paymentMethod,
        voucherCode: selectedVoucher?.code,
        items: cart,
      });

      if (fulfillment !== 'table') {
        saveCustomerLocalPrefs({
          name: customerName.trim(),
          phone: customerPhone.trim(),
          address: customerAddress.trim(),
        });
      }
      saveRecentCustomerOrder(created);
      saveActiveTrackedOrder(created, storeIdentifier);

      try {
        notifyTelegramNewOrder(
          buildTelegramOrderNotificationPayload({
            storeId: snapshot.storeId,
            storeName: snapshot.storeName,
            orderId: created.id,
            mode: fulfillment === 'table' ? 'table' : 'delivery',
            tableName:
              fulfillment === 'table'
                ? currentTable?.name || created.tableName || tableId || ''
                : '',
            customerName: customerName.trim() || 'Khách lẻ',
            customerPhone: customerPhone.trim() || '',
            fulfillment,
            address: customerAddress.trim(),
            paymentMethod: fulfillment === 'table' ? 'cod' : paymentMethod,
            items: created.items,
            note: orderNote.trim(),
            total: created.totalAmount,
            appUrl: `${window.location.origin}${window.location.pathname}`,
          })
        );
      } catch {
        // Ignore notification errors so customer order submission never blocks
      }

      const rem = setPublicOrderCooldown(cooldownScope, REMOTE_ORDER_COOLDOWN_SECONDS);
      setCooldownLeft(rem);
      setCart([]);
      setCartOpen(false);
      setOrderNote('');
      setPendingOrderId(generatePublicOrderId());

      const storeSlug = encodeURIComponent(snapshot.storeCode || snapshot.storeId);
      const ordSlug = encodeURIComponent(created.id);
      window.location.hash = `#track?store=${storeSlug}&order=${ordSlug}`;
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Không thể gửi đơn hàng. Vui lòng thử lại.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F6F8FB] p-4 sm:p-6">
        <div className="max-w-3xl mx-auto space-y-4">
          <div className="fintech-card p-4 flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl skeleton-shimmer shrink-0" />
            <div className="flex-1 min-w-0 space-y-2">
              <div className="h-4 w-44 rounded-md skeleton-shimmer" />
              <div className="h-3 w-32 rounded-md skeleton-shimmer" />
            </div>
          </div>
          <div className="flex gap-2 overflow-hidden">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-9 w-24 rounded-full skeleton-shimmer shrink-0" />
            ))}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div key={i} className="fintech-card p-3.5 flex items-center gap-3">
                <div className="w-16 h-16 rounded-xl skeleton-shimmer shrink-0" />
                <div className="flex-1 min-w-0 space-y-2">
                  <div className="h-4 w-3/4 rounded-md skeleton-shimmer" />
                  <div className="h-3 w-1/2 rounded-md skeleton-shimmer" />
                  <div className="h-4 w-20 rounded-md skeleton-shimmer" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (loadError || !snapshot) {
    return (
      <div className="min-h-screen bg-[#F6F8FB] flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl bg-white border border-rose-200 p-6 text-center shadow-xs">
          <div className="mx-auto h-11 w-11 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center mb-3">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h1 className="text-base font-bold text-slate-900">Không thể mở Menu đặt món</h1>
          <p className="text-sm text-slate-600 mt-1.5">
            {loadError || 'Liên kết đặt hàng không hợp lệ.'}
          </p>
          <button
            type="button"
            onClick={() => void fetchMenu(true)}
            className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-slate-900 text-white px-4 min-h-[42px] text-xs font-bold cursor-pointer active:scale-[0.98] transition-transform"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Thử tải lại
          </button>
        </div>
      </div>
    );
  }

  const previewUnitPrice = customizingItem
    ? computeItemUnitPrice(
        customizingItem.price,
        customizingItem.isDrink ? optSize : 'M',
        customizingItem.isDrink,
        customizingItem.isDrink ? optToppings : []
      )
    : 0;

  return (
    <div className="min-h-screen bg-[#F6F8FB] pb-32 text-slate-900 overflow-x-hidden">
      {/* Top Sticky Header */}
      <header className="sticky top-0 z-30 bg-white/92 backdrop-blur-md border-b border-[#E5E9F0] shadow-2xs">
        <div className="max-w-3xl mx-auto px-3.5 sm:px-5 pt-3 pb-2.5">
          <div className="flex items-center justify-between gap-2.5">
            <div className="min-w-0 flex items-center gap-2.5">
              {snapshot.logoBase64 ? (
                <img
                  src={snapshot.logoBase64}
                  alt={snapshot.storeName}
                  className="h-9 w-9 rounded-xl object-cover border border-slate-200 shrink-0"
                />
              ) : (
                <span className="h-9 w-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
                  <Store className="w-4.5 h-4.5" />
                </span>
              )}
              <div className="min-w-0">
                <h1 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                  {snapshot.storeName}
                </h1>
                <div className="flex items-center gap-2 text-[11px] text-slate-500">
                  {snapshot.storeAddress && <span className="truncate">{snapshot.storeAddress}</span>}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => void fetchMenu(true)}
                disabled={refreshing}
                title="Làm mới menu"
                className="p-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-blue-600' : ''}`} />
              </button>
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold ${
                  mode === 'table'
                    ? 'bg-blue-50 border-blue-200 text-blue-700'
                    : onlinePaused
                      ? 'bg-amber-50 border-amber-200 text-amber-700'
                      : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                }`}
              >
                {mode === 'table'
                  ? currentTable?.name || 'Tại bàn'
                  : onlinePaused
                    ? 'Tạm ngưng'
                    : deliverySettings.estimatedTimeText}
              </span>
            </div>
          </div>

          {/* Search */}
          <div className="mt-2.5 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm đồ uống, món ăn..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-8 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-blue-500 focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Categories */}
          <div className="mt-2.5 flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
            {categories.map((cat) => {
              const active = selectedCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-blue-600 text-white shadow-2xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-3.5 sm:px-5 pt-3.5 space-y-3">
        {/* Active Tracked Order Resume Bar */}
        {activeTracked && (
          <a
            href={`#track?store=${encodeURIComponent(snapshot.storeCode || snapshot.storeId)}&order=${encodeURIComponent(activeTracked.orderId)}`}
            className="flex items-center justify-between gap-3 rounded-2xl bg-slate-900 text-white px-4 py-3 shadow-sm"
          >
            <div className="min-w-0">
              <p className="text-xs font-bold flex items-center gap-1.5">
                <Truck className="w-4 h-4 text-emerald-400 shrink-0" />
                Bạn có đơn {activeTracked.orderId} đang theo dõi
              </p>
              <p className="text-[11px] text-slate-300 mt-0.5">
                Chạm để xem tiến độ xử lý & shipper theo thời gian thực
              </p>
            </div>
            <span className="shrink-0 rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-bold">
              Theo dõi
            </span>
          </a>
        )}

        {/* Store Paused Warning */}
        {onlinePaused && (
          <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3.5 flex items-start gap-3">
            <PauseCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-bold text-amber-900">Quán đang tạm ngưng nhận đơn Online</p>
              <p className="text-xs text-amber-800 mt-0.5">{deliverySettings.pausedMessage}</p>
            </div>
          </div>
        )}

        {/* Freeship Progress Banner in Delivery Mode */}
        {mode === 'delivery' && !onlinePaused && deliverySettings.freeshipThreshold > 0 && (
          <div className="rounded-2xl bg-white border border-blue-100 p-3.5 shadow-2xs space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-bold text-slate-800 flex items-center gap-1.5">
                <Truck className="w-4 h-4 text-blue-600 shrink-0" />
                {pricing.isFreeshipByThreshold || pricing.isFreeshipByVoucher
                  ? '🎉 Đơn của bạn đã được Miễn phí giao hàng!'
                  : cartSubtotal > 0
                    ? `Mua thêm ${formatVnd(pricing.amountToFreeship)} để được Freeship`
                    : `Miễn phí giao hàng cho đơn từ ${formatVnd(deliverySettings.freeshipThreshold)}`}
              </span>
              <span className="text-[11px] font-semibold text-blue-600 tabular-nums shrink-0">
                Ship {formatVnd(deliverySettings.defaultShippingFee)}
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  pricing.isFreeshipByThreshold || pricing.isFreeshipByVoucher
                    ? 'bg-emerald-500'
                    : 'bg-blue-600'
                }`}
                style={{ width: `${pricing.freeshipProgressPercent}%` }}
              />
            </div>
          </div>
        )}

        {/* Reorder / Recent Orders Strip */}
        {mode === 'delivery' && recentOrders.length > 0 && !onlinePaused && (
          <div className="rounded-2xl bg-white border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-2.5 shadow-2xs">
            <div className="flex items-center gap-2 min-w-0">
              <div className="h-8 w-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                <RotateCcw className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900 truncate">
                  Đơn gần nhất: {recentOrders[0].items.length} món · {formatVnd(recentOrders[0].totalAmount)}
                </p>
                <p className="text-[11px] text-slate-500 truncate">
                  {recentOrders[0].items.map((i) => `${i.quantity}x ${i.menuItemName}`).join(', ')}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {recentOrders.length > 1 && (
                <button
                  type="button"
                  onClick={() => setShowRecentDrawer((v) => !v)}
                  className="px-2.5 py-1.5 rounded-xl border border-slate-200 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer flex items-center gap-1"
                >
                  <History className="w-3.5 h-3.5" />
                  5 đơn gần
                </button>
              )}
              <button
                type="button"
                onClick={() => handleReorderRecent(recentOrders[0])}
                className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
              >
                Đặt lại đơn gần nhất
              </button>
            </div>

            {showRecentDrawer && (
              <div className="w-full pt-2 border-t border-slate-100 space-y-1.5">
                {recentOrders.map((rec) => (
                  <div
                    key={rec.orderId}
                    className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-slate-800 truncate">
                        {rec.orderId} · {formatVnd(rec.totalAmount)}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {rec.items.map((i) => `${i.quantity}x ${i.menuItemName}`).join(', ')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleReorderRecent(rec)}
                      className="shrink-0 px-2.5 py-1 rounded-lg bg-white border border-blue-200 text-blue-700 font-bold text-[11px] hover:bg-blue-50 cursor-pointer"
                    >
                      Chọn lại
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {infoNotice && (
          <div className="rounded-xl bg-blue-50 border border-blue-200 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-blue-800">
            <span className="font-medium">{infoNotice}</span>
            <button type="button" onClick={() => setInfoNotice('')} className="text-blue-500">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Active Vouchers Preview */}
        {mode === 'delivery' && snapshot.vouchers.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto pb-0.5 no-scrollbar">
            {snapshot.vouchers.map((v) => {
              const applied = appliedVoucherCode.toUpperCase() === v.code.toUpperCase();
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => {
                    handleApplyVoucherCode(applied ? '' : v.code);
                    if (cart.length > 0) setCartOpen(true);
                  }}
                  className={`shrink-0 inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs transition cursor-pointer ${
                    applied
                      ? 'bg-emerald-600 border-emerald-600 text-white font-bold'
                      : 'bg-white border-dashed border-amber-300 text-amber-800 hover:bg-amber-50 font-semibold'
                  }`}
                >
                  <Tag className="w-3.5 h-3.5 shrink-0" />
                  <span>{v.code}</span>
                  <span className="opacity-85 text-[11px]">
                    {v.discountType === 'freeship'
                      ? 'Freeship'
                      : v.discountType === 'percent'
                        ? `-${v.discountValue}%`
                        : `-${formatVnd(v.discountValue)}`}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Menu Grid */}
        {filteredItems.length === 0 ? (
          <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center">
            <UtensilsCrossed className="w-8 h-8 text-slate-300 mx-auto mb-2" />
            <p className="text-sm font-semibold text-slate-700">Chưa tìm thấy món phù hợp</p>
            <p className="text-xs text-slate-500 mt-1">Thử chọn danh mục khác hoặc xóa từ khóa tìm kiếm</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {filteredItems.map((item) => {
              const inCartQty = cart
                .filter((c) => c.menuItemId === item.id)
                .reduce((s, c) => s + c.quantity, 0);

              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={!item.available}
                  onClick={() => openCustomizer(item)}
                  className={`text-left w-full rounded-2xl border p-3 flex items-center gap-3 transition-all ${
                    item.available
                      ? 'bg-white border-slate-200 hover:border-blue-300 active:scale-[0.99] shadow-2xs cursor-pointer'
                      : 'bg-slate-100 border-slate-200 opacity-50 grayscale cursor-not-allowed pointer-events-none'
                  }`}
                >
                  {item.imageUrl ? (
                    <img
                      src={item.imageUrl}
                      alt={item.name}
                      loading="lazy"
                      decoding="async"
                      className="w-16 h-16 rounded-xl object-cover shrink-0 border border-slate-100"
                    />
                  ) : (
                    <div
                      className="w-16 h-16 rounded-xl shrink-0 flex items-center justify-center text-white font-bold text-lg"
                      style={{ backgroundColor: item.accentColor || '#2563eb' }}
                    >
                      {item.isDrink ? <Coffee className="w-6 h-6" /> : <UtensilsCrossed className="w-6 h-6" />}
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-bold text-slate-900 line-clamp-2 leading-snug">
                        {item.isPinned ? '⭐ ' : ''}
                        {item.name}
                      </p>
                      {inCartQty > 0 && item.available && (
                        <span className="shrink-0 rounded-full bg-blue-600 text-white text-[11px] font-bold px-2 py-0.5 tabular-nums">
                          x{inCartQty}
                        </span>
                      )}
                    </div>
                    {item.description && (
                      <p className="text-xs text-slate-500 line-clamp-1 mt-0.5">{item.description}</p>
                    )}
                    <div className="mt-1.5 flex items-center justify-between gap-2">
                      <div className="flex items-baseline gap-1.5">
                        <span className="text-sm font-bold text-blue-600 tabular-nums">
                          {formatVnd(item.price)}
                        </span>
                        {item.originalPrice && item.originalPrice > item.price && (
                          <span className="text-[11px] text-slate-400 line-through tabular-nums">
                            {formatVnd(item.originalPrice)}
                          </span>
                        )}
                      </div>
                      {!item.available ? (
                        <span className="rounded-md bg-slate-200 text-slate-700 px-2 py-0.5 text-[11px] font-semibold">
                          Hết hàng
                        </span>
                      ) : (
                        <span className="inline-flex items-center justify-center h-7 w-7 rounded-full bg-blue-50 text-blue-600 border border-blue-200">
                          <Plus className="w-4 h-4" />
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </main>

      {/* Sticky 1-Hand Bottom Cart Bar */}
      {cartUnits > 0 && (
        <div className="fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200 px-3.5 py-3 shadow-[0_-8px_24px_rgba(15,23,42,0.08)]">
          <div className="max-w-3xl mx-auto">
            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="w-full rounded-2xl bg-blue-600 hover:bg-blue-700 text-white px-4 py-3 flex items-center justify-between shadow-md active:scale-[0.99] transition-transform cursor-pointer"
            >
              <span className="inline-flex items-center gap-2 font-semibold text-sm">
                <span className="h-6 min-w-6 px-1.5 rounded-full bg-white/20 text-xs font-bold flex items-center justify-center tabular-nums">
                  {cartUnits}
                </span>
                <span>{mode === 'table' ? 'Xem món đã chọn' : 'Tiếp tục đặt đơn'}</span>
              </span>
              <span className="text-sm sm:text-base font-extrabold tabular-nums">
                {formatVnd(pricing.totalAmount)}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Customizer Bottom Sheet */}
      {customizingItem && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setCustomizingItem(null)}
        >
          <div
            className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl bg-white max-h-[88vh] overflow-y-auto p-4 sm:p-5 pb-safe shadow-2xl animate-sheet-up"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-blue-600 shrink-0" />
                  <h2 className="text-base font-bold text-slate-900 truncate">
                    {customizingItem.name}
                  </h2>
                </div>
                <p className="text-sm font-bold text-blue-600 tabular-nums mt-0.5">
                  Giá gốc: {formatVnd(customizingItem.price)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCustomizingItem(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-3.5 space-y-4">
              {customizingItem.isDrink && (
                <>
                  <div>
                    <p className="text-xs font-semibold text-slate-600 mb-2">Chọn Size</p>
                    <div className="grid grid-cols-3 gap-2">
                      {(['S', 'M', 'L'] as const).map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => setOptSize(sz)}
                          className={`rounded-xl border px-3 py-2 text-xs font-bold transition-colors cursor-pointer ${
                            optSize === sz
                              ? 'border-blue-600 bg-blue-50 text-blue-700'
                              : 'border-slate-200 bg-white text-slate-700'
                          }`}
                        >
                          Size {sz}{' '}
                          {SIZE_SURCHARGES[sz] > 0 ? `(+${SIZE_SURCHARGES[sz] / 1000}k)` : ''}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <p className="text-xs font-semibold text-slate-600 mb-2">Lượng đường</p>
                    <div className="flex flex-wrap gap-1.5">
                      {SUGAR_LEVELS.map((sg) => (
                        <button
                          key={sg}
                          type="button"
                          onClick={() => setOptSugar(sg)}
                          className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                            optSugar === sg
                              ? 'border-blue-600 bg-blue-50 text-blue-700'
                              : 'border-slate-200 bg-white text-slate-600'
                          }`}
                        >
                          {sg}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <p className="text-xs font-semibold text-slate-600 mb-2">Lượng đá</p>
                    <div className="flex flex-wrap gap-1.5">
                      {ICE_LEVELS.map((ic) => (
                        <button
                          key={ic}
                          type="button"
                          onClick={() => setOptIce(ic)}
                          className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                            optIce === ic
                              ? 'border-blue-600 bg-blue-50 text-blue-700'
                              : 'border-slate-200 bg-white text-slate-600'
                          }`}
                        >
                          {ic}
                        </button>
                      ))}
                    </div>
                  </div>

                  {availableToppings.length > 0 && (
                    <div>
                      <p className="text-xs font-semibold text-slate-600 mb-2">Topping thêm</p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {availableToppings.map((tp) => {
                          const checked = optToppings.some((t) => t.id === tp.id);
                          return (
                            <button
                              key={tp.id}
                              type="button"
                              onClick={() => toggleTopping(tp)}
                              className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs text-left transition-colors cursor-pointer ${
                                checked
                                  ? 'border-blue-600 bg-blue-50 text-blue-800 font-semibold'
                                  : 'border-slate-200 bg-white text-slate-700'
                              }`}
                            >
                              <span className="leading-snug">{tp.name}</span>
                              <span className="tabular-nums shrink-0 font-semibold">
                                +{formatVnd(tp.price)}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              )}

              <div>
                <p className="text-xs font-semibold text-slate-600 mb-1.5">Ghi chú món (tùy chọn)</p>
                <input
                  type="text"
                  value={optNote}
                  onChange={(e) => setOptNote(e.target.value)}
                  placeholder="VD: Ít sữa đặc, đựng ly riêng..."
                  maxLength={120}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100">
                <div className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-50">
                  <button
                    type="button"
                    onClick={() => setOptQty((q) => Math.max(1, q - 1))}
                    className="p-2.5 text-slate-700 hover:bg-slate-200 rounded-l-xl cursor-pointer"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <span className="px-3 text-sm font-bold tabular-nums">{optQty}</span>
                  <button
                    type="button"
                    onClick={() => setOptQty((q) => Math.min(20, q + 1))}
                    className="p-2.5 text-slate-700 hover:bg-slate-200 rounded-r-xl cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleAddToCart}
                  className="flex-1 rounded-xl bg-blue-600 hover:bg-blue-700 text-white py-3 px-4 text-sm font-bold flex items-center justify-between shadow-sm cursor-pointer"
                >
                  <span>Thêm vào giỏ</span>
                  <span className="tabular-nums">{formatVnd(previewUnitPrice * optQty)}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Cart & Checkout Drawer / Bottom Sheet */}
      {cartOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setCartOpen(false)}
        >
          <div
            className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl bg-white max-h-[92vh] pb-safe flex flex-col shadow-2xl animate-sheet-up"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <ShoppingBag className="w-4 h-4 text-blue-600" />
                <h2 className="text-sm sm:text-base font-bold text-slate-900">
                  {mode === 'table'
                    ? `Đơn bàn · ${currentTable?.name || 'Tại bàn'}`
                    : 'Xác nhận đặt đơn'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setCartOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3.5">
              {/* Items List */}
              <div className="space-y-2.5">
                {cart.map((item, idx) => (
                  <div
                    key={`${item.menuItemId}-${idx}`}
                    className="rounded-xl border border-slate-200 p-3 bg-slate-50/70"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-900">{item.menuItemName}</p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {item.isDrink
                            ? `Size ${item.size} · Đường ${item.sugar} · Đá ${item.ice}`
                            : item.unit || 'Phần'}
                          {item.toppings.length > 0 &&
                            ` · + ${item.toppings.map((t) => t.name).join(', ')}`}
                        </p>
                        {item.note && (
                          <p className="text-[11px] text-amber-700 mt-0.5">Ghi chú: {item.note}</p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => updateCartQty(idx, -item.quantity)}
                        className="text-slate-400 hover:text-rose-600 p-1 cursor-pointer"
                        aria-label="Xóa món"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="mt-2 flex items-center justify-between">
                      <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white">
                        <button
                          type="button"
                          onClick={() => updateCartQty(idx, -1)}
                          className="px-2 py-1 text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="px-2.5 text-xs font-bold tabular-nums">{item.quantity}</span>
                        <button
                          type="button"
                          onClick={() => updateCartQty(idx, 1)}
                          className="px-2 py-1 text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <span className="text-sm font-bold text-blue-600 tabular-nums">
                        {formatVnd(item.lineTotal)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              {/* Remote Delivery / Pickup Form */}
              {mode === 'delivery' && (
                <div className="space-y-3 pt-1">
                  {/* Fulfillment selector */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Hình thức nhận món
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setFulfillment('delivery')}
                        className={`rounded-xl border px-3 py-2 text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                          fulfillment === 'delivery'
                            ? 'bg-blue-600 border-blue-600 text-white'
                            : 'bg-white border-slate-200 text-slate-700'
                        }`}
                      >
                        <Truck className="w-3.5 h-3.5" />
                        Giao hàng tận nơi
                      </button>
                      <button
                        type="button"
                        onClick={() => setFulfillment('pickup')}
                        className={`rounded-xl border px-3 py-2 text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                          fulfillment === 'pickup'
                            ? 'bg-slate-900 border-slate-900 text-white'
                            : 'bg-white border-slate-200 text-slate-700'
                        }`}
                      >
                        <Store className="w-3.5 h-3.5" />
                        Tự đến lấy tại quán
                      </button>
                    </div>
                  </div>

                  {/* Name & Phone */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Họ tên người nhận *
                      </label>
                      <input
                        type="text"
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="VD: Nguyễn Minh Anh"
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1 flex items-center gap-1">
                        <Phone className="w-3 h-3 text-slate-400" /> Số điện thoại (10 số) *
                      </label>
                      <input
                        type="tel"
                        inputMode="numeric"
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        placeholder="VD: 0901234567"
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  {fulfillment === 'delivery' && (
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1 flex items-center gap-1">
                        <MapPin className="w-3 h-3 text-slate-400" /> Địa chỉ giao hàng chi tiết *
                      </label>
                      <input
                        type="text"
                        value={customerAddress}
                        onChange={(e) => setCustomerAddress(e.target.value)}
                        placeholder="Số nhà, đường, phường/xã, tên tòa nhà..."
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                  )}

                  {/* Voucher Box */}
                  {snapshot.vouchers.length > 0 && (
                    <div className="rounded-xl bg-amber-50/70 border border-amber-200/80 p-3 space-y-2">
                      <label className="block text-[11px] font-bold text-amber-900 flex items-center gap-1">
                        <Tag className="w-3.5 h-3.5" /> Mã giảm giá / Freeship
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={voucherInput}
                          onChange={(e) => setVoucherInput(e.target.value.toUpperCase())}
                          placeholder="Nhập mã (VD: FREESHIP)"
                          className="flex-1 rounded-lg border border-amber-200 bg-white px-2.5 py-1.5 text-xs font-mono uppercase focus:outline-none focus:border-amber-500"
                        />
                        <button
                          type="button"
                          onClick={() => handleApplyVoucherCode(voucherInput)}
                          className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer"
                        >
                          Áp dụng
                        </button>
                      </div>
                      {voucherFeedback && (
                        <p
                          className={`text-[11px] font-medium ${
                            pricing.voucherReason || !selectedVoucher
                              ? 'text-rose-700'
                              : 'text-emerald-700'
                          }`}
                        >
                          {voucherFeedback}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Payment Method */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Phương thức thanh toán
                    </label>
                    <div className={`grid gap-2 ${hasBankTransfer ? 'grid-cols-2' : 'grid-cols-1'}`}>
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('cod')}
                        className={`rounded-xl border px-3 py-2 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                          paymentMethod === 'cod'
                            ? 'bg-blue-50 border-blue-600 text-blue-700'
                            : 'bg-white border-slate-200 text-slate-700'
                        }`}
                      >
                        <Wallet className="w-3.5 h-3.5" />
                        Tiền mặt (COD)
                      </button>
                      {hasBankTransfer && (
                        <button
                          type="button"
                          onClick={() => setPaymentMethod('vietqr')}
                          className={`rounded-xl border px-3 py-2 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                            paymentMethod === 'vietqr'
                              ? 'bg-blue-50 border-blue-600 text-blue-700'
                              : 'bg-white border-slate-200 text-slate-700'
                          }`}
                        >
                          <QrCode className="w-3.5 h-3.5" />
                          Chuyển khoản VietQR
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  {mode === 'table' ? 'Lời nhắn cho quầy (tùy chọn)' : 'Ghi chú món / giao hàng'}
                </label>
                <input
                  type="text"
                  value={orderNote}
                  onChange={(e) => setOrderNote(e.target.value)}
                  placeholder={
                    mode === 'table'
                      ? 'VD: Cho xin thêm ống hút / khăn giấy...'
                      : 'VD: Tới cổng gọi mình xuống lấy, không lấy ống hút...'
                  }
                  maxLength={180}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                />
              </div>

              {submitError && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700">
                  {submitError}
                </div>
              )}
            </div>

            <div className="border-t border-slate-100 p-4 sm:p-5 space-y-2.5 bg-white rounded-b-2xl">
              <div className="space-y-1 text-xs">
                <div className="flex justify-between text-slate-600">
                  <span>Tạm tính ({cartUnits} món)</span>
                  <span className="tabular-nums font-semibold">{formatVnd(pricing.subtotal)}</span>
                </div>
                {mode === 'delivery' && fulfillment === 'delivery' && (
                  <div className="flex justify-between text-slate-600">
                    <span>Phí giao hàng</span>
                    <span className="tabular-nums font-semibold">
                      {pricing.shippingFee > 0 ? formatVnd(pricing.shippingFee) : 'Miễn phí'}
                    </span>
                  </div>
                )}
                {pricing.discountAmount > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Giảm giá Voucher</span>
                    <span className="tabular-nums font-bold">-{formatVnd(pricing.discountAmount)}</span>
                  </div>
                )}
                <div className="flex items-center justify-between text-sm pt-1 border-t border-dashed border-slate-200">
                  <span className="text-slate-800 font-bold">Tổng thanh toán</span>
                  <span className="text-base font-extrabold text-blue-600 tabular-nums">
                    {formatVnd(pricing.totalAmount)}
                  </span>
                </div>
              </div>

              {mode === 'delivery' && fulfillment === 'delivery' && !pricing.meetsMinOrder && (
                <p className="text-[11px] font-semibold text-amber-700 bg-amber-50 rounded-lg px-2.5 py-1.5 border border-amber-200">
                  Cần đặt thêm {formatVnd(pricing.minOrderShortfall)} để đạt đơn giao tối thiểu{' '}
                  {formatVnd(deliverySettings.minOrderAmount)}.
                </p>
              )}

              <button
                type="button"
                disabled={
                  submitting ||
                  cooldownLeft > 0 ||
                  cart.length === 0 ||
                  onlinePaused ||
                  (mode === 'delivery' && fulfillment === 'delivery' && !pricing.meetsMinOrder)
                }
                onClick={handleSubmitOrder}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 disabled:text-slate-600 text-white py-3.5 px-4 text-sm font-bold shadow-sm transition-colors cursor-pointer"
              >
                {onlinePaused ? (
                  'Quán đang tạm ngưng nhận đơn Online'
                ) : cooldownLeft > 0 ? (
                  <>
                    <Clock className="w-4 h-4" />
                    Vui lòng đợi {cooldownLeft}s để tránh gửi trùng
                  </>
                ) : submitting ? (
                  'Đang gửi đơn đến quán...'
                ) : (
                  <>
                    <Send className="w-4 h-4" />
                    {mode === 'table' ? 'Gửi yêu cầu gọi món' : 'Đặt đơn ngay'}
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
