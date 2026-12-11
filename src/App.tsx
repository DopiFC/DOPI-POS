import { Component, Suspense, lazy, memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  BarChart3,
  BookOpen,
  Calculator,
  Check,
  Clock,
  Coffee,
  Contact,
  Copy,
  Crown,
  ExternalLink,
  KeyRound,
  LayoutGrid,
  LogOut,
  MessageCircle,
  Package,
  Send,
  Settings,
  Truck,
  Users,
  UtensilsCrossed,
  Wallet,
  X,
} from 'lucide-react';
import dopiIcon from './assets/dopi-icon.png';
import dopiLogo from './assets/dopi-logo.png';
import { GuestMenuView } from './components/GuestMenuView';
import { PublicOrderTrackView } from './components/PublicOrderTrackView';
import { ToastContainer } from './components/ToastContainer';
import { DOPI_INCOME_APP_URL, SUPER_ADMIN_EMAIL } from './config/firebaseConfig';
import { dopiBackend } from './services/backend';
import { describeSyncError } from './utils/syncErrors';
import type { AuthSession, NavTab, StoreProfile, StoreSnapshot, SystemAnnouncement, ToastKind, ToastMessage } from './types/pos';
import {
  mapAnnouncementsToNotices,
  reconcileOrderNotifications,
  ZALO_BUY_KEY_URL,
  type OrderAlertNotification,
} from './utils/notifications';
import { parsePublicHashRoute } from './utils/posFeatureMath';
import { computeStoreLicenseState, formatCompactLicenseRemaining, formatCountdown, generateId } from './utils/posMath';
import { playChime } from './utils/sound';
import {
  dismissTelegramBanner,
  fetchTelegramStatus,
  isTelegramBannerDismissed,
} from './utils/telegramNotify';

const AuthScreen = lazy(() => import('./components/AuthScreen').then((m) => ({ default: m.AuthScreen })));
const AdminKeyView = lazy(() => import('./components/AdminKeyView').then((m) => ({ default: m.AdminKeyView })));
const CashShiftView = lazy(() => import('./components/CashShiftView').then((m) => ({ default: m.CashShiftView })));
const CustomersView = lazy(() => import('./components/CustomersView').then((m) => ({ default: m.CustomersView })));
const DebtsView = lazy(() => import('./components/DebtsView').then((m) => ({ default: m.DebtsView })));
const EmailVerificationGate = lazy(() =>
  import('./components/EmailVerificationGate').then((m) => ({ default: m.EmailVerificationGate }))
);
const InventoryView = lazy(() => import('./components/InventoryView').then((m) => ({ default: m.InventoryView })));
const MenuManageView = lazy(() => import('./components/MenuManageView').then((m) => ({ default: m.MenuManageView })));
const NotificationBell = lazy(() =>
  import('./components/NotificationBell').then((m) => ({ default: m.NotificationBell }))
);
const OnlineOrdersView = lazy(() =>
  import('./components/OnlineOrdersView').then((m) => ({ default: m.OnlineOrdersView }))
);
const PosView = lazy(() => import('./components/PosView').then((m) => ({ default: m.PosView })));
const ReportsAuditView = lazy(() =>
  import('./components/ReportsAuditView').then((m) => ({ default: m.ReportsAuditView }))
);
const SettingsView = lazy(() => import('./components/SettingsView').then((m) => ({ default: m.SettingsView })));
const StaffAttendancePill = lazy(() =>
  import('./components/StaffAttendancePill').then((m) => ({ default: m.StaffAttendancePill }))
);
const StaffManageView = lazy(() => import('./components/StaffManageView').then((m) => ({ default: m.StaffManageView })));
const UpgradeModal = lazy(() => import('./components/UpgradeModal').then((m) => ({ default: m.UpgradeModal })));

interface NavItemConfig {
  id: NavTab;
  label: string;
  shortLabel: string;
  icon: typeof UtensilsCrossed;
}

const ALL_NAV_ITEMS: NavItemConfig[] = [
  { id: 'pos', label: 'Bán hàng & Sơ đồ bàn', shortLabel: 'Bán hàng', icon: UtensilsCrossed },
  { id: 'online', label: 'Đơn Online & Ship', shortLabel: 'Online', icon: Truck },
  { id: 'customers', label: 'Khách hàng (CRM)', shortLabel: 'Khách', icon: Contact },
  { id: 'debts', label: 'Sổ Công nợ', shortLabel: 'Công nợ', icon: BookOpen },
  { id: 'cash', label: 'Chốt quỹ & Kết ca', shortLabel: 'Chốt ca', icon: Wallet },
  { id: 'inventory', label: 'Kho & Tính Cost', shortLabel: 'Kho/Cost', icon: Package },
  { id: 'menu', label: 'Thực đơn, Combo & KM', shortLabel: 'Thực đơn', icon: Coffee },
  { id: 'staff', label: 'Quản lý Nhân viên', shortLabel: 'Nhân viên', icon: Users },
  { id: 'reports', label: 'Báo cáo & Kiểm soát', shortLabel: 'Báo cáo', icon: BarChart3 },
  { id: 'settings', label: 'Cài đặt quán & VietQR', shortLabel: 'Cài đặt', icon: Settings },
  { id: 'admin', label: 'Admin Cấp Key', shortLabel: 'Admin Key', icon: KeyRound },
];

function getAllowedTabs(session: AuthSession): NavTab[] {
  if (session.role === 'order') {
    return ['pos', 'online'];
  }
  if (session.role === 'cashier') {
    return ['pos', 'online', 'customers', 'debts'];
  }
  const ownerTabs: NavTab[] = [
    'pos',
    'online',
    'customers',
    'debts',
    'cash',
    'inventory',
    'menu',
    'staff',
    'reports',
    'settings',
  ];
  if (session.isSuperAdmin) {
    ownerTabs.push('admin');
  }
  return ownerTabs;
}

