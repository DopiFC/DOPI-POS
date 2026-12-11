import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  RefreshCw,
  Send,
  Unlink,
} from 'lucide-react';
import {
  createTelegramConnectLink,
  disconnectTelegram,
  fetchTelegramStatus,
  sendTelegramTestMessage,
  TELEGRAM_POLL_INTERVAL_MS,
  TELEGRAM_POLL_MAX_DURATION_MS,
  type TelegramConnectionStatus,
} from '../utils/telegramNotify';

interface TelegramSettingsCardProps {
  storeId: string;
  storeName: string;
  onNotify: (kind: 'success' | 'info' | 'warning' | 'error' | 'order', title: string, description?: string) => void;
  onStatusChange?: (connected: boolean) => void;
  highlighted?: boolean;
}

export function TelegramSettingsCard({
  storeId,
  storeName,
  onNotify,
  onStatusChange,
  highlighted = false,
}: TelegramSettingsCardProps) {
  const [status, setStatus] = useState<TelegramConnectionStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [statusError, setStatusError] = useState('');

  const [creatingLink, setCreatingLink] = useState(false);
  const [deepLink, setDeepLink] = useState('');
  const [pollingActive, setPollingActive] = useState(false);
  const [checkingManual, setCheckingManual] = useState(false);

  const [testingMsg, setTestingMsg] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);

  const pollIntervalRef = useRef<number | null>(null);
  const pollTimeoutRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const onNotifyRef = useRef(onNotify);
  const onStatusChangeRef = useRef(onStatusChange);

  useEffect(() => {
    onNotifyRef.current = onNotify;
  }, [onNotify]);

  useEffect(() => {
    onStatusChangeRef.current = onStatusChange;
  }, [onStatusChange]);

  const stopPolling = useCallback(() => {
    if (pollIntervalRef.current !== null) {
      window.clearInterval(pollIntervalRef.current);
      pollIntervalRef.current = null;
    }
    if (pollTimeoutRef.current !== null) {
      window.clearTimeout(pollTimeoutRef.current);
      pollTimeoutRef.current = null;
    }
    if (mountedRef.current) {
      setPollingActive(false);
    }
  }, []);

  const refreshStatus = useCallback(
    async (opts?: { notifyIfStillPending?: boolean; celebrateOnConnect?: boolean }) => {
      if (!storeId) return;
      try {
        const res = await fetchTelegramStatus(storeId);
        if (!mountedRef.current) return;
        setStatus(res);
        setStatusError('');
        onStatusChangeRef.current?.(res.connected);
        if (res.connected) {
          stopPolling();
          setDeepLink('');
          setConfirmDisconnect(false);
          if (opts?.celebrateOnConnect) {
            onNotifyRef.current(
              'success',
              'Kết nối Telegram thành công!',
              'Từ giờ đơn mới sẽ tự báo về điện thoại của bạn.'
            );
          }
        } else if (opts?.notifyIfStillPending) {
          onNotifyRef.current(
            'info',
            'Chưa ghi nhận bấm Start trên Telegram',
            'Hãy mở bot DOPI POS trên Telegram, bấm nút Start (Bắt đầu) rồi kiểm tra lại.'
          );
        }
      } catch (err) {
        if (!mountedRef.current) return;
        const msg = err instanceof Error ? err.message : 'Không thể kết nối máy chủ Telegram.';
        setStatusError(msg);
        if (opts?.notifyIfStillPending) {
          onNotifyRef.current('error', 'Kiểm tra trạng thái thất bại', msg);
        }
      } finally {
        if (mountedRef.current) {
          setLoadingStatus(false);
          setCheckingManual(false);
        }
      }
    },
    [storeId, stopPolling]
  );

  useEffect(() => {
    mountedRef.current = true;
    setLoadingStatus(true);
    setDeepLink('');
    setConfirmDisconnect(false);
    stopPolling();
    void refreshStatus();

    return () => {
      mountedRef.current = false;
      stopPolling();
    };
  }, [storeId, refreshStatus, stopPolling]);

  const startPolling = useCallback(() => {
    stopPolling();
    setPollingActive(true);

    pollIntervalRef.current = window.setInterval(() => {
      void refreshStatus({ celebrateOnConnect: true });
    }, TELEGRAM_POLL_INTERVAL_MS);

    pollTimeoutRef.current = window.setTimeout(() => {
      stopPolling();
    }, TELEGRAM_POLL_MAX_DURATION_MS);
  }, [refreshStatus, stopPolling]);

  async function handleStartOneTapConnect() {
    if (!storeId || creatingLink) return;
    setCreatingLink(true);
    setStatusError('');
    try {
      const { deepLink: link } = await createTelegramConnectLink(storeId, storeName);
      if (!mountedRef.current) return;
      setDeepLink(link);
      startPolling();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể khởi tạo liên kết kết nối Telegram.';
      setStatusError(msg);
      onNotify('error', 'Không thể tạo link Telegram', msg);
    } finally {
      if (mountedRef.current) {
        setCreatingLink(false);
      }
    }
  }

  async function handleManualCheck() {
    if (checkingManual) return;
    setCheckingManual(true);
    await refreshStatus({ notifyIfStillPending: true, celebrateOnConnect: true });
  }

  async function handleTestMessage() {
    if (!storeId || testingMsg) return;
    setTestingMsg(true);
    try {
      await sendTelegramTestMessage(storeId);
      onNotify(
        'success',
        'Đã gửi tin nhắn thử về Telegram!',
        'Vui lòng kiểm tra thông báo từ bot Telegram trên điện thoại của bạn.'
      );
    } catch (err) {
      onNotify(
        'error',
        'Gửi tin nhắn thử thất bại',
        err instanceof Error ? err.message : 'Vui lòng thử lại hoặc kết nối lại Telegram.'
      );
    } finally {
      if (mountedRef.current) {
        setTestingMsg(false);
      }
    }
  }

  async function handleConfirmDisconnect() {
    if (!storeId || disconnecting) return;
    setDisconnecting(true);
    try {
      await disconnectTelegram(storeId);
      if (!mountedRef.current) return;
      stopPolling();
      setDeepLink('');
      setConfirmDisconnect(false);
      setStatus({ connected: false });
      onStatusChange?.(false);
      onNotify('info', 'Đã ngắt kết nối thông báo Telegram');
    } catch (err) {
      onNotify(
        'error',
        'Không thể ngắt kết nối Telegram',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      if (mountedRef.current) {
        setDisconnecting(false);
      }
    }
  }

  const isConnected = Boolean(status?.connected);

  return (
    <section
      id="telegram-notify-card"
      aria-labelledby="telegram-card-title"
      className={`fintech-card p-4 sm:p-5 space-y-4 transition-all ${
        highlighted ? 'ring-2 ring-[#2563EB] ring-offset-2 ring-offset-[#F6F8FB]' : ''
      }`}
    >
      {/* Header Row: Icon + Full Title + Live Status Pill Badge */}
      <div className="space-y-1.5">
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="w-9 h-9 rounded-xl bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center shrink-0">
              <Send className="w-4 h-4" aria-hidden="true" />
            </div>
            <h2 id="telegram-card-title" className="text-sm font-bold text-[#0F172A] leading-snug">
              Thông báo đơn hàng qua Telegram
            </h2>
          </div>

          {loadingStatus ? (
            <div className="h-6 w-28 rounded-full skeleton-shimmer shrink-0 mt-0.5" />
          ) : isConnected ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#ECFDF5] border border-emerald-200/80 text-[#059669] text-xs font-bold whitespace-nowrap shrink-0 mt-0.5">
              <span className="w-1.5 h-1.5 rounded-full bg-[#059669]" aria-hidden="true" />
              <span>Đã kết nối</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 border border-[#E5E9F0] text-slate-600 text-xs font-semibold whitespace-nowrap shrink-0 mt-0.5">
              <span className="w-1.5 h-1.5 rounded-full bg-slate-400" aria-hidden="true" />
              <span>Chưa kết nối</span>
            </span>
          )}
        </div>
        <p className="text-xs text-[#64748B] leading-relaxed sm:pl-[46px]">
          Tự động báo đơn giao hàng từ xa &amp; QR tại bàn ngay về Telegram điện thoại kể cả khi khóa màn hình.
        </p>
      </div>

      {/* Loading Skeleton */}
      {loadingStatus && (
        <div className="p-3.5 rounded-xl bg-[#F6F8FB] border border-[#E5E9F0] space-y-2.5">
          <div className="h-4 w-48 rounded skeleton-shimmer" />
          <div className="h-9 w-44 rounded-lg skeleton-shimmer" />
        </div>
      )}

      {/* Status Error Banner */}
      {!loadingStatus && statusError && (
        <div className="p-3 rounded-xl bg-[#FFF1F2] border border-rose-200 flex flex-wrap items-center justify-between gap-2 text-xs text-[#E11D48]">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="font-medium break-words">{statusError}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setLoadingStatus(true);
              void refreshStatus();
            }}
            className="min-h-[36px] px-3 rounded-lg bg-white border border-rose-200 text-[#E11D48] font-semibold inline-flex items-center gap-1.5 shrink-0 hover:bg-rose-50 active:scale-[0.98] transition-all"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Thử lại</span>
          </button>
        </div>
      )}

      {/* Connected State */}
      {!loadingStatus && isConnected && (
        <div className="p-3.5 sm:p-4 rounded-xl bg-[#F6F8FB] border border-[#E5E9F0] space-y-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-full bg-[#ECFDF5] text-[#059669] flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-[#0F172A] truncate">
                {status?.tgName || 'Tài khoản Telegram đã liên kết'}
              </p>
              <p className="text-[11px] text-[#64748B] truncate">
                {status?.tgUsername ? `${status.tgUsername} · ` : ''}
                Đang nhận cảnh báo đơn mới tự động cho {storeName}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={testingMsg || disconnecting}
              onClick={handleTestMessage}
              className="min-h-[42px] sm:h-9 px-4 rounded-xl sm:rounded-lg bg-[#0F172A] hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-all active:scale-[0.98]"
            >
              {testingMsg ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{testingMsg ? 'Đang gửi thử...' : 'Gửi tin nhắn thử'}</span>
            </button>

            {!confirmDisconnect && (
              <button
                type="button"
                disabled={testingMsg || disconnecting}
                onClick={() => setConfirmDisconnect(true)}
                className="min-h-[42px] sm:h-9 px-3.5 rounded-xl sm:rounded-lg border border-rose-200 bg-white hover:bg-[#FFF1F2] text-[#E11D48] text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-all active:scale-[0.98]"
              >
                <Unlink className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Ngắt kết nối</span>
              </button>
            )}
          </div>

          {confirmDisconnect && (
            <div className="p-3 rounded-xl bg-[#FFF1F2] border border-rose-200 flex flex-wrap items-center justify-between gap-2.5">
              <p className="text-xs font-medium text-rose-900 flex-1 min-w-[200px]">
                Xác nhận ngắt kết nối? Đơn mới từ link khách sẽ tạm ngừng gửi về Telegram của bạn.
              </p>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={disconnecting}
                  onClick={() => setConfirmDisconnect(false)}
                  className="min-h-[38px] px-3 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  disabled={disconnecting}
                  onClick={handleConfirmDisconnect}
                  className="min-h-[38px] px-3.5 rounded-lg bg-[#E11D48] hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  {disconnecting && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                  <span>{disconnecting ? 'Đang ngắt...' : 'Xác nhận ngắt'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Disconnected State */}
      {!loadingStatus && !isConnected && (
        <div className="space-y-3">
          {!deepLink ? (
            <div className="p-3.5 sm:p-4 rounded-xl bg-[#F6F8FB] border border-[#E5E9F0] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <p className="text-xs font-bold text-[#0F172A]">
                  Kết nối Telegram chỉ với 1 chạm (hỗ trợ iPhone Safari &amp; Android)
                </p>
                <p className="text-[11px] text-[#64748B] leading-relaxed">
                  Không cần tạo bot hay sao chép token thủ công. Mỗi cửa hàng liên kết riêng biệt theo ID quán.
                </p>
              </div>
              <button
                type="button"
                disabled={creatingLink}
                onClick={handleStartOneTapConnect}
                className="min-h-[42px] sm:h-10 px-4 rounded-xl sm:rounded-lg bg-[#0F172A] hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-all active:scale-[0.98]"
              >
                {creatingLink ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Send className="w-4 h-4" aria-hidden="true" />
                )}
                <span>{creatingLink ? 'Đang tạo liên kết...' : 'Kết nối Telegram 1 chạm'}</span>
              </button>
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-[#EFF6FF] border border-blue-200 space-y-3.5">
              <div className="space-y-1">
                <p className="text-xs font-bold text-[#0F172A]">
                  Hoàn tất kết nối Telegram qua 2 bước
                </p>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  <strong>Bước 1:</strong> Bấm nút xanh bên dưới để mở ứng dụng Telegram và nhấn nút{' '}
                  <strong>Start (Bắt đầu)</strong>.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <a
                  href={deepLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full sm:w-auto min-h-[44px] px-5 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm transition-all active:scale-[0.98]"
                >
                  <Send className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Mở Telegram &amp; Bấm Start ngay →</span>
                  <ExternalLink className="w-3.5 h-3.5 opacity-85 shrink-0" aria-hidden="true" />
                </a>

                <button
                  type="button"
                  disabled={checkingManual}
                  onClick={handleManualCheck}
                  className="w-full sm:w-auto min-h-[42px] px-4 rounded-xl border border-blue-300 bg-white hover:bg-blue-50 disabled:opacity-60 text-[#2563EB] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all active:scale-[0.98]"
                >
                  {checkingManual ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {checkingManual ? 'Đang kiểm tra...' : 'Tôi đã bấm Start - Kiểm tra lại'}
                  </span>
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-blue-200/80 text-[11px] text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  {pollingActive ? (
                    <>
                      <Loader2 className="w-3 h-3 animate-spin text-[#2563EB] shrink-0" aria-hidden="true" />
                      <span>Bước 2: Đang tự động kiểm tra kết nối mỗi 3 giây...</span>
                    </>
                  ) : (
                    <span>Bước 2: Sau khi bấm Start trong Telegram, nhấn &ldquo;Tôi đã bấm Start - Kiểm tra lại&rdquo;.</span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    stopPolling();
                    setDeepLink('');
                  }}
                  className="text-slate-500 hover:text-slate-800 font-semibold underline shrink-0"
                >
                  Đóng hướng dẫn
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
