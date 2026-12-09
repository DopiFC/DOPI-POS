import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Coffee,
  Minus,
  Plus,
  Search,
  Send,
  ShoppingBag,
  Sparkles,
  Trash2,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { ICE_LEVELS, SIZE_SURCHARGES, SUGAR_LEVELS } from '../config/firebaseConfig';
import { dopiBackend } from '../services/backend';
import type {
  GuestStoreMenuData,
  MenuItem,
  QrOrderItemInput,
  SelectedTopping,
  ToppingOption,
} from '../types/pos';
import { computeItemUnitPrice, formatVnd } from '../utils/posMath';

interface GuestMenuViewProps {
  storeIdentifier: string;
  tableId: string;
}

const COOLDOWN_SECONDS = 10;

export function GuestMenuView({ storeIdentifier, tableId }: GuestMenuViewProps) {
  const [data, setData] = useState<GuestStoreMenuData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [selectedCategory, setSelectedCategory] = useState('Tất cả');
  const [searchQuery, setSearchQuery] = useState('');

  // Customizer bottom-sheet state
  const [customizingItem, setCustomizingItem] = useState<MenuItem | null>(null);
  const [optSize, setOptSize] = useState<'S' | 'M' | 'L'>('M');
  const [optSugar, setOptSugar] = useState<string>('100%');
  const [optIce, setOptIce] = useState<string>('Bình thường');
  const [optToppings, setOptToppings] = useState<SelectedTopping[]>([]);
  const [optQty, setOptQty] = useState(1);
  const [optNote, setOptNote] = useState('');

  // Cart & Submission state
  const [cart, setCart] = useState<QrOrderItemInput[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [guestNote, setGuestNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [submittedNotice, setSubmittedNotice] = useState<{
    itemCount: number;
    estimatedTotal: number;
    sentAt: number;
  } | null>(null);
  const [cooldownLeft, setCooldownLeft] = useState(0);

  const cooldownStorageKey = `dopi_guest_qr_cooldown_${storeIdentifier}_${tableId}`;

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError('');
    dopiBackend
      .loadGuestStoreMenu(storeIdentifier, tableId)
      .then((res) => {
        if (!active) return;
        setData(res);
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(
          err instanceof Error
            ? err.message
            : 'Không thể tải thực đơn bàn. Vui lòng báo nhân viên hỗ trợ.'
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [storeIdentifier, tableId]);

  // Restore & tick 10s anti-double-submit cooldown
  useEffect(() => {
    const computeRemaining = () => {
      try {
        const raw = Number(localStorage.getItem(cooldownStorageKey) || '0');
        if (!raw) return 0;
        const diffSec = Math.ceil((raw - Date.now()) / 1000);
        return diffSec > 0 ? diffSec : 0;
      } catch {
        return 0;
      }
    };
    setCooldownLeft(computeRemaining());
    const id = setInterval(() => {
      const rem = computeRemaining();
      setCooldownLeft(rem);
    }, 500);
    return () => clearInterval(id);
  }, [cooldownStorageKey]);

  const categories = useMemo(() => {
    if (!data) return ['Tất cả'];
    const cats = Array.from(new Set(data.menuItems.map((m) => m.category || 'Khác')));
    const hasPinned = data.menuItems.some((m) => m.isPinned && m.available);
    return hasPinned ? ['Tất cả', '⭐ Bán chạy', ...cats] : ['Tất cả', ...cats];
  }, [data]);

  const filteredItems = useMemo(() => {
    if (!data) return [];
    const q = searchQuery.trim().toLowerCase();
    return data.menuItems
      .filter((m) => {
        if (selectedCategory === '⭐ Bán chạy') {
          if (!m.isPinned) return false;
        } else if (selectedCategory !== 'Tất cả') {
          if ((m.category || 'Khác') !== selectedCategory) return false;
        }
        if (q && !m.name.toLowerCase().includes(q) && !(m.description || '').toLowerCase().includes(q)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        // Món còn hàng lên trước, món ghim ưu tiên trước
        if (a.available !== b.available) return a.available ? -1 : 1;
        if (Boolean(a.isPinned) !== Boolean(b.isPinned)) return a.isPinned ? -1 : 1;
        return a.name.localeCompare(b.name, 'vi');
      });
  }, [data, selectedCategory, searchQuery]);

  const availableToppings: ToppingOption[] = useMemo(() => {
    return (data?.toppings || []).filter((t) => t.available !== false);
  }, [data]);

  const totalCartUnits = useMemo(
    () => cart.reduce((s, it) => s + it.quantity, 0),
    [cart]
  );
  const totalCartAmount = useMemo(
    () => cart.reduce((s, it) => s + it.lineTotal, 0),
    [cart]
  );

  function openCustomizer(item: MenuItem) {
    if (!item.available) return;
    setCustomizingItem(item);
    setOptSize('M');
    setOptSugar('100%');
    setOptIce('Bình thường');
    setOptToppings([]);
    setOptQty(1);
    setOptNote('');
  }

  function toggleTopping(tp: ToppingOption) {
    setOptToppings((prev) => {
      const exists = prev.some((p) => p.id === tp.id);
      if (exists) return prev.filter((p) => p.id !== tp.id);
      return [...prev, { id: tp.id, name: tp.name, price: tp.price }];
    });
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

    setCart((prev) => {
      // Gộp dòng nếu giống y hệt món + size + đường + đá + topping + ghi chú
      const sig = (x: QrOrderItemInput) =>
        `${x.menuItemId}|${x.size}|${x.sugar}|${x.ice}|${x.toppings.map((t) => t.id).sort().join(',')}|${x.note}`;
      const targetSig = sig(nextEntry);
      const idx = prev.findIndex((p) => sig(p) === targetSig);
      if (idx >= 0) {
        const clone = prev.slice();
        const updatedQty = clone[idx].quantity + nextEntry.quantity;
        clone[idx] = {
          ...clone[idx],
          quantity: updatedQty,
          lineTotal: clone[idx].unitPrice * updatedQty,
        };
        return clone;
      }
      return [...prev, nextEntry];
    });
    setCustomizingItem(null);
    setSubmittedNotice(null);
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
  }

  async function handleSubmitOrder() {
    if (!data || cart.length === 0 || submitting || cooldownLeft > 0) return;
    setSubmitError('');
    setSubmitting(true);
    try {
      const created = await dopiBackend.submitGuestQrOrder({
        storeId: data.storeId,
        tableId: data.tableId,
        tableName: data.tableName,
        guestNote: guestNote.trim() || undefined,
        items: cart,
      });

      const unlockAt = Date.now() + COOLDOWN_SECONDS * 1000;
      try {
        localStorage.setItem(cooldownStorageKey, String(unlockAt));
      } catch {
        // ignore storage quota errors
      }
      setCooldownLeft(COOLDOWN_SECONDS);
      setSubmittedNotice({
        itemCount: created.items.reduce((s, i) => s + i.quantity, 0),
        estimatedTotal: created.estimatedTotal,
        sentAt: created.createdAt,
      });
      setCart([]);
      setGuestNote('');
      setCartOpen(false);
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Không thể gửi gọi món. Vui lòng thử lại.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-6 text-center shadow-xs">
          <div className="mx-auto h-10 w-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center mb-3 animate-pulse">
            <Coffee className="w-5 h-5" />
          </div>
          <p className="text-sm font-semibold text-slate-800">Đang mở thực đơn tại bàn...</p>
          <p className="text-xs text-slate-500 mt-1">Vui lòng đợi trong giây lát</p>
        </div>
      </div>
    );
  }

  if (loadError || !data) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl bg-white border border-rose-200 p-6 text-center shadow-xs">
          <div className="mx-auto h-11 w-11 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center mb-3">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h1 className="text-base font-bold text-slate-900">Không thể mở Menu QR</h1>
          <p className="text-sm text-slate-600 mt-1.5">
            {loadError || 'Liên kết mã QR không hợp lệ.'}
          </p>
          <p className="text-xs text-slate-400 mt-3">
            Quý khách vui lòng báo trực tiếp nhân viên phục vụ để được hỗ trợ ngay.
          </p>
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
    <div className="min-h-screen bg-[#F8FAFC] pb-28 text-slate-900">
      {/* Top Sticky Store & Table Header */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200 shadow-2xs">
        <div className="max-w-3xl mx-auto px-3.5 sm:px-5 pt-3 pb-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="h-8 w-8 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
                  <Coffee className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <h1 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                    {data.storeName}
                  </h1>
                  {data.storeAddress && (
                    <p className="text-[11px] text-slate-500 truncate">{data.storeAddress}</p>
                  )}
                </div>
              </div>
            </div>
            <span className="shrink-0 inline-flex items-center gap-1 rounded-full bg-blue-50 border border-blue-200 px-3 py-1 text-xs font-bold text-blue-700">
              {data.tableName}
            </span>
          </div>

          {/* Search */}
          <div className="mt-2.5 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm món bạn thích..."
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

          {/* Horizontal Category Pills */}
          <div className="mt-2.5 flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
            {categories.map((cat) => {
              const active = selectedCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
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
        {/* Submitted Confirmation Banner */}
        {submittedNotice && (
          <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-3.5 flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-emerald-900">
                Đã gửi {submittedNotice.itemCount} món ({formatVnd(submittedNotice.estimatedTotal)}) tới quầy!
              </p>
              <p className="text-xs text-emerald-700 mt-0.5">
                Nhân viên sẽ xác nhận vào {data.tableName} trong giây lát. Bạn có thể gọi thêm món bất cứ lúc nào.
              </p>
              {cooldownLeft > 0 && (
                <p className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-white/80 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 tabular-nums">
                  <Clock className="w-3 h-3" />
                  Chống gửi trùng: có thể gửi yêu cầu tiếp theo sau {cooldownLeft}s
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setSubmittedNotice(null)}
              className="text-emerald-500 hover:text-emerald-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Menu List / Grid */}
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
                      ? 'bg-white border-slate-200 hover:border-blue-300 active:scale-[0.99] shadow-2xs'
                      : 'bg-slate-100 border-slate-200 opacity-50 grayscale cursor-not-allowed pointer-events-none'
                  }`}
                >
                  {/* Thumbnail or clean category accent tile */}
                  {item.imageUrl ? (
                    <img
                      src={item.imageUrl}
                      alt={item.name}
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
                        {item.name}
                      </p>
                      {inCartQty > 0 && item.available && (
                        <span className="shrink-0 rounded-full bg-blue-600 text-white text-[11px] font-bold px-2 py-0.5 tabular-nums">
                          x{inCartQty}
                        </span>
                      )}
                    </div>
                    {item.description && (
                      <p className="text-xs text-slate-500 line-clamp-1 mt-0.5">
                        {item.description}
                      </p>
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
      {totalCartUnits > 0 && (
        <div className="fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200 px-3.5 py-3 shadow-[0_-8px_24px_rgba(15,23,42,0.08)]">
          <div className="max-w-3xl mx-auto">
            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="w-full rounded-2xl bg-blue-600 hover:bg-blue-700 text-white px-4 py-3 flex items-center justify-between shadow-md active:scale-[0.99] transition-transform"
            >
              <span className="inline-flex items-center gap-2 font-semibold text-sm">
                <span className="h-6 min-w-6 px-1.5 rounded-full bg-white/20 text-xs font-bold flex items-center justify-center tabular-nums">
                  {totalCartUnits}
                </span>
                <span>Xem món đã chọn</span>
              </span>
              <span className="text-sm font-bold tabular-nums">
                {formatVnd(totalCartAmount)}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Bottom Sheet: Customize Item */}
      {customizingItem && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-end sm:items-center justify-center sm:p-4">
          <div className="w-full sm:max-w-md max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white p-4 sm:p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
              <div>
                <div className="flex items-center gap-1.5">
                  <h3 className="text-base font-bold text-slate-900">{customizingItem.name}</h3>
                  {customizingItem.isPinned && (
                    <Sparkles className="w-4 h-4 text-amber-500 shrink-0" />
                  )}
                </div>
                <p className="text-sm font-bold text-blue-600 tabular-nums mt-0.5">
                  Giá gốc: {formatVnd(customizingItem.price)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCustomizingItem(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-3.5 space-y-4">
              {customizingItem.isDrink && (
                <>
                  {/* Size */}
                  <div>
                    <p className="text-xs font-semibold text-slate-600 mb-2">Chọn Size</p>
                    <div className="grid grid-cols-3 gap-2">
                      {(['S', 'M', 'L'] as const).map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => setOptSize(sz)}
                          className={`rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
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

                  {/* Sugar */}
                  <div>
                    <p className="text-xs font-semibold text-slate-600 mb-2">Lượng đường</p>
                    <div className="flex flex-wrap gap-1.5">
                      {SUGAR_LEVELS.map((sg) => (
                        <button
                          key={sg}
                          type="button"
                          onClick={() => setOptSugar(sg)}
                          className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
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

                  {/* Ice */}
                  <div>
                    <p className="text-xs font-semibold text-slate-600 mb-2">Lượng đá</p>
                    <div className="flex flex-wrap gap-1.5">
                      {ICE_LEVELS.map((ic) => (
                        <button
                          key={ic}
                          type="button"
                          onClick={() => setOptIce(ic)}
                          className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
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

                  {/* Toppings */}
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
                              className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs text-left transition-colors ${
                                checked
                                  ? 'border-blue-600 bg-blue-50 text-blue-800 font-semibold'
                                  : 'border-slate-200 bg-white text-slate-700'
                              }`}
                            >
                              <span className="leading-snug">{tp.name}</span>
                              <span className="tabular-nums shrink-0 font-semibold">+{formatVnd(tp.price)}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* Note */}
              <div>
                <p className="text-xs font-semibold text-slate-600 mb-1.5">Ghi chú món (tùy chọn)</p>
                <input
                  type="text"
                  value={optNote}
                  onChange={(e) => setOptNote(e.target.value)}
                  placeholder="VD: Ít ngọt, mang ra sau..."
                  maxLength={120}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                />
              </div>

              {/* Quantity & Add CTA */}
              <div className="flex items-center gap-3 pt-2">
                <div className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-50">
                  <button
                    type="button"
                    onClick={() => setOptQty((q) => Math.max(1, q - 1))}
                    className="p-2.5 text-slate-700 hover:bg-slate-200 rounded-l-xl"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <span className="w-9 text-center text-sm font-bold tabular-nums">{optQty}</span>
                  <button
                    type="button"
                    onClick={() => setOptQty((q) => Math.min(30, q + 1))}
                    className="p-2.5 text-slate-700 hover:bg-slate-200 rounded-r-xl"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleAddToCart}
                  className="flex-1 rounded-xl bg-blue-600 hover:bg-blue-700 text-white py-3 px-4 text-sm font-bold tabular-nums shadow-sm"
                >
                  Thêm · {formatVnd(previewUnitPrice * optQty)}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Sheet: Review Cart & Submit Request */}
      {cartOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-end sm:items-center justify-center sm:p-4">
          <div className="w-full sm:max-w-md max-h-[90vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white shadow-2xl">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShoppingBag className="w-5 h-5 text-blue-600" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Món đang chọn · {data.tableName}
                  </h3>
                  <p className="text-xs text-slate-500">Kiểm tra lại trước khi gửi tới quầy</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCartOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-3 space-y-2.5">
              {cart.map((item, idx) => (
                <div
                  key={`${item.menuItemId}-${idx}`}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900">{item.menuItemName}</p>
                      {item.isDrink && (
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Size {item.size} · Đường {item.sugar} · {item.ice}
                          {item.toppings.length > 0 &&
                            ` · +${item.toppings.map((t) => t.name).join(', ')}`}
                        </p>
                      )}
                      {item.note && (
                        <p className="text-[11px] text-amber-700 mt-0.5">Ghi chú: {item.note}</p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => updateCartQty(idx, -item.quantity)}
                      className="text-slate-400 hover:text-rose-600 p-1"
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
                        className="px-2 py-1 text-slate-700 hover:bg-slate-100"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="px-2.5 text-xs font-bold tabular-nums">{item.quantity}</span>
                      <button
                        type="button"
                        onClick={() => updateCartQty(idx, 1)}
                        className="px-2 py-1 text-slate-700 hover:bg-slate-100"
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

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Lời nhắn cho quầy (tùy chọn)
                </label>
                <input
                  type="text"
                  value={guestNote}
                  onChange={(e) => setGuestNote(e.target.value)}
                  placeholder="VD: Cho xin thêm ống hút / khăn giấy..."
                  maxLength={140}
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
              <div className="flex items-center justify-between text-sm">
                <span className="text-slate-600 font-medium">Tạm tính ({totalCartUnits} món)</span>
                <span className="text-base font-extrabold text-slate-900 tabular-nums">
                  {formatVnd(totalCartAmount)}
                </span>
              </div>

              <button
                type="button"
                disabled={submitting || cooldownLeft > 0 || cart.length === 0}
                onClick={handleSubmitOrder}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 disabled:text-slate-600 text-white py-3.5 px-4 text-sm font-bold shadow-sm transition-colors"
              >
                {cooldownLeft > 0 ? (
                  <>
                    <Clock className="w-4 h-4" />
                    Vui lòng đợi {cooldownLeft}s để tránh gửi trùng
                  </>
                ) : submitting ? (
                  'Đang gửi yêu cầu tới quầy...'
                ) : (
                  <>
                    <Send className="w-4 h-4" />
                    Gửi yêu cầu gọi món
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