function parseHashTab(allowed: NavTab[]): NavTab {
  const raw = window.location.hash.replace(/^#\/?/, '').split('?')[0] as NavTab;
  if (allowed.includes(raw)) return raw;
  return allowed[0] || 'pos';
}

const recentSyncToastAt = new Map<string, number>();
const SYNC_ERROR_COOLDOWN_MS = 30_000;
const OPTIONAL_RULES_COOLDOWN_MS = 5 * 60_000;

function shouldNotifySyncError(dedupeKey: string, isOptionalRulesMissing: boolean): boolean {
  const effectiveKey = isOptionalRulesMissing ? 'optional_rules_missing_any' : dedupeKey;
  const cooldown = isOptionalRulesMissing ? OPTIONAL_RULES_COOLDOWN_MS : SYNC_ERROR_COOLDOWN_MS;
  const now = Date.now();
  const prev = recentSyncToastAt.get(effectiveKey) || 0;
  if (now - prev < cooldown) return false;
  recentSyncToastAt.set(effectiveKey, now);
  return true;
}

function formatSyncErrorMessage(raw: string): string {
  return describeSyncError(raw).message;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class AppErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error.message || 'Đã xảy ra lỗi hệ thống.' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F6F8FB] flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white border border-[#E5E9F0] rounded-xl p-6 text-center space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <h2 className="text-base font-bold text-slate-900">Đã có sự cố xảy ra</h2>
            <p className="text-xs text-slate-500 leading-relaxed">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="h-10 px-5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold transition-colors"
            >
              Tải lại ứng dụng
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function AppRouteGate() {
  const [publicRoute, setPublicRoute] = useState(() =>
    typeof window !== 'undefined' ? parsePublicHashRoute(window.location.hash) : null
  );

  useEffect(() => {
    const syncPublicHash = () => setPublicRoute(parsePublicHashRoute(window.location.hash));
    window.addEventListener('hashchange', syncPublicHash);
    return () => window.removeEventListener('hashchange', syncPublicHash);
  }, []);

  if (publicRoute?.kind === 'order') {
    return (
      <GuestMenuView
        storeIdentifier={publicRoute.store}
        mode={publicRoute.mode}
        tableId={publicRoute.table}
      />
    );
  }

  if (publicRoute?.kind === 'track') {
    return (
      <PublicOrderTrackView
        storeIdentifier={publicRoute.store}
        orderId={publicRoute.order}
      />
    );
  }

  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F6F8FB] p-4 sm:p-6 lg:p-8">
          <div className="max-w-4xl mx-auto space-y-5">
            <div className="fintech-card p-4 flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-white border border-slate-200 flex items-center justify-center shrink-0 p-1">
                <img src={dopiIcon} alt="DOPI POS" className="w-full h-full object-contain" />
              </div>
              <div className="space-y-1.5">
                <p className="text-sm font-bold text-[#0F172A]">Đang khởi động DOPI POS...</p>
                <div className="h-2.5 w-36 rounded skeleton-shimmer" />
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="fintech-card p-4 space-y-2.5">
                  <div className="h-4 w-20 rounded skeleton-shimmer" />
                  <div className="h-6 w-28 rounded skeleton-shimmer" />
                </div>
              ))}
            </div>
          </div>
        </div>
      }
    >
      <AppInner />
    </Suspense>
  );
}

export default function App() {
  return (
    <AppErrorBoundary>
      <AppRouteGate />
    </AppErrorBoundary>
  );
}

const READ_UPDATES_STORAGE_KEY = 'dopi_pos_read_updates_v1';

