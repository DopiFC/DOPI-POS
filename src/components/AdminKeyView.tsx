import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Ban,
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  MailCheck,
  Megaphone,
  Pencil,
  Pin,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { MASTER_PLANS } from '../config/firebaseConfig';
import { dopiBackend } from '../services/backend';
import type { AdminOverviewData } from '../services/backendTypes';
import type { AuthSession, LicenseKeyStatus, SystemAnnouncement } from '../types/pos';
import { formatDateTime, formatVnd } from '../utils/posMath';

interface AdminKeyViewProps {
  session: AuthSession;
  initialSection?: 'keys' | 'announcements';
  onNotify: (kind: 'success' | 'info' | 'warning' | 'error' | 'order', title: string, description?: string) => void;
  onSessionRefresh?: (session: AuthSession) => void;
}

const STATUS_META: Record<LicenseKeyStatus, { text: string; cls: string }> = {
  unused: { text: 'Chưa dùng', cls: 'bg-slate-100 text-slate-700' },
  active: { text: 'Đã kích hoạt', cls: 'bg-[#ECFDF5] text-[#059669]' },
  revoked: { text: 'Đã thu hồi', cls: 'bg-[#FFF1F2] text-[#E11D48]' },
};

export function AdminKeyView({
  session,
  initialSection = 'keys',
  onNotify,
  onSessionRefresh,
}: AdminKeyViewProps) {
  const [adminSection, setAdminSection] = useState<'keys' | 'announcements'>(initialSection);
  const [data, setData] = useState<AdminOverviewData>({ keys: [], stores: [] });
  const [announcements, setAnnouncements] = useState<SystemAnnouncement[]>([]);
  const [editingAnn, setEditingAnn] = useState<SystemAnnouncement | null>(null);
  const [annVersion, setAnnVersion] = useState('Thông báo');
  const [annTitle, setAnnTitle] = useState('');
  const [annContent, setAnnContent] = useState('');
  const [annPinned, setAnnPinned] = useState(false);
  const [annPublished, setAnnPublished] = useState(true);
  const [annBusy, setAnnBusy] = useState(false);
  const [planId, setPlanId] = useState<'1M' | '3M' | '6M' | '1Y'>('1M');
  const [quantity, setQuantity] = useState('1');
  const [note, setNote] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | LicenseKeyStatus>('all');
  const [storeSearch, setStoreSearch] = useState('');
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [verifyingGoogle, setVerifyingGoogle] = useState(false);
  const [sendingEmail, setSendingEmail] = useState(false);
  const [emailSent, setEmailSent] = useState(false);
  const [checkingVerify, setCheckingVerify] = useState(false);
  const [permissionBlocked, setPermissionBlocked] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  const isEmailUnverified = dopiBackend.mode === 'firebase' && !session.emailVerified;
  const needsVerification = isEmailUnverified || permissionBlocked;

  useEffect(() => {
    if (isEmailUnverified) {
      setData({ keys: [], stores: [] });
      return;
    }
    setPermissionBlocked(false);
    const unsub = dopiBackend.subscribeAdminData(
      (next) => {
        setPermissionBlocked(false);
        setData(next);
      },
      (err) => {
        const msg = err.message.toLowerCase();
        if (msg.includes('permission')) {
          setPermissionBlocked(true);
        } else {
          onNotify('error', 'Không tải được dữ liệu Admin', 'Vui lòng kiểm tra kết nối mạng và thử lại.');
        }
      }
    );
    return unsub;
  }, [isEmailUnverified, onNotify, reloadNonce]);

  useEffect(() => {
    setAdminSection(initialSection);
  }, [initialSection]);

  useEffect(() => {
    const unsub = dopiBackend.subscribeAnnouncements(
      (items) => setAnnouncements(items),
      { includeDrafts: !isEmailUnverified },
      () => {}
    );
    return unsub;
  }, [isEmailUnverified, reloadNonce]);

  function resetAnnouncementForm() {
    setEditingAnn(null);
    setAnnVersion('Thông báo');
    setAnnTitle('');
    setAnnContent('');
    setAnnPinned(false);
    setAnnPublished(true);
  }

  function startEditAnnouncement(ann: SystemAnnouncement) {
    setEditingAnn(ann);
    setAnnVersion(ann.version || 'Thông báo');
    setAnnTitle(ann.title);
    setAnnContent(ann.content);
    setAnnPinned(Boolean(ann.pinned));
    setAnnPublished(ann.published);
    setAdminSection('announcements');
  }

  async function handleSaveAnnouncement(e: FormEvent) {
    e.preventDefault();
    if (!annTitle.trim() || !annContent.trim()) {
      onNotify('warning', 'Vui lòng nhập đầy đủ Tiêu đề và Nội dung thông báo.');
      return;
    }
    setAnnBusy(true);
    try {
      await dopiBackend.saveAnnouncement({
        id: editingAnn?.id,
        createdAt: editingAnn?.createdAt,
        version: annVersion.trim() || 'Thông báo',
        title: annTitle.trim(),
        content: annContent.trim(),
        pinned: annPinned,
        published: annPublished,
      });
      onNotify(
        'success',
        editingAnn ? 'Đã cập nhật thông báo hệ thống' : 'Đã phát thông báo tới toàn bộ người dùng',
        annPublished
          ? 'Thông báo đã đồng bộ tức thì vào Trung tâm Thông báo (biểu tượng chuông) của tất cả cửa hàng.'
          : 'Đã lưu ở trạng thái bản nháp (chỉ Admin nhìn thấy).'
      );
      resetAnnouncementForm();
    } catch (err) {
      onNotify('error', 'Không thể lưu thông báo', err instanceof Error ? err.message : undefined);
    } finally {
      setAnnBusy(false);
    }
  }

  async function handleToggleAnnouncementPublished(ann: SystemAnnouncement) {
    try {
      await dopiBackend.saveAnnouncement({
        ...ann,
        published: !ann.published,
      });
      onNotify(
        'info',
        !ann.published ? 'Đã hiển thị thông báo cho toàn bộ User' : 'Đã ẩn thông báo (chuyển về bản nháp)'
      );
    } catch (err) {
      onNotify('error', 'Không thể cập nhật trạng thái', err instanceof Error ? err.message : undefined);
    }
  }

  async function handleDeleteAnnouncement(ann: SystemAnnouncement) {
    try {
      await dopiBackend.deleteAnnouncement(ann.id);
      if (editingAnn?.id === ann.id) resetAnnouncementForm();
      onNotify('warning', `Đã xóa thông báo "${ann.title}"`);
    } catch (err) {
      onNotify('error', 'Không thể xóa thông báo', err instanceof Error ? err.message : undefined);
    }
  }

  async function handleVerifyWithGoogle() {
    setVerifyingGoogle(true);
    try {
      const nextSession = await dopiBackend.loginWithGoogle();
      onSessionRefresh?.(nextSession);
      setPermissionBlocked(false);
      setReloadNonce((n) => n + 1);
      onNotify('success', 'Đã xác thực Super Admin bằng Google', 'Toàn bộ dữ liệu License Key và cửa hàng đã sẵn sàng.');
    } catch (err) {
      onNotify('error', 'Chưa thể xác thực Google', err instanceof Error ? err.message : undefined);
    } finally {
      setVerifyingGoogle(false);
    }
  }

  async function handleSendVerificationEmail() {
    setSendingEmail(true);
    try {
      await dopiBackend.sendVerificationEmail();
      setEmailSent(true);
      onNotify('success', 'Đã gửi email xác thực', 'Vui lòng mở hộp thư, bấm vào đường link xác thực rồi quay lại bấm "Kiểm tra lại".');
    } catch (err) {
      onNotify('error', 'Chưa gửi được email xác thực', err instanceof Error ? err.message : undefined);
    } finally {
      setSendingEmail(false);
    }
  }

  async function handleCheckVerification() {
    setCheckingVerify(true);
    try {
      const refreshed = await dopiBackend.refreshAuthSession();
      if (refreshed?.emailVerified) {
        onSessionRefresh?.(refreshed);
        setPermissionBlocked(false);
        setReloadNonce((n) => n + 1);
        onNotify('success', 'Email quản trị đã được xác thực', 'Phân hệ Super Admin đã mở khóa hoàn toàn.');
      } else {
        onNotify('warning', 'Email chưa được xác thực', 'Hãy mở link trong hộp thư hoặc dùng nút "Xác thực nhanh bằng Google".');
      }
    } catch (err) {
      onNotify('error', 'Không thể kiểm tra trạng thái xác thực', err instanceof Error ? err.message : undefined);
    } finally {
      setCheckingVerify(false);
    }
  }

  const stats = useMemo(() => {
    const now = Date.now();
    const activeStores = data.stores.filter(
      (s) => Math.max(s.trialEndsAt, s.licenseEndsAt || 0) > now
    ).length;
    const activeKeys = data.keys.filter((k) => k.status === 'active');
    const unusedKeys = data.keys.filter((k) => k.status === 'unused');
    const estimatedRevenue = activeKeys.reduce((sum, k) => sum + k.priceVnd, 0);
    return {
      totalStores: data.stores.length,
      activeStores,
      activeKeyCount: activeKeys.length,
      unusedKeyCount: unusedKeys.length,
      estimatedRevenue,
    };
  }, [data]);

  const filteredKeys = useMemo(() => {
    return data.keys.filter((k) => statusFilter === 'all' || k.status === statusFilter);
  }, [data.keys, statusFilter]);

  const filteredStores = useMemo(() => {
    const q = storeSearch.trim().toLowerCase();
    if (!q) return data.stores;
    return data.stores.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.ownerEmail.toLowerCase().includes(q) ||
        (s.storeCode || '').toLowerCase().includes(q) ||
        (s.phone || '').toLowerCase().includes(q)
    );
  }, [data.stores, storeSearch]);

  async function handleGenerate(e: FormEvent) {
    e.preventDefault();
    const qty = Math.max(1, Math.min(20, Number(quantity) || 1));
    setBusy(true);
    try {
      const created = await dopiBackend.generateLicenseKeys({
        planId,
        quantity: qty,
        note,
      });
      setNote('');
      if (created.length === 1) {
        onNotify('success', `Đã tạo Key ${created[0].code}`, `Gói ${planId} sẵn sàng gửi cho khách hàng.`);
      } else {
        onNotify('success', `Đã tạo hàng loạt ${created.length} License Key gói ${planId}`);
      }
    } catch (err) {
      onNotify('error', 'Không thể tạo Key', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  async function handleCopy(code: string) {
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      // Fallback copy
    }
    setCopiedCode(code);
    onNotify('info', `Đã sao chép Key: ${code}`);
    window.setTimeout(() => setCopiedCode((curr) => (curr === code ? null : curr)), 2000);
  }

  async function handleRevoke(code: string) {
    await dopiBackend.revokeLicenseKey(code);
    onNotify('warning', `Đã thu hồi Key ${code}`, 'Key đã bị vô hiệu hóa ngay lập tức.');
  }

  return (
    <div className="space-y-6">
      {needsVerification && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <p className="text-sm font-bold text-amber-950">Xác thực Email để mở khóa phân hệ Super Admin</p>
              <p className="text-xs text-amber-800 leading-relaxed">
                Bạn đang đăng nhập bằng Email &amp; Mật khẩu chưa xác thực. Để bảo vệ hệ thống License Key và dữ liệu toàn bộ cửa hàng, vui lòng xác thực nhanh bằng Google (1 chạm) hoặc xác thực qua email.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 pl-8">
            <button
              type="button"
              disabled={verifyingGoogle}
              onClick={handleVerifyWithGoogle}
              className="h-10 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-bold whitespace-nowrap transition-colors"
            >
              {verifyingGoogle ? 'Đang xác thực...' : 'Xác thực nhanh bằng Google'}
            </button>
            <button
              type="button"
              disabled={sendingEmail}
              onClick={handleSendVerificationEmail}
              className="h-10 px-3.5 rounded-xl bg-white hover:bg-amber-100/70 border border-amber-300 text-amber-950 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <MailCheck className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{sendingEmail ? 'Đang gửi...' : emailSent ? 'Gửi lại link Email' : 'Gửi link xác thực Email'}</span>
            </button>
            <button
              type="button"
              disabled={checkingVerify}
              onClick={handleCheckVerification}
              className="h-10 px-3.5 rounded-xl bg-white hover:bg-amber-100/70 border border-amber-300 text-amber-950 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checkingVerify ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{checkingVerify ? 'Đang kiểm tra...' : 'Tôi đã xác thực, tải lại'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Admin Sub-Navigation: License Keys vs Broadcast Announcements */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex p-1 bg-slate-100 rounded-xl border border-slate-200/70">
          <button
            type="button"
            onClick={() => setAdminSection('keys')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              adminSection === 'keys' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#64748B] hover:text-[#0F172A]'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5 text-[#D97706]" aria-hidden="true" />
            <span>Cấp Key ({data.keys.length}) &amp; Cửa hàng ({data.stores.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setAdminSection('announcements')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              adminSection === 'announcements'
                ? 'bg-white text-[#0F172A] shadow-xs'
                : 'text-[#64748B] hover:text-[#0F172A]'
            }`}
          >
            <Megaphone className="w-3.5 h-3.5 text-[#2563EB]" aria-hidden="true" />
            <span>Phát Thông báo User ({announcements.length})</span>
          </button>
        </div>
      </div>

      {adminSection === 'announcements' ? (
        <div className="space-y-5">
          {/* Announcement Composer */}
          <form
            onSubmit={handleSaveAnnouncement}
            className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Megaphone className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
                <h2 className="text-sm font-bold text-[#0F172A]">
                  {editingAnn ? 'Chỉnh sửa Thông báo hệ thống' : 'Soạn & Phát Thông báo tới toàn bộ User'}
                </h2>
              </div>
              {editingAnn && (
                <button
                  type="button"
                  onClick={resetAnnouncementForm}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-900 inline-flex items-center gap-1"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Hủy sửa</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-3">
                <label htmlFor="ann-version" className="block text-xs font-semibold text-slate-700 mb-1">
                  Nhãn / Phiên bản
                </label>
                <input
                  id="ann-version"
                  type="text"
                  maxLength={32}
                  value={annVersion}
                  onChange={(e) => setAnnVersion(e.target.value)}
                  placeholder="VD: v3.3, Cập nhật, Khuyến mãi"
                  className="w-full h-10 px-3 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
                />
              </div>

              <div className="sm:col-span-9">
                <label htmlFor="ann-title" className="block text-xs font-semibold text-slate-700 mb-1">
                  Tiêu đề thông báo
                </label>
                <input
                  id="ann-title"
                  type="text"
                  maxLength={160}
                  value={annTitle}
                  onChange={(e) => setAnnTitle(e.target.value)}
                  placeholder="VD: Nâng cấp giá bán riêng cho GrabFood / ShopeeFood & Bảng giá mới"
                  className="w-full h-10 px-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
                />
              </div>

              <div className="sm:col-span-12">
                <label htmlFor="ann-content" className="block text-xs font-semibold text-slate-700 mb-1">
                  Nội dung chi tiết (mỗi dòng sẽ tự tách thành 1 gạch đầu dòng trong Chuông thông báo)
                </label>
                <textarea
                  id="ann-content"
                  rows={4}
                  maxLength={2000}
                  value={annContent}
                  onChange={(e) => setAnnContent(e.target.value)}
                  placeholder={'- Hỗ trợ cài giá bán riêng cho GrabFood, ShopeeFood, BeFood trên từng món.\n- Tối ưu lại mẫu hóa đơn sắc nét, không lệch phông.\n- Ưu đãi gói 3 tháng chỉ 199.000đ.'}
                  className="w-full p-3 text-xs border border-slate-200 rounded-lg leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
                <label className="inline-flex items-center gap-2 cursor-pointer font-medium">
                  <input
                    type="checkbox"
                    checked={annPinned}
                    onChange={(e) => setAnnPinned(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-[#0F172A] focus:ring-blue-600"
                  />
                  <span>Ghim lên đầu danh sách</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer font-medium">
                  <input
                    type="checkbox"
                    checked={annPublished}
                    onChange={(e) => setAnnPublished(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-[#0F172A] focus:ring-blue-600"
                  />
                  <span>Hiển thị ngay cho toàn bộ User</span>
                </label>
              </div>

              <button
                type="submit"
                disabled={annBusy || needsVerification}
                className="h-10 px-5 rounded-lg bg-[#0F172A] hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap transition-colors"
              >
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {annBusy
                    ? 'Đang phát thông báo...'
                    : editingAnn
                      ? 'Lưu cập nhật'
                      : 'Phát thông báo ngay'}
                </span>
              </button>
            </div>
          </form>

          {/* Published & Draft Announcements List */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#0F172A]">
                Danh sách Thông báo đã đăng ({announcements.length})
              </h3>
              <span className="text-xs text-[#64748B]">Đồng bộ thời gian thực tới chuông của mọi quán</span>
            </div>

            {announcements.length === 0 ? (
              <div className="p-10 text-center space-y-1.5">
                <Megaphone className="w-7 h-7 text-slate-300 mx-auto" aria-hidden="true" />
                <p className="text-xs font-semibold text-slate-700">Chưa có thông báo nào được tạo</p>
                <p className="text-xs text-[#64748B]">
                  Soạn nội dung phía trên và bấm &quot;Phát thông báo ngay&quot; để gửi tới toàn bộ chủ quán và nhân viên.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {announcements.map((ann) => (
                  <div key={ann.id} className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="px-2 py-0.5 rounded bg-[#0F172A] text-white text-[10px] font-mono font-bold">
                          {ann.version}
                        </span>
                        {ann.pinned && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[#FFFBEB] text-[#D97706] border border-amber-200 text-[10px] font-semibold">
                            <Pin className="w-2.5 h-2.5" aria-hidden="true" />
                            <span>Đã ghim</span>
                          </span>
                        )}
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                            ann.published
                              ? 'bg-[#ECFDF5] text-[#059669]'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {ann.published ? 'Đang hiển thị cho User' : 'Bản nháp (Ẩn)'}
                        </span>
                        <span className="text-[11px] font-mono text-[#64748B] tabular-nums">
                          {formatDateTime(ann.updatedAt || ann.createdAt)}
                        </span>
                      </div>
                      <p className="text-sm font-bold text-[#0F172A]">{ann.title}</p>
                      <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-line">{ann.content}</p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleToggleAnnouncementPublished(ann)}
                        className="h-8 px-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 transition-colors"
                      >
                        {ann.published ? (
                          <>
                            <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Ẩn</span>
                          </>
                        ) : (
                          <>
                            <Eye className="w-3.5 h-3.5 text-[#059669]" aria-hidden="true" />
                            <span>Hiện</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => startEditAnnouncement(ann)}
                        className="h-8 px-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 transition-colors"
                      >
                        <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Sửa</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteAnnouncement(ann)}
                        aria-label={`Xóa thông báo ${ann.title}`}
                        className="h-8 px-2.5 rounded-lg border border-rose-200 hover:bg-[#FFF1F2] text-[#E11D48] text-xs font-semibold inline-flex items-center gap-1 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Xóa</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <>
      {/* Super Admin Summary KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[#0F172A] text-white rounded-xl p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.08)]">
          <div className="flex items-center gap-2 text-xs text-amber-400 font-semibold">
            <ShieldCheck className="w-4 h-4" aria-hidden="true" />
            <span>Đặc quyền Super Admin</span>
          </div>
          <p className="mt-2 text-xl sm:text-2xl font-bold font-mono tabular-nums">
            {stats.activeStores} / {stats.totalStores}
          </p>
          <p className="mt-1 text-xs text-slate-400">Cửa hàng đang hoạt động</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <p className="text-xs font-medium text-[#64748B]">Ước tính doanh thu Key</p>
          <p className="mt-2 text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#059669]">
            {formatVnd(stats.estimatedRevenue)}
          </p>
          <p className="mt-1 text-xs text-[#64748B]">Từ {stats.activeKeyCount} key đã kích hoạt</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <p className="text-xs font-medium text-[#64748B]">Key sẵn sàng cấp</p>
          <p className="mt-2 text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#0F172A]">
            {stats.unusedKeyCount}
          </p>
          <p className="mt-1 text-xs text-[#64748B]">Chưa kích hoạt</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <p className="text-xs font-medium text-[#64748B]">Tổng Key đã phát hành</p>
          <p className="mt-2 text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#0F172A]">
            {data.keys.length}
          </p>
          <p className="mt-1 text-xs text-[#64748B]">Tất cả các gói Master Business</p>
        </div>
      </div>

      {/* Key Generator Form */}
      <form
        onSubmit={handleGenerate}
        className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
      >
        <div className="flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-[#D97706]" aria-hidden="true" />
          <h2 className="text-sm font-bold text-[#0F172A]">Tạo License Key Master Business mới</h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-4">
            <label htmlFor="admin-plan" className="block text-xs font-semibold text-slate-700 mb-1">
              Chọn gói thời hạn
            </label>
            <select
              id="admin-plan"
              value={planId}
              onChange={(e) => setPlanId(e.target.value as typeof planId)}
              className="w-full h-10 px-3 text-xs border border-slate-200 rounded-lg bg-white"
            >
              {MASTER_PLANS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} — {formatVnd(p.priceVnd)} ({p.durationDays} ngày)
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="admin-qty" className="block text-xs font-semibold text-slate-700 mb-1">
              Số lượng tạo
            </label>
            <input
              id="admin-qty"
              type="number"
              min={1}
              max={20}
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg"
            />
          </div>

          <div className="sm:col-span-4">
            <label htmlFor="admin-note" className="block text-xs font-semibold text-slate-700 mb-1">
              Ghi chú khách hàng (tùy chọn)
            </label>
            <input
              id="admin-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="VD: Quán Anh Tuấn Q.3 — CK Techcombank"
              className="w-full h-10 px-3 text-xs border border-slate-200 rounded-lg"
            />
          </div>

          <div className="sm:col-span-2 flex items-end">
            <button
              type="submit"
              disabled={busy || needsVerification}
              className="w-full h-10 px-4 rounded-lg bg-[#0F172A] hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Tạo Key ngay</span>
            </button>
          </div>
        </div>
      </form>

      {/* License Keys Table + Mobile Cards */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-[#0F172A]">Danh sách License Key đã phát hành</h3>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg text-xs font-semibold overflow-x-auto no-scrollbar">
            {[
              { id: 'all', label: 'Tất cả' },
              { id: 'unused', label: 'Chưa dùng' },
              { id: 'active', label: 'Đã kích hoạt' },
              { id: 'revoked', label: 'Đã thu hồi' },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id as typeof statusFilter)}
                className={`px-3 py-1 rounded-md whitespace-nowrap transition-colors ${
                  statusFilter === f.id ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#64748B]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {filteredKeys.length === 0 ? (
          <p className="p-10 text-center text-xs text-[#64748B]">Chưa có License Key nào trong danh sách này.</p>
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] uppercase tracking-wider text-[#64748B] font-semibold">
                    <th className="py-3 px-4">Mã License Key</th>
                    <th className="py-3 px-4">Gói &amp; Giá trị</th>
                    <th className="py-3 px-4">Trạng thái</th>
                    <th className="py-3 px-4">Email chủ quán</th>
                    <th className="py-3 px-4">Kích hoạt / Hết hạn</th>
                    <th className="py-3 px-4">Ghi chú</th>
                    <th className="py-3 px-4 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredKeys.map((k) => {
                    const meta = STATUS_META[k.status];
                    return (
                      <tr key={k.code} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-mono font-bold text-[#0F172A] whitespace-nowrap">
                          {k.code}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap">
                          <span className="font-semibold text-[#0F172A]">{k.planId}</span> · {formatVnd(k.priceVnd)}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span className={`inline-flex px-2 py-0.5 rounded-md text-[11px] font-semibold ${meta.cls}`}>
                            {meta.text}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-slate-700">{k.activatedByEmail || '—'}</td>
                        <td className="py-3 px-4 font-mono text-[11px] text-[#64748B] whitespace-nowrap tabular-nums">
                          {k.activatedAt ? (
                            <div>
                              <p>KH: {formatDateTime(k.activatedAt)}</p>
                              <p>HH: {k.expiresAt ? formatDateTime(k.expiresAt) : '—'}</p>
                            </div>
                          ) : (
                            `Tạo: ${formatDateTime(k.createdAt)}`
                          )}
                        </td>
                        <td className="py-3 px-4 text-[#64748B] max-w-[180px] truncate">{k.note || '—'}</td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleCopy(k.code)}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold inline-flex items-center gap-1"
                            >
                              {copiedCode === k.code ? (
                                <>
                                  <Check className="w-3.5 h-3.5 text-[#059669]" />
                                  <span>Đã chép</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5" />
                                  <span>Copy</span>
                                </>
                              )}
                            </button>
                            {k.status !== 'revoked' && (
                              <button
                                type="button"
                                onClick={() => handleRevoke(k.code)}
                                aria-label={`Thu hồi Key ${k.code}`}
                                className="px-2.5 py-1.5 rounded-lg border border-rose-200 hover:bg-[#FFF1F2] text-[#E11D48] font-semibold inline-flex items-center gap-1"
                              >
                                <Ban className="w-3.5 h-3.5" />
                                <span>Thu hồi</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="md:hidden divide-y divide-slate-100">
              {filteredKeys.map((k) => {
                const meta = STATUS_META[k.status];
                return (
                  <div key={k.code} className="p-3.5 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-[#0F172A]">{k.code}</span>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${meta.cls}`}>
                        {meta.text}
                      </span>
                    </div>
                    <p className="text-[11px] font-mono tabular-nums text-[#64748B]">
                      Gói {k.planId} · {formatVnd(k.priceVnd)} {k.activatedByEmail ? `· ${k.activatedByEmail}` : ''}
                    </p>
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handleCopy(k.code)}
                        className="flex-1 h-8 rounded-lg border border-slate-200 bg-slate-50 font-semibold text-[#0F172A] flex items-center justify-center gap-1"
                      >
                        {copiedCode === k.code ? <Check className="w-3.5 h-3.5 text-[#059669]" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedCode === k.code ? 'Đã chép' : 'Copy Key'}</span>
                      </button>
                      {k.status !== 'revoked' && (
                        <button
                          type="button"
                          onClick={() => handleRevoke(k.code)}
                          className="h-8 px-3 rounded-lg border border-rose-200 bg-[#FFF1F2] text-[#E11D48] font-semibold"
                        >
                          Thu hồi
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Registered Stores Table + Mobile Cards */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[#0F172A]">
              Hồ sơ Cửa hàng &amp; Người dùng đã đăng ký ({data.stores.length})
            </h3>
            <p className="text-[11px] text-[#64748B] mt-0.5 font-mono tabular-nums">
              {stats.activeStores} đang hoạt động · Chỉ hiển thị tài khoản đã xác thực Email thật
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative flex-1 sm:w-56">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                type="search"
                value={storeSearch}
                onChange={(e) => setStoreSearch(e.target.value)}
                placeholder="Tìm tên quán, email, ID..."
                aria-label="Tìm kiếm cửa hàng đã đăng ký"
                className="w-full h-9 pl-8 pr-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
              />
            </div>
            <button
              type="button"
              onClick={() => setReloadNonce((n) => n + 1)}
              aria-label="Tải lại danh sách cửa hàng"
              className="h-9 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Đồng bộ</span>
            </button>
          </div>
        </div>

        {filteredStores.length === 0 ? (
          <p className="p-10 text-center text-xs text-[#64748B]">
            {storeSearch.trim()
              ? 'Không tìm thấy cửa hàng phù hợp với từ khóa.'
              : 'Chưa có cửa hàng nào đăng ký trên hệ thống.'}
          </p>
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] uppercase tracking-wider text-[#64748B] font-semibold">
                    <th className="py-3 px-4">Tên cửa hàng &amp; ID Quán</th>
                    <th className="py-3 px-4">Chủ quán / Email</th>
                    <th className="py-3 px-4">Gói hiện tại</th>
                    <th className="py-3 px-4">Hạn sử dụng</th>
                    <th className="py-3 px-4">Ngày tạo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredStores.map((st) => {
                    const effectiveEnd = Math.max(st.trialEndsAt, st.licenseEndsAt || 0);
                    const isActive = effectiveEnd > Date.now();
                    return (
                      <tr key={st.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <p className="font-bold text-[#0F172A]">{st.name}</p>
                          {st.storeCode && (
                            <span className="inline-flex mt-0.5 px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-mono font-bold text-[#2563EB]">
                              {st.storeCode}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-slate-700">
                          <p className="font-mono text-[#0F172A]">{st.ownerEmail}</p>
                          {st.phone && <p className="text-[11px] text-[#64748B] font-mono">{st.phone}</p>}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                              isActive ? 'bg-[#ECFDF5] text-[#059669]' : 'bg-[#FFF1F2] text-[#E11D48]'
                            }`}
                          >
                            {st.planLabel || (st.licenseEndsAt ? 'Master Business' : 'Dùng thử 24h')}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-[#64748B] whitespace-nowrap">
                          {formatDateTime(effectiveEnd)}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-[#64748B] whitespace-nowrap">
                          {formatDateTime(st.createdAt)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="md:hidden divide-y divide-slate-100">
              {filteredStores.map((st) => {
                const effectiveEnd = Math.max(st.trialEndsAt, st.licenseEndsAt || 0);
                const isActive = effectiveEnd > Date.now();
                return (
                  <div key={st.id} className="p-3.5 space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[#0F172A] truncate">{st.name}</span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold shrink-0 ${
                          isActive ? 'bg-[#ECFDF5] text-[#059669]' : 'bg-[#FFF1F2] text-[#E11D48]'
                        }`}
                      >
                        {st.planLabel || (st.licenseEndsAt ? 'Master Business' : 'Dùng thử 24h')}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-mono text-[11px] text-[#64748B] truncate">{st.ownerEmail}</p>
                      {st.storeCode && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-mono font-bold text-[#2563EB] shrink-0">
                          {st.storeCode}
                        </span>
                      )}
                    </div>
                    <p className="font-mono text-[11px] text-[#64748B] tabular-nums">
                      Hạn dùng: {formatDateTime(effectiveEnd)}
                    </p>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
        </>
      )}
    </div>
  );
}
