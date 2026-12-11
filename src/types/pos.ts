export type UserRole = 'owner' | 'super_admin' | 'order' | 'cashier';

export type StaffRole = 'order' | 'cashier';

export type NavTab =
  | 'pos'
  | 'online'
  | 'customers'
  | 'debts'
  | 'cash'
  | 'inventory'
  | 'menu'
  | 'staff'
  | 'reports'
  | 'settings'
  | 'admin';

export type SalesChannel = 'dine_in' | 'takeaway' | 'grabfood' | 'shopeefood' | 'befood';

export type ChannelCommissionConfig = Record<SalesChannel, number>;

export type CustomerGroup = 'retail' | 'regular' | 'vip' | 'wholesale';

export type OnlineChannel = 'facebook' | 'zalo' | 'instagram' | 'grab_shopee' | 'self_delivery';

export type DeliveryCarrier =
  | 'Tự giao'
  | 'Ahamove'
  | 'GrabExpress'
  | 'GHN'
  | 'GHTK'
  | 'ViettelPost';

export type OnlineDeliveryStatus = 'pending' | 'shipping' | 'completed' | 'cancelled';

export interface OnlineDeliveryInfo {
  onlineChannel: OnlineChannel;
  carrier: DeliveryCarrier;
  shippingFee: number;
  trackingCode: string;
  address: string;
  deliveryStatus: OnlineDeliveryStatus;
  codAmount: number;
  rawMessage?: string;
}

export type QuickReplyCategory = 'greeting' | 'shipping' | 'confirm' | 'review' | 'other';

export interface QuickReply {
  id: string;
  title: string;
  category: QuickReplyCategory;
  content: string;
  createdAt: number;
}

export type LoyaltyRewardType =
  | 'free_upsize'
  | 'free_topping'
  | 'discount_amount'
  | 'discount_percent'
  | 'free_item';

export interface LoyaltyRewardRule {
  id: string;
  name: string;
  pointsRequired: number;
  rewardType: LoyaltyRewardType;
  discountValue?: number; // VNĐ (discount_amount) hoặc % (discount_percent)
  maxDiscountVnd?: number; // Mức giảm tối đa cho free_upsize, free_topping, discount_percent, free_item
  description?: string;
  active: boolean;
}

export interface LoyaltyConfig {
  enabled: boolean;
  vndPerPoint: number; // VD: 10000đ = 1 điểm
  pointRedeemValue: number; // VD: 1 điểm = 1000đ giảm giá
  rewards?: LoyaltyRewardRule[];
}

export interface BankConfig {
  bankBin: string;
  bankShortName: string;
  accountNo: string;
  accountName: string;
}

export interface DeliverySettings {
  onlineOpen: boolean;
  pausedMessage?: string;
  estimatedTimeText?: string;
  defaultShippingFee: number;
  freeshipThreshold: number;
  minOrderAmount: number;
}

export interface StoreProfile {
  id: string;
  storeCode: string; // VD: DOPI-4829
  name: string;
  ownerUid: string;
  ownerEmail: string;
  address: string;
  phone: string;
  receiptFooter: string;
  wifiName?: string;
  wifiPassword?: string;
  logoBase64?: string;
  quickReplies?: QuickReply[];
  bank: BankConfig;
  channelCommissions?: ChannelCommissionConfig;
  loyaltyConfig?: LoyaltyConfig;
  toppings?: ToppingOption[];
  deliverySettings?: DeliverySettings;
  createdAt: number;
  trialEndsAt: number;
  licenseEndsAt: number | null;
  planLabel: string;
}

export interface AuthSession {
  uid: string;
  email: string;
  name: string;
  phone?: string;
  role: UserRole;
  storeId: string;
  storeCode?: string;
  staffCredentialHash?: string;
  wageType?: WageType;
  wageRate?: number;
  isSuperAdmin: boolean;
  emailVerified?: boolean;
}

