import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Calculator,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Crown,
  ExternalLink,
  KeyRound,
  Loader2,
  Lock,
  MessageCircle,
  QrCode,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { DOPI_INCOME_APP_URL } from '../config/firebaseConfig';
import { dopiBackend } from '../services/backend';
import type { AuthSession } from '../types/pos';
import {
  ADMIN_BANK_CONFIG,
  buildAdminVietQrImageUrl,
  clearPendingKeyOrder,
  confirmKeyTransfer,
  createKeyPurchaseOrder,
  fetchKeyOrderStatus,
  fetchKeyWarehouseStock,
  KEY_ORDER_POLL_INTERVAL_MS,
  KEY_ORDER_POLL_TIMEOUT_MS,
  KEY_WAREHOUSE_PLANS,
  loadPendingKeyOrder,
  savePendingKeyOrder,
  type KeyWarehousePlan,
  type PendingKeyOrder,
  type RelayKeyStock,
} from '../utils/keyApprovalRelay';
import { ZALO_BUY_KEY_DISPLAY } from '../utils/notifications';
import { formatDateTime, formatVnd } from '../utils/posMath';

interface UpgradeModalProps {
  open: boolean;
  locked: boolean;
  storeId: string;
  storeName?: string;
  actor: AuthSession;
  onClose: () => void;
  onSuccess: (planName: string, expiresAt: number) => void;
  onAutoActivated?: (planName: string, expiresAt: number) => void;
  onNotify?: (kind: 'success' | 'info' | 'warning' | 'error' | 'order', title: string, description?: string) => void;
}

type ModalStep = 'select' | 'payment' | 'waiting' | 'approved' | 'rejected';

