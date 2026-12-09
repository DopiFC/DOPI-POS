import { useMemo, useState, type FormEvent } from 'react';
import {
  Calendar,
  Check,
  Clock,
  Copy,
  Download,
  Link2,
  Pencil,
  Plus,
  Smartphone,
  Trash2,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { dopiBackend } from '../services/backend';
import type {
  AuthSession,
  StaffMember,
  StaffRole,
  StoreSnapshot,
  TimeLog,
  WageType,
} from '../types/pos';
import {
  computeMonthlyPayrollSummary,
  computeShiftDurationMinutes,
  computeShiftEstimatedPay,
  formatHoursFromMinutes,
  getMonthKeyFromTimestamp,
} from '../utils/posFeatureMath';
import {
  buildCsvContent,
  downloadCsvFile,
  formatDateTime,
  formatVnd,
  generateId,
} from '../utils/posMath';

interface StaffManageViewProps {
  snapshot: StoreSnapshot;
  session?: AuthSession;
  onNotify: (
    kind: 'success' | 'info' | 'warning' | 'error' | 'order',
    title: string,
    description?: string
  ) => void;
}

const ROLE_LABELS: Record<StaffRole, { label: string; scope: string }> = {
  order: { label: 'Phục vụ ORDER', scope: 'Chỉ thấy Sơ đồ bàn & Gọi món trực tiếp' },
  cashier: { label: 'Thu ngân', scope: 'Bán hàng, Thanh toán, VietQR & Thu công nợ' },
};

function toDateTimeLocalValue(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

export function StaffManageView({ snapshot, session, onNotify }: StaffManageViewProps) {
  const [activeTab, setActiveTab] = useState<'list' | 'payroll'>('list');

  // Staff Add/Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<StaffMember | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<StaffRole>('order');
  const [wageType, setWageType] = useState<WageType>('hourly');
  const [wageRate, setWageRate] = useState('25000');
  const [active, setActive] = useState(true);
  const [busy, setBusy] = useState(false);
  const [copiedType, setCopiedType] = useState<'code' | 'link' | null>(null);

  // Payroll & TimeLog tab state
  const [monthKey, setMonthKey] = useState(() => getMonthKeyFromTimestamp(Date.now()));
  const [staffFilterId, setStaffFilterId] = useState<string>('all');
  const [logModalOpen, setLogModalOpen] = useState(false);
  const [editingLog, setEditingLog] = useState<TimeLog | null>(null);
  const [logStaffId, setLogStaffId] = useState('');
  const [logCheckInStr, setLogCheckInStr] = useState('');
  const [logCheckOutStr, setLogCheckOutStr] = useState('');
  const [logWageType, setLogWageType] = useState<WageType>('hourly');
  const [logWageRate, setLogWageRate] = useState('25000');
  const [logNote, setLogNote] = useState('');
  const [savingLog, setSavingLog] = useState(false);

  const actorSession: AuthSession = useMemo(
    () =>
      session || {
        uid: snapshot.store.ownerUid,
        email: snapshot.store.ownerEmail,
        name: 'Chủ quán',
        role: 'owner',
        storeId: snapshot.store.id,
        storeCode: snapshot.store.storeCode,
        isSuperAdmin: false,
      },
    [session, snapshot.store]
  );

  const storeCode = snapshot.store.storeCode || 'ĐANG CẤP';
  const quickLoginUrl = `${window.location.origin}${window.location.pathname}#order?store=${encodeURIComponent(storeCode)}`;

  const payroll = useMemo(
    () => computeMonthlyPayrollSummary(snapshot.staff, snapshot.timeLogs || [], monthKey),
    [snapshot.staff, snapshot.timeLogs, monthKey]
  );

  const monthLogs = useMemo(() => {
    const all = (snapshot.timeLogs || [])
      .filter((log) => getMonthKeyFromTimestamp(log.checkIn) === monthKey)
      .sort((a, b) => b.checkIn - a.checkIn);
    if (staffFilterId === 'all') return all;
    return all.filter((log) => log.staffId === staffFilterId);
  }, [snapshot.timeLogs, monthKey, staffFilterId]);

  async function copyText(type: 'code' | 'link', text: string, title: string, desc: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedType(type);
      onNotify('success', title, desc);
      window.setTimeout(() => setCopiedType((cur) => (cur === type ? null : cur)), 2000);
    } catch {
      onNotify('warning', 'Không thể sao chép tự động', `Hãy copy thủ công: ${text}`);
    }
  }

  function openCreate() {
    setEditing(null);
    setName('');
    setEmail('');
    setPhone('');
    setRole('order');
    setWageType('hourly');
    setWageRate('25000');
    setActive(true);
    setModalOpen(true);
  }

  function openEdit(m: StaffMember) {
    setEditing(m);
    setName(m.name);
    setEmail(m.email);
    setPhone(m.phone);
    setRole(m.role === 'cashier' ? 'cashier' : 'order');
    setWageType(m.wageType || 'hourly');
    setWageRate(String(Math.max(0, Number(m.wageRate) || 0)));
    setActive(m.active);
    setModalOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || !email.trim() || !phone.trim()) {
      onNotify('warning', 'Vui lòng nhập đầy đủ Tên, Email và Số điện thoại nhân viên.');
      return;
    }
    const parsedRate = Math.max(0, Math.round(Number(wageRate) || 0));
    setBusy(true);
    try {
      await dopiBackend.saveStaff(snapshot.store.id, {
        id: editing?.id || '',
        name: name.trim(),
        email: email.trim().toLowerCase(),
        phone: phone.trim(),
        role,
        active,
        wageType,
        wageRate: parsedRate,
        createdAt: editing?.createdAt || Date.now(),
      });
      setModalOpen(false);
      onNotify(
        'success',
        editing ? `Đã cập nhật nhân viên ${name.trim()}` : `Đã thêm nhân viên ${name.trim()}`,
        `Nhân viên đăng nhập bằng ID Quán ${storeCode} + Email + SĐT.`
      );
    } catch (err) {
      onNotify('error', 'Không thể lưu nhân viên', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  function openCreateLog(preselectStaffId?: string) {
    const defaultStaff =
      snapshot.staff.find((s) => s.id === preselectStaffId) || snapshot.staff[0];
    if (!defaultStaff) {
      onNotify('warning', 'Vui lòng tạo ít nhất 1 tài khoản nhân viên trước.');
      return;
    }
    const now = Date.now();
    const fourHoursAgo = now - 4 * 3600 * 1000;
    setEditingLog(null);
    setLogStaffId(defaultStaff.id);
    setLogCheckInStr(toDateTimeLocalValue(fourHoursAgo));
    setLogCheckOutStr(toDateTimeLocalValue(now));
    setLogWageType(defaultStaff.wageType || 'hourly');
    setLogWageRate(String(Math.max(0, Number(defaultStaff.wageRate) || 0)));
    setLogNote('Chủ quán chấm công bù');
    setLogModalOpen(true);
  }

  function openEditLog(log: TimeLog) {
    setEditingLog(log);
    setLogStaffId(log.staffId);
    setLogCheckInStr(toDateTimeLocalValue(log.checkIn));
    setLogCheckOutStr(
      log.checkOut !== null ? toDateTimeLocalValue(log.checkOut) : toDateTimeLocalValue(Date.now())
    );
    setLogWageType(log.wageType || 'hourly');
    setLogWageRate(String(Math.max(0, Number(log.wageRate) || 0)));
    setLogNote(log.note || '');
    setLogModalOpen(true);
  }

  async function handleSaveLog(e: FormEvent) {
    e.preventDefault();
    const member = snapshot.staff.find((s) => s.id === logStaffId);
    const checkInMs = new Date(logCheckInStr).getTime();
    const checkOutMs = logCheckOutStr ? new Date(logCheckOutStr).getTime() : null;

    if (!Number.isFinite(checkInMs)) {
      onNotify('warning', 'Thời gian vào ca không hợp lệ.');
      return;
    }
    if (checkOutMs !== null && (!Number.isFinite(checkOutMs) || checkOutMs <= checkInMs)) {
      onNotify('warning', 'Thời gian tan ca phải lớn hơn thời gian vào ca.');
      return;
    }

    const rate = Math.max(0, Math.round(Number(logWageRate) || 0));
    const totalMinutes =
      checkOutMs !== null ? computeShiftDurationMinutes(checkInMs, checkOutMs) : 0;
    const estimatedPay =
      checkOutMs !== null ? computeShiftEstimatedPay(totalMinutes, logWageType, rate) : 0;

    setSavingLog(true);
    try {
      await dopiBackend.saveTimeLog(
        snapshot.store.id,
        {
          id: editingLog?.id || generateId('tlog'),
          storeId: snapshot.store.id,
          staffId: logStaffId,
          staffName: member?.name || editingLog?.staffName || 'Nhân viên',
          staffRole: member?.role || editingLog?.staffRole,
          staffCredentialHash: editingLog?.staffCredentialHash,
          checkIn: checkInMs,
          checkOut: checkOutMs,
          totalMinutes,
          wageType: logWageType,
          wageRate: rate,
          estimatedPay,
          note: logNote.trim() || undefined,
          editedByOwner: true,
          createdAt: editingLog?.createdAt || Date.now(),
        },
        actorSession
      );
      setLogModalOpen(false);
      onNotify('success', 'Đã lưu bản ghi chấm công & tính lại lương tạm tính.');
    } catch (err) {
      onNotify('error', 'Không thể lưu chấm công', err instanceof Error ? err.message : undefined);
    } finally {
      setSavingLog(false);
    }
  }

  function handleExportPayrollCsv() {
    const headers = [
      'Tháng',
      'Nhân viên',
      'Vai trò',
      'Hình thức trả lương',
      'Đơn giá lương (VNĐ)',
      'Tổng số ca',
      'Tổng giờ làm',
      'Tổng phút làm',
      'Tổng lương tạm tính (VNĐ)',
    ];
    const rows = payroll.rows.map((r) => [
      monthKey,
      r.staffName,
      r.roleLabel,
      r.wageType === 'per_shift' ? 'Theo ca' : 'Theo giờ',
      r.wageRate,
      r.shiftCount,
      r.totalHours,
      r.totalMinutes,
      r.totalPay,
    ]);
    const csv = buildCsvContent(headers, rows);
    downloadCsvFile(`bang-cong-luong-${monthKey}-${storeCode}.csv`, csv);
    onNotify('success', `Đã xuất Bảng công & Lương tháng ${monthKey} ra Excel (.csv)`);
  }

  return (
    <div className="space-y-5">
      {/* Store Code (ID Quán) & Quick Staff Login Link Card */}
      <div className="bg-[#0F172A] text-white rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-[0_1px_2px_rgba(15,23,42,0.08)]">
        <div className="space-y-1.5 min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-blue-400">
            ID Quán dành cho thiết bị Nhân viên
          </p>
          <div className="flex flex-wrap items-baseline gap-2.5">
            <span className="text-2xl sm:text-3xl font-mono font-bold tracking-widest text-white tabular-nums">
              {storeCode}
            </span>
            <span className="text-xs text-slate-400">
              Bắt buộc khi nhân viên đăng nhập tab ORDER
            </span>
          </div>
          <p className="text-[11px] text-slate-400 font-mono truncate max-w-full" title={quickLoginUrl}>
            {quickLoginUrl}
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() =>
              copyText(
                'code',
                storeCode,
                `Đã sao chép ID Quán: ${storeCode}`,
                'Gửi mã này cùng Email & SĐT cho nhân viên đăng nhập.'
              )
            }
            className="h-10 px-3.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
          >
            {copiedType === 'code' ? (
              <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            ) : (
              <Copy className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>Copy ID Quán</span>
          </button>
          <button
            type="button"
            onClick={() =>
              copyText(
                'link',
                quickLoginUrl,
                'Đã sao chép Link đăng nhập nhanh',
                'Nhân viên bấm link sẽ mở sẵn tab ORDER và tự điền ID Quán.'
              )
            }
            className="h-10 px-3.5 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
          >
            {copiedType === 'link' ? (
              <Check className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <Link2 className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>Copy Link nhanh</span>
          </button>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="inline-flex p-1 bg-slate-100 rounded-xl border border-slate-200/70">
        <button
          type="button"
          onClick={() => setActiveTab('list')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-all ${
            activeTab === 'list'
              ? 'bg-white text-[#0F172A] shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          <span>Danh sách Nhân viên ({snapshot.staff.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('payroll')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-all ${
            activeTab === 'payroll'
              ? 'bg-white text-[#0F172A] shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Clock className="w-3.5 h-3.5" />
          <span>Bảng công &amp; Lương ({payroll.totalShifts} ca)</span>
        </button>
      </div>

      {activeTab === 'list' ? (
        <>
          {/* Header & Add Staff CTA */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-[#0F172A] text-white flex items-center justify-center shrink-0">
                <Smartphone className="w-4 h-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-[#0F172A]">
                  Phân quyền, Lương &amp; Đăng nhập không cần mật khẩu
                </h2>
                <p className="text-xs text-[#64748B] mt-0.5 leading-relaxed">
                  Nhân viên nhập{' '}
                  <strong className="text-[#0F172A]">ID Quán ({storeCode}) + Email + SĐT</strong> để
                  vào ca, bấm Check-in/Check-out chấm công tự động trên đầu màn hình.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={openCreate}
              className="h-10 px-4 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <UserPlus className="w-4 h-4" aria-hidden="true" />
              <span>Thêm nhân viên</span>
            </button>
          </div>

          {/* Staff List */}
          {snapshot.staff.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <p className="text-sm font-semibold text-[#0F172A]">Chưa có tài khoản nhân viên nào</p>
              <p className="mt-1 text-xs text-[#64748B]">
                Thêm nhân viên phục vụ Order hoặc Thu ngân để đồng bộ gọi món và chấm công tự động.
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
                        <th className="py-3 px-4">Nhân viên</th>
                        <th className="py-3 px-4">Email &amp; Số điện thoại</th>
                        <th className="py-3 px-4">Vai trò</th>
                        <th className="py-3 px-4">Đơn giá lương</th>
                        <th className="py-3 px-4">Quyền truy cập</th>
                        <th className="py-3 px-4 text-right">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {snapshot.staff.map((m) => {
                        const roleMeta = ROLE_LABELS[m.role] || ROLE_LABELS.order;
                        const wType = m.wageType || 'hourly';
                        const wRate = Math.max(0, Number(m.wageRate) || 0);
                        return (
                          <tr key={m.id} className="hover:bg-slate-50/70 transition-colors">
                            <td className="py-3.5 px-4 font-semibold text-[#0F172A]">{m.name}</td>
                            <td className="py-3.5 px-4 font-mono text-slate-700">
                              <p>{m.email}</p>
                              <p className="text-[#64748B] tabular-nums">{m.phone}</p>
                            </td>
                            <td className="py-3.5 px-4">
                              <span
                                className={`inline-flex px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                                  m.role === 'cashier'
                                    ? 'bg-blue-50 text-[#2563EB]'
                                    : 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                {roleMeta.label}
                              </span>
                            </td>
                            <td className="py-3.5 px-4 tabular-nums">
                              {wRate > 0 ? (
                                <span className="font-semibold text-slate-800">
                                  {formatVnd(wRate)}{' '}
                                  <span className="font-normal text-slate-500">
                                    / {wType === 'per_shift' ? 'ca' : 'giờ'}
                                  </span>
                                </span>
                              ) : (
                                <span className="text-slate-400">Chưa cài đặt</span>
                              )}
                            </td>
                            <td className="py-3.5 px-4">
                              <button
                                type="button"
                                role="switch"
                                aria-checked={m.active}
                                onClick={async () => {
                                  await dopiBackend.toggleStaffActive(snapshot.store.id, m.id, !m.active);
                                  onNotify(
                                    !m.active ? 'success' : 'warning',
                                    !m.active ? `Đã mở quyền cho ${m.name}` : `Đã tạm khóa quyền của ${m.name}`,
                                    !m.active ? undefined : 'Thiết bị nhân viên sẽ tự động đăng xuất ngay lập tức.'
                                  );
                                }}
                                className={`inline-flex items-center gap-2 font-semibold ${
                                  m.active ? 'text-[#059669]' : 'text-[#E11D48]'
                                }`}
                              >
                                <span
                                  className={`w-9 h-5 rounded-full p-0.5 transition-colors flex items-center ${
                                    m.active ? 'bg-[#059669] justify-end' : 'bg-slate-300 justify-start'
                                  }`}
                                >
                                  <span className="w-4 h-4 rounded-full bg-white shadow-xs" />
                                </span>
                                <span>{m.active ? 'Đang bật' : 'Đã khóa'}</span>
                              </button>
                            </td>
                            <td className="py-3.5 px-4 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => openEdit(m)}
                                  className="h-8 px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold transition-colors"
                                >
                                  Sửa
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await dopiBackend.deleteStaff(snapshot.store.id, m.id);
                                    onNotify('info', `Đã xóa nhân viên ${m.name}`);
                                  }}
                                  aria-label={`Xóa nhân viên ${m.name}`}
                                  className="w-8 h-8 rounded-lg border border-slate-200 hover:bg-[#FFF1F2] hover:text-[#E11D48] hover:border-rose-200 text-slate-500 flex items-center justify-center transition-colors"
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

              {/* Mobile Smart Card List */}
              <div className="md:hidden space-y-2.5">
                {snapshot.staff.map((m) => {
                  const roleMeta = ROLE_LABELS[m.role] || ROLE_LABELS.order;
                  const wType = m.wageType || 'hourly';
                  const wRate = Math.max(0, Number(m.wageRate) || 0);
                  return (
                    <div
                      key={m.id}
                      className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="text-[15px] font-bold text-[#0F172A] truncate">{m.name}</p>
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-semibold shrink-0 ${
                                m.role === 'cashier'
                                  ? 'bg-blue-50 text-[#2563EB]'
                                  : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {roleMeta.label}
                            </span>
                          </div>
                          <p className="text-xs font-mono text-[#64748B] truncate mt-1">{m.email}</p>
                          <p className="text-xs font-mono text-[#64748B] tabular-nums">{m.phone}</p>
                          <p className="text-xs font-semibold text-blue-700 tabular-nums mt-1">
                            {wRate > 0
                              ? `Lương: ${formatVnd(wRate)} / ${wType === 'per_shift' ? 'ca' : 'giờ'}`
                              : 'Chưa cài đặt mức lương'}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => openEdit(m)}
                            className="h-8 px-2.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            Sửa
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await dopiBackend.deleteStaff(snapshot.store.id, m.id);
                              onNotify('info', `Đã xóa nhân viên ${m.name}`);
                            }}
                            aria-label={`Xóa nhân viên ${m.name}`}
                            className="w-8 h-8 rounded-lg border border-slate-200 hover:bg-[#FFF1F2] hover:text-[#E11D48] text-slate-500 flex items-center justify-center"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-2.5 border-t border-slate-100">
                        <span className="text-[11px] text-[#64748B] truncate pr-2">{roleMeta.scope}</span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={m.active}
                          onClick={async () => {
                            await dopiBackend.toggleStaffActive(snapshot.store.id, m.id, !m.active);
                            onNotify(
                              !m.active ? 'success' : 'warning',
                              !m.active ? `Đã mở quyền cho ${m.name}` : `Đã tạm khóa quyền của ${m.name}`,
                              !m.active ? undefined : 'Thiết bị nhân viên sẽ tự động đăng xuất ngay lập tức.'
                            );
                          }}
                          className={`inline-flex items-center gap-2 text-xs font-semibold shrink-0 ${
                            m.active ? 'text-[#059669]' : 'text-[#E11D48]'
                          }`}
                        >
                          <span>{m.active ? 'Đang bật' : 'Đã khóa'}</span>
                          <span
                            className={`w-9 h-5 rounded-full p-0.5 transition-colors flex items-center ${
                              m.active ? 'bg-[#059669] justify-end' : 'bg-slate-300 justify-start'
                            }`}
                          >
                            <span className="w-4 h-4 rounded-full bg-white shadow-xs" />
                          </span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </>
      ) : (
        /* PAYROLL & ATTENDANCE TAB */
        <div className="space-y-4">
          {/* Toolbar */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5">
                <Calendar className="w-4 h-4 text-slate-500" />
                <input
                  type="month"
                  value={monthKey}
                  onChange={(e) => setMonthKey(e.target.value)}
                  className="bg-transparent text-xs font-bold text-slate-800 focus:outline-none"
                />
              </div>

              <select
                value={staffFilterId}
                onChange={(e) => setStaffFilterId(e.target.value)}
                className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 focus:border-blue-500 focus:outline-none"
              >
                <option value="all">Tất cả nhân viên</option>
                {snapshot.staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => openCreateLog()}
                className="h-9 px-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Chấm công bù / thủ công</span>
              </button>
              <button
                type="button"
                onClick={handleExportPayrollCsv}
                className="h-9 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Xuất Excel (.csv)</span>
              </button>
            </div>
          </div>

          {/* 3 Summary KPIs */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl bg-white border border-slate-200 p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Tổng số ca trong tháng
              </p>
              <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                {payroll.totalShifts} ca
              </p>
            </div>
            <div className="rounded-xl bg-white border border-slate-200 p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Tổng giờ làm việc
              </p>
              <p className="mt-1 text-2xl font-bold text-blue-600 tabular-nums">
                {formatHoursFromMinutes(payroll.totalMinutes)}
              </p>
            </div>
            <div className="rounded-xl bg-white border border-slate-200 p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Tổng lương tạm tính tháng {monthKey}
              </p>
              <p className="mt-1 text-2xl font-bold text-emerald-600 tabular-nums">
                {formatVnd(payroll.totalPayroll)}
              </p>
            </div>
          </div>

          {/* Per-Staff Payroll Table + Mobile Cards */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Wallet className="w-4 h-4 text-blue-600" />
                Tổng hợp Bảng công &amp; Lương tháng {monthKey}
              </h3>
            </div>

            {payroll.rows.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Chưa có dữ liệu nhân viên để tính lương.
              </div>
            ) : (
              <>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500 font-semibold">
                        <th className="py-3 px-4">Nhân viên</th>
                        <th className="py-3 px-4">Mức lương</th>
                        <th className="py-3 px-4 text-right">Số ca</th>
                        <th className="py-3 px-4 text-right">Tổng giờ làm</th>
                        <th className="py-3 px-4 text-right">Tổng lương tạm tính</th>
                        <th className="py-3 px-4 text-right">Lọc lịch sử</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {payroll.rows.map((r) => (
                        <tr key={r.staffId} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4">
                            <p className="font-bold text-slate-900">{r.staffName}</p>
                            <p className="text-[11px] text-slate-500">{r.roleLabel}</p>
                          </td>
                          <td className="py-3 px-4 tabular-nums">
                            {r.wageRate > 0 ? (
                              <>
                                {formatVnd(r.wageRate)} /{' '}
                                {r.wageType === 'per_shift' ? 'ca' : 'giờ'}
                              </>
                            ) : (
                              <span className="text-slate-400">Chưa đặt</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-semibold tabular-nums">
                            {r.shiftCount} ca
                            {r.openShiftCount > 0 && (
                              <span className="ml-1 text-[10px] text-amber-600">
                                ({r.openShiftCount} đang mở)
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                            {formatHoursFromMinutes(r.totalMinutes)}
                          </td>
                          <td className="py-3 px-4 text-right font-bold text-emerald-700 tabular-nums">
                            {formatVnd(r.totalPay)}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                setStaffFilterId((cur) =>
                                  cur === r.staffId ? 'all' : r.staffId
                                )
                              }
                              className="text-xs font-semibold text-blue-600 hover:underline"
                            >
                              {staffFilterId === r.staffId ? 'Hiện tất cả' : 'Xem chi tiết ca'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Payroll Smart Cards */}
                <div className="md:hidden divide-y divide-slate-100">
                  {payroll.rows.map((r) => (
                    <div key={r.staffId} className="p-3.5 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-bold text-slate-900">{r.staffName}</p>
                          <p className="text-[11px] text-slate-500">
                            {r.roleLabel} ·{' '}
                            {r.wageRate > 0
                              ? `${formatVnd(r.wageRate)}/${r.wageType === 'per_shift' ? 'ca' : 'giờ'}`
                              : 'Chưa đặt lương'}
                          </p>
                        </div>
                        <span className="text-sm font-extrabold text-emerald-700 tabular-nums">
                          {formatVnd(r.totalPay)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-xs text-slate-600">
                        <span className="tabular-nums">
                          {r.shiftCount} ca · {formatHoursFromMinutes(r.totalMinutes)}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setStaffFilterId((cur) => (cur === r.staffId ? 'all' : r.staffId))
                          }
                          className="font-semibold text-blue-600"
                        >
                          {staffFilterId === r.staffId ? 'Hiện tất cả' : 'Xem ca'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>

          {/* Shift Check-in/Check-out History */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Lịch sử Chấm công tháng {monthKey} ({monthLogs.length} lượt)
              </h3>
              <span className="text-[11px] text-slate-500">
                Chủ quán có thể bấm Sửa nếu nhân viên quên Check-out
              </span>
            </div>

            {monthLogs.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Chưa có lượt chấm công nào trong tháng {monthKey}.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {monthLogs.map((log) => (
                  <div
                    key={log.id}
                    className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs sm:text-sm font-bold text-slate-900">
                          {log.staffName}
                        </span>
                        {log.checkOut === null ? (
                          <span className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-[10px] font-bold text-amber-700">
                            Chưa Check-out
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-[10px] font-bold text-emerald-700 tabular-nums">
                            {formatHoursFromMinutes(log.totalMinutes)}
                          </span>
                        )}
                        {log.editedByOwner && (
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] text-slate-500">
                            Chủ quán đã sửa
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-600 tabular-nums">
                        Vào: {formatDateTime(log.checkIn)} → Ra:{' '}
                        {log.checkOut !== null ? formatDateTime(log.checkOut) : 'Đang làm việc'}
                      </p>
                      {log.note && <p className="text-[11px] text-slate-400">{log.note}</p>}
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                      <span className="text-sm font-bold text-emerald-700 tabular-nums">
                        {log.checkOut !== null ? formatVnd(log.estimatedPay) : '—'}
                      </span>
                      <button
                        type="button"
                        onClick={() => openEditLog(log)}
                        className="h-8 px-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Sửa</span>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await dopiBackend.deleteTimeLog(snapshot.store.id, log.id);
                          onNotify('info', `Đã xóa lượt chấm công của ${log.staffName}`);
                        }}
                        aria-label="Xóa lượt chấm công"
                        className="w-8 h-8 rounded-lg border border-slate-200 hover:bg-rose-50 hover:text-rose-600 text-slate-400 flex items-center justify-center"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal Add/Edit Staff */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-xs"
        >
          <form
            onSubmit={handleSave}
            className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4 shadow-[0_16px_48px_rgba(15,23,42,0.18)]"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-bold text-[#0F172A]">
                {editing ? 'Cập nhật nhân viên' : 'Thêm nhân viên mới'}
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

            <div>
              <label htmlFor="stf-name" className="block text-xs font-semibold text-slate-700 mb-1">
                Tên nhân viên
              </label>
              <input
                id="stf-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="VD: Minh Anh (Phục vụ)"
                className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
              />
            </div>

            <div>
              <label htmlFor="stf-email" className="block text-xs font-semibold text-slate-700 mb-1">
                Email đăng nhập
              </label>
              <input
                id="stf-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nhanvien@gmail.com"
                className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
              />
            </div>

            <div>
              <label htmlFor="stf-phone" className="block text-xs font-semibold text-slate-700 mb-1">
                Số điện thoại cá nhân
              </label>
              <input
                id="stf-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="0901234567"
                className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
              />
            </div>

            <div>
              <label htmlFor="stf-role" className="block text-xs font-semibold text-slate-700 mb-1">
                Vai trò
              </label>
              <select
                id="stf-role"
                value={role}
                onChange={(e) => setRole(e.target.value as StaffRole)}
                className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
              >
                <option value="order">Phục vụ ORDER (chỉ Sơ đồ bàn &amp; Gọi món)</option>
                <option value="cashier">Thu ngân (Bán hàng, Thanh toán &amp; Thu công nợ)</option>
              </select>
            </div>

            {/* Wage Settings */}
            <div className="grid grid-cols-2 gap-3 pt-1">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Hình thức tính lương
                </label>
                <select
                  value={wageType}
                  onChange={(e) => setWageType(e.target.value as WageType)}
                  className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-[#2563EB]"
                >
                  <option value="hourly">Theo giờ</option>
                  <option value="per_shift">Theo ca</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Đơn giá lương (VNĐ)
                </label>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  value={wageRate}
                  onChange={(e) => setWageRate(e.target.value)}
                  placeholder={wageType === 'hourly' ? '25000' : '150000'}
                  className="w-full h-10 px-3 text-sm font-semibold tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                />
              </div>
            </div>
            <p className="text-[11px] text-slate-500 -mt-2 tabular-nums">
              Mức áp dụng: <strong>{formatVnd(Number(wageRate) || 0)}</strong> /{' '}
              {wageType === 'per_shift' ? 'ca' : 'giờ'}
            </p>

            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={active}
                onChange={(e) => setActive(e.target.checked)}
                className="w-4 h-4 accent-[#0F172A] rounded"
              />
              <span>Cho phép truy cập hệ thống ngay</span>
            </label>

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
                className="h-10 px-5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Lưu nhân viên</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Edit / Add Manual TimeLog */}
      {logModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-xs"
        >
          <form
            onSubmit={handleSaveLog}
            className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                {editingLog ? 'Chỉnh sửa giờ chấm công' : 'Chấm công bù cho nhân viên'}
              </h3>
              <button
                type="button"
                onClick={() => setLogModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nhân viên</label>
              <select
                value={logStaffId}
                onChange={(e) => {
                  const sid = e.target.value;
                  setLogStaffId(sid);
                  const found = snapshot.staff.find((s) => s.id === sid);
                  if (found && !editingLog) {
                    setLogWageType(found.wageType || 'hourly');
                    setLogWageRate(String(Math.max(0, Number(found.wageRate) || 0)));
                  }
                }}
                disabled={Boolean(editingLog)}
                className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg bg-white disabled:bg-slate-100"
              >
                {snapshot.staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({ROLE_LABELS[s.role]?.label || 'NV'})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Bắt đầu ca (Check-in)
                </label>
                <input
                  type="datetime-local"
                  value={logCheckInStr}
                  onChange={(e) => setLogCheckInStr(e.target.value)}
                  className="w-full h-10 px-2.5 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Kết thúc ca (Check-out)
                </label>
                <input
                  type="datetime-local"
                  value={logCheckOutStr}
                  onChange={(e) => setLogCheckOutStr(e.target.value)}
                  className="w-full h-10 px-2.5 text-xs border border-slate-200 rounded-lg"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Tính lương
                </label>
                <select
                  value={logWageType}
                  onChange={(e) => setLogWageType(e.target.value as WageType)}
                  className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="hourly">Theo giờ</option>
                  <option value="per_shift">Theo ca</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Đơn giá (VNĐ)
                </label>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  value={logWageRate}
                  onChange={(e) => setLogWageRate(e.target.value)}
                  className="w-full h-10 px-3 text-sm font-semibold tabular-nums border border-slate-200 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Ghi chú</label>
              <input
                type="text"
                value={logNote}
                onChange={(e) => setLogNote(e.target.value)}
                placeholder="VD: Nhân viên quên bấm tan ca..."
                className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setLogModalOpen(false)}
                className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={savingLog}
                className="h-10 px-5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-50"
              >
                {savingLog ? 'Đang lưu...' : 'Lưu chấm công'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
