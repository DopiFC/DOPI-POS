import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Award,
  BookOpen,
  Download,
  History,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Receipt,
  Search,
  Star,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { dopiBackend } from '../services/backend';
import type {
  CustomerGroup,
  CustomerProfile,
  CustomerReview,
  Order,
  OrderItem,
  PublicOrder,
  StoreSnapshot,
} from '../types/pos';
import {
  buildCsvContent,
  downloadCsvFile,
  formatDateTime,
  formatVnd,
  generateNextCode,
  normalizePhone,
  resolveLoyaltyConfig,
} from '../utils/posMath';
import { ThermalReceiptModal } from './ThermalReceipt';

interface CustomersViewProps {
  snapshot: StoreSnapshot;
  onNotify: (kind: 'success' | 'info' | 'warning' | 'error' | 'order', title: string, description?: string) => void;
}

const GROUP_META: Record<CustomerGroup, { label: string; cls: string }> = {
  retail: { label: 'Khách lẻ', cls: 'bg-slate-100 text-slate-700' },
  regular: { label: 'Khách quen', cls: 'bg-blue-50 text-[#2563EB]' },
  vip: { label: 'Khách VIP', cls: 'bg-[#FFFBEB] text-[#D97706]' },
  wholesale: { label: 'Khách sỉ', cls: 'bg-[#ECFDF5] text-[#059669]' },
};

const GROUP_OPTIONS: Array<{ id: 'all' | CustomerGroup; label: string }> = [
  { id: 'all', label: 'Tất cả' },
  { id: 'retail', label: 'Khách lẻ' },
  { id: 'regular', label: 'Khách quen' },
  { id: 'vip', label: 'Khách VIP' },
  { id: 'wholesale', label: 'Khách sỉ' },
];

