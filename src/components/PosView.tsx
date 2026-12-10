import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowRightLeft,
  Award,
  Banknote,
  BellRing,
  BookOpen,
  Check,
  CheckSquare,
  Clock,
  Coffee,
  CreditCard,
  GitMerge,
  Link2,
  Minus,
  Pencil,
  Plus,
  QrCode,
  Receipt,
  Search,
  ShoppingBag,
  Split,
  Square,
  Star,
  Tag,
  Trash2,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import {
  ICE_LEVELS,
  SALES_CHANNELS,
  SIZE_SURCHARGES,
  SUGAR_LEVELS,
  TABLE_ZONES,
} from '../config/firebaseConfig';
import { dopiBackend } from '../services/backend';
import type {
  AuthSession,
  CustomerGroup,
  DiningTable,
  MenuItem,
  Order,
  OrderItem,
  PaymentMethod,
  Promotion,
  QrOrder,
  SalesChannel,
  SelectedTopping,
  StoreSnapshot,
} from '../types/pos';
import {
  computeItemUnitPrice,
  computeLoyaltyPointsEarned,
  computeMaxRedeemablePoints,
  computeOrderTotals,
  computeRecipeCogs,
  computeToppingCogs,
  computeVietQrUrl,
  evaluateLoyaltyReward,
  evaluatePromotionDiscount,
  formatElapsedMinutes,
  formatTimeShort,
  formatVnd,
  generateNextCode,
  getSalesChannelLabel,
  isItemCancelled,
  normalizePhone,
  resolveChannelCommissions,
  resolveLoyaltyConfig,
  resolveMenuItemPriceForChannel,
  resolveStoreToppings,
  summarizeTableLiveItems,
  type LiveTablePreviewItem,
} from '../utils/posMath';
import { computeChecklistProgress } from '../utils/posFeatureMath';
import { RemoteOrderConfigModal } from './RemoteOrderConfigModal';
import { SplitBillModal } from './SplitBillModal';
import { TableQrModal } from './TableQrModal';
import { ThermalReceiptModal } from './ThermalReceipt';

interface PosViewProps {
  snapshot: StoreSnapshot;
  session: AuthSession;
  licenseLocked: boolean;
  onRequestUpgrade: () => void;
  onNotify: (kind: 'success' | 'info' | 'warning' | 'error' | 'order', title: string, description?: string) => void;
  focusTableId?: string | null;
  onFocusTableHandled?: () => void;
  activeOnlineCount?: number;
  onOpenOnlineTab?: () => void;
}

