import {
  DEFAULT_CHANNEL_COMMISSIONS,
  DEFAULT_LOYALTY_CONFIG,
  MASTER_PLANS,
  SUPER_ADMIN_EMAIL,
  TRIAL_DURATION_MS,
} from '../config/firebaseConfig';
import type {
  AuditLog,
  AuthSession,
  CashShift,
  CashVoucher,
  CustomerDebt,
  CustomerProfile,
  DeliveryCarrier,
  DiningTable,
  Ingredient,
  LicenseKey,
  MenuItem,
  OnlineDeliveryStatus,
  Order,
  OrderItem,
  Promotion,
  PurchaseOrder,
  RecipeIngredient,
  SalesChannel,
  StaffMember,
  StaffRole,
  StockMovement,
  StoreProfile,
  StoreSnapshot,
  Supplier,
  SystemAnnouncement,
  TableStatus,
  UserRole,
} from '../types/pos';
import { stripVietnameseAccents } from '../data/recipeSuggestions';
import {
  computeIngredientUnitCost,
  computeItemUnitPrice,
  computeLoyaltyPointsEarned,
  computeOrderTotals,
  computePlatformFee,
  computePurchaseOrderTotals,
  computeShiftSummary,
  computeStockDeductions,
  extendLicenseExpiry,
  generateId,
  generateLicenseKeyCode,
  generateNextCode,
  generateOrderCode,
  generatePurchaseCode,
  generateStoreCode,
  hashStaffCredential,
  isItemCancelled,
  normalizeEmail,
  normalizePhone,
  normalizeStoreCode,
  resolveChannelCommissions,
  resolveLoyaltyConfig,
  resolveMenuItemPriceForChannel,
  resolveStoreToppings,
} from '../utils/posMath';
import type {
  AddOrderItemPayload,
  AdjustStockPayload,
  AdminOverviewData,
  CheckoutOrderPayload,
  CollectDebtPayload,
  CreateOnlineOrderPayload,
  CreatePurchaseOrderPayload,
  DopiBackend,
} from './backendTypes';

const DB_STORAGE_KEY = 'dopi_pos_local_db_v2';
const SESSION_STORAGE_KEY = 'dopi_pos_session_v2';
const CHANNEL_NAME = 'dopi_pos_realtime_sync_v2';

interface LocalOwnerAccount {
  uid: string;
  email: string;
  password: string;
  name: string;
  storeId: string;
}

interface LocalDatabase {
  accounts: Record<string, LocalOwnerAccount>;
  stores: Record<string, StoreSnapshot>;
  licenseKeys: Record<string, LicenseKey>;
  announcements: Record<string, SystemAnnouncement>;
}

function createEmptyDb(): LocalDatabase {
  return {
    accounts: {},
    stores: {},
    licenseKeys: {},
    announcements: {},
  };
}

function normalizeStaffRole(raw?: string): StaffRole {
  return raw === 'cashier' ? 'cashier' : 'order';
}

function normalizeSnapshot(snap: StoreSnapshot): StoreSnapshot {
  return {
    ...snap,
    store: {
      ...snap.store,
      storeCode: snap.store.storeCode || generateStoreCode(),
      channelCommissions: resolveChannelCommissions(snap.store.channelCommissions),
      loyaltyConfig: resolveLoyaltyConfig(snap.store.loyaltyConfig),
      toppings: resolveStoreToppings(snap.store.toppings),
    },
    promotions: snap.promotions || [],
    customers: snap.customers || [],
    debts: snap.debts || [],
    suppliers: snap.suppliers || [],
    purchaseOrders: snap.purchaseOrders || [],
    stockMovements: snap.stockMovements || [],
    orders: (snap.orders || []).map((o) => ({
      ...o,
      channel: o.channel || 'dine_in',
      platformFeePercent: o.platformFeePercent || 0,
      platformFeeAmount: o.platformFeeAmount || 0,
    })),
    orderItems: (snap.orderItems || []).map((it) => ({
      ...it,
      status: isItemCancelled(it) ? 'cancelled' : 'active',
    })),
    staff: (snap.staff || []).map((s) => ({
      ...s,
      role: normalizeStaffRole(s.role),
    })),
  };
}

function readDb(): LocalDatabase {
  try {
    const raw = localStorage.getItem(DB_STORAGE_KEY);
    if (!raw) return createEmptyDb();
    const parsed = JSON.parse(raw) as LocalDatabase;
    const normalizedStores: Record<string, StoreSnapshot> = {};
    for (const [k, v] of Object.entries(parsed.stores || {})) {
      normalizedStores[k] = normalizeSnapshot(v);
    }
    return {
      accounts: parsed.accounts || {},
      stores: normalizedStores,
      licenseKeys: parsed.licenseKeys || {},
      announcements: parsed.announcements || {},
    };
  } catch {
    return createEmptyDb();
  }
}

class LocalRealtimeBackend implements DopiBackend {
  readonly mode = 'local' as const;
  private channel: BroadcastChannel | null = null;
  private storeListeners = new Map<string, Set<(snap: StoreSnapshot) => void>>();
  private adminListeners = new Set<(data: AdminOverviewData) => void>();
  private announcementListeners = new Set<{
    includeDrafts: boolean;
    cb: (items: SystemAnnouncement[]) => void;
  }>();