function formatElapsedWait(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function UpgradeModal({
  open,
  locked,
  storeId,
  storeName,
  actor,
  onClose,
  onSuccess,
  onAutoActivated,
  onNotify,
}: UpgradeModalProps) {
  const [step, setStep] = useState<ModalStep>('select');
  const [stock, setStock] = useState<RelayKeyStock | null>(null);
  const [stockLoading, setStockLoading] = useState(false);
  const [stockError, setStockError] = useState('');

  const [savedPending, setSavedPending] = useState<PendingKeyOrder | null>(null);
  const [checkingPendingOnOpen, setCheckingPendingOnOpen] = useState(false);
  const [activeOrder, setActiveOrder] = useState<PendingKeyOrder | null>(null);
  const [creatingPlanCode, setCreatingPlanCode] = useState<string | null>(null);
  const [qrImageError, setQrImageError] = useState(false);

  const [confirmingTransfer, setConfirmingTransfer] = useState(false);
  const [manualChecking, setManualChecking] = useState(false);
  const [pollTimedOut, setPollTimedOut] = useState(false);
  const [waitSeconds, setWaitSeconds] = useState(0);
  const [remindingCooldown, setRemindingCooldown] = useState(0);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const [approvedKey, setApprovedKey] = useState('');
  const [approvedPlanName, setApprovedPlanName] = useState('');
  const [approvedExpiry, setApprovedExpiry] = useState<number>(0);
  const [autoRedeeming, setAutoRedeeming] = useState(false);
  const [autoRedeemSucceeded, setAutoRedeemSucceeded] = useState(false);
  const [autoRedeemError, setAutoRedeemError] = useState('');
  const [retryingRedeem, setRetryingRedeem] = useState(false);
  const [rejectedReason, setRejectedReason] = useState('');

  const [keyCode, setKeyCode] = useState('');
  const [manualLoading, setManualLoading] = useState(false);
  const [manualError, setManualError] = useState<string | null>(null);
  const [flowError, setFlowError] = useState<string | null>(null);

  const redeemingLockRef = useRef(false);
  const pollIntervalRef = useRef<number | null>(null);
  const onAutoActivatedRef = useRef(onAutoActivated);
  const onNotifyRef = useRef(onNotify);

  useEffect(() => {
    onAutoActivatedRef.current = onAutoActivated;
  }, [onAutoActivated]);

  useEffect(() => {
    onNotifyRef.current = onNotify;
  }, [onNotify]);

  const notify = useCallback(
    (kind: 'success' | 'info' | 'warning' | 'error' | 'order', title: string, description?: string) => {
      onNotifyRef.current?.(kind, title, description);
    },
    []
  );

  const stopPolling = useCallback(() => {
    if (pollIntervalRef.current !== null) {
      window.clearInterval(pollIntervalRef.current);
      pollIntervalRef.current = null;
    }
  }, []);

  const loadStock = useCallback(async () => {
    setStockLoading(true);
    setStockError('');
    try {
      const next = await fetchKeyWarehouseStock();
      setStock(next);
    } catch (err) {
      setStockError(
        err instanceof Error ? err.message : 'Không tải được số lượng Key sẵn có từ máy chủ.'
      );
    } finally {
      setStockLoading(false);
    }
  }, []);

  const redeemApprovedLicenseKey = useCallback(
    async (licenseKey: string, fallbackPlanName: string) => {
      const cleanedKey = licenseKey.trim().toUpperCase();
      if (!cleanedKey) return;

      // Immediately stop polling, turn off spinners, and display the Key BEFORE Firestore activation
      stopPolling();
      setManualChecking(false);
      setConfirmingTransfer(false);
      setPollTimedOut(false);
      setApprovedKey(cleanedKey);
      setApprovedPlanName(fallbackPlanName);
      setApprovedExpiry(0);
      setAutoRedeemError('');
      setAutoRedeemSucceeded(false);
      setAutoRedeeming(true);
      setStep('approved');

      try {
        const res = await dopiBackend.redeemLicenseKey(storeId, cleanedKey, actor);
        setApprovedPlanName(res.planName);
        setApprovedExpiry(res.expiresAt);
        setAutoRedeemSucceeded(true);
        setAutoRedeemError('');
        clearPendingKeyOrder();
        setSavedPending(null);
        onAutoActivatedRef.current?.(res.planName, res.expiresAt);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Chưa tự động kích hoạt được Key.';
        setAutoRedeemSucceeded(false);
        setAutoRedeemError(msg);
      } finally {
        setAutoRedeeming(false);
      }
    },
    [storeId, actor, stopPolling]
  );

  const redeemApprovedLicenseKeyRef = useRef(redeemApprovedLicenseKey);
  useEffect(() => {
    redeemApprovedLicenseKeyRef.current = redeemApprovedLicenseKey;
  }, [redeemApprovedLicenseKey]);

  useEffect(() => {
    if (!open) {
      stopPolling();
      return;
    }
    redeemingLockRef.current = false;
    setStep('select');
    setFlowError(null);
    setManualError(null);
    setManualChecking(false);
    setPollTimedOut(false);
    setQrImageError(false);

    const pending = loadPendingKeyOrder(storeId);
    setSavedPending(pending);
    void loadStock();

    let cancelled = false;
    if (pending?.orderId) {
      setCheckingPendingOnOpen(true);
      void (async () => {
        try {
          const res = await fetchKeyOrderStatus(pending.orderId);
          if (cancelled) return;
          if (res.status === 'approved' && res.licenseKey) {
            if (redeemingLockRef.current) return;
            redeemingLockRef.current = true;
            setActiveOrder(pending);
            await redeemApprovedLicenseKeyRef.current(res.licenseKey, pending.planName);
            redeemingLockRef.current = false;
            return;
          }
          if (res.status === 'rejected') {
            clearPendingKeyOrder();
            setSavedPending(null);
            if (pending.phase === 'waiting') {
              setActiveOrder(pending);
              setRejectedReason(
                'Admin chưa nhận được giao dịch khớp với mã đơn này. Nếu bạn đã chuyển khoản thành công, vui lòng bấm nút Zalo bên dưới kèm ảnh biên lai để được hỗ trợ cấp Key ngay lập tức.'
              );
              setStep('rejected');
            }
            return;
          }
          if (res.notFound && pending.phase === 'waiting') {
            clearPendingKeyOrder();
            setSavedPending(null);
          }
        } catch {
          // Keep pending order banner available so customer can resume or retry manually
        } finally {
          if (!cancelled) setCheckingPendingOnOpen(false);
        }
      })();
    } else {
      setCheckingPendingOnOpen(false);
    }

    return () => {
      cancelled = true;
      stopPolling();
    };
  }, [open, storeId, loadStock, stopPolling]);

  // Wait elapsed clock & remind cooldown tick
  useEffect(() => {
    if (!open || step !== 'waiting') {
      setWaitSeconds(0);
      return;
    }
    const timer = window.setInterval(() => {
      setWaitSeconds((s) => s + 1);
      setRemindingCooldown((c) => (c > 0 ? c - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [open, step]);

  // Real-time anti-cache status polling every 4s (auto-stops after 15 minutes)
  useEffect(() => {
    stopPolling();
    if (!open || step !== 'waiting' || !activeOrder?.orderId) return;

    let cancelled = false;
    const orderId = activeOrder.orderId;
    const fallbackPlanName = activeOrder.planName;
    const pollStartedAt = Date.now();
    setPollTimedOut(false);

    const checkOnce = async () => {
      if (cancelled || redeemingLockRef.current) return;
      try {
        const res = await fetchKeyOrderStatus(orderId);
        if (cancelled) return;

        if (res.notFound) {
          stopPolling();
          clearPendingKeyOrder();
          setSavedPending(null);
          setRejectedReason(
            'Mã đơn này đã hết hạn hoặc không còn tồn tại trên hệ thống. Nếu bạn đã chuyển khoản, hãy bấm nút Zalo bên dưới kèm ảnh biên lai để Admin cấp Key ngay.'
          );
          setStep('rejected');
          return;
        }

        if (res.status === 'approved' && res.licenseKey) {
          redeemingLockRef.current = true;
          stopPolling();
          await redeemApprovedLicenseKeyRef.current(res.licenseKey, fallbackPlanName);
          redeemingLockRef.current = false;
          return;
        }

        if (res.status === 'rejected') {
          stopPolling();
          clearPendingKeyOrder();
          setSavedPending(null);
          setRejectedReason(
            'Admin chưa nhận được giao dịch khớp với mã đơn này. Nếu bạn đã chuyển khoản thành công, vui lòng bấm nút Zalo bên dưới kèm ảnh biên lai để được hỗ trợ cấp Key ngay lập tức.'
          );
          setStep('rejected');
        }
      } catch {
        // Silent retry on next 4s tick
      }
    };

    void checkOnce();
    pollIntervalRef.current = window.setInterval(() => {
      if (Date.now() - pollStartedAt >= KEY_ORDER_POLL_TIMEOUT_MS) {
        stopPolling();
        if (!cancelled) {
          setPollTimedOut(true);
        }
        return;
      }
      void checkOnce();
    }, KEY_ORDER_POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      stopPolling();
    };
  }, [open, step, activeOrder?.orderId, activeOrder?.planName, stopPolling]);

  if (!open) return null;

  async function handleCopyText(field: string, value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      notify('info', `Đã sao chép ${label}`, value);
      window.setTimeout(() => setCopiedField((prev) => (prev === field ? null : prev)), 2000);
    } catch {
      notify('info', `${label}: ${value}`);
    }
  }

  async function handleCopyOrderForZalo(orderId?: string) {
    if (!orderId) return;
    try {
      await navigator.clipboard.writeText(orderId);
      notify(
        'info',
        `Đã chép mã đơn ${orderId}`,
        'Hãy dán mã đơn này vào khung chat Zalo để Admin đối soát nhanh nhất.'
      );
    } catch {
      notify('info', `Mã đơn của bạn: ${orderId}`);
    }
  }

  async function handleSelectPlanForVietQr(plan: KeyWarehousePlan) {
    if (creatingPlanCode) return;
    setFlowError(null);
    setCreatingPlanCode(plan.code);
    try {
      const { orderId } = await createKeyPurchaseOrder({
        storeId,
        storeName: storeName?.trim() || actor.name || storeId,
        ownerEmail: actor.email,
        planCode: plan.code,
        planName: plan.name,
        amount: plan.priceVnd,
      });
      const pending: PendingKeyOrder = {
        orderId,
        storeId,
        planCode: plan.code,
        planName: plan.name,
        amount: plan.priceVnd,
        phase: 'payment',
        createdAt: Date.now(),
      };
      savePendingKeyOrder(pending);
      setSavedPending(pending);
      setActiveOrder(pending);
      setQrImageError(false);
      setStep('payment');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể tạo đơn thanh toán VietQR.';
      setFlowError(msg);
      notify('error', 'Không tạo được mã thanh toán', msg);
    } finally {
      setCreatingPlanCode(null);
    }
  }

  function handleResumePendingOrder() {
    if (!savedPending) return;
    setFlowError(null);
    setQrImageError(false);
    setActiveOrder(savedPending);
    setStep(savedPending.phase === 'waiting' ? 'waiting' : 'payment');
  }

  function handleDiscardPendingOrder() {
    clearPendingKeyOrder();
    setSavedPending(null);
    notify('info', 'Đã xóa đơn chờ cũ');
  }

  async function handleConfirmTransfer() {
    if (!activeOrder || confirmingTransfer) return;
    setFlowError(null);
    setConfirmingTransfer(true);
    try {
      await confirmKeyTransfer(activeOrder.orderId);
      const updated: PendingKeyOrder = { ...activeOrder, phase: 'waiting' };
      savePendingKeyOrder(updated);
      setSavedPending(updated);
      setActiveOrder(updated);
      setRemindingCooldown(15);
      redeemingLockRef.current = false;
      setStep('waiting');
      notify('info', 'Đã gửi yêu cầu duyệt giao dịch', `Mã đơn ${activeOrder.orderId} đang chờ Admin xác nhận.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể gửi thông báo xác nhận chuyển khoản.';
      setFlowError(msg);
      notify('error', 'Gửi xác nhận thất bại', msg);
    } finally {
      setConfirmingTransfer(false);
    }
  }

  async function handleRemindAdmin() {
    if (!activeOrder || remindingCooldown > 0 || confirmingTransfer) return;
    setConfirmingTransfer(true);
    try {
      await confirmKeyTransfer(activeOrder.orderId);
      setRemindingCooldown(15);
      notify('success', 'Đã gửi lại thông báo nhắc Admin duyệt đơn', activeOrder.orderId);
    } catch (err) {
      notify(
        'error',
        'Không thể gửi nhắc lại',
        err instanceof Error ? err.message : 'Vui lòng liên hệ Zalo để được hỗ trợ ngay.'
      );
    } finally {
      setConfirmingTransfer(false);
    }
  }

  async function handleCheckStatusNow() {
    if (!activeOrder?.orderId || manualChecking || redeemingLockRef.current) return;
    setManualChecking(true);
    setPollTimedOut(false);
    try {
      const res = await fetchKeyOrderStatus(activeOrder.orderId);
      if (res.notFound) {
        stopPolling();
        clearPendingKeyOrder();
        setSavedPending(null);
        setRejectedReason(
          'Mã đơn này đã hết hạn hoặc không còn tồn tại trên hệ thống. Nếu bạn đã chuyển khoản, hãy bấm nút Zalo bên dưới kèm ảnh biên lai để Admin cấp Key ngay.'
        );
        setStep('rejected');
        return;
      }

      if (res.status === 'approved' && res.licenseKey) {
        redeemingLockRef.current = true;
        stopPolling();
        await redeemApprovedLicenseKeyRef.current(res.licenseKey, activeOrder.planName);
        redeemingLockRef.current = false;
        return;
      }

      if (res.status === 'rejected') {
        stopPolling();
        clearPendingKeyOrder();
        setSavedPending(null);
        setRejectedReason(
          'Admin chưa nhận được giao dịch khớp với mã đơn này. Nếu bạn đã chuyển khoản thành công, vui lòng bấm nút Zalo bên dưới kèm ảnh biên lai để được hỗ trợ cấp Key ngay lập tức.'
        );
        setStep('rejected');
        return;
      }

      notify(
        'info',
        'Đơn vẫn đang chờ duyệt',
        'Nếu Admin vừa bấm Duyệt trên Telegram, hệ thống có thể cần thêm vài giây để đồng bộ — vui lòng bấm kiểm tra lại.'
      );
    } catch (err) {
      notify(
        'error',
        'Chưa kiểm tra được trạng thái đơn',
        err instanceof Error ? err.message : 'Vui lòng thử lại sau vài giây.'
      );
    } finally {
      setManualChecking(false);
    }
  }

  async function handleRetryAutoRedeem() {
    if (!approvedKey || retryingRedeem || autoRedeeming) return;
    setRetryingRedeem(true);
    await redeemApprovedLicenseKey(approvedKey, approvedPlanName);
    setRetryingRedeem(false);
  }

  async function handleManualActivate(e: FormEvent) {
    e.preventDefault();
    setManualError(null);
    const cleaned = keyCode.trim().toUpperCase().replace(/\s+/g, '').replace(/[–—]/g, '-');
    if (!cleaned) {
      setManualError('Vui lòng nhập mã License Key hợp lệ (VD: DOPI-3M-XXXX-XXXX).');
      return;
    }
    setManualLoading(true);
    try {
      const res = await dopiBackend.redeemLicenseKey(storeId, cleaned, actor);
      setKeyCode('');
      clearPendingKeyOrder();
      onSuccess(res.planName, res.expiresAt);
    } catch (err) {
      setManualError(err instanceof Error ? err.message : 'Không thể kích hoạt License Key.');
    } finally {
      setManualLoading(false);
    }
  }

  const vietQrUrl = activeOrder ? buildAdminVietQrImageUrl(activeOrder.amount, activeOrder.orderId) : '';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="upgrade-modal-title"
      className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/55 backdrop-blur-xs overflow-y-auto"
    >
      <div className="w-full max-w-4xl bg-white border border-[#E5E9F0] rounded-t-2xl sm:rounded-xl shadow-[0_16px_48px_rgba(15,23,42,0.2)] overflow-hidden sm:my-auto max-h-[94vh] flex flex-col animate-sheet-up sm:animate-none">
        {/* Top Modal Header */}
        <div className="flex items-start justify-between gap-3 px-4 sm:px-6 py-4 border-b border-slate-800 bg-[#0F172A] text-white shrink-0">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-400">
              <Crown className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>
                {locked ? 'Thời gian dùng thử hoặc bản quyền đã hết hạn' : 'Gói Master Business · Tự động 24/7'}
              </span>
            </div>
            <h2 id="upgrade-modal-title" className="text-base sm:text-xl font-bold mt-1 tracking-tight leading-snug">
              {step === 'payment'
                ? 'Thanh toán chuyển khoản VietQR'
                : step === 'waiting'
                  ? 'Đang chờ Admin xác nhận giao dịch'
                  : step === 'approved'
                    ? autoRedeemSucceeded
                      ? 'Kích hoạt Master Business thành công!'
                      : 'Admin đã duyệt & cấp Key thành công!'
                    : step === 'rejected'
                      ? 'Chưa đối soát được giao dịch'
                      : locked
                        ? 'Kích hoạt gói Master Business để tiếp tục'
                        : 'Mua & Gia hạn DOPI POS Master Business'}
            </h2>
          </div>
          {(!locked || step === 'approved') && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng hộp thoại nâng cấp"
              className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Scrollable Content Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 pb-safe">
          {locked && step !== 'approved' && (
            <div className="flex items-start gap-3 p-3.5 rounded-xl bg-[#FFF1F2] border border-rose-200 text-xs sm:text-sm text-[#E11D48]">
              <Lock className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <p className="leading-relaxed">
                Các tính năng tạo đơn và vận hành đang tạm khóa. Chọn gói mua qua VietQR tự động hoặc nhập{' '}
                <strong className="font-bold">License Key</strong> bên dưới để mở khóa ngay tức thì.
              </p>
            </div>
          )}

          {flowError && (
            <div className="p-3.5 rounded-xl bg-[#FFF1F2] border border-rose-200 text-xs text-[#E11D48] font-medium flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{flowError}</span>
            </div>
          )}

          {/* STEP 1: CHOOSE MASTER BUSINESS PLAN + RESTORE PENDING + MANUAL KEY */}
          {step === 'select' && (
            <>
              {/* Pending Order Restore Banner */}
              {savedPending && (
                <div className="p-3.5 sm:p-4 rounded-xl bg-[#EFF6FF] border border-blue-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-xs sm:text-sm font-bold text-[#0F172A] flex items-center gap-1.5">
                      <Clock className="w-4 h-4 text-[#2563EB] shrink-0" aria-hidden="true" />
                      <span>
                        Bạn đang có đơn mua Key <span className="font-mono text-[#2563EB]">{savedPending.orderId}</span> chưa hoàn tất
                      </span>
                    </p>
                    <p className="text-xs text-slate-600 font-mono tabular-nums">
                      {savedPending.planName} · {formatVnd(savedPending.amount)} ·{' '}
                      {checkingPendingOnOpen
                        ? 'Đang tự động kiểm tra trạng thái...'
                        : savedPending.phase === 'waiting'
                          ? 'Đang chờ duyệt'
                          : 'Chờ chuyển khoản'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleDiscardPendingOrder}
                      className="min-h-[38px] px-3 rounded-lg border border-blue-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-600"
                    >
                      Hủy đơn cũ
                    </button>
                    <button
                      type="button"
                      onClick={handleResumePendingOrder}
                      className="min-h-[38px] px-3.5 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Quay lại đơn chờ</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Plan Cards Header & Refresh */}
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-[#0F172A]">
                    Bước 1 · Chọn gói Master Business (Duyệt Key tự động)
                  </h3>
                  <p className="text-xs text-[#64748B]">
                    Thanh toán VietQR, hệ thống tự động nạp thời hạn ngay sau khi Admin duyệt 1 chạm.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={stockLoading}
                  onClick={() => void loadStock()}
                  className="h-8 px-2.5 rounded-lg border border-[#E5E9F0] bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1 shrink-0"
                >
                  <RefreshCw className={`w-3 h-3 ${stockLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                  <span className="hidden sm:inline">Cập nhật kho</span>
                </button>
              </div>

              {stockError && (
                <div className="p-3 rounded-xl bg-[#FFFBEB] border border-amber-200 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
                  <span>{stockError}</span>
                  <a
                    href={ADMIN_BANK_CONFIG.zaloUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-bold text-[#2563EB] underline inline-flex items-center gap-1"
                  >
                    Nhắn Zalo mua trực tiếp <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              )}

              {/* 4 Plan Cards Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {KEY_WAREHOUSE_PLANS.map((plan) => {
                  const stockCount = stock ? stock[plan.code] : null;
                  const outOfStock = stockCount !== null && stockCount === 0;
                  const badgeCls =
                    plan.badgeTone === 'amber'
                      ? 'bg-amber-100 text-[#D97706]'
                      : plan.badgeTone === 'emerald'
                        ? 'bg-[#ECFDF5] text-[#059669]'
                        : 'bg-[#EFF6FF] text-[#2563EB]';

                  return (
                    <div
                      key={plan.code}
                      className={`flex flex-col justify-between p-4 rounded-xl border transition-all ${
                        plan.highlight
                          ? 'border-amber-300 bg-[#FFFBEB]/55 shadow-[0_2px_10px_rgba(217,119,6,0.08)]'
                          : 'border-[#E5E9F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-1.5 min-h-[22px] mb-1.5">
                          {plan.badge ? (
                            <span
                              className={`text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded whitespace-nowrap ${badgeCls}`}
                            >
                              {plan.badge}
                            </span>
                          ) : (
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                              {plan.code}
                            </span>
                          )}
                          <span className="text-[10px] font-mono font-bold text-slate-500">{plan.code}</span>
                        </div>

                        <h4 className="text-[15px] font-bold text-[#0F172A]">{plan.name}</h4>
                        <p className="mt-1 text-xs text-[#64748B] min-h-[32px] leading-snug">{plan.audience}</p>
                        <p className="mt-2.5 text-xl font-extrabold font-mono tabular-nums text-[#0F172A]">
                          {formatVnd(plan.priceVnd)}
                        </p>
                        <p className="mt-0.5 text-[11px] font-semibold text-[#2563EB] font-mono tabular-nums">
                          {plan.pricePerMonthLabel} · {plan.durationDays} ngày
                        </p>

                        {/* Live Stock Pill */}
                        <div className="mt-2.5 min-h-[24px] flex items-center">
                          {stockLoading && stockCount === null ? (
                            <span className="h-5 w-24 rounded-full skeleton-shimmer" />
                          ) : stockCount === null ? (
                            <span className="text-[11px] text-slate-500">Chưa rõ tồn kho</span>
                          ) : outOfStock ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[11px] font-semibold">
                              <span className="w-1.5 h-1.5 rounded-full bg-slate-400" aria-hidden="true" />
                              Hết Key tự động
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#ECFDF5] text-[#059669] text-[11px] font-bold tabular-nums">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#059669]" aria-hidden="true" />
                              Còn {stockCount} Key sẵn
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="mt-3.5 pt-3 border-t border-slate-100">
                        {outOfStock ? (
                          <a
                            href={ADMIN_BANK_CONFIG.zaloUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="w-full min-h-[42px] sm:h-9 px-3 rounded-xl sm:rounded-lg border border-blue-200 bg-[#EFF6FF] hover:bg-blue-100 text-[#2563EB] text-xs font-semibold flex items-center justify-center gap-1.5 text-center transition-all active:scale-[0.98]"
                          >
                            <MessageCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>Liên hệ Zalo để mua gói này</span>
                          </a>
                        ) : (
                          <button
                            type="button"
                            disabled={creatingPlanCode !== null || stockCount === null}
                            onClick={() => void handleSelectPlanForVietQr(plan)}
                            className={`w-full min-h-[42px] sm:h-9 px-3 rounded-xl sm:rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all active:scale-[0.98] disabled:opacity-60 ${
                              plan.highlight
                                ? 'bg-[#0F172A] hover:bg-slate-800 text-white'
                                : 'bg-[#2563EB] hover:bg-blue-700 text-white'
                            }`}
                          >
                            {creatingPlanCode === plan.code ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                            ) : (
                              <QrCode className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            )}
                            <span>
                              {creatingPlanCode === plan.code ? 'Đang tạo đơn...' : 'Thanh toán qua VietQR'}
                            </span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Ecosystem Perk Banner: DOPI Tính lương */}
              <div className="p-3.5 sm:p-4 rounded-xl bg-[#ECFDF5]/70 border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0 space-y-0.5">
                  <p className="text-xs sm:text-sm font-bold text-[#0F172A] flex items-center gap-1.5">
                    <Calculator className="w-4 h-4 text-[#059669] shrink-0" aria-hidden="true" />
                    <span>Ưu đãi kèm App Tính lương DOPI Income</span>
                  </p>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Đăng ký gói Master từ <strong className="text-[#059669]">3 tháng</strong> trở lên được{' '}
                    <strong className="text-[#059669]">tặng FREE Key 3 tháng</strong> App Tính lương. Gói{' '}
                    <strong className="text-[#0F172A]">1 tháng</strong> được{' '}
                    <strong className="text-[#2563EB]">chiết khấu 5%</strong> khi mua Key 1 tháng App Tính lương.
                  </p>
                </div>
                <a
                  href={DOPI_INCOME_APP_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-9 px-3.5 rounded-lg bg-white hover:bg-emerald-50 border border-emerald-300 text-[#059669] text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                >
                  <span>Mở App Tính lương</span>
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                </a>
              </div>

              {/* Manual License Key Activation Form (Preserved) */}
              <form onSubmit={handleManualActivate} className="p-4 sm:p-5 rounded-xl bg-[#F6F8FB] border border-[#E5E9F0]">
                <label htmlFor="license-key-input" className="block text-sm font-semibold text-[#0F172A]">
                  Hoặc nhập mã License Key sẵn có để kích hoạt ngay
                </label>
                <p className="mt-0.5 text-xs text-[#64748B]">
                  Mỗi mã License Key chỉ sử dụng một lần duy nhất và tự động cộng dồn thời hạn vào tài khoản của quán.
                </p>

                <div className="mt-3 flex flex-col sm:flex-row gap-2.5">
                  <div className="relative flex-1 min-w-0">
                    <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                    <input
                      id="license-key-input"
                      type="text"
                      value={keyCode}
                      onChange={(e) => setKeyCode(e.target.value.toUpperCase())}
                      placeholder="VD: DOPI-1M-AB12-CD34"
                      className="w-full h-10 pl-9 pr-3 text-sm font-mono uppercase tracking-wider bg-white border border-[#E5E9F0] rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB] transition-colors"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={manualLoading}
                    className="min-h-[42px] sm:h-10 px-5 rounded-xl sm:rounded-lg bg-[#0F172A] hover:bg-slate-800 disabled:opacity-60 text-white text-sm font-semibold whitespace-nowrap transition-all active:scale-[0.98]"
                  >
                    {manualLoading ? 'Đang kiểm tra Key...' : 'Kích hoạt ngay'}
                  </button>
                </div>

                {manualError && (
                  <p role="alert" className="mt-2.5 text-xs font-medium text-[#E11D48]">
                    {manualError}
                  </p>
                )}
              </form>

              {/* Direct Zalo Contact Strip */}
              <div className="p-3.5 rounded-xl bg-[#EFF6FF]/70 border border-blue-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-bold text-[#0F172A]">Cần hỗ trợ tư vấn hoặc cấp Key nhanh?</p>
                  <p className="text-xs text-[#64748B] mt-0.5">
                    Nhắn tin Zalo <strong className="font-mono text-[#2563EB] tabular-nums">{ZALO_BUY_KEY_DISPLAY}</strong> để được hỗ trợ 24/7.
                  </p>
                </div>
                <a
                  href={ADMIN_BANK_CONFIG.zaloUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[40px] px-4 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors"
                >
                  <MessageCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Nhắn Zalo Admin</span>
                  <ExternalLink className="w-3.5 h-3.5 opacity-80 shrink-0" aria-hidden="true" />
                </a>
              </div>
            </>
          )}

          {/* STEP 2: DYNAMIC VIETQR PAYMENT */}
          {step === 'payment' && activeOrder && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setStep('select')}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#0F172A]"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Chọn gói khác</span>
                </button>
                <span className="px-2.5 py-1 rounded-full bg-[#EFF6FF] border border-blue-200 text-[#2563EB] text-xs font-mono font-bold tabular-nums">
                  {activeOrder.planName} · {formatVnd(activeOrder.amount)}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
                {/* VietQR Image Box */}
                <div className="md:col-span-5 p-4 rounded-xl border border-[#E5E9F0] bg-[#F6F8FB] flex flex-col items-center text-center space-y-2.5">
                  <p className="text-xs font-bold text-[#0F172A]">Quét mã VietQR bằng App Ngân hàng</p>
                  <div className="p-2.5 bg-white rounded-xl border border-[#E5E9F0] shadow-xs w-full max-w-[228px] aspect-square flex items-center justify-center">
                    {!qrImageError ? (
                      <img
                        src={vietQrUrl}
                        alt={`Mã VietQR thanh toán đơn ${activeOrder.orderId}`}
                        referrerPolicy="no-referrer"
                        onError={() => setQrImageError(true)}
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <div className="text-xs text-[#64748B] space-y-1.5 p-2">
                        <QrCode className="w-8 h-8 mx-auto text-slate-400" />
                        <p>Chưa tải được ảnh QR. Vui lòng chuyển khoản theo thông tin bên cạnh.</p>
                      </div>
                    )}
                  </div>
                  <p className="text-[11px] text-[#64748B] leading-snug">
                    Hệ thống tự điền sẵn số tiền &amp; nội dung chuyển khoản <strong className="font-mono text-[#0F172A]">{activeOrder.orderId}</strong>.
                  </p>
                </div>

                {/* Bank Details Table & 1-Tap Copy */}
                <div className="md:col-span-7 space-y-3.5">
                  <div className="rounded-xl border border-[#E5E9F0] bg-white divide-y divide-slate-100 overflow-hidden text-xs">
                    <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                      <span className="text-[#64748B]">Ngân hàng</span>
                      <span className="font-bold text-[#0F172A]">{ADMIN_BANK_CONFIG.bankId}</span>
                    </div>
                    <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                      <span className="text-[#64748B]">Chủ tài khoản</span>
                      <span className="font-bold text-[#0F172A] text-right">{ADMIN_BANK_CONFIG.accountName}</span>
                    </div>
                    <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                      <span className="text-[#64748B]">Số tài khoản</span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold tabular-nums text-[#0F172A]">
                          {ADMIN_BANK_CONFIG.accountNo}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopyText('accountNo', ADMIN_BANK_CONFIG.accountNo, 'Số tài khoản')
                          }
                          className="h-7 px-2 rounded-md border border-[#E5E9F0] bg-[#F6F8FB] hover:bg-slate-100 text-[11px] font-semibold text-[#0F172A] inline-flex items-center gap-1"
                        >
                          {copiedField === 'accountNo' ? (
                            <Check className="w-3 h-3 text-[#059669]" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>{copiedField === 'accountNo' ? 'Đã chép' : 'Copy'}</span>
                        </button>
                      </div>
                    </div>
                    <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                      <span className="text-[#64748B]">Số tiền</span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-extrabold tabular-nums text-sm text-[#0F172A]">
                          {formatVnd(activeOrder.amount)}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopyText('amount', String(activeOrder.amount), 'Số tiền')
                          }
                          className="h-7 px-2 rounded-md border border-[#E5E9F0] bg-[#F6F8FB] hover:bg-slate-100 text-[11px] font-semibold text-[#0F172A] inline-flex items-center gap-1"
                        >
                          {copiedField === 'amount' ? (
                            <Check className="w-3 h-3 text-[#059669]" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>{copiedField === 'amount' ? 'Đã chép' : 'Copy'}</span>
                        </button>
                      </div>
                    </div>
                    <div className="px-3.5 py-3 bg-[#EFF6FF]/90 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="block text-[11px] font-bold uppercase tracking-wide text-[#2563EB]">
                          Nội dung chuyển khoản (Bắt buộc)
                        </span>
                        <span className="font-mono font-extrabold text-base text-[#0F172A] tracking-wider">
                          {activeOrder.orderId}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopyText('orderId', activeOrder.orderId, 'Nội dung CK')
                        }
                        className="h-8 px-3 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
                      >
                        {copiedField === 'orderId' ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedField === 'orderId' ? 'Đã chép mã' : 'Copy mã'}</span>
                      </button>
                    </div>
                  </div>

                  {/* Primary Action + Secondary Zalo Support */}
                  <div className="space-y-2.5 pt-1">
                    <button
                      type="button"
                      disabled={confirmingTransfer}
                      onClick={() => void handleConfirmTransfer()}
                      className="w-full min-h-[46px] px-4 rounded-xl bg-[#0F172A] hover:bg-slate-800 disabled:opacity-60 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-sm transition-all active:scale-[0.98]"
                    >
                      {confirmingTransfer ? (
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                      )}
                      <span>
                        {confirmingTransfer
                          ? 'Đang gửi yêu cầu duyệt...'
                          : 'Tôi đã chuyển khoản — Gửi duyệt nhận Key ngay'}
                      </span>
                    </button>

                    <a
                      href={ADMIN_BANK_CONFIG.zaloUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => void handleCopyOrderForZalo(activeOrder.orderId)}
                      className="w-full min-h-[42px] px-4 rounded-xl border border-[#E5E9F0] bg-white hover:bg-slate-50 text-[#2563EB] text-xs font-semibold flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
                    >
                      <MessageCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Cần hỗ trợ? Nhắn Zalo Admin (tự copy mã đơn)</span>
                      <ExternalLink className="w-3.5 h-3.5 opacity-80 shrink-0" aria-hidden="true" />
                    </a>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: REAL-TIME WAITING FOR ADMIN TELEGRAM APPROVAL */}
          {step === 'waiting' && activeOrder && (
            <div className="max-w-lg mx-auto py-3 text-center space-y-5">
              <div className="mx-auto w-16 h-16 rounded-2xl bg-[#EFF6FF] border border-blue-200 flex items-center justify-center text-[#2563EB] relative">
                {pollTimedOut ? (
                  <Clock className="w-8 h-8 text-[#D97706]" aria-hidden="true" />
                ) : (
                  <Loader2 className="w-8 h-8 animate-spin" aria-hidden="true" />
                )}
              </div>

              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FFFBEB] border border-amber-200 text-[#D97706] text-xs font-bold tabular-nums">
                  <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    {pollTimedOut ? 'Tạm dừng tự động kiểm tra (15 phút)' : `Đang chờ duyệt · ${formatElapsedWait(waitSeconds)}`}
                  </span>
                </div>
                <h3 className="text-base sm:text-lg font-extrabold text-[#0F172A]">
                  Đơn {activeOrder.orderId} đang chờ Admin xác nhận
                </h3>
                <p className="text-xs text-[#64748B] leading-relaxed">
                  Admin đã nhận thông báo trên Telegram. Ngay khi bấm duyệt, phần mềm sẽ hiển thị Key và tự động kích hoạt gói{' '}
                  <strong className="text-[#0F172A]">{activeOrder.planName}</strong> (kiểm tra tự động mỗi 4 giây, tối đa 15 phút).
                </p>
              </div>

              {pollTimedOut && (
                <div className="p-3 rounded-xl bg-[#FFFBEB] border border-amber-200 text-xs text-amber-900 leading-relaxed">
                  Đã hết 15 phút kiểm tra tự động. Nếu Admin đã bấm Duyệt trên Telegram, hãy bấm nút{' '}
                  <strong>Tôi đã được duyệt — Kiểm tra ngay</strong> bên dưới hoặc liên hệ Zalo để đối soát.
                </div>
              )}

              <div className="p-3.5 rounded-xl bg-[#F6F8FB] border border-[#E5E9F0] flex items-center justify-between gap-2 text-xs">
                <div className="text-left min-w-0">
                  <p className="text-[11px] text-[#64748B]">Mã đối soát giao dịch</p>
                  <p className="font-mono font-bold text-sm text-[#0F172A] truncate">{activeOrder.orderId}</p>
                </div>
                <span className="font-mono font-bold tabular-nums text-[#2563EB] shrink-0">
                  {formatVnd(activeOrder.amount)}
                </span>
              </div>

              <button
                type="button"
                disabled={manualChecking}
                onClick={() => void handleCheckStatusNow()}
                className="w-full min-h-[44px] px-4 rounded-xl bg-[#0F172A] hover:bg-slate-800 disabled:opacity-60 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-xs transition-all active:scale-[0.98]"
              >
                {manualChecking ? (
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                )}
                <span>
                  {manualChecking ? 'Đang kiểm tra trạng thái...' : 'Tôi đã được duyệt — Kiểm tra ngay'}
                </span>
              </button>

              <div className="flex flex-col sm:flex-row items-center gap-2.5">
                <button
                  type="button"
                  disabled={remindingCooldown > 0 || confirmingTransfer}
                  onClick={() => void handleRemindAdmin()}
                  className="w-full sm:flex-1 min-h-[42px] px-4 rounded-xl border border-[#E5E9F0] bg-white hover:bg-slate-50 disabled:opacity-60 text-[#0F172A] text-xs font-semibold flex items-center justify-center gap-1.5 transition-all active:scale-[0.98]"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${confirmingTransfer ? 'animate-spin' : ''}`} aria-hidden="true" />
                  <span>
                    {remindingCooldown > 0 ? `Gửi nhắc lại (${remindingCooldown}s)` : 'Gửi nhắc lại'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setStep('payment')}
                  className="w-full sm:w-auto min-h-[42px] px-4 rounded-xl border border-[#E5E9F0] bg-[#F6F8FB] hover:bg-slate-100 text-slate-600 text-xs font-semibold"
                >
                  Xem lại mã QR
                </button>
              </div>

              <a
                href={ADMIN_BANK_CONFIG.zaloUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => void handleCopyOrderForZalo(activeOrder.orderId)}
                className="w-full min-h-[44px] px-4 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-xs transition-all active:scale-[0.98]"
              >
                <MessageCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Chưa thấy duyệt? Liên hệ Zalo ngay</span>
                <ExternalLink className="w-3.5 h-3.5 opacity-80 shrink-0" aria-hidden="true" />
              </a>
            </div>
          )}

          {/* STEP 4: ISSUED KEY DISPLAY (IMMEDIATE) + FIRESTORE AUTO-ACTIVATION STATUS */}
          {step === 'approved' && (
            <div className="max-w-lg mx-auto py-3 text-center space-y-5">
              <div className="mx-auto w-16 h-16 rounded-2xl bg-[#ECFDF5] border border-emerald-200 flex items-center justify-center text-[#059669]">
                <Sparkles className="w-8 h-8" aria-hidden="true" />
              </div>

              <div className="space-y-1.5">
                <h3 className="text-lg sm:text-xl font-extrabold text-[#0F172A]">
                  Admin đã duyệt &amp; cấp Key thành công!
                </h3>
                <p className="text-xs sm:text-sm text-[#64748B]">
                  {approvedPlanName || 'Gói Master Business'} — Hãy lưu lại mã License Key bên dưới.
                </p>
              </div>

              {/* Issued Key Card — Always visible immediately regardless of Firestore activation status */}
              <div className="p-4 rounded-xl bg-[#F6F8FB] border border-[#E5E9F0] space-y-2.5 text-left">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                    Mã License Key của bạn
                  </span>
                  {approvedExpiry > 0 && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#059669] tabular-nums">
                      <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                      Hạn tới: {formatDateTime(approvedExpiry)}
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 p-3 rounded-lg bg-white border border-[#E5E9F0]">
                  <span className="font-mono font-extrabold text-sm sm:text-base text-[#0F172A] break-all select-all">
                    {approvedKey}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyText('approvedKey', approvedKey, 'License Key')}
                    className="h-8 px-3 rounded-lg bg-[#EFF6FF] hover:bg-blue-100 text-[#2563EB] text-xs font-semibold inline-flex items-center gap-1 shrink-0"
                  >
                    {copiedField === 'approvedKey' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedField === 'approvedKey' ? 'Đã chép' : 'Copy Key'}</span>
                  </button>
                </div>
              </div>

              {/* Firestore Activation Feedback */}
              {autoRedeemSucceeded && (
                <div className="p-3.5 rounded-xl bg-[#ECFDF5] border border-emerald-200 text-left flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="text-xs space-y-0.5">
                    <p className="font-bold text-[#059669]">
                      Đã tự động kích hoạt Master Business thành công!
                    </p>
                    {approvedExpiry > 0 && (
                      <p className="text-emerald-900 font-mono tabular-nums">
                        Ngày hết hạn mới: {formatDateTime(approvedExpiry)}
                      </p>
                    )}
                  </div>
                </div>
              )}

              {autoRedeeming && !autoRedeemSucceeded && (
                <div className="p-3 rounded-xl bg-[#EFF6FF] border border-blue-200 text-xs font-semibold text-[#2563EB] flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                  <span>Đang tự động kích hoạt Key vào tài khoản cửa hàng...</span>
                </div>
              )}

              {autoRedeemError && !autoRedeemSucceeded && !autoRedeeming && (
                <div className="p-3.5 rounded-xl bg-[#FFFBEB] border border-amber-200 text-left space-y-2.5">
                  <div className="space-y-1">
                    <p className="text-xs font-bold text-[#D97706]">
                      Chưa tự động kích hoạt được lên hệ thống
                    </p>
                    <p className="text-xs text-amber-950 leading-relaxed">
                      Lý do: {autoRedeemError}. Mã Key ở trên vẫn còn nguyên — bạn có thể bấm nút bên dưới để kích hoạt lại hoặc Copy Key dán thủ công.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={retryingRedeem}
                      onClick={() => void handleRetryAutoRedeem()}
                      className="min-h-[38px] px-4 rounded-lg bg-[#0F172A] hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      {retryingRedeem ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <KeyRound className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                      )}
                      <span>{retryingRedeem ? 'Đang kích hoạt...' : 'Kích hoạt Key này ngay'}</span>
                    </button>
                    {locked && (
                      <button
                        type="button"
                        onClick={() => {
                          setKeyCode(approvedKey);
                          setStep('select');
                        }}
                        className="min-h-[38px] px-3 rounded-lg border border-amber-300 bg-white hover:bg-amber-100/50 text-amber-950 text-xs font-semibold"
                      >
                        Mở ô nhập thủ công
                      </button>
                    )}
                  </div>
                </div>
              )}

              {(!locked || autoRedeemSucceeded) && (
                <button
                  type="button"
                  onClick={onClose}
                  className="w-full min-h-[46px] px-5 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white text-sm font-bold flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
                >
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                  <span>Hoàn tất &amp; Bắt đầu bán hàng</span>
                </button>
              )}
            </div>
          )}

          {/* STEP 5: REJECTED / NOT MATCHED */}
          {step === 'rejected' && (
            <div className="max-w-lg mx-auto py-3 text-center space-y-5">
              <div className="mx-auto w-14 h-14 rounded-2xl bg-[#FFF1F2] border border-rose-200 flex items-center justify-center text-[#E11D48]">
                <AlertCircle className="w-7 h-7" aria-hidden="true" />
              </div>

              <div className="space-y-2">
                <h3 className="text-base sm:text-lg font-extrabold text-[#0F172A]">
                  Chưa xác nhận được giao dịch
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  {rejectedReason ||
                    'Admin chưa nhận được giao dịch khớp với mã đơn này. Nếu bạn đã chuyển khoản thành công, vui lòng bấm nút Zalo bên dưới kèm ảnh biên lai để được hỗ trợ cấp Key ngay lập tức.'}
                </p>
              </div>

              <div className="space-y-2.5">
                <a
                  href={ADMIN_BANK_CONFIG.zaloUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => void handleCopyOrderForZalo(activeOrder?.orderId)}
                  className="w-full min-h-[44px] px-4 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-xs transition-all active:scale-[0.98]"
                >
                  <MessageCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Liên hệ Zalo hỗ trợ ngay</span>
                  <ExternalLink className="w-3.5 h-3.5 opacity-80 shrink-0" aria-hidden="true" />
                </a>

                <button
                  type="button"
                  onClick={() => {
                    setActiveOrder(null);
                    setStep('select');
                  }}
                  className="w-full min-h-[42px] px-4 rounded-xl border border-[#E5E9F0] bg-white hover:bg-slate-50 text-[#0F172A] text-xs font-semibold"
                >
                  Quay lại chọn gói hoặc nhập mã Key
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