export function CustomersView({ snapshot, onNotify }: CustomersViewProps) {
  const [search, setSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState<'all' | CustomerGroup>('all');
  const [busy, setBusy] = useState(false);

  // Add/Edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CustomerProfile | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [group, setGroup] = useState<CustomerGroup>('retail');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');

  // Detail modal + invoice preview + remote order reviews
  const [detailCustomer, setDetailCustomer] = useState<CustomerProfile | null>(null);
  const [receiptData, setReceiptData] = useState<{ order: Order; items: OrderItem[] } | null>(null);
  const [remoteHistory, setRemoteHistory] = useState<PublicOrder[]>([]);

  useEffect(() => {
    let active = true;
    dopiBackend
      .loadPublicOrderHistoryPage(snapshot.store.id, { limitCount: 100 })
      .then((list) => {
        if (active) setRemoteHistory(list);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [snapshot.store.id, snapshot.orders.length]);

  const activeLoyaltyRewards = useMemo(() => {
    const cfg = resolveLoyaltyConfig(snapshot.store.loyaltyConfig);
    if (!cfg.enabled) return [];
    return (cfg.rewards || []).filter((r) => r.active).sort((a, b) => a.pointsRequired - b.pointsRequired);
  }, [snapshot.store.loyaltyConfig]);

  // Enrich each customer with live orders, unpaid debts, and remote reviews
  const enrichedCustomers = useMemo(() => {
    const reviewsByPhone = new Map<string, CustomerReview[]>();
    for (const ro of remoteHistory) {
      if (!ro.rating) continue;
      const p = normalizePhone(ro.customerPhone || '');
      if (p.length < 7) continue;
      const arr = reviewsByPhone.get(p) || [];
      arr.push({
        orderId: ro.id,
        orderCode: ro.orderCode,
        rating: ro.rating,
        feedback: ro.feedback,
        createdAt: ro.ratedAt || ro.completedAt || ro.updatedAt,
      });
      reviewsByPhone.set(p, arr);
    }

    return snapshot.customers.map((c) => {
      const cleanPhone = normalizePhone(c.phone || c.id);
      const matchedOrders = snapshot.orders
        .filter((o) => {
          if (o.status === 'cancelled') return false;
          if (o.customerId && o.customerId === c.id) return true;
          const oPhone = normalizePhone(o.customerPhone || '');
          return cleanPhone.length >= 7 && oPhone === cleanPhone;
        })
        .sort((a, b) => (b.paidAt || b.createdAt) - (a.paidAt || a.createdAt));

      const paidMatched = matchedOrders.filter((o) => o.status === 'paid');
      const liveSpent = paidMatched.reduce((sum, o) => sum + (o.totalAmount || 0), 0);

      const unpaidDebt = snapshot.debts
        .filter((d) => {
          if (d.status !== 'unpaid') return false;
          const dPhone = normalizePhone(d.customerPhone || '');
          return cleanPhone.length >= 7 && dPhone === cleanPhone;
        })
        .reduce((sum, d) => sum + Math.max(0, d.amount - (d.paidAmount || 0)), 0);

      const latestOrderTs = matchedOrders[0] ? matchedOrders[0].paidAt || matchedOrders[0].createdAt : 0;

      const remoteReviews = reviewsByPhone.get(cleanPhone) || [];
      const mergedMap = new Map<string, CustomerReview>();
      for (const r of c.recentReviews || []) mergedMap.set(r.orderId, r);
      for (const r of remoteReviews) mergedMap.set(r.orderId, r);
      const reviews = Array.from(mergedMap.values()).sort((a, b) => b.createdAt - a.createdAt);
      const ratingCount = Math.max(c.ratingCount || 0, reviews.length);
      const avgRating =
        reviews.length > 0
          ? Math.round((reviews.reduce((s, r) => s + r.rating, 0) / reviews.length) * 10) / 10
          : c.avgRating || 0;

      return {
        customer: c,
        matchedOrders,
        orderCount: Math.max(c.visitCount || 0, paidMatched.length),
        totalSpent: Math.max(c.totalSpent || 0, liveSpent),
        unpaidDebt,
        lastVisitAt: Math.max(c.lastVisitAt || 0, latestOrderTs),
        reviews,
        ratingCount,
        avgRating,
      };
    });
  }, [snapshot.customers, snapshot.orders, snapshot.debts, remoteHistory]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedCustomers.filter(({ customer }) => {
      const cGroup = customer.group || 'retail';
      if (groupFilter !== 'all' && cGroup !== groupFilter) return false;
      if (!q) return true;
      return (
        customer.name.toLowerCase().includes(q) ||
        customer.phone.toLowerCase().includes(q) ||
        (customer.code || '').toLowerCase().includes(q) ||
        (customer.address || '').toLowerCase().includes(q)
      );
    });
  }, [enrichedCustomers, search, groupFilter]);

  const kpis = useMemo(() => {
    const totalCount = enrichedCustomers.length;
    const loyalCount = enrichedCustomers.filter(
      (e) => e.customer.group === 'vip' || e.customer.group === 'regular'
    ).length;
    const totalSpent = enrichedCustomers.reduce((s, e) => s + e.totalSpent, 0);
    const totalDebt = enrichedCustomers.reduce((s, e) => s + e.unpaidDebt, 0);
    return { totalCount, loyalCount, totalSpent, totalDebt };
  }, [enrichedCustomers]);

  const activeDetailEntry = useMemo(() => {
    if (!detailCustomer) return null;
    return enrichedCustomers.find((e) => e.customer.id === detailCustomer.id) || null;
  }, [detailCustomer, enrichedCustomers]);

  function openCreate() {
    setEditing(null);
    setCode(generateNextCode('KH', snapshot.customers.map((c) => c.code), 3));
    setName('');
    setPhone('');
    setGroup('retail');
    setAddress('');
    setNotes('');
    setModalOpen(true);
  }

  function openEdit(c: CustomerProfile) {
    setEditing(c);
    setCode(c.code || generateNextCode('KH', snapshot.customers.map((x) => x.code), 3));
    setName(c.name);
    setPhone(c.phone);
    setGroup(c.group || 'retail');
    setAddress(c.address || '');
    setNotes(c.notes || '');
    setModalOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    const cleanPhone = normalizePhone(phone);
    if (!name.trim() || cleanPhone.length < 7) {
      onNotify('warning', 'Vui lòng nhập Tên khách hàng và SĐT hợp lệ (tối thiểu 7 số).');
      return;
    }
    setBusy(true);
    try {
      await dopiBackend.saveCustomer(snapshot.store.id, {
        id: editing?.id || cleanPhone,
        code: code.trim().toUpperCase() || generateNextCode('KH', snapshot.customers.map((c) => c.code), 3),
        name: name.trim(),
        phone: cleanPhone,
        group,
        address: address.trim() || undefined,
        notes: notes.trim() || undefined,
        points: editing?.points || 0,
        totalSpent: editing?.totalSpent || 0,
        visitCount: editing?.visitCount || 0,
        lastVisitAt: editing?.lastVisitAt || Date.now(),
        createdAt: editing?.createdAt || Date.now(),
      });
      setModalOpen(false);
      onNotify('success', editing ? `Đã cập nhật khách hàng ${name.trim()}` : `Đã thêm khách hàng ${name.trim()}`);
    } catch (err) {
      onNotify('error', 'Không thể lưu khách hàng', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(c: CustomerProfile) {
    setBusy(true);
    try {
      await dopiBackend.deleteCustomer(snapshot.store.id, c.id);
      if (detailCustomer?.id === c.id) setDetailCustomer(null);
      onNotify('info', `Đã xóa hồ sơ khách hàng ${c.name}`);
    } catch (err) {
      onNotify('error', 'Không thể xóa khách hàng', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* 4 Fintech Minimal KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between text-xs text-[#64748B]">
            <span>Tổng khách hàng</span>
            <Users className="w-4 h-4 text-slate-400" aria-hidden="true" />
          </div>
          <p className="mt-2 text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#0F172A]">
            {kpis.totalCount}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between text-xs text-[#64748B]">
            <span>Khách quen &amp; VIP</span>
            <UserCheck className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
          </div>
          <p className="mt-2 text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#2563EB]">
            {kpis.loyalCount}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between text-xs text-[#64748B]">
            <span>Tổng chi tiêu CRM</span>
            <Award className="w-4 h-4 text-[#059669]" aria-hidden="true" />
          </div>
          <p className="mt-2 text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#059669]">
            {formatVnd(kpis.totalSpent)}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between text-xs text-[#64748B]">
            <span>Công nợ đang mở</span>
            <BookOpen className="w-4 h-4 text-[#E11D48]" aria-hidden="true" />
          </div>
          <p
            className={`mt-2 text-xl sm:text-2xl font-bold font-mono tabular-nums ${
              kpis.totalDebt > 0 ? 'text-[#E11D48]' : 'text-[#0F172A]'
            }`}
          >
            {formatVnd(kpis.totalDebt)}
          </p>
        </div>
      </div>

      {/* Group Filter + Search & Add CTA */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0">
          <div className="inline-flex p-1 bg-slate-100 rounded-xl border border-slate-200/70">
            {GROUP_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setGroupFilter(opt.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                  groupFilter === opt.id
                    ? 'bg-white text-[#0F172A] shadow-xs'
                    : 'text-[#64748B] hover:text-[#0F172A]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 flex-1 md:max-w-lg">
          <div className="relative flex-1 min-w-[160px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
            <input
              type="search"
              aria-label="Tìm khách hàng theo tên, SĐT, mã KH"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm tên, SĐT, mã KH..."
              className="w-full h-10 pl-9 pr-3 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
            />
          </div>
          <button
            type="button"
            onClick={() => {
              const headers = [
                'Mã KH',
                'Tên khách hàng',
                'Số điện thoại',
                'Nhóm khách',
                'Điểm tích lũy',
                'Số lần ghé',
                'Tổng chi tiêu (VNĐ)',
                'Công nợ hiện tại (VNĐ)',
                'Lần ghé gần nhất',
                'Ghi chú',
              ];
              const rows = filtered.map((entry) => {
                const c = entry.customer;
                return [
                  c.code || c.id,
                  c.name,
                  c.phone,
                  (c.group && GROUP_META[c.group]?.label) || 'Khách quen',
                  c.points || 0,
                  entry.orderCount || c.visitCount || 0,
                  entry.totalSpent || c.totalSpent || 0,
                  entry.unpaidDebt || 0,
                  entry.lastVisitAt ? formatDateTime(entry.lastVisitAt) : '',
                  c.notes || '',
                ];
              });
              const csv = buildCsvContent(headers, rows);
              downloadCsvFile(`khach-hang-${snapshot.store.storeCode || 'dopi'}.csv`, csv);
              onNotify('success', `Đã xuất ${filtered.length} khách hàng ra Excel (.csv)`);
            }}
            className="h-10 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>Xuất Excel (.csv)</span>
          </button>
          <button
            type="button"
            onClick={openCreate}
            className="h-10 px-3.5 sm:px-4 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Thêm khách hàng</span>
          </button>
        </div>
      </div>

      {/* Customer List: Empty / Desktop Table / Mobile Smart Cards */}
      {filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <Users className="w-8 h-8 text-slate-300 mx-auto" aria-hidden="true" />
          <p className="text-sm font-semibold text-[#0F172A]">Chưa có hồ sơ khách hàng phù hợp</p>
          <p className="text-xs text-[#64748B]">
            Thêm khách hàng mới hoặc nhập SĐT khi thanh toán POS / tạo đơn Online để hệ thống tự động lưu CRM.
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
                    <th className="py-3 px-4">Mã &amp; Khách hàng</th>
                    <th className="py-3 px-4">Nhóm</th>
                    <th className="py-3 px-4 text-right">Số đơn</th>
                    <th className="py-3 px-4 text-right">Tổng chi tiêu</th>
                    <th className="py-3 px-4 text-right">Điểm tích lũy</th>
                    <th className="py-3 px-4 text-right">Công nợ</th>
                    <th className="py-3 px-4">Lần mua gần nhất</th>
                    <th className="py-3 px-4 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.map((entry) => {
                    const { customer: c } = entry;
                    const gMeta = GROUP_META[c.group || 'retail'];
                    return (
                      <tr key={c.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-2 flex-wrap">
                            {c.code && (
                              <span className="font-mono text-[10px] font-bold text-slate-400">
                                {c.code}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => setDetailCustomer(c)}
                              className="font-semibold text-[#0F172A] hover:text-[#2563EB] text-left"
                            >
                              {c.name}
                            </button>
                            {entry.ratingCount > 0 && (
                              <span
                                title={`${entry.ratingCount} lượt đánh giá`}
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200/80 text-amber-700 text-[10px] font-bold tabular-nums"
                              >
                                <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-500" />
                                {entry.avgRating}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-[#64748B] font-mono tabular-nums mt-0.5">
                            {c.phone}
                            {c.address ? ` · ${c.address}` : ''}
                          </p>
                        </td>
                        <td className="py-3.5 px-4">
                          <span className={`inline-flex px-2 py-0.5 rounded-md text-[11px] font-semibold ${gMeta.cls}`}>
                            {gMeta.label}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-[#0F172A]">
                          {entry.orderCount}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums font-bold text-[#0F172A]">
                          {formatVnd(entry.totalSpent)}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-[#2563EB]">
                          <div>{c.points || 0} điểm</div>
                          {(() => {
                            const unlocked = activeLoyaltyRewards.filter((r) => (c.points || 0) >= r.pointsRequired);
                            if (unlocked.length === 0) return null;
                            const top = unlocked[unlocked.length - 1];
                            return (
                              <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-[#ECFDF5] text-[#059669] font-sans text-[10px] font-semibold">
                                Đủ đổi: {top.name}
                              </span>
                            );
                          })()}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums font-bold">
                          {entry.unpaidDebt > 0 ? (
                            <span className="text-[#E11D48]">{formatVnd(entry.unpaidDebt)}</span>
                          ) : (
                            <span className="text-slate-400">0đ</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 font-mono text-[11px] text-[#64748B] tabular-nums whitespace-nowrap">
                          {entry.lastVisitAt ? formatDateTime(entry.lastVisitAt) : '—'}
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setDetailCustomer(c)}
                              aria-label={`Xem lịch sử ${c.name}`}
                              className="h-8 px-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold inline-flex items-center gap-1"
                            >
                              <History className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Lịch sử</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openEdit(c)}
                              aria-label={`Sửa khách hàng ${c.name}`}
                              className="w-8 h-8 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600 flex items-center justify-center"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleDelete(c)}
                              aria-label={`Xóa khách hàng ${c.name}`}
                              className="w-8 h-8 rounded-lg border border-slate-200 hover:bg-[#FFF1F2] hover:text-[#E11D48] text-slate-500 flex items-center justify-center"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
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
            {filtered.map((entry) => {
              const { customer: c } = entry;
              const gMeta = GROUP_META[c.group || 'retail'];
              return (
                <div
                  key={c.id}
                  className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {c.code && (
                          <span className="font-mono text-[10px] font-bold text-slate-400">{c.code}</span>
                        )}
                        <h3 className="text-[15px] font-bold text-[#0F172A] truncate">{c.name}</h3>
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${gMeta.cls}`}>
                          {gMeta.label}
                        </span>
                        {entry.ratingCount > 0 && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-700 text-[10px] font-bold tabular-nums">
                            <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-500" />
                            {entry.avgRating}
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-mono tabular-nums text-[#64748B] mt-0.5 flex items-center gap-1">
                        <Phone className="w-3 h-3 shrink-0" aria-hidden="true" />
                        <span>{c.phone}</span>
                      </p>
                      {c.address && (
                        <p className="text-[11px] text-[#64748B] mt-0.5 line-clamp-1 flex items-center gap-1">
                          <MapPin className="w-3 h-3 shrink-0" aria-hidden="true" />
                          <span>{c.address}</span>
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEdit(c)}
                        aria-label={`Sửa khách hàng ${c.name}`}
                        className="w-8 h-8 rounded-lg border border-slate-200 text-slate-600 flex items-center justify-center"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleDelete(c)}
                        aria-label={`Xóa khách hàng ${c.name}`}
                        className="w-8 h-8 rounded-lg border border-slate-200 hover:bg-[#FFF1F2] hover:text-[#E11D48] text-slate-500 flex items-center justify-center"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 text-xs">
                    <div>
                      <p className="text-[10px] text-[#64748B]">Chi tiêu ({entry.orderCount} đơn)</p>
                      <p className="font-mono font-bold tabular-nums text-[#0F172A]">
                        {formatVnd(entry.totalSpent)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] text-[#64748B]">Điểm tích lũy</p>
                      <p className="font-mono font-bold tabular-nums text-[#2563EB]">{c.points || 0} điểm</p>
                      {(() => {
                        const unlocked = activeLoyaltyRewards.filter((r) => (c.points || 0) >= r.pointsRequired);
                        if (unlocked.length === 0) return null;
                        return (
                          <p className="text-[10px] font-semibold text-[#059669] truncate">
                            Đủ đổi {unlocked.length} ưu đãi
                          </p>
                        );
                      })()}
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] text-[#64748B]">Công nợ</p>
                      <p
                        className={`font-mono font-bold tabular-nums ${
                          entry.unpaidDebt > 0 ? 'text-[#E11D48]' : 'text-slate-400'
                        }`}
                      >
                        {formatVnd(entry.unpaidDebt)}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setDetailCustomer(c)}
                    className="w-full h-9 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-[#0F172A] flex items-center justify-center gap-1.5"
                  >
                    <History className="w-3.5 h-3.5 text-[#2563EB]" aria-hidden="true" />
                    <span>Xem lịch sử mua hàng ({entry.matchedOrders.length} đơn)</span>
                  </button>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* ADD / EDIT CUSTOMER MODAL */}
      {modalOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-xs">
          <form
            onSubmit={handleSave}
            className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4 shadow-[0_16px_48px_rgba(15,23,42,0.18)]"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-bold text-[#0F172A]">
                {editing ? 'Chỉnh sửa hồ sơ khách hàng' : 'Thêm khách hàng mới'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Đóng"
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-12 gap-3">
              <div className="col-span-4">
                <label htmlFor="cus-code" className="block text-xs font-semibold text-slate-700 mb-1">
                  Mã KH
                </label>
                <input
                  id="cus-code"
                  type="text"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder="KH001"
                  className="w-full h-10 px-3 text-xs font-mono font-bold uppercase border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                />
              </div>
              <div className="col-span-8">
                <label htmlFor="cus-group" className="block text-xs font-semibold text-slate-700 mb-1">
                  Nhóm khách hàng
                </label>
                <select
                  id="cus-group"
                  value={group}
                  onChange={(e) => setGroup(e.target.value as CustomerGroup)}
                  className="w-full h-10 px-3 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-[#2563EB]"
                >
                  <option value="retail">Khách lẻ</option>
                  <option value="regular">Khách quen</option>
                  <option value="vip">Khách VIP</option>
                  <option value="wholesale">Khách sỉ</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="cus-name" className="block text-xs font-semibold text-slate-700 mb-1">
                  Họ tên khách hàng
                </label>
                <input
                  id="cus-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="VD: Chị Lan (VP đối diện)"
                  className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                />
              </div>
              <div>
                <label htmlFor="cus-phone" className="block text-xs font-semibold text-slate-700 mb-1">
                  Số điện thoại
                </label>
                <input
                  id="cus-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="09xxxxxxxx"
                  className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                />
              </div>
            </div>

            <div>
              <label htmlFor="cus-addr" className="block text-xs font-semibold text-slate-700 mb-1">
                Địa chỉ giao hàng mặc định
              </label>
              <input
                id="cus-addr"
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Số nhà, đường, phường/quận..."
                className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
              />
            </div>

            <div>
              <label htmlFor="cus-notes" className="block text-xs font-semibold text-slate-700 mb-1">
                Ghi chú sở thích / lưu ý
              </label>
              <input
                id="cus-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="VD: Uống ít đường, giao giờ hành chính..."
                className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={busy}
                className="h-10 px-5 rounded-lg bg-[#0F172A] hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold transition-colors"
              >
                {busy ? 'Đang lưu...' : 'Lưu khách hàng'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* CUSTOMER DETAIL & ORDER HISTORY DRAWER / MODAL */}
      {activeDetailEntry && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-[80] flex items-center justify-center p-3 sm:p-4 bg-slate-900/55 backdrop-blur-xs">
          <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-xl shadow-[0_16px_48px_rgba(15,23,42,0.2)] max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 bg-[#0F172A] text-white flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  {activeDetailEntry.customer.code && (
                    <span className="px-1.5 py-0.5 rounded bg-white/15 font-mono text-[10px] font-bold">
                      {activeDetailEntry.customer.code}
                    </span>
                  )}
                  <h3 className="text-[15px] font-bold truncate">{activeDetailEntry.customer.name}</h3>
                </div>
                <p className="text-xs text-slate-300 font-mono tabular-nums mt-0.5">
                  {activeDetailEntry.customer.phone}
                  {activeDetailEntry.customer.address ? ` · ${activeDetailEntry.customer.address}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailCustomer(null)}
                aria-label="Đóng chi tiết khách hàng"
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              {/* Customer quick stats */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                <div className="p-3 rounded-lg bg-[#F8FAFC] border border-slate-200">
                  <p className="text-[10px] text-[#64748B]">Tổng số đơn</p>
                  <p className="font-mono text-base font-bold tabular-nums text-[#0F172A] mt-0.5">
                    {activeDetailEntry.orderCount}
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-[#F8FAFC] border border-slate-200">
                  <p className="text-[10px] text-[#64748B]">Tổng chi tiêu</p>
                  <p className="font-mono text-base font-bold tabular-nums text-[#059669] mt-0.5">
                    {formatVnd(activeDetailEntry.totalSpent)}
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-[#F8FAFC] border border-slate-200">
                  <p className="text-[10px] text-[#64748B]">Điểm tích lũy</p>
                  <p className="font-mono text-base font-bold tabular-nums text-[#2563EB] mt-0.5">
                    {activeDetailEntry.customer.points || 0}
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-[#F8FAFC] border border-slate-200">
                  <p className="text-[10px] text-[#64748B]">Công nợ mở</p>
                  <p
                    className={`font-mono text-base font-bold tabular-nums mt-0.5 ${
                      activeDetailEntry.unpaidDebt > 0 ? 'text-[#E11D48]' : 'text-slate-500'
                    }`}
                  >
                    {formatVnd(activeDetailEntry.unpaidDebt)}
                  </p>
                </div>
              </div>

              {activeDetailEntry.customer.notes && (
                <div className="p-3 rounded-lg bg-blue-50/60 border border-blue-200/80 text-xs text-slate-700">
                  <strong className="text-[#0F172A]">Ghi chú: </strong>
                  {activeDetailEntry.customer.notes}
                </div>
              )}

              {activeDetailEntry.reviews.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-amber-700 flex items-center gap-1.5">
                    <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
                    Đánh giá từ khách hàng ({activeDetailEntry.avgRating}/5 · {activeDetailEntry.ratingCount} lượt)
                  </h4>
                  <div className="space-y-1.5">
                    {activeDetailEntry.reviews.map((rev) => (
                      <div
                        key={rev.orderId}
                        className="rounded-xl border border-amber-200/70 bg-amber-50/50 px-3 py-2 text-xs space-y-0.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-amber-900 inline-flex items-center gap-1">
                            {rev.rating}/5 ⭐ · Đơn {rev.orderCode}
                          </span>
                          <span className="text-[10px] text-slate-500 tabular-nums">
                            {formatDateTime(rev.createdAt)}
                          </span>
                        </div>
                        {rev.feedback && (
                          <p className="text-slate-700 italic">“{rev.feedback}”</p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Order history list */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#64748B]">
                  Lịch sử hóa đơn ({activeDetailEntry.matchedOrders.length})
                </h4>
                {activeDetailEntry.matchedOrders.length === 0 ? (
                  <p className="py-8 text-center text-xs text-[#64748B] border border-dashed border-slate-200 rounded-xl">
                    Khách hàng này chưa có hóa đơn nào trên hệ thống.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                    {activeDetailEntry.matchedOrders.map((ord) => (
                      <div key={ord.id} className="p-3 flex items-center justify-between gap-3 text-xs hover:bg-slate-50/70">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono font-bold text-[#0F172A]">{ord.orderCode}</span>
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-semibold">
                              {ord.orderType === 'online' ? 'Đơn Online' : ord.tableName}
                            </span>
                            {ord.paymentMethod === 'debt' && (
                              <span className="px-1.5 py-0.5 rounded bg-[#FFF1F2] text-[#E11D48] text-[10px] font-semibold">
                                Ghi nợ
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-[#64748B] font-mono tabular-nums mt-0.5">
                            {formatDateTime(ord.paidAt || ord.createdAt)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2.5 shrink-0">
                          <span className="font-mono font-bold tabular-nums text-[#0F172A]">
                            {formatVnd(ord.totalAmount)}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setReceiptData({
                                order: ord,
                                items: snapshot.orderItems.filter((it) => it.orderId === ord.id),
                              })
                            }
                            className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[#2563EB] font-semibold inline-flex items-center gap-1"
                          >
                            <Receipt className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Hóa đơn / PNG</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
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
    </div>
  );
}
