import { AlertTriangle, BellRing, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import type { ToastMessage } from '../types/pos';

interface ToastContainerProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

const STYLE_MAP = {
  success: {
    bar: 'bg-[#059669]',
    leftStripe: 'bg-[#059669]',
    icon: CheckCircle2,
    iconColor: 'text-[#059669]',
  },
  order: {
    bar: 'bg-[#2563EB]',
    leftStripe: 'bg-[#2563EB]',
    icon: BellRing,
    iconColor: 'text-[#2563EB]',
  },
  warning: {
    bar: 'bg-[#D97706]',
    leftStripe: 'bg-[#D97706]',
    icon: AlertTriangle,
    iconColor: 'text-[#D97706]',
  },
  error: {
    bar: 'bg-[#E11D48]',
    leftStripe: 'bg-[#E11D48]',
    icon: XCircle,
    iconColor: 'text-[#E11D48]',
  },
  info: {
    bar: 'bg-[#0F172A]',
    leftStripe: 'bg-[#0F172A]',
    icon: Info,
    iconColor: 'text-[#0F172A]',
  },
} as const;

export function ToastContainer({ toasts, onDismiss }: ToastContainerProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed top-3 inset-x-3 sm:inset-x-auto sm:top-4 sm:right-4 z-[90] flex flex-col items-center sm:items-end gap-2 pointer-events-none"
    >
      {toasts.map((t) => {
        const style = STYLE_MAP[t.kind];
        const Icon = style.icon;
        return (
          <div
            key={t.id}
            role="status"
            className="pointer-events-auto animate-toast-enter relative w-full max-w-sm overflow-hidden bg-white border border-slate-200 rounded-xl shadow-[0_8px_24px_rgba(15,23,42,0.08)]"
          >
            {/* 4px Fintech semantic left accent stripe */}
            <div className={`absolute left-0 top-0 bottom-0 w-1 ${style.leftStripe}`} aria-hidden="true" />
            <div className="flex items-start gap-3 pl-4 pr-3 py-3">
              <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${style.iconColor}`} aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold text-slate-900 leading-snug break-words">{t.title}</p>
                {t.description && (
                  <p className="text-xs text-slate-500 mt-0.5 leading-relaxed break-words">{t.description}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => onDismiss(t.id)}
                aria-label="Đóng thông báo"
                className="shrink-0 p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="h-[2px] w-full bg-slate-100">
              <div className={`h-full w-full ${style.bar} animate-toast-progress`} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