  constructor() {
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      this.channel = new BroadcastChannel(CHANNEL_NAME);
      this.channel.onmessage = (ev) => {
        if (ev.data?.type === 'db_updated') {
          this.notifyAllLocal();
        }
      };
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', (ev) => {
        if (ev.key === DB_STORAGE_KEY) {
          this.notifyAllLocal();
        }
      });
    }
  }

  private writeDb(db: LocalDatabase): void {
    localStorage.setItem(DB_STORAGE_KEY, JSON.stringify(db));
    this.notifyAllLocal();
    this.channel?.postMessage({ type: 'db_updated', ts: Date.now() });
  }

  private notifyAllLocal(): void {
    const db = readDb();
    for (const [storeId, callbacks] of this.storeListeners.entries()) {
      const snap = db.stores[storeId];
      if (snap) {
        callbacks.forEach((cb) => cb(structuredClone(snap)));
      }
    }
    if (this.adminListeners.size > 0) {
      const adminData = this.buildAdminData(db);
      this.adminListeners.forEach((cb) => cb(adminData));
    }
    if (this.announcementListeners.size > 0) {
      const all = this.sortedAnnouncements(db);
      const publishedOnly = all.filter((a) => a.published);
      this.announcementListeners.forEach((entry) => {
        entry.cb(structuredClone(entry.includeDrafts ? all : publishedOnly));
      });
    }
  }

  private sortedAnnouncements(db: LocalDatabase): SystemAnnouncement[] {
    return Object.values(db.announcements || {}).sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
      return b.createdAt - a.createdAt;
    });
  }

  private buildAdminData(db: LocalDatabase): AdminOverviewData {
    const keys = Object.values(db.licenseKeys).sort((a, b) => b.createdAt - a.createdAt);
    const stores = Object.values(db.stores)
      .map((s) => s.store)
      .sort((a, b) => b.createdAt - a.createdAt);
    return { keys, stores };
  }

  private saveSession(session: AuthSession | null): void {
    if (!session) {
      localStorage.removeItem(SESSION_STORAGE_KEY);
    } else {
      localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
    }
  }

  private allocateUniqueStoreCode(db: LocalDatabase): string {
    const used = new Set(Object.values(db.stores).map((s) => s.store.storeCode));
    for (let i = 0; i < 20; i++) {
      const candidate = generateStoreCode();
      if (!used.has(candidate)) return candidate;
    }
    return `DOPI-${Date.now().toString(36).slice(-4).toUpperCase()}`;
  }

  async restoreSession(): Promise<AuthSession | null> {
    try {
      const raw = localStorage.getItem(SESSION_STORAGE_KEY);
      if (!raw) return null;
      const session = JSON.parse(raw) as AuthSession;
      const db = readDb();
      const storeSnap = db.stores[session.storeId];
      if (!storeSnap) return null;
      if (session.role === 'order' || session.role === 'cashier') {
        const effectiveEnd = Math.max(storeSnap.store.trialEndsAt, storeSnap.store.licenseEndsAt || 0);
        if (effectiveEnd <= Date.now()) {
          this.saveSession(null);
          return null;
        }
        const staffMember = storeSnap.staff.find(
          (s) =>
            normalizeEmail(s.email) === normalizeEmail(session.email) &&
            normalizePhone(s.phone) === normalizePhone(session.phone || '') &&
            s.active
        );
        if (!staffMember) {
          this.saveSession(null);
          return null;
        }
      }
      return { ...session, storeCode: storeSnap.store.storeCode };
    } catch {
      return null;
    }
  }

  async registerOwner(params: { email: string; password: string; storeName: string; ownerName: string }): Promise<AuthSession> {
    const email = normalizeEmail(params.email);
    if (!email || !email.includes('@')) throw new Error('Vui lòng nhập địa chỉ email hợp lệ.');
    if (params.password.length < 6) throw new Error('Mật khẩu cần ít nhất 6 ký tự.');
    if (!params.storeName.trim()) throw new Error('Vui lòng nhập tên quán / cửa hàng.');

    const db = readDb();
    if (db.accounts[email]) {
      throw new Error('Email này đã được đăng ký. Vui lòng chuyển sang Đăng nhập.');
    }

    const now = Date.now();
    const uid = generateId('usr');
    const storeId = generateId('store');
    const storeCode = this.allocateUniqueStoreCode(db);
    const isSuperAdmin = email === normalizeEmail(SUPER_ADMIN_EMAIL);

    const store: StoreProfile = {
      id: storeId,
      storeCode,
      name: params.storeName.trim(),
      ownerUid: uid,
      ownerEmail: email,
      address: 'Số 28 Nguyễn Huệ, Quận 1, TP. Hồ Chí Minh',
      phone: '0909 888 666',
      receiptFooter: 'Cảm ơn quý khách! Hẹn gặp lại tại quán.',
      bank: {
        bankBin: '970422',
        bankShortName: 'MB',
        accountNo: '',
        accountName: params.storeName.trim().toUpperCase(),
      },
      channelCommissions: { ...DEFAULT_CHANNEL_COMMISSIONS },
      loyaltyConfig: { ...DEFAULT_LOYALTY_CONFIG },
      createdAt: now,
      trialEndsAt: now + TRIAL_DURATION_MS,
      licenseEndsAt: null,
      planLabel: 'Dùng thử 24h · Master Business',
    };

    db.accounts[email] = {
      uid,
      email,
      password: params.password,
      name: params.ownerName.trim() || email.split('@')[0],
      storeId,
    };

    db.stores[storeId] = {
      store,
      tables: [],
      menuItems: [],
      promotions: [],
      customers: [],
      debts: [],
      orders: [],
      orderItems: [],
      ingredients: [],
      suppliers: [],
      purchaseOrders: [],
      stockMovements: [],
      staff: [],
      shifts: [],
      auditLogs: [],
    };

    this.writeDb(db);

    const session: AuthSession = {
      uid,
      email,
      name: db.accounts[email].name,
      role: isSuperAdmin ? 'super_admin' : 'owner',
      storeId,
      storeCode,
      isSuperAdmin,
      emailVerified: true,
    };
    this.saveSession(session);
    return session;
  }

  async loginOwner(params: { email: string; password: string }): Promise<AuthSession> {
    const email = normalizeEmail(params.email);
    if (!email || !params.password) {
      throw new Error('Vui lòng nhập đầy đủ Email và Mật khẩu.');
    }
    const db = readDb();
    const account = db.accounts[email];
    if (!account) {
      throw new Error('Không tìm thấy tài khoản này. Nếu bạn là người mới, hãy chọn tab Đăng ký quán mới.');
    }
    if (account.password !== params.password) {
      throw new Error('Mật khẩu không chính xác. Vui lòng thử lại.');
    }
    const storeCode = db.stores[account.storeId]?.store.storeCode;
    const isSuperAdmin = email === normalizeEmail(SUPER_ADMIN_EMAIL);
    const session: AuthSession = {
      uid: account.uid,
      email,
      name: account.name,
      role: isSuperAdmin ? 'super_admin' : 'owner',
      storeId: account.storeId,
      storeCode,
      isSuperAdmin,
      emailVerified: true,
    };
    this.saveSession(session);
    return session;
  }

  async loginWithGoogle(): Promise<AuthSession> {
    const email = normalizeEmail(SUPER_ADMIN_EMAIL);
    const db = readDb();
    const existing = db.accounts[email];
    if (existing && db.stores[existing.storeId]) {
      const storeCode = db.stores[existing.storeId].store.storeCode;
      const session: AuthSession = {
        uid: existing.uid,
        email,
        name: existing.name,
        role: 'super_admin',
        storeId: existing.storeId,
        storeCode,
        isSuperAdmin: true,
        emailVerified: true,
      };
      this.saveSession(session);
      return session;
    }
    return this.registerOwner({
      email: SUPER_ADMIN_EMAIL,
      password: 'google_oauth_local',
      storeName: 'DOPI Coffee & Tea',
      ownerName: 'Quản trị DOPI',
    });
  }

  async loginStaff(params: { storeCode: string; email: string; phone: string }): Promise<AuthSession> {
    const storeCode = normalizeStoreCode(params.storeCode);
    const email = normalizeEmail(params.email);
    const phone = normalizePhone(params.phone);

    if (!storeCode) {
      throw new Error('Vui lòng nhập ID Quán (VD: DOPI-4829).');
    }
    if (!email || !phone) {
      throw new Error('Vui lòng nhập đầy đủ ID Quán, Email và Số điện thoại nhân viên.');
    }

    const db = readDb();
    const entry = Object.entries(db.stores).find(([, snap]) => snap.store.storeCode === storeCode);
    if (!entry) {
      throw new Error('ID Quán không tồn tại, vui lòng kiểm tra lại.');
    }

    const [storeId, snap] = entry;
    const effectiveEnd = Math.max(snap.store.trialEndsAt, snap.store.licenseEndsAt || 0);
    if (effectiveEnd <= Date.now()) {
      throw new Error('Quán đã hết hạn gói dịch vụ, vui lòng liên hệ chủ quán gia hạn.');
    }

    const matched = snap.staff.find(
      (m) => normalizeEmail(m.email) === email && normalizePhone(m.phone) === phone
    );
    if (!matched) {
      throw new Error('Email hoặc Số điện thoại không khớp với nhân viên thuộc quán này.');
    }
    if (!matched.active) {
      throw new Error('Tài khoản nhân viên này đang bị tạm khóa quyền truy cập bởi Chủ quán.');
    }

    const session: AuthSession = {
      uid: matched.id,
      email: matched.email,
      name: matched.name,
      phone: matched.phone,
      role: normalizeStaffRole(matched.role),
      storeId,
      storeCode,
      staffCredentialHash: hashStaffCredential(matched.email, matched.phone, storeId),
      isSuperAdmin: false,
    };
    this.saveSession(session);
    return session;
  }

  watchStaffAccess(session: AuthSession, onRevoked: (reason: string) => void): () => void {
    if (session.role === 'owner' || session.role === 'super_admin') {
      return () => {};
    }
    return this.subscribeStore(session.storeId, (snap) => {
      const effectiveEnd = Math.max(snap.store.trialEndsAt, snap.store.licenseEndsAt || 0);
      if (effectiveEnd <= Date.now()) {
        this.saveSession(null);
        onRevoked('Quán đã hết hạn gói dịch vụ, vui lòng liên hệ chủ quán gia hạn.');
        return;
      }
      const member = snap.staff.find((s) => s.id === session.uid);
      if (!member) {
        this.saveSession(null);
        onRevoked('Tài khoản nhân viên đã bị Chủ quán xóa khỏi hệ thống.');
      } else if (!member.active) {
        this.saveSession(null);
        onRevoked('Tài khoản nhân viên vừa bị Chủ quán tạm khóa.');
      }
    });
  }

  async sendVerificationEmail(): Promise<void> {}

  async refreshAuthSession(): Promise<AuthSession | null> {
    return this.restoreSession();
  }

  async logout(): Promise<void> {
    this.saveSession(null);
  }

  subscribeStore(
    storeId: string,
    onData: (snapshot: StoreSnapshot) => void,
    _onError?: (err: Error) => void,
    _role?: UserRole
  ): () => void {
    let set = this.storeListeners.get(storeId);
    if (!set) {
      set = new Set();
      this.storeListeners.set(storeId, set);
    }
    set.add(onData);

    const db = readDb();
    if (db.stores[storeId]) {
      onData(structuredClone(db.stores[storeId]));
    }

    return () => {
      set?.delete(onData);
    };
  }

  async updateStoreProfile(
    storeId: string,
    patch: Partial<
      Pick<
        StoreProfile,
        | 'name'
        | 'address'
        | 'phone'
        | 'receiptFooter'
        | 'wifiName'
        | 'wifiPassword'
        | 'logoBase64'
        | 'quickReplies'
        | 'bank'
        | 'channelCommissions'
        | 'loyaltyConfig'
        | 'toppings'
      >
    >
  ): Promise<void> {
    const db = readDb();
    const snap = db.stores[storeId];
    if (!snap) return;
    snap.store = {
      ...snap.store,
      ...patch,
      ...(patch.toppings !== undefined ? { toppings: resolveStoreToppings(patch.toppings) } : {}),
      ...(patch.loyaltyConfig !== undefined ? { loyaltyConfig: resolveLoyaltyConfig(patch.loyaltyConfig) } : {}),
    };
    this.writeDb(db);
  }

  async saveTable(storeId: string, table: Omit<DiningTable, 'status' | 'activeOrderId' | 'openedAt'> & Partial<DiningTable>): Promise<void> {
    const db = readDb();
    const snap = db.stores[storeId];
    if (!snap) return;
    const idx = snap.tables.findIndex((t) => t.id === table.id);
    if (idx >= 0) {
      snap.tables[idx] = { ...snap.tables[idx], ...table };
    } else {
      snap.tables.push({
        id: table.id || generateId('tbl'),
        name: table.name,
        zone: table.zone,
        seats: table.seats,
        status: 'available',
        activeOrderId: null,
        openedAt: null,
      });
    }
    this.writeDb(db);
  }

  async deleteTable(storeId: string, tableId: string): Promise<void> {
    const db = readDb();
    const snap = db.stores[storeId];
    if (!snap) return;
    const target = snap.tables.find((t) => t.id === tableId);
    if (target?.activeOrderId) {
      throw new Error('Không thể xóa bàn đang có khách phục vụ.');
    }
    snap.tables = snap.tables.filter((t) => t.id !== tableId);
    this.writeDb(db);
  }

  private recomputeOrderInPlace(snap: StoreSnapshot, orderId: string): Order | undefined {
    const order = snap.orders.find((o) => o.id === orderId);
    if (!order) return undefined;
    const items = snap.orderItems.filter((it) => it.orderId === orderId);
    const totals = computeOrderTotals({
      items,
      discountType: order.discountType,
      discountValue: order.discountValue,
      vatPercent: order.vatPercent,
      pointsDiscount: order.pointsDiscount || 0,
      platformFeePercent: order.platformFeePercent || 0,
    });
    order.subtotal = totals.subtotal;
    order.discountAmount = totals.discountAmount;
    order.vatAmount = totals.vatAmount;
    order.totalAmount = totals.totalAmount;
    order.platformFeeAmount = totals.platformFeeAmount;
    order.totalCogs = totals.totalCogs;
    return order;
  }

  async addOrderItem(storeId: string, payload: AddOrderItemPayload): Promise<{ order: Order; item: OrderItem }> {
    const db = readDb();
    const snap = db.stores[storeId];
    if (!snap) throw new Error('Không tìm thấy cửa hàng.');

    const table = snap.tables.find((t) => t.id === payload.tableId);
    if (!table) throw new Error('Không tìm thấy bàn.');

    const now = Date.now();
    let order = table.activeOrderId ? snap.orders.find((o) => o.id === table.activeOrderId) : undefined;

    if (!order) {
      const defaultChannel: SalesChannel =
        payload.channel || (table.zone === 'Mang về' ? 'takeaway' : 'dine_in');
      order = {
        id: generateId('ord'),
        orderCode: generateOrderCode(),
        tableId: table.id,
        tableName: table.name,
        channel: defaultChannel,
        platformFeePercent: 0,
        platformFeeAmount: 0,
        status: 'open',
        subtotal: 0,
        discountType: 'percent',
        discountValue: 0,
        discountAmount: 0,
        vatPercent: 0,
        vatAmount: 0,
        totalAmount: 0,
        totalCogs: 0,
        paymentMethod: null,
        cashPaid: 0,
        transferPaid: 0,
        changeGiven: 0,
        createdByName: payload.actor.name,
        createdAt: now,
        paidAt: null,
      };
      snap.orders.unshift(order);
      table.activeOrderId = order.id;
      table.status = 'serving';
      table.openedAt = now;
    }

    const item: OrderItem = {
      id: generateId('item'),
      orderId: order.id,
      tableId: table.id,
      tableName: table.name,
      menuItemId: payload.menuItem.id,
      menuItemName: payload.menuItem.name,
      unit: payload.menuItem.unit || (payload.menuItem.isDrink ? 'Ly' : 'Phần'),
      quantity: payload.quantity,
      basePrice: payload.menuItem.price,
      originalPrice:
        payload.menuItem.originalPrice && payload.menuItem.originalPrice > payload.menuItem.price
          ? payload.menuItem.originalPrice
          : undefined,
      unitPrice: payload.unitPrice,
      unitCogs: payload.unitCogs,
      size: payload.size,
      sugar: payload.sugar,
      ice: payload.ice,
      toppings: payload.toppings,
      note: payload.note.trim(),
      status: 'active',
      orderedByName: payload.actor.name,
      orderedByRole: payload.actor.role,
      orderedAt: now,
      updatedAt: now,
    };

    snap.orderItems.push(item);
    this.recomputeOrderInPlace(snap, order.id);
    this.writeDb(db);
    return { order: structuredClone(order), item: structuredClone(item) };
  }

  async updateOrderItemQuantity(storeId: string, orderItemId: string, newQuantity: number): Promise<void> {
    const db = readDb();
    const snap = db.stores[storeId];
    if (!snap) return;
    const item = snap.orderItems.find((i) => i.id === orderItemId);
    if (!item || isItemCancelled(item)) return;
    item.quantity = Math.max(1, Math.round(newQuantity));
    item.updatedAt = Date.now();
    this.recomputeOrderInPlace(snap, item.orderId);
    this.writeDb(db);
  }

  async cancelOrderItem(
    storeId: string,
    orderItemId: string,
    actor: AuthSession,
    reason?: string
  ): Promise<void> {
    const db = readDb();
    const snap = db.stores[storeId];
    if (!snap) return;

    const item = snap.orderItems.find((i) => i.id === orderItemId);
    if (!item || isItemCancelled(item)) return;

    item.status = 'cancelled';
    item.kdsStatus = 'cancelled';
    item.updatedAt = Date.now();
    this.recomputeOrderInPlace(snap, item.orderId);

    snap.auditLogs.unshift({
      id: generateId('log'),
      action: 'cancel_item',
      actorName: actor.name,
      actorRole: actor.role,
      details: `Hủy ${item.quantity}x ${item.menuItemName} tại ${item.tableName}${reason ? ` — Lý do: ${reason}` : ''}`,
      amountImpact: -(item.unitPrice * item.quantity),
      createdAt: Date.now(),
    });

    this.writeDb(db);
  }

  async updateOrderChannel(
    storeId: string,
    orderId: string,
    channel: SalesChannel,
    platformFeePercent: number
  ): Promise<void> {
    const db = readDb();
    const snap = db.stores[storeId];
    if (!snap) return;
    const order = snap.orders.find((o) => o.id === orderId);
    if (!order) return;

    const menuMap = new Map(snap.menuItems.map((m) => [m.id, m]));
    const now = Date.now();
    for (const it of snap.orderItems) {
      if (it.orderId !== orderId || isItemCancelled(it)) continue;
      const menuItem = menuMap.get(it.menuItemId);
      if (menuItem) {
        const nextBase = resolveMenuItemPriceForChannel(menuItem, channel);
        const nextUnit = computeItemUnitPrice(nextBase, it.size, menuItem.isDrink, it.toppings || []);
        it.basePrice = nextBase;
        it.unitPrice = nextUnit;
        it.updatedAt = now;
      }
    }

    order.channel = channel;
    order.platformFeePercent = platformFeePercent;
    this.recomputeOrderInPlace(snap, orderId);
    this.writeDb(db);
  }

  async setTableWaitingPayment(storeId: string, tableId: string, orderId: string, status: TableStatus): Promise<void> {
    const db = readDb();
    const snap = db.stores[storeId];
    if (!snap) return;
    const table = snap.tables.find((t) => t.id === tableId);
    const order = snap.orders.find((o) => o.id === orderId);
    if (table) table.status = status;
    if (order && status === 'waiting_payment') order.status = 'waiting_payment';
    if (order && status === 'serving') order.status = 'open';
    this.writeDb(db);
  }

  async transferTable(storeId: string, fromTableId: string, toTableId: string, actor: AuthSession): Promise<void> {
    const db = readDb();
    const snap = db.stores[storeId];
    if (!snap) return;

    const from = snap.tables.find((t) => t.id === fromTableId);
    const to = snap.tables.find((t) => t.id === toTableId);
    if (!from || !to || !from.activeOrderId) throw new Error('Không thể chuyển bàn.');
    if (to.activeOrderId) throw new Error('Bàn đích đang có khách. Vui lòng dùng tính năng Gộp bàn.');

    const orderId = from.activeOrderId;
    const order = snap.orders.find((o) => o.id === orderId);
    if (order) {
      order.tableId = to.id;
      order.tableName = to.name;
    }

    snap.orderItems.forEach((it) => {
      if (it.orderId === orderId) {
        it.tableId = to.id;
        it.tableName = to.name;
      }
    });

    to.activeOrderId = orderId;
    to.status = from.status;
    to.openedAt = from.openedAt;

    from.activeOrderId = null;
    from.status = 'available';
    from.openedAt = null;

    snap.auditLogs.unshift({
      id: generateId('log'),
      action: 'table_transfer',
      actorName: actor.name,
      actorRole: actor.role,
      details: `Chuyển đơn ${order?.orderCode || ''} từ ${from.name} sang ${to.name}`,
      amountImpact: 0,
      createdAt: Date.now(),
    });

    this.writeDb(db);
  }

  async mergeTables(storeId: string, sourceTableId: string, targetTableId: string, actor: AuthSession): Promise<void> {
    const db = readDb();
    const snap = db.stores[storeId];
    if (!snap) return;

    const source = snap.tables.find((t) => t.id === sourceTableId);
    const target = snap.tables.find((t) => t.id === targetTableId);
    if (!source || !target || !source.activeOrderId || !target.activeOrderId) {
      throw new Error('Cả 2 bàn đều cần có đơn đang phục vụ để gộp bàn.');
    }

    const sourceOrderId = source.activeOrderId;
    const targetOrderId = target.activeOrderId;

    snap.orderItems.forEach((it) => {
      if (it.orderId === sourceOrderId) {
        it.orderId = targetOrderId;
        it.tableId = target.id;
        it.tableName = target.name;
      }
    });

    const sourceOrder = snap.orders.find((o) => o.id === sourceOrderId);
    if (sourceOrder) {
      sourceOrder.status = 'cancelled';
    }

    source.activeOrderId = null;
    source.status = 'available';
    source.openedAt = null;

    this.recomputeOrderInPlace(snap, targetOrderId);

    snap.auditLogs.unshift({
      id: generateId('log'),
      action: 'table_merge',
      actorName: actor.name,
      actorRole: actor.role,
      details: `Gộp toàn bộ món từ ${source.name} vào ${target.name}`,
      amountImpact: 0,
      createdAt: Date.now(),
    });

    this.writeDb(db);
  }

  async checkoutOrder(storeId: string, payload: CheckoutOrderPayload): Promise<Order> {
    const db = readDb();
    const snap = db.stores[storeId];
    if (!snap) throw new Error('Không tìm thấy cửa hàng.');

    const order = snap.orders.find((o) => o.id === payload.orderId);
    if (!order) throw new Error('Không tìm thấy đơn hàng.');

    const items = snap.orderItems.filter((it) => it.orderId === order.id);
    const loyaltyCfg = resolveLoyaltyConfig(snap.store.loyaltyConfig);
    const totals = computeOrderTotals({
      items,
      discountType: payload.discountType,
      discountValue: payload.discountValue,
      vatPercent: payload.vatPercent,
      pointsDiscount: payload.pointsDiscount || 0,
      platformFeePercent: payload.platformFeePercent,
    });

    const now = Date.now();
    const normCustPhone = normalizePhone(payload.customerPhone || '');
    const pointsEarned = normCustPhone ? computeLoyaltyPointsEarned(totals.totalAmount, loyaltyCfg) : 0;
    const pointsRedeemed = Math.max(0, Math.round(payload.pointsRedeemed || 0));

    let debtId: string | undefined;
    if (payload.paymentMethod === 'debt') {
      if (!payload.customerName?.trim() || !normCustPhone) {
        throw new Error('Vui lòng nhập Tên khách hàng và Số điện thoại để ghi nợ.');
      }
      debtId = generateId('debt');
      const debtRecord: CustomerDebt = {
        id: debtId,
        orderId: order.id,
        orderCode: order.orderCode,
        tableName: order.tableName,
        customerName: payload.customerName.trim(),
        customerPhone: normCustPhone,
        note: (payload.debtNote || '').trim(),
        amount: totals.totalAmount,
        paidAmount: 0,
        status: 'unpaid',
        payments: [],
        createdByName: payload.actor.name,
        createdAt: now,
        settledAt: null,
      };
      snap.debts.unshift(debtRecord);
      snap.auditLogs.unshift({
        id: generateId('log'),
        action: 'debt_created',
        actorName: payload.actor.name,
        actorRole: payload.actor.role,
        details: `Ghi nợ ${totals.totalAmount.toLocaleString('vi-VN')}đ cho ${debtRecord.customerName} (${normCustPhone}) — Đơn ${order.orderCode}`,
        amountImpact: -totals.totalAmount,
        createdAt: now,
      });
    }

    order.channel = payload.channel;
    order.platformFeePercent = payload.platformFeePercent;
    order.platformFeeAmount = totals.platformFeeAmount;
    order.discountType = payload.discountType;
    order.discountValue = payload.discountValue;
    order.discountAmount = totals.discountAmount;
    order.promotionCode = payload.promotionCode;
    order.promotionName = payload.promotionName;
    order.pointsRedeemed = pointsRedeemed || undefined;
    order.pointsDiscount = totals.pointsDiscount || undefined;
    order.pointsEarned = pointsEarned || undefined;
    order.loyaltyRewardId = payload.loyaltyRewardId || undefined;
    order.loyaltyRewardName = payload.loyaltyRewardName || undefined;
    order.customerId = payload.customerId || normCustPhone || undefined;
    order.customerPhone = normCustPhone || undefined;
    order.customerName = payload.customerName?.trim() || undefined;
    order.orderNote = payload.orderNote?.trim() || undefined;
    order.orderType = order.orderType || 'pos';
    order.debtId = debtId;
    order.vatPercent = payload.vatPercent;
    order.vatAmount = totals.vatAmount;
    order.subtotal = totals.subtotal;
    order.totalAmount = totals.totalAmount;
    order.totalCogs = totals.totalCogs;
    order.paymentMethod = payload.paymentMethod;
    order.cashPaid = payload.paymentMethod === 'debt' ? 0 : payload.cashPaid;
    order.transferPaid = payload.paymentMethod === 'debt' ? 0 : payload.transferPaid;
    order.changeGiven = payload.paymentMethod === 'debt' ? 0 : payload.changeGiven;
    order.status = 'paid';
    order.paidByName = payload.actor.name;
    order.paidAt = now;

    if (normCustPhone) {
      const idx = snap.customers.findIndex((c) => c.id === normCustPhone);
      if (idx >= 0) {
        const c = snap.customers[idx];
        c.name = payload.customerName?.trim() || c.name;
        c.points = Math.max(0, c.points - pointsRedeemed + pointsEarned);
        c.totalSpent += totals.totalAmount;
        c.visitCount += 1;
        c.lastVisitAt = now;
      } else {
        snap.customers.unshift({
          id: normCustPhone,
          code: generateNextCode('KH', snap.customers.map((c) => c.code), 3),
          phone: normCustPhone,
          name: payload.customerName?.trim() || `Khách ${normCustPhone.slice(-4)}`,
          group: 'regular',
          points: pointsEarned,
          totalSpent: totals.totalAmount,
          visitCount: 1,
          lastVisitAt: now,
          createdAt: now,
        });
      }
    }

    const table = snap.tables.find((t) => t.id === payload.tableId);
    if (table && table.activeOrderId === order.id) {
      table.status = 'available';
      table.activeOrderId = null;
      table.openedAt = null;
    }

    const storeToppings = resolveStoreToppings(snap.store.toppings);
    const deductions = computeStockDeductions(items, snap.menuItems, storeToppings);
    for (const ing of snap.ingredients) {
      const used = deductions[ing.id];
      if (used && used > 0) {
        const prev = ing.currentStock;
        const nextStock = Math.max(0, Math.round((prev - used) * 100) / 100);
        ing.currentStock = nextStock;
        snap.stockMovements.unshift({
          id: generateId('mov'),
          ingredientId: ing.id,
          ingredientName: ing.name,
          baseUnit: ing.baseUnit,
          type: 'sale',
          deltaBaseQty: -Math.round(used * 100) / 100,
          previousStock: prev,
          newStock: nextStock,
          unitCostAtTime: Math.round(computeIngredientUnitCost(ing) * 100) / 100,
          referenceCode: order.orderCode,
          note: `Xuất bán ${order.tableName}`,
          actorName: payload.actor.name,
          createdAt: now,
        });
      }
    }

    const openShift = snap.shifts.find((s) => s.status === 'open');
    if (openShift && payload.paymentMethod !== 'debt') {
      const netCash = Math.max(0, payload.cashPaid - payload.changeGiven);
      openShift.cashSales += netCash;
      openShift.transferSales += payload.transferPaid;
    }

    const discountPct = totals.subtotal > 0 ? (totals.discountAmount / totals.subtotal) * 100 : 0;
    if (discountPct >= 20 || totals.discountAmount >= 50000) {
      snap.auditLogs.unshift({
        id: generateId('log'),
        action: 'high_discount',
        actorName: payload.actor.name,
        actorRole: payload.actor.role,
        details: `Áp giảm giá cao (${Math.round(discountPct)}% / ${totals.discountAmount.toLocaleString('vi-VN')}đ) cho hóa đơn ${order.orderCode} tại ${order.tableName}`,
        amountImpact: -totals.discountAmount,
        createdAt: now,
      });
    }

    this.writeDb(db);
    return structuredClone(order);
  }

  async deleteOrder(storeId: string, orderId: string, tableId: string, actor: AuthSession, reason: string): Promise<void> {
    const db = readDb();
    const snap = db.stores[storeId];
    if (!snap) return;

    const order = snap.orders.find((o) => o.id === orderId);
    const table = snap.tables.find((t) => t.id === tableId);
    const impact = order?.totalAmount || 0;

    if (order) {
      order.status = 'cancelled';
    }
    snap.orderItems.forEach((it) => {
      if (it.orderId === orderId) {
        it.status = 'cancelled';
        it.kdsStatus = 'cancelled';
      }
    });

    if (table && table.activeOrderId === orderId) {
      table.activeOrderId = null;
      table.status = 'available';
      table.openedAt = null;
    }

    snap.auditLogs.unshift({
      id: generateId('log'),
      action: 'delete_order',
      actorName: actor.name,
      actorRole: actor.role,
      details: `Hủy toàn bộ hóa đơn ${order?.orderCode || ''} tại ${table?.name || ''}${reason ? ` — Lý do: ${reason}` : ''}`,
      amountImpact: -impact,
      createdAt: Date.now(),
    });

    this.writeDb(db);
  }

  async createOnlineOrder(
    storeId: string,
    payload: CreateOnlineOrderPayload
  ): Promise<{ order: Order; items: OrderItem[] }> {
    const db = readDb();
    const snap = db.stores[storeId];
    if (!snap) throw new Error('Không tìm thấy cửa hàng.');
    if (payload.items.length === 0) throw new Error('Đơn hàng Online cần có ít nhất 1 sản phẩm.');

    const now = Date.now();
    const orderId = generateId('ord');
    const orderCode = generateOrderCode();
    const normPhone = normalizePhone(payload.customerPhone || '');
    const subtotal = payload.items.reduce((s, it) => s + Math.round(it.unitPrice) * it.quantity, 0);
    const totalCogs = payload.items.reduce((s, it) => s + Math.round(it.unitCogs) * it.quantity, 0);
    const discountAmount = Math.min(subtotal, Math.max(0, Math.round(payload.discountAmount || 0)));
    const shippingFee = Math.max(0, Math.round(payload.shippingFee || 0));
    const totalAmount = Math.max(0, subtotal - discountAmount + shippingFee);

    const channelLabelMap: Record<string, string> = {
      facebook: 'Online · Facebook',
      zalo: 'Online · Zalo',
      instagram: 'Online · Instagram',
      grab_shopee: 'Online · Grab/Shopee',
      self_delivery: 'Online · Tự giao',
    };

    const order: Order = {
      id: orderId,
      orderCode,
      tableId: 'online_channel',
      tableName: channelLabelMap[payload.onlineChannel] || 'Đơn Online',
      channel: 'takeaway',
      platformFeePercent: 0,
      platformFeeAmount: 0,
      status: 'open',
      subtotal,
      discountType: 'amount',
      discountValue: discountAmount,
      discountAmount,
      customerId: normPhone || undefined,
      customerPhone: normPhone || undefined,
      customerName: payload.customerName.trim() || 'Khách lẻ',
      orderNote: payload.orderNote.trim() || undefined,
      orderType: 'online',
      delivery: {
        onlineChannel: payload.onlineChannel,
        carrier: payload.carrier,
        shippingFee,
        trackingCode: payload.trackingCode.trim(),
        address: payload.address.trim(),
        deliveryStatus: 'pending',
        codAmount: totalAmount,
        rawMessage: payload.rawMessage?.trim() || undefined,
      },
      vatPercent: 0,
      vatAmount: 0,
      totalAmount,
      totalCogs,
      paymentMethod: 'cash',
      cashPaid: 0,
      transferPaid: 0,
      changeGiven: 0,
      createdByName: payload.actor.name,
      createdAt: now,
      paidAt: null,
    };

    snap.orders.unshift(order);

    const createdItems: OrderItem[] = payload.items.map((line) => ({
      id: generateId('item'),
      orderId,
      tableId: 'online_channel',
      tableName: order.tableName,
      menuItemId: line.menuItem.id,
      menuItemName: line.menuItem.name,
      unit: line.menuItem.unit || (line.menuItem.isDrink ? 'Ly' : 'Phần'),
      quantity: Math.max(1, Math.round(line.quantity)),
      basePrice: line.menuItem.price,
      originalPrice:
        line.originalPrice && line.originalPrice > line.unitPrice ? line.originalPrice : undefined,
      unitPrice: Math.round(line.unitPrice),
      unitCogs: Math.round(line.unitCogs),
      size: 'M',
      sugar: '100%',
      ice: '100%',
      toppings: [],
      note: (line.note || '').trim(),
      status: 'active',
      orderedByName: payload.actor.name,
      orderedByRole: payload.actor.role,
      orderedAt: now,
      updatedAt: now,
    }));
    snap.orderItems.push(...createdItems);

    if (normPhone && normPhone.length >= 6) {
      const idx = snap.customers.findIndex((c) => c.id === normPhone);
      if (idx >= 0) {
        const c = snap.customers[idx];
        c.name = payload.customerName.trim() || c.name;
        if (payload.address.trim()) c.address = payload.address.trim();
        c.lastVisitAt = now;
      } else {
        snap.customers.unshift({
          id: normPhone,
          code: generateNextCode('KH', snap.customers.map((c) => c.code), 3),
          phone: normPhone,
          name: payload.customerName.trim() || `Khách ${normPhone.slice(-4)}`,
          address: payload.address.trim() || undefined,
          group: 'regular',
          points: 0,
          totalSpent: 0,
          visitCount: 0,
          lastVisitAt: now,
          createdAt: now,
        });
      }
    }

    this.writeDb(db);
    return { order: structuredClone(order), items: structuredClone(createdItems) };
  }

  async updateOnlineOrderStatus(
    storeId: string,
    orderId: string,
    deliveryStatus: OnlineDeliveryStatus,
    actor: AuthSession,
    updates?: { trackingCode?: string; carrier?: DeliveryCarrier; shippingFee?: number }
  ): Promise<Order> {
    const db = readDb();
    const snap = db.stores[storeId];
    if (!snap) throw new Error('Không tìm thấy cửa hàng.');
    const order = snap.orders.find((o) => o.id === orderId);
    if (!order) throw new Error('Không tìm thấy đơn Online.');

    const prevDelivery = order.delivery || {
      onlineChannel: 'self_delivery' as const,
      carrier: 'Tự giao' as const,
      shippingFee: 0,
      trackingCode: '',
      address: '',
      deliveryStatus: 'pending' as const,
      codAmount: order.totalAmount,
    };

    const nextShipping =
      updates?.shippingFee !== undefined
        ? Math.max(0, Math.round(updates.shippingFee))
        : prevDelivery.shippingFee;
    const nextTotal = Math.max(0, order.subtotal - order.discountAmount + nextShipping);
    const now = Date.now();
    const wasPaid = order.status === 'paid';
    const becomingCompleted = deliveryStatus === 'completed' && !wasPaid;

    order.delivery = {
      ...prevDelivery,
      carrier: updates?.carrier ?? prevDelivery.carrier,
      trackingCode:
        updates?.trackingCode !== undefined ? updates.trackingCode.trim() : prevDelivery.trackingCode,
      shippingFee: nextShipping,
      deliveryStatus,
      codAmount: deliveryStatus === 'completed' || deliveryStatus === 'cancelled' ? 0 : nextTotal,
    };
    order.totalAmount = nextTotal;
    order.status =
      deliveryStatus === 'completed' ? 'paid' : deliveryStatus === 'cancelled' ? 'cancelled' : 'open';

    if (deliveryStatus === 'completed') {
      order.cashPaid = nextTotal;
      order.paidByName = actor.name;
      order.paidAt = order.paidAt || now;
    } else {
      order.paidAt = null;
    }

    if (deliveryStatus === 'cancelled') {
      snap.orderItems.forEach((it) => {
        if (it.orderId === orderId) {
          it.status = 'cancelled';
          it.kdsStatus = 'cancelled';
        }
      });
      snap.auditLogs.unshift({
        id: generateId('log'),
        action: 'delete_order',
        actorName: actor.name,
        actorRole: actor.role,
        details: `Hủy/Hoàn đơn Online ${order.orderCode} (${order.customerName || 'Khách lẻ'})`,
        amountImpact: -nextTotal,
        createdAt: now,
      });
    }

    if (becomingCompleted) {
      const loyaltyCfg = resolveLoyaltyConfig(snap.store.loyaltyConfig);
      const normPhone = normalizePhone(order.customerPhone || '');
      if (normPhone && normPhone.length >= 6) {
        const cust = snap.customers.find((c) => c.id === normPhone);
        const pts = computeLoyaltyPointsEarned(nextTotal, loyaltyCfg);
        if (cust) {
          cust.points += pts;
          cust.totalSpent += nextTotal;
          cust.visitCount += 1;
          cust.lastVisitAt = now;
        }
      }

      const items = snap.orderItems.filter((it) => it.orderId === orderId);
      const storeToppings = resolveStoreToppings(snap.store.toppings);
      const deductions = computeStockDeductions(items, snap.menuItems, storeToppings);
      for (const ing of snap.ingredients) {
        const used = deductions[ing.id];
        if (used && used > 0) {
          const prev = ing.currentStock;
          const nextStock = Math.max(0, Math.round((prev - used) * 100) / 100);
          ing.currentStock = nextStock;
          snap.stockMovements.unshift({
            id: generateId('mov'),
            ingredientId: ing.id,
            ingredientName: ing.name,
            baseUnit: ing.baseUnit,
            type: 'sale',
            deltaBaseQty: -Math.round(used * 100) / 100,
            previousStock: prev,
            newStock: nextStock,
            unitCostAtTime: Math.round(computeIngredientUnitCost(ing) * 100) / 100,
            referenceCode: order.orderCode,
            note: `Xuất bán Đơn Online (${order.customerName || 'Khách lẻ'})`,
            actorName: actor.name,
            createdAt: now,
          });
        }
      }

      const openShift = snap.shifts.find((s) => s.status === 'open');
      if (openShift) {
        openShift.cashSales += nextTotal;
      }
    }

    this.writeDb(db);
    return structuredClone(order);
  }

  async saveMenuItem(storeId: string, item: MenuItem): Promise<void> {
    const db = readDb();
    const snap = db.stores[storeId];
    if (!snap) return;
    const idx = snap.menuItems.findIndex((m) => m.id === item.id);
    if (idx >= 0) snap.menuItems[idx] = item;
    else snap.menuItems.push({ ...item, id: item.id || generateId('menu') });
    this.writeDb(db);
  }

  async toggleMenuAvailability(storeId: string, itemId: string, available: boolean): Promise<void> {
    const db = readDb();
    const snap = db.stores[storeId];
    if (!snap) return;
    const item = snap.menuItems.find((m) => m.id === itemId);
    if (item) item.available = available;
    this.writeDb(db);
  }

  async deleteMenuItem(storeId: string, itemId: string): Promise<void> {
    const db = readDb();
    const snap = db.stores[storeId];
    if (!snap) return;
    snap.menuItems = snap.menuItems.filter((m) => m.id !== itemId);
    this.writeDb(db);
  }

  async updateMenuRecipe(storeId: string, itemId: string, recipe: RecipeIngredient[]): Promise<void> {
    const db = readDb();
    const snap = db.stores[storeId];
    if (!snap) return;
    const item = snap.menuItems.find((m) => m.id === itemId);
    if (item) item.recipe = recipe;
    this.writeDb(db);
  }

  async savePromotion(storeId: string, promo: Promotion): Promise<void> {
    const db = readDb();
    const snap = db.stores[storeId];
    if (!snap) return;
    const normalized: Promotion = {
      ...promo,
      id: promo.id || generateId('promo'),
      code: promo.code.trim().toUpperCase().replace(/\s+/g, ''),
      createdAt: promo.createdAt || Date.now(),
    };
    const idx = snap.promotions.findIndex((p) => p.id === normalized.id);
    if (idx >= 0) snap.promotions[idx] = normalized;
    else snap.promotions.unshift(normalized);
    this.writeDb(db);
  }

  async deletePromotion(storeId: string, promoId: string): Promise<void> {
    const db = readDb();
    const snap = db.stores[storeId];
    if (!snap) return;
    snap.promotions = snap.promotions.filter((p) => p.id !== promoId);
    this.writeDb(db);
  }

  async saveCustomer(storeId: string, customer: CustomerProfile): Promise<void> {
    const db = readDb();
    const snap = db.stores[storeId];
    if (!snap) return;
    const phone = normalizePhone(customer.phone);
    if (!phone || phone.length < 6) throw new Error('Số điện thoại khách hàng cần tối thiểu 6 số.');
    const normalized: CustomerProfile = {
      ...customer,
      id: phone,
      phone,
      code: customer.code || generateNextCode('KH', snap.customers.map((c) => c.code), 3),
    };
    const idx = snap.customers.findIndex((c) => c.id === phone);
    if (idx >= 0) snap.customers[idx] = normalized;
    else snap.customers.unshift(normalized);
    this.writeDb(db);
  }

  async deleteCustomer(storeId: string, customerId: string): Promise<void> {
    const db = readDb();
    const snap = db.stores[storeId];
    if (!snap) return;
    snap.customers = snap.customers.filter((c) => c.id !== customerId);
    this.writeDb(db);
  }

  async collectDebt(storeId: string, payload: CollectDebtPayload): Promise<CustomerDebt> {
    const db = readDb();
    const snap = db.stores[storeId];
    if (!snap) throw new Error('Không tìm thấy cửa hàng.');
    const debt = snap.debts.find((d) => d.id === payload.debtId);
    if (!debt) throw new Error('Không tìm thấy khoản công nợ.');
    const remaining = Math.max(0, debt.amount - debt.paidAmount);
    const payAmt = Math.min(remaining, Math.max(1, Math.round(payload.amount)));
    if (payAmt <= 0) throw new Error('Khoản nợ này đã được thanh toán đủ.');

    const now = Date.now();
    debt.paidAmount += payAmt;
    debt.status = debt.paidAmount >= debt.amount ? 'paid' : 'unpaid';
    if (debt.status === 'paid') debt.settledAt = now;
    debt.payments.unshift({
      id: generateId('dpay'),
      amount: payAmt,
      method: payload.method,
      note: payload.note.trim(),
      collectedByName: payload.actor.name,
      collectedAt: now,
    });

    const openShift = snap.shifts.find((s) => s.status === 'open');
    if (openShift) {
      if (payload.method === 'cash') openShift.cashSales += payAmt;
      else openShift.transferSales += payAmt;
    }

    snap.auditLogs.unshift({
      id: generateId('log'),
      action: 'debt_collected',
      actorName: payload.actor.name,
      actorRole: payload.actor.role,
      details: `Thu nợ ${payAmt.toLocaleString('vi-VN')}đ (${payload.method === 'cash' ? 'Tiền mặt' : 'Chuyển khoản'}) từ ${debt.customerName} — Đơn ${debt.orderCode}`,
      amountImpact: payAmt,
      createdAt: now,
    });

    this.writeDb(db);
    return structuredClone(debt);
  }

  async saveIngredient(storeId: string, ingredient: Ingredient): Promise<Ingredient> {
    const db = readDb();
    const snap = db.stores[storeId];
    const id = ingredient.id || generateId('ing');
    const saved: Ingredient = { ...ingredient, id };
    if (!snap) return saved;
    const idx = snap.ingredients.findIndex((i) => i.id === id);
    if (idx >= 0) snap.ingredients[idx] = saved;
    else snap.ingredients.push(saved);
    this.writeDb(db);
    return structuredClone(saved);
  }

  async bulkAddIngredients(
    storeId: string,
    items: Array<Omit<Ingredient, 'id' | 'history'>>
  ): Promise<number> {
    const db = readDb();
    const snap = db.stores[storeId];
    if (!snap) return 0;
    const existingNames = new Set(snap.ingredients.map((i) => stripVietnameseAccents(i.name)));
    const existingCodes = snap.ingredients.map((i) => i.code);
    let added = 0;
    for (const item of items) {
      const normName = stripVietnameseAccents(item.name);
      if (existingNames.has(normName)) continue;
      existingNames.add(normName);
      const code = item.code || generateNextCode('NL', existingCodes, 2);
      existingCodes.push(code);
      snap.ingredients.push({
        ...item,
        id: generateId('ing'),
        code,
        history: [],
      });
      added++;
    }
    if (added > 0) this.writeDb(db);
    return added;
  }

  async deleteIngredient(storeId: string, ingredientId: string): Promise<void> {
    const db = readDb();
    const snap = db.stores[storeId];
    if (!snap) return;
    snap.ingredients = snap.ingredients.filter((i) => i.id !== ingredientId);
    snap.menuItems.forEach((m) => {
      m.recipe = m.recipe.filter((r) => r.ingredientId !== ingredientId);
    });
    this.writeDb(db);
  }

  async importIngredientStock(
    storeId: string,
    ingredientId: string,
    quantityPurchaseUnit: number,
    importPrice: number,
    note: string,
    actorName: string
  ): Promise<void> {
    const db = readDb();
    const snap = db.stores[storeId];
    if (!snap) return;
    const ing = snap.ingredients.find((i) => i.id === ingredientId);
    if (!ing) return;

    const now = Date.now();
    const prev = ing.currentStock;
    const addedBase = Math.round(quantityPurchaseUnit * ing.conversionRate * 100) / 100;
    const nextStock = Math.round((prev + addedBase) * 100) / 100;
    ing.currentStock = nextStock;
    ing.lastImportPrice = importPrice;
    ing.history.unshift({
      id: generateId('imp'),
      quantityPurchaseUnit,
      importPrice,
      note: note.trim() || 'Nhập kho bổ sung',
      createdAt: now,
      actorName,
    });
    snap.stockMovements.unshift({
      id: generateId('mov'),
      ingredientId: ing.id,
      ingredientName: ing.name,
      baseUnit: ing.baseUnit,
      type: 'import',
      deltaBaseQty: addedBase,
      previousStock: prev,
      newStock: nextStock,
      unitCostAtTime: ing.conversionRate > 0 ? Math.round((importPrice / ing.conversionRate) * 100) / 100 : 0,
      referenceCode: 'NHAP-NHANH',
      note: note.trim() || 'Nhập kho nhanh',
      actorName,
      createdAt: now,
    });
    this.writeDb(db);
  }

  async adjustIngredientStock(storeId: string, payload: AdjustStockPayload): Promise<void> {
    const db = readDb();
    const snap = db.stores[storeId];
    if (!snap) return;
    const ing = snap.ingredients.find((i) => i.id === payload.ingredientId);
    if (!ing) return;

    const now = Date.now();
    const prev = ing.currentStock;
    const cleanNew = Math.max(0, Math.round(payload.newStock * 100) / 100);
    const delta = Math.round((cleanNew - prev) * 100) / 100;
    const unitCost = computeIngredientUnitCost(ing);
    ing.currentStock = cleanNew;

    snap.stockMovements.unshift({
      id: generateId('mov'),
      ingredientId: ing.id,
      ingredientName: ing.name,
      baseUnit: ing.baseUnit,
      type: 'adjustment',
      deltaBaseQty: delta,
      previousStock: prev,
      newStock: cleanNew,
      unitCostAtTime: Math.round(unitCost * 100) / 100,
      referenceCode: 'KIEM-KE',
      note: payload.reason.trim() || 'Kiểm kê / điều chỉnh tồn kho',
      actorName: payload.actor.name,
      createdAt: now,
    });

    snap.auditLogs.unshift({
      id: generateId('log'),
      action: 'stock_adjustment',
      actorName: payload.actor.name,
      actorRole: payload.actor.role,
      details: `Kiểm kê ${ing.name}: ${prev} → ${cleanNew} ${ing.baseUnit} (${delta >= 0 ? '+' : ''}${delta} ${ing.baseUnit})${payload.reason ? ` — ${payload.reason}` : ''}`,
      amountImpact: Math.round(delta * unitCost),
      createdAt: now,
    });

    this.writeDb(db);
  }

  async saveSupplier(storeId: string, supplier: Supplier): Promise<void> {
    const db = readDb();
    const snap = db.stores[storeId];
    if (!snap) return;
    const id = supplier.id || generateId('sup');
    const normalized: Supplier = { ...supplier, id, createdAt: supplier.createdAt || Date.now() };
    const idx = snap.suppliers.findIndex((s) => s.id === id);
    if (idx >= 0) snap.suppliers[idx] = normalized;
    else snap.suppliers.unshift(normalized);
    this.writeDb(db);
  }

  async deleteSupplier(storeId: string, supplierId: string): Promise<void> {
    const db = readDb();
    const snap = db.stores[storeId];
    if (!snap) return;
    snap.suppliers = snap.suppliers.filter((s) => s.id !== supplierId);
    this.writeDb(db);
  }

  async createPurchaseOrder(storeId: string, payload: CreatePurchaseOrderPayload): Promise<PurchaseOrder> {
    const db = readDb();
    const snap = db.stores[storeId];
    if (!snap) throw new Error('Không tìm thấy cửa hàng.');
    if (payload.items.length === 0) throw new Error('Phiếu nhập hàng phải có ít nhất 1 nguyên vật liệu.');

    const now = Date.now();
    const code = generatePurchaseCode();
    const totals = computePurchaseOrderTotals(payload.items, payload.discountAmount, payload.shippingFee);
    const openShift = payload.deductFromOpenShift ? snap.shifts.find((s) => s.status === 'open') : undefined;
    const paidFromShift = Boolean(payload.paymentMethod === 'cash' && openShift);

    const po: PurchaseOrder = {
      id: generateId('po'),
      code,
      supplierId: payload.supplierId,
      supplierName: payload.supplierName.trim() || 'Nhà cung cấp lẻ',
      items: payload.items,
      discountAmount: Math.max(0, Math.round(payload.discountAmount || 0)),
      shippingFee: Math.max(0, Math.round(payload.shippingFee || 0)),
      totalAmount: totals.totalAmount,
      paymentMethod: payload.paymentMethod,
      paidFromShift,
      note: payload.note.trim(),
      createdByName: payload.actor.name,
      createdAt: now,
    };

    snap.purchaseOrders.unshift(po);

    for (const line of payload.items) {
      const ing = snap.ingredients.find((i) => i.id === line.ingredientId);
      if (!ing) continue;
      const prev = ing.currentStock;
      const addedBase = Math.round(line.quantityPurchaseUnit * ing.conversionRate * 100) / 100;
      const nextStock = Math.round((prev + addedBase) * 100) / 100;
      ing.currentStock = nextStock;
      ing.lastImportPrice = line.unitPrice;
      ing.history.unshift({
        id: generateId('imp'),
        quantityPurchaseUnit: line.quantityPurchaseUnit,
        importPrice: line.unitPrice,
        note: `${code} · ${po.supplierName}`,
        createdAt: now,
        actorName: payload.actor.name,
      });

      snap.stockMovements.unshift({
        id: generateId('mov'),
        ingredientId: ing.id,
        ingredientName: ing.name,
        baseUnit: ing.baseUnit,
        type: 'import',
        deltaBaseQty: addedBase,
        previousStock: prev,
        newStock: nextStock,
        unitCostAtTime: ing.conversionRate > 0 ? Math.round((line.unitPrice / ing.conversionRate) * 100) / 100 : 0,
        referenceCode: code,
        note: `Nhập từ ${po.supplierName}`,
        actorName: payload.actor.name,
        createdAt: now,
      });
    }

    if (paidFromShift && openShift) {
      openShift.vouchers.unshift({
        id: generateId('vch'),
        type: 'out',
        amount: po.totalAmount,
        reason: `Chi nhập hàng ${code} (${po.supplierName})`,
        createdByName: payload.actor.name,
        createdAt: now,
      });
    }

    snap.auditLogs.unshift({
      id: generateId('log'),
      action: 'purchase_order',
      actorName: payload.actor.name,
      actorRole: payload.actor.role,
      details: `Lập phiếu nhập ${code} từ ${po.supplierName} (${payload.items.length} mặt hàng)`,
      amountImpact: -po.totalAmount,
      createdAt: now,
    });

    this.writeDb(db);
    return structuredClone(po);
  }

  async saveStaff(storeId: string, member: StaffMember): Promise<void> {
    const db = readDb();
    const snap = db.stores[storeId];
    if (!snap) return;
    const normalized: StaffMember = {
      ...member,
      role: normalizeStaffRole(member.role),
      email: normalizeEmail(member.email),
      phone: normalizePhone(member.phone),
    };
    const idx = snap.staff.findIndex((s) => s.id === normalized.id);
    if (idx >= 0) snap.staff[idx] = normalized;
    else snap.staff.push({ ...normalized, id: normalized.id || generateId('stf'), createdAt: Date.now() });
    this.writeDb(db);
  }

  async toggleStaffActive(storeId: string, staffId: string, active: boolean): Promise<void> {
    const db = readDb();
    const snap = db.stores[storeId];
    if (!snap) return;
    const s = snap.staff.find((m) => m.id === staffId);
    if (s) s.active = active;
    this.writeDb(db);
  }

  async deleteStaff(storeId: string, staffId: string): Promise<void> {
    const db = readDb();
    const snap = db.stores[storeId];
    if (!snap) return;
    snap.staff = snap.staff.filter((m) => m.id !== staffId);
    this.writeDb(db);
  }

  async openShift(storeId: string, openingCash: number, actorName: string): Promise<CashShift> {
    const db = readDb();
    const snap = db.stores[storeId];
    if (!snap) throw new Error('Không tìm thấy cửa hàng.');
    if (snap.shifts.some((s) => s.status === 'open')) {
      throw new Error('Đang có một ca làm việc chưa chốt. Vui lòng kết ca cũ trước.');
    }
    const shift: CashShift = {
      id: generateId('shift'),
      openedByName: actorName,
      openedAt: Date.now(),
      openingCash: Math.max(0, Math.round(openingCash)),
      cashSales: 0,
      transferSales: 0,
      vouchers: [],
      status: 'open',
    };
    snap.shifts.unshift(shift);
    this.writeDb(db);
    return structuredClone(shift);
  }

  async addCashVoucher(storeId: string, shiftId: string, voucher: Omit<CashVoucher, 'id' | 'createdAt'>): Promise<void> {
    const db = readDb();
    const snap = db.stores[storeId];
    if (!snap) return;
    const shift = snap.shifts.find((s) => s.id === shiftId && s.status === 'open');
    if (!shift) throw new Error('Không tìm thấy ca đang mở.');
    shift.vouchers.unshift({
      ...voucher,
      id: generateId('vch'),
      amount: Math.max(0, Math.round(voucher.amount)),
      createdAt: Date.now(),
    });
    this.writeDb(db);
  }

  async closeShift(
    storeId: string,
    shiftId: string,
    actualCash: number,
    note: string,
    actor: AuthSession
  ): Promise<CashShift> {
    const db = readDb();
    const snap = db.stores[storeId];
    if (!snap) throw new Error('Không tìm thấy cửa hàng.');
    const shift = snap.shifts.find((s) => s.id === shiftId && s.status === 'open');
    if (!shift) throw new Error('Không tìm thấy ca đang mở.');

    const summary = computeShiftSummary(shift, actualCash);
    const now = Date.now();
    shift.status = 'closed';
    shift.closedByName = actor.name;
    shift.closedAt = now;
    shift.expectedCash = summary.expectedCash;
    shift.actualCash = Math.round(actualCash);
    shift.variance = summary.variance;
    shift.closeNote = note.trim();

    if (summary.variance !== 0) {
      snap.auditLogs.unshift({
        id: generateId('log'),
        action: 'shift_variance',
        actorName: actor.name,
        actorRole: actor.role,
        details: `Chốt ca ${summary.variance < 0 ? 'thiếu' : 'thừa'} quỹ ${Math.abs(summary.variance).toLocaleString('vi-VN')}đ${note ? ` — Ghi chú: ${note}` : ''}`,
        amountImpact: summary.variance,
        createdAt: now,
      });
    }

    this.writeDb(db);
    return structuredClone(shift);
  }

  async addAuditLog(storeId: string, entry: Omit<AuditLog, 'id' | 'createdAt'>): Promise<void> {
    const db = readDb();
    const snap = db.stores[storeId];
    if (!snap) return;
    snap.auditLogs.unshift({
      ...entry,
      id: generateId('log'),
      createdAt: Date.now(),
    });
    this.writeDb(db);
  }

  async redeemLicenseKey(
    storeId: string,
    keyCode: string,
    actor: AuthSession
  ): Promise<{ expiresAt: number; planName: string }> {
    const cleanCode = keyCode.trim().toUpperCase();
    if (!cleanCode) throw new Error('Vui lòng nhập mã License Key.');

    const db = readDb();
    const key = db.licenseKeys[cleanCode];
    if (!key) throw new Error('Mã License Key không tồn tại. Vui lòng kiểm tra lại.');
    if (key.status === 'revoked') throw new Error('Mã License Key này đã bị thu hồi.');
    if (key.status === 'active') throw new Error('Mã License Key này đã được kích hoạt cho tài khoản khác.');

    const snap = db.stores[storeId];
    if (!snap) throw new Error('Không tìm thấy hồ sơ cửa hàng.');

    const now = Date.now();
    const newExpiry = extendLicenseExpiry(snap.store.licenseEndsAt, key.durationDays, now);
    const plan = MASTER_PLANS.find((p) => p.id === key.planId);
    const planName = `Master Business · ${plan?.name || key.planId}`;

    key.status = 'active';
    key.activatedByUid = actor.uid;
    key.activatedByEmail = actor.email;
    key.activatedStoreId = storeId;
    key.activatedAt = now;
    key.expiresAt = newExpiry;

    snap.store.licenseEndsAt = newExpiry;
    snap.store.planLabel = planName;

    this.writeDb(db);
    return { expiresAt: newExpiry, planName };
  }

  subscribeAdminData(onData: (data: AdminOverviewData) => void): () => void {
    this.adminListeners.add(onData);
    onData(this.buildAdminData(readDb()));
    return () => {
      this.adminListeners.delete(onData);
    };
  }

  async generateLicenseKeys(params: { planId: '1M' | '3M' | '6M' | '1Y'; quantity: number; note: string }): Promise<LicenseKey[]> {
    const plan = MASTER_PLANS.find((p) => p.id === params.planId);
    if (!plan) throw new Error('Gói dịch vụ không hợp lệ.');
    const count = Math.max(1, Math.min(20, Math.round(params.quantity)));
    const db = readDb();
    const created: LicenseKey[] = [];
    const now = Date.now();

    for (let i = 0; i < count; i++) {
      let code = generateLicenseKeyCode(plan.id);
      while (db.licenseKeys[code]) {
        code = generateLicenseKeyCode(plan.id);
      }
      const key: LicenseKey = {
        code,
        planId: plan.id,
        durationDays: plan.durationDays,
        priceVnd: plan.priceVnd,
        status: 'unused',
        note: params.note.trim(),
        createdAt: now + i,
      };
      db.licenseKeys[code] = key;
      created.push(key);
    }

    this.writeDb(db);
    return created;
  }

  async revokeLicenseKey(keyCode: string): Promise<void> {
    const db = readDb();
    const key = db.licenseKeys[keyCode];
    if (!key) return;
    key.status = 'revoked';
    if (key.activatedStoreId && db.stores[key.activatedStoreId]) {
      const store = db.stores[key.activatedStoreId].store;
      if (store.licenseEndsAt && key.expiresAt && store.licenseEndsAt <= key.expiresAt) {
        store.licenseEndsAt = Date.now() - 1000;
        store.planLabel = 'Key đã bị thu hồi';
      }
    }
    this.writeDb(db);
  }

  subscribeAnnouncements(
    onData: (items: SystemAnnouncement[]) => void,
    options?: { includeDrafts?: boolean }
  ): () => void {
    const includeDrafts = Boolean(options?.includeDrafts);
    const entry = { includeDrafts, cb: onData };
    this.announcementListeners.add(entry);
    const all = this.sortedAnnouncements(readDb());
    onData(structuredClone(includeDrafts ? all : all.filter((a) => a.published)));
    return () => {
      this.announcementListeners.delete(entry);
    };
  }

  async saveAnnouncement(
    payload: Omit<SystemAnnouncement, 'id' | 'createdAt' | 'updatedAt'> & { id?: string; createdAt?: number }
  ): Promise<SystemAnnouncement> {
    const now = Date.now();
    const id = payload.id?.trim() || generateId('ann');
    const cleanTitle = payload.title.trim();
    const cleanContent = payload.content.trim();
    if (!cleanTitle || !cleanContent) {
      throw new Error('Vui lòng nhập đầy đủ Tiêu đề và Nội dung thông báo.');
    }
    const db = readDb();
    const existing = db.announcements[id];
    const record: SystemAnnouncement = {
      id,
      version: payload.version.trim() || 'Thông báo',
      title: cleanTitle,
      content: cleanContent,
      pinned: Boolean(payload.pinned),
      published: Boolean(payload.published),
      createdAt: existing?.createdAt || payload.createdAt || now,
      updatedAt: now,
      createdByEmail: SUPER_ADMIN_EMAIL,
    };
    db.announcements[id] = record;
    this.writeDb(db);
    return record;
  }

  async deleteAnnouncement(announcementId: string): Promise<void> {
    const db = readDb();
    delete db.announcements[announcementId];
    this.writeDb(db);
  }
}

export const localRealtimeBackend = new LocalRealtimeBackend();
