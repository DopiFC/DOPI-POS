import type {
  AuditLog,
  AuthSession,
  CashShift,
  CashVoucher,
  CustomerDebt,
  CustomerProfile,
  DeliveryCarrier,
  DiningTable,
  FixedCostItem,
  GuestStoreMenuData,
  Ingredient,
  LicenseKey,
  MenuItem,
  OnlineChannel,
  OnlineDeliveryStatus,
  Order,
  OrderItem,
  PaymentMethod,
  Promotion,
  PublicMenuSnapshot,
  PublicOrder,
  PublicOrderFulfillment,
  PublicOrderPaymentMethod,
  PublicOrderStatus,
  PurchaseOrder,
  PurchaseOrderLine,
  QrOrder,
  QrOrderItemInput,
  RecipeIngredient,
  SalesChannel,
  SelectedTopping,
  StaffMember,
  StoreProfile,
  StoreSnapshot,
  Supplier,
  SystemAnnouncement,
  TableStatus,
  TimeLog,
  UserRole,
} from '../types/pos';

export interface AddOrderItemPayload {
  tableId: string;
  channel?: SalesChannel;
  menuItem: MenuItem;
  quantity: number;
  size: 'S' | 'M' | 'L';
  sugar: string;
  ice: string;
  toppings: SelectedTopping[];
  note: string;
  unitPrice: number;
  unitCogs: number;
  actor: AuthSession;
}

export interface CheckoutOrderPayload {
  orderId: string;
  tableId: string;
  channel: SalesChannel;
  platformFeePercent: number;
  discountType: 'percent' | 'amount';
  discountValue: number;
  promotionCode?: string;
  promotionName?: string;
  vatPercent: number;
  paymentMethod: PaymentMethod;
  cashPaid: number;
  transferPaid: number;
  changeGiven: number;
  customerId?: string;
  customerPhone?: string;
  customerName?: string;
  orderNote?: string;
  pointsRedeemed?: number;
  pointsDiscount?: number;
  loyaltyRewardId?: string;
  loyaltyRewardName?: string;
  debtNote?: string;
  actor: AuthSession;
}

export interface OnlineOrderLineInput {
  menuItem: MenuItem;
  quantity: number;
  unitPrice: number;
  originalPrice?: number;
  unitCogs: number;
  note?: string;
}

export interface CreateOnlineOrderPayload {
  customerName: string;
  customerPhone: string;
  address: string;
  onlineChannel: OnlineChannel;
  carrier: DeliveryCarrier;
  shippingFee: number;
  trackingCode: string;
  discountAmount: number;
  orderNote: string;
  rawMessage?: string;
  items: OnlineOrderLineInput[];
  actor: AuthSession;
}

export interface CollectDebtPayload {
  debtId: string;
  amount: number;
  method: 'cash' | 'transfer';
  note: string;
  actor: AuthSession;
}

export interface CreatePurchaseOrderPayload {
  supplierId: string;
  supplierName: string;
  items: PurchaseOrderLine[];
  discountAmount: number;
  shippingFee: number;
  paymentMethod: 'cash' | 'transfer' | 'debt';
  deductFromOpenShift: boolean;
  note: string;
  actor: AuthSession;
}

export interface AdjustStockPayload {
  ingredientId: string;
  newStock: number;
  reason: string;
  actor: AuthSession;
}

export interface SubmitGuestQrOrderPayload {
  storeId: string;
  tableId: string;
  tableName: string;
  guestNote?: string;
  items: QrOrderItemInput[];
}

export interface SubmitPublicOrderPayload {
  orderId: string;
  storeId: string;
  fulfillment: PublicOrderFulfillment;
  tableId?: string;
  tableName?: string;
  customerName: string;
  customerPhone: string;
  customerAddress?: string;
  orderNote?: string;
  paymentMethod: PublicOrderPaymentMethod;
  voucherCode?: string;
  items: QrOrderItemInput[];
}

export interface SplitBillSelection {
  orderItemId: string;
  quantity: number;
}

export interface SplitAndCheckoutOrderPayload {
  orderId: string;
  tableId: string;
  selections: SplitBillSelection[];
  channel: SalesChannel;
  platformFeePercent: number;
  vatPercent: number;
  paymentMethod: 'cash' | 'transfer' | 'mixed';
  cashPaid: number;
  transferPaid: number;
  changeGiven: number;
  orderNote?: string;
  actor: AuthSession;
}

export interface BulkRestockItemPayload {
  ingredientId: string;
  quantityPurchaseUnit: number;
  unitPrice: number;
}

export interface AdminOverviewData {
  keys: LicenseKey[];
  stores: StoreProfile[];
}

export interface DopiBackend {
  readonly mode: 'firebase' | 'local';

