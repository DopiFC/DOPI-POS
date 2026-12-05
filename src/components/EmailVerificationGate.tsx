import { useEffect, useState } from 'react';
import { CheckCircle2, Coffee, LogOut, MailCheck, RefreshCw, Send, ShieldCheck } from 'lucide-react';
import { dopiBackend } from '../services/backend';
import type { AuthSession } from '../types/pos';

interface EmailVerificationGateProps {
  session: AuthSession;
  onVerified: (verifiedSession: AuthSession) => void;
  onLogout: () => void;
}

export function EmailVerificationGate({
  session,
  onVerified,
  onLogout,
}: EmailVerificationGateProps) {
  const [checking, setChecking] = useState(false);
  const [resending, setResending] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [feedback, setFeedback] = useState<{ kind: 'info' | 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [cooldown]);

  async function handleCheckVerified() {
    setChecking(true);
    setFeedback(null);
    try {
      const refreshed = await dopiBackend.refreshAuthSession();
      if (refreshed && refreshed.emailVerified && refreshed.storeId) {
        onVerified(refreshed);
        return;
      }
      setFeedback({
        kind: 'error',
        text: 'Hệ thống chưa ghi nhận xác nhận Email. Vui lòng mở hộp thư (kiểm tra cả mục Thư rác / Spam), bấm vào liên kết xác thực rồi thử lại.',
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Không thể kiểm tra trạng thái xác thực Email.',
      });
    } finally {
      setChecking(false);
    }
  }

  async function handleResendEmail() {
    if (cooldown > 0) return;
    setResending(true);
    setFeedback(null);
    try {
      await dopiBackend.sendVerificationEmail();
      setCooldown(60);
      setFeedback({
        kind: 'success',
        text: `Đã gửi lại liên kết xác thực tới ${session.email}. Vui lòng kiểm tra Hộp thư đến và Thư rác (Spam).`,
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Không thể gửi lại email xác thực lúc này.',
      });
    } finally {
      setResending(false);
    }
  }

  async function handleGoogleVerify() {
    setGoogleLoading(true);
    setFeedback(null);
    try {
      const nextSession = await dopiBackend.loginWithGoogle();
      if (nextSession.emailVerified && nextSession.storeId) {
        onVerified(nextSession);
      }
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Đăng nhập Google thất bại. Vui lòng thử lại.',
      });
    } finally {
      setGoogleLoading(false);
    }
  }

  return (
    <div className="min-h-screen max-w-[100vw] overflow-x-hidden bg-dot-grid flex flex-col items-center justify-center px-4 py-8 sm:py-12">
      <div className="w-full max-w-[460px] flex flex-col items-center text-center mb-5">
        <div className="w-11 h-11 rounded-xl bg-[#0F172A] text-white flex items-center justify-center shadow-[0_4px_12px_rgba(15,23,42,0.16)]">
          <Coffee className="w-5 h-5" aria-hidden="true" />
        </div>
        <h1 className="mt-3 text-xl font-bold tracking-tight text-slate-900">DOPI POS</h1>
      </div>

      <div className="w-full max-w-[460px] bg-white border border-slate-200 rounded-xl p-5 sm:p-7 shadow-[0_4px_24px_rgba(15,23,42,0.06)] space-y-5">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-200 text-[#2563EB] flex items-center justify-center shrink-0">
            <MailCheck className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-[#0F172A] tracking-tight">
              Xác nhận Email để khởi tạo quán
            </h2>
            <p className="mt-1 text-xs text-[#64748B] leading-relaxed">
              Để chống spam tài khoản ảo, DOPI POS yêu cầu xác thực địa chỉ email trước khi kích hoạt cửa hàng và gói dùng thử 24h.
            </p>
          </div>
        </div>

        <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Liên kết xác thực đã gửi đến
          </p>
          <p className="text-sm font-mono font-bold text-[#0F172A] break-all">{session.email}</p>
        </div>

        <ol className="space-y-2 text-xs text-slate-600 leading-relaxed">
          <li className="flex items-start gap-2">
            <span className="w-5 h-5 rounded-full bg-[#0F172A] text-white text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
              1
            </span>
            <span>
              Mở hộp thư <strong className="text-[#0F172A]">{session.email}</strong> (kiểm tra thêm mục{' '}
              <strong className="text-[#0F172A]">Thư rác / Spam</strong> nếu chưa thấy).
            </span>
          </li>
          <li className="flex items-start gap-2">
            <span className="w-5 h-5 rounded-full bg-[#0F172A] text-white text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
              2
            </span>
            <span>Bấm vào đường liên kết xác thực tài khoản trong email gửi từ hệ thống Firebase.</span>
          </li>
          <li className="flex items-start gap-2">
            <span className="w-5 h-5 rounded-full bg-[#0F172A] text-white text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
              3
            </span>
            <span>Quay lại màn hình này và bấm nút xác nhận bên dưới để vào quản trị quán ngay.</span>
          </li>
        </ol>

        {feedback && (
          <div
            role="alert"
            className={`p-3 rounded-lg text-xs leading-relaxed border ${
              feedback.kind === 'success'
                ? 'bg-[#ECFDF5] border-emerald-200 text-[#059669]'
                : feedback.kind === 'error'
                  ? 'bg-[#FFF1F2] border-rose-200 text-[#E11D48]'
                  : 'bg-blue-50 border-blue-200 text-[#2563EB]'
            }`}
          >
            {feedback.text}
          </div>
        )}

        <div className="space-y-2.5">
          <button
            type="button"
            disabled={checking}
            onClick={handleCheckVerified}
            className="w-full h-11 px-4 rounded-lg bg-[#0F172A] hover:bg-slate-800 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{checking ? 'Đang kiểm tra xác thực...' : 'Tôi đã xác nhận Email — Vào quán ngay'}</span>
          </button>

          <button
            type="button"
            disabled={resending || cooldown > 0}
            onClick={handleResendEmail}
            className="w-full h-10 px-4 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-60 text-[#0F172A] text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors tabular-nums"
          >
            <Send className="w-3.5 h-3.5 text-[#2563EB]" aria-hidden="true" />
            <span>
              {resending
                ? 'Đang gửi email...'
                : cooldown > 0
                  ? `Gửi lại email sau ${cooldown}s`
                  : 'Gửi lại email xác thực'}
            </span>
          </button>

          <button
            type="button"
            disabled={googleLoading}
            onClick={handleGoogleVerify}
            className="w-full h-10 px-4 rounded-lg border border-emerald-200 bg-[#ECFDF5]/60 hover:bg-[#ECFDF5] disabled:opacity-60 text-[#059669] text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors"
          >
            <ShieldCheck className="w-4 h-4" aria-hidden="true" />
            <span>{googleLoading ? 'Đang kết nối Google...' : 'Hoặc đăng nhập & xác thực 1 chạm với Google'}</span>
          </button>
        </div>

        <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 text-[#64748B]">
            <CheckCircle2 className="w-3.5 h-3.5 text-[#059669]" aria-hidden="true" />
            <span>Bảo vệ chống spam tài khoản ảo</span>
          </span>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1 font-semibold text-slate-600 hover:text-[#E11D48] transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Đổi email khác</span>
          </button>
        </div>
      </div>
    </div>
  );
}