export type WageType = 'hourly' | 'per_shift';

export type TableStatus = 'available' | 'serving' | 'waiting_payment';

export interface DiningTable {
  id: string;
  name: string;
  zone: string;
  seats: number;
  status: TableStatus;
  activeOrderId: string | null;
  openedAt: number | null;
}

export interface RecipeIngredient {
  ingredientId: string;
  quantity: number; // theo đơn vị cơ bản (g, ml, cái...)
}

export interface ToppingOption {
  id: string;
  name: string;
  price: number;
  available: boolean;
  recipe: RecipeIngredient[];
  note?: string;
}

export interface ComboComponent {
  menuItemId: string;
  menuItemName: string;
  quantity: number;
}

export interface MenuItem {
  id: string;
  sku?: string; // VD: SP001
  name: string;
  category: string;
  unit?: string; // VD: Ly, Phần, Bịch, Set, Hộp, Chai
  price: number; // Giá bán hiện tại tại quán / giá ưu đãi
  originalPrice?: number; // Giá niêm yết gốc (nếu có giảm giá)
  /** Giá bán riêng trên từng kênh đối tác (VD: GrabFood, ShopeeFood, BeFood) */
  channelPrices?: Partial<Record<SalesChannel, number>>;
  description: string;
  available: boolean;
  isDrink: boolean;
  accentColor: string;
  imageUrl?: string;
  recipe: RecipeIngredient[];
  isCombo?: boolean;
  comboItems?: ComboComponent[];
  isPinned?: boolean;
}

export interface Promotion {
  id: string;
  code: string;
  name: string;
  discountType: 'percent' | 'amount' | 'freeship';
  discountValue: number;
  minOrderAmount: number;
  happyHourStart?: string; // HH:mm VD: "14:00"
  happyHourEnd?: string; // HH:mm VD: "17:00"
  expiresAt?: number | null;
  active: boolean;
  createdAt: number;
}

export interface CustomerReview {
  orderId: string;
  orderCode: string;
  rating: number;
  feedback?: string;
  createdAt: number;
}

export interface CustomerProfile {
  id: string; // normalized phone
  code?: string; // VD: KH001
  phone: string;
  name: string;
  address?: string;
  group?: CustomerGroup;
  notes?: string;
  points: number;
  totalSpent: number;
  visitCount: number;
  lastVisitAt: number;
  createdAt: number;
  avgRating?: number;
  ratingCount?: number;
  lastRating?: number;
  lastFeedback?: string;
  recentReviews?: CustomerReview[];
}

export interface DebtPaymentLog {
  id: string;
  amount: number;
  method: 'cash' | 'transfer';
  note: string;
  collectedByName: string;
  collectedAt: number;
}

export interface CustomerDebt {
  id: string;
  orderId: string;
  orderCode: string;
  tableName: string;
  customerName: string;
  customerPhone: string;
  note: string;
  amount: number;
  paidAmount: number;
  status: 'unpaid' | 'paid';
  payments: DebtPaymentLog[];
  createdByName: string;
  createdAt: number;
  settledAt?: number | null;
}

export interface SelectedTopping {
  id: string;
  name: string;
  price: number;
}

export type OrderItemStatus = 'active' | 'cancelled';

export interface OrderItem {
  id: string;
  orderId: string;
  tableId: string;
  tableName: string;
  menuItemId: string;
  menuItemName: string;
  unit?: string;
  quantity: number;
  basePrice: number;
  originalPrice?: number;
  unitPrice: number;
  unitCogs: number;
  size: 'S' | 'M' | 'L';
  sugar: string;
  ice: string;
  toppings: SelectedTopping[];
  note: string;
  status: OrderItemStatus;
  prepared?: boolean;
  /** Legacy compatibility field for pre-upgrade Firestore docs */
  kdsStatus?: string;
  orderedByName: string;
  orderedByRole: UserRole;
  orderedAt: number;
  updatedAt: number;
}