  // Auth
  restoreSession(): Promise<AuthSession | null>;
  registerOwner(params: { email: string; password: string; storeName: string; ownerName: string }): Promise<AuthSession>;
  loginOwner(params: { email: string; password: string }): Promise<AuthSession>;
  loginWithGoogle(): Promise<AuthSession>;
  loginStaff(params: { storeCode: string; email: string; phone: string }): Promise<AuthSession>;
  watchStaffAccess(session: AuthSession, onRevoked: (reason: string) => void): () => void;
  sendVerificationEmail(): Promise<void>;
  refreshAuthSession(): Promise<AuthSession | null>;
  logout(): Promise<void>;

  // Store Realtime Subscription
  subscribeStore(
    storeId: string,
    onData: (snapshot: StoreSnapshot) => void,
    onError?: (err: Error) => void,
    role?: UserRole,
    staffId?: string
  ): () => void;

  // Store settings
  updateStoreProfile(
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
        | 'deliverySettings'
      >
    >
  ): Promise<void>;

  // Tables & POS
  saveTable(storeId: string, table: Omit<DiningTable, 'status' | 'activeOrderId' | 'openedAt'> & Partial<DiningTable>): Promise<void>;
  deleteTable(storeId: string, tableId: string): Promise<void>;
  addOrderItem(storeId: string, payload: AddOrderItemPayload): Promise<{ order: Order; item: OrderItem }>;
  updateOrderItemQuantity(storeId: string, orderItemId: string, newQuantity: number): Promise<void>;
  toggleOrderItemPrepared(storeId: string, orderItemId: string, prepared: boolean): Promise<void>;
  cancelOrderItem(storeId: string, orderItemId: string, actor: AuthSession, reason?: string): Promise<void>;
  updateOrderChannel(storeId: string, orderId: string, channel: SalesChannel, platformFeePercent: number): Promise<void>;
  setTableWaitingPayment(storeId: string, tableId: string, orderId: string, status: TableStatus): Promise<void>;
  transferTable(storeId: string, fromTableId: string, toTableId: string, actor: AuthSession): Promise<void>;
  mergeTables(storeId: string, sourceTableId: string, targetTableId: string, actor: AuthSession): Promise<void>;
  checkoutOrder(storeId: string, payload: CheckoutOrderPayload): Promise<Order>;
  deleteOrder(storeId: string, orderId: string, tableId: string, actor: AuthSession, reason: string): Promise<void>;

  // Online & Delivery Orders
  createOnlineOrder(
    storeId: string,
    payload: CreateOnlineOrderPayload
  ): Promise<{ order: Order; items: OrderItem[] }>;
  updateOnlineOrderStatus(
    storeId: string,
    orderId: string,
    deliveryStatus: OnlineDeliveryStatus,
    actor: AuthSession,
    updates?: { trackingCode?: string; carrier?: DeliveryCarrier; shippingFee?: number }
  ): Promise<Order>;

  // Menu & Promotions
  saveMenuItem(storeId: string, item: MenuItem): Promise<void>;
  toggleMenuAvailability(storeId: string, itemId: string, available: boolean): Promise<void>;
  deleteMenuItem(storeId: string, itemId: string): Promise<void>;
  updateMenuRecipe(storeId: string, itemId: string, recipe: RecipeIngredient[]): Promise<void>;
  savePromotion(storeId: string, promo: Promotion): Promise<void>;
  deletePromotion(storeId: string, promoId: string): Promise<void>;

  // CRM & Customer Debts
  saveCustomer(storeId: string, customer: CustomerProfile): Promise<void>;
  deleteCustomer(storeId: string, customerId: string): Promise<void>;
  collectDebt(storeId: string, payload: CollectDebtPayload): Promise<CustomerDebt>;

  // Inventory, Suppliers & Purchasing
  saveIngredient(storeId: string, ingredient: Ingredient): Promise<Ingredient>;
  bulkAddIngredients(storeId: string, items: Array<Omit<Ingredient, 'id' | 'history'>>): Promise<number>;
  deleteIngredient(storeId: string, ingredientId: string): Promise<void>;
  importIngredientStock(
    storeId: string,
    ingredientId: string,
    quantityPurchaseUnit: number,
    importPrice: number,
    note: string,
    actorName: string
  ): Promise<void>;
  adjustIngredientStock(storeId: string, payload: AdjustStockPayload): Promise<void>;
  saveSupplier(storeId: string, supplier: Supplier): Promise<void>;
  deleteSupplier(storeId: string, supplierId: string): Promise<void>;
  createPurchaseOrder(storeId: string, payload: CreatePurchaseOrderPayload): Promise<PurchaseOrder>;

  // Staff
  saveStaff(storeId: string, member: StaffMember): Promise<void>;
  toggleStaffActive(storeId: string, staffId: string, active: boolean): Promise<void>;
  deleteStaff(storeId: string, staffId: string): Promise<void>;