export function PosView({
  snapshot,
  session,
  licenseLocked,
  onRequestUpgrade,
  onNotify,
  focusTableId,
  onFocusTableHandled,
  activeOnlineCount = 0,
  onOpenOnlineTab,
}: PosViewProps) {
  const [selectedZone, setSelectedZone] = useState<string>('Tất cả');
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [mobilePane, setMobilePane] = useState<'menu' | 'ticket'>('menu');

  useEffect(() => {
    if (!focusTableId) return;
    const exists = snapshot.tables.some((t) => t.id === focusTableId);
    if (exists) {
      setSelectedTableId(focusTableId);
      setMobilePane('ticket');
    }
    onFocusTableHandled?.();
  }, [focusTableId, snapshot.tables, onFocusTableHandled]);
  const [menuCategory, setMenuCategory] = useState<string>('Tất cả');
  const [menuSearch, setMenuSearch] = useState('');
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [draftChannel, setDraftChannel] = useState<SalesChannel>('dine_in');

  // Modals
  const [customizingItem, setCustomizingItem] = useState<MenuItem | null>(null);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [transferMode, setTransferMode] = useState<'transfer' | 'merge' | null>(null);
  const [addTableOpen, setAddTableOpen] = useState(false);
  const [editingTable, setEditingTable] = useState<DiningTable | null>(null);
  const [cancelItemTarget, setCancelItemTarget] = useState<OrderItem | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelOrderOpen, setCancelOrderOpen] = useState(false);
  const [cancelOrderReason, setCancelOrderReason] = useState('');
  const [receiptData, setReceiptData] = useState<{ order: Order; items: OrderItem[]; isProforma?: boolean } | null>(null);

  // Add/Edit Table Form
  const [newTableName, setNewTableName] = useState('');
  const [newTableZone, setNewTableZone] = useState<string>(TABLE_ZONES[0]);
  const [newTableSeats, setNewTableSeats] = useState(4);

  // Customization modal state
  const [optSize, setOptSize] = useState<'S' | 'M' | 'L'>('M');
  const [optSugar, setOptSugar] = useState<string>('100%');
  const [optIce, setOptIce] = useState<string>('Bình thường');
  const [optToppings, setOptToppings] = useState<SelectedTopping[]>([]);
  const [optQty, setOptQty] = useState(1);
  const [optNote, setOptNote] = useState('');

  // Checkout state (Channels + Promos + Mini CRM Loyalty + Debt)
  const [checkoutChannel, setCheckoutChannel] = useState<SalesChannel>('dine_in');
  const [discountType, setDiscountType] = useState<'percent' | 'amount'>('percent');
  const [discountValue, setDiscountValue] = useState<string>('0');
  const [selectedPromo, setSelectedPromo] = useState<Promotion | null>(null);
  const [vatPercent, setVatPercent] = useState<string>('0');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [cashReceived, setCashReceived] = useState<string>('');
  const [mixedCash, setMixedCash] = useState<string>('');
  const [customerPhone, setCustomerPhone] = useState<string>('');
  const [customerName, setCustomerName] = useState<string>('');
  const [customerSearch, setCustomerSearch] = useState<string>('');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | undefined>(undefined);
  const [orderNote, setOrderNote] = useState<string>('');
  const [quickAddCusOpen, setQuickAddCusOpen] = useState(false);
  const [qaName, setQaName] = useState('');
  const [qaPhone, setQaPhone] = useState('');
  const [qaAddress, setQaAddress] = useState('');
  const [qaGroup, setQaGroup] = useState<CustomerGroup>('regular');
  const [pointsToRedeem, setPointsToRedeem] = useState<number>(0);
  const [selectedLoyaltyRewardId, setSelectedLoyaltyRewardId] = useState<string | null>(null);
  const [debtNote, setDebtNote] = useState<string>('');
  const [qrImgError, setQrImgError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [qrModalTable, setQrModalTable] = useState<DiningTable | null>(null);
  const [remoteConfigOpen, setRemoteConfigOpen] = useState(false);
  const [splitBillOpen, setSplitBillOpen] = useState(false);
  const [qrBusyId, setQrBusyId] = useState<string | null>(null);

  useEffect(() => {
    const t = window.setInterval(() => setNowTick(Date.now()), 30000);
    return () => window.clearInterval(t);
  }, []);

  const isOwner = session.role === 'owner' || session.role === 'super_admin';
  const canCheckout = isOwner || session.role === 'cashier';

  type UnifiedQrQueueOrder = QrOrder & { _source: 'qr' | 'public_table' };

  const pendingQrOrders = useMemo<UnifiedQrQueueOrder[]>(() => {
    const legacy = (snapshot.qrOrders || [])
      .filter((q) => q.status === 'pending')
      .map((q) => ({ ...q, _source: 'qr' as const }));
    const fromPublic = (snapshot.remoteOrders || [])
      .filter((o) => o.fulfillment === 'table' && o.status === 'pending' && o.tableId)
      .map((o) => ({
        id: o.id,
        storeId: o.storeId,
        tableId: o.tableId!,
        tableName: o.tableName || 'Bàn khách',
        guestNote: o.orderNote,
        items: (o.items || []).map((line) => ({
          menuItemId: line.menuItemId,
          menuItemName: line.menuItemName,
          category: line.category,
          unit: line.unit,
          basePrice: line.basePrice,
          quantity: line.quantity,
          size: line.size,
          sugar: line.sugar,
          ice: line.ice,
          toppings: line.toppings || [],
          note: line.note || '',
          isDrink: line.isDrink,
          unitPrice: line.unitPrice,
          lineTotal: line.lineTotal,
        })),
        estimatedTotal: o.totalAmount,
        status: 'pending' as const,
        createdAt: o.createdAt,
        _source: 'public_table' as const,
      }));
    return [...legacy, ...fromPublic].sort((a, b) => a.createdAt - b.createdAt);
  }, [snapshot.qrOrders, snapshot.remoteOrders]);

  const pendingQrByTable = useMemo(() => {
    const map = new Map<string, UnifiedQrQueueOrder[]>();
    for (const q of pendingQrOrders) {
      const list = map.get(q.tableId) || [];
      list.push(q);
      map.set(q.tableId, list);
    }
    return map;
  }, [pendingQrOrders]);

  const pinnedMenuItems = useMemo(
    () => snapshot.menuItems.filter((m) => m.isPinned && m.available),
    [snapshot.menuItems]
  );

  const channelCommissions = useMemo(
    () => resolveChannelCommissions(snapshot.store.channelCommissions),
    [snapshot.store.channelCommissions]
  );

  const loyaltyConfig = useMemo(
    () => resolveLoyaltyConfig(snapshot.store.loyaltyConfig),
    [snapshot.store.loyaltyConfig]
  );

  const storeToppings = useMemo(
    () => resolveStoreToppings(snapshot.store.toppings),
    [snapshot.store.toppings]
  );

  const availableStoreToppings = useMemo(
    () => storeToppings.filter((t) => t.available),
    [storeToppings]
  );

  const zones = useMemo(() => {
    const unique = Array.from(
      new Set([
        ...TABLE_ZONES,
        ...snapshot.tables.map((t) => t.zone).filter((z): z is string => Boolean(z && z.trim())),
      ])
    );
    return ['Tất cả', ...unique];
  }, [snapshot.tables]);

  const categories = useMemo(() => {
    const unique = Array.from(
      new Set(
        snapshot.menuItems
          .map((m) => m.category)
          .filter((c): c is string => Boolean(c && c.trim()))
      )
    );
    return ['Tất cả', ...unique];
  }, [snapshot.menuItems]);

  const filteredTables = useMemo(() => {
    return snapshot.tables.filter((t) => selectedZone === 'Tất cả' || t.zone === selectedZone);
  }, [snapshot.tables, selectedZone]);

  const selectedTable = useMemo(
    () => snapshot.tables.find((t) => t.id === selectedTableId) || null,
    [snapshot.tables, selectedTableId]
  );

  const activeOrder = useMemo(() => {
    if (!selectedTable?.activeOrderId) return null;
    return snapshot.orders.find((o) => o.id === selectedTable.activeOrderId) || null;
  }, [snapshot.orders, selectedTable]);

  const activeOrderItems = useMemo(() => {
    if (!activeOrder) return [];
    return snapshot.orderItems.filter((it) => it.orderId === activeOrder.id);
  }, [snapshot.orderItems, activeOrder]);

  useEffect(() => {
    if (!selectedTable) return;
    if (activeOrder?.channel) {
      setDraftChannel(activeOrder.channel);
    } else if (selectedTable.zone === 'Mang về' || selectedTable.name.toLowerCase().includes('mang về')) {
      setDraftChannel('takeaway');
    } else {
      setDraftChannel('dine_in');
    }
  }, [selectedTable?.id, activeOrder?.channel]);

  const tableSummaryMap = useMemo(() => {
    const map = new Map<
      string,
      {
        subtotal: number;
        itemCount: number;
        channel: SalesChannel;
        visibleItems: LiveTablePreviewItem[];
        remainingLineCount: number;
        openedAt: number | null;
      }
    >();
    const orderMap = new Map(snapshot.orders.map((o) => [o.id, o]));
    for (const t of snapshot.tables) {
      if (!t.activeOrderId) continue;
      const items = snapshot.orderItems.filter((it) => it.orderId === t.activeOrderId);
      const preview = summarizeTableLiveItems(items, 3);
      const ord = orderMap.get(t.activeOrderId);
      map.set(t.id, {
        subtotal: preview.subtotal,
        itemCount: preview.totalQty,
        channel: ord?.channel || 'dine_in',
        visibleItems: preview.visibleItems,
        remainingLineCount: preview.remainingLineCount,
        openedAt: t.openedAt || ord?.createdAt || null,
      });
    }
    return map;
  }, [snapshot.tables, snapshot.orderItems, snapshot.orders]);

  const filteredMenu = useMemo(() => {
    const q = menuSearch.trim().toLowerCase();
    return snapshot.menuItems.filter((m) => {
      if (menuCategory !== 'Tất cả' && m.category !== menuCategory) return false;
      if (q && !m.name.toLowerCase().includes(q) && !m.category.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [snapshot.menuItems, menuCategory, menuSearch]);

  // Matched CRM customer by selected ID or normalized phone
  const matchedCustomer = useMemo(() => {
    if (selectedCustomerId) {
      const byId = snapshot.customers.find((c) => c.id === selectedCustomerId);
      if (byId) return byId;
    }
    const clean = normalizePhone(customerPhone);
    if (clean.length < 7) return null;
    return snapshot.customers.find((c) => normalizePhone(c.phone) === clean) || null;
  }, [snapshot.customers, selectedCustomerId, customerPhone]);

  const customerSuggestions = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return [];
    return snapshot.customers
      .filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q) ||
          (c.code || '').toLowerCase().includes(q)
      )
      .slice(0, 5);
  }, [snapshot.customers, customerSearch]);

  useEffect(() => {
    if (matchedCustomer && !customerName.trim()) {
      setCustomerName(matchedCustomer.name);
    }
  }, [matchedCustomer]);

  const activePromotions = useMemo(
    () => snapshot.promotions.filter((p) => p.active),
    [snapshot.promotions]
  );

  // Totals BEFORE points redemption so we can calculate max redeemable points accurately
  const prePointsTotals = useMemo(() => {
    return computeOrderTotals({
      items: activeOrderItems,
      discountType,
      discountValue: Number(discountValue) || 0,
      vatPercent: 0,
      pointsDiscount: 0,
      platformFeePercent: channelCommissions[checkoutChannel] || 0,
    });
  }, [activeOrderItems, discountType, discountValue, channelCommissions, checkoutChannel]);

  const payableBeforePoints = Math.max(0, prePointsTotals.subtotal - prePointsTotals.discountAmount);

  const activeLoyaltyRewards = useMemo(
    () =>
      (loyaltyConfig.rewards || [])
        .filter((r) => r.active)
        .sort((a, b) => a.pointsRequired - b.pointsRequired),
    [loyaltyConfig.rewards]
  );

  const loyaltyRewardEvaluations = useMemo(() => {
    const pts = matchedCustomer?.points || 0;
    return activeLoyaltyRewards.map((rule) => ({
      rule,
      evalRes: evaluateLoyaltyReward(rule, pts, activeOrderItems, payableBeforePoints),
    }));
  }, [activeLoyaltyRewards, matchedCustomer?.points, activeOrderItems, payableBeforePoints]);

  const appliedLoyaltyRewardEntry = useMemo(() => {
    if (!selectedLoyaltyRewardId || !loyaltyConfig.enabled || !matchedCustomer) return null;
    const found = loyaltyRewardEvaluations.find((e) => e.rule.id === selectedLoyaltyRewardId);
    if (!found || !found.evalRes.eligible) return null;
    return found;
  }, [selectedLoyaltyRewardId, loyaltyConfig.enabled, matchedCustomer, loyaltyRewardEvaluations]);

  const maxRedeem = useMemo(() => {
    const available = matchedCustomer?.points || 0;
    return computeMaxRedeemablePoints(available, payableBeforePoints, loyaltyConfig);
  }, [matchedCustomer, payableBeforePoints, loyaltyConfig]);

  const effectivePointsRedeemed = appliedLoyaltyRewardEntry
    ? appliedLoyaltyRewardEntry.evalRes.pointsCost
    : Math.min(Math.max(0, Math.floor(pointsToRedeem)), maxRedeem.maxPoints);
  const pointsDiscountVnd = appliedLoyaltyRewardEntry
    ? appliedLoyaltyRewardEntry.evalRes.discountAmount
    : effectivePointsRedeemed * loyaltyConfig.pointRedeemValue;

  const liveCheckoutTotals = useMemo(() => {
    return computeOrderTotals({
      items: activeOrderItems,
      discountType,
      discountValue: Number(discountValue) || 0,
      pointsDiscount: pointsDiscountVnd,
      vatPercent: Number(vatPercent) || 0,
      platformFeePercent: channelCommissions[checkoutChannel] || 0,
    });
  }, [
    activeOrderItems,
    discountType,
    discountValue,
    pointsDiscountVnd,
    vatPercent,
    channelCommissions,
    checkoutChannel,
  ]);

  const previewPointsEarned = useMemo(() => {
    if (!loyaltyConfig.enabled || normalizePhone(customerPhone).length < 7) return 0;
    return computeLoyaltyPointsEarned(liveCheckoutTotals.totalAmount, loyaltyConfig);
  }, [loyaltyConfig, customerPhone, liveCheckoutTotals.totalAmount]);

  function openCustomizeModal(item: MenuItem) {
    if (licenseLocked) {
      onRequestUpgrade();
      return;
    }
    if (!item.available) {
      onNotify('warning', `${item.name} đang tạm hết hàng`, 'Chủ quán đã tạm khóa món này trên thực đơn.');
      return;
    }
    setCustomizingItem(item);
    setOptSize(item.isDrink ? 'M' : 'S');
    setOptSugar('100%');
    setOptIce('Bình thường');
    setOptToppings([]);
    setOptQty(1);
    setOptNote('');
  }

  function toggleTopping(topping: SelectedTopping) {
    setOptToppings((prev) =>
      prev.some((t) => t.id === topping.id)
        ? prev.filter((t) => t.id !== topping.id)
        : [...prev, topping]
    );
  }

  async function handleChangeOrderChannel(nextCh: SalesChannel) {
    setDraftChannel(nextCh);
    if (activeOrder) {
      try {
        await dopiBackend.updateOrderChannel(
          snapshot.store.id,
          activeOrder.id,
          nextCh,
          channelCommissions[nextCh] || 0
        );
      } catch (err) {
        onNotify('error', 'Không thể đổi kênh bán hàng', err instanceof Error ? err.message : undefined);
      }
    }
  }

  async function handleConfirmAddItem(e: FormEvent) {
    e.preventDefault();
    if (!customizingItem || !selectedTable) return;
    setBusy(true);
    try {
      const activeCh = activeOrder?.channel || draftChannel;
      const baseChannelPrice = resolveMenuItemPriceForChannel(customizingItem, activeCh);
      const unitPrice = computeItemUnitPrice(
        baseChannelPrice,
        optSize,
        customizingItem.isDrink,
        optToppings
      );
      const { cogs: baseCogs } = computeRecipeCogs(
        customizingItem,
        snapshot.ingredients,
        snapshot.menuItems
      );
      const toppingCogs = optToppings.reduce((sum, sel) => {
        const def = storeToppings.find((t) => t.id === sel.id);
        if (!def || !def.recipe || def.recipe.length === 0) return sum;
        return sum + computeToppingCogs(def, snapshot.ingredients).cogs;
      }, 0);
      const unitCogs = baseCogs + toppingCogs;

      await dopiBackend.addOrderItem(snapshot.store.id, {
        tableId: selectedTable.id,
        channel: activeCh,
        menuItem: customizingItem,
        quantity: optQty,
        size: optSize,
        sugar: customizingItem.isDrink ? optSugar : '',
        ice: customizingItem.isDrink ? optIce : '',
        toppings: optToppings,
        note: optNote,
        unitPrice,
        unitCogs,
        actor: session,
      });

      setCustomizingItem(null);
      onNotify(
        'order',
        `Nhân viên ${session.name} vừa gọi ${optQty} ${customizingItem.name} - ${selectedTable.name}`,
        optNote ? `Ghi chú: ${optNote}` : 'Đã đồng bộ tức thì lên Sơ đồ bàn.'
      );
    } catch (err) {
      onNotify('error', 'Không thể gửi Order', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  async function handleQuickAddPinnedItem(item: MenuItem) {
    if (!selectedTable || !item.available || busy) return;
    setBusy(true);
    try {
      const activeCh = activeOrder?.channel || draftChannel;
      const baseChannelPrice = resolveMenuItemPriceForChannel(item, activeCh);
      const unitPrice = computeItemUnitPrice(baseChannelPrice, 'M', item.isDrink, []);
      const { cogs } = computeRecipeCogs(item, snapshot.ingredients, snapshot.menuItems);

      await dopiBackend.addOrderItem(snapshot.store.id, {
        tableId: selectedTable.id,
        channel: activeCh,
        menuItem: item,
        quantity: 1,
        size: 'M',
        sugar: item.isDrink ? '100%' : '',
        ice: item.isDrink ? 'Bình thường' : '',
        toppings: [],
        note: '',
        unitPrice,
        unitCogs: cogs,
        actor: session,
      });

      onNotify(
        'order',
        `Đã thêm nhanh 1x ${item.name} - ${selectedTable.name}`,
        'Đồng bộ tức thì từ dải ⭐ Món bán chạy.'
      );
    } catch (err) {
      onNotify('error', 'Không thể thêm nhanh món', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  async function handleApproveQrOrder(qr: UnifiedQrQueueOrder) {
    if (qrBusyId) return;
    setQrBusyId(qr.id);
    try {
      const res =
        qr._source === 'public_table'
          ? await dopiBackend.approvePublicTableOrder(snapshot.store.id, qr.id, session)
          : await dopiBackend.approveQrOrder(snapshot.store.id, qr.id, session);
      onNotify(
        'success',
        `Đã duyệt ${res.itemCount} món QR vào ${res.tableName}`,
        `Đã gộp vào đơn ${res.order.orderCode} và cập nhật sơ đồ bàn.`
      );
    } catch (err) {
      onNotify(
        'error',
        'Không thể duyệt yêu cầu QR',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setQrBusyId(null);
    }
  }

  async function handleRejectQrOrder(qr: UnifiedQrQueueOrder) {
    if (qrBusyId) return;
    setQrBusyId(qr.id);
    try {
      if (qr._source === 'public_table') {
        await dopiBackend.transitionPublicOrderStatus(snapshot.store.id, qr.id, 'cancelled', session, {
          cancelReason: 'Quầy từ chối yêu cầu tại bàn',
        });
      } else {
        await dopiBackend.rejectQrOrder(snapshot.store.id, qr.id, session);
      }
      onNotify('info', `Đã hủy yêu cầu QR tại ${qr.tableName}`);
    } catch (err) {
      onNotify(
        'error',
        'Không thể hủy yêu cầu QR',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setQrBusyId(null);
    }
  }

  async function handleToggleTableItemPrepared(item: OrderItem) {
    try {
      await dopiBackend.toggleOrderItemPrepared(snapshot.store.id, item.id, !item.prepared);
    } catch (err) {
      onNotify('error', 'Không thể cập nhật trạng thái món', err instanceof Error ? err.message : undefined);
    }
  }

  async function handleCancelItemConfirm(e: FormEvent) {
    e.preventDefault();
    if (!cancelItemTarget) return;
    setBusy(true);
    try {
      await dopiBackend.cancelOrderItem(
        snapshot.store.id,
        cancelItemTarget.id,
        session,
        cancelReason.trim() || 'Khách đổi món'
      );
      setCancelItemTarget(null);
      setCancelReason('');
      onNotify('warning', `Đã hủy món ${cancelItemTarget.menuItemName}`, 'Đã ghi vào Nhật ký chống thất thoát.');
    } catch (err) {
      onNotify('error', 'Không thể hủy món', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  async function handleTransferOrMerge(targetTableId: string) {
    if (!selectedTable || !transferMode) return;
    setBusy(true);
    try {
      if (transferMode === 'transfer') {
        await dopiBackend.transferTable(snapshot.store.id, selectedTable.id, targetTableId, session);
        const dest = snapshot.tables.find((t) => t.id === targetTableId);
        onNotify('success', `Đã chuyển đơn sang ${dest?.name || 'bàn mới'}`);
        setSelectedTableId(targetTableId);
      } else {
        await dopiBackend.mergeTables(snapshot.store.id, selectedTable.id, targetTableId, session);
        const dest = snapshot.tables.find((t) => t.id === targetTableId);
        onNotify('success', `Đã gộp ${selectedTable.name} vào ${dest?.name || ''}`);
        setSelectedTableId(targetTableId);
      }
      setTransferMode(null);
    } catch (err) {
      onNotify('error', 'Thao tác bàn thất bại', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  function openCheckoutForOrder(targetOrder: Order | null, targetItems: OrderItem[], fallbackChannel?: SalesChannel) {
    if (licenseLocked) {
      onRequestUpgrade();
      return;
    }
    if (!targetOrder || targetItems.filter((i) => !isItemCancelled(i)).length === 0) {
      onNotify('warning', 'Bàn chưa có món nào để thanh toán.');
      return;
    }
    setCheckoutChannel(targetOrder.channel || fallbackChannel || 'dine_in');
    setDiscountType('percent');
    setDiscountValue('0');
    setSelectedPromo(null);
    setVatPercent('0');
    setPaymentMethod('cash');
    setCashReceived('');
    setMixedCash('');
    setCustomerPhone(targetOrder.customerPhone || '');
    setCustomerName(targetOrder.customerName || '');
    setCustomerSearch('');
    setSelectedCustomerId(targetOrder.customerId);
    setOrderNote(targetOrder.orderNote || '');
    setQuickAddCusOpen(false);
    setPointsToRedeem(0);
    setSelectedLoyaltyRewardId(null);
    setDebtNote('');
    setQrImgError(false);
    setCheckoutOpen(true);
  }

  function openCheckout() {
    openCheckoutForOrder(activeOrder, activeOrderItems, draftChannel);
  }

  function handleQuickCheckoutFromFloor(table: DiningTable) {
    if (licenseLocked) {
      onRequestUpgrade();
      return;
    }
    const targetOrder = table.activeOrderId
      ? snapshot.orders.find((o) => o.id === table.activeOrderId) || null
      : null;
    const targetItems = targetOrder
      ? snapshot.orderItems.filter((it) => it.orderId === targetOrder.id)
      : [];
    const fallbackCh: SalesChannel =
      table.zone === 'Mang về' || table.name.toLowerCase().includes('mang về') ? 'takeaway' : 'dine_in';

    setSelectedTableId(table.id);
    setMobilePane('menu');
    openCheckoutForOrder(targetOrder, targetItems, fallbackCh);
  }

  async function handleQuickAddCustomer(e: FormEvent) {
    e.preventDefault();
    const cleanPhone = normalizePhone(qaPhone);
    if (!qaName.trim() || cleanPhone.length < 7) {
      onNotify('warning', 'Vui lòng nhập Tên và SĐT hợp lệ (tối thiểu 7 số).');
      return;
    }
    setBusy(true);
    try {
      const nextCode = generateNextCode(
        'KH',
        snapshot.customers.map((c) => c.code),
        3
      );
      await dopiBackend.saveCustomer(snapshot.store.id, {
        id: cleanPhone,
        code: nextCode,
        name: qaName.trim(),
        phone: cleanPhone,
        group: qaGroup,
        address: qaAddress.trim() || undefined,
        points: 0,
        totalSpent: 0,
        visitCount: 0,
        lastVisitAt: Date.now(),
        createdAt: Date.now(),
      });
      setSelectedCustomerId(cleanPhone);
      setCustomerName(qaName.trim());
      setCustomerPhone(cleanPhone);
      setCustomerSearch('');
      setQuickAddCusOpen(false);
      setQaName('');
      setQaPhone('');
      setQaAddress('');
      onNotify('success', `Đã thêm nhanh khách ${qaName.trim()} (${nextCode})`, 'Khách hàng đã được chọn cho hóa đơn này.');
    } catch (err) {
      onNotify('error', 'Không thể thêm khách hàng', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  function handleSelectPromotion(promo: Promotion) {
    if (selectedPromo?.id === promo.id) {
      setSelectedPromo(null);
      setDiscountType('percent');
      setDiscountValue('0');
      return;
    }
    const evalRes = evaluatePromotionDiscount(promo, prePointsTotals.subtotal);
    if (!evalRes.eligible) {
      onNotify('warning', `Chưa áp dụng được ${promo.code}`, evalRes.reason);
      return;
    }
    if (promo.discountType === 'freeship') {
      onNotify('info', `Mã ${promo.code} là Voucher Freeship`, 'Mã miễn phí giao hàng áp dụng tự động trên Link Đặt Hàng Từ Xa của khách.');
      return;
    }
    setSelectedPromo(promo);
    setDiscountType(promo.discountType === 'percent' ? 'percent' : 'amount');
    setDiscountValue(String(promo.discountValue));
    onNotify('success', `Đã áp dụng mã ${promo.code}`, `${promo.name} (-${formatVnd(evalRes.discountAmount)})`);
  }

  async function handleCompletePayment() {
    if (!activeOrder || !selectedTable) return;
    const total = liveCheckoutTotals.totalAmount;

    let cashPaid = 0;
    let transferPaid = 0;
    let changeGiven = 0;

    if (paymentMethod === 'cash') {
      const received = cashReceived === '' ? total : Number(cashReceived) || 0;
      if (received < total) {
        onNotify('error', 'Tiền khách đưa chưa đủ', `Cần thanh toán tối thiểu ${formatVnd(total)}.`);
        return;
      }
      cashPaid = received;
      changeGiven = received - total;
    } else if (paymentMethod === 'transfer') {
      transferPaid = total;
    } else if (paymentMethod === 'mixed') {
      const mCash = Math.max(0, Number(mixedCash) || 0);
      if (mCash <= 0 || mCash >= total) {
        onNotify('error', 'Số tiền chia thanh toán chưa hợp lệ', 'Tiền mặt cần lớn hơn 0 và nhỏ hơn tổng hóa đơn.');
        return;
      }
      cashPaid = mCash;
      transferPaid = total - mCash;
    } else if (paymentMethod === 'debt') {
      if (!customerName.trim() || !customerPhone.trim()) {
        onNotify('warning', 'Vui lòng nhập đầy đủ Tên khách và Số điện thoại để Ghi nợ.');
        return;
      }
    }

    setBusy(true);
    try {
      const snapshotItems = [...activeOrderItems];
      const paidOrder = await dopiBackend.checkoutOrder(snapshot.store.id, {
        orderId: activeOrder.id,
        tableId: selectedTable.id,
        channel: checkoutChannel,
        platformFeePercent: channelCommissions[checkoutChannel] || 0,
        discountType,
        discountValue: Number(discountValue) || 0,
        promotionCode: selectedPromo?.code,
        promotionName: selectedPromo?.name,
        vatPercent: Number(vatPercent) || 0,
        paymentMethod,
        cashPaid,
        transferPaid,
        changeGiven,
        customerId: matchedCustomer?.id || selectedCustomerId,
        customerPhone: customerPhone.trim() || undefined,
        customerName: customerName.trim() || undefined,
        orderNote: orderNote.trim() || undefined,
        pointsRedeemed: effectivePointsRedeemed,
        pointsDiscount: pointsDiscountVnd,
        loyaltyRewardId: appliedLoyaltyRewardEntry?.rule.id,
        loyaltyRewardName: appliedLoyaltyRewardEntry?.rule.name,
        debtNote: debtNote.trim() || undefined,
        actor: session,
      });

      setCheckoutOpen(false);
      setReceiptData({ order: paidOrder, items: snapshotItems });
      setSelectedTableId(null);
      if (paymentMethod === 'debt') {
        onNotify(
          'warning',
          `Đã ghi nợ ${formatVnd(paidOrder.totalAmount)} cho ${customerName.trim()}`,
          'Phiếu công nợ đã lưu vào mục Sổ Công nợ và tự trừ tồn kho nguyên liệu.'
        );
      } else {
        onNotify(
          'success',
          `Thanh toán thành công · ${formatVnd(paidOrder.totalAmount)}`,
          paidOrder.pointsEarned
            ? `${selectedTable.name} đã trống · Đã cộng +${paidOrder.pointsEarned} điểm tích lũy.`
            : `${selectedTable.name} đã trống · Đã tự động trừ tồn kho nguyên liệu.`
        );
      }
    } catch (err) {
      onNotify('error', 'Thanh toán thất bại', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  function openAddTableModal() {
    setEditingTable(null);
    setNewTableName('');
    setNewTableZone(TABLE_ZONES[0]);
    setNewTableSeats(4);
    setAddTableOpen(true);
  }

  function openEditTableModal(table: DiningTable) {
    setEditingTable(table);
    setNewTableName(table.name);
    setNewTableZone(table.zone);
    setNewTableSeats(table.seats);
    setAddTableOpen(true);
  }

  async function handleAddTable(e: FormEvent) {
    e.preventDefault();
    if (!newTableName.trim()) {
      onNotify('warning', 'Vui lòng nhập tên bàn.');
      return;
    }
    setBusy(true);
    try {
      await dopiBackend.saveTable(snapshot.store.id, {
        id: editingTable?.id || '',
        name: newTableName.trim(),
        zone: newTableZone,
        seats: Math.max(1, Number(newTableSeats) || 4),
      });
      setNewTableName('');
      setEditingTable(null);
      setAddTableOpen(false);
      onNotify(
        'success',
        editingTable ? `Đã cập nhật ${newTableName.trim()}` : `Đã thêm ${newTableName.trim()} vào ${newTableZone}`
      );
    } catch (err) {
      onNotify('error', 'Không thể lưu thông tin bàn', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteTable(table: DiningTable) {
    if (table.status !== 'available' || table.activeOrderId) {
      onNotify('warning', 'Không thể xóa bàn đang phục vụ');
      return;
    }
    setBusy(true);
    try {
      await dopiBackend.deleteTable(snapshot.store.id, table.id);
      onNotify('info', `Đã xóa ${table.name}`);
    } catch (err) {
      onNotify('error', 'Không thể xóa bàn', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  async function handleQuickTakeaway() {
    if (licenseLocked) {
      onRequestUpgrade();
      return;
    }
    const existingAvailable = snapshot.tables.find(
      (t) => (t.zone === 'Mang về' || t.name.toLowerCase().includes('mang về')) && t.status === 'available'
    );
    if (existingAvailable) {
      setSelectedTableId(existingAvailable.id);
      setDraftChannel('takeaway');
      setMobilePane('menu');
      return;
    }
    setBusy(true);
    try {
      const takeawayIndex = snapshot.tables.filter((t) => t.name.toLowerCase().includes('mang về')).length + 1;
      const takeawayName = `Mang về ${takeawayIndex}`;
      await dopiBackend.saveTable(snapshot.store.id, {
        id: '',
        name: takeawayName,
        zone: 'Mang về',
        seats: 1,
      });
      onNotify('info', `Đã tạo ${takeawayName}`, 'Chọn bàn vừa tạo để gọi món mang về.');
    } catch (err) {
      onNotify('error', 'Không thể mở đơn mang về', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  async function handleAdjustItemQty(item: OrderItem, nextQty: number) {
    if (isItemCancelled(item)) return;
    if (nextQty <= 0) {
      setCancelItemTarget(item);
      setCancelReason('Xóa món đã gọi');
      return;
    }
    try {
      await dopiBackend.updateOrderItemQuantity(snapshot.store.id, item.id, nextQty);
    } catch (err) {
      onNotify('error', 'Không thể cập nhật số lượng', err instanceof Error ? err.message : undefined);
    }
  }

  async function handleCancelEntireOrder(e: FormEvent) {
    e.preventDefault();
    if (!activeOrder || !selectedTable) return;
    setBusy(true);
    try {
      await dopiBackend.deleteOrder(
        snapshot.store.id,
        activeOrder.id,
        selectedTable.id,
        session,
        cancelOrderReason.trim() || 'Khách hủy toàn bộ đơn'
      );
      setCancelOrderOpen(false);
      setCancelOrderReason('');
      setSelectedTableId(null);
      onNotify('warning', `Đã hủy toàn bộ hóa đơn ${activeOrder.orderCode}`, 'Đã ghi nhận vào Nhật ký kiểm soát.');
    } catch (err) {
      onNotify('error', 'Không thể hủy hóa đơn', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  function handleOpenProformaReceipt() {
    if (!activeOrder || !selectedTable) return;
    const valid = activeOrderItems.filter((i) => !isItemCancelled(i));
    if (valid.length === 0) {
      onNotify('warning', 'Chưa có món để in tạm tính.');
      return;
    }
    const proformaOrder: Order = {
      ...activeOrder,
      channel: activeOrder.channel || draftChannel,
      subtotal: ticketTotals.subtotal,
      totalAmount: ticketTotals.subtotal,
      totalCogs: ticketTotals.totalCogs,
    };
    setReceiptData({ order: proformaOrder, items: activeOrderItems, isProforma: true });
  }

  const transferAmountForQr =
    paymentMethod === 'transfer'
      ? liveCheckoutTotals.totalAmount
      : Math.max(0, liveCheckoutTotals.totalAmount - (Number(mixedCash) || 0));

  const vietQrUrl = activeOrder
    ? computeVietQrUrl(snapshot.store.bank, transferAmountForQr, activeOrder.orderCode)
    : null;

  // Empty state when store has no tables yet
  if (snapshot.tables.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 sm:p-10 text-center max-w-xl mx-auto mt-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-900 flex items-center justify-center mx-auto">
          <UtensilsCrossed className="w-6 h-6" aria-hidden="true" />
        </div>
        <h2 className="mt-4 text-lg font-bold text-slate-900">Sẵn sàng thiết lập quán của bạn</h2>
        <p className="mt-1.5 text-xs sm:text-sm text-slate-500 max-w-md mx-auto leading-relaxed">
          Bắt đầu bằng cách tạo sơ đồ bàn đầu tiên cho quán, sau đó thêm thực đơn và nguyên liệu trong thanh điều hướng bên trái.
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
          {isOwner && (
            <button
              type="button"
              onClick={() => setAddTableOpen(true)}
              className="h-10 px-5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs sm:text-sm font-semibold flex items-center gap-2 transition-colors"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Thêm bàn đầu tiên</span>
            </button>
          )}
        </div>
        {addTableOpen && (
          <AddTableDialog
            newTableName={newTableName}
            setNewTableName={setNewTableName}
            newTableZone={newTableZone}
            setNewTableZone={setNewTableZone}
            newTableSeats={newTableSeats}
            setNewTableSeats={setNewTableSeats}
            onSubmit={handleAddTable}
            onClose={() => setAddTableOpen(false)}
            busy={busy}
          />
        )}
      </div>
    );
  }

  // FLOOR PLAN VIEW (when no table is selected)
  if (!selectedTable) {
    const servingCount = snapshot.tables.filter((t) => t.status === 'serving').length;
    const waitingPayCount = snapshot.tables.filter((t) => t.status === 'waiting_payment').length;
    const availableCount = snapshot.tables.length - servingCount - waitingPayCount;

    return (
      <div className="space-y-4 min-w-0">
        {/* Mẫu 3 — Quick Switcher [Sơ đồ bàn] vs [Đơn Online & Giao hàng] */}
        {onOpenOnlineTab && (
          <div className="flex items-center gap-1.5 p-1 bg-white border border-[#E5E9F0] rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] w-full sm:w-auto sm:inline-flex">
            <button
              type="button"
              className="flex-1 sm:flex-initial min-h-[38px] px-3.5 rounded-lg bg-[#0F172A] text-white text-xs font-semibold flex items-center justify-center gap-2 whitespace-nowrap shadow-2xs"
            >
              <UtensilsCrossed className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Sơ đồ bàn ({snapshot.tables.length})</span>
            </button>
            <button
              type="button"
              onClick={onOpenOnlineTab}
              className="flex-1 sm:flex-initial min-h-[38px] px-3.5 rounded-lg text-slate-600 hover:bg-slate-50 hover:text-[#0F172A] text-xs font-semibold flex items-center justify-center gap-2 whitespace-nowrap transition-all active:scale-[0.98]"
            >
              <ShoppingBag className="w-3.5 h-3.5 text-[#2563EB] shrink-0" aria-hidden="true" />
              <span>Đơn Online &amp; Giao hàng</span>
              <span className="px-1.5 py-0.5 rounded-full bg-[#EFF6FF] text-[#2563EB] text-[11px] font-mono font-bold tabular-nums">
                {activeOnlineCount}
              </span>
            </button>
          </div>
        )}

        {/* Mẫu 3 — Zone Filter (Row 1) & Live Counters + Quick Actions (Row 2) */}
        <div className="space-y-2.5">
          {/* Row 1: Smooth Horizontal-Scrolling Zone Tabs */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 border border-[#E5E9F0] rounded-xl overflow-x-auto no-scrollbar max-w-full">
            {zones.map((zone) => {
              const isSelected = selectedZone === zone;
              return (
                <button
                  key={zone}
                  type="button"
                  onClick={() => setSelectedZone(zone)}
                  className={`px-3.5 h-8 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 ${
                    isSelected
                      ? 'bg-white text-[#0F172A] shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                      : 'text-slate-600 hover:text-[#0F172A]'
                  }`}
                >
                  {zone}
                </button>
              );
            })}
          </div>

          {/* Row 2: Live Counters Left | Quick Actions Right */}
          <div className="flex items-center justify-between gap-2.5 flex-wrap">
            <div className="flex items-center gap-3 text-xs font-medium text-slate-600 tabular-nums whitespace-nowrap">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-slate-400" aria-hidden="true" />
                <span>Trống</span>
                <strong className="text-[#0F172A] font-bold">{availableCount}</strong>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#2563EB]" aria-hidden="true" />
                <span>Phục vụ</span>
                <strong className="text-[#2563EB] font-bold">{servingCount}</strong>
              </span>
              {waitingPayCount > 0 && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#E11D48]" aria-hidden="true" />
                  <span>Chờ thu</span>
                  <strong className="text-[#E11D48] font-bold">{waitingPayCount}</strong>
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {isOwner && (
                <button
                  type="button"
                  onClick={() => setRemoteConfigOpen(true)}
                  className={`h-9 px-3 rounded-lg border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                    snapshot.store.deliverySettings?.onlineOpen === false
                      ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                      : 'border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100'
                  }`}
                >
                  <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Link Đặt Từ Xa</span>
                  <span className="sm:hidden">Link Đặt</span>
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={handleQuickTakeaway}
                className="h-9 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[#0F172A] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                <ShoppingBag className="w-3.5 h-3.5 text-[#2563EB]" aria-hidden="true" />
                <span>Mang về</span>
              </button>
              {isOwner && (
                <button
                  type="button"
                  onClick={openAddTableModal}
                  className="h-9 px-3 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Thêm bàn</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Hàng đợi Khách quét QR gọi món chờ duyệt */}
        {pendingQrOrders.length > 0 && (
          <div className="rounded-xl border-2 border-amber-300 bg-amber-50/90 p-3.5 space-y-2.5 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-amber-900">
                <BellRing className="w-4 h-4 text-amber-600 animate-bounce shrink-0" />
                <span className="text-xs sm:text-sm font-bold">
                  Có {pendingQrOrders.length} yêu cầu gọi món từ QR để bàn đang chờ duyệt!
                </span>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {pendingQrOrders.map((qr) => {
                const qtySum = qr.items.reduce((s, it) => s + it.quantity, 0);
                const isProcessing = qrBusyId === qr.id;
                return (
                  <div
                    key={qr.id}
                    className="rounded-xl bg-white border border-amber-200 p-3 space-y-2 shadow-2xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 text-xs font-extrabold">
                            {qr.tableName}
                          </span>
                          <span className="text-[11px] text-slate-500 tabular-nums">
                            {formatTimeShort(qr.createdAt)} · {qtySum} món
                          </span>
                        </div>
                        <p className="text-xs text-slate-700 mt-1 line-clamp-2">
                          {qr.items.map((it) => `${it.quantity}x ${it.menuItemName}`).join(', ')}
                        </p>
                        {qr.guestNote && (
                          <p className="text-[11px] text-amber-700 mt-0.5 italic">
                            Ghi chú khách: {qr.guestNote}
                          </p>
                        )}
                      </div>
                      <span className="text-sm font-extrabold font-mono text-[#0F172A] tabular-nums shrink-0">
                        {formatVnd(qr.estimatedTotal)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={isProcessing}
                        onClick={() => handleApproveQrOrder(qr)}
                        className="flex-1 h-8 px-3 rounded-lg bg-[#059669] hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-1"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{isProcessing ? 'Đang duyệt...' : 'Duyệt vào bàn'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={isProcessing}
                        onClick={() => handleRejectQrOrder(qr)}
                        className="h-8 px-3 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 disabled:opacity-50 text-rose-700 text-xs font-semibold inline-flex items-center justify-center gap-1"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Từ chối / Hủy</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Mẫu 3 — Visual Live Cards Grid (1-col spacious on mobile, 2-col tablet, 3-col desktop, 4-col wide) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-3.5 items-start">
          {filteredTables.map((table) => {
            const summary = tableSummaryMap.get(table.id);
            const tablePendingQrs = pendingQrByTable.get(table.id) || [];
            const isServing = table.status === 'serving';
            const isWaiting = table.status === 'waiting_payment';
            const isActiveCard = Boolean(summary && (isServing || isWaiting));

            if (isActiveCard && summary) {
              const accentBg = isWaiting ? 'bg-[#E11D48]' : 'bg-[#2563EB]';
              const borderClass = isWaiting
                ? 'border-[#E11D48] shadow-[0_2px_10px_rgba(225,29,72,0.10)]'
                : tablePendingQrs.length > 0
                  ? 'border-amber-400 shadow-[0_2px_10px_rgba(245,158,11,0.16)]'
                  : 'border-[#2563EB] shadow-[0_2px_10px_rgba(37,99,235,0.10)]';
              const badgeClass = isWaiting
                ? 'bg-[#FFF1F2] text-[#E11D48] border border-rose-200/80'
                : 'bg-blue-50 text-[#2563EB] border border-blue-200/80';

              return (
                <div
                  key={table.id}
                  className={`rounded-xl border bg-white overflow-hidden flex flex-col justify-between transition-all ${borderClass}`}
                >
                  {/* Crisp 3px Top Accent Bar */}
                  <div className={`h-[3px] w-full ${accentBg}`} aria-hidden="true" />

                  <div className="p-3.5 flex-1 flex flex-col gap-3">
                    {/* Card Header: Table Name + Sitting Duration + Right-Aligned Subtotal */}
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTableId(table.id);
                        setMobilePane('menu');
                      }}
                      className="w-full text-left flex items-start justify-between gap-2.5 group"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-[15px] font-bold text-[#0F172A] group-hover:text-[#2563EB] transition-colors truncate">
                            {table.name}
                          </h3>
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold tabular-nums whitespace-nowrap shrink-0 ${badgeClass}`}
                          >
                            <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                            <span>
                              {isWaiting ? 'Chờ thu · ' : ''}
                              {formatElapsedMinutes(summary.openedAt, nowTick)}
                            </span>
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-1 truncate">
                          {table.zone}
                          {summary.channel !== 'dine_in'
                            ? ` · ${getSalesChannelLabel(summary.channel)}`
                            : ` · ${table.seats} ghế`}
                        </p>
                      </div>

                      <div className="text-right shrink-0">
                        <p className="text-[16px] font-extrabold font-mono tabular-nums text-[#0F172A] leading-tight">
                          {formatVnd(summary.subtotal)}
                        </p>
                        <p className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                          {summary.itemCount} món
                        </p>
                      </div>
                    </button>

                    {/* Pending QR Alert inside Table Card */}
                    {tablePendingQrs.length > 0 && (
                      <div className="rounded-lg bg-amber-50 border border-amber-200 p-2 space-y-1.5">
                        <p className="text-[11px] font-bold text-amber-900 flex items-center gap-1">
                          <BellRing className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                          <span>
                            Khách gọi QR ({tablePendingQrs[0].items.reduce((s, x) => s + x.quantity, 0)} món ·{' '}
                            {formatVnd(tablePendingQrs[0].estimatedTotal)})
                          </span>
                        </p>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={qrBusyId === tablePendingQrs[0].id}
                            onClick={() => handleApproveQrOrder(tablePendingQrs[0])}
                            className="flex-1 h-7 rounded-md bg-[#059669] hover:bg-emerald-700 text-white text-[11px] font-bold"
                          >
                            Duyệt vào bàn
                          </button>
                          <button
                            type="button"
                            disabled={qrBusyId === tablePendingQrs[0].id}
                            onClick={() => handleRejectQrOrder(tablePendingQrs[0])}
                            className="h-7 px-2 rounded-md border border-rose-200 bg-white text-rose-700 text-[11px] font-semibold"
                          >
                            Hủy
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Card Body: Live Order Preview (2–3 items at a glance) */}
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTableId(table.id);
                        setMobilePane('ticket');
                      }}
                      className="w-full text-left rounded-lg bg-[#F8FAFC] border border-slate-100 hover:border-slate-200 px-3 py-2.5 space-y-1.5 transition-colors flex-1"
                    >
                      {summary.visibleItems.length === 0 ? (
                        <p className="text-xs text-slate-400 italic">Đang mở bàn, chưa có món...</p>
                      ) : (
                        <>
                          {summary.visibleItems.map((it) => (
                            <div
                              key={it.id}
                              className="flex items-baseline justify-between gap-2 text-xs leading-snug"
                            >
                              <div className="flex items-baseline gap-1.5 min-w-0">
                                <span className="font-mono font-bold text-[#2563EB] tabular-nums shrink-0">
                                  {it.quantity}x
                                </span>
                                <span className="font-medium text-slate-800 truncate">
                                  {it.name}
                                  {it.variant ? (
                                    <span className="text-[11px] text-slate-400 font-normal">
                                      {' '}
                                      ({it.variant})
                                    </span>
                                  ) : null}
                                </span>
                              </div>
                              <span className="font-mono text-[11px] font-semibold text-slate-500 tabular-nums shrink-0">
                                {formatVnd(it.lineTotal)}
                              </span>
                            </div>
                          ))}
                          {summary.remainingLineCount > 0 && (
                            <p className="text-[11px] font-semibold text-[#2563EB] pt-0.5">
                              +{summary.remainingLineCount} món khác...
                            </p>
                          )}
                        </>
                      )}
                    </button>

                    {/* Card Footer: 1-Tap Side-by-Side Actions + QR */}
                    <div className="flex items-center gap-1.5 pt-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedTableId(table.id);
                          setMobilePane('menu');
                        }}
                        className="flex-1 min-h-[42px] sm:h-9 px-2.5 rounded-xl sm:rounded-lg border border-blue-200 bg-blue-50/75 hover:bg-blue-100/80 text-[#2563EB] text-xs font-semibold flex items-center justify-center gap-1 whitespace-nowrap transition-all active:scale-[0.98]"
                      >
                        <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>Gọi thêm</span>
                      </button>

                      {canCheckout ? (
                        <button
                          type="button"
                          onClick={() => handleQuickCheckoutFromFloor(table)}
                          className="flex-1 min-h-[42px] sm:h-9 px-2.5 rounded-xl sm:rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition-all active:scale-[0.98]"
                        >
                          <Receipt className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>Thu tiền</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedTableId(table.id);
                            setMobilePane('ticket');
                          }}
                          className="flex-1 min-h-[42px] sm:h-9 px-2.5 rounded-xl sm:rounded-lg border border-[#E5E9F0] bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition-all active:scale-[0.98]"
                        >
                          <Receipt className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>Xem phiếu</span>
                        </button>
                      )}

                      {isOwner && (
                        <button
                          type="button"
                          onClick={() => setQrModalTable(table)}
                          title={`Mã QR ${table.name}`}
                          aria-label={`Mã QR ${table.name}`}
                          className="min-h-[42px] sm:h-9 px-2.5 rounded-xl sm:rounded-lg border border-blue-200 bg-white hover:bg-blue-50 text-[#2563EB] text-xs font-semibold flex items-center justify-center gap-1 shrink-0 transition-all active:scale-[0.98]"
                        >
                          <QrCode className="w-3.5 h-3.5" aria-hidden="true" />
                          <span className="hidden xl:inline">Mã QR</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            }

            // Empty Table Card (Fintech Minimal 2.0 white hairline card)
            return (
              <div
                key={table.id}
                className={`rounded-xl border bg-white p-3.5 flex flex-col justify-between gap-3.5 transition-all shadow-[0_1px_2px_rgba(15,23,42,0.04)] min-w-0 ${
                  tablePendingQrs.length > 0
                    ? 'border-amber-400 shadow-[0_2px_10px_rgba(245,158,11,0.14)]'
                    : 'border-[#E5E9F0] hover:border-slate-300'
                }`}
              >
                <div className="flex items-start justify-between gap-2 min-w-0">
                  <div className="min-w-0">
                    <h3 className="text-[15px] font-bold text-[#0F172A] truncate">{table.name}</h3>
                    <p className="text-xs text-slate-500 mt-0.5 truncate">
                      {table.zone} · {table.seats} ghế
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {isOwner && (
                      <button
                        type="button"
                        aria-label={`Mã QR ${table.name}`}
                        title={`Mã QR ${table.name}`}
                        onClick={() => setQrModalTable(table)}
                        className="px-2 py-0.5 rounded-md border border-blue-200 bg-blue-50 hover:bg-blue-100 text-[#2563EB] text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                      >
                        <QrCode className="w-3 h-3" aria-hidden="true" />
                        <span>Mã QR</span>
                      </button>
                    )}
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[11px] font-semibold whitespace-nowrap shrink-0">
                      <span className="w-1.5 h-1.5 rounded-full bg-slate-400" aria-hidden="true" />
                      Trống
                    </span>
                  </div>
                </div>

                {tablePendingQrs.length > 0 && (
                  <div className="rounded-lg bg-amber-50 border border-amber-200 p-2 space-y-1.5">
                    <p className="text-[11px] font-bold text-amber-900 flex items-center gap-1">
                      <BellRing className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      <span>
                        Khách quét QR gọi {tablePendingQrs[0].items.reduce((s, x) => s + x.quantity, 0)} món (
                        {formatVnd(tablePendingQrs[0].estimatedTotal)})
                      </span>
                    </p>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={qrBusyId === tablePendingQrs[0].id}
                        onClick={() => handleApproveQrOrder(tablePendingQrs[0])}
                        className="flex-1 h-7 rounded-md bg-[#059669] hover:bg-emerald-700 text-white text-[11px] font-bold"
                      >
                        Duyệt vào bàn
                      </button>
                      <button
                        type="button"
                        disabled={qrBusyId === tablePendingQrs[0].id}
                        onClick={() => handleRejectQrOrder(tablePendingQrs[0])}
                        className="h-7 px-2 rounded-md border border-rose-200 bg-white text-rose-700 text-[11px] font-semibold"
                      >
                        Hủy
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-1.5 pt-2 border-t border-slate-100 min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTableId(table.id);
                      setMobilePane('menu');
                    }}
                    className="flex-1 min-w-0 min-h-[42px] sm:h-9 px-2.5 rounded-xl sm:rounded-lg border border-[#E5E9F0] bg-slate-50 hover:bg-[#0F172A] hover:text-white hover:border-[#0F172A] text-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition-all active:scale-[0.98]"
                  >
                    <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">Mở bàn</span>
                  </button>

                  {isOwner && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        aria-label={`Sửa ${table.name}`}
                        onClick={() => openEditTableModal(table)}
                        className="w-8 h-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-400 hover:text-slate-700 flex items-center justify-center transition-colors"
                      >
                        <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Xóa ${table.name}`}
                        onClick={() => handleDeleteTable(table)}
                        className="w-8 h-9 rounded-lg border border-slate-200 bg-white hover:bg-[#FFF1F2] hover:border-rose-200 text-slate-400 hover:text-[#E11D48] flex items-center justify-center transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {addTableOpen && (
          <AddTableDialog
            isEdit={Boolean(editingTable)}
            newTableName={newTableName}
            setNewTableName={setNewTableName}
            newTableZone={newTableZone}
            setNewTableZone={setNewTableZone}
            newTableSeats={newTableSeats}
            setNewTableSeats={setNewTableSeats}
            onSubmit={handleAddTable}
            onClose={() => {
              setAddTableOpen(false);
              setEditingTable(null);
            }}
            busy={busy}
          />
        )}

        {qrModalTable && (
          <TableQrModal
            store={snapshot.store}
            table={qrModalTable}
            onClose={() => setQrModalTable(null)}
            onNotify={(type, msg) => onNotify(type, msg)}
          />
        )}

        {receiptData && (
          <ThermalReceiptModal
            order={receiptData.order}
            items={receiptData.items}
            store={snapshot.store}
            isProforma={receiptData.isProforma}
            onClose={() => setReceiptData(null)}
          />
        )}

        {remoteConfigOpen && (
          <RemoteOrderConfigModal
            store={snapshot.store}
            onClose={() => setRemoteConfigOpen(false)}
            onNotify={(type, msg) => onNotify(type, msg)}
          />
        )}
      </div>
    );
  }

  // SPLIT POS ORDERING VIEW (when a table is selected)
  const activeValidItems = activeOrderItems.filter((it) => !isItemCancelled(it));
  const currentChannel = activeOrder?.channel || draftChannel;
  const ticketTotals = computeOrderTotals({
    items: activeOrderItems,
    discountType: 'percent',
    discountValue: 0,
    vatPercent: 0,
    platformFeePercent: channelCommissions[currentChannel] || 0,
  });

  const renderTicketBody = (isSheet: boolean) => (
    <>
      <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 space-y-2.5 shrink-0">
        {isSheet && <div className="w-10 h-1 rounded-full bg-slate-300 mx-auto mb-1" aria-hidden="true" />}
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-900 truncate">
              Phiếu Order · {selectedTable.name}
            </h3>
            <p className="text-xs text-slate-500 tabular-nums">
              {ticketTotals.activeItemCount} món đang phục vụ
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {activeOrder && (
              <button
                type="button"
                onClick={() =>
                  dopiBackend.setTableWaitingPayment(
                    snapshot.store.id,
                    selectedTable.id,
                    activeOrder.id,
                    selectedTable.status === 'waiting_payment' ? 'serving' : 'waiting_payment'
                  )
                }
                className={`text-[11px] font-semibold px-2.5 py-1.5 rounded-lg border transition-colors whitespace-nowrap ${
                  selectedTable.status === 'waiting_payment'
                    ? 'border-rose-200 bg-[#FFF1F2] text-[#E11D48]'
                    : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                {selectedTable.status === 'waiting_payment' ? 'Đang chờ thu' : 'Báo chờ thu'}
              </button>
            )}
            {isSheet && (
              <button
                type="button"
                onClick={() => setMobilePane('menu')}
                aria-label="Đóng phiếu order"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Sales Channel Selector */}
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5">
          {SALES_CHANNELS.map((ch) => {
            const isSelected = currentChannel === ch.id;
            const feePct = channelCommissions[ch.id] || 0;
            return (
              <button
                key={ch.id}
                type="button"
                onClick={() => handleChangeOrderChannel(ch.id)}
                className={`px-2.5 py-1.5 rounded-md text-[11px] font-semibold border whitespace-nowrap shrink-0 transition-colors ${
                  isSelected
                    ? 'bg-[#0F172A] text-white border-[#0F172A]'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {ch.label}
                {feePct > 0 ? ` (-${feePct}%)` : ''}
              </button>
            );
          })}
        </div>
      </div>

      {activeValidItems.length >= 2 && (() => {
        const prog = computeChecklistProgress(activeOrderItems);
        return (
          <div className="px-4 sm:px-5 py-2 border-b border-slate-100 bg-slate-50/70 space-y-1 shrink-0">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-bold text-slate-700">Check-list lên món tại bàn</span>
              <span
                className={`font-bold tabular-nums ${
                  prog.doneCount === prog.totalCount ? 'text-emerald-600' : 'text-blue-600'
                }`}
              >
                Đã chuẩn bị {prog.doneCount}/{prog.totalCount} món
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
              <div
                className={`h-full transition-all duration-300 ${
                  prog.doneCount === prog.totalCount ? 'bg-emerald-500' : 'bg-blue-600'
                }`}
                style={{ width: `${prog.percent}%` }}
              />
            </div>
          </div>
        );
      })()}

      <div className={`divide-y divide-slate-100 overflow-y-auto ${isSheet ? 'flex-1 max-h-[52vh]' : 'max-h-[420px]'}`}>
        {activeOrderItems.length === 0 ? (
          <div className="px-6 py-10 text-center">
            <Coffee className="w-7 h-7 text-slate-300 mx-auto" aria-hidden="true" />
            <p className="mt-2 text-sm font-semibold text-slate-700">Chưa có món nào được gọi</p>
            <p className="mt-1 text-xs text-slate-500">
              Chọn món trên thực đơn để gửi Order đồng bộ tức thì lên Sơ đồ bàn.
            </p>
          </div>
        ) : (
          activeOrderItems.map((it) => {
            const cancelled = isItemCancelled(it);
            const prepared = Boolean(it.prepared);
            return (
              <div
                key={it.id}
                className={`px-4 sm:px-5 py-3 flex items-start justify-between gap-3 ${
                  cancelled ? 'bg-slate-50/70 opacity-60' : prepared ? 'bg-emerald-50/35' : ''
                }`}
              >
                <div className="min-w-0 flex-1 flex items-start gap-2.5">
                  {!cancelled && (
                    <button
                      type="button"
                      onClick={() => handleToggleTableItemPrepared(it)}
                      aria-label={`Đánh dấu đã làm ${it.menuItemName}`}
                      className="mt-0.5 text-slate-400 hover:text-emerald-600 shrink-0 cursor-pointer"
                    >
                      {prepared ? (
                        <CheckSquare className="w-4.5 h-4.5 text-emerald-600" />
                      ) : (
                        <Square className="w-4.5 h-4.5 text-slate-300" />
                      )}
                    </button>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-xs font-bold text-[#2563EB] tabular-nums shrink-0">
                        {it.quantity}x
                      </span>
                      <p
                        className={`text-[13px] font-semibold truncate ${
                          cancelled
                            ? 'line-through text-slate-500'
                            : prepared
                              ? 'line-through text-slate-500'
                              : 'text-slate-900'
                        }`}
                      >
                        {it.menuItemName}
                      </p>
                    </div>

                    <div className="mt-1 flex flex-wrap gap-1">
                      {it.size && (
                        <span className="px-1.5 py-0.5 rounded bg-blue-50 border border-blue-100 text-[10px] font-bold text-blue-800">
                          Size {it.size}
                        </span>
                      )}
                      {it.sugar && it.sugar !== 'Không áp dụng' && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-semibold text-slate-700">
                          Đường {it.sugar}
                        </span>
                      )}
                      {it.ice && it.ice !== 'Không áp dụng' && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-semibold text-slate-700">
                          {it.ice}
                        </span>
                      )}
                      {it.toppings.map((t) => (
                        <span
                          key={t.id}
                          className="px-1.5 py-0.5 rounded bg-purple-50 border border-purple-100 text-[10px] font-bold text-purple-800"
                        >
                          +{t.name}
                        </span>
                      ))}
                    </div>

                    {it.note && (
                      <p className="mt-1 inline-block px-1.5 py-0.5 rounded bg-amber-100 border border-amber-200 text-[10px] font-bold text-amber-900">
                        Ghi chú: {it.note}
                      </p>
                    )}

                    <p className="mt-1 text-[11px] text-slate-400">
                      {cancelled && <span className="font-semibold text-[#E11D48] mr-1">Đã hủy ·</span>}
                      <span>{it.orderedByName}</span>
                      <span aria-hidden="true"> · </span>
                      <span className="font-mono tabular-nums">{formatTimeShort(it.orderedAt)}</span>
                    </p>
                  </div>
                </div>

                <div className="text-right shrink-0 flex flex-col items-end gap-1.5">
                  <span className="text-[13px] font-bold font-mono tabular-nums text-slate-900">
                    {formatVnd(it.unitPrice * it.quantity)}
                  </span>
                  {!cancelled && (
                    <div className="inline-flex items-center gap-1">
                      <div className="inline-flex items-center border border-slate-200 rounded-md bg-slate-50">
                        <button
                          type="button"
                          onClick={() => handleAdjustItemQty(it, it.quantity - 1)}
                          aria-label={`Giảm số lượng ${it.menuItemName}`}
                          className="w-7 h-7 flex items-center justify-center text-slate-600 hover:text-slate-900"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="px-1.5 font-mono text-[11px] font-bold text-slate-800 tabular-nums">
                          {it.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleAdjustItemQty(it, it.quantity + 1)}
                          aria-label={`Tăng số lượng ${it.menuItemName}`}
                          className="w-7 h-7 flex items-center justify-center text-slate-600 hover:text-slate-900"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setCancelItemTarget(it);
                          setCancelReason('');
                        }}
                        aria-label={`Hủy món ${it.menuItemName}`}
                        className="p-1.5 rounded-md text-slate-400 hover:text-[#E11D48] hover:bg-rose-50 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Ticket Footer */}
      <div className="p-4 sm:p-5 border-t border-slate-200 bg-slate-50/80 space-y-3 shrink-0 pb-safe">
        <div className="space-y-1">
          <div className="flex items-center justify-between text-xs sm:text-sm">
            <span className="text-slate-600 font-medium">
              Tạm tính ({getSalesChannelLabel(currentChannel)})
            </span>
            <span className="text-lg sm:text-xl font-bold font-mono tabular-nums text-slate-900">
              {formatVnd(ticketTotals.subtotal)}
            </span>
          </div>
          {ticketTotals.platformFeeAmount > 0 && isOwner && (
            <>
              <div className="flex items-center justify-between text-[11px] text-[#D97706]">
                <span>Phí sàn dự kiến ({channelCommissions[currentChannel]}%)</span>
                <span className="font-mono font-semibold tabular-nums">
                  -{formatVnd(ticketTotals.platformFeeAmount)}
                </span>
              </div>
              <div className="flex items-center justify-between text-[11px] text-[#059669]">
                <span>Thực thu quán (sau phí sàn)</span>
                <span className="font-mono font-bold tabular-nums">
                  {formatVnd(Math.max(0, ticketTotals.subtotal - ticketTotals.platformFeeAmount))}
                </span>
              </div>
            </>
          )}
        </div>

        {canCheckout ? (
          <div className="flex flex-wrap gap-2">
            {activeOrder && ticketTotals.activeItemCount >= 2 && (
              <button
                type="button"
                onClick={() => {
                  setMobilePane('menu');
                  setSplitBillOpen(true);
                }}
                className="h-11 px-3 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-[#2563EB] text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <Split className="w-4 h-4" aria-hidden="true" />
                <span>Tách đơn</span>
              </button>
            )}
            <button
              type="button"
              disabled={activeValidItems.length === 0}
              onClick={handleOpenProformaReceipt}
              className="min-h-[42px] sm:h-11 px-3.5 rounded-xl sm:rounded-lg border border-[#E5E9F0] bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-800 text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition-all active:scale-[0.98]"
            >
              <Receipt className="w-4 h-4" aria-hidden="true" />
              <span>Tạm tính</span>
            </button>
            <button
              type="button"
              disabled={activeValidItems.length === 0}
              onClick={() => {
                setMobilePane('menu');
                openCheckout();
              }}
              className="flex-1 min-w-[140px] min-h-[42px] sm:h-11 rounded-xl sm:rounded-lg bg-[#0F172A] hover:bg-slate-800 disabled:bg-slate-300 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
            >
              <Receipt className="w-4 h-4" aria-hidden="true" />
              <span>Thanh toán &amp; Xuất bill</span>
            </button>
          </div>
        ) : (
          <p className="text-xs text-center text-slate-500">
            Order đã đồng bộ tức thì lên Sơ đồ bàn của Chủ quán / Thu ngân.
          </p>
        )}
      </div>
    </>
  );

  return (
    <div className="space-y-4 min-w-0 pb-16 lg:pb-0">
      {/* Contextual Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 bg-white border border-slate-200 rounded-xl px-3.5 sm:px-4 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setSelectedTableId(null)}
            className="h-9 px-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1 shrink-0 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Bàn</span>
          </button>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-slate-900 truncate">
              {selectedTable.name} · {selectedTable.zone}
            </h2>
            <p className="text-[11px] text-slate-500 tabular-nums truncate">
              {activeOrder
                ? `${activeOrder.orderCode} · Mở ${formatTimeShort(activeOrder.createdAt)}`
                : 'Chọn thực đơn để bắt đầu phục vụ'}
            </p>
          </div>
        </div>

        {activeOrder && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full">
            <button
              type="button"
              onClick={() => setTransferMode('transfer')}
              className="h-9 px-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <ArrowRightLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Chuyển</span>
            </button>
            <button
              type="button"
              onClick={() => setTransferMode('merge')}
              className="h-9 px-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <GitMerge className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Gộp</span>
            </button>
            {canCheckout && (
              <button
                type="button"
                onClick={() => {
                  setCancelOrderReason('');
                  setCancelOrderOpen(true);
                }}
                className="h-9 px-2.5 rounded-lg border border-rose-200 bg-[#FFF1F2]/60 hover:bg-[#FFF1F2] text-xs font-semibold text-[#E11D48] flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Hủy đơn</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Selected Table Pending QR Notice */}
      {(pendingQrByTable.get(selectedTable.id) || []).length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="min-w-0">
            <p className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
              <BellRing className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                Khách tại {selectedTable.name} vừa gửi gọi món QR:{' '}
                {(pendingQrByTable.get(selectedTable.id) || [])[0].items
                  .map((it) => `${it.quantity}x ${it.menuItemName}`)
                  .join(', ')}
              </span>
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={qrBusyId === (pendingQrByTable.get(selectedTable.id) || [])[0].id}
              onClick={() =>
                handleApproveQrOrder((pendingQrByTable.get(selectedTable.id) || [])[0])
              }
              className="h-8 px-3 rounded-lg bg-[#059669] hover:bg-emerald-700 text-white text-xs font-bold"
            >
              Duyệt vào bàn
            </button>
            <button
              type="button"
              disabled={qrBusyId === (pendingQrByTable.get(selectedTable.id) || [])[0].id}
              onClick={() =>
                handleRejectQrOrder((pendingQrByTable.get(selectedTable.id) || [])[0])
              }
              className="h-8 px-3 rounded-lg border border-rose-200 bg-white text-rose-700 text-xs font-semibold"
            >
              Từ chối / Hủy
            </button>
          </div>
        </div>
      )}

      {/* Main 2-Column POS Split (Desktop) / Full Menu + Floating Cart Sheet (Mobile) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT: Menu Grid (7 cols desktop, full width mobile) */}
        <div className="lg:col-span-7 space-y-3 min-w-0">
          {/* ⭐ Món bán chạy (1-Tap Quick-Add) */}
          {pinnedMenuItems.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-2.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-900">
                  <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-400 shrink-0" />
                  <span>Món bán chạy (chạm 1 lần thêm ngay)</span>
                </span>
              </div>
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                {pinnedMenuItems.map((pm) => {
                  const pPrice = resolveMenuItemPriceForChannel(pm, currentChannel);
                  return (
                    <button
                      key={pm.id}
                      type="button"
                      disabled={busy}
                      onClick={() => handleQuickAddPinnedItem(pm)}
                      className="shrink-0 inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white hover:bg-amber-100/70 active:scale-[0.98] px-2.5 py-1.5 text-xs font-semibold text-slate-900 shadow-2xs transition-all"
                    >
                      <Plus className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      <span className="max-w-[140px] truncate">{pm.name}</span>
                      <span className="font-mono text-[11px] font-bold text-blue-600 tabular-nums">
                        {formatVnd(pPrice)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="search"
              aria-label="Tìm nhanh món trên thực đơn"
              value={menuSearch}
              onChange={(e) => setMenuSearch(e.target.value)}
              placeholder="Tìm nhanh cà phê, trà sữa, combo, món ăn..."
              className="w-full h-10 pl-9 pr-3 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setMenuCategory(cat)}
                className={`px-3 h-8 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                  menuCategory === cat
                    ? 'bg-[#0F172A] text-white border-[#0F172A]'
                    : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3">
            {filteredMenu.map((item) => {
              const channelPrice = resolveMenuItemPriceForChannel(item, currentChannel);
              const isCustomPartnerPrice = channelPrice !== item.price;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={!item.available}
                  onClick={() => openCustomizeModal(item)}
                  className={`text-left p-3.5 rounded-xl border transition-all flex flex-col justify-between min-h-[118px] shadow-[0_1px_2px_rgba(15,23,42,0.04)] ${
                    item.available
                      ? 'bg-white border-slate-200 hover:border-[#2563EB] active:scale-[0.99]'
                      : 'bg-slate-100 border-slate-200 opacity-60 cursor-not-allowed'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-[11px] font-medium text-slate-500 truncate">
                        {item.isCombo ? 'Combo ưu đãi' : item.category}
                      </span>
                      {!item.available ? (
                        <span className="text-[10px] font-bold text-[#E11D48] shrink-0">Hết</span>
                      ) : isCustomPartnerPrice ? (
                        <span className="px-1.5 py-0.5 rounded bg-blue-50 text-[#2563EB] text-[10px] font-semibold shrink-0">
                          Giá {getSalesChannelLabel(currentChannel)}
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1 text-[13px] sm:text-sm font-semibold text-slate-900 leading-snug line-clamp-2">
                      {item.name}
                    </p>
                    {item.isCombo && item.comboItems && item.comboItems.length > 0 && (
                      <p className="mt-0.5 text-[11px] text-slate-500 line-clamp-1">
                        {item.comboItems.map((c) => `${c.quantity}x ${c.menuItemName}`).join(' + ')}
                      </p>
                    )}
                  </div>

                  <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between gap-1">
                    <div className="min-w-0">
                      <span className="text-[13px] sm:text-sm font-bold font-mono tabular-nums text-slate-900 block">
                        {formatVnd(channelPrice)}
                      </span>
                      {isCustomPartnerPrice && (
                        <span className="text-[10px] font-mono tabular-nums text-slate-400 block">
                          Quán: {formatVnd(item.price)}
                        </span>
                      )}
                    </div>
                    {item.available && (
                      <span className="w-7 h-7 rounded-lg bg-slate-100 text-slate-800 flex items-center justify-center shrink-0">
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* RIGHT: Desktop Sticky Live Order Ticket (5 cols) */}
        <div className="hidden lg:flex lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden flex-col lg:sticky lg:top-20 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          {renderTicketBody(false)}
        </div>
      </div>

      {/* MOBILE FLOATING CART BAR ABOVE BOTTOM NAV */}
      <div className="lg:hidden fixed bottom-[68px] inset-x-4 z-25">
        <button
          type="button"
          onClick={() => setMobilePane('ticket')}
          className="w-full h-12 px-4 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white shadow-[0_8px_24px_rgba(15,23,42,0.22)] flex items-center justify-between gap-3 active:scale-[0.99] transition-transform"
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <span className="px-2 py-0.5 rounded-md bg-[#2563EB] text-white text-xs font-mono font-bold tabular-nums shrink-0">
              {ticketTotals.activeItemCount}
            </span>
            <span className="text-xs font-semibold truncate">
              Phiếu {selectedTable.name}
            </span>
          </span>
          <span className="flex items-center gap-2 shrink-0">
            <span className="text-sm font-bold font-mono tabular-nums">
              {formatVnd(ticketTotals.subtotal)}
            </span>
            <span className="text-[11px] font-semibold text-blue-300">Xem bill →</span>
          </span>
        </button>
      </div>

      {/* MOBILE ORDER TICKET BOTTOM SHEET */}
      {mobilePane === 'ticket' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Phiếu order ${selectedTable.name}`}
          className="lg:hidden fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end"
          onClick={() => setMobilePane('menu')}
        >
          <div
            className="w-full bg-white rounded-t-2xl overflow-hidden flex flex-col max-h-[86vh] shadow-[0_-12px_36px_rgba(15,23,42,0.18)] animate-sheet-up"
            onClick={(e) => e.stopPropagation()}
          >
            {renderTicketBody(true)}
          </div>
        </div>
      )}

      {/* ITEM CUSTOMIZATION MODAL */}
      {customizingItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="customize-title"
          className="fixed inset-0 z-[75] flex items-end sm:items-center justify-center sm:p-4 bg-slate-900/55 backdrop-blur-xs"
        >
          <form
            onSubmit={handleConfirmAddItem}
            className="w-full max-w-lg bg-white sm:rounded-xl rounded-t-2xl border border-slate-200 shadow-[0_16px_48px_rgba(15,23,42,0.18)] overflow-hidden max-h-[90vh] flex flex-col animate-sheet-up sm:animate-none"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 id="customize-title" className="text-[15px] font-bold text-[#0F172A] truncate">
                  {customizingItem.name}
                </h3>
                <p className="text-xs text-[#64748B] font-mono tabular-nums">
                  Giá {getSalesChannelLabel(currentChannel)}{' '}
                  {formatVnd(resolveMenuItemPriceForChannel(customizingItem, currentChannel))}
                  {resolveMenuItemPriceForChannel(customizingItem, currentChannel) !== customizingItem.price
                    ? ` (Quán ${formatVnd(customizingItem.price)})`
                    : ''}{' '}
                  · {selectedTable.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCustomizingItem(null)}
                aria-label="Đóng tùy chọn món"
                className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5">
              {customizingItem.isCombo && customizingItem.comboItems && customizingItem.comboItems.length > 0 && (
                <div className="p-3 rounded-lg bg-blue-50/70 border border-blue-200 text-xs text-slate-800">
                  <p className="font-semibold text-[#2563EB]">Thành phần gói Combo:</p>
                  <p className="mt-0.5 text-slate-700">
                    {customizingItem.comboItems.map((c) => `${c.quantity}x ${c.menuItemName}`).join(' + ')}
                  </p>
                </div>
              )}

              {customizingItem.isDrink && (
                <>
                  {/* Size */}
                  <div>
                    <p className="text-xs font-semibold text-slate-700 mb-2">Chọn Size</p>
                    <div className="grid grid-cols-3 gap-2">
                      {(['S', 'M', 'L'] as const).map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => setOptSize(sz)}
                          className={`h-10 rounded-lg border text-xs font-semibold transition-colors tabular-nums ${
                            optSize === sz
                              ? 'border-[#2563EB] bg-blue-50 text-[#2563EB]'
                              : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          Size {sz} {SIZE_SURCHARGES[sz] > 0 ? `(+${SIZE_SURCHARGES[sz] / 1000}k)` : ''}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Sugar */}
                  <div>
                    <p className="text-xs font-semibold text-slate-700 mb-2">Mức đường</p>
                    <div className="grid grid-cols-5 gap-1.5">
                      {SUGAR_LEVELS.map((sg) => (
                        <button
                          key={sg}
                          type="button"
                          onClick={() => setOptSugar(sg)}
                          className={`h-10 rounded-lg border text-xs font-semibold font-mono tabular-nums transition-colors ${
                            optSugar === sg
                              ? 'border-[#0F172A] bg-[#0F172A] text-white'
                              : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {sg}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Ice */}
                  <div>
                    <p className="text-xs font-semibold text-slate-700 mb-2">Mức đá</p>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                      {ICE_LEVELS.map((ic) => (
                        <button
                          key={ic}
                          type="button"
                          onClick={() => setOptIce(ic)}
                          className={`h-10 rounded-lg border text-xs font-semibold transition-colors ${
                            optIce === ic
                              ? 'border-[#0F172A] bg-[#0F172A] text-white'
                              : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {ic}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Toppings */}
                  <div>
                    <p className="text-xs font-semibold text-slate-700 mb-2">Topping cộng thêm</p>
                    {availableStoreToppings.length === 0 ? (
                      <p className="text-[11px] text-[#64748B] bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                        Quán chưa bật topping nào (có thể thêm tại mục Thực đơn → Topping).
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {availableStoreToppings.map((top) => {
                          const checked = optToppings.some((t) => t.id === top.id);
                          return (
                            <button
                              key={top.id}
                              type="button"
                              onClick={() => toggleTopping({ id: top.id, name: top.name, price: top.price })}
                              className={`flex items-center justify-between px-3 py-2.5 rounded-lg border text-xs font-semibold transition-colors ${
                                checked
                                  ? 'border-[#2563EB] bg-blue-50 text-[#2563EB]'
                                  : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              <span className="flex items-center gap-2 min-w-0">
                                <span
                                  className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                                    checked
                                      ? 'bg-[#2563EB] border-[#2563EB] text-white'
                                      : 'border-slate-300 bg-white'
                                  }`}
                                >
                                  {checked && <Check className="w-3 h-3" />}
                                </span>
                                <span className="truncate">{top.name}</span>
                              </span>
                              <span className="font-mono tabular-nums shrink-0 ml-2">+{formatVnd(top.price)}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </>
              )}

              {/* Order Item Note */}
              <div>
                <label htmlFor="order-item-note" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Ghi chú món (tùy chọn)
                </label>
                <input
                  id="order-item-note"
                  type="text"
                  value={optNote}
                  onChange={(e) => setOptNote(e.target.value)}
                  placeholder='VD: "ít ngọt", "không hành", "làm nóng kỹ"...'
                  className="w-full h-10 px-3.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
                />
              </div>
            </div>

            <div className="p-4 sm:px-5 border-t border-slate-200 bg-[#F8FAFC] flex items-center justify-between gap-3 pb-safe">
              <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-lg p-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setOptQty((q) => Math.max(1, q - 1))}
                  aria-label="Giảm số lượng"
                  className="w-8 h-8 rounded-md hover:bg-slate-100 flex items-center justify-center text-slate-700"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="w-7 text-center text-sm font-bold font-mono tabular-nums text-[#0F172A]">{optQty}</span>
                <button
                  type="button"
                  onClick={() => setOptQty((q) => q + 1)}
                  aria-label="Tăng số lượng"
                  className="w-8 h-8 rounded-md hover:bg-slate-100 flex items-center justify-center text-slate-700"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="flex-1 h-10 px-4 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs sm:text-sm font-semibold tabular-nums transition-colors"
              >
                Gửi Order ·{' '}
                {formatVnd(
                  computeItemUnitPrice(
                    resolveMenuItemPriceForChannel(customizingItem, currentChannel),
                    optSize,
                    customizingItem.isDrink,
                    optToppings
                  ) * optQty
                )}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* CANCEL ITEM MODAL */}
      {cancelItemTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-xs"
        >
          <form
            onSubmit={handleCancelItemConfirm}
            className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4 shadow-[0_16px_48px_rgba(15,23,42,0.18)]"
          >
            <h3 className="text-[15px] font-bold text-[#0F172A]">Xác nhận hủy món đã order</h3>
            <p className="text-xs text-[#64748B] leading-relaxed">
              Hủy <strong className="text-[#0F172A]">{cancelItemTarget.quantity}x {cancelItemTarget.menuItemName}</strong> tại {cancelItemTarget.tableName}. Thao tác này sẽ được ghi nhận vào <strong className="text-[#0F172A]">Nhật ký chống thất thoát</strong>.
            </p>
            <div>
              <label htmlFor="cancel-reason" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Lý do hủy món
              </label>
              <input
                id="cancel-reason"
                type="text"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="VD: Khách đổi sang món khác, bấm nhầm..."
                className="w-full h-10 px-3.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCancelItemTarget(null)}
                className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Quay lại
              </button>
              <button
                type="submit"
                disabled={busy}
                className="h-10 px-4 rounded-lg bg-[#E11D48] hover:bg-rose-700 text-white text-xs font-semibold transition-colors"
              >
                Xác nhận hủy món
              </button>
            </div>
          </form>
        </div>
      )}

      {/* TRANSFER / MERGE TABLE MODAL */}
      {transferMode && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-xs"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl overflow-hidden shadow-[0_16px_48px_rgba(15,23,42,0.18)]">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
              <h3 className="text-[15px] font-bold text-[#0F172A] truncate">
                {transferMode === 'transfer' ? `Chuyển ${selectedTable.name} sang bàn trống` : `Gộp ${selectedTable.name} vào bàn khác`}
              </h3>
              <button
                type="button"
                onClick={() => setTransferMode(null)}
                aria-label="Đóng"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 grid grid-cols-2 gap-2.5 max-h-[60vh] overflow-y-auto">
              {snapshot.tables
                .filter((t) =>
                  transferMode === 'transfer'
                    ? t.id !== selectedTable.id && !t.activeOrderId
                    : t.id !== selectedTable.id && Boolean(t.activeOrderId)
                )
                .map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    disabled={busy}
                    onClick={() => handleTransferOrMerge(t.id)}
                    className="p-3.5 rounded-xl border border-slate-200 hover:border-[#2563EB] hover:bg-blue-50/40 text-left transition-colors"
                  >
                    <p className="text-sm font-bold text-[#0F172A] truncate">{t.name}</p>
                    <p className="text-xs text-[#64748B] truncate">{t.zone}</p>
                  </button>
                ))}
              {snapshot.tables.filter((t) =>
                transferMode === 'transfer'
                  ? t.id !== selectedTable.id && !t.activeOrderId
                  : t.id !== selectedTable.id && Boolean(t.activeOrderId)
              ).length === 0 && (
                <p className="col-span-2 text-center py-6 text-xs text-[#64748B]">
                  {transferMode === 'transfer'
                    ? 'Hiện không còn bàn trống nào để chuyển.'
                    : 'Hiện không có bàn nào khác đang phục vụ để gộp.'}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* CHECKOUT MODAL (Channels + Promos + Mini CRM Loyalty + VietQR + Debt) */}
      {checkoutOpen && activeOrder && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="checkout-modal-title"
          className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto"
        >
          <div className="w-full max-w-3xl bg-white border border-[#E5E9F0] rounded-t-2xl sm:rounded-xl shadow-[0_16px_48px_rgba(15,23,42,0.2)] overflow-hidden sm:my-auto max-h-[92vh] pb-safe flex flex-col animate-sheet-up sm:animate-none">
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-2 bg-[#0F172A] text-white shrink-0">
              <div className="min-w-0">
                <h3 id="checkout-modal-title" className="text-[15px] font-bold truncate">
                  Thanh toán · {selectedTable.name} ({activeOrder.orderCode})
                </h3>
                <p className="text-xs text-slate-300 tabular-nums font-mono">
                  {liveCheckoutTotals.activeItemCount} món · Tạm tính {formatVnd(liveCheckoutTotals.subtotal)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCheckoutOpen(false)}
                aria-label="Đóng thanh toán"
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 sm:p-6 overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-6">
              {/* Left Column: Channel, Promos, Loyalty CRM, Totals */}
              <div className="space-y-4">
                {/* Sales Channel */}
                <div>
                  <p className="text-xs font-semibold text-slate-700 mb-1.5">Kênh bán hàng</p>
                  <div className="flex flex-wrap gap-1.5">
                    {SALES_CHANNELS.map((ch) => {
                      const feePct = channelCommissions[ch.id] || 0;
                      const active = checkoutChannel === ch.id;
                      return (
                        <button
                          key={ch.id}
                          type="button"
                          onClick={() => {
                            setCheckoutChannel(ch.id);
                            void handleChangeOrderChannel(ch.id);
                          }}
                          className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition-colors ${
                            active
                              ? 'border-[#0F172A] bg-[#0F172A] text-white'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {ch.label}
                          {feePct > 0 ? ` (${feePct}%)` : ''}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 1-Tap Promotions / Happy Hour */}
                {activePromotions.length > 0 && (
                  <div>
                    <p className="text-xs font-semibold text-slate-700 mb-1.5 flex items-center gap-1.5">
                      <Tag className="w-3.5 h-3.5 text-[#2563EB]" aria-hidden="true" />
                      <span>Khuyến mãi &amp; Giờ vàng (1 chạm)</span>
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {activePromotions.map((p) => {
                        const evalRes = evaluatePromotionDiscount(p, prePointsTotals.subtotal);
                        const isPicked = selectedPromo?.id === p.id;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => handleSelectPromotion(p)}
                            title={evalRes.reason || p.name}
                            className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition-colors tabular-nums ${
                              isPicked
                                ? 'border-[#2563EB] bg-[#2563EB] text-white'
                                : evalRes.eligible
                                  ? 'border-blue-200 bg-blue-50 text-[#2563EB] hover:bg-blue-100'
                                  : 'border-slate-200 bg-slate-50 text-slate-400'
                            }`}
                          >
                            {p.code} ({p.discountType === 'freeship' ? 'Freeship' : p.discountType === 'percent' ? `-${p.discountValue}%` : `-${p.discountValue / 1000}k`})
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Manual Discount & VAT */}
                <div className="grid grid-cols-12 gap-2">
                  <div className="col-span-8">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Giảm giá hóa đơn</label>
                    <div className="flex gap-1.5">
                      <div className="flex p-0.5 bg-slate-100 rounded-lg text-xs font-semibold shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedPromo(null);
                            setDiscountType('percent');
                          }}
                          className={`px-2.5 py-1 rounded-md ${
                            discountType === 'percent' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#64748B]'
                          }`}
                        >
                          %
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedPromo(null);
                            setDiscountType('amount');
                          }}
                          className={`px-2.5 py-1 rounded-md ${
                            discountType === 'amount' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#64748B]'
                          }`}
                        >
                          VNĐ
                        </button>
                      </div>
                      <input
                        type="number"
                        min={0}
                        aria-label="Giá trị giảm giá"
                        value={discountValue}
                        onChange={(e) => {
                          setSelectedPromo(null);
                          setDiscountValue(e.target.value);
                        }}
                        className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
                      />
                    </div>
                  </div>

                  <div className="col-span-4">
                    <label htmlFor="vat-input" className="block text-xs font-semibold text-slate-700 mb-1">
                      VAT (%)
                    </label>
                    <input
                      id="vat-input"
                      type="number"
                      min={0}
                      max={30}
                      value={vatPercent}
                      onChange={(e) => setVatPercent(e.target.value)}
                      className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
                    />
                  </div>
                </div>

                {/* Customer CRM Quick Picker + Inline Quick Add + Loyalty Points */}
                <div className="p-3.5 rounded-xl border border-slate-200 bg-[#F8FAFC] space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#0F172A] flex items-center gap-1.5">
                      <Award className="w-3.5 h-3.5 text-[#2563EB]" aria-hidden="true" />
                      <span>Khách hàng (CRM{loyaltyConfig.enabled ? ' & Tích điểm' : ''})</span>
                    </span>
                    <div className="flex items-center gap-2">
                      {previewPointsEarned > 0 && (
                        <span className="text-[11px] font-mono font-bold tabular-nums text-[#059669]">
                          +{previewPointsEarned} điểm
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setQaName(customerName || customerSearch);
                          setQaPhone(customerPhone);
                          setQaAddress('');
                          setQaGroup('regular');
                          setQuickAddCusOpen(true);
                        }}
                        className="px-2 py-1 rounded-md border border-blue-200 bg-blue-50 hover:bg-blue-100 text-[#2563EB] text-[11px] font-semibold whitespace-nowrap transition-colors"
                      >
                        + Thêm nhanh khách
                      </button>
                    </div>
                  </div>

                  {/* Search existing CRM customers */}
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                    <input
                      type="text"
                      aria-label="Tìm khách hàng trong CRM"
                      value={customerSearch}
                      onChange={(e) => setCustomerSearch(e.target.value)}
                      placeholder="Tìm nhanh khách đã lưu (Tên / SĐT / Mã KH) — bỏ trống là Khách lẻ..."
                      className="w-full h-9 pl-8 pr-3 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                    />
                    {customerSuggestions.length > 0 && (
                      <div className="absolute z-20 left-0 right-0 mt-1 bg-white border border-slate-200 rounded-lg shadow-lg divide-y divide-slate-100 max-h-40 overflow-y-auto">
                        {customerSuggestions.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => {
                              setSelectedCustomerId(c.id);
                              setCustomerName(c.name);
                              setCustomerPhone(c.phone);
                              setCustomerSearch('');
                              setPointsToRedeem(0);
                              setSelectedLoyaltyRewardId(null);
                            }}
                            className="w-full px-3 py-2 text-left text-xs hover:bg-slate-50 flex items-center justify-between gap-2"
                          >
                            <span className="font-semibold text-[#0F172A] truncate">
                              {c.code ? `${c.code} · ` : ''}
                              {c.name}
                            </span>
                            <span className="font-mono text-[11px] text-[#2563EB] shrink-0">
                              {c.phone} ({c.points || 0}đ)
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="tel"
                      aria-label="Số điện thoại khách hàng"
                      value={customerPhone}
                      onChange={(e) => {
                        setCustomerPhone(e.target.value);
                        setSelectedCustomerId(undefined);
                        setPointsToRedeem(0);
                        setSelectedLoyaltyRewardId(null);
                      }}
                      placeholder="SĐT khách..."
                      className="h-9 px-3 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                    />
                    <input
                      type="text"
                      aria-label="Tên khách hàng"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Tên khách (mặc định Khách lẻ)..."
                      className="h-9 px-3 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>

                  {matchedCustomer && (
                    <div className="space-y-2 pt-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="text-slate-700">
                          <strong>{matchedCustomer.name}</strong> · Hiện có{' '}
                          <strong className="font-mono tabular-nums text-[#2563EB]">{matchedCustomer.points} điểm</strong>
                        </span>
                        {loyaltyConfig.enabled && maxRedeem.maxPoints > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedLoyaltyRewardId(null);
                              setPointsToRedeem((cur) => (cur > 0 ? 0 : maxRedeem.maxPoints));
                            }}
                            className={`px-2.5 py-1 rounded-lg font-semibold tabular-nums transition-colors ${
                              !appliedLoyaltyRewardEntry && effectivePointsRedeemed > 0
                                ? 'bg-[#059669] text-white'
                                : 'bg-[#0F172A] text-white hover:bg-slate-800'
                            }`}
                          >
                            {!appliedLoyaltyRewardEntry && effectivePointsRedeemed > 0
                              ? `Đang trừ ${effectivePointsRedeemed}đ (-${formatVnd(pointsDiscountVnd)})`
                              : `Đổi tiền mặt ${maxRedeem.maxPoints}đ (-${formatVnd(maxRedeem.maxDiscountVnd)})`}
                          </button>
                        )}
                      </div>

                      {loyaltyConfig.enabled && loyaltyRewardEvaluations.length > 0 && (
                        <div className="space-y-1.5">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
                            Đổi mốc ưu đãi tích điểm
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                            {loyaltyRewardEvaluations.map(({ rule, evalRes }) => {
                              const isSelected = appliedLoyaltyRewardEntry?.rule.id === rule.id;
                              return (
                                <button
                                  key={rule.id}
                                  type="button"
                                  disabled={!evalRes.eligible}
                                  onClick={() => {
                                    setPointsToRedeem(0);
                                    setSelectedLoyaltyRewardId((cur) => (cur === rule.id ? null : rule.id));
                                  }}
                                  className={`text-left px-2.5 py-2 rounded-lg border text-[11px] transition-colors ${
                                    isSelected
                                      ? 'border-[#059669] bg-[#ECFDF5] text-[#059669]'
                                      : evalRes.eligible
                                        ? 'border-blue-200 bg-white hover:bg-blue-50/70 text-[#0F172A]'
                                        : 'border-slate-200 bg-slate-50 text-slate-400 cursor-not-allowed'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-1.5">
                                    <span className="font-bold truncate">{rule.name}</span>
                                    <span className="font-mono font-bold tabular-nums shrink-0">
                                      {rule.pointsRequired}đ
                                    </span>
                                  </div>
                                  <p
                                    className={`text-[10px] mt-0.5 truncate ${
                                      isSelected
                                        ? 'text-[#059669] font-semibold'
                                        : evalRes.eligible
                                          ? 'text-[#2563EB] font-semibold'
                                          : 'text-slate-400'
                                    }`}
                                  >
                                    {evalRes.eligible
                                      ? isSelected
                                        ? `Đang áp dụng (-${formatVnd(evalRes.discountAmount)})`
                                        : `Áp dụng giảm -${formatVnd(evalRes.discountAmount)}`
                                      : evalRes.reason}
                                  </p>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  <input
                    type="text"
                    aria-label="Ghi chú in trên hóa đơn"
                    value={orderNote}
                    onChange={(e) => setOrderNote(e.target.value)}
                    placeholder="Ghi chú đơn hàng in trên hóa đơn (tùy chọn)..."
                    className="w-full h-9 px-3 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                  />
                </div>

                {/* Order Totals Breakdown */}
                <div className="p-4 rounded-xl bg-[#F8FAFC] border border-slate-200 space-y-1.5 text-xs">
                  <div className="flex justify-between text-[#64748B]">
                    <span>Tạm tính</span>
                    <span className="font-mono tabular-nums text-[#0F172A]">{formatVnd(liveCheckoutTotals.subtotal)}</span>
                  </div>
                  {liveCheckoutTotals.discountAmount > 0 && (
                    <div className="flex justify-between text-[#64748B]">
                      <span>Giảm giá{selectedPromo ? ` (${selectedPromo.code})` : ''}</span>
                      <span className="font-mono tabular-nums text-[#E11D48]">
                        -{formatVnd(liveCheckoutTotals.discountAmount)}
                      </span>
                    </div>
                  )}
                  {liveCheckoutTotals.pointsDiscount > 0 && (
                    <div className="flex justify-between text-[#64748B]">
                      <span>
                        {appliedLoyaltyRewardEntry
                          ? `Ưu đãi: ${appliedLoyaltyRewardEntry.rule.name} (${effectivePointsRedeemed} điểm)`
                          : `Đổi điểm (${effectivePointsRedeemed} điểm)`}
                      </span>
                      <span className="font-mono tabular-nums text-[#059669]">
                        -{formatVnd(liveCheckoutTotals.pointsDiscount)}
                      </span>
                    </div>
                  )}
                  {liveCheckoutTotals.vatAmount > 0 && (
                    <div className="flex justify-between text-[#64748B]">
                      <span>Phụ thu / VAT</span>
                      <span className="font-mono tabular-nums text-[#0F172A]">{formatVnd(liveCheckoutTotals.vatAmount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between items-baseline pt-2 border-t border-slate-200">
                    <span className="text-sm font-bold text-[#0F172A]">Khách cần trả</span>
                    <span className="text-2xl font-bold font-mono tabular-nums text-[#0F172A]">
                      {formatVnd(liveCheckoutTotals.totalAmount)}
                    </span>
                  </div>
                  {liveCheckoutTotals.platformFeeAmount > 0 && (
                    <>
                      <div className="flex justify-between text-[11px] text-[#D97706] pt-1">
                        <span>
                          Chiết khấu {getSalesChannelLabel(checkoutChannel)} ({channelCommissions[checkoutChannel]}%)
                        </span>
                        <span className="font-mono font-semibold tabular-nums">
                          -{formatVnd(liveCheckoutTotals.platformFeeAmount)}
                        </span>
                      </div>
                      <div className="flex justify-between text-xs text-[#059669] font-semibold">
                        <span>Thực thu quán (sau phí sàn)</span>
                        <span className="font-mono font-bold tabular-nums">
                          {formatVnd(Math.max(0, liveCheckoutTotals.totalAmount - liveCheckoutTotals.platformFeeAmount))}
                        </span>
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* Right Column: Payment Method (Cash / VietQR / Mixed / Debt) */}
              <div className="space-y-4">
                <div>
                  <p className="text-xs font-semibold text-slate-700 mb-2">Phương thức thanh toán</p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 bg-slate-100 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('cash')}
                      className={`py-2 px-2 rounded-md text-xs font-semibold flex items-center justify-center gap-1 transition-colors ${
                        paymentMethod === 'cash' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#64748B]'
                      }`}
                    >
                      <Banknote className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Tiền mặt</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPaymentMethod('transfer');
                        setQrImgError(false);
                      }}
                      className={`py-2 px-2 rounded-md text-xs font-semibold flex items-center justify-center gap-1 transition-colors ${
                        paymentMethod === 'transfer' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#64748B]'
                      }`}
                    >
                      <QrCode className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>VietQR</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPaymentMethod('mixed');
                        setQrImgError(false);
                      }}
                      className={`py-2 px-2 rounded-md text-xs font-semibold flex items-center justify-center gap-1 transition-colors ${
                        paymentMethod === 'mixed' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#64748B]'
                      }`}
                    >
                      <CreditCard className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Kết hợp</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('debt')}
                      className={`py-2 px-2 rounded-md text-xs font-semibold flex items-center justify-center gap-1 transition-colors ${
                        paymentMethod === 'debt' ? 'bg-[#E11D48] text-white shadow-xs' : 'text-[#64748B]'
                      }`}
                    >
                      <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Ghi nợ</span>
                    </button>
                  </div>
                </div>

                {paymentMethod === 'cash' && (
                  <div className="space-y-3">
                    <div>
                      <label htmlFor="cash-received" className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Tiền khách đưa (VNĐ)
                      </label>
                      <input
                        id="cash-received"
                        type="number"
                        min={0}
                        value={cashReceived}
                        onChange={(e) => setCashReceived(e.target.value)}
                        placeholder={String(liveCheckoutTotals.totalAmount)}
                        className="w-full h-11 px-3.5 text-base font-bold font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
                      />
                    </div>
                    <div className="grid grid-cols-4 gap-1.5">
                      {[50000, 100000, 200000, 500000].map((den) => (
                        <button
                          key={den}
                          type="button"
                          onClick={() => setCashReceived(String(den))}
                          className="h-9 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-mono font-semibold tabular-nums text-slate-700 transition-colors"
                        >
                          {den / 1000}k
                        </button>
                      ))}
                    </div>
                    <div className="p-3.5 rounded-xl bg-[#ECFDF5] border border-emerald-200 flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#059669]">Tiền thối lại khách</span>
                      <span className="text-base font-bold font-mono tabular-nums text-[#059669]">
                        {formatVnd(
                          Math.max(
                            0,
                            (cashReceived === '' ? liveCheckoutTotals.totalAmount : Number(cashReceived) || 0) -
                              liveCheckoutTotals.totalAmount
                          )
                        )}
                      </span>
                    </div>
                  </div>
                )}

                {paymentMethod === 'mixed' && (
                  <div className="space-y-3">
                    <div>
                      <label htmlFor="mixed-cash" className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Phần thu Tiền mặt (VNĐ)
                      </label>
                      <input
                        id="mixed-cash"
                        type="number"
                        min={0}
                        value={mixedCash}
                        onChange={(e) => setMixedCash(e.target.value)}
                        placeholder="Nhập số tiền mặt..."
                        className="w-full h-10 px-3 text-sm font-mono font-bold tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
                      />
                    </div>
                    <p className="text-xs text-[#64748B] flex justify-between">
                      <span>Phần Chuyển khoản VietQR:</span>
                      <strong className="font-mono text-[#2563EB] tabular-nums">
                        {formatVnd(transferAmountForQr)}
                      </strong>
                    </p>
                  </div>
                )}

                {paymentMethod === 'debt' && (
                  <div className="p-4 rounded-xl border border-rose-200 bg-[#FFF1F2] space-y-3">
                    <div>
                      <p className="text-xs font-bold text-[#E11D48]">Ghi sổ công nợ khách quen</p>
                      <p className="text-[11px] text-rose-800 mt-0.5 leading-relaxed">
                        Hóa đơn sẽ được chuyển sang mục <strong>Sổ Công nợ</strong> để theo dõi và bấm Thu nợ khi khách thanh toán sau.
                      </p>
                    </div>
                    <div>
                      <label htmlFor="debt-name" className="block text-xs font-semibold text-slate-700 mb-1">
                        Tên khách hàng (bắt buộc)
                      </label>
                      <input
                        id="debt-name"
                        type="text"
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="VD: Anh Tuấn (nhà đối diện)"
                        className="w-full h-10 px-3 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                      />
                    </div>
                    <div>
                      <label htmlFor="debt-phone" className="block text-xs font-semibold text-slate-700 mb-1">
                        Số điện thoại (bắt buộc)
                      </label>
                      <input
                        id="debt-phone"
                        type="tel"
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        placeholder="09xxxxxxxx"
                        className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                      />
                    </div>
                    <div>
                      <label htmlFor="debt-note" className="block text-xs font-semibold text-slate-700 mb-1">
                        Ghi chú hẹn trả (tùy chọn)
                      </label>
                      <input
                        id="debt-note"
                        type="text"
                        value={debtNote}
                        onChange={(e) => setDebtNote(e.target.value)}
                        placeholder="VD: Hẹn cuối tuần thanh toán chuyển khoản"
                        className="w-full h-10 px-3 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                      />
                    </div>
                  </div>
                )}

                {(paymentMethod === 'transfer' || paymentMethod === 'mixed') && (
                  <div className="p-4 rounded-xl border border-slate-200 bg-[#F8FAFC] text-center">
                    {vietQrUrl && !qrImgError ? (
                      <div className="space-y-2">
                        <img
                          src={vietQrUrl}
                          alt={`Mã VietQR thanh toán ${formatVnd(transferAmountForQr)} cho đơn ${activeOrder.orderCode}`}
                          referrerPolicy="no-referrer"
                          onError={() => setQrImgError(true)}
                          className="w-48 h-48 object-contain mx-auto rounded-lg bg-white p-1.5 border border-slate-200"
                        />
                        <p className="text-xs font-semibold text-[#0F172A] tabular-nums">
                          {snapshot.store.bank.bankShortName} · {snapshot.store.bank.accountNo}
                        </p>
                        <p className="text-[11px] text-[#64748B] font-mono tabular-nums">
                          Nội dung: DOPI {activeOrder.orderCode} · {formatVnd(transferAmountForQr)}
                        </p>
                      </div>
                    ) : (
                      <div className="py-4 space-y-1.5">
                        <QrCode className="w-10 h-10 text-slate-400 mx-auto" aria-hidden="true" />
                        <p className="text-xs font-semibold text-[#0F172A]">
                          {snapshot.store.bank.accountNo
                            ? `${snapshot.store.bank.bankShortName} · ${snapshot.store.bank.accountNo}`
                            : 'Chưa cấu hình tài khoản ngân hàng'}
                        </p>
                        <p className="text-[11px] text-[#64748B]">
                          {snapshot.store.bank.accountNo
                            ? `Chủ TK: ${snapshot.store.bank.accountName} · Số tiền: ${formatVnd(transferAmountForQr)}`
                            : 'Vào mục Cài đặt quán để nhập số tài khoản tạo VietQR động tự động.'}
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="px-5 py-4 border-t border-slate-200 bg-[#F8FAFC] flex items-center justify-end gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setCheckoutOpen(false)}
                className="h-10 px-4 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleCompletePayment}
                className={`h-10 px-5 rounded-lg disabled:opacity-60 text-white text-xs sm:text-sm font-semibold tabular-nums transition-colors ${
                  paymentMethod === 'debt'
                    ? 'bg-[#E11D48] hover:bg-rose-700'
                    : 'bg-[#0F172A] hover:bg-slate-800'
                }`}
              >
                {busy
                  ? 'Đang xử lý...'
                  : paymentMethod === 'debt'
                    ? `Xác nhận Ghi nợ ${formatVnd(liveCheckoutTotals.totalAmount)}`
                    : `Xác nhận thu ${formatVnd(liveCheckoutTotals.totalAmount)}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* INLINE QUICK-ADD CUSTOMER MINI-MODAL */}
      {quickAddCusOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <form
            onSubmit={handleQuickAddCustomer}
            className="w-full max-w-sm bg-white border border-slate-200 rounded-xl p-5 space-y-3.5 shadow-[0_16px_48px_rgba(15,23,42,0.22)]"
          >
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-[#0F172A]">Thêm nhanh khách hàng vào CRM</h4>
              <button
                type="button"
                onClick={() => setQuickAddCusOpen(false)}
                aria-label="Đóng"
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label htmlFor="qa-cus-name" className="block text-xs font-semibold text-slate-700 mb-1">
                Tên khách hàng
              </label>
              <input
                id="qa-cus-name"
                type="text"
                value={qaName}
                onChange={(e) => setQaName(e.target.value)}
                placeholder="VD: Anh Minh"
                className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="qa-cus-phone" className="block text-xs font-semibold text-slate-700 mb-1">
                  Số điện thoại
                </label>
                <input
                  id="qa-cus-phone"
                  type="tel"
                  value={qaPhone}
                  onChange={(e) => setQaPhone(e.target.value)}
                  placeholder="09xxxxxxxx"
                  className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="qa-cus-group" className="block text-xs font-semibold text-slate-700 mb-1">
                  Nhóm khách
                </label>
                <select
                  id="qa-cus-group"
                  value={qaGroup}
                  onChange={(e) => setQaGroup(e.target.value as CustomerGroup)}
                  className="w-full h-10 px-2.5 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="retail">Khách lẻ</option>
                  <option value="regular">Khách quen</option>
                  <option value="vip">Khách VIP</option>
                  <option value="wholesale">Khách sỉ</option>
                </select>
              </div>
            </div>
            <div>
              <label htmlFor="qa-cus-addr" className="block text-xs font-semibold text-slate-700 mb-1">
                Địa chỉ (tùy chọn)
              </label>
              <input
                id="qa-cus-addr"
                type="text"
                value={qaAddress}
                onChange={(e) => setQaAddress(e.target.value)}
                placeholder="Số nhà, đường..."
                className="w-full h-10 px-3 text-xs border border-slate-200 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setQuickAddCusOpen(false)}
                className="h-9 px-3.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={busy}
                className="h-9 px-4 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold"
              >
                Lưu &amp; Chọn
              </button>
            </div>
          </form>
        </div>
      )}

      {cancelOrderOpen && activeOrder && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-xs"
        >
          <form
            onSubmit={handleCancelEntireOrder}
            className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4 shadow-[0_16px_48px_rgba(15,23,42,0.18)]"
          >
            <h3 className="text-[15px] font-bold text-[#0F172A]">
              Xác nhận hủy toàn bộ hóa đơn {activeOrder.orderCode}
            </h3>
            <p className="text-xs text-[#64748B] leading-relaxed">
              Toàn bộ món tại <strong className="text-[#0F172A]">{selectedTable.name}</strong> sẽ bị hủy và giải phóng bàn trống. Thao tác này sẽ được lưu vào Nhật ký chống thất thoát.
            </p>
            <div>
              <label htmlFor="cancel-order-reason" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Lý do hủy hóa đơn
              </label>
              <input
                id="cancel-order-reason"
                type="text"
                value={cancelOrderReason}
                onChange={(e) => setCancelOrderReason(e.target.value)}
                placeholder="VD: Khách chờ lâu bỏ về, tạo nhầm bàn..."
                className="w-full h-10 px-3.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCancelOrderOpen(false)}
                className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Quay lại
              </button>
              <button
                type="submit"
                disabled={busy}
                className="h-10 px-4 rounded-lg bg-[#E11D48] hover:bg-rose-700 text-white text-xs font-semibold transition-colors"
              >
                Xác nhận hủy đơn
              </button>
            </div>
          </form>
        </div>
      )}

      {splitBillOpen && selectedTable && activeOrder && (
        <SplitBillModal
          store={snapshot.store}
          table={selectedTable}
          order={activeOrder}
          activeItems={activeValidItems}
          actor={session}
          onClose={() => setSplitBillOpen(false)}
          onCompleted={(splitOrder, splitItems) => {
            setSplitBillOpen(false);
            setReceiptData({
              order: splitOrder,
              items: splitItems,
              isProforma: false,
            });
            onNotify(
              'success',
              `Đã tách đơn ${splitOrder.orderCode} (${formatVnd(splitOrder.totalAmount)})`,
              `Các món còn lại vẫn được giữ nguyên trên ${selectedTable.name}.`
            );
          }}
          onNotify={(type, msg) => onNotify(type, msg)}
        />
      )}

      {receiptData && (
        <ThermalReceiptModal
          order={receiptData.order}
          items={receiptData.items}
          store={snapshot.store}
          isProforma={receiptData.isProforma}
          onClose={() => setReceiptData(null)}
        />
      )}

      {remoteConfigOpen && (
        <RemoteOrderConfigModal
          store={snapshot.store}
          onClose={() => setRemoteConfigOpen(false)}
          onNotify={(type, msg) => onNotify(type, msg)}
        />
      )}
    </div>
  );
}

interface AddTableDialogProps {
  isEdit?: boolean;
  newTableName: string;
  setNewTableName: (v: string) => void;
  newTableZone: string;
  setNewTableZone: (v: string) => void;
  newTableSeats: number;
  setNewTableSeats: (v: number) => void;
  onSubmit: (e: FormEvent) => void;
  onClose: () => void;
  busy: boolean;
}

function AddTableDialog({
  isEdit = false,
  newTableName,
  setNewTableName,
  newTableZone,
  setNewTableZone,
  newTableSeats,
  setNewTableSeats,
  onSubmit,
  onClose,
  busy,
}: AddTableDialogProps) {
  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-xs">
      <form onSubmit={onSubmit} className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4 shadow-[0_16px_48px_rgba(15,23,42,0.18)] text-left">
        <div className="flex items-center justify-between">
          <h3 className="text-[15px] font-bold text-[#0F172A]">{isEdit ? 'Sửa thông tin bàn' : 'Thêm bàn mới'}</h3>
          <button type="button" onClick={onClose} aria-label="Đóng" className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div>
          <label htmlFor="new-table-name" className="block text-xs font-semibold text-slate-700 mb-1.5">
            Tên bàn
          </label>
          <input
            id="new-table-name"
            type="text"
            value={newTableName}
            onChange={(e) => setNewTableName(e.target.value)}
            placeholder="VD: Bàn 9, VIP 1..."
            className="w-full h-10 px-3.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="new-table-zone" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Khu vực
            </label>
            <select
              id="new-table-zone"
              value={newTableZone}
              onChange={(e) => setNewTableZone(e.target.value)}
              className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
            >
              {TABLE_ZONES.map((z) => (
                <option key={z} value={z}>
                  {z}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="new-table-seats" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Số ghế
            </label>
            <input
              id="new-table-seats"
              type="number"
              min={1}
              max={20}
              value={newTableSeats}
              onChange={(e) => setNewTableSeats(Number(e.target.value))}
              className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
            />
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50">
            Hủy
          </button>
          <button
            type="submit"
            disabled={busy}
            className="h-10 px-5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold transition-colors"
          >
            Lưu bàn
          </button>
        </div>
      </form>
    </div>
  );
}
