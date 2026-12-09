import { useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  CheckCircle2,
  CheckSquare,
  ChefHat,
  ClipboardPaste,
  Copy,
  Link2,
  MapPin,
  MessageSquareText,
  Minus,
  Package,
  Pencil,
  Phone,
  Plus,
  Receipt,
  Search,
  Sparkles,
  Square,
  Star,
  Store,
  Trash2,
  Truck,
  X,
  XCircle,
} from 'lucide-react';
import { DEFAULT_QUICK_REPLIES } from '../data/recipeSuggestions';
import { dopiBackend } from '../services/backend';
import type { OnlineOrderLineInput } from '../services/backendTypes';
import type {
  AuthSession,
  DeliveryCarrier,
  OnlineChannel,
  OnlineDeliveryStatus,
  Order,
  OrderItem,
  PublicOrder,
  PublicOrderStatus,
  QuickReply,
  QuickReplyCategory,
  SalesChannel,
  StoreSnapshot,
} from '../types/pos';
import {
  computeRecipeCogs,
  formatDateTime,
  formatVnd,
  generateId,
  normalizePhone,
  parseCustomerMessage,
  resolveMenuItemPriceForChannel,
} from '../utils/posMath';
import { computeChecklistProgress } from '../utils/posFeatureMath';
import { RemoteOrderConfigModal } from './RemoteOrderConfigModal';
import { ThermalReceiptModal } from './ThermalReceipt';

interface OnlineOrdersViewProps {
  snapshot: StoreSnapshot;
  session: AuthSession;
  licenseLocked: boolean;
  onRequestUpgrade: () => void;
  onNotify: (kind: 'success' | 'info' | 'warning' | 'error' | 'order', title: string, description?: string) => void;
}

const ONLINE_CHANNELS: Array<{ id: OnlineChannel; label: string }> = [
  { id: 'facebook', label: 'Facebook' },
  { id: 'zalo', label: 'Zalo' },
  { id: 'instagram', label: 'Instagram' },
  { id: 'grab_shopee', label: 'Grab / Shopee' },
  { id: 'self_delivery', label: 'Khách gọi / Tự giao' },
];

const DELIVERY_CARRIERS: Array<{ id: DeliveryCarrier; label: string }> = [
  { id: 'Tự giao', label: 'Quán tự giao' },
  { id: 'Ahamove', label: 'Ahamove' },
  { id: 'GrabExpress', label: 'GrabExpress' },
  { id: 'GHN', label: 'GHN' },
  { id: 'GHTK', label: 'GHTK' },
  { id: 'ViettelPost', label: 'ViettelPost' },
];

const STATUS_META: Record<OnlineDeliveryStatus, { label: string; cls: string }> = {
  pending: { label: 'Chờ xác nhận', cls: 'bg-[#FFFBEB] text-[#D97706]' },
  shipping: { label: 'Đang giao (Chờ COD)', cls: 'bg-blue-50 text-[#2563EB]' },
  completed: { label: 'Hoàn thành', cls: 'bg-[#ECFDF5] text-[#059669]' },
  cancelled: { label: 'Đã hủy / Hoàn', cls: 'bg-[#FFF1F2] text-[#E11D48]' },
};

const QUICK_REPLY_CATEGORIES: Array<{ id: 'all' | QuickReplyCategory; label: string }> = [
  { id: 'all', label: 'Tất cả' },
  { id: 'greeting', label: 'Chào khách' },
  { id: 'shipping', label: 'Báo giá ship' },
  { id: 'confirm', label: 'Xác nhận đơn' },
  { id: 'review', label: 'Xin đánh giá' },
  { id: 'other', label: 'Khác' },
];

function getChannelLabel(ch?: OnlineChannel): string {
  return ONLINE_CHANNELS.find((c) => c.id === ch)?.label || 'Online';
}

function getCarrierLabel(carrier?: DeliveryCarrier): string {
  return DELIVERY_CARRIERS.find((c) => c.id === carrier)?.label || 'Tự giao';
}

