import { useState, type FormEvent } from 'react';
import { Calculator, Check, Crown, ExternalLink, KeyRound, Lock, MessageCircle, X } from 'lucide-react';
import { DOPI_INCOME_APP_URL, MASTER_PLANS } from '../config/firebaseConfig';
import { dopiBackend } from '../services/backend';
import type { AuthSession } from '../types/pos';
import { ZALO_BUY_KEY_DISPLAY, ZALO_BUY_KEY_URL } from '../utils/notifications';
import { formatDateTime, formatVnd } from '../utils/posMath';

interface UpgradeModalProps {
  open: boolean;
  locked: boolean;
  storeId: string;
  actor: AuthSession;
  onClose: () => void;
  onSuccess: (planName: string, expiresAt: number) => void;
}

export function UpgradeModal({ open, locked, storeId, actor, onClose, onSuccess }: UpgradeModalProps) {
  const [keyCode, setKeyCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  async function handleActivate(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const cleaned = keyCode.trim().toUpperCase().replace(/\s+/g, '').replace(/[–—]/g, '-');
    if (!cleaned) {
      setError('Vui lòng nhập mã License Key hợp lệ (VD: DOPI-3M-XXXX-XXXX).');
      return;
    }
    setLoading(true);
    try {
      const res = await dopiBackend.redeemLicenseKey(storeId, cleaned, actor);
      setKeyCode('');
      onSuccess(res.planName, res.expiresAt);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể kích hoạt License Key.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="upgrade-modal-title"
      className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-xs overflow-y-auto"
    >
      <div className="w-full max-w-3xl bg-white border border-slate-200 rounded-xl shadow-[0_16px_40px_rgba(15,23,42,0.16)] overflow-hidden my-auto">
        <div className="flex items-start justify-between gap-4 px-5 sm:px-6 py-4 sm:py-5 border-b border-slate-800 bg-[#0F172A] text-white">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-400">
              <Crown className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>
                {locked ? 'Thời gian dùng thử hoặc bản quyền đã hết hạn' : 'Gói Master Business · Đầy đủ tính năng FnB'}
              </span>
            </div>
            <h2 id="upgrade-modal-title" className="text-lg sm:text-xl font-bold mt-1 tracking-tight">
              {locked ? 'Kích hoạt gói Master Business để tiếp tục' : 'Nâng cấp & Gia hạn DOPI POS Master Business'}
            </h2>
          </div>
          {!locked && (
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

        <div className="p-5 sm:p-6 space-y-5">
          {locked && (
            <div className="flex items-start gap-3 p-3.5 rounded-xl bg-[#FFF1F2] border border-rose-200 text-xs sm:text-sm text-[#E11D48]">
              <Lock className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <p className="leading-relaxed">
                Các tính năng tạo đơn và vận hành đang tạm khóa. Nhập mã <strong className="font-bold">License Key</strong> bên dưới để mở khóa ngay lập tức mà không mất dữ liệu.
              </p>
            </div>
          )}

          {/* 4 Fixed Master Business Plans */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {MASTER_PLANS.map((plan) => (
              <div
                key={plan.id}
                className={`flex flex-col justify-between p-4 rounded-xl border transition-colors ${
                  plan.highlight
                    ? 'border-[#D97706] bg-[#FFFBEB]/60'
                    : 'border-slate-200 bg-white'
                }`}
              >
                <div>
                  <div className="min-h-[22px] mb-1.5 flex items-center">
                    {plan.savingsBadge ? (
                      <span
                        className={`text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded whitespace-nowrap ${
                          plan.highlight
                            ? 'bg-amber-100 text-[#D97706]'
                            : 'bg-[#ECFDF5] text-[#059669]'
                        }`}
                      >
                        {plan.savingsBadge}
                      </span>
                    ) : (
                      <span className="text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded bg-slate-100 text-slate-500 whitespace-nowrap">
                        Linh hoạt
                      </span>
                    )}
                  </div>
                  <h3 className="text-[15px] font-bold text-slate-900 whitespace-nowrap">{plan.name}</h3>
                  <p className="mt-1 text-xs text-slate-500 min-h-[32px] leading-snug">{plan.audience}</p>
                  <p className="mt-3 text-xl font-bold font-mono tabular-nums text-slate-900 whitespace-nowrap">
                    {formatVnd(plan.priceVnd)}
                  </p>
                  <p className="mt-0.5 text-[11px] font-semibold text-[#2563EB] font-mono tabular-nums">
                    {plan.pricePerMonthLabel}
                  </p>
                  <p className="text-[11px] text-slate-500 tabular-nums">
                    Thời hạn {plan.durationDays} ngày
                  </p>
                </div>

                <ul className="mt-3.5 pt-3 border-t border-slate-100 space-y-1.5 text-xs text-slate-600">
                  <li className="flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5 text-[#059669] shrink-0" aria-hidden="true" />
                    <span>Không giới hạn nhân viên</span>
                  </li>
                  <li className="flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5 text-[#059669] shrink-0" aria-hidden="true" />
                    <span>Đa kênh App, VietQR &amp; Cost</span>
                  </li>
                  <li
                    className={`flex items-start gap-1.5 pt-1 font-semibold leading-snug ${
                      plan.incomeAppFree ? 'text-[#059669]' : 'text-[#2563EB]'
                    }`}
                  >
                    <Calculator className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{plan.incomeAppPerk}</span>
                  </li>
                </ul>
              </div>
            ))}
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
                <strong className="text-[#059669]">tặng FREE Key 3 tháng</strong> App Tính lương. Mua gói Master{' '}
                <strong className="text-[#0F172A]">1 tháng</strong> không miễn phí nhưng được{' '}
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

          {/* License Key Activation Form */}
          <form onSubmit={handleActivate} className="p-4 sm:p-5 rounded-xl bg-slate-50 border border-slate-200">
            <label htmlFor="license-key-input" className="block text-sm font-semibold text-slate-900">
              Nhập mã License Key kích hoạt ngay
            </label>
            <p className="mt-0.5 text-xs text-slate-500">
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
                  className="w-full h-10 pl-9 pr-3 text-sm font-mono uppercase tracking-wider bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB] transition-colors"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="h-10 px-5 rounded-lg bg-[#0F172A] hover:bg-slate-800 disabled:opacity-60 text-white text-sm font-semibold whitespace-nowrap transition-colors"
              >
                {loading ? 'Đang kiểm tra Key...' : 'Kích hoạt ngay'}
              </button>
            </div>

            {error && (
              <p role="alert" className="mt-2.5 text-xs font-medium text-[#E11D48]">
                {error}
              </p>
            )}
          </form>

          {/* Direct Zalo Contact Strip for Buying Key */}
          <div className="p-3.5 sm:p-4 rounded-xl bg-blue-50/70 border border-blue-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold text-[#0F172A]">
                Chưa có mã Key Master Business?
              </p>
              <p className="text-xs text-[#64748B] mt-0.5">
                Nhắn tin Zalo <strong className="font-mono text-[#2563EB] tabular-nums">{ZALO_BUY_KEY_DISPLAY}</strong> để nhận Key kích hoạt tức thì 24/7.
              </p>
            </div>
            <a
              href={ZALO_BUY_KEY_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="h-10 px-4 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors"
            >
              <MessageCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Liên hệ mua Key (Zalo)</span>
              <ExternalLink className="w-3.5 h-3.5 opacity-80 shrink-0" aria-hidden="true" />
            </a>
          </div>

          <p className="text-[11px] text-slate-500 text-center tabular-nums">
            Liên hệ cấp Key Master Business: Zalo {ZALO_BUY_KEY_DISPLAY} · Kích hoạt tức thì ({formatDateTime(Date.now())}).
          </p>
        </div>
      </div>
    </div>
  );
}
