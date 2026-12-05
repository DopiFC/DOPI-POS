import { useEffect, useRef, useState } from 'react';
import {
  Bell,
  BellRing,
  CheckCheck,
  ChevronRight,
  Megaphone,
  Pin,
  Sparkles,
  Trash2,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import {
  APP_UPDATE_NOTICES,
  countUnreadNotifications,
  formatRelativeNotificationTime,
  type OrderAlertNotification,
  type SoftwareUpdateNotice,
} from '../utils/notifications';

interface NotificationBellProps {
  orderAlerts: OrderAlertNotification[];
  readUpdateIds: Set<string>;
  updates?: SoftwareUpdateNotice[];
  canManageAnnouncements?: boolean;
  onManageAnnouncements?: () => void;
  onMarkAllRead: () => void;
  onMarkOrderRead: (alertId: string) => void;
  onMarkUpdateRead: (updateId: string) => void;
  onClearReadOrders: () => void;
  onJumpToTable: (tableId: string, alertId: string) => void;
}

export function NotificationBell({
  orderAlerts,
  readUpdateIds,
  updates = APP_UPDATE_NOTICES,
  canManageAnnouncements = false,
  onManageAnnouncements,
  onMarkAllRead,
  onMarkOrderRead,
  onMarkUpdateRead,
  onClearReadOrders,
  onJumpToTable,
}: NotificationBellProps) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'orders' | 'updates'>('orders');
  const containerRef = useRef<HTMLDivElement | null>(null);

  const { totalUnread, unreadOrders, unreadUpdates } = countUnreadNotifications(
    orderAlerts,
    readUpdateIds,
    updates
  );

  // Default to Updates tab when opening if there are unread updates and no unread orders
  function handleToggle() {
    setOpen((prev) => {
      const next = !prev;
      if (next) {
        if (unreadOrders > 0) setTab('orders');
        else if (unreadUpdates > 0 && orderAlerts.length === 0) setTab('updates');
      }
      return next;
    });
  }

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const hasReadOrders = orderAlerts.some((a) => a.read);

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={handleToggle}
        aria-label={
          totalUnread > 0
            ? `Trung tâm thông báo (${totalUnread} chưa đọc)`
            : 'Trung tâm thông báo'
        }
        aria-expanded={open}
        aria-haspopup="dialog"
        className={`relative w-8 h-8 sm:w-9 sm:h-9 rounded-lg border flex items-center justify-center transition-colors ${
          open
            ? 'bg-[#0F172A] border-[#0F172A] text-white'
            : unreadOrders > 0
              ? 'bg-blue-50 border-blue-200 text-[#2563EB] hover:bg-blue-100'
              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900'
        }`}
      >
        {unreadOrders > 0 && !open ? (
          <BellRing className="w-4 h-4" aria-hidden="true" />
        ) : (
          <Bell className="w-4 h-4" aria-hidden="true" />
        )}
        {totalUnread > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-[#E11D48] text-white text-[10px] font-mono font-bold flex items-center justify-center tabular-nums ring-2 ring-white">
            {totalUnread > 9 ? '9+' : totalUnread}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Trung tâm thông báo DOPI POS"
          className="fixed sm:absolute right-3 sm:right-0 top-14 sm:top-full sm:mt-2 w-[calc(100vw-24px)] sm:w-[390px] max-w-[400px] bg-white border border-slate-200 rounded-xl shadow-[0_16px_44px_rgba(15,23,42,0.16)] z-50 overflow-hidden flex flex-col max-h-[80vh]"
        >
          {/* Header */}
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2 bg-white">
            <div className="min-w-0">
              <p className="text-sm font-bold text-[#0F172A]">Trung tâm Thông báo</p>
              <p className="text-[11px] text-[#64748B]">
                Đơn nhân viên gọi món &amp; Cập nhật phần mềm
              </p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {totalUnread > 0 && (
                <button
                  type="button"
                  onClick={onMarkAllRead}
                  className="h-7 px-2 rounded-md text-[11px] font-semibold text-[#2563EB] hover:bg-blue-50 inline-flex items-center gap-1 transition-colors"
                >
                  <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Đọc tất cả</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Đóng thông báo"
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Tabs */}
          <div className="px-3 pt-2.5 pb-2 border-b border-slate-100 bg-[#F8FAFC] flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setTab('orders')}
              className={`flex-1 h-8 px-2.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                tab === 'orders'
                  ? 'bg-[#0F172A] text-white'
                  : 'bg-white border border-slate-200 text-slate-600 hover:text-slate-900'
              }`}
            >
              <UtensilsCrossed className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Đơn gọi món</span>
              {unreadOrders > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold tabular-nums ${
                    tab === 'orders' ? 'bg-white/20 text-white' : 'bg-[#FFF1F2] text-[#E11D48]'
                  }`}
                >
                  {unreadOrders}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setTab('updates')}
              className={`flex-1 h-8 px-2.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                tab === 'updates'
                  ? 'bg-[#0F172A] text-white'
                  : 'bg-white border border-slate-200 text-slate-600 hover:text-slate-900'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Thông báo</span>
              {unreadUpdates > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold tabular-nums ${
                    tab === 'updates' ? 'bg-white/20 text-white' : 'bg-blue-50 text-[#2563EB]'
                  }`}
                >
                  {unreadUpdates}
                </span>
              )}
            </button>
          </div>

          {/* Content */}
          <div className="overflow-y-auto flex-1 divide-y divide-slate-100">
            {tab === 'orders' ? (
              orderAlerts.length === 0 ? (
                <div className="p-8 text-center space-y-1.5">
                  <Bell className="w-7 h-7 text-slate-300 mx-auto" aria-hidden="true" />
                  <p className="text-xs font-semibold text-slate-700">
                    Không có đơn gọi món nào bị bỏ lỡ
                  </p>
                  <p className="text-[11px] text-[#64748B] leading-relaxed">
                    Khi nhân viên đặt món cho bàn đang phục vụ, thông báo sẽ được lưu tại đây và tự động dọn sạch khi hóa đơn hoàn tất thanh toán.
                  </p>
                </div>
              ) : (
                <>
                  {orderAlerts.map((alert) => (
                    <button
                      key={alert.id}
                      type="button"
                      onClick={() => {
                        onJumpToTable(alert.tableId, alert.id);
                        setOpen(false);
                      }}
                      className={`w-full text-left px-4 py-3 flex items-start justify-between gap-2.5 hover:bg-slate-50 transition-colors ${
                        alert.read ? 'bg-white' : 'bg-blue-50/45'
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          {!alert.read && (
                            <span className="w-2 h-2 rounded-full bg-[#2563EB] shrink-0" aria-hidden="true" />
                          )}
                          <span className="text-xs font-bold text-[#0F172A] truncate">
                            {alert.tableName} · {alert.orderedByName}
                          </span>
                          <span className="text-[10px] text-[#64748B] shrink-0 tabular-nums">
                            {formatRelativeNotificationTime(alert.orderedAt)}
                          </span>
                        </div>
                        <p className="text-xs text-slate-700 leading-snug">
                          Gọi <strong className="font-semibold">{alert.quantity}x {alert.menuItemName}</strong>
                        </p>
                        {alert.note && (
                          <p className="text-[11px] text-[#64748B] truncate">
                            Ghi chú: {alert.note}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-1 shrink-0 mt-0.5">
                        {!alert.read && (
                          <span
                            role="button"
                            tabIndex={0}
                            onClick={(e) => {
                              e.stopPropagation();
                              onMarkOrderRead(alert.id);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.stopPropagation();
                                e.preventDefault();
                                onMarkOrderRead(alert.id);
                              }
                            }}
                            className="px-1.5 py-0.5 rounded text-[10px] font-semibold text-[#2563EB] hover:bg-blue-100"
                          >
                            Đã xem
                          </span>
                        )}
                        <ChevronRight className="w-4 h-4 text-slate-400" aria-hidden="true" />
                      </div>
                    </button>
                  ))}
                  {hasReadOrders && (
                    <div className="px-4 py-2 bg-[#F8FAFC] flex justify-end">
                      <button
                        type="button"
                        onClick={onClearReadOrders}
                        className="text-[11px] font-semibold text-[#64748B] hover:text-[#E11D48] inline-flex items-center gap-1 transition-colors"
                      >
                        <Trash2 className="w-3 h-3" aria-hidden="true" />
                        <span>Xóa thông báo đã đọc</span>
                      </button>
                    </div>
                  )}
                </>
              )
            ) : updates.length === 0 ? (
              <div className="p-8 text-center space-y-2.5">
                <Megaphone className="w-7 h-7 text-slate-300 mx-auto" aria-hidden="true" />
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-slate-700">
                    Chưa có thông báo mới từ hệ thống
                  </p>
                  <p className="text-[11px] text-[#64748B] leading-relaxed">
                    Các thông báo cập nhật tính năng, ưu đãi hoặc hướng dẫn từ quản trị viên sẽ hiển thị tức thì tại đây.
                  </p>
                </div>
                {canManageAnnouncements && onManageAnnouncements && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onManageAnnouncements();
                    }}
                    className="h-8 px-3 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors"
                  >
                    <Megaphone className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Đăng thông báo cho User</span>
                  </button>
                )}
              </div>
            ) : (
              <>
                {updates.map((u) => {
                  const isUnread = !readUpdateIds.has(u.id);
                  return (
                    <div
                      key={u.id}
                      onClick={() => {
                        if (isUnread) onMarkUpdateRead(u.id);
                      }}
                      className={`px-4 py-3.5 space-y-2 cursor-pointer transition-colors ${
                        isUnread ? 'bg-blue-50/40 hover:bg-blue-50/60' : 'bg-white hover:bg-slate-50/70'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                          {isUnread && (
                            <span className="w-2 h-2 rounded-full bg-[#2563EB] shrink-0" aria-hidden="true" />
                          )}
                          <span className="px-1.5 py-0.5 rounded bg-[#0F172A] text-white text-[10px] font-mono font-bold">
                            {u.version}
                          </span>
                          {u.pinned && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[#FFFBEB] text-[#D97706] border border-amber-200 text-[10px] font-semibold">
                              <Pin className="w-2.5 h-2.5" aria-hidden="true" />
                              <span>Ghim</span>
                            </span>
                          )}
                          <span className="text-[11px] text-[#64748B] tabular-nums">{u.dateLabel}</span>
                        </div>
                        {isUnread && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onMarkUpdateRead(u.id);
                            }}
                            className="text-[10px] font-semibold text-[#2563EB] hover:underline shrink-0"
                          >
                            Đánh dấu đã đọc
                          </button>
                        )}
                      </div>
                      <p className="text-xs font-bold text-[#0F172A] leading-snug">{u.title}</p>
                      {u.highlights.length === 1 ? (
                        <p className="text-[11px] text-slate-600 leading-relaxed whitespace-pre-line">
                          {u.highlights[0]}
                        </p>
                      ) : (
                        <ul className="space-y-1 text-[11px] text-slate-600 leading-relaxed list-disc pl-4">
                          {u.highlights.map((h, i) => (
                            <li key={i}>{h}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  );
                })}
                {canManageAnnouncements && onManageAnnouncements && (
                  <div className="px-4 py-2.5 bg-[#F8FAFC] flex items-center justify-between gap-2">
                    <span className="text-[11px] text-[#64748B]">Quản trị viên hệ thống</span>
                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        onManageAnnouncements();
                      }}
                      className="text-[11px] font-semibold text-[#2563EB] hover:underline inline-flex items-center gap-1"
                    >
                      <Megaphone className="w-3 h-3" aria-hidden="true" />
                      <span>Quản lý &amp; Đăng thông báo</span>
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