export function OnlineOrdersView({
  snapshot,
  session,
  licenseLocked,
  onRequestUpgrade,
  onNotify,
}: OnlineOrdersViewProps) {
  const [subTab, setSubTab] = useState<'orders' | 'replies'>('orders');
  const [statusFilter, setStatusFilter] = useState<'all' | OnlineDeliveryStatus>('all');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);

  // Create Online Order Modal + Smart Chat Parser
  const [createOpen, setCreateOpen] = useState(false);
  const [rawChatText, setRawChatText] = useState('');
  const [cusName, setCusName] = useState('');
  const [cusPhone, setCusPhone] = useState('');
  const [cusAddress, setCusAddress] = useState('');
  const [channel, setChannel] = useState<OnlineChannel>('facebook');
  const [carrier, setCarrier] = useState<DeliveryCarrier>('Tự giao');
  const [shippingFee, setShippingFee] = useState('20000');
  const [trackingCode, setTrackingCode] = useState('');
  const [discountAmount, setDiscountAmount] = useState('0');
  const [orderNote, setOrderNote] = useState('');
  const [pickMenuId, setPickMenuId] = useState('');
  const [priceTier, setPriceTier] = useState<SalesChannel>('takeaway');
  const [draftLines, setDraftLines] = useState<OnlineOrderLineInput[]>([]);

  // Invoice preview modal
  const [receiptData, setReceiptData] = useState<{ order: Order; items: OrderItem[] } | null>(null);

  // Remote Link & Real-Time Public Orders Queue state
  const [configOpen, setConfigOpen] = useState(false);
  const [remoteBusyId, setRemoteBusyId] = useState<string | null>(null);
  const [shipperModalOrder, setShipperModalOrder] = useState<PublicOrder | null>(null);
  const [shipperNameInput, setShipperNameInput] = useState('');
  const [shipperPhoneInput, setShipperPhoneInput] = useState('');
  const [cancelModalOrder, setCancelModalOrder] = useState<PublicOrder | null>(null);
  const [cancelReasonInput, setCancelReasonInput] = useState('');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyOrders, setHistoryOrders] = useState<PublicOrder[]>([]);
  const [historyLimit, setHistoryLimit] = useState(20);
  const [historyLoading, setHistoryLoading] = useState(false);

  // Quick Replies state
  const [replyCatFilter, setReplyCatFilter] = useState<'all' | QuickReplyCategory>('all');
  const [copiedReplyId, setCopiedReplyId] = useState<string | null>(null);
  const [replyModalOpen, setReplyModalOpen] = useState(false);
  const [editingReply, setEditingReply] = useState<QuickReply | null>(null);
  const [replyTitle, setReplyTitle] = useState('');
  const [replyCat, setReplyCat] = useState<QuickReplyCategory>('greeting');
  const [replyContent, setReplyContent] = useState('');

  const activeRemoteOrders = useMemo(() => {
    return (snapshot.remoteOrders || [])
      .filter((o) => o.fulfillment !== 'table')
      .sort((a, b) => b.createdAt - a.createdAt);
  }, [snapshot.remoteOrders]);

  const onlineOrders = useMemo(() => {
    return snapshot.orders
      .filter((o) => o.orderType === 'online' || Boolean(o.delivery))
      .sort((a, b) => b.createdAt - a.createdAt);
  }, [snapshot.orders]);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return onlineOrders.filter((o) => {
      const st = o.delivery?.deliveryStatus || (o.status === 'paid' ? 'completed' : o.status === 'cancelled' ? 'cancelled' : 'pending');
      if (statusFilter !== 'all' && st !== statusFilter) return false;
      if (!q) return true;
      return (
        o.orderCode.toLowerCase().includes(q) ||
        (o.customerName || '').toLowerCase().includes(q) ||
        (o.customerPhone || '').toLowerCase().includes(q) ||
        (o.delivery?.address || '').toLowerCase().includes(q) ||
        (o.delivery?.trackingCode || '').toLowerCase().includes(q)
      );
    });
  }, [onlineOrders, statusFilter, search]);

  const kpis = useMemo(() => {
    let pendingCount = 0;
    let shippingCount = 0;
    let shippingCodTotal = 0;
    let completedCount = 0;
    for (const o of onlineOrders) {
      const st = o.delivery?.deliveryStatus || (o.status === 'paid' ? 'completed' : o.status === 'cancelled' ? 'cancelled' : 'pending');
      if (st === 'pending') pendingCount += 1;
      else if (st === 'shipping') {
        shippingCount += 1;
        shippingCodTotal += o.totalAmount || 0;
      } else if (st === 'completed') {
        completedCount += 1;
      }
    }
    return { pendingCount, shippingCount, shippingCodTotal, completedCount };
  }, [onlineOrders]);

  const matchedExistingCustomer = useMemo(() => {
    const clean = normalizePhone(cusPhone);
    if (clean.length < 7) return null;
    return snapshot.customers.find((c) => normalizePhone(c.phone) === clean) || null;
  }, [snapshot.customers, cusPhone]);

  const draftSubtotal = useMemo(
    () => draftLines.reduce((s, l) => s + l.unitPrice * l.quantity, 0),
    [draftLines]
  );
  const draftShip = Math.max(0, Math.round(Number(shippingFee) || 0));
  const draftDiscount = Math.max(0, Math.round(Number(discountAmount) || 0));
  const draftTotalCod = Math.max(0, draftSubtotal - draftDiscount + draftShip);

  const quickReplies: QuickReply[] = useMemo(() => {
    return snapshot.store.quickReplies && snapshot.store.quickReplies.length > 0
      ? snapshot.store.quickReplies
      : DEFAULT_QUICK_REPLIES;
  }, [snapshot.store.quickReplies]);

  const filteredReplies = useMemo(() => {
    return quickReplies.filter((r) => replyCatFilter === 'all' || r.category === replyCatFilter);
  }, [quickReplies, replyCatFilter]);

  function openCreateOrder() {
    if (licenseLocked) {
      onRequestUpgrade();
      return;
    }
    setRawChatText('');
    setCusName('');
    setCusPhone('');
    setCusAddress('');
    setChannel('facebook');
    setCarrier('Tự giao');
    setShippingFee('20000');
    setTrackingCode('');
    setDiscountAmount('0');
    setOrderNote('');
    setPickMenuId(snapshot.menuItems[0]?.id || '');
    setPriceTier('takeaway');
    setDraftLines([]);
    setCreateOpen(true);
  }

  function handleChangePriceTier(nextTier: SalesChannel) {
    setPriceTier(nextTier);
    setDraftLines((prev) =>
      prev.map((line) => ({
        ...line,
        unitPrice: resolveMenuItemPriceForChannel(line.menuItem, nextTier),
      }))
    );
  }

  function handleParseChat() {
    if (!rawChatText.trim()) {
      onNotify('warning', 'Vui lòng dán nội dung tin nhắn khách hàng vào ô trước.');
      return;
    }
    const parsed = parseCustomerMessage(rawChatText);
    if (parsed.phone) setCusPhone(parsed.phone);
    if (parsed.name) setCusName(parsed.name);
    if (parsed.address) setCusAddress(parsed.address);
    if (parsed.itemHint) setOrderNote(parsed.itemHint);

    // Check existing customer by parsed phone
    const existing = parsed.phone
      ? snapshot.customers.find((c) => normalizePhone(c.phone) === normalizePhone(parsed.phone))
      : undefined;
    if (existing) {
      if (!parsed.name) setCusName(existing.name);
      if (!parsed.address && existing.address) setCusAddress(existing.address);
    }

    onNotify(
      'success',
      'Đã tách thông tin khách hàng tự động',
      [
        parsed.name ? `Tên: ${parsed.name}` : '',
        parsed.phone ? `SĐT: ${parsed.phone}` : '',
        parsed.address ? `Đ/C: ${parsed.address}` : '',
      ]
        .filter(Boolean)
        .join(' · ') || 'Vui lòng kiểm tra lại các trường thông tin.'
    );
  }

  function handleAddMenuLine() {
    if (!pickMenuId) return;
    const item = snapshot.menuItems.find((m) => m.id === pickMenuId);
    if (!item) return;
    const { cogs } = computeRecipeCogs(item, snapshot.ingredients, snapshot.menuItems);
    const resolvedPrice = resolveMenuItemPriceForChannel(item, priceTier);
    setDraftLines((prev) => {
      const idx = prev.findIndex((l) => l.menuItem.id === item.id);
      if (idx >= 0) {
        return prev.map((l, i) => (i === idx ? { ...l, quantity: l.quantity + 1, unitPrice: resolvedPrice } : l));
      }
      return [
        ...prev,
        {
          menuItem: item,
          quantity: 1,
          unitPrice: resolvedPrice,
          originalPrice: item.originalPrice,
          unitCogs: cogs,
        },
      ];
    });
  }

  function handleAdjustDraftQty(idx: number, delta: number) {
    setDraftLines((prev) =>
      prev
        .map((l, i) => (i === idx ? { ...l, quantity: l.quantity + delta } : l))
        .filter((l) => l.quantity > 0)
    );
  }

  async function handleCreateOnlineOrder(e: FormEvent) {
    e.preventDefault();
    if (!cusName.trim() || normalizePhone(cusPhone).length < 7) {
      onNotify('warning', 'Vui lòng nhập Tên khách hàng và SĐT hợp lệ.');
      return;
    }
    if (draftLines.length === 0) {
      onNotify('warning', 'Vui lòng chọn ít nhất 1 món trong đơn Online.');
      return;
    }
    setBusy(true);
    try {
      const created = await dopiBackend.createOnlineOrder(snapshot.store.id, {
        customerName: cusName.trim(),
        customerPhone: normalizePhone(cusPhone),
        address: cusAddress.trim(),
        onlineChannel: channel,
        carrier,
        shippingFee: draftShip,
        trackingCode: trackingCode.trim().toUpperCase(),
        discountAmount: draftDiscount,
        orderNote: orderNote.trim(),
        rawMessage: rawChatText.trim() || undefined,
        items: draftLines,
        actor: session,
      });
      setCreateOpen(false);
      setReceiptData({ order: created.order, items: created.items });
      onNotify(
        'success',
        `Đã tạo đơn Online ${created.order.orderCode}`,
        `Tổng thu COD: ${formatVnd(created.order.totalAmount)} · Bạn có thể tải ảnh hóa đơn PNG gửi khách ngay.`
      );
    } catch (err) {
      onNotify('error', 'Không thể tạo đơn Online', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  async function handleTransitionStatus(order: Order, nextStatus: OnlineDeliveryStatus) {
    setBusy(true);
    try {
      await dopiBackend.updateOnlineOrderStatus(snapshot.store.id, order.id, nextStatus, session);
      const label = STATUS_META[nextStatus].label;
      onNotify(
        nextStatus === 'completed' ? 'success' : nextStatus === 'cancelled' ? 'warning' : 'info',
        `Đơn ${order.orderCode} → ${label}`,
        nextStatus === 'completed'
          ? 'Đã ghi nhận doanh thu, trừ kho định lượng & cộng điểm CRM khách hàng.'
          : undefined
      );
    } catch (err) {
      onNotify('error', 'Không thể cập nhật trạng thái đơn', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  function openPublicOrderReceipt(ord: PublicOrder) {
    const receiptOrder: Order = {
      id: ord.posOrderId || ord.id,
      orderCode: ord.orderCode,
      tableId: ord.tableId || 'online_channel',
      tableName: ord.fulfillment === 'pickup' ? 'Online · Tự đến lấy' : 'Online · Đặt từ xa',
      channel: 'takeaway',
      platformFeePercent: 0,
      platformFeeAmount: 0,
      status: ord.status === 'completed' ? 'paid' : 'waiting_payment',
      subtotal: ord.subtotal,
      discountType: 'amount',
      discountValue: ord.discountAmount,
      discountAmount: ord.discountAmount,
      promotionCode: ord.voucherCode,
      promotionName: ord.voucherName,
      customerPhone: ord.customerPhone,
      customerName: ord.customerName,
      orderNote: ord.orderNote,
      orderType: 'online',
      delivery: {
        onlineChannel: 'self_delivery',
        carrier: 'Tự giao',
        shippingFee: ord.shippingFee,
        trackingCode: ord.orderCode,
        address: ord.customerAddress || 'Khách tự đến lấy tại quán',
        deliveryStatus: ord.status === 'completed' ? 'completed' : ord.status === 'delivering' ? 'shipping' : 'pending',
        codAmount: ord.paymentMethod === 'cod' ? ord.totalAmount : 0,
      },
      vatPercent: 0,
      vatAmount: 0,
      totalAmount: ord.totalAmount,
      totalCogs: 0,
      paymentMethod: ord.paymentMethod === 'vietqr' ? 'transfer' : 'cash',
      cashPaid: ord.paymentMethod === 'cod' ? ord.totalAmount : 0,
      transferPaid: ord.paymentMethod === 'vietqr' ? ord.totalAmount : 0,
      changeGiven: 0,
      createdByName: ord.customerName,
      paidByName: ord.processedBy || session.name,
      createdAt: ord.createdAt,
      paidAt: ord.completedAt || null,
    };
    const receiptItems: OrderItem[] = (ord.items || []).map((line) => ({
      id: line.lineId,
      orderId: receiptOrder.id,
      tableId: receiptOrder.tableId,
      tableName: receiptOrder.tableName,
      menuItemId: line.menuItemId,
      menuItemName: line.menuItemName,
      unit: line.unit || (line.isDrink ? 'Ly' : 'Phần'),
      quantity: line.quantity,
      basePrice: line.basePrice,
      unitPrice: line.unitPrice,
      unitCogs: 0,
      size: line.size,
      sugar: line.sugar,
      ice: line.ice,
      toppings: line.toppings || [],
      note: line.note || '',
      status: 'active',
      orderedByName: ord.customerName,
      orderedByRole: 'order',
      orderedAt: ord.createdAt,
      updatedAt: ord.updatedAt,
    }));
    setReceiptData({ order: receiptOrder, items: receiptItems });
  }

  async function handleToggleRemoteCheck(ord: PublicOrder, lineId: string, nextChecked: boolean) {
    try {
      await dopiBackend.togglePublicOrderItemCheck(
        snapshot.store.id,
        ord.id,
        lineId,
        nextChecked,
        session
      );
    } catch (err) {
      onNotify('error', 'Không thể cập nhật checklist món', err instanceof Error ? err.message : undefined);
    }
  }

  async function handleRemoteStatusStep(
    ord: PublicOrder,
    nextStatus: PublicOrderStatus,
    meta?: { shipperName?: string; shipperPhone?: string; cancelReason?: string }
  ) {
    setRemoteBusyId(ord.id);
    try {
      await dopiBackend.transitionPublicOrderStatus(
        snapshot.store.id,
        ord.id,
        nextStatus,
        session,
        meta
      );
      const label =
        nextStatus === 'preparing'
          ? 'Đã nhận đơn & Đang lên món'
          : nextStatus === 'delivering'
            ? ord.fulfillment === 'pickup'
              ? 'Đã báo khách đến lấy món'
              : 'Đang giao hàng (Đã báo khách!)'
            : nextStatus === 'completed'
              ? 'Hoàn thành & Ghi nhận doanh thu'
              : 'Đã hủy đơn';
      onNotify(
        nextStatus === 'cancelled' ? 'warning' : 'success',
        `Đơn ${ord.orderCode} → ${label}`,
        nextStatus === 'completed'
          ? 'Đã đồng bộ Sổ quỹ, Báo cáo, trừ kho & cộng điểm CRM.'
          : undefined
      );
      if (historyOpen) {
        void handleLoadRemoteHistory(historyLimit);
      }
    } catch (err) {
      onNotify('error', 'Không thể chuyển trạng thái đơn', err instanceof Error ? err.message : undefined);
    } finally {
      setRemoteBusyId(null);
    }
  }

  async function handleLoadRemoteHistory(limitCount = historyLimit) {
    setHistoryLoading(true);
    try {
      const list = await dopiBackend.loadPublicOrderHistoryPage(snapshot.store.id, { limitCount });
      setHistoryOrders(list);
      setHistoryLimit(limitCount);
    } catch (err) {
      onNotify('error', 'Không thể tải lịch sử đơn khách', err instanceof Error ? err.message : undefined);
    } finally {
      setHistoryLoading(false);
    }
  }

  // Quick Reply CRUD
  async function handleCopyReply(reply: QuickReply) {
    try {
      await navigator.clipboard.writeText(reply.content);
    } catch {
      // ignore fallback
    }
    setCopiedReplyId(reply.id);
    onNotify('success', `Đã sao chép mẫu "${reply.title}"`, 'Dán trực tiếp (Ctrl+V) vào khung chat Facebook / Zalo.');
    window.setTimeout(() => setCopiedReplyId((cur) => (cur === reply.id ? null : cur)), 2000);
  }

  function openNewReply() {
    setEditingReply(null);
    setReplyTitle('');
    setReplyCat('greeting');
    setReplyContent('');
    setReplyModalOpen(true);
  }

  function openEditReply(r: QuickReply) {
    setEditingReply(r);
    setReplyTitle(r.title);
    setReplyCat(r.category);
    setReplyContent(r.content);
    setReplyModalOpen(true);
  }

  async function handleSaveReply(e: FormEvent) {
    e.preventDefault();
    if (!replyTitle.trim() || !replyContent.trim()) {
      onNotify('warning', 'Vui lòng nhập Tiêu đề và Nội dung mẫu tin nhắn.');
      return;
    }
    setBusy(true);
    try {
      const next: QuickReply[] = editingReply
        ? quickReplies.map((r) =>
            r.id === editingReply.id
              ? { ...r, title: replyTitle.trim(), category: replyCat, content: replyContent.trim() }
              : r
          )
        : [
            {
              id: generateId('qr'),
              title: replyTitle.trim(),
              category: replyCat,
              content: replyContent.trim(),
              createdAt: Date.now(),
            },
            ...quickReplies,
          ];
      await dopiBackend.updateStoreProfile(snapshot.store.id, { quickReplies: next });
      setReplyModalOpen(false);
      onNotify('success', editingReply ? 'Đã cập nhật mẫu tin nhắn' : 'Đã lưu mẫu tin nhắn trả lời nhanh');
    } catch (err) {
      onNotify('error', 'Không thể lưu mẫu tin nhắn', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteReply(id: string) {
    setBusy(true);
    try {
      const next = quickReplies.filter((r) => r.id !== id);
      await dopiBackend.updateStoreProfile(snapshot.store.id, { quickReplies: next });
      onNotify('info', 'Đã xóa mẫu tin nhắn');
    } catch (err) {
      onNotify('error', 'Không thể xóa mẫu tin nhắn', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Sub-Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex p-1 bg-slate-100 rounded-xl border border-slate-200/70">
          <button
            type="button"
            onClick={() => setSubTab('orders')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
              subTab === 'orders' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#64748B] hover:text-[#0F172A]'
            }`}
          >
            <Truck className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Đơn Online &amp; Giao hàng ({onlineOrders.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('replies')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
              subTab === 'replies' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#64748B] hover:text-[#0F172A]'
            }`}
          >
            <MessageSquareText className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Kho mẫu tin nhắn ({quickReplies.length})</span>
          </button>
        </div>

        {subTab === 'orders' ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setConfigOpen(true)}
              className={`h-10 px-3.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                snapshot.store.deliverySettings?.onlineOpen === false
                  ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                  : 'border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100'
              }`}
            >
              <Link2 className="w-4 h-4" aria-hidden="true" />
              <span>Link Đặt Hàng Từ Xa</span>
              {snapshot.store.deliverySettings?.onlineOpen === false && (
                <span className="px-1.5 py-0.5 rounded bg-amber-200/80 text-[10px] font-bold">
                  Tạm ngưng
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={openCreateOrder}
              className="h-10 px-4 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Tạo đơn Online (Tách chat)</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={openNewReply}
            className="h-10 px-4 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Thêm mẫu tin nhắn</span>
          </button>
        )}
      </div>

      {/* TAB 1: ONLINE ORDERS & DELIVERY */}
      {subTab === 'orders' && (
        <>
          {/* Real-Time Orders From Customer Remote Link (#order) */}
          <section className="rounded-2xl border border-blue-200/80 bg-gradient-to-br from-blue-50/50 via-white to-slate-50/40 p-3.5 sm:p-4 space-y-3 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
                  <Truck className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-xs sm:text-sm font-bold text-[#0F172A]">
                    Đơn Đặt Từ Link Khách (Real-time · {activeRemoteOrders.length} đang xử lý)
                  </h3>
                  <p className="text-[11px] text-[#64748B]">
                    Tự động đồng bộ từ Link Đặt Hàng Từ Xa · Check-list lên món điện tử 1 chạm
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  const next = !historyOpen;
                  setHistoryOpen(next);
                  if (next && historyOrders.length === 0) {
                    void handleLoadRemoteHistory(20);
                  }
                }}
                className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                {historyOpen ? 'Ẩn lịch sử đơn khách' : 'Lịch sử đơn đã hoàn thành'}
              </button>
            </div>

            {activeRemoteOrders.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-white/80 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <span>Hiện chưa có đơn mới nào từ Link Khách đang chờ xử lý.</span>
                <button
                  type="button"
                  onClick={() => setConfigOpen(true)}
                  className="text-blue-600 font-bold hover:underline cursor-pointer"
                >
                  Lấy link / QR gửi khách ngay →
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {activeRemoteOrders.map((ord) => {
                  const isBusyCard = remoteBusyId === ord.id;
                  const progress = computeChecklistProgress(ord.items || []);
                  const statusChip =
                    ord.status === 'pending'
                      ? { label: 'Chờ quán xác nhận', cls: 'bg-amber-100 text-amber-800 border-amber-200' }
                      : ord.status === 'preparing'
                        ? { label: 'Đang lên món · Check-list', cls: 'bg-blue-100 text-blue-800 border-blue-200' }
                        : { label: ord.fulfillment === 'pickup' ? 'Sẵn sàng · Chờ lấy' : 'Đang đi giao', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' };

                  return (
                    <div
                      key={ord.id}
                      className="rounded-xl bg-white border border-slate-200 p-3.5 sm:p-4 space-y-3 shadow-2xs"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-xs font-extrabold text-[#0F172A]">
                              {ord.orderCode}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${statusChip.cls}`}
                            >
                              {statusChip.label}
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[10px] font-semibold inline-flex items-center gap-1">
                              {ord.fulfillment === 'pickup' ? (
                                <Store className="w-3 h-3" />
                              ) : (
                                <Truck className="w-3 h-3" />
                              )}
                              {ord.fulfillment === 'pickup' ? 'Tự đến lấy' : 'Giao tận nơi'}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 text-[10px] font-bold">
                              {ord.paymentMethod === 'vietqr' ? 'VietQR' : 'COD'}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-400 mt-1 tabular-nums">
                            {formatDateTime(ord.createdAt)}
                          </p>
                        </div>

                        <div className="text-right shrink-0">
                          <p className="text-sm sm:text-base font-extrabold font-mono text-blue-600 tabular-nums">
                            {formatVnd(ord.totalAmount)}
                          </p>
                          {ord.shippingFee > 0 && (
                            <p className="text-[10px] text-slate-400 tabular-nums">
                              Ship: {formatVnd(ord.shippingFee)}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Customer Info */}
                      <div className="rounded-lg bg-slate-50 border border-slate-100 px-3 py-2 text-xs space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-slate-900">{ord.customerName}</span>
                          {ord.customerPhone && (
                            <a
                              href={`tel:${ord.customerPhone}`}
                              className="inline-flex items-center gap-1 text-blue-600 font-bold tabular-nums hover:underline"
                            >
                              <Phone className="w-3 h-3" />
                              {ord.customerPhone}
                            </a>
                          )}
                        </div>
                        {ord.customerAddress && (
                          <p className="text-[11px] text-slate-600 flex items-start gap-1">
                            <MapPin className="w-3 h-3 mt-0.5 text-slate-400 shrink-0" />
                            <span>{ord.customerAddress}</span>
                          </p>
                        )}
                        {ord.voucherCode && (
                          <p className="text-[11px] font-semibold text-emerald-700">
                            Voucher: {ord.voucherCode}{' '}
                            {ord.discountAmount > 0 ? `(-${formatVnd(ord.discountAmount)})` : '(Miễn phí ship)'}
                          </p>
                        )}
                        {ord.orderNote && (
                          <p className="text-[11px] font-semibold text-amber-700">
                            Ghi chú khách: {ord.orderNote}
                          </p>
                        )}
                        {ord.status === 'delivering' && (ord.shipperName || ord.shipperPhone) && (
                          <p className="text-[11px] font-semibold text-blue-700">
                            Shipper: {ord.shipperName || 'Nhân viên'}
                            {ord.shipperPhone ? ` · ${ord.shipperPhone}` : ''}
                          </p>
                        )}
                      </div>

                      {/* Electronic Prep Check-list */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-bold text-slate-700 flex items-center gap-1">
                            <ChefHat className="w-3.5 h-3.5 text-blue-600" />
                            Check-list lên món ({ord.items.length} dòng)
                          </span>
                          <span
                            className={`font-bold tabular-nums ${
                              progress.doneCount === progress.totalCount && progress.totalCount > 0
                                ? 'text-emerald-600'
                                : 'text-blue-600'
                            }`}
                          >
                            Đã chuẩn bị {progress.doneCount}/{progress.totalCount} món
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className={`h-full transition-all duration-300 ${
                              progress.doneCount === progress.totalCount && progress.totalCount > 0
                                ? 'bg-emerald-500'
                                : 'bg-blue-600'
                            }`}
                            style={{ width: `${progress.percent}%` }}
                          />
                        </div>

                        <div className="space-y-1.5">
                          {(ord.items || []).map((line) => {
                            const isChecked = Boolean(line.checked);
                            return (
                              <button
                                key={line.lineId}
                                type="button"
                                onClick={() => handleToggleRemoteCheck(ord, line.lineId, !isChecked)}
                                className={`w-full text-left rounded-lg border px-2.5 py-2 flex items-start gap-2.5 transition cursor-pointer ${
                                  isChecked
                                    ? 'bg-emerald-50/70 border-emerald-200'
                                    : 'bg-white border-slate-200 hover:border-blue-300'
                                }`}
                              >
                                {isChecked ? (
                                  <CheckSquare className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                                ) : (
                                  <Square className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                                )}
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-baseline justify-between gap-2">
                                    <span
                                      className={`text-xs font-bold ${
                                        isChecked ? 'line-through text-slate-500' : 'text-slate-900'
                                      }`}
                                    >
                                      {line.quantity}x {line.menuItemName}
                                    </span>
                                    <span className="text-[11px] font-mono text-slate-500 tabular-nums shrink-0">
                                      {formatVnd(line.lineTotal)}
                                    </span>
                                  </div>
                                  <div className="flex flex-wrap gap-1 mt-1">
                                    {line.isDrink && (
                                      <>
                                        <span className="px-1.5 py-0.5 rounded bg-blue-50 border border-blue-100 text-[10px] font-bold text-blue-800">
                                          Size {line.size}
                                        </span>
                                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-semibold text-slate-700">
                                          Đường {line.sugar}
                                        </span>
                                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-semibold text-slate-700">
                                          Đá {line.ice}
                                        </span>
                                      </>
                                    )}
                                    {line.toppings?.map((tp) => (
                                      <span
                                        key={tp.id}
                                        className="px-1.5 py-0.5 rounded bg-purple-50 border border-purple-100 text-[10px] font-bold text-purple-800"
                                      >
                                        +{tp.name}
                                      </span>
                                    ))}
                                    {line.note && (
                                      <span className="px-1.5 py-0.5 rounded bg-amber-100 border border-amber-200 text-[10px] font-bold text-amber-900">
                                        Lưu ý: {line.note}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* 1-Tap Sequential Actions */}
                      <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-2">
                        {ord.status === 'pending' && (
                          <button
                            type="button"
                            disabled={isBusyCard}
                            onClick={() => handleRemoteStatusStep(ord, 'preparing')}
                            className="flex-1 min-w-[140px] h-9 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <ChefHat className="w-3.5 h-3.5" />
                            Nhận đơn &amp; Lên món
                          </button>
                        )}

                        {ord.status === 'preparing' && (
                          <button
                            type="button"
                            disabled={isBusyCard}
                            onClick={() => {
                              if (ord.fulfillment === 'pickup') {
                                void handleRemoteStatusStep(ord, 'delivering');
                              } else {
                                setShipperModalOrder(ord);
                                setShipperNameInput('');
                                setShipperPhoneInput('');
                              }
                            }}
                            className="flex-1 min-w-[140px] h-9 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Truck className="w-3.5 h-3.5" />
                            {ord.fulfillment === 'pickup' ? 'Báo đã xong món' : 'Bắt đầu đi giao'}
                          </button>
                        )}

                        {ord.status === 'delivering' && (
                          <button
                            type="button"
                            disabled={isBusyCard}
                            onClick={() => handleRemoteStatusStep(ord, 'completed')}
                            className="flex-1 min-w-[140px] h-9 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Hoàn thành &amp; Thu tiền
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => openPublicOrderReceipt(ord)}
                          title="Xem hóa đơn Mẫu 2 / Tải ảnh PNG gửi khách"
                          className="h-9 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Receipt className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">Hóa đơn PNG</span>
                        </button>

                        <button
                          type="button"
                          disabled={isBusyCard}
                          onClick={() => {
                            setCancelModalOrder(ord);
                            setCancelReasonInput('');
                          }}
                          className="h-9 px-2.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Hủy
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Paginated Completed / Cancelled Remote Orders History */}
            {historyOpen && (
              <div className="pt-2 border-t border-slate-200/80 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800">
                    Lịch sử đơn đã hoàn thành / hủy ({historyOrders.length})
                  </span>
                  <button
                    type="button"
                    disabled={historyLoading}
                    onClick={() => handleLoadRemoteHistory(historyLimit + 20)}
                    className="text-xs font-bold text-blue-600 hover:underline cursor-pointer"
                  >
                    {historyLoading ? 'Đang tải...' : 'Tải thêm'}
                  </button>
                </div>

                {historyOrders.length === 0 ? (
                  <p className="text-xs text-slate-500 py-2">
                    {historyLoading ? 'Đang tải lịch sử...' : 'Chưa có đơn hoàn thành/hủy nào.'}
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {historyOrders.map((h) => (
                      <div
                        key={h.id}
                        className="rounded-xl bg-white border border-slate-200 p-3 flex items-start justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono font-bold text-slate-900">{h.orderCode}</span>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                h.status === 'completed'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-rose-50 text-rose-700'
                              }`}
                            >
                              {h.status === 'completed' ? 'Hoàn thành' : 'Đã hủy'}
                            </span>
                            {h.rating && (
                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 font-bold text-[10px]">
                                <Star className="w-3 h-3 fill-amber-400 text-amber-500" />
                                {h.rating}/5
                              </span>
                            )}
                          </div>
                          <p className="text-slate-700 font-semibold truncate">
                            {h.customerName} · {h.customerPhone}
                          </p>
                          {h.feedback && (
                            <p className="text-[11px] italic text-slate-600">“{h.feedback}”</p>
                          )}
                          {h.cancelReason && h.status === 'cancelled' && (
                            <p className="text-[11px] text-rose-600">Lý do: {h.cancelReason}</p>
                          )}
                          <p className="text-[10px] text-slate-400 tabular-nums">
                            {formatDateTime(h.createdAt)}
                          </p>
                        </div>
                        <div className="text-right shrink-0 space-y-1.5">
                          <p className="font-mono font-bold text-slate-900 tabular-nums">
                            {formatVnd(h.totalAmount)}
                          </p>
                          <button
                            type="button"
                            onClick={() => openPublicOrderReceipt(h)}
                            className="px-2 py-1 rounded border border-slate-200 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                          >
                            Hóa đơn PNG
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* 4 KPI cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <p className="text-xs text-[#64748B]">Chờ xác nhận</p>
              <p className="mt-1.5 text-xl font-bold font-mono tabular-nums text-[#D97706]">
                {kpis.pendingCount}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <p className="text-xs text-[#64748B]">Đang giao hàng</p>
              <p className="mt-1.5 text-xl font-bold font-mono tabular-nums text-[#2563EB]">
                {kpis.shippingCount}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <p className="text-xs text-[#64748B]">COD đang chờ thu</p>
              <p className="mt-1.5 text-xl font-bold font-mono tabular-nums text-[#0F172A]">
                {formatVnd(kpis.shippingCodTotal)}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <p className="text-xs text-[#64748B]">Đơn hoàn thành</p>
              <p className="mt-1.5 text-xl font-bold font-mono tabular-nums text-[#059669]">
                {kpis.completedCount}
              </p>
            </div>
          </div>

          {/* Status Filter + Search */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0">
              <div className="inline-flex p-1 bg-slate-100 rounded-xl border border-slate-200/70">
                {[
                  { id: 'all', label: 'Tất cả' },
                  { id: 'pending', label: 'Chờ xác nhận' },
                  { id: 'shipping', label: 'Đang giao (Chờ COD)' },
                  { id: 'completed', label: 'Hoàn thành' },
                  { id: 'cancelled', label: 'Đã hủy/Hoàn' },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setStatusFilter(f.id as typeof statusFilter)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                      statusFilter === f.id
                        ? 'bg-white text-[#0F172A] shadow-xs'
                        : 'text-[#64748B] hover:text-[#0F172A]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="relative flex-1 lg:max-w-xs">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
              <input
                type="search"
                aria-label="Tìm mã đơn, tên khách, SĐT, mã vận đơn"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm mã đơn, SĐT, mã vận đơn..."
                className="w-full h-10 pl-9 pr-3 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
              />
            </div>
          </div>

          {filteredOrders.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <Package className="w-8 h-8 text-slate-300 mx-auto" aria-hidden="true" />
              <p className="text-sm font-semibold text-[#0F172A]">Chưa có đơn Online / Giao hàng nào</p>
              <p className="text-xs text-[#64748B] max-w-md mx-auto">
                Bấm &ldquo;Tạo đơn Online (Tách chat)&rdquo; để dán tin nhắn khách từ Facebook/Zalo, tự tách Tên + SĐT + Địa chỉ và xuất ảnh hóa đơn PNG gửi khách 1 chạm.
              </p>
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] uppercase tracking-wider text-[#64748B] font-semibold">
                        <th className="py-3 px-4">Mã đơn &amp; Kênh</th>
                        <th className="py-3 px-4">Khách hàng &amp; Địa chỉ</th>
                        <th className="py-3 px-4">Vận chuyển</th>
                        <th className="py-3 px-4 text-right">Thu hộ (COD)</th>
                        <th className="py-3 px-4">Trạng thái</th>
                        <th className="py-3 px-4 text-right">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredOrders.map((ord) => {
                        const del = ord.delivery;
                        const status: OnlineDeliveryStatus =
                          del?.deliveryStatus ||
                          (ord.status === 'paid' ? 'completed' : ord.status === 'cancelled' ? 'cancelled' : 'pending');
                        const sMeta = STATUS_META[status];
                        return (
                          <tr key={ord.id} className="hover:bg-slate-50/70 transition-colors">
                            <td className="py-3.5 px-4 whitespace-nowrap">
                              <p className="font-mono font-bold text-[#0F172A]">{ord.orderCode}</p>
                              <div className="flex items-center gap-1.5 mt-0.5">
                                <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-semibold">
                                  {getChannelLabel(del?.onlineChannel)}
                                </span>
                                <span className="text-[10px] font-mono text-[#64748B]">
                                  {formatDateTime(ord.createdAt)}
                                </span>
                              </div>
                            </td>
                            <td className="py-3.5 px-4 max-w-[260px]">
                              <p className="font-semibold text-[#0F172A]">
                                {ord.customerName || 'Khách Online'}{' '}
                                <span className="font-mono text-[#2563EB] font-normal">
                                  {ord.customerPhone || ''}
                                </span>
                              </p>
                              {del?.address && (
                                <p className="text-[11px] text-[#64748B] line-clamp-1 mt-0.5">{del.address}</p>
                              )}
                            </td>
                            <td className="py-3.5 px-4 whitespace-nowrap">
                              <p className="font-semibold text-slate-700">{getCarrierLabel(del?.carrier)}</p>
                              <p className="text-[11px] font-mono text-[#64748B] tabular-nums">
                                Ship: {formatVnd(del?.shippingFee || 0)}
                                {del?.trackingCode ? ` · ${del.trackingCode}` : ''}
                              </p>
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono font-bold tabular-nums text-[#0F172A] whitespace-nowrap">
                              {formatVnd(ord.totalAmount)}
                            </td>
                            <td className="py-3.5 px-4 whitespace-nowrap">
                              <span className={`inline-flex px-2 py-0.5 rounded-md text-[11px] font-semibold ${sMeta.cls}`}>
                                {sMeta.label}
                              </span>
                            </td>
                            <td className="py-3.5 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                {status === 'pending' && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => handleTransitionStatus(ord, 'shipping')}
                                    className="h-8 px-2.5 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white font-semibold inline-flex items-center gap-1"
                                  >
                                    <Truck className="w-3.5 h-3.5" aria-hidden="true" />
                                    <span>Giao hàng</span>
                                  </button>
                                )}
                                {(status === 'pending' || status === 'shipping') && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => handleTransitionStatus(ord, 'completed')}
                                    className="h-8 px-2.5 rounded-lg bg-[#059669] hover:bg-emerald-700 text-white font-semibold inline-flex items-center gap-1"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                                    <span>Hoàn thành</span>
                                  </button>
                                )}
                                {(status === 'pending' || status === 'shipping') && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => handleTransitionStatus(ord, 'cancelled')}
                                    aria-label={`Hủy đơn ${ord.orderCode}`}
                                    className="w-8 h-8 rounded-lg border border-slate-200 hover:bg-[#FFF1F2] hover:text-[#E11D48] text-slate-500 flex items-center justify-center"
                                  >
                                    <XCircle className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    setReceiptData({
                                      order: ord,
                                      items: snapshot.orderItems.filter((it) => it.orderId === ord.id),
                                    })
                                  }
                                  className="h-8 px-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-[#0F172A] font-semibold inline-flex items-center gap-1"
                                >
                                  <Receipt className="w-3.5 h-3.5 text-[#2563EB]" aria-hidden="true" />
                                  <span>Hóa đơn / PNG</span>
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
                {filteredOrders.map((ord) => {
                  const del = ord.delivery;
                  const status: OnlineDeliveryStatus =
                    del?.deliveryStatus ||
                    (ord.status === 'paid' ? 'completed' : ord.status === 'cancelled' ? 'cancelled' : 'pending');
                  const sMeta = STATUS_META[status];
                  return (
                    <div
                      key={ord.id}
                      className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-mono text-xs font-bold text-[#0F172A]">{ord.orderCode}</span>
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-semibold">
                              {getChannelLabel(del?.onlineChannel)}
                            </span>
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${sMeta.cls}`}>
                              {sMeta.label}
                            </span>
                          </div>
                          <p className="text-sm font-bold text-[#0F172A] mt-1">
                            {ord.customerName || 'Khách Online'}
                          </p>
                          <p className="text-xs font-mono text-[#2563EB] flex items-center gap-1">
                            <Phone className="w-3 h-3" aria-hidden="true" />
                            <span>{ord.customerPhone || '—'}</span>
                          </p>
                          {del?.address && (
                            <p className="text-[11px] text-[#64748B] mt-0.5 flex items-start gap-1">
                              <MapPin className="w-3 h-3 shrink-0 mt-0.5" aria-hidden="true" />
                              <span>{del.address}</span>
                            </p>
                          )}
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-[10px] text-[#64748B]">COD</p>
                          <p className="text-sm font-mono font-bold tabular-nums text-[#0F172A]">
                            {formatVnd(ord.totalAmount)}
                          </p>
                          <p className="text-[10px] text-[#64748B] mt-0.5">
                            {getCarrierLabel(del?.carrier)}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-slate-100">
                        {status === 'pending' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleTransitionStatus(ord, 'shipping')}
                            className="flex-1 h-9 px-2.5 rounded-lg bg-[#2563EB] text-white text-xs font-semibold"
                          >
                            Giao hàng
                          </button>
                        )}
                        {(status === 'pending' || status === 'shipping') && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleTransitionStatus(ord, 'completed')}
                            className="flex-1 h-9 px-2.5 rounded-lg bg-[#059669] text-white text-xs font-semibold"
                          >
                            Hoàn thành
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setReceiptData({
                              order: ord,
                              items: snapshot.orderItems.filter((it) => it.orderId === ord.id),
                            })
                          }
                          className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-[#0F172A] text-xs font-semibold inline-flex items-center gap-1"
                        >
                          <Receipt className="w-3.5 h-3.5 text-[#2563EB]" aria-hidden="true" />
                          <span>Hóa đơn</span>
                        </button>
                        {(status === 'pending' || status === 'shipping') && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleTransitionStatus(ord, 'cancelled')}
                            aria-label={`Hủy đơn ${ord.orderCode}`}
                            className="w-9 h-9 rounded-lg border border-rose-200 bg-[#FFF1F2] text-[#E11D48] flex items-center justify-center"
                          >
                            <XCircle className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </>
      )}

      {/* TAB 2: QUICK REPLIES LIBRARY */}
      {subTab === 'replies' && (
        <div className="space-y-4">
          <div className="overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0">
            <div className="inline-flex p-1 bg-slate-100 rounded-xl border border-slate-200/70">
              {QUICK_REPLY_CATEGORIES.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setReplyCatFilter(c.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                    replyCatFilter === c.id
                      ? 'bg-white text-[#0F172A] shadow-xs'
                      : 'text-[#64748B] hover:text-[#0F172A]'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filteredReplies.map((r) => {
              const catLabel = QUICK_REPLY_CATEGORIES.find((c) => c.id === r.category)?.label || 'Khác';
              const isCopied = copiedReplyId === r.id;
              return (
                <div
                  key={r.id}
                  className="bg-white border border-slate-200 rounded-xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-bold text-[#0F172A]">{r.title}</h3>
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-[#64748B] text-[10px] font-semibold">
                          {catLabel}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditReply(r)}
                          aria-label={`Sửa mẫu ${r.title}`}
                          className="w-7 h-7 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-500 flex items-center justify-center"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleDeleteReply(r.id)}
                          aria-label={`Xóa mẫu ${r.title}`}
                          className="w-7 h-7 rounded-lg border border-slate-200 hover:bg-[#FFF1F2] hover:text-[#E11D48] text-slate-500 flex items-center justify-center"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-line">{r.content}</p>
                  </div>

                  <div className="pt-2 border-t border-slate-100 flex justify-end">
                    <button
                      type="button"
                      onClick={() => handleCopyReply(r)}
                      className={`h-9 px-3.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                        isCopied
                          ? 'bg-[#ECFDF5] text-[#059669] border border-emerald-200'
                          : 'bg-[#0F172A] hover:bg-slate-800 text-white'
                      }`}
                    >
                      {isCopied ? (
                        <>
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Đã copy tin nhắn</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Copy 1 chạm</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* CREATE ONLINE ORDER MODAL (WITH SMART FB/ZALO CHAT PARSER) */}
      {createOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-[80] flex items-center justify-center p-3 sm:p-4 bg-slate-900/55 backdrop-blur-xs">
          <form
            onSubmit={handleCreateOnlineOrder}
            className="w-full max-w-3xl bg-white border border-slate-200 rounded-xl shadow-[0_16px_48px_rgba(15,23,42,0.2)] max-h-[92vh] flex flex-col overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-800 bg-[#0F172A] text-white flex items-center justify-between gap-2 shrink-0">
              <div>
                <h3 className="text-[15px] font-bold">Tạo Đơn Online &amp; Giao hàng (Tách chat thông minh)</h3>
                <p className="text-[11px] text-slate-300">
                  Dán tin nhắn từ Facebook / Zalo để tự động nhận diện Tên, SĐT, Địa chỉ &amp; xuất hóa đơn PNG gửi khách
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label="Đóng"
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
              {/* Smart Chat Parser Box */}
              <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="chat-paste" className="text-xs font-bold text-[#0F172A] flex items-center gap-1.5">
                    <ClipboardPaste className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
                    <span>Dán tin nhắn khách từ Facebook / Zalo</span>
                  </label>
                  <button
                    type="button"
                    onClick={handleParseChat}
                    className="h-8 px-3 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
                  >
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Tách thông tin tự động</span>
                  </button>
                </div>
                <textarea
                  id="chat-paste"
                  rows={2}
                  value={rawChatText}
                  onChange={(e) => setRawChatText(e.target.value)}
                  placeholder="VD: Chị Lan 0912345678 giao 45 Nguyễn Huệ Q1 lấy 2 trà đào ít đường + 1 cà phê muối"
                  className="w-full p-2.5 text-xs bg-white border border-blue-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                />
              </div>

              {/* Customer Info */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-4">
                  <label htmlFor="onl-name" className="block text-xs font-semibold text-slate-700 mb-1">
                    Tên người nhận
                  </label>
                  <input
                    id="onl-name"
                    type="text"
                    value={cusName}
                    onChange={(e) => setCusName(e.target.value)}
                    placeholder="VD: Chị Lan"
                    className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
                <div className="sm:col-span-4">
                  <label htmlFor="onl-phone" className="block text-xs font-semibold text-slate-700 mb-1">
                    Số điện thoại
                  </label>
                  <input
                    id="onl-phone"
                    type="tel"
                    value={cusPhone}
                    onChange={(e) => setCusPhone(e.target.value)}
                    placeholder="09xxxxxxxx"
                    className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
                <div className="sm:col-span-4">
                  <label htmlFor="onl-channel" className="block text-xs font-semibold text-slate-700 mb-1">
                    Kênh đặt hàng
                  </label>
                  <select
                    id="onl-channel"
                    value={channel}
                    onChange={(e) => {
                      const nextCh = e.target.value as OnlineChannel;
                      setChannel(nextCh);
                      if (nextCh === 'grab_shopee' && priceTier === 'takeaway') {
                        handleChangePriceTier('grabfood');
                      } else if (nextCh !== 'grab_shopee' && priceTier !== 'takeaway') {
                        handleChangePriceTier('takeaway');
                      }
                    }}
                    className="w-full h-10 px-3 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-[#2563EB]"
                  >
                    {ONLINE_CHANNELS.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {matchedExistingCustomer && (
                <div className="px-3 py-2 rounded-lg bg-[#ECFDF5] border border-emerald-200 text-xs text-[#059669] flex items-center justify-between gap-2">
                  <span>
                    Khách quen trên CRM: <strong>{matchedExistingCustomer.name}</strong> ({matchedExistingCustomer.visitCount} đơn cũ · {matchedExistingCustomer.points} điểm)
                  </span>
                  {matchedExistingCustomer.address && !cusAddress.trim() && (
                    <button
                      type="button"
                      onClick={() => setCusAddress(matchedExistingCustomer.address || '')}
                      className="underline font-semibold shrink-0"
                    >
                      Điền địa chỉ cũ
                    </button>
                  )}
                </div>
              )}

              <div>
                <label htmlFor="onl-addr" className="block text-xs font-semibold text-slate-700 mb-1">
                  Địa chỉ giao hàng
                </label>
                <input
                  id="onl-addr"
                  type="text"
                  value={cusAddress}
                  onChange={(e) => setCusAddress(e.target.value)}
                  placeholder="Số nhà, tên đường, phường, quận..."
                  className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                />
              </div>

              {/* Pick Menu Items */}
              <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold text-[#0F172A]">Chọn món trong đơn</p>
                  <div className="flex items-center gap-1 flex-wrap">
                    {(
                      [
                        { id: 'takeaway', label: 'Giá quán' },
                        { id: 'grabfood', label: 'GrabFood' },
                        { id: 'shopeefood', label: 'ShopeeFood' },
                        { id: 'befood', label: 'BeFood' },
                      ] as Array<{ id: SalesChannel; label: string }>
                    ).map((tier) => (
                      <button
                        key={tier.id}
                        type="button"
                        onClick={() => handleChangePriceTier(tier.id)}
                        className={`px-2 py-1 rounded-md border text-[11px] font-semibold transition-colors ${
                          priceTier === tier.id
                            ? 'bg-[#0F172A] text-white border-[#0F172A]'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {tier.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex gap-2">
                  <select
                    aria-label="Chọn món từ thực đơn"
                    value={pickMenuId}
                    onChange={(e) => setPickMenuId(e.target.value)}
                    className="flex-1 min-w-0 h-10 px-3 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-[#2563EB]"
                  >
                    {snapshot.menuItems.map((m) => {
                      const tierPrice = resolveMenuItemPriceForChannel(m, priceTier);
                      return (
                        <option key={m.id} value={m.id}>
                          {m.name} — {formatVnd(tierPrice)}
                          {tierPrice !== m.price ? ` (Quán: ${formatVnd(m.price)})` : ''}
                        </option>
                      );
                    })}
                  </select>
                  <button
                    type="button"
                    onClick={handleAddMenuLine}
                    className="h-10 px-3.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold whitespace-nowrap shrink-0"
                  >
                    + Thêm món
                  </button>
                </div>

                {draftLines.length > 0 && (
                  <div className="rounded-lg border border-slate-200 bg-white divide-y divide-slate-100">
                    {draftLines.map((l, idx) => (
                      <div key={l.menuItem.id} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <p className="font-semibold text-[#0F172A] truncate">{l.menuItem.name}</p>
                          <p className="text-[11px] font-mono text-[#64748B] tabular-nums">
                            {formatVnd(l.unitPrice)} / {l.menuItem.unit || 'Món'}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleAdjustDraftQty(idx, -1)}
                            aria-label={`Giảm ${l.menuItem.name}`}
                            className="w-7 h-7 rounded-md border border-slate-200 flex items-center justify-center"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="w-6 text-center font-mono font-bold tabular-nums">{l.quantity}</span>
                          <button
                            type="button"
                            onClick={() => handleAdjustDraftQty(idx, 1)}
                            aria-label={`Tăng ${l.menuItem.name}`}
                            className="w-7 h-7 rounded-md border border-slate-200 flex items-center justify-center"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                          <span className="w-20 text-right font-mono font-bold tabular-nums text-[#0F172A]">
                            {formatVnd(l.unitPrice * l.quantity)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Delivery Carrier, Shipping Fee, Tracking, Discount & Note */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label htmlFor="onl-carrier" className="block text-xs font-semibold text-slate-700 mb-1">
                    Đơn vị giao
                  </label>
                  <select
                    id="onl-carrier"
                    value={carrier}
                    onChange={(e) => setCarrier(e.target.value as DeliveryCarrier)}
                    className="w-full h-10 px-2.5 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    {DELIVERY_CARRIERS.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="onl-ship" className="block text-xs font-semibold text-slate-700 mb-1">
                    Phí ship (VNĐ)
                  </label>
                  <input
                    id="onl-ship"
                    type="number"
                    min={0}
                    step={1000}
                    value={shippingFee}
                    onChange={(e) => setShippingFee(e.target.value)}
                    className="w-full h-10 px-3 text-xs font-mono tabular-nums border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="onl-disc" className="block text-xs font-semibold text-slate-700 mb-1">
                    Giảm giá (VNĐ)
                  </label>
                  <input
                    id="onl-disc"
                    type="number"
                    min={0}
                    step={1000}
                    value={discountAmount}
                    onChange={(e) => setDiscountAmount(e.target.value)}
                    className="w-full h-10 px-3 text-xs font-mono tabular-nums border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="onl-track" className="block text-xs font-semibold text-slate-700 mb-1">
                    Mã vận đơn
                  </label>
                  <input
                    id="onl-track"
                    type="text"
                    value={trackingCode}
                    onChange={(e) => setTrackingCode(e.target.value.toUpperCase())}
                    placeholder="Tùy chọn"
                    className="w-full h-10 px-3 text-xs font-mono uppercase border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="onl-note" className="block text-xs font-semibold text-slate-700 mb-1">
                  Ghi chú đơn hàng / yêu cầu từ khách
                </label>
                <input
                  id="onl-note"
                  type="text"
                  value={orderNote}
                  onChange={(e) => setOrderNote(e.target.value)}
                  placeholder="VD: Giao trước 11h30, ít đá, để riêng trân châu..."
                  className="w-full h-10 px-3 text-xs border border-slate-200 rounded-lg"
                />
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-[#F8FAFC] flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="text-xs">
                <span className="text-[#64748B]">Tổng thu COD (gồm ship): </span>
                <strong className="text-lg font-mono font-bold tabular-nums text-[#0F172A]">
                  {formatVnd(draftTotalCod)}
                </strong>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="h-10 px-4 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="h-10 px-5 rounded-lg bg-[#0F172A] hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold"
                >
                  {busy ? 'Đang tạo...' : 'Lưu đơn & Xem hóa đơn'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* ADD / EDIT QUICK REPLY MODAL */}
      {replyModalOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-xs">
          <form
            onSubmit={handleSaveReply}
            className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4 shadow-[0_16px_48px_rgba(15,23,42,0.18)]"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-bold text-[#0F172A]">
                {editingReply ? 'Chỉnh sửa mẫu tin nhắn' : 'Thêm mẫu tin nhắn trả lời nhanh'}
              </h3>
              <button type="button" onClick={() => setReplyModalOpen(false)} aria-label="Đóng" className="p-1 rounded-lg text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="qr-title" className="block text-xs font-semibold text-slate-700 mb-1">
                  Tiêu đề mẫu
                </label>
                <input
                  id="qr-title"
                  type="text"
                  value={replyTitle}
                  onChange={(e) => setReplyTitle(e.target.value)}
                  placeholder="VD: Báo freeship đơn > 100k"
                  className="w-full h-10 px-3 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="qr-cat" className="block text-xs font-semibold text-slate-700 mb-1">
                  Phân loại
                </label>
                <select
                  id="qr-cat"
                  value={replyCat}
                  onChange={(e) => setReplyCat(e.target.value as QuickReplyCategory)}
                  className="w-full h-10 px-3 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="greeting">Chào khách</option>
                  <option value="shipping">Báo giá ship</option>
                  <option value="confirm">Xác nhận đơn</option>
                  <option value="review">Xin đánh giá</option>
                  <option value="other">Khác</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="qr-content" className="block text-xs font-semibold text-slate-700 mb-1">
                Nội dung tin nhắn (copy dán 1 chạm)
              </label>
              <textarea
                id="qr-content"
                rows={4}
                value={replyContent}
                onChange={(e) => setReplyContent(e.target.value)}
                placeholder="Nhập câu trả lời mẫu cho nhân viên chốt đơn..."
                className="w-full p-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setReplyModalOpen(false)}
                className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={busy}
                className="h-10 px-5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold"
              >
                {busy ? 'Đang lưu...' : 'Lưu mẫu'}
              </button>
            </div>
          </form>
        </div>
      )}

      {receiptData && (
        <ThermalReceiptModal
          order={receiptData.order}
          items={receiptData.items}
          store={snapshot.store}
          onClose={() => setReceiptData(null)}
        />
      )}

      {configOpen && (
        <RemoteOrderConfigModal
          store={snapshot.store}
          onClose={() => setConfigOpen(false)}
          onNotify={(type, msg) => onNotify(type, msg)}
        />
      )}

      {/* Popup nhập Shipper tùy chọn khi bấm [Bắt đầu đi giao] */}
      {shipperModalOrder && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-xs"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Bắt đầu đi giao đơn {shipperModalOrder.orderCode}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Khách sẽ lập tức nhận thông báo + chuông báo trên màn hình theo dõi
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShipperModalOrder(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Tên người giao (không bắt buộc)
                </label>
                <input
                  type="text"
                  value={shipperNameInput}
                  onChange={(e) => setShipperNameInput(e.target.value)}
                  placeholder="VD: Anh Nam / Shipper Ahamove"
                  className="w-full h-10 px-3 text-xs border border-slate-200 rounded-xl focus:outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  SĐT liên hệ người giao (tùy chọn)
                </label>
                <input
                  type="tel"
                  value={shipperPhoneInput}
                  onChange={(e) => setShipperPhoneInput(e.target.value)}
                  placeholder="VD: 0909..."
                  className="w-full h-10 px-3 text-xs border border-slate-200 rounded-xl tabular-nums focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={remoteBusyId === shipperModalOrder.id}
                onClick={async () => {
                  const target = shipperModalOrder;
                  setShipperModalOrder(null);
                  await handleRemoteStatusStep(target, 'delivering');
                }}
                className="px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Bỏ qua &amp; Giao ngay
              </button>
              <button
                type="button"
                disabled={remoteBusyId === shipperModalOrder.id}
                onClick={async () => {
                  const target = shipperModalOrder;
                  const meta = {
                    shipperName: shipperNameInput.trim() || undefined,
                    shipperPhone: shipperPhoneInput.trim() || undefined,
                  };
                  setShipperModalOrder(null);
                  await handleRemoteStatusStep(target, 'delivering', meta);
                }}
                className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Truck className="w-3.5 h-3.5" />
                Xác nhận đi giao
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Popup chọn / nhập lý do Hủy đơn */}
      {cancelModalOrder && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-xs"
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!cancelReasonInput.trim()) {
                onNotify('warning', 'Vui lòng chọn hoặc nhập lý do hủy đơn để hiển thị cho khách.');
                return;
              }
              const target = cancelModalOrder;
              const reason = cancelReasonInput.trim();
              setCancelModalOrder(null);
              await handleRemoteStatusStep(target, 'cancelled', { cancelReason: reason });
            }}
            className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-rose-800">
                Hủy đơn {cancelModalOrder.orderCode}
              </h3>
              <button
                type="button"
                onClick={() => setCancelModalOrder(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {[
                'Quán đang quá tải',
                'Tạm hết nguyên liệu / món',
                'Ngoài phạm vi giao hàng',
                'Không liên hệ được khách',
                'Khách báo hủy nhầm đơn',
              ].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setCancelReasonInput(preset)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border cursor-pointer ${
                    cancelReasonInput === preset
                      ? 'bg-rose-600 border-rose-600 text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Lý do hiển thị cho khách *
              </label>
              <input
                type="text"
                value={cancelReasonInput}
                onChange={(e) => setCancelReasonInput(e.target.value)}
                placeholder="Nhập lý do hủy đơn..."
                className="w-full h-10 px-3 text-xs border border-slate-200 rounded-xl focus:outline-none focus:border-rose-500"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setCancelModalOrder(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
              >
                Đóng
              </button>
              <button
                type="submit"
                disabled={remoteBusyId === cancelModalOrder.id}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                Xác nhận hủy đơn
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