  // Cash Shifts
  openShift(storeId: string, openingCash: number, actorName: string): Promise<CashShift>;
  addCashVoucher(storeId: string, shiftId: string, voucher: Omit<CashVoucher, 'id' | 'createdAt'>): Promise<void>;
  closeShift(storeId: string, shiftId: string, actualCash: number, note: string, actor: AuthSession): Promise<CashShift>;

  // Audit Log
  addAuditLog(storeId: string, entry: Omit<AuditLog, 'id' | 'createdAt'>): Promise<void>;

  // License Keys & Super Admin
  redeemLicenseKey(storeId: string, keyCode: string, actor: AuthSession): Promise<{ expiresAt: number; planName: string }>;
  subscribeAdminData(onData: (data: AdminOverviewData) => void, onError?: (err: Error) => void): () => void;
  generateLicenseKeys(params: { planId: '1M' | '3M' | '6M' | '1Y'; quantity: number; note: string }): Promise<LicenseKey[]>;
  revokeLicenseKey(keyCode: string): Promise<void>;
  deleteLicenseKey(keyDocIdOrCode: string): Promise<void>;
  deleteRevokedLicenseKeys(keyDocIds?: string[]): Promise<number>;

  // Global System Announcements (Super Admin broadcast -> all users Notification Center)
  subscribeAnnouncements(
    onData: (items: SystemAnnouncement[]) => void,
    options?: { includeDrafts?: boolean },
    onError?: (err: Error) => void
  ): () => void;
  saveAnnouncement(
    payload: Omit<SystemAnnouncement, 'id' | 'createdAt' | 'updatedAt'> & { id?: string; createdAt?: number }
  ): Promise<SystemAnnouncement>;
  deleteAnnouncement(announcementId: string): Promise<void>;

  // Table QR Self-Order (Guest + Staff/Owner Approval)
  loadGuestStoreMenu(storeIdentifier: string, tableId: string): Promise<GuestStoreMenuData>;
  submitGuestQrOrder(payload: SubmitGuestQrOrderPayload): Promise<QrOrder>;
  approveQrOrder(
    storeId: string,
    qrOrderId: string,
    actor: AuthSession
  ): Promise<{ order: Order; tableName: string; itemCount: number }>;
  rejectQrOrder(storeId: string, qrOrderId: string, actor: AuthSession): Promise<void>;

  // Remote Delivery / Pickup / Table Snapshot Ordering & Live Tracking
  syncPublicMenuSnapshot(storeId: string): Promise<PublicMenuSnapshot>;
  loadPublicMenuSnapshot(
    storeIdentifier: string,
    options?: { forceRefresh?: boolean }
  ): Promise<PublicMenuSnapshot>;
  submitPublicOrder(payload: SubmitPublicOrderPayload): Promise<PublicOrder>;
  subscribePublicOrder(
    orderId: string,
    onData: (order: PublicOrder | null) => void,
    onError?: (err: Error) => void
  ): () => void;
  togglePublicOrderItemCheck(
    storeId: string,
    orderId: string,
    lineId: string,
    checked: boolean,
    actor: AuthSession
  ): Promise<void>;
  transitionPublicOrderStatus(
    storeId: string,
    orderId: string,
    nextStatus: PublicOrderStatus,
    actor: AuthSession,
    meta?: { shipperName?: string; shipperPhone?: string; cancelReason?: string }
  ): Promise<PublicOrder>;
  approvePublicTableOrder(
    storeId: string,
    orderId: string,
    actor: AuthSession
  ): Promise<{ order: Order; tableName: string; itemCount: number }>;
  submitPublicOrderRating(orderId: string, rating: number, feedback: string): Promise<void>;
  loadPublicOrderHistoryPage(
    storeId: string,
    options?: { limitCount?: number }
  ): Promise<PublicOrder[]>;

  // Staff Attendance & Payroll Time Logs
  checkInStaff(storeId: string, actor: AuthSession): Promise<TimeLog>;
  checkOutStaff(storeId: string, timeLogId: string, actor: AuthSession): Promise<TimeLog>;
  saveTimeLog(storeId: string, log: TimeLog, actor: AuthSession): Promise<TimeLog>;
  deleteTimeLog(storeId: string, timeLogId: string): Promise<void>;

  // Monthly Fixed Costs (OPEX)
  saveFixedCostsForMonth(storeId: string, monthKey: string, items: FixedCostItem[]): Promise<void>;

  // Split Bill & Quick-Pin Best Sellers & Bulk Restock
  splitAndCheckoutOrder(storeId: string, payload: SplitAndCheckoutOrderPayload): Promise<Order>;
  toggleMenuPin(storeId: string, itemId: string, isPinned: boolean): Promise<void>;
  bulkRestockIngredients(
    storeId: string,
    items: BulkRestockItemPayload[],
    actorName: string,
    deductFromOpenShift?: boolean
  ): Promise<number>;
}
