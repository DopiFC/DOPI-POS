import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Ban,
  Check,
  Copy,
  Database,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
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
  UploadCloud,
  X,
} from 'lucide-react';
import { MASTER_PLANS } from '../config/firebaseConfig';
import { dopiBackend } from '../services/backend';
import type { AdminOverviewData } from '../services/backendTypes';
import type { AuthSession, LicenseKey, LicenseKeyStatus, SystemAnnouncement } from '../types/pos';
import {
  analyzeAndGroupUnusedKeys,
  buildKeyRelayUrl,
  extractKeyCode,
  fetchKeyWarehouseStock,
  firestorePlanToRelayCode,
  KEY_WAREHOUSE_PLANS,
  loadAdminSessionPin,
  resolveKeyPlanCode,
  saveAdminSessionPin,
  syncKeysToWarehouse,
  type RelayKeyStock,
} from '../utils/keyApprovalRelay';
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
  const [deletingKeyId, setDeletingKeyId] = useState<string | null>(null);
  const [deletingAllRevoked, setDeletingAllRevoked] = useState(false);
  const [confirmDeleteRevoked, setConfirmDeleteRevoked] = useState(false);
  const [verifyingGoogle, setVerifyingGoogle] = useState(false);
  const [sendingEmail, setSendingEmail] = useState(false);
  const [emailSent, setEmailSent] = useState(false);
  const [checkingVerify, setCheckingVerify] = useState(false);
  const [permissionBlocked, setPermissionBlocked] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  // Kho Key Bán Tự Động state (Admin PIN never hardcoded — read/stored strictly in sessionStorage)
  const [warehouseStock, setWarehouseStock] = useState<RelayKeyStock | null>(null);
  const [stockLoading, setStockLoading] = useState(false);
  const [stockError, setStockError] = useState('');
  const [syncFeedback, setSyncFeedback] = useState<{
    kind: 'success' | 'error';
    title: string;
    detail: string;
  } | null>(null);
  const [adminPin, setAdminPin] = useState(() => loadAdminSessionPin());
  const [showPin, setShowPin] = useState(false);
  const [autoSyncBatch, setAutoSyncBatch] = useState(true);
  const [syncBusy, setSyncBusy] = useState(false);
  const pinInputRef = useRef<HTMLInputElement | null>(null);

  const isEmailUnverified = dopiBackend.mode === 'firebase' && !session.emailVerified;
  const needsVerification = isEmailUnverified || permissionBlocked;

  const loadWarehouseStock = useCallback(async () => {
    setStockLoading(true);
    setStockError('');
    try {
      const next = await fetchKeyWarehouseStock();
      setWarehouseStock(next);
    } catch (err) {
      setStockError(
        err instanceof Error ? err.message : 'Không kết nối được tới máy chủ Kho Key tự động.'
      );
    } finally {
      setStockLoading(false);
    }
  }, []);

  function handleAdminPinChange(val: string) {
    setAdminPin(val);
    saveAdminSessionPin(val);
  }

  useEffect(() => {
    if (adminSection === 'keys') {
      void loadWarehouseStock();
    }
  }, [adminSection, loadWarehouseStock]);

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

  const syncAnalysis = useMemo(() => analyzeAndGroupUnusedKeys(data.keys), [data.keys]);

  const stats = useMemo(() => {
    const now = Date.now();
    const activeStores = data.stores.filter(
      (s) => Math.max(s.trialEndsAt, s.licenseEndsAt || 0) > now
    ).length;
    const activeKeys = data.keys.filter((k) => k.status === 'active');
    const estimatedRevenue = activeKeys.reduce((sum, k) => sum + (Number(k.priceVnd) || 0), 0);
    return {
      totalStores: data.stores.length,
      activeStores,
      activeKeyCount: activeKeys.length,
      unusedKeyCount: syncAnalysis.unusedCount,
      estimatedRevenue,
    };
  }, [data, syncAnalysis]);

  const filteredKeys = useMemo(() => {
    return data.keys.filter((k) => statusFilter === 'all' || k.status === statusFilter);
  }, [data.keys, statusFilter]);

  const revokedKeys = useMemo(() => {
    return data.keys.filter((k) => k.status === 'revoked');
  }, [data.keys]);

  useEffect(() => {
    if (revokedKeys.length === 0) {
      setConfirmDeleteRevoked(false);
    }
  }, [revokedKeys.length]);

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

  async function handleFullSyncUnused() {
    if (syncBusy) return;
    const cleanPin = adminPin.trim();
    if (!cleanPin) {
      setSyncFeedback({
        kind: 'error',
        title: 'Chưa nhập Mã PIN Kho Key',
        detail: 'Vui lòng nhập Mã PIN Kho Key (khớp với biến ADMIN_PIN trên Cloudflare Worker) trước khi bấm đồng bộ.',
      });
      onNotify('warning', 'Vui lòng nhập Mã PIN Kho Key', 'Nhập Mã PIN vào ô bên cạnh trước khi đồng bộ lên Bot duyệt Key.');
      pinInputRef.current?.focus();
      return;
    }

    const analysis = syncAnalysis;
    const totalMatched = analysis.matchedCount;

    if (analysis.unusedCount > 0 && totalMatched === 0) {
      console.log('[DOPI AdminKey Sync Debug] Sample unused key object:', analysis.sampleUnusedKey);
      const sampleJson = JSON.stringify(analysis.sampleUnusedKey);
      const errDetail = `Tìm thấy ${analysis.unusedCount} Key chưa sử dụng trong Firestore nhưng không nhận diện được gói (1T/3T/6T/1N) hoặc mã Key. Mẫu: ${sampleJson.slice(0, 140)}`;
      setSyncFeedback({
        kind: 'error',
        title: 'Không gom được Key vào 1T / 3T / 6T / 1N (đã chặn ghi đè rỗng)',
        detail: errDetail,
      });
      onNotify('error', 'Không gom được Key vào 1T / 3T / 6T / 1N', errDetail);
      return;
    }

    if (analysis.unmatchedKeys.length > 0) {
      console.log('[DOPI AdminKey Sync Debug] Unmatched unused key object:', analysis.unmatchedKeys[0]);
    }

    setSyncBusy(true);
    setSyncFeedback(null);
    const syncEndpoint = buildKeyRelayUrl('/api/admin/sync-keys');
    try {
      const res = await syncKeysToWarehouse({
        pin: cleanPin,
        mode: 'replace',
        keys: analysis.grouped,
      });
      const nextStock: RelayKeyStock = res.stock ?? {
        '1T': analysis.grouped['1T'].length,
        '3T': analysis.grouped['3T'].length,
        '6T': analysis.grouped['6T'].length,
        '1N': analysis.grouped['1N'].length,
      };
      setWarehouseStock(nextStock);

      const returnedSum = nextStock['1T'] + nextStock['3T'] + nextStock['6T'] + nextStock['1N'];
      if (totalMatched > 0 && returnedSum === 0) {
        const warnDetail = `Worker (${syncEndpoint}) trả về HTTP ${res.httpStatus} nhưng stock vẫn là 0 (1T:0 · 3T:0 · 6T:0 · 1N:0) dù đã gửi ${totalMatched} Key. Vui lòng kiểm tra lại cấu hình KV binding trên Cloudflare Worker.`;
        setSyncFeedback({
          kind: 'error',
          title: 'Worker phản hồi OK nhưng tồn kho vẫn bằng 0',
          detail: warnDetail,
        });
        onNotify('error', 'Worker chưa lưu được tồn kho Key', warnDetail);
        return;
      }

      const skippedSuffix =
        analysis.unmatchedKeys.length > 0
          ? ` · Bỏ qua ${analysis.unmatchedKeys.length} Key chưa rõ gói`
          : '';
      const okDetail = `Đã đồng bộ qua ${syncEndpoint} (HTTP ${res.httpStatus}): 1T (${nextStock['1T']}) · 3T (${nextStock['3T']}) · 6T (${nextStock['6T']}) · 1N (${nextStock['1N']})${skippedSuffix}`;
      setSyncFeedback({
        kind: 'success',
        title: `Đồng bộ thành công ${totalMatched} Key chưa sử dụng`,
        detail: okDetail,
      });
      onNotify(
        'success',
        `Đã đồng bộ ${totalMatched} Key chưa sử dụng lên kho bán tự động`,
        `1T: ${nextStock['1T']} · 3T: ${nextStock['3T']} · 6T: ${nextStock['6T']} · 1N: ${nextStock['1N']}${skippedSuffix}`
      );
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Vui lòng kiểm tra lại Mã PIN Kho Key hoặc URL Worker.';
      setSyncFeedback({
        kind: 'error',
        title: 'Đồng bộ kho Key thất bại',
        detail: `${errMsg} (Endpoint: POST ${syncEndpoint})`,
      });
      onNotify('error', 'Đồng bộ kho Key thất bại', errMsg);
    } finally {
      setSyncBusy(false);
    }
  }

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

      const relayCode = (created[0] && resolveKeyPlanCode(created[0])) || firestorePlanToRelayCode(planId);
      const batchCodes = created.map((k) => extractKeyCode(k)).filter(Boolean);
      const cleanPin = adminPin.trim();

      if (autoSyncBatch && cleanPin) {
        const syncEndpoint = buildKeyRelayUrl('/api/admin/sync-keys');
        try {
          const syncRes = await syncKeysToWarehouse({
            pin: cleanPin,
            mode: 'merge',
            keys: { [relayCode]: batchCodes },
          });
          if (syncRes.stock) {
            setWarehouseStock(syncRes.stock);
          } else {
            setWarehouseStock((prev) => ({
              '1T': prev?.['1T'] ?? 0,
              '3T': prev?.['3T'] ?? 0,
              '6T': prev?.['6T'] ?? 0,
              '1N': prev?.['1N'] ?? 0,
              [relayCode]: (prev?.[relayCode] ?? 0) + batchCodes.length,
            }));
          }
          setSyncFeedback({
            kind: 'success',
            title: `Đã tạo & nạp ${batchCodes.length} Key gói ${relayCode} vào kho KV`,
            detail: `Endpoint: ${syncEndpoint} (HTTP ${syncRes.httpStatus})${batchCodes.length === 1 ? ` · Key: ${batchCodes[0]}` : ''}`,
          });
          onNotify(
            'success',
            `Đã tạo & nạp ${batchCodes.length} Key gói ${relayCode} vào kho bán tự động`,
            batchCodes.length === 1 ? `Mã Key: ${batchCodes[0]}` : undefined
          );
        } catch (syncErr) {
          const syncMsg =
            syncErr instanceof Error ? syncErr.message : 'Kiểm tra lại Mã PIN Kho Key hoặc kết nối Worker.';
          setSyncFeedback({
            kind: 'error',
            title: `Đã tạo ${created.length} Key trong Firestore nhưng nạp kho KV thất bại`,
            detail: `${syncMsg} (Endpoint: POST ${syncEndpoint})`,
          });
          onNotify(
            'error',
            `Đã tạo ${created.length} Key trong Firestore nhưng nạp kho KV thất bại`,
            `${syncMsg} — Kiểm tra lại Mã PIN Kho Key rồi bấm Đồng bộ lại.`
          );
        }
      } else {
        if (created.length === 1) {
          onNotify('success', `Đã tạo Key ${created[0].code}`, `Gói ${planId} sẵn sàng gửi cho khách hàng.`);
        } else {
          onNotify('success', `Đã tạo hàng loạt ${created.length} License Key gói ${planId}`);
        }
        if (autoSyncBatch && !cleanPin) {
          onNotify(
            'info',
            'Lưu ý: Chưa nhập Mã PIN Kho Key',
            'Nhập Mã PIN ở khối Kho Key Bán Tự Động rồi bấm Đồng bộ lại để đưa lô Key này lên Bot duyệt Key.'
          );
        }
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
    try {
      await dopiBackend.revokeLicenseKey(code);
      onNotify('warning', `Đã thu hồi Key ${code}`, 'Key đã bị vô hiệu hóa ngay lập tức.');
    } catch (err) {
      onNotify('error', 'Không thể thu hồi Key', err instanceof Error ? err.message : undefined);
    }
  }

  async function handleDeleteSingleRevoked(keyItem: LicenseKey) {
    const targetId = keyItem.id || keyItem.code;
    if (!targetId || deletingKeyId || deletingAllRevoked) return;
    setDeletingKeyId(keyItem.code);
    try {
      await dopiBackend.deleteLicenseKey(targetId);
      onNotify('warning', `Đã xóa Key ${keyItem.code}`, 'Key đã thu hồi đã được xóa khỏi danh sách.');
    } catch (err) {
      onNotify('error', 'Không thể xóa Key', err instanceof Error ? err.message : undefined);
    } finally {
      setDeletingKeyId(null);
    }
  }

  async function handleDeleteAllRevoked() {
    if (deletingAllRevoked || revokedKeys.length === 0) return;
    setDeletingAllRevoked(true);
    try {
      const ids = revokedKeys.map((k) => k.id || k.code).filter(Boolean);
      const deletedCount = await dopiBackend.deleteRevokedLicenseKeys(ids);
      setConfirmDeleteRevoked(false);
      onNotify(
        'success',
        `Đã xóa ${deletedCount || revokedKeys.length} License Key đã thu hồi`,
        'Danh sách Key đã thu hồi đã được dọn sạch khỏi hệ thống.'
      );
    } catch (err) {
      onNotify(
        'error',
        'Không thể xóa các Key đã thu hồi',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setDeletingAllRevoked(false);
    }
  }

  return (
    <div className="space-y-6">
      {needsVerification && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <p className="text-sm font-bold text-amber-950">
                {isEmailUnverified
                  ? 'Xác thực Email để mở khóa phân hệ Super Admin'
                  : 'Không có quyền đọc dữ liệu Super Admin từ Firestore'}
              </p>
              <p className="text-xs text-amber-800 leading-relaxed">
                {isEmailUnverified
                  ? 'Bạn đang đăng nhập bằng Email & Mật khẩu chưa xác thực. Để bảo vệ hệ thống License Key và dữ liệu toàn bộ cửa hàng, vui lòng xác thực nhanh bằng Google (1 chạm) hoặc xác thực qua email.'
                  : 'Firestore từ chối quyền liệt kê license_keys / stores. Hãy kiểm tra bạn đã Publish file firestore.rules mới nhất trên Firebase Console và đăng nhập đúng tài khoản Admin (nhgb2605@gmail.com).'}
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
        <div className="inline-flex max-w-full overflow-x-auto no-scrollbar p-1 bg-slate-100 rounded-xl border border-[#E5E9F0]">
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
                  placeholder={'- Hỗ trợ cài giá bán riêng cho GrabFood, ShopeeFood, BeFood trên từng món.\n- Tối ưu lại mẫu hóa đơn sắc nét, không lệch phông.\n- Ưu đãi gói 3 tháng chỉ 150.000đ.'}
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

      {/* Kho Key Bán Tự Động (Cloudflare Worker KV Relay) */}
      <div className="fintech-card p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center shrink-0">
              <Database className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-[#0F172A]">
                Kho Key Bán Tự Động (Đồng bộ lên Bot Duyệt Key)
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5 leading-relaxed">
                Tồn kho Key thực tế đang mở bán tự động qua VietQR + Telegram Admin. Cảnh báo khi gói còn &le; 3 Key.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={stockLoading}
            onClick={() => void loadWarehouseStock()}
            className="min-h-[38px] px-3 rounded-lg border border-[#E5E9F0] bg-white hover:bg-slate-50 text-xs font-semibold text-[#0F172A] inline-flex items-center gap-1.5 shrink-0 transition-all active:scale-[0.98] disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${stockLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Làm mới tồn kho</span>
          </button>
        </div>

        {stockError && (
          <div className="p-3 rounded-xl bg-[#FFF1F2] border border-rose-200 text-xs text-[#E11D48] font-medium">
            {stockError}
          </div>
        )}

        {syncFeedback && (
          <div
            className={`p-3 rounded-xl border text-xs flex items-start justify-between gap-2.5 ${
              syncFeedback.kind === 'error'
                ? 'bg-[#FFF1F2] border-rose-200 text-rose-900'
                : 'bg-[#ECFDF5] border-emerald-200 text-emerald-950'
            }`}
          >
            <div className="min-w-0 space-y-0.5">
              <p
                className={`font-bold ${
                  syncFeedback.kind === 'error' ? 'text-[#E11D48]' : 'text-[#059669]'
                }`}
              >
                {syncFeedback.title}
              </p>
              <p className="leading-relaxed break-words">{syncFeedback.detail}</p>
            </div>
            <button
              type="button"
              onClick={() => setSyncFeedback(null)}
              aria-label="Đóng thông báo đồng bộ"
              className="p-1 rounded-md hover:bg-black/5 shrink-0"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* 4 Live Stock Cards (1T / 3T / 6T / 1N) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {KEY_WAREHOUSE_PLANS.map((plan) => {
            const count = warehouseStock ? warehouseStock[plan.code] : null;
            const isOut = count !== null && count === 0;
            const isLow = count !== null && count > 0 && count <= 3;
            const cardTone = isOut
              ? 'border-rose-200 bg-[#FFF1F2]/60'
              : isLow
                ? 'border-amber-300 bg-[#FFFBEB]/70'
                : 'border-[#E5E9F0] bg-[#F6F8FB]';
            const badgeCls = isOut
              ? 'bg-[#FFF1F2] text-[#E11D48] border-rose-200'
              : isLow
                ? 'bg-[#FFFBEB] text-[#D97706] border-amber-200'
                : 'bg-[#ECFDF5] text-[#059669] border-emerald-200';
            const badgeText = isOut ? 'Hết Key' : isLow ? 'Sắp hết (≤3)' : 'Sẵn sàng';

            return (
              <div key={plan.code} className={`rounded-xl border p-3.5 space-y-2 transition-colors ${cardTone}`}>
                <div className="flex items-center justify-between gap-1.5">
                  <span className="px-2 py-0.5 rounded-md bg-[#0F172A] text-white font-mono text-[11px] font-bold">
                    {plan.code}
                  </span>
                  {stockLoading && count === null ? (
                    <span className="h-5 w-16 rounded-full skeleton-shimmer" />
                  ) : count !== null ? (
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold whitespace-nowrap ${badgeCls}`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          isOut ? 'bg-[#E11D48]' : isLow ? 'bg-[#D97706]' : 'bg-[#059669]'
                        }`}
                        aria-hidden="true"
                      />
                      <span>{badgeText}</span>
                    </span>
                  ) : null}
                </div>

                <div>
                  <p className="text-xs font-bold text-[#0F172A]">
                    {plan.name} · <span className="font-mono tabular-nums">{formatVnd(plan.priceVnd)}</span>
                  </p>
                  <p
                    className={`mt-1 text-xl font-extrabold font-mono tabular-nums ${
                      isOut ? 'text-[#E11D48]' : isLow ? 'text-[#D97706]' : 'text-[#0F172A]'
                    }`}
                  >
                    {count === null ? '—' : `${count} Key`}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        {/* Firestore Ready-to-Sync Breakdown & Endpoint Visibility */}
        <div className="px-3 py-2 rounded-lg bg-[#F6F8FB] border border-[#E5E9F0] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#64748B]">
          <span className="font-mono tabular-nums">
            Firestore sẵn sàng đồng bộ:{' '}
            <strong className="text-[#0F172A]">
              1T ({syncAnalysis.grouped['1T'].length}) · 3T ({syncAnalysis.grouped['3T'].length}) · 6T ({syncAnalysis.grouped['6T'].length}) · 1N ({syncAnalysis.grouped['1N'].length})
            </strong>
            {syncAnalysis.unmatchedKeys.length > 0 && (
              <span className="text-[#E11D48] font-semibold">
                {' '}
                · {syncAnalysis.unmatchedKeys.length} Key chưa rõ gói
              </span>
            )}
          </span>
          <span className="font-mono truncate max-w-full">
            {buildKeyRelayUrl('/api/admin/sync-keys')}
          </span>
        </div>

        {/* PIN Input + Full Replace Sync Controls */}
        <div className="pt-2 border-t border-[#E5E9F0] flex flex-col lg:flex-row lg:items-end justify-between gap-3">
          <div className="flex-1 min-w-0 max-w-md">
            <label htmlFor="admin-warehouse-pin" className="block text-xs font-semibold text-slate-700 mb-1">
              Mã PIN Kho Key (chỉ lưu tạm trong phiên trình duyệt)
            </label>
            <div className="relative flex items-center">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none" aria-hidden="true" />
              <input
                id="admin-warehouse-pin"
                ref={pinInputRef}
                type={showPin ? 'text' : 'password'}
                value={adminPin}
                onChange={(e) => handleAdminPinChange(e.target.value)}
                autoComplete="off"
                placeholder="Nhập Mã PIN Kho Key để đồng bộ..."
                className="w-full h-10 pl-9 pr-10 text-sm font-mono border border-[#E5E9F0] rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
              />
              <button
                type="button"
                onClick={() => setShowPin((v) => !v)}
                aria-label={showPin ? 'Ẩn mã PIN' : 'Hiện mã PIN'}
                className="absolute right-2 p-1.5 rounded-md text-slate-400 hover:text-slate-700"
              >
                {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="button"
            disabled={syncBusy || needsVerification}
            onClick={() => void handleFullSyncUnused()}
            className="min-h-[42px] sm:h-10 px-4 rounded-xl sm:rounded-lg bg-[#2563EB] hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-all active:scale-[0.98]"
          >
            {syncBusy ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <UploadCloud className="w-4 h-4" aria-hidden="true" />
            )}
            <span>
              {syncBusy
                ? 'Đang đồng bộ kho...'
                : `Đồng bộ lại toàn bộ Key chưa sử dụng (${stats.unusedKeyCount})`}
            </span>
          </button>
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
              {MASTER_PLANS.map((p) => {
                const relayMatch = KEY_WAREHOUSE_PLANS.find((w) => w.firestorePlanId === p.id);
                return (
                  <option key={p.id} value={p.id}>
                    {p.name} ({relayMatch?.code || p.id}) — {formatVnd(relayMatch?.priceVnd ?? p.priceVnd)} ({p.durationDays} ngày)
                  </option>
                );
              })}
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
              <span>{busy ? 'Đang tạo...' : 'Tạo Key ngay'}</span>
            </button>
          </div>
        </div>

        <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#0F172A] cursor-pointer pt-0.5">
          <input
            type="checkbox"
            checked={autoSyncBatch}
            onChange={(e) => setAutoSyncBatch(e.target.checked)}
            className="w-4 h-4 accent-[#2563EB] rounded"
          />
          <span>Tự động nạp lô Key này vào kho bán tự động (dùng Mã PIN đã nhập ở trên)</span>
        </label>
      </form>

      {/* License Keys Table + Mobile Cards */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="px-4 sm:px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-[#0F172A]">Danh sách License Key đã phát hành</h3>
          <div className="flex flex-wrap items-center gap-2 max-w-full">
            {revokedKeys.length > 0 && !confirmDeleteRevoked && (
              <button
                type="button"
                disabled={deletingAllRevoked || needsVerification}
                onClick={() => setConfirmDeleteRevoked(true)}
                className="min-h-[34px] px-3 py-1.5 rounded-lg border border-rose-200 bg-[#FFF1F2] hover:bg-rose-100 disabled:opacity-50 text-[#E11D48] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="tabular-nums">Xóa key đã thu hồi ({revokedKeys.length})</span>
              </button>
            )}
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg text-xs font-semibold overflow-x-auto no-scrollbar max-w-full">
              {[
                { id: 'all', label: 'Tất cả' },
                { id: 'unused', label: 'Chưa dùng' },
                { id: 'active', label: 'Đã kích hoạt' },
                {
                  id: 'revoked',
                  label: revokedKeys.length > 0 ? `Đã thu hồi (${revokedKeys.length})` : 'Đã thu hồi',
                },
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
        </div>

        {confirmDeleteRevoked && revokedKeys.length > 0 && (
          <div className="px-4 sm:px-5 py-3 bg-[#FFF1F2] border-b border-rose-200 flex flex-wrap items-center justify-between gap-2.5">
            <p className="text-xs font-medium text-rose-900 flex-1 min-w-[200px]">
              Xác nhận xóa vĩnh viễn{' '}
              <strong className="font-mono tabular-nums">{revokedKeys.length}</strong> License Key đã thu hồi khỏi hệ thống? Thao tác này không thể hoàn tác.
            </p>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={deletingAllRevoked}
                onClick={() => setConfirmDeleteRevoked(false)}
                className="min-h-[36px] px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={deletingAllRevoked || needsVerification}
                onClick={() => void handleDeleteAllRevoked()}
                className="min-h-[36px] px-3.5 rounded-lg bg-[#E11D48] hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                {deletingAllRevoked ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span className="tabular-nums">
                  {deletingAllRevoked ? 'Đang xóa...' : `Xác nhận xóa (${revokedKeys.length})`}
                </span>
              </button>
            </div>
          </div>
        )}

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
                    const isDeletingThis = deletingKeyId === k.code;
                    return (
                      <tr key={k.id || k.code} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-mono font-bold text-[#0F172A] whitespace-nowrap">
                          {k.code}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap">
                          <span className="font-semibold text-[#0F172A]">{k.planId}</span> · {formatVnd(Number(k.priceVnd) || 0)}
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
                            {k.status !== 'revoked' ? (
                              <button
                                type="button"
                                onClick={() => handleRevoke(k.code)}
                                aria-label={`Thu hồi Key ${k.code}`}
                                className="px-2.5 py-1.5 rounded-lg border border-rose-200 hover:bg-[#FFF1F2] text-[#E11D48] font-semibold inline-flex items-center gap-1"
                              >
                                <Ban className="w-3.5 h-3.5" />
                                <span>Thu hồi</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={isDeletingThis || deletingAllRevoked || needsVerification}
                                onClick={() => void handleDeleteSingleRevoked(k)}
                                aria-label={`Xóa Key đã thu hồi ${k.code}`}
                                className="px-2.5 py-1.5 rounded-lg border border-rose-200 hover:bg-[#FFF1F2] disabled:opacity-50 text-[#E11D48] font-semibold inline-flex items-center gap-1"
                              >
                                {isDeletingThis ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                                ) : (
                                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                )}
                                <span>{isDeletingThis ? 'Đang xóa...' : 'Xóa'}</span>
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
                const isDeletingThis = deletingKeyId === k.code;
                return (
                  <div key={k.id || k.code} className="p-3.5 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-[#0F172A] min-w-0 truncate">{k.code}</span>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-semibold shrink-0 ${meta.cls}`}>
                        {meta.text}
                      </span>
                    </div>
                    <p className="text-[11px] font-mono tabular-nums text-[#64748B] truncate">
                      Gói {k.planId} · {formatVnd(Number(k.priceVnd) || 0)} {k.activatedByEmail ? `· ${k.activatedByEmail}` : ''}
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
                      {k.status !== 'revoked' ? (
                        <button
                          type="button"
                          onClick={() => handleRevoke(k.code)}
                          className="h-8 px-3 rounded-lg border border-rose-200 bg-[#FFF1F2] text-[#E11D48] font-semibold shrink-0"
                        >
                          Thu hồi
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isDeletingThis || deletingAllRevoked || needsVerification}
                          onClick={() => void handleDeleteSingleRevoked(k)}
                          aria-label={`Xóa Key đã thu hồi ${k.code}`}
                          className="h-8 px-3 rounded-lg border border-rose-200 bg-[#FFF1F2] hover:bg-rose-100 disabled:opacity-50 text-[#E11D48] font-semibold inline-flex items-center gap-1 shrink-0"
                        >
                          {isDeletingThis ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          <span>{isDeletingThis ? 'Đang xóa...' : 'Xóa'}</span>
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