export type PaymentMethod = 'cash' | 'transfer' | 'mixed' | 'debt';

export interface Order {
  id: string;
  orderCode: string;
  tableId: string;
  tableName: string;
  channel: SalesChannel;
  platformFeePercent: number;
  platformFeeAmount: number;
  status: 'open' | 'waiting_payment' | 'paid' | 'cancelled';
  subtotal: number;
  discountType: 'percent' | 'amount';
  discountValue: number;
  discountAmount: number;
  promotionCode?: string;
  promotionName?: string;
  pointsRedeemed?: number;
  pointsDiscount?: number;
  pointsEarned?: number;
  loyaltyRewardId?: string;
  loyaltyRewardName?: string;
  customerId?: string;
  customerPhone?: string;
  customerName?: string;
  orderNote?: string;
  orderType?: 'pos' | 'online';
  delivery?: OnlineDeliveryInfo;
  publicOrderIds?: string[];
  debtId?: string;
  vatPercent: number;
  vatAmount: number;
  totalAmount: number;
  totalCogs: number;
  paymentMethod: PaymentMethod | null;
  cashPaid: number;
  transferPaid: number;
  changeGiven: number;
  createdByName: string;
  paidByName?: string;
  createdAt: number;
  paidAt: number | null;
}

export interface IngredientImportLog {
  id: string;
  quantityPurchaseUnit: number;
  importPrice: number;
  note: string;
  createdAt: number;
  actorName: string;
}

export interface Ingredient {
  id: string;
  code?: string; // VD: NL01
  name: string;
  baseUnit: string; // g, ml, quả, cái
  purchaseUnit: string; // kg, lít, hộp, cây, bịch, cái
  conversionRate: number; // VD: 1000 (1 kg = 1000 g)
  lastImportPrice: number; // giá nhập cho 1 đơn vị mua (VD: 180.000đ/kg)
  currentStock: number; // tồn kho tính theo baseUnit
  minThreshold: number; // định mức cảnh báo theo baseUnit
  history: IngredientImportLog[];
}

export interface Supplier {
  id: string;
  name: string;
  phone: string;
  address: string;
  category: string;
  note: string;
  createdAt: number;
}

export interface PurchaseOrderLine {
  ingredientId: string;
  ingredientName: string;
  purchaseUnit: string;
  baseUnit: string;
  conversionRate: number;
  quantityPurchaseUnit: number;
  unitPrice: number;
  lineTotal: number;
}

export interface PurchaseOrder {
  id: string;
  code: string;
  supplierId: string;
  supplierName: string;
  items: PurchaseOrderLine[];
  discountAmount: number;
  shippingFee: number;
  totalAmount: number;
  paymentMethod: 'cash' | 'transfer' | 'debt';
  paidFromShift: boolean;
  note: string;
  createdByName: string;
  createdAt: number;
}

export type StockMovementType = 'import' | 'sale' | 'adjustment';

export interface StockMovement {
  id: string;
  ingredientId: string;
  ingredientName: string;
  baseUnit: string;
  type: StockMovementType;
  deltaBaseQty: number;
  previousStock: number;
  newStock: number;
  unitCostAtTime: number;
  referenceCode: string;
  note: string;
  actorName: string;
  createdAt: number;
}

export interface StaffMember {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: StaffRole;
  active: boolean;
  wageType?: WageType;
  wageRate?: number;
  createdAt: number;
}

export interface CashVoucher {
  id: string;
  type: 'in' | 'out';
  amount: number;
  reason: string;
  createdByName: string;
  createdAt: number;
}

export interface CashShift {
  id: string;
  openedByName: string;
  openedAt: number;
  openingCash: number;
  cashSales: number;
  transferSales: number;
  vouchers: CashVoucher[];
  status: 'open' | 'closed';
  closedByName?: string;
  closedAt?: number;
  expectedCash?: number;
  actualCash?: number;
  variance?: number;
  closeNote?: string;
}

