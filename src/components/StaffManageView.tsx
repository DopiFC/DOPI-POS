import { useState, type FormEvent } from 'react';
import { Check, Copy, Link2, Plus, Smartphone, Trash2, UserPlus, X } from 'lucide-react';
import { dopiBackend } from '../services/backend';
import type { StaffMember, StaffRole, StoreSnapshot } from '../types/pos';

interface StaffManageViewProps {
  snapshot: StoreSnapshot;
  onNotify: (kind: 'success' | 'info' | 'warning' | 'error' | 'order', title: string, description?: string) => void;
}

const ROLE_LABELS: Record<StaffRole, { label: string; scope: string }> = {
  order: { label: 'Phục vụ ORDER', scope: 'Chỉ thấy Sơ đồ bàn & Gọi món trực tiếp' },
  cashier: { label: 'Thu ngân', scope: 'Bán hàng, Thanh toán, VietQR & Thu công nợ' },
};

export function StaffManageView({ snapshot, onNotify }: StaffManageViewProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<StaffMember | null>(null);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<StaffRole>('order');
  const [active, setActive] = useState(true);
  const [busy, setBusy] = useState(false);
  const [copiedType, setCopiedType] = useState<'code' | 'link' | null>(null);

  const storeCode = snapshot.store.storeCode || 'ĐANG CẤP';
  const quickLoginUrl = `${window.location.origin}${window.location.pathname}#order?store=${encodeURIComponent(storeCode)}`;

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
    setActive(true);
    setModalOpen(true);
  }

  function openEdit(m: StaffMember) {
    setEditing(m);
    setName(m.name);
    setEmail(m.email);
    setPhone(m.phone);
    setRole(m.role === 'cashier' ? 'cashier' : 'order');
    setActive(m.active);
    setModalOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || !email.trim() || !phone.trim()) {
      onNotify('warning', 'Vui lòng nhập đầy đủ Tên, Email và Số điện thoại nhân viên.');
      return;
    }
    setBusy(true);
    try {
      await dopiBackend.saveStaff(snapshot.store.id, {
        id: editing?.id || '',
        name: name.trim(),
        email: email.trim().toLowerCase(),
        phone: phone.trim(),
        role,
        active,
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
            {copiedType === 'code' ? <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" /> : <Copy className="w-3.5 h-3.5 shrink-0" />}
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
            {copiedType === 'link' ? <Check className="w-3.5 h-3.5 shrink-0" /> : <Link2 className="w-3.5 h-3.5 shrink-0" />}
            <span>Copy Link nhanh</span>
          </button>
        </div>
      </div>

      {/* Header & Add Staff CTA */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-[#0F172A] text-white flex items-center justify-center shrink-0">
            <Smartphone className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-[#0F172A]">Phân quyền &amp; Đăng nhập không cần mật khẩu</h2>
            <p className="text-xs text-[#64748B] mt-0.5 leading-relaxed">
              Nhân viên nhập <strong className="text-[#0F172A]">ID Quán ({storeCode}) + Email + SĐT</strong> để vào ca tức thì. Tắt công tắc hoặc xóa sẽ tự động đăng xuất thiết bị ngay lập tức.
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

      {/* Staff List: Empty State / Desktop Table / Mobile Smart Card List */}
      {snapshot.staff.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <p className="text-sm font-semibold text-[#0F172A]">Chưa có tài khoản nhân viên nào</p>
          <p className="mt-1 text-xs text-[#64748B]">
            Thêm nhân viên phục vụ Order hoặc Thu ngân để đồng bộ gọi món đa thiết bị tức thì.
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
                    <th className="py-3 px-4">Vai trò &amp; Quyền hạn</th>
                    <th className="py-3 px-4">Quyền truy cập</th>
                    <th className="py-3 px-4 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {snapshot.staff.map((m) => {
                    const roleMeta = ROLE_LABELS[m.role] || ROLE_LABELS.order;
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
                          <p className="text-[11px] text-[#64748B] mt-0.5">{roleMeta.scope}</p>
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

      {modalOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-xs">
          <form onSubmit={handleSave} className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4 shadow-[0_16px_48px_rgba(15,23,42,0.18)]">
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-bold text-[#0F172A]">
                {editing ? 'Cập nhật nhân viên' : 'Thêm nhân viên mới'}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} aria-label="Đóng" className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100">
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
              <button type="button" onClick={() => setModalOpen(false)} className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                Hủy
              </button>
              <button type="submit" disabled={busy} className="h-10 px-5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors">
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Lưu nhân viên</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