function readStoredSeenIds(storeId: string): Set<string> {
  try {
    const raw = localStorage.getItem(`dopi_pos_seen_items_v3_${storeId}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter((x): x is string => typeof x === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

function writeStoredSeenIds(storeId: string, ids: Set<string>): void {
  try {
    localStorage.setItem(`dopi_pos_seen_items_v3_${storeId}`, JSON.stringify(Array.from(ids)));
  } catch {
    // ignore quota errors
  }
}

function readStoredAlerts(storeId: string): OrderAlertNotification[] {
  try {
    const raw = localStorage.getItem(`dopi_pos_order_alerts_v3_${storeId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OrderAlertNotification[]) : [];
  } catch {
    return [];
  }
}

function writeStoredAlerts(storeId: string, alerts: OrderAlertNotification[]): void {
  try {
    localStorage.setItem(`dopi_pos_order_alerts_v3_${storeId}`, JSON.stringify(alerts));
  } catch {
    // ignore quota errors
  }
}

function readStoredUpdateIds(): Set<string> {
  try {
    const raw = localStorage.getItem(READ_UPDATES_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter((x): x is string => typeof x === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

function writeStoredUpdateIds(ids: Set<string>): void {
  try {
    localStorage.setItem(READ_UPDATES_STORAGE_KEY, JSON.stringify(Array.from(ids)));
  } catch {
    // ignore quota errors
  }
}

/** Isolated 1-second trial/license countdown pill so the main POS tree does NOT re-render every second */
const DesktopLicensePill = memo(function DesktopLicensePill({ store }: { store: StoreProfile }) {
  const [tick, setTick] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setTick(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  const state = computeStoreLicenseState(store, tick);
  return (
    <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#FFFBEB] border border-amber-200/80 text-slate-700 whitespace-nowrap">
      <Clock className="w-3.5 h-3.5 text-[#D97706] shrink-0" aria-hidden="true" />
      <span className="font-medium text-slate-600">{state.label}</span>
      <span className="text-slate-300" aria-hidden="true">·</span>
      <strong
        className={`font-mono tabular-nums font-bold ${
          state.isActive ? 'text-slate-900' : 'text-[#E11D48]'
        }`}
      >
        {state.isActive ? formatCountdown(state.remainingMs) : 'Hết hạn'}
      </strong>
    </div>
  );
});

const MobileLicenseBanner = memo(function MobileLicenseBanner({
  store,
  copiedCode,
  onCopyStoreCode,
}: {
  store: StoreProfile;
  copiedCode: boolean;
  onCopyStoreCode: () => void;
}) {
  const [tick, setTick] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setTick(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  const state = computeStoreLicenseState(store, tick);
  const compactRemaining = state.isActive
    ? formatCompactLicenseRemaining(state.remainingMs)
    : 'Hết hạn';

  return (
    <div className="sm:hidden px-4 pb-2.5">
      <div className="w-full rounded-lg bg-[#0F172A] text-white px-3 py-1.5 flex items-center justify-between gap-2 text-[11px] min-w-0">
        <div className="flex items-center gap-1.5 min-w-0 whitespace-nowrap overflow-hidden">
          <span
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
              state.isActive ? 'bg-amber-400' : 'bg-rose-500'
            }`}
            aria-hidden="true"
          />
          <span className="font-semibold text-slate-100 truncate">{state.label}</span>
          <span className="text-slate-500 shrink-0" aria-hidden="true">·</span>
          <strong
            className={`font-mono font-bold tabular-nums shrink-0 ${
              state.isActive ? 'text-amber-300' : 'text-rose-400'
            }`}
          >
            {compactRemaining}
          </strong>
        </div>
        {store.storeCode && (
          <button
            type="button"
            onClick={onCopyStoreCode}
            aria-label={`Sao chép ID Quán ${store.storeCode}`}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/10 hover:bg-white/15 font-mono font-semibold text-blue-300 shrink-0 tabular-nums whitespace-nowrap"
          >
            <span className="text-[10px] font-sans font-medium text-slate-400">ID</span>
            <span>{store.storeCode}</span>
            {copiedCode ? (
              <Check className="w-3 h-3 text-emerald-400 shrink-0" aria-hidden="true" />
            ) : (
              <Copy className="w-3 h-3 shrink-0" aria-hidden="true" />
            )}
          </button>
        )}
      </div>
    </div>
  );
});

function AppInner() {
  const [booting, setBooting] = useState(true);
  const [session, setSession] = useState<AuthSession | null>(null);
  const [snapshot, setSnapshot] = useState<StoreSnapshot | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>('pos');
  const [focusTableId, setFocusTableId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [licenseCheckTs, setLicenseCheckTs] = useState(() => Date.now());
  const [orderAlerts, setOrderAlerts] = useState<OrderAlertNotification[]>([]);
  const [announcements, setAnnouncements] = useState<SystemAnnouncement[]>([]);
  const [readUpdateIds, setReadUpdateIds] = useState<Set<string>>(() => readStoredUpdateIds());
  const [adminInitialSection, setAdminInitialSection] = useState<'keys' | 'announcements'>('keys');
  const [telegramConnected, setTelegramConnected] = useState<boolean | null>(null);
  const [telegramBannerDismissed, setTelegramBannerDismissed] = useState(false);
  const [focusSettingsSection, setFocusSettingsSection] = useState<'telegram' | null>(null);

  const seenItemIdsRef = useRef<Set<string>>(new Set());
  const seenQrOrderIdsRef = useRef<Set<string>>(new Set());
  const orderAlertsRef = useRef<OrderAlertNotification[]>([]);
  const firstSnapshotRef = useRef(true);
  const seenAnnouncementIdsRef = useRef<Set<string>>(new Set());
  const firstAnnouncementsRef = useRef(true);

  const pushToast = useCallback(
    (kind: ToastKind, title: string, description?: string, orderId?: string) => {
      const id = generateId('toast');
      setToasts((prev) => [{ id, kind, title, description, orderId }, ...prev].slice(0, 4));
      playChime(kind);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Low-frequency license lock check (every 30s) so root tree never re-renders every second
  useEffect(() => {
    const t = window.setInterval(() => setLicenseCheckTs(Date.now()), 30000);
    return () => window.clearInterval(t);
  }, []);

  // Restore session or handle ?autostart=1 for local preview verification
  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const existing = await dopiBackend.restoreSession();
        if (existing) {
          if (active) setSession(existing);
          return;
        }
        const params = new URLSearchParams(window.location.search);
        if (params.get('autostart') === '1' && dopiBackend.mode === 'local') {
          let demoSession: AuthSession;
          try {
            demoSession = await dopiBackend.registerOwner({
              email: SUPER_ADMIN_EMAIL,
              password: 'dopipos2026',
              storeName: 'DOPI Coffee & Tea',
              ownerName: 'Chủ quán Admin',
            });
          } catch {
            demoSession = await dopiBackend.loginOwner({
              email: SUPER_ADMIN_EMAIL,
              password: 'dopipos2026',
            });
          }
          if (active) setSession(demoSession);
        }
      } finally {
        if (active) setBooting(false);
      }
    }
    init();
    return () => {
      active = false;
    };
  }, []);

  // Realtime staff access revocation watcher
  useEffect(() => {
    if (!session || (session.role !== 'order' && session.role !== 'cashier')) return;
    const unsub = dopiBackend.watchStaffAccess(session, (reason) => {
      setSession(null);
      setSnapshot(null);
      pushToast('warning', 'Phiên nhân viên đã kết thúc', reason);
    });
    return unsub;
  }, [session, pushToast]);

  // Sync Hash routing (100% compatible with GitHub Pages refresh without 404)
  const allowedTabs = useMemo(() => (session ? getAllowedTabs(session) : []), [session]);

  useEffect(() => {
    if (!session) return;
    const initial = parseHashTab(allowedTabs);
    setActiveTab(initial);

    const onHashChange = () => {
      setActiveTab(parseHashTab(allowedTabs));
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [session, allowedTabs]);

  const navigateTab = useCallback(
    (tab: NavTab) => {
      if (!allowedTabs.includes(tab)) return;
      setActiveTab(tab);
      window.location.hash = `#${tab}`;
    },
    [allowedTabs]
  );

  // Realtime Store Subscription + Reconciled Order Notification Center (prunes completed orders automatically)
  useEffect(() => {
    if (!session || !session.storeId) {
      setSnapshot(null);
      firstSnapshotRef.current = true;
      seenItemIdsRef.current = new Set();
      orderAlertsRef.current = [];
      setOrderAlerts([]);
      return;
    }

    firstSnapshotRef.current = true;
    seenItemIdsRef.current = readStoredSeenIds(session.storeId);
    seenQrOrderIdsRef.current = new Set();
    const persistedAlerts = readStoredAlerts(session.storeId);
    orderAlertsRef.current = persistedAlerts;
    setOrderAlerts(persistedAlerts);

    const unsub = dopiBackend.subscribeStore(
      session.storeId,
      (nextSnap) => {
        const reconciled = reconcileOrderNotifications({
          orders: nextSnap.orders,
          orderItems: nextSnap.orderItems,
          currentUserName: session.name,
          seenItemIds: seenItemIdsRef.current,
          existingAlerts: orderAlertsRef.current,
          isInitialHydration: firstSnapshotRef.current,
        });

        seenItemIdsRef.current = reconciled.nextSeenIds;
        writeStoredSeenIds(session.storeId, reconciled.nextSeenIds);

        orderAlertsRef.current = reconciled.nextAlerts;
        writeStoredAlerts(session.storeId, reconciled.nextAlerts);
        setOrderAlerts(reconciled.nextAlerts);

        // Immediately clear any lingering order toasts for orders that just became paid or cancelled
        if (reconciled.clearedOrderIds.length > 0) {
          const clearedSet = new Set(reconciled.clearedOrderIds);
          setToasts((prev) => prev.filter((t) => !t.orderId || !clearedSet.has(t.orderId)));
        }

        // Fire live pop-up toasts only for genuinely new, active (unpaid) staff order items
        for (const alert of reconciled.toastItems) {
          pushToast(
            'order',
            `Nhân viên ${alert.orderedByName} vừa gọi ${alert.quantity} ${alert.menuItemName} - ${alert.tableName}`,
            alert.note ? `Ghi chú: ${alert.note}` : 'Đã lưu vào Chuông thông báo & cập nhật lên Sơ đồ bàn.',
            alert.orderId
          );
        }

        // Real-time QR & Remote Link self-order notifications + chime
        const pendingQrs = (nextSnap.qrOrders || []).filter((q) => q.status === 'pending');
        const pendingPublicOrders = (nextSnap.remoteOrders || []).filter((o) => o.status === 'pending');

        if (!firstSnapshotRef.current) {
          for (const q of pendingQrs) {
            if (!seenQrOrderIdsRef.current.has(q.id)) {
              const unitCount = q.items.reduce((s, it) => s + it.quantity, 0);
              pushToast(
                'order',
                `🔔 ${q.tableName} vừa quét QR gọi ${unitCount} món — Chờ duyệt`,
                `Ước tính ${q.estimatedTotal.toLocaleString('vi-VN')}đ · Bấm Duyệt ngay trên Sơ đồ bàn.`,
                q.id
              );
            }
          }
          for (const ro of pendingPublicOrders) {
            if (!seenQrOrderIdsRef.current.has(ro.id)) {
              const unitCount = (ro.items || []).reduce((s, it) => s + it.quantity, 0);
              if (ro.fulfillment === 'table') {
                pushToast(
                  'order',
                  `🔔 ${ro.tableName || 'Bàn khách'} vừa quét QR gọi ${unitCount} món — Chờ duyệt`,
                  `Ước tính ${ro.totalAmount.toLocaleString('vi-VN')}đ · Bấm Duyệt ngay trên Sơ đồ bàn.`,
                  ro.id
                );
              } else {
                pushToast(
                  'order',
                  `🛵 Đơn giao mới từ ${ro.customerName} - ${ro.totalAmount.toLocaleString('vi-VN')}đ`,
                  `${ro.fulfillment === 'pickup' ? 'Tự đến lấy tại quán' : 'Giao tận nơi'} · ${unitCount} món (${ro.orderCode})`,
                  ro.id
                );
              }
            }
          }
        }
        pendingQrs.forEach((q) => seenQrOrderIdsRef.current.add(q.id));
        pendingPublicOrders.forEach((ro) => seenQrOrderIdsRef.current.add(ro.id));

        firstSnapshotRef.current = false;
        setSnapshot(nextSnap);
      },
      (err) => {
        const info = describeSyncError(err.message);
        if (!shouldNotifySyncError(info.dedupeKey, info.isOptionalRulesMissing)) return;
        pushToast(info.severity, info.title, info.message);
      },
      session.role,
      session.uid
    );

    return unsub;
  }, [session, pushToast]);

  // Global System Announcements Subscription (authored live by Super Admin -> all users' Bell Center)
  useEffect(() => {
    if (!session) {
      setAnnouncements([]);
      firstAnnouncementsRef.current = true;
      seenAnnouncementIdsRef.current = new Set();
      return;
    }

    firstAnnouncementsRef.current = true;
    seenAnnouncementIdsRef.current = new Set();

    const unsub = dopiBackend.subscribeAnnouncements(
      (items) => {
        if (!firstAnnouncementsRef.current) {
          for (const ann of items) {
            if (ann.published && !seenAnnouncementIdsRef.current.has(ann.id)) {
              pushToast('info', `${ann.version} · ${ann.title}`, 'Đã cập nhật trong Trung tâm Thông báo.');
            }
          }
        }
        items.forEach((ann) => seenAnnouncementIdsRef.current.add(ann.id));
        firstAnnouncementsRef.current = false;
        setAnnouncements(items);
      },
      { includeDrafts: false },
      () => {}
    );
    return unsub;
  }, [session, pushToast]);

  const liveUpdateNotices = useMemo(() => mapAnnouncementsToNotices(announcements), [announcements]);

  const licenseState = useMemo(() => {
    if (!snapshot) return null;
    return computeStoreLicenseState(snapshot.store, licenseCheckTs);
  }, [snapshot, licenseCheckTs]);

  const isOwner = session?.role === 'owner' || session?.role === 'super_admin';
  const licenseLocked = Boolean(licenseState && !licenseState.isActive && !session?.isSuperAdmin);

  useEffect(() => {
    const storeId = snapshot?.store.id;
    if (!storeId || !isOwner || !allowedTabs.includes('settings')) {
      setTelegramConnected(null);
      setTelegramBannerDismissed(false);
      return;
    }
    const dismissed = isTelegramBannerDismissed(storeId);
    setTelegramBannerDismissed(dismissed);
    if (dismissed) {
      setTelegramConnected(null);
      return;
    }
    let active = true;
    fetchTelegramStatus(storeId)
      .then((res) => {
        if (active) setTelegramConnected(res.connected);
      })
      .catch(() => {
        if (active) setTelegramConnected(null);
      });
    return () => {
      active = false;
    };
  }, [snapshot?.store.id, isOwner, allowedTabs]);

  const handleFocusTelegramHandled = useCallback(() => {
    setFocusSettingsSection(null);
  }, []);

  const handleTelegramStatusChange = useCallback((connected: boolean) => {
    setTelegramConnected(connected);
  }, []);

  const unpaidDebtCount = useMemo(() => {
    if (!snapshot) return 0;
    return snapshot.debts.filter((d) => d.status === 'unpaid' && d.amount > (d.paidAmount || 0)).length;
  }, [snapshot]);

  const activeOnlineCount = useMemo(() => {
    if (!snapshot) return 0;
    const legacyCount = snapshot.orders.filter(
      (o) =>
        (o.orderType === 'online' || Boolean(o.delivery)) &&
        (o.delivery?.deliveryStatus === 'pending' || o.delivery?.deliveryStatus === 'shipping')
    ).length;
    const remoteCount = (snapshot.remoteOrders || []).filter(
      (r) =>
        r.fulfillment !== 'table' &&
        (r.status === 'pending' || r.status === 'preparing' || r.status === 'delivering')
    ).length;
    return legacyCount + remoteCount;
  }, [snapshot]);

  const handleCopyStoreCode = useCallback(async () => {
    const code = snapshot?.store.storeCode;
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      pushToast('success', `Đã sao chép ID Quán: ${code}`, 'Gửi mã này cho nhân viên để đăng nhập tab ORDER.');
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      pushToast('info', `ID Quán của bạn là ${code}`);
    }
  }, [snapshot?.store.storeCode, pushToast]);

  const handleMarkOrderRead = useCallback(
    (alertId: string) => {
      if (!session) return;
      const next = orderAlertsRef.current.map((a) => (a.id === alertId ? { ...a, read: true } : a));
      orderAlertsRef.current = next;
      writeStoredAlerts(session.storeId, next);
      setOrderAlerts(next);
    },
    [session]
  );

  const handleClearReadOrders = useCallback(() => {
    if (!session) return;
    const next = orderAlertsRef.current.filter((a) => !a.read);
    orderAlertsRef.current = next;
    writeStoredAlerts(session.storeId, next);
    setOrderAlerts(next);
  }, [session]);

  const handleMarkUpdateRead = useCallback((updateId: string) => {
    setReadUpdateIds((prev) => {
      const next = new Set(prev);
      next.add(updateId);
      writeStoredUpdateIds(next);
      return next;
    });
  }, []);

  const handleMarkAllNotificationsRead = useCallback(() => {
    if (session) {
      const nextAlerts = orderAlertsRef.current.map((a) => ({ ...a, read: true }));
      orderAlertsRef.current = nextAlerts;
      writeStoredAlerts(session.storeId, nextAlerts);
      setOrderAlerts(nextAlerts);
    }
    setReadUpdateIds((prev) => {
      const next = new Set(prev);
      liveUpdateNotices.forEach((u) => next.add(u.id));
      writeStoredUpdateIds(next);
      return next;
    });
  }, [session, liveUpdateNotices]);

  const handleOpenAdminAnnouncements = useCallback(() => {
    setAdminInitialSection('announcements');
    navigateTab('admin');
  }, [navigateTab]);

  const handleJumpToTableFromNotification = useCallback(
    (tableId: string, alertId: string) => {
      handleMarkOrderRead(alertId);
      setFocusTableId(tableId);
      navigateTab('pos');
    },
    [handleMarkOrderRead, navigateTab]
  );

  const handleLogout = useCallback(async () => {
    await dopiBackend.logout();
    setSession(null);
    setSnapshot(null);
    window.location.hash = '';
  }, []);

  if (booting) {
    return (
      <div className="min-h-screen bg-[#F6F8FB] p-4 sm:p-6 lg:p-8">
        <div className="max-w-4xl mx-auto space-y-5">
          <div className="fintech-card p-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-white border border-slate-200 flex items-center justify-center shrink-0 p-1">
                <img src={dopiIcon} alt="DOPI POS" className="w-full h-full object-contain" />
              </div>
              <div className="space-y-1.5">
                <p className="text-sm font-bold text-[#0F172A]">Đang khởi động DOPI POS...</p>
                <div className="h-2.5 w-36 rounded skeleton-shimmer" />
              </div>
            </div>
            <div className="h-7 w-24 rounded-full skeleton-shimmer" />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="fintech-card p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="h-4 w-16 rounded skeleton-shimmer" />
                  <div className="h-5 w-14 rounded-md skeleton-shimmer" />
                </div>
                <div className="h-6 w-24 rounded skeleton-shimmer" />
                <div className="h-9 w-full rounded-lg skeleton-shimmer" />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (!session) {
    return (
      <>
        <AuthScreen
          onAuthenticated={(s) => {
            setSession(s);
            if (dopiBackend.mode === 'firebase' && (s.role === 'owner' || s.role === 'super_admin') && !s.emailVerified) {
              pushToast(
                'info',
                'Vui lòng xác nhận Email',
                `Liên kết xác thực đã được gửi đến ${s.email}. Xác nhận email để khởi tạo quán.`
              );
            } else {
              pushToast('success', `Chào mừng ${s.name}`, 'Đã kết nối phiên làm việc thời gian thực.');
            }
          }}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  const requiresEmailVerification =
    dopiBackend.mode === 'firebase' &&
    (session.role === 'owner' || session.role === 'super_admin') &&
    (!session.emailVerified || !session.storeId);

  if (requiresEmailVerification) {
    return (
      <>
        <EmailVerificationGate
          session={session}
          onVerified={(verifiedSession) => {
            setSession(verifiedSession);
            pushToast('success', 'Xác thực Email thành công!', `Chào mừng ${verifiedSession.name} đến với DOPI POS.`);
          }}
          onLogout={handleLogout}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  if (!snapshot) {
    return (
      <div className="min-h-screen bg-[#F6F8FB] p-4 sm:p-6 lg:p-8">
        <div className="max-w-4xl mx-auto space-y-5">
          <div className="fintech-card p-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-white border border-slate-200 flex items-center justify-center shrink-0 p-1">
                <img src={dopiIcon} alt="DOPI POS" className="w-full h-full object-contain" />
              </div>
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-bold text-[#0F172A] truncate">Đang đồng bộ dữ liệu cửa hàng...</p>
                <p className="text-xs text-[#64748B] truncate">Kết nối Cloud Firestore thời gian thực</p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="min-h-[38px] px-3 rounded-lg border border-[#E5E9F0] text-xs font-semibold text-[#2563EB] hover:bg-blue-50 shrink-0 transition-colors"
            >
              Đăng nhập lại
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div key={i} className="fintech-card p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="h-4 w-20 rounded skeleton-shimmer" />
                  <div className="h-5 w-12 rounded-md skeleton-shimmer" />
                </div>
                <div className="h-3 w-28 rounded skeleton-shimmer" />
                <div className="h-9 w-full rounded-lg skeleton-shimmer" />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  const navItems = ALL_NAV_ITEMS.filter((n) => allowedTabs.includes(n.id));
  const currentNavMeta = navItems.find((n) => n.id === activeTab) || navItems[0];

  const hasMoreMobileTabs = navItems.length > 5;
  const mobilePrimaryTabs = hasMoreMobileTabs
    ? navItems.filter((n) => ['pos', 'online', 'customers', 'reports'].includes(n.id)).slice(0, 4)
    : navItems;
  const mobileExtraTabs = hasMoreMobileTabs
    ? navItems.filter((n) => !mobilePrimaryTabs.some((p) => p.id === n.id))
    : [];

  const roleDisplayName =
    session.role === 'super_admin'
      ? 'Super Admin'
      : session.role === 'owner'
        ? 'Chủ quán'
        : session.role === 'cashier'
          ? 'Thu ngân'
          : 'Nhân viên ORDER';

  return (
    <div className="min-h-screen max-w-[100vw] overflow-x-hidden bg-[#F6F8FB] text-[#0F172A] flex">
      {/* DESKTOP FIXED SIDEBAR (240px Fintech Minimal 2.0 Light Surface) */}
      <aside className="hidden lg:flex lg:flex-col lg:w-60 lg:fixed lg:inset-y-0 bg-white border-r border-[#E5E9F0] z-30">
        <div className="px-4 py-3.5 border-b border-[#E5E9F0] shrink-0 space-y-2.5">
          <div className="space-y-1.5 min-w-0">
            <img
              src={dopiLogo}
              alt="DOPI POS"
              className="h-9 w-auto max-w-[172px] object-contain object-left select-none"
            />
            <p className="text-[11px] font-medium text-slate-500 truncate">{snapshot.store.name}</p>
          </div>

          {isOwner && snapshot.store.storeCode && (
            <button
              type="button"
              onClick={handleCopyStoreCode}
              title="Bấm để sao chép ID Quán cho nhân viên"
              className="w-full px-3 py-2 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 flex items-center justify-between gap-2 transition-colors"
            >
              <div className="text-left min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">ID Quán</p>
                <p className="text-xs font-mono font-bold tracking-wider text-[#2563EB] truncate tabular-nums">
                  {snapshot.store.storeCode}
                </p>
              </div>
              {copiedCode ? (
                <Check className="w-3.5 h-3.5 text-[#059669] shrink-0" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
              )}
            </button>
          )}
        </div>

        <nav aria-label="Điều hướng chính" className="flex-1 px-2.5 py-3 space-y-0.5 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTab(item.id)}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-[#0F172A] text-white font-semibold shadow-[0_1px_2px_rgba(15,23,42,0.12)]'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-slate-400'}`}
                    aria-hidden="true"
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.id === 'online' && activeOnlineCount > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded text-[11px] font-mono font-bold tabular-nums ${
                      isActive ? 'bg-white/15 text-white' : 'bg-blue-50 text-[#2563EB]'
                    }`}
                  >
                    {activeOnlineCount}
                  </span>
                )}
                {item.id === 'debts' && unpaidDebtCount > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded text-[11px] font-mono font-bold tabular-nums ${
                      isActive ? 'bg-white/15 text-white' : 'bg-[#FFF1F2] text-[#E11D48]'
                    }`}
                  >
                    {unpaidDebtCount}
                  </span>
                )}
              </button>
            );
          })}

          <div className="pt-2 mt-2 border-t border-slate-100">
            <a
              href={DOPI_INCOME_APP_URL}
              target="_blank"
              rel="noopener noreferrer"
              title="Mở ứng dụng Tính lương DOPI Income"
              className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-[13px] font-medium text-slate-600 hover:bg-emerald-50 hover:text-[#059669] transition-colors whitespace-nowrap"
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Calculator className="w-4 h-4 shrink-0 text-[#059669]" aria-hidden="true" />
                <span className="truncate">Tính lương</span>
              </span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0 text-slate-400" aria-hidden="true" />
            </a>
          </div>
        </nav>

        <div className="p-3.5 border-t border-slate-200 space-y-2.5 shrink-0">
          <div className="min-w-0 px-0.5">
            <p className="text-xs font-semibold text-slate-900 truncate">{session.name}</p>
            <p className="text-[11px] text-slate-500 truncate">
              {roleDisplayName} · {session.email}
            </p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
            <span>Đăng xuất</span>
          </button>
        </div>
      </aside>

      {/* MAIN CONTENT SHELL */}
      <div className="flex-1 lg:pl-60 flex flex-col min-w-0 w-full max-w-full">
        {/* TOP HEADER: 2-line compact mobile header & crisp single-line desktop bar */}
        <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-slate-200">
          {/* Row 1 (Mobile + Desktop) */}
          <div className="h-12 sm:h-14 px-4 sm:px-6 flex items-center justify-between gap-3 min-w-0">
            <div className="min-w-0 flex-1 flex items-center gap-2">
              <img
                src={dopiIcon}
                alt="DOPI POS"
                className="lg:hidden w-6 h-6 sm:w-7 sm:h-7 rounded-md object-contain shrink-0 select-none"
              />
              <h1 className="text-[15px] sm:text-base font-bold text-slate-900 truncate tracking-tight">
                <span className="sm:hidden">{currentNavMeta?.shortLabel || 'DOPI POS'}</span>
                <span className="hidden sm:inline">{currentNavMeta?.label || 'DOPI POS'}</span>
              </h1>
              {isOwner && snapshot.store.storeCode && (
                <button
                  type="button"
                  onClick={handleCopyStoreCode}
                  title="Sao chép ID Quán"
                  className="hidden sm:inline-flex lg:hidden items-center gap-1.5 h-7 px-2 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-mono font-bold text-slate-800 transition-colors shrink-0"
                >
                  <span className="text-slate-400 font-sans font-medium text-[11px]">ID:</span>
                  <span className="text-[#2563EB] tabular-nums">{snapshot.store.storeCode}</span>
                  {copiedCode ? (
                    <Check className="w-3 h-3 text-[#059669]" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3 h-3 text-slate-400" aria-hidden="true" />
                  )}
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {/* Desktop Live License Status, Buy Key Zalo CTA & Key Input CTA */}
              {isOwner && (
                <div className="hidden sm:flex items-center gap-2 text-xs">
                  <DesktopLicensePill store={snapshot.store} />
                  <a
                    href={ZALO_BUY_KEY_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-9 px-3 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-[#2563EB] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                  >
                    <MessageCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Liên hệ mua Key</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => setUpgradeOpen(true)}
                    className="h-9 px-3.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                  >
                    <Crown className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                    <span>Nhập Key / Gia hạn</span>
                  </button>
                </div>
              )}

              {/* Mobile Row 1: Single Key Button + Bell + Logout (no duplicate Mua Key button) */}
              {isOwner && (
                <button
                  type="button"
                  onClick={() => setUpgradeOpen(true)}
                  aria-label="Nâng cấp Master Business"
                  className="flex sm:hidden h-8 px-2.5 rounded-lg bg-[#FFFBEB] border border-amber-200 text-[#D97706] text-xs font-semibold items-center gap-1 whitespace-nowrap shrink-0"
                >
                  <Crown className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Key</span>
                </button>
              )}

              {/* Staff 1-tap Check-in / Check-out timer pill */}
              <StaffAttendancePill
                session={session}
                timeLogs={snapshot.timeLogs || []}
                onNotify={(type, msg) => pushToast(type, msg)}
              />

              {/* Notification Bell positioned directly to the RIGHT of Key CTA (Desktop + Mobile) */}
              <NotificationBell
                orderAlerts={orderAlerts}
                readUpdateIds={readUpdateIds}
                updates={liveUpdateNotices}
                canManageAnnouncements={Boolean(session.isSuperAdmin)}
                onManageAnnouncements={handleOpenAdminAnnouncements}
                onMarkAllRead={handleMarkAllNotificationsRead}
                onMarkOrderRead={handleMarkOrderRead}
                onMarkUpdateRead={handleMarkUpdateRead}
                onClearReadOrders={handleClearReadOrders}
                onJumpToTable={handleJumpToTableFromNotification}
              />

              {/* Tablet & Mobile Logout */}
              <button
                type="button"
                onClick={handleLogout}
                aria-label="Đăng xuất"
                className="flex lg:hidden w-8 h-8 sm:w-9 sm:h-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 items-center justify-center text-slate-600 shrink-0"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Mobile Row 2: Slim dark Fintech status pill with isolated countdown + ID Quán copy */}
          {isOwner && (
            <MobileLicenseBanner
              store={snapshot.store}
              copiedCode={copiedCode}
              onCopyStoreCode={handleCopyStoreCode}
            />
          )}
        </header>

        {/* Smart Owner Reminder Banner when Telegram Notifications are not connected */}
        {isOwner &&
          allowedTabs.includes('settings') &&
          activeTab !== 'settings' &&
          telegramConnected === false &&
          !telegramBannerDismissed && (
            <div className="px-4 sm:px-6 lg:px-7 pt-3 max-w-[1440px] w-full mx-auto min-w-0">
              <div className="rounded-xl border border-blue-200/80 bg-[#EFF6FF] px-3.5 py-2.5 flex items-center justify-between gap-2.5 shadow-[0_1px_2px_rgba(37,99,235,0.06)]">
                <button
                  type="button"
                  onClick={() => {
                    setFocusSettingsSection('telegram');
                    navigateTab('settings');
                  }}
                  className="flex-1 min-w-0 flex items-center gap-2.5 text-left group cursor-pointer"
                >
                  <span className="w-7 h-7 rounded-lg bg-[#2563EB] text-white flex items-center justify-center shrink-0">
                    <Send className="w-3.5 h-3.5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-[#0F172A] group-hover:text-[#2563EB] transition-colors leading-snug">
                      Bật thông báo Telegram để không bỏ lỡ đơn giao hàng khi tắt màn hình
                    </p>
                    <p className="text-[11px] font-bold text-[#2563EB] mt-0.5">
                      Kết nối 1 chạm trong Cài đặt →
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  aria-label="Đóng nhắc nhở kết nối Telegram"
                  onClick={() => {
                    dismissTelegramBanner(snapshot.store.id);
                    setTelegramBannerDismissed(true);
                  }}
                  className="w-8 h-8 rounded-lg text-slate-500 hover:text-[#0F172A] hover:bg-blue-100/70 flex items-center justify-center shrink-0 transition-colors"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

        {/* VIEWPORT CONTENT (Uniform 16px px-4 mobile padding) */}
        <main className="flex-1 px-4 py-4 sm:p-6 lg:p-7 pb-24 lg:pb-8 max-w-[1440px] w-full mx-auto min-w-0">
          {activeTab === 'pos' && (
            <PosView
              snapshot={snapshot}
              session={session}
              licenseLocked={licenseLocked}
              onRequestUpgrade={() => setUpgradeOpen(true)}
              onNotify={pushToast}
              focusTableId={focusTableId}
              onFocusTableHandled={() => setFocusTableId(null)}
              activeOnlineCount={activeOnlineCount}
              onOpenOnlineTab={allowedTabs.includes('online') ? () => navigateTab('online') : undefined}
            />
          )}

          {activeTab === 'online' && allowedTabs.includes('online') && (
            <OnlineOrdersView
              snapshot={snapshot}
              session={session}
              licenseLocked={licenseLocked}
              onRequestUpgrade={() => setUpgradeOpen(true)}
              onNotify={pushToast}
            />
          )}

          {activeTab === 'customers' && allowedTabs.includes('customers') && (
            <CustomersView snapshot={snapshot} onNotify={pushToast} />
          )}

          {activeTab === 'debts' && allowedTabs.includes('debts') && (
            <DebtsView snapshot={snapshot} session={session} onNotify={pushToast} />
          )}

          {activeTab === 'cash' && allowedTabs.includes('cash') && (
            <CashShiftView snapshot={snapshot} session={session} onNotify={pushToast} />
          )}

          {activeTab === 'inventory' && allowedTabs.includes('inventory') && (
            <InventoryView snapshot={snapshot} session={session} onNotify={pushToast} />
          )}

          {activeTab === 'menu' && allowedTabs.includes('menu') && (
            <MenuManageView snapshot={snapshot} onNotify={pushToast} />
          )}

          {activeTab === 'staff' && allowedTabs.includes('staff') && (
            <StaffManageView snapshot={snapshot} session={session} onNotify={pushToast} />
          )}

          {activeTab === 'reports' && allowedTabs.includes('reports') && (
            <ReportsAuditView snapshot={snapshot} onNotify={pushToast} />
          )}

          {activeTab === 'settings' && allowedTabs.includes('settings') && (
            <SettingsView
              snapshot={snapshot}
              onNotify={pushToast}
              focusSection={focusSettingsSection}
              onFocusSectionHandled={handleFocusTelegramHandled}
              onTelegramStatusChange={handleTelegramStatusChange}
            />
          )}

          {activeTab === 'admin' && session.isSuperAdmin && (
            <AdminKeyView
              session={session}
              initialSection={adminInitialSection}
              onNotify={pushToast}
              onSessionRefresh={setSession}
            />
          )}
        </main>
      </div>

      {/* MOBILE BOTTOM NAVIGATION BAR (Frosted Glass + Safe Area + Top Indicator Line) */}
      <nav
        aria-label="Thanh điều hướng di động"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/92 backdrop-blur-md border-t border-[#E5E9F0] pb-safe"
      >
        <div className="h-[62px] flex items-stretch justify-around px-1">
          {mobilePrimaryTabs.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setMobileMoreOpen(false);
                  navigateTab(item.id);
                }}
                className={`relative flex-1 min-w-0 min-h-[42px] flex flex-col items-center justify-center gap-1 transition-all active:scale-[0.98] ${
                  isActive ? 'text-[#0F172A]' : 'text-slate-400 hover:text-slate-600'
                }`}
              >
                {isActive && (
                  <span
                    className="absolute top-0 inset-x-3 h-[2px] rounded-b-full bg-[#0F172A]"
                    aria-hidden="true"
                  />
                )}
                <span className="relative">
                  <Icon className="w-[20px] h-[20px]" strokeWidth={isActive ? 2.25 : 1.75} aria-hidden="true" />
                  {item.id === 'online' && activeOnlineCount > 0 && (
                    <span className="absolute -top-1 -right-2 min-w-[14px] h-[14px] px-1 rounded-full bg-[#2563EB] text-white text-[9px] font-mono font-bold flex items-center justify-center tabular-nums">
                      {activeOnlineCount > 9 ? '9+' : activeOnlineCount}
                    </span>
                  )}
                  {item.id === 'debts' && unpaidDebtCount > 0 && (
                    <span className="absolute -top-1 -right-2 min-w-[14px] h-[14px] px-1 rounded-full bg-[#E11D48] text-white text-[9px] font-mono font-bold flex items-center justify-center tabular-nums">
                      {unpaidDebtCount > 9 ? '9+' : unpaidDebtCount}
                    </span>
                  )}
                </span>
                <span
                  className={`text-[10px] leading-none whitespace-nowrap ${
                    isActive ? 'font-bold text-[#0F172A]' : 'font-medium text-slate-500'
                  }`}
                >
                  {item.shortLabel}
                </span>
              </button>
            );
          })}

          {!hasMoreMobileTabs && (
            <a
              href={DOPI_INCOME_APP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="relative flex-1 min-w-0 min-h-[42px] flex flex-col items-center justify-center gap-1 text-slate-500 hover:text-[#059669] transition-all active:scale-[0.98]"
            >
              <Calculator className="w-[20px] h-[20px]" strokeWidth={1.75} aria-hidden="true" />
              <span className="text-[10px] leading-none font-medium whitespace-nowrap">
                Tính lương
              </span>
            </a>
          )}

          {hasMoreMobileTabs && (
            <button
              type="button"
              onClick={() => setMobileMoreOpen((v) => !v)}
              className={`relative flex-1 min-w-0 min-h-[42px] flex flex-col items-center justify-center gap-1 transition-all active:scale-[0.98] ${
                mobileMoreOpen || mobileExtraTabs.some((t) => t.id === activeTab)
                  ? 'text-[#0F172A]'
                  : 'text-slate-400 hover:text-slate-600'
              }`}
            >
              {(mobileMoreOpen || mobileExtraTabs.some((t) => t.id === activeTab)) && (
                <span
                  className="absolute top-0 inset-x-3 h-[2px] rounded-b-full bg-[#0F172A]"
                  aria-hidden="true"
                />
              )}
              <LayoutGrid
                className="w-[20px] h-[20px]"
                strokeWidth={mobileMoreOpen || mobileExtraTabs.some((t) => t.id === activeTab) ? 2.25 : 1.75}
                aria-hidden="true"
              />
              <span
                className={`text-[10px] leading-none whitespace-nowrap ${
                  mobileMoreOpen || mobileExtraTabs.some((t) => t.id === activeTab)
                    ? 'font-bold text-[#0F172A]'
                    : 'font-medium text-slate-500'
                }`}
              >
                Thêm
              </span>
            </button>
          )}
        </div>
      </nav>

      {/* MOBILE MORE-MODULES BOTTOM SHEET */}
      {mobileMoreOpen && hasMoreMobileTabs && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Danh mục quản trị khác"
          className="lg:hidden fixed inset-0 z-40 bg-slate-900/45 backdrop-blur-xs flex items-end"
          onClick={() => setMobileMoreOpen(false)}
        >
          <div
            className="w-full bg-white rounded-t-2xl px-4 pt-3 pb-8 pb-safe space-y-4 shadow-[0_-8px_30px_rgba(15,23,42,0.12)] animate-sheet-up"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full bg-slate-300 mx-auto" aria-hidden="true" />
            <div className="flex items-center justify-between">
              <p className="text-sm font-bold text-slate-900">Phân hệ quản lý khác</p>
              <button
                type="button"
                onClick={() => setMobileMoreOpen(false)}
                aria-label="Đóng danh mục"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {mobileExtraTabs.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      navigateTab(item.id);
                      setMobileMoreOpen(false);
                    }}
                    className={`p-3.5 rounded-xl border text-left flex items-center gap-3 min-h-[52px] transition-colors ${
                      isActive
                        ? 'border-[#2563EB] bg-blue-50/60 text-[#2563EB]'
                        : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span className="text-xs font-semibold leading-snug">{item.label}</span>
                  </button>
                );
              })}
              <a
                href={DOPI_INCOME_APP_URL}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setMobileMoreOpen(false)}
                className="p-3.5 rounded-xl border border-emerald-200 bg-[#ECFDF5]/60 text-[#059669] hover:bg-[#ECFDF5] text-left flex items-center justify-between gap-2 min-h-[52px] transition-colors"
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Calculator className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="text-xs font-semibold leading-snug">Tính lương</span>
                </span>
                <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-80" aria-hidden="true" />
              </a>
            </div>
          </div>
        </div>
      )}

      {/* UPGRADE / LICENSE KEY MODAL */}
      <UpgradeModal
        open={upgradeOpen || licenseLocked}
        locked={licenseLocked}
        storeId={snapshot.store.id}
        storeName={snapshot.store.name}
        actor={session}
        onClose={() => setUpgradeOpen(false)}
        onSuccess={(planName) => {
          setUpgradeOpen(false);
          pushToast('success', `Kích hoạt thành công ${planName}`, 'Toàn bộ tính năng đã được mở khóa tức thì.');
        }}
        onAutoActivated={(planName) => {
          setUpgradeOpen(true);
          pushToast('success', `Kích hoạt tự động thành công ${planName}`, 'Toàn bộ tính năng Master Business đã được mở khóa.');
        }}
        onNotify={pushToast}
      />

      {/* FINTECH MINIMAL TOAST NOTIFICATIONS */}
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