export type AuditActionType =
  | 'cancel_item'
  | 'delete_order'
  | 'high_discount'
  | 'table_transfer'
  | 'table_merge'
  | 'shift_variance'
  | 'stock_adjustment'
  | 'purchase_order'
  | 'debt_created'
  | 'debt_collected'
  | 'online_order'
  | 'split_bill'
  | 'qr_order';

export interface AuditLog {
  id: string;
  action: AuditActionType;
  actorName: string;
  actorRole: UserRole;
  details: string;
  amountImpact: number;
  createdAt: number;
}

export type LicenseKeyStatus = 'unused' | 'active' | 'revoked';

export interface LicenseKey {
  id?: string;
  code: string;
  planId: '1M' | '3M' | '6M' | '1Y';
  durationDays: number;
  priceVnd: number;
  status: LicenseKeyStatus;
  note: string;
  createdAt: number;
  activatedByUid?: string;
  activatedByEmail?: string;
  activatedStoreId?: string;
  activatedAt?: number;
  expiresAt?: number;
}

export interface SystemAnnouncement {
  id: string;
  version: string; // VD: "v3.3", "Thông báo", "Bảo trì"
  title: string;
  content: string; // Nội dung chi tiết (hỗ trợ nhiều dòng gạch đầu dòng)
  pinned?: boolean;
  published: boolean;
  createdAt: number;
  updatedAt: number;
  createdByEmail?: string;
}

export type ToastKind = 'success' | 'info' | 'warning' | 'error' | 'order';

export interface ToastMessage {
  id: string;
  kind: ToastKind;
  title: string;
  description?: string;
  orderId?: string;
}

export type QrOrderStatus = 'pending' | 'approved' | 'rejected';

export interface QrOrderItemInput {
  menuItemId: string;
  menuItemName: string;
  category?: string;
  unit?: string;
  basePrice: number;
  quantity: number;
  size: 'S' | 'M' | 'L';
  sugar: string;
  ice: string;
  toppings: SelectedTopping[];
  note: string;
  isDrink: boolean;
  unitPrice: number;
  lineTotal: number;
}

export interface QrOrder {
  id: string;
  storeId: string;
  tableId: string;
  tableName: string;
  guestNote?: string;
  items: QrOrderItemInput[];
  estimatedTotal: number;
  status: QrOrderStatus;
  createdAt: number;
  processedAt?: number;
  processedBy?: string;
  orderId?: string;
}

export interface GuestStoreMenuData {
  storeId: string;
  storeCode?: string;
  storeName: string;
  storeAddress?: string;
  storePhone?: string;
  tableId: string;
  tableName: string;
  menuItems: MenuItem[];
  toppings?: StoreProfile['toppings'];
}

export interface TimeLog {
  id: string;
  storeId: string;
  staffId: string;
  staffName: string;
  staffRole?: StaffRole;
  staffCredentialHash?: string;
  checkIn: number;
  checkOut: number | null;
  totalMinutes: number;
  wageType: WageType;
  wageRate: number;
  estimatedPay: number;
  note?: string;
  editedByOwner?: boolean;
  createdAt: number;
  updatedAt?: number;
}

export type FixedCostCategory = 'rent' | 'utilities' | 'payroll' | 'marketing' | 'other';

export interface FixedCostItem {
  id: string;
  storeId: string;
  monthKey: string; // YYYY-MM
  name: string;
  category: FixedCostCategory;
  amount: number;
  note?: string;
  updatedAt: number;
}

export type PublicOrderFulfillment = 'delivery' | 'pickup' | 'table';
export type PublicOrderStatus = 'pending' | 'preparing' | 'delivering' | 'completed' | 'cancelled';
export type PublicOrderPaymentMethod = 'cod' | 'vietqr';

export interface PublicMenuItemSnapshot {
  id: string;
  sku?: string;
  name: string;
  category: string;
  unit?: string;
  price: number;
  originalPrice?: number;
  description: string;
  available: boolean;
  isDrink: boolean;
  accentColor: string;
  imageUrl?: string;
  isCombo?: boolean;
  isPinned?: boolean;
}

export interface PublicVoucherSnapshot {
  id: string;
  code: string;
  name: string;
  discountType: 'percent' | 'amount' | 'freeship';
  discountValue: number;
  minOrderAmount: number;
  happyHourStart?: string;
  happyHourEnd?: string;
  expiresAt?: number | null;
}

export interface PublicTableSnapshot {
  id: string;
  name: string;
  zone?: string;
}

export interface PublicMenuSnapshot {
  storeId: string;
  storeCode: string;
  ownerUid?: string;
  storeName: string;
  storeAddress?: string;
  storePhone?: string;
  logoBase64?: string;
  bank?: BankConfig;
  deliverySettings: DeliverySettings;
  toppings: Array<{ id: string; name: string; price: number; available: boolean }>;
  menuItems: PublicMenuItemSnapshot[];
  vouchers: PublicVoucherSnapshot[];
  tables: PublicTableSnapshot[];
  updatedAt: number;
}

export interface PublicOrderItemLine {
  lineId: string;
  menuItemId: string;
  menuItemName: string;
  category?: string;
  unit?: string;
  basePrice: number;
  quantity: number;
  size: 'S' | 'M' | 'L';
  sugar: string;
  ice: string;
  toppings: SelectedTopping[];
  note: string;
  isDrink: boolean;
  unitPrice: number;
  lineTotal: number;
  checked?: boolean;
}

export interface PublicOrder {
  id: string; // DP-YYMMDD-XXXXXX
  orderCode: string;
  storeId: string;
  storeCode?: string;
  ownerUid?: string;
  activeForStoreId?: string | null;
  active?: boolean;
  storeName: string;
  storePhone?: string;
  fulfillment: PublicOrderFulfillment;
  tableId?: string;
  tableName?: string;
  customerName: string;
  customerPhone: string;
  customerAddress?: string;
  orderNote?: string;
  paymentMethod: PublicOrderPaymentMethod;
  items: PublicOrderItemLine[];
  subtotal: number;
  shippingFee: number;
  voucherCode?: string;
  voucherName?: string;
  discountAmount: number;
  totalAmount: number;
  status: PublicOrderStatus;
  estimatedTimeText?: string;
  acceptedAt?: number;
  deliveringAt?: number;
  completedAt?: number;
  cancelledAt?: number;
  cancelReason?: string;
  shipperName?: string;
  shipperPhone?: string;
  processedBy?: string;
  staffId?: string;
  staffCredentialHash?: string;
  posOrderId?: string;
  rating?: number;
  feedback?: string;
  ratedAt?: number;
  bank?: BankConfig;
  createdAt: number;
  updatedAt: number;
}

export interface StoreSnapshot {
  store: StoreProfile;
  tables: DiningTable[];
  menuItems: MenuItem[];
  promotions: Promotion[];
  customers: CustomerProfile[];
  debts: CustomerDebt[];
  orders: Order[];
  orderItems: OrderItem[];
  ingredients: Ingredient[];
  suppliers: Supplier[];
  purchaseOrders: PurchaseOrder[];
  stockMovements: StockMovement[];
  staff: StaffMember[];
  shifts: CashShift[];
  auditLogs: AuditLog[];
  qrOrders: QrOrder[];
  remoteOrders: PublicOrder[];
  timeLogs: TimeLog[];
  fixedCosts: FixedCostItem[];
  missingRulesCollections?: (
    | 'qr_orders'
    | 'time_logs'
    | 'fixed_costs'
    | 'public_menus'
    | 'remote_orders'
    | 'public_orders'
  )[];
}
