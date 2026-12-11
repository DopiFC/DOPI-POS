import { initializeApp, type FirebaseApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  increment,
  initializeFirestore,
  limit,
  memoryLocalCache,
  onSnapshot,
  orderBy,
  persistentLocalCache,
  persistentMultipleTabManager,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import {
  DEFAULT_CHANNEL_COMMISSIONS,
  DEFAULT_LOYALTY_CONFIG,
  firebaseConfig,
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
  FixedCostItem,
  GuestStoreMenuData,
  Ingredient,
  LicenseKey,
  MenuItem,
  OnlineDeliveryStatus,
  Order,
  OrderItem,
  Promotion,
  PublicMenuSnapshot,
  PublicOrder,
  PublicOrderItemLine,
  PublicOrderStatus,
  PurchaseOrder,
  QrOrder,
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
  TimeLog,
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
  computeRecipeCogs,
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
  resolveDeliverySettings,
  resolveLoyaltyConfig,
  resolveMenuItemPriceForChannel,
  resolveStoreToppings,
} from '../utils/posMath';
import {
  computeDeliveryPricing,
  computeShiftDurationMinutes,
  computeShiftEstimatedPay,
  generatePublicOrderId,
  isValidVietnamPhone,
} from '../utils/posFeatureMath';
import {
  buildPublicMenuSnapshotFromStore,
  getCachedPublicMenuSnapshot,
  setCachedPublicMenuSnapshot,
} from '../utils/publicMenuCache';
import {
  isPermissionError,
  mapFirebaseWritePermissionError,
  type OptionalRuleCollection,
} from '../utils/syncErrors';
import type {
  AddOrderItemPayload,
  AdjustStockPayload,
  AdminOverviewData,
  BulkRestockItemPayload,
  CheckoutOrderPayload,
  CollectDebtPayload,
  CreateOnlineOrderPayload,
  CreatePurchaseOrderPayload,
  DopiBackend,
  SplitAndCheckoutOrderPayload,
  SubmitGuestQrOrderPayload,
  SubmitPublicOrderPayload,
} from './backendTypes';

const STAFF_SESSION_KEY = 'dopi_pos_firebase_staff_session_v2';

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

function normalizeStaffRole(raw?: string): StaffRole {
  return raw === 'cashier' ? 'cashier' : 'order';
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): T {
  return Object.fromEntries(
    Object.entries(obj).filter(([, v]) => v !== undefined)
  ) as T;
}

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => [k, stripUndefinedDeep(v)])
    ) as T;
  }
  return value;
}

const PENDING_STORE_NAME_PREFIX = 'dopi_pos_pending_store_name_';

function savePendingStoreName(uid: string, storeName: string): void {
  try {
    const clean = storeName.trim();
    if (clean) {
      localStorage.setItem(`${PENDING_STORE_NAME_PREFIX}${uid}`, clean);
    }
  } catch {
    // Ignore storage quota issues
  }
}

function consumePendingStoreName(uid: string): string | undefined {
  try {
    const key = `${PENDING_STORE_NAME_PREFIX}${uid}`;
    const val = localStorage.getItem(key)?.trim();
    if (val) {
      localStorage.removeItem(key);
      return val;
    }
  } catch {
    // Ignore storage issues
  }
  return undefined;
}

function mapFirebaseAuthError(err: unknown): Error {
  const code = (err as { code?: string })?.code || '';
  if (code === 'auth/operation-not-allowed' || code === 'auth/configuration-not-found') {
    return new Error('Phương thức Email/Mật khẩu chưa được bật. Vui lòng sử dụng nút "Tiếp tục với Google".');
  }
  if (code === 'auth/email-already-in-use') {
    return new Error('Email này đã được đăng ký. Vui lòng chuyển sang Đăng nhập.');
  }
  if (code === 'auth/invalid-email') {
    return new Error('Địa chỉ email không đúng định dạng. Vui lòng kiểm tra lại.');
  }
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return new Error('Email hoặc mật khẩu không chính xác.');
  }
  if (code === 'auth/weak-password') {
    return new Error('Mật khẩu phải có ít nhất 6 ký tự.');
  }
  if (code === 'auth/too-many-requests') {
    return new Error('Bạn đã gửi yêu cầu quá nhiều lần. Vui lòng đợi vài phút rồi thử lại.');
  }
  if (code === 'auth/popup-closed-by-user') {
    return new Error('Bạn đã đóng cửa sổ đăng nhập Google.');
  }
  return err instanceof Error ? err : new Error('Đăng nhập thất bại. Vui lòng thử lại.');
}

class FirebaseBackend implements DopiBackend {
  readonly mode = 'firebase' as const;
  private app: FirebaseApp | null = null;
  private auth: Auth | null = null;
  private db: Firestore | null = null;
  private connectionTested = false;

  private ensureInit(): { app: FirebaseApp; auth: Auth; db: Firestore } {
    if (!this.app) {
      this.app = initializeApp(firebaseConfig);
      this.auth = getAuth(this.app);
      try {
        this.db = initializeFirestore(
          this.app,
          {
            localCache: persistentLocalCache({
              tabManager: persistentMultipleTabManager(),
            }),
            experimentalForceLongPolling: true,
          },
          firebaseConfig.firestoreDatabaseId
        );
      } catch {
        try {
          this.db = initializeFirestore(
            this.app,
            {
              localCache: memoryLocalCache(),
              experimentalForceLongPolling: true,
            },
            firebaseConfig.firestoreDatabaseId
          );
        } catch {
          this.db = getFirestore(this.app, firebaseConfig.firestoreDatabaseId);
        }
      }
      if (!this.connectionTested) {
        this.connectionTested = true;
        void this.testConnection(this.db);
      }
    }
    return { app: this.app, auth: this.auth!, db: this.db! };
  }

  private async testConnection(db: Firestore, attempt = 0): Promise<void> {
    try {
      await getDocFromServer(doc(db, 'test', 'connection'));
    } catch (error) {
      if (error instanceof Error && error.message.includes('the client is offline')) {
        if (attempt < 1) {
          await new Promise((resolve) => setTimeout(resolve, 2500));
          return this.testConnection(db, attempt + 1);
        }
        console.error('Please check your Firebase configuration.');
      }
    }
  }

  private handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
    const auth = this.auth;
    const errInfo: FirestoreErrorInfo = {
      error: error instanceof Error ? error.message : String(error),
      authInfo: {
        userId: auth?.currentUser?.uid,
        email: auth?.currentUser?.email,
        emailVerified: auth?.currentUser?.emailVerified,
        isAnonymous: auth?.currentUser?.isAnonymous,
        tenantId: auth?.currentUser?.tenantId,
        providerInfo:
          auth?.currentUser?.providerData?.map((provider) => ({
            providerId: provider.providerId,
            email: provider.email,
          })) || [],
      },
      operationType,
      path,
    };
    console.error('Firestore Error: ', JSON.stringify(errInfo));
    throw new Error(JSON.stringify(errInfo));
  }

  private async allocateUniqueStoreCode(db: Firestore): Promise<string> {
    for (let i = 0; i < 10; i++) {
      const candidate = generateStoreCode();
      const existing = await getDoc(doc(db, 'store_codes', candidate));
      if (!existing.exists()) {
        return candidate;
      }
    }
    return `DOPI-${Date.now().toString(36).slice(-4).toUpperCase()}`;
  }

  private async syncStoreCodeIndex(db: Firestore, store: StoreProfile): Promise<void> {
    if (!store.storeCode) return;
    await setDoc(
      doc(db, 'store_codes', store.storeCode),
      {
        storeCode: store.storeCode,
        storeId: store.id,
        storeName: store.name,
        ownerUid: store.ownerUid,
        trialEndsAt: store.trialEndsAt,
        licenseEndsAt: store.licenseEndsAt ?? null,
      },
      { merge: true }
    );
  }

  private async ensureOwnerStore(db: Firestore, user: User, defaultStoreName?: string): Promise<{ storeId: string; storeCode: string }> {
    const q = query(collection(db, 'stores'), where('ownerUid', '==', user.uid));
    let snap;
    try {
      snap = await getDocs(q);
    } catch (err) {
      this.handleFirestoreError(err, OperationType.LIST, 'stores');
    }

    if (!snap.empty) {
      const existingDoc = snap.docs[0];
      const existingStore = existingDoc.data() as StoreProfile;
      let storeCode = existingStore.storeCode;

      if (!storeCode) {
        storeCode = await this.allocateUniqueStoreCode(db);
        const patched: StoreProfile = {
          ...existingStore,
          storeCode,
          channelCommissions: resolveChannelCommissions(existingStore.channelCommissions),
          loyaltyConfig: resolveLoyaltyConfig(existingStore.loyaltyConfig),
        };
        await updateDoc(existingDoc.ref, {
          storeCode,
          channelCommissions: patched.channelCommissions,
          loyaltyConfig: patched.loyaltyConfig,
        });
        await this.syncStoreCodeIndex(db, patched);
      } else {
        // Đảm bảo chỉ mục store_codes luôn đồng bộ
        await this.syncStoreCodeIndex(db, existingStore).catch(() => {});
      }
      return { storeId: existingDoc.id, storeCode };
    }

    const now = Date.now();
    const storeId = `store_${user.uid.slice(0, 12)}`;
    const email = normalizeEmail(user.email || '');
    const storeName = defaultStoreName?.trim() || `${user.displayName || 'Quán'} DOPI POS`;
    const storeCode = await this.allocateUniqueStoreCode(db);

    const store: StoreProfile = {
      id: storeId,
      storeCode,
      name: storeName,
      ownerUid: user.uid,
      ownerEmail: email,
      address: '',
      phone: '',
      receiptFooter: 'Cảm ơn quý khách! Hẹn gặp lại.',
      bank: {
        bankBin: '970422',
        bankShortName: 'MB',
        accountNo: '',
        accountName: storeName.toUpperCase(),
      },
      channelCommissions: { ...DEFAULT_CHANNEL_COMMISSIONS },
      loyaltyConfig: { ...DEFAULT_LOYALTY_CONFIG },
      createdAt: now,
      trialEndsAt: now + TRIAL_DURATION_MS,
      licenseEndsAt: null,
      planLabel: 'Dùng thử 24h · Master Business',
    };

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'stores', storeId), store);
      batch.set(doc(db, 'store_codes', storeCode), {
        storeCode,
        storeId,
        storeName,
        ownerUid: user.uid,
        trialEndsAt: store.trialEndsAt,
        licenseEndsAt: null,
      });
      await batch.commit();
    } catch (err) {
      this.handleFirestoreError(err, OperationType.WRITE, `stores/${storeId}`);
    }
    return { storeId, storeCode };
  }

  async restoreSession(): Promise<AuthSession | null> {
    const { auth, db } = this.ensureInit();

    // 1. Kiểm tra phiên nhân viên lưu cục bộ (KHÔNG dùng signInAnonymously)
    const savedStaff = localStorage.getItem(STAFF_SESSION_KEY);
    if (savedStaff) {
      try {
        const parsed = JSON.parse(savedStaff) as AuthSession;
        const cleanCode = normalizeStoreCode(parsed.storeCode || '');
        if (!cleanCode || !parsed.storeId) {
          localStorage.removeItem(STAFF_SESSION_KEY);
        } else {
          const codeSnap = await getDoc(doc(db, 'store_codes', cleanCode));
          if (!codeSnap.exists()) {
            localStorage.removeItem(STAFF_SESSION_KEY);
          } else {
            const codeData = codeSnap.data() as {
              storeId: string;
              storeCode: string;
              trialEndsAt?: number;
              licenseEndsAt?: number | null;
            };
            const effectiveEnd = Math.max(codeData.trialEndsAt || 0, codeData.licenseEndsAt || 0);
            if (effectiveEnd <= Date.now()) {
              localStorage.removeItem(STAFF_SESSION_KEY);
            } else {
              const hash =
                parsed.staffCredentialHash ||
                hashStaffCredential(parsed.email, parsed.phone || '', codeData.storeId);
              const lookupSnap = await getDoc(doc(db, 'staff_lookup', hash));
              if (
                lookupSnap.exists() &&
                lookupSnap.data().active &&
                lookupSnap.data().storeId === codeData.storeId
              ) {
                const lookupData = lookupSnap.data();
                return {
                  ...parsed,
                  storeId: codeData.storeId,
                  storeCode: codeData.storeCode,
                  staffCredentialHash: hash,
                  role: normalizeStaffRole(lookupData.role),
                  name: lookupData.name || parsed.name,
                  wageType: lookupData.wageType === 'per_shift' ? 'per_shift' : 'hourly',
                  wageRate: Math.max(0, Number(lookupData.wageRate) || 0),
                  isSuperAdmin: false,
                };
              }
              localStorage.removeItem(STAFF_SESSION_KEY);
            }
          }
        }
      } catch {
        localStorage.removeItem(STAFF_SESSION_KEY);
      }
    }

    // 2. Kiểm tra phiên Chủ quán qua Firebase Auth
    const user = await new Promise<User | null>((resolve) => {
      const unsub = onAuthStateChanged(auth, (u) => {
        unsub();
        resolve(u);
      });
    });

    if (!user || user.isAnonymous || !user.email) return null;

    await user.reload().catch(() => {});
    const email = normalizeEmail(user.email);
    const isSuperAdmin = email === normalizeEmail(SUPER_ADMIN_EMAIL);

    // Chặn tạo hồ sơ cửa hàng nếu tài khoản Email/Mật khẩu chưa xác thực email thật
    if (!user.emailVerified) {
      return {
        uid: user.uid,
        email,
        name: user.displayName || email.split('@')[0],
        role: isSuperAdmin ? 'super_admin' : 'owner',
        storeId: '',
        isSuperAdmin,
        emailVerified: false,
      };
    }

    await user.getIdToken(true).catch(() => {});
    const pendingStoreName = consumePendingStoreName(user.uid);
    const { storeId, storeCode } = await this.ensureOwnerStore(db, user, pendingStoreName);

    return {
      uid: user.uid,
      email,
      name: user.displayName || email.split('@')[0],
      role: isSuperAdmin ? 'super_admin' : 'owner',
      storeId,
      storeCode,
      isSuperAdmin,
      emailVerified: true,
    };
  }

  async registerOwner(params: { email: string; password: string; storeName: string; ownerName: string }): Promise<AuthSession> {
    const { auth } = this.ensureInit();
    const email = normalizeEmail(params.email);
    try {
      const cred = await createUserWithEmailAndPassword(auth, email, params.password);
      if (params.ownerName.trim()) {
        await updateProfile(cred.user, { displayName: params.ownerName.trim() });
      }
      localStorage.removeItem(STAFF_SESSION_KEY);
      savePendingStoreName(cred.user.uid, params.storeName);

      // Bắt buộc gửi email xác thực ngay khi đăng ký — chưa tạo store trên Firestore cho tới khi xác nhận email thật
      await sendEmailVerification(cred.user).catch(() => {});

      const isSuperAdmin = email === normalizeEmail(SUPER_ADMIN_EMAIL);
      return {
        uid: cred.user.uid,
        email,
        name: params.ownerName.trim() || email.split('@')[0],
        role: isSuperAdmin ? 'super_admin' : 'owner',
        storeId: '',
        isSuperAdmin,
        emailVerified: Boolean(cred.user.emailVerified),
      };
    } catch (err) {
      throw mapFirebaseAuthError(err);
    }
  }

  async loginOwner(params: { email: string; password: string }): Promise<AuthSession> {
    const { auth, db } = this.ensureInit();
    const email = normalizeEmail(params.email);
    try {
      const cred = await signInWithEmailAndPassword(auth, email, params.password);
      localStorage.removeItem(STAFF_SESSION_KEY);
      await cred.user.reload().catch(() => {});

      const isSuperAdmin = email === normalizeEmail(SUPER_ADMIN_EMAIL);
      if (!cred.user.emailVerified) {
        return {
          uid: cred.user.uid,
          email,
          name: cred.user.displayName || email.split('@')[0],
          role: isSuperAdmin ? 'super_admin' : 'owner',
          storeId: '',
          isSuperAdmin,
          emailVerified: false,
        };
      }

      await cred.user.getIdToken(true).catch(() => {});
      const pendingStoreName = consumePendingStoreName(cred.user.uid);
      const { storeId, storeCode } = await this.ensureOwnerStore(db, cred.user, pendingStoreName);

      return {
        uid: cred.user.uid,
        email,
        name: cred.user.displayName || email.split('@')[0],
        role: isSuperAdmin ? 'super_admin' : 'owner',
        storeId,
        storeCode,
        isSuperAdmin,
        emailVerified: true,
      };
    } catch (err) {
      throw mapFirebaseAuthError(err);
    }
  }

  async loginWithGoogle(): Promise<AuthSession> {
    const { auth, db } = this.ensureInit();
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    try {
      const cred = await signInWithPopup(auth, provider);
      localStorage.removeItem(STAFF_SESSION_KEY);
      const email = normalizeEmail(cred.user.email || '');
      const pendingStoreName = consumePendingStoreName(cred.user.uid);
      const { storeId, storeCode } = await this.ensureOwnerStore(db, cred.user, pendingStoreName);
      const isSuperAdmin = email === normalizeEmail(SUPER_ADMIN_EMAIL);

      return {
        uid: cred.user.uid,
        email,
        name: cred.user.displayName || email.split('@')[0],
        role: isSuperAdmin ? 'super_admin' : 'owner',
        storeId,
        storeCode,
        isSuperAdmin,
        emailVerified: Boolean(cred.user.emailVerified),
      };
    } catch (err) {
      throw mapFirebaseAuthError(err);
    }
  }

  async sendVerificationEmail(): Promise<void> {
    const { auth } = this.ensureInit();
    if (!auth.currentUser) {
      throw new Error('Phiên đăng nhập chưa sẵn sàng.');
    }
    try {
      await sendEmailVerification(auth.currentUser);
    } catch (err) {
      throw mapFirebaseAuthError(err);
    }
  }

  async refreshAuthSession(): Promise<AuthSession | null> {
    const { auth, db } = this.ensureInit();
    const user = auth.currentUser;
    if (!user || user.isAnonymous || !user.email) return null;
    await user.reload();
    await user.getIdToken(true);

    const email = normalizeEmail(user.email);
    const isSuperAdmin = email === normalizeEmail(SUPER_ADMIN_EMAIL);

    if (!user.emailVerified) {
      return {
        uid: user.uid,
        email,
        name: user.displayName || email.split('@')[0],
        role: isSuperAdmin ? 'super_admin' : 'owner',
        storeId: '',
        isSuperAdmin,
        emailVerified: false,
      };
    }

    const pendingStoreName = consumePendingStoreName(user.uid);
    const { storeId, storeCode } = await this.ensureOwnerStore(db, user, pendingStoreName);
    return {
      uid: user.uid,
      email,
      name: user.displayName || email.split('@')[0],
      role: isSuperAdmin ? 'super_admin' : 'owner',
      storeId,
      storeCode,
      isSuperAdmin,
      emailVerified: true,
    };
  }

  async loginStaff(params: { storeCode: string; email: string; phone: string }): Promise<AuthSession> {
    const { db } = this.ensureInit();
    const storeCode = normalizeStoreCode(params.storeCode);
    const email = normalizeEmail(params.email);
    const phone = normalizePhone(params.phone);

    if (!storeCode) {
      throw new Error('Vui lòng nhập ID Quán (VD: DOPI-4829).');
    }
    if (!email || !phone) {
      throw new Error('Vui lòng nhập đầy đủ ID Quán, Email và Số điện thoại nhân viên.');
    }

    // Bước 1: Kiểm tra ID Quán
    let codeSnap;
    try {
      codeSnap = await getDoc(doc(db, 'store_codes', storeCode));
    } catch (err) {
      this.handleFirestoreError(err, OperationType.GET, `store_codes/${storeCode}`);
    }

    if (!codeSnap.exists()) {
      throw new Error('ID Quán không tồn tại, vui lòng kiểm tra lại.');
    }

    const codeData = codeSnap.data() as {
      storeId: string;
      storeCode: string;
      storeName?: string;
      trialEndsAt?: number;
      licenseEndsAt?: number | null;
    };

    // Bước 2: Kiểm tra hạn gói Dùng thử 24h hoặc Master Business
    const effectiveEnd = Math.max(codeData.trialEndsAt || 0, codeData.licenseEndsAt || 0);
    if (effectiveEnd <= Date.now()) {
      throw new Error('Quán đã hết hạn gói dịch vụ, vui lòng liên hệ chủ quán gia hạn.');
    }

    // Bước 3: Tra cứu chính xác cặp Email + SĐT thuộc đúng storeId (không cần signInAnonymously)
    const scopedHash = hashStaffCredential(email, phone, codeData.storeId);
    let matchedHash = scopedHash;
    let snap;
    try {
      snap = await getDoc(doc(db, 'staff_lookup', scopedHash));
      if (!snap.exists()) {
        // Fallback tương thích ngược cho tài khoản nhân viên tạo trước bản nâng cấp
        const legacyHash = hashStaffCredential(email, phone);
        const legacySnap = await getDoc(doc(db, 'staff_lookup', legacyHash));
        if (legacySnap.exists() && legacySnap.data().storeId === codeData.storeId) {
          snap = legacySnap;
          matchedHash = legacyHash;
        }
      }
    } catch (err) {
      this.handleFirestoreError(err, OperationType.GET, `staff_lookup/${scopedHash}`);
    }

    if (!snap.exists() || snap.data().storeId !== codeData.storeId) {
      throw new Error('Email hoặc Số điện thoại không khớp với nhân viên thuộc quán này.');
    }

    const data = snap.data();
    if (!data.active) {
      throw new Error('Tài khoản nhân viên đang bị tạm khóa bởi Chủ quán.');
    }

    const session: AuthSession = {
      uid: data.staffId,
      email,
      name: data.name,
      phone,
      role: normalizeStaffRole(data.role),
      storeId: codeData.storeId,
      storeCode: codeData.storeCode,
      staffCredentialHash: matchedHash,
      wageType: data.wageType === 'per_shift' ? 'per_shift' : 'hourly',
      wageRate: Math.max(0, Number(data.wageRate) || 0),
      isSuperAdmin: false,
    };
    localStorage.setItem(STAFF_SESSION_KEY, JSON.stringify(session));
    return session;
  }

  watchStaffAccess(session: AuthSession, onRevoked: (reason: string) => void): () => void {
    if (session.role === 'owner' || session.role === 'super_admin') {
      return () => {};
    }
    const { db } = this.ensureInit();
    const hash =
      session.staffCredentialHash ||
      hashStaffCredential(session.email, session.phone || '', session.storeId);

    const unsubStaff = onSnapshot(
      doc(db, 'staff_lookup', hash),
      (snap) => {
        if (!snap.exists()) {
          localStorage.removeItem(STAFF_SESSION_KEY);
          onRevoked('Tài khoản nhân viên của bạn đã bị Chủ quán xóa khỏi hệ thống.');
          return;
        }
        const data = snap.data();
        if (!data.active) {
          localStorage.removeItem(STAFF_SESSION_KEY);
          onRevoked('Tài khoản nhân viên của bạn vừa bị Chủ quán tạm khóa quyền truy cập.');
        }
      },
      () => {
        // Không làm treo phiên nếu tạm mất mạng
      }
    );

    const unsubStoreCode = session.storeCode
      ? onSnapshot(
          doc(db, 'store_codes', normalizeStoreCode(session.storeCode)),
          (snap) => {
            if (!snap.exists()) return;
            const data = snap.data() as { trialEndsAt?: number; licenseEndsAt?: number | null };
            const effectiveEnd = Math.max(data.trialEndsAt || 0, data.licenseEndsAt || 0);
            if (effectiveEnd <= Date.now()) {
              localStorage.removeItem(STAFF_SESSION_KEY);
              onRevoked('Quán đã hết hạn gói dịch vụ, vui lòng liên hệ chủ quán gia hạn.');
            }
          },
          () => {}
        )
      : () => {};

    return () => {
      unsubStaff();
      unsubStoreCode();
    };
  }

  async logout(): Promise<void> {
    const { auth } = this.ensureInit();
    localStorage.removeItem(STAFF_SESSION_KEY);
    if (auth.currentUser) {
      await signOut(auth).catch(() => {});
    }
  }

  subscribeStore(
    storeId: string,
    onData: (snapshot: StoreSnapshot) => void,
    onError?: (err: Error) => void,
    role: UserRole = 'owner',
    staffId?: string
  ): () => void {
    const { db } = this.ensureInit();
    let store: StoreProfile | null = null;
    let tables: DiningTable[] = [];
    let menuItems: MenuItem[] = [];
    let promotions: Promotion[] = [];
    let customers: CustomerProfile[] = [];
    let debts: CustomerDebt[] = [];
    let orders: Order[] = [];
    let orderItems: OrderItem[] = [];
    let ingredients: Ingredient[] = [];
    let suppliers: Supplier[] = [];
    let purchaseOrders: PurchaseOrder[] = [];
    let stockMovements: StockMovement[] = [];
    let staff: StaffMember[] = [];
    let shifts: CashShift[] = [];
    let auditLogs: AuditLog[] = [];
    let qrOrders: QrOrder[] = [];
    let remoteOrders: PublicOrder[] = [];
    let timeLogs: TimeLog[] = [];
    let fixedCosts: FixedCostItem[] = [];
    const missingRules = new Set<OptionalRuleCollection>();

    let disposed = false;
    let hasEmittedInitial = false;
    let didCheckPublicMenuBackfill = false;
    let emitTimer: ReturnType<typeof setTimeout> | null = null;
    const ready = {
      store: false,
      tables: false,
      orders: false,
      orderItems: false,
    };

    const flushEmit = () => {
      emitTimer = null;
      if (disposed || !store) return;
      if (!ready.store || !ready.tables || !ready.orders || !ready.orderItems) return;
      hasEmittedInitial = true;
      onData({
        store: {
          ...store,
          channelCommissions: resolveChannelCommissions(store.channelCommissions),
          loyaltyConfig: resolveLoyaltyConfig(store.loyaltyConfig),
          toppings: resolveStoreToppings(store.toppings),
          deliverySettings: resolveDeliverySettings(store.deliverySettings),
        },
        tables: [...tables].sort((a, b) => a.name.localeCompare(b.name, 'vi')),
        menuItems: menuItems.map((m) => ({ ...m, isPinned: Boolean(m.isPinned) })),
        promotions: [...promotions].sort((a, b) => b.createdAt - a.createdAt),
        customers: [...customers].sort((a, b) => b.points - a.points),
        debts: [...debts].sort((a, b) => b.createdAt - a.createdAt),
        orders: [...orders].sort((a, b) => b.createdAt - a.createdAt),
        orderItems: [...orderItems].sort((a, b) => a.orderedAt - b.orderedAt),
        ingredients: [...ingredients],
        suppliers: [...suppliers].sort((a, b) => b.createdAt - a.createdAt),
        purchaseOrders: [...purchaseOrders].sort((a, b) => b.createdAt - a.createdAt),
        stockMovements: [...stockMovements].sort((a, b) => b.createdAt - a.createdAt),
        staff: [...staff],
        shifts: [...shifts].sort((a, b) => b.openedAt - a.openedAt),
        auditLogs: [...auditLogs].sort((a, b) => b.createdAt - a.createdAt),
        qrOrders: [...qrOrders].sort((a, b) => a.createdAt - b.createdAt),
        remoteOrders: [...remoteOrders].sort((a, b) => b.createdAt - a.createdAt),
        timeLogs: [...timeLogs].sort((a, b) => b.checkIn - a.checkIn),
        fixedCosts: [...fixedCosts],
        missingRulesCollections: Array.from(missingRules),
      });

      if (isOwnerLike && !didCheckPublicMenuBackfill) {
        didCheckPublicMenuBackfill = true;
        void getDoc(doc(db, 'public_menus', storeId))
          .then((snap) => {
            if (!snap.exists() && !disposed) {
              return this.syncPublicMenuSnapshot(storeId).catch(() => undefined);
            }
            return undefined;
          })
          .catch(() => undefined);
      }
    };

    // Hydration barrier + 60ms coalesced batching so burst writes from multiple staff devices stay smooth
    const emit = () => {
      if (disposed || !store) return;
      if (!ready.store || !ready.tables || !ready.orders || !ready.orderItems) return;
      if (!hasEmittedInitial) {
        flushEmit();
        return;
      }
      if (emitTimer !== null) return;
      emitTimer = setTimeout(flushEmit, 60);
    };

    const handleErr = (path: string, operation: OperationType) => (err: Error) => {
      try {
        this.handleFirestoreError(err, operation, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : err);
      }
    };

    const handleOptionalErr =
      (col: OptionalRuleCollection, path: string, resetSlice: () => void) => (err: Error) => {
        resetSlice();
        if (isPermissionError(err)) {
          missingRules.add(col);
          console.warn(
            `[DOPI POS] Phân hệ "${col}" (${path}) chưa có quyền Firestore Rules trên database "${firebaseConfig.firestoreDatabaseId}". Hãy Publish firestore.rules mới trong Firebase Console.`
          );
          emit();
          return;
        }
        emit();
        handleErr(path, OperationType.LIST)(err);
      };

    const isOwnerLike = role === 'owner' || role === 'super_admin';

    // Luồng vận hành thực tế cho cả Chủ quán và Thiết bị nhân viên (không cần Anonymous Auth)
    const unsubs: Array<() => void> = [
      onSnapshot(
        doc(db, 'stores', storeId),
        (s) => {
          if (s.exists()) {
            store = s.data() as StoreProfile;
            ready.store = true;
            emit();
          }
        },
        handleErr(`stores/${storeId}`, OperationType.GET)
      ),
      onSnapshot(
        collection(db, 'stores', storeId, 'tables'),
        (s) => {
          tables = s.docs.map((d) => d.data() as DiningTable);
          ready.tables = true;
          emit();
        },
        handleErr(`stores/${storeId}/tables`, OperationType.LIST)
      ),
      onSnapshot(
        collection(db, 'stores', storeId, 'menu_items'),
        (s) => {
          menuItems = s.docs.map((d) => d.data() as MenuItem);
          emit();
        },
        handleErr(`stores/${storeId}/menu_items`, OperationType.LIST)
      ),
      onSnapshot(
        collection(db, 'stores', storeId, 'promotions'),
        (s) => {
          promotions = s.docs.map((d) => d.data() as Promotion);
          emit();
        },
        handleErr(`stores/${storeId}/promotions`, OperationType.LIST)
      ),
      onSnapshot(
        query(collection(db, 'stores', storeId, 'orders'), orderBy('createdAt', 'desc'), limit(400)),
        (s) => {
          orders = s.docs.map((d) => {
            const raw = d.data() as Order;
            return {
              ...raw,
              channel: raw.channel || 'dine_in',
              platformFeePercent: raw.platformFeePercent || 0,
              platformFeeAmount: raw.platformFeeAmount || 0,
            };
          });
          ready.orders = true;
          emit();
        },
        handleErr(`stores/${storeId}/orders`, OperationType.LIST)
      ),
      onSnapshot(
        query(collection(db, 'stores', storeId, 'order_items'), orderBy('orderedAt', 'desc'), limit(1200)),
        (s) => {
          orderItems = s.docs.map((d) => {
            const raw = d.data() as OrderItem;
            return {
              ...raw,
              prepared: Boolean(raw.prepared),
              status: isItemCancelled(raw) ? 'cancelled' : 'active',
            };
          });
          ready.orderItems = true;
          emit();
        },
        handleErr(`stores/${storeId}/order_items`, OperationType.LIST)
      ),
      onSnapshot(
        query(collection(db, 'stores', storeId, 'qr_orders'), orderBy('createdAt', 'desc'), limit(60)),
        (s) => {
          missingRules.delete('qr_orders');
          qrOrders = s.docs.map((d) => d.data() as QrOrder);
          emit();
        },
        handleOptionalErr('qr_orders', `stores/${storeId}/qr_orders`, () => {
          qrOrders = [];
        })
      ),
      onSnapshot(
        query(collection(db, 'stores', storeId, 'remote_orders'), where('active', '==', true), limit(50)),
        (s) => {
          missingRules.delete('remote_orders');
          remoteOrders = s.docs.map((d) => d.data() as PublicOrder);
          emit();
        },
        handleOptionalErr('remote_orders', `stores/${storeId}/remote_orders`, () => {
          remoteOrders = [];
        })
      ),
    ];

    if (!isOwnerLike && staffId) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'stores', storeId, 'time_logs'), where('staffId', '==', staffId), limit(60)),
          (s) => {
            missingRules.delete('time_logs');
            timeLogs = s.docs.map((d) => d.data() as TimeLog);
            emit();
          },
          handleOptionalErr('time_logs', `stores/${storeId}/time_logs`, () => {
            timeLogs = [];
          })
        )
      );
    }

    // CRM & Công nợ: Chủ quán & Thu ngân
    if (isOwnerLike || role === 'cashier') {
      unsubs.push(
        onSnapshot(
          collection(db, 'stores', storeId, 'customers'),
          (s) => {
            customers = s.docs.map((d) => d.data() as CustomerProfile);
            emit();
          },
          handleErr(`stores/${storeId}/customers`, OperationType.LIST)
        ),
        onSnapshot(
          collection(db, 'stores', storeId, 'debts'),
          (s) => {
            debts = s.docs.map((d) => d.data() as CustomerDebt);
            emit();
          },
          handleErr(`stores/${storeId}/debts`, OperationType.LIST)
        )
      );
    }

    // Dữ liệu tài chính/nhạy cảm CHỈ đồng bộ cho Chủ quán (được bảo vệ bởi Firebase Auth + Firestore Rules)
    if (isOwnerLike) {
      unsubs.push(
        onSnapshot(
          collection(db, 'stores', storeId, 'ingredients'),
          (s) => {
            ingredients = s.docs.map((d) => d.data() as Ingredient);
            emit();
          },
          handleErr(`stores/${storeId}/ingredients`, OperationType.LIST)
        ),
        onSnapshot(
          collection(db, 'stores', storeId, 'shifts'),
          (s) => {
            shifts = s.docs.map((d) => d.data() as CashShift);
            emit();
          },
          handleErr(`stores/${storeId}/shifts`, OperationType.LIST)
        ),
        onSnapshot(
          collection(db, 'stores', storeId, 'suppliers'),
          (s) => {
            suppliers = s.docs.map((d) => d.data() as Supplier);
            emit();
          },
          handleErr(`stores/${storeId}/suppliers`, OperationType.LIST)
        ),
        onSnapshot(
          collection(db, 'stores', storeId, 'purchase_orders'),
          (s) => {
            purchaseOrders = s.docs.map((d) => d.data() as PurchaseOrder);
            emit();
          },
          handleErr(`stores/${storeId}/purchase_orders`, OperationType.LIST)
        ),
        onSnapshot(
          query(collection(db, 'stores', storeId, 'stock_movements'), orderBy('createdAt', 'desc'), limit(300)),
          (s) => {
            stockMovements = s.docs.map((d) => d.data() as StockMovement);
            emit();
          },
          handleErr(`stores/${storeId}/stock_movements`, OperationType.LIST)
        ),
        onSnapshot(
          collection(db, 'stores', storeId, 'staff'),
          (s) => {
            staff = s.docs.map((d) => {
              const raw = d.data() as StaffMember;
              return {
                ...raw,
                role: normalizeStaffRole(raw.role),
                wageType: raw.wageType === 'per_shift' ? 'per_shift' : 'hourly',
                wageRate: Math.max(0, Number(raw.wageRate) || 0),
              };
            });
            emit();
          },
          handleErr(`stores/${storeId}/staff`, OperationType.LIST)
        ),
        onSnapshot(
          query(collection(db, 'stores', storeId, 'time_logs'), orderBy('checkIn', 'desc'), limit(300)),
          (s) => {
            missingRules.delete('time_logs');
            timeLogs = s.docs.map((d) => d.data() as TimeLog);
            emit();
          },
          handleOptionalErr('time_logs', `stores/${storeId}/time_logs`, () => {
            timeLogs = [];
          })
        ),
        onSnapshot(
          collection(db, 'stores', storeId, 'fixed_costs'),
          (s) => {
            missingRules.delete('fixed_costs');
            fixedCosts = s.docs.map((d) => d.data() as FixedCostItem);
            emit();
          },
          handleOptionalErr('fixed_costs', `stores/${storeId}/fixed_costs`, () => {
            fixedCosts = [];
          })
        ),
        onSnapshot(
          query(collection(db, 'stores', storeId, 'audit_logs'), orderBy('createdAt', 'desc'), limit(200)),
          (s) => {
            auditLogs = s.docs.map((d) => d.data() as AuditLog);
            emit();
          },
          handleErr(`stores/${storeId}/audit_logs`, OperationType.LIST)
        )
      );
    }

    return () => {
      disposed = true;
      if (emitTimer !== null) {
        clearTimeout(emitTimer);
        emitTimer = null;
      }
      unsubs.forEach((u) => u());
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
        | 'deliverySettings'
      >
    >
  ): Promise<void> {
    const { db } = this.ensureInit();
    try {
      const storeRef = doc(db, 'stores', storeId);
      const normalizedPatch: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(patch)) {
        if (v === undefined) continue;
        if (k === 'toppings' && Array.isArray(v)) {
          normalizedPatch[k] = resolveStoreToppings(v as StoreProfile['toppings']);
        } else if (k === 'loyaltyConfig' && v && typeof v === 'object') {
          normalizedPatch[k] = resolveLoyaltyConfig(v as StoreProfile['loyaltyConfig']);
        } else if (k === 'deliverySettings' && v && typeof v === 'object') {
          normalizedPatch[k] = resolveDeliverySettings(v as StoreProfile['deliverySettings']);
        } else {
          normalizedPatch[k] = v;
        }
      }
      await updateDoc(storeRef, normalizedPatch);
      if (patch.name) {
        const snap = await getDoc(storeRef);
        const store = snap.data() as StoreProfile | undefined;
        if (store?.storeCode) {
          await updateDoc(doc(db, 'store_codes', store.storeCode), { storeName: patch.name }).catch(() => {});
        }
      }
      await this.syncPublicMenuSnapshot(storeId).catch(() => {});
    } catch (err) {
      this.handleFirestoreError(err, OperationType.UPDATE, `stores/${storeId}`);
    }
  }

  async saveTable(storeId: string, table: Omit<DiningTable, 'status' | 'activeOrderId' | 'openedAt'> & Partial<DiningTable>): Promise<void> {
    const { db } = this.ensureInit();
    const id = table.id || generateId('tbl');
    try {
      await setDoc(
        doc(db, 'stores', storeId, 'tables', id),
        {
          id,
          name: table.name,
          zone: table.zone,
          seats: table.seats,
          status: table.status || 'available',
          activeOrderId: table.activeOrderId ?? null,
          openedAt: table.openedAt ?? null,
        } satisfies DiningTable,
        { merge: true }
      );
      await this.syncPublicMenuSnapshot(storeId).catch(() => {});
    } catch (err) {
      this.handleFirestoreError(err, OperationType.WRITE, `stores/${storeId}/tables/${id}`);
    }
  }

  async deleteTable(storeId: string, tableId: string): Promise<void> {
    const { db } = this.ensureInit();
    const ref = doc(db, 'stores', storeId, 'tables', tableId);
    const snap = await getDoc(ref);
    const table = snap.data() as DiningTable | undefined;
    if (table?.activeOrderId) {
      throw new Error('Không thể xóa bàn đang có khách phục vụ.');
    }
    try {
      await deleteDoc(ref);
      await this.syncPublicMenuSnapshot(storeId).catch(() => {});
    } catch (err) {
      this.handleFirestoreError(err, OperationType.DELETE, `stores/${storeId}/tables/${tableId}`);
    }
  }

  async addOrderItem(storeId: string, payload: AddOrderItemPayload): Promise<{ order: Order; item: OrderItem }> {
    const { db } = this.ensureInit();
    const tableRef = doc(db, 'stores', storeId, 'tables', payload.tableId);
    const itemId = generateId('item');
    const itemRef = doc(db, 'stores', storeId, 'order_items', itemId);

    return runTransaction(db, async (tx) => {
      const tableSnap = await tx.get(tableRef);
      if (!tableSnap.exists()) throw new Error('Không tìm thấy bàn.');
      const table = tableSnap.data() as DiningTable;
      const now = Date.now();

      let order: Order | null = null;
      let orderRef;

      if (table.activeOrderId) {
        const candidateRef = doc(db, 'stores', storeId, 'orders', table.activeOrderId);
        const orderSnap = await tx.get(candidateRef);
        if (orderSnap.exists()) {
          const existingOrd = orderSnap.data() as Order;
          if (existingOrd.status === 'open' || existingOrd.status === 'waiting_payment') {
            orderRef = candidateRef;
            order = existingOrd;
          }
        }
      }

      if (!order || !orderRef) {
        const orderId = generateId('ord');
        orderRef = doc(db, 'stores', storeId, 'orders', orderId);
        const defaultChannel: SalesChannel =
          payload.channel || (table.zone === 'Mang về' ? 'takeaway' : 'dine_in');
        order = {
          id: orderId,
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
        tx.update(tableRef, {
          activeOrderId: orderId,
          status: 'serving',
          openedAt: now,
        });
      }

      const itemRaw: OrderItem = {
        id: itemId,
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
      const item = Object.fromEntries(
        Object.entries(itemRaw).filter(([, v]) => v !== undefined)
      ) as OrderItem;

      const addedSubtotal = item.unitPrice * item.quantity;
      const addedCogs = item.unitCogs * item.quantity;
      order.subtotal += addedSubtotal;
      order.totalCogs += addedCogs;
      order.totalAmount = Math.max(0, order.subtotal - order.discountAmount) + order.vatAmount;

      tx.set(orderRef, order);
      tx.set(itemRef, item);

      return { order, item };
    });
  }

  async updateOrderItemQuantity(storeId: string, orderItemId: string, newQuantity: number): Promise<void> {
    const { db } = this.ensureInit();
    const qty = Math.max(1, Math.round(newQuantity));
    const itemRef = doc(db, 'stores', storeId, 'order_items', orderItemId);
    const snap = await getDoc(itemRef);
    if (!snap.exists()) return;
    const item = snap.data() as OrderItem;
    if (isItemCancelled(item)) return;
    const diff = qty - item.quantity;
    if (diff === 0) return;

    const orderRef = doc(db, 'stores', storeId, 'orders', item.orderId);
    await runTransaction(db, async (tx) => {
      const oSnap = await tx.get(orderRef);
      tx.update(itemRef, { quantity: qty, updatedAt: Date.now() });
      if (oSnap.exists()) {
        const order = oSnap.data() as Order;
        const nextSub = Math.max(0, order.subtotal + diff * item.unitPrice);
        const nextCogs = Math.max(0, order.totalCogs + diff * item.unitCogs);
        tx.update(orderRef, {
          subtotal: nextSub,
          totalCogs: nextCogs,
          totalAmount: Math.max(0, nextSub - order.discountAmount) + order.vatAmount,
        });
      }
    });
  }

  async toggleOrderItemPrepared(storeId: string, orderItemId: string, prepared: boolean): Promise<void> {
    const { db } = this.ensureInit();
    await updateDoc(doc(db, 'stores', storeId, 'order_items', orderItemId), {
      prepared: Boolean(prepared),
      updatedAt: Date.now(),
    });
  }

  async cancelOrderItem(
    storeId: string,
    orderItemId: string,
    actor: AuthSession,
    reason?: string
  ): Promise<void> {
    const { db } = this.ensureInit();
    const itemRef = doc(db, 'stores', storeId, 'order_items', orderItemId);
    const snap = await getDoc(itemRef);
    if (!snap.exists()) return;
    const item = snap.data() as OrderItem;
    if (isItemCancelled(item)) return;

    const orderRef = doc(db, 'stores', storeId, 'orders', item.orderId);
    const now = Date.now();
    await runTransaction(db, async (tx) => {
      const oSnap = await tx.get(orderRef);
      tx.update(itemRef, { status: 'cancelled', kdsStatus: 'cancelled', updatedAt: now });
      if (oSnap.exists()) {
        const order = oSnap.data() as Order;
        const nextSub = Math.max(0, order.subtotal - item.unitPrice * item.quantity);
        const nextCogs = Math.max(0, order.totalCogs - item.unitCogs * item.quantity);
        tx.update(orderRef, {
          subtotal: nextSub,
          totalCogs: nextCogs,
          totalAmount: Math.max(0, nextSub - order.discountAmount) + order.vatAmount,
        });
      }
    });

    const logId = generateId('log');
    await setDoc(doc(db, 'stores', storeId, 'audit_logs', logId), {
      id: logId,
      action: 'cancel_item',
      actorName: actor.name,
      actorRole: actor.role,
      details: `Hủy ${item.quantity}x ${item.menuItemName} tại ${item.tableName}${reason ? ` — Lý do: ${reason}` : ''}`,
      amountImpact: -(item.unitPrice * item.quantity),
      createdAt: now,
    } satisfies AuditLog).catch(() => {});
  }

  async updateOrderChannel(
    storeId: string,
    orderId: string,
    channel: SalesChannel,
    platformFeePercent: number
  ): Promise<void> {
    const { db } = this.ensureInit();
    const ref = doc(db, 'stores', storeId, 'orders', orderId);
    const [snap, itemsSnap, menuSnap] = await Promise.all([
      getDoc(ref),
      getDocs(query(collection(db, 'stores', storeId, 'order_items'), where('orderId', '==', orderId))),
      getDocs(collection(db, 'stores', storeId, 'menu_items')),
    ]);
    if (!snap.exists()) return;
    const order = snap.data() as Order;
    const menuMap = new Map(menuSnap.docs.map((d) => [d.id, d.data() as MenuItem]));
    const now = Date.now();
    const batch = writeBatch(db);
    const updatedItems: OrderItem[] = [];

    for (const d of itemsSnap.docs) {
      const it = d.data() as OrderItem;
      if (isItemCancelled(it)) {
        updatedItems.push(it);
        continue;
      }
      const menuItem = menuMap.get(it.menuItemId);
      if (menuItem) {
        const nextBase = resolveMenuItemPriceForChannel(menuItem, channel);
        const nextUnit = computeItemUnitPrice(nextBase, it.size, menuItem.isDrink, it.toppings || []);
        if (nextBase !== it.basePrice || nextUnit !== it.unitPrice) {
          batch.update(d.ref, {
            basePrice: nextBase,
            unitPrice: nextUnit,
            updatedAt: now,
          });
          updatedItems.push({ ...it, basePrice: nextBase, unitPrice: nextUnit, updatedAt: now });
          continue;
        }
      }
      updatedItems.push(it);
    }

    const totals = computeOrderTotals({
      items: updatedItems,
      discountType: order.discountType,
      discountValue: order.discountValue,
      vatPercent: order.vatPercent,
      pointsDiscount: order.pointsDiscount || 0,
      platformFeePercent,
    });

    batch.update(ref, {
      channel,
      platformFeePercent,
      platformFeeAmount: totals.platformFeeAmount,
      subtotal: totals.subtotal,
      discountAmount: totals.discountAmount,
      vatAmount: totals.vatAmount,
      totalAmount: totals.totalAmount,
      totalCogs: totals.totalCogs,
    });
    await batch.commit();
  }

  async setTableWaitingPayment(storeId: string, tableId: string, orderId: string, status: TableStatus): Promise<void> {
    const { db } = this.ensureInit();
    const batch = writeBatch(db);
    batch.update(doc(db, 'stores', storeId, 'tables', tableId), { status });
    batch.update(doc(db, 'stores', storeId, 'orders', orderId), {
      status: status === 'waiting_payment' ? 'waiting_payment' : 'open',
    });
    await batch.commit();
  }

  async transferTable(storeId: string, fromTableId: string, toTableId: string, actor: AuthSession): Promise<void> {
    const { db } = this.ensureInit();
    const fromSnap = await getDoc(doc(db, 'stores', storeId, 'tables', fromTableId));
    const toSnap = await getDoc(doc(db, 'stores', storeId, 'tables', toTableId));
    if (!fromSnap.exists() || !toSnap.exists()) throw new Error('Không tìm thấy bàn.');
    const from = fromSnap.data() as DiningTable;
    const to = toSnap.data() as DiningTable;
    if (!from.activeOrderId || to.activeOrderId) throw new Error('Không thể chuyển sang bàn đang có khách.');

    const itemsSnap = await getDocs(
      query(collection(db, 'stores', storeId, 'order_items'), where('orderId', '==', from.activeOrderId))
    );

    const batch = writeBatch(db);
    batch.update(doc(db, 'stores', storeId, 'orders', from.activeOrderId), { tableId: to.id, tableName: to.name });
    itemsSnap.docs.forEach((d) => batch.update(d.ref, { tableId: to.id, tableName: to.name }));
    batch.update(doc(db, 'stores', storeId, 'tables', to.id), {
      activeOrderId: from.activeOrderId,
      status: from.status,
      openedAt: from.openedAt,
    });
    batch.update(doc(db, 'stores', storeId, 'tables', from.id), {
      activeOrderId: null,
      status: 'available',
      openedAt: null,
    });
    const logId = generateId('log');
    batch.set(doc(db, 'stores', storeId, 'audit_logs', logId), {
      id: logId,
      action: 'table_transfer',
      actorName: actor.name,
      actorRole: actor.role,
      details: `Chuyển đơn từ ${from.name} sang ${to.name}`,
      amountImpact: 0,
      createdAt: Date.now(),
    } satisfies AuditLog);
    await batch.commit();
  }

  async mergeTables(storeId: string, sourceTableId: string, targetTableId: string, actor: AuthSession): Promise<void> {
    const { db } = this.ensureInit();
    const srcSnap = await getDoc(doc(db, 'stores', storeId, 'tables', sourceTableId));
    const dstSnap = await getDoc(doc(db, 'stores', storeId, 'tables', targetTableId));
    const src = srcSnap.data() as DiningTable;
    const dst = dstSnap.data() as DiningTable;
    if (!src?.activeOrderId || !dst?.activeOrderId) throw new Error('Cả 2 bàn đều cần có đơn đang phục vụ.');

    const itemsSnap = await getDocs(
      query(collection(db, 'stores', storeId, 'order_items'), where('orderId', '==', src.activeOrderId))
    );

    const batch = writeBatch(db);
    itemsSnap.docs.forEach((d) =>
      batch.update(d.ref, { orderId: dst.activeOrderId, tableId: dst.id, tableName: dst.name })
    );
    batch.update(doc(db, 'stores', storeId, 'orders', src.activeOrderId), { status: 'cancelled' });
    batch.update(doc(db, 'stores', storeId, 'tables', src.id), {
      activeOrderId: null,
      status: 'available',
      openedAt: null,
    });
    const logId = generateId('log');
    batch.set(doc(db, 'stores', storeId, 'audit_logs', logId), {
      id: logId,
      action: 'table_merge',
      actorName: actor.name,
      actorRole: actor.role,
      details: `Gộp bàn ${src.name} vào ${dst.name}`,
      amountImpact: 0,
      createdAt: Date.now(),
    } satisfies AuditLog);
    await batch.commit();
  }

  async checkoutOrder(storeId: string, payload: CheckoutOrderPayload): Promise<Order> {
    const { auth, db } = this.ensureInit();
    const isOwnerSignedIn = Boolean(auth.currentUser && !auth.currentUser.isAnonymous);

    const orderRef = doc(db, 'stores', storeId, 'orders', payload.orderId);
    const [orderDocSnap, storeSnap, itemsSnap, menuSnap] = await Promise.all([
      getDoc(orderRef),
      getDoc(doc(db, 'stores', storeId)),
      getDocs(query(collection(db, 'stores', storeId, 'order_items'), where('orderId', '==', payload.orderId))),
      getDocs(collection(db, 'stores', storeId, 'menu_items')),
    ]);

    if (!orderDocSnap.exists()) throw new Error('Không tìm thấy đơn hàng.');
    const existingOrder = orderDocSnap.data() as Order;
    const storeProfile = storeSnap.data() as StoreProfile | undefined;
    const loyaltyCfg = resolveLoyaltyConfig(storeProfile?.loyaltyConfig);

    const items = itemsSnap.docs.map((d) => d.data() as OrderItem);
    const menuItems = menuSnap.docs.map((d) => d.data() as MenuItem);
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
    }

    // Atomic checkout transaction prevents double-payment when 2 cashiers click Pay simultaneously
    const tableRef = doc(db, 'stores', storeId, 'tables', payload.tableId);
    const cleanOrder = await runTransaction(db, async (tx) => {
      const liveOrderSnap = await tx.get(orderRef);
      if (!liveOrderSnap.exists()) throw new Error('Không tìm thấy đơn hàng.');
      const liveOrder = liveOrderSnap.data() as Order;
      if (liveOrder.status === 'paid') {
        throw new Error('Hóa đơn này đã được thanh toán trên một thiết bị khác.');
      }
      if (liveOrder.status === 'cancelled') {
        throw new Error('Hóa đơn này đã bị hủy trên một thiết bị khác.');
      }

      const nextOrder: Order = {
        ...liveOrder,
        channel: payload.channel,
        platformFeePercent: payload.platformFeePercent,
        platformFeeAmount: totals.platformFeeAmount,
        subtotal: totals.subtotal,
        discountType: payload.discountType,
        discountValue: payload.discountValue,
        discountAmount: totals.discountAmount,
        promotionCode: payload.promotionCode || undefined,
        promotionName: payload.promotionName || undefined,
        pointsRedeemed: pointsRedeemed || undefined,
        pointsDiscount: totals.pointsDiscount || undefined,
        pointsEarned: pointsEarned || undefined,
        loyaltyRewardId: payload.loyaltyRewardId || undefined,
        loyaltyRewardName: payload.loyaltyRewardName || undefined,
        customerId: payload.customerId || normCustPhone || undefined,
        customerPhone: normCustPhone || undefined,
        customerName: payload.customerName?.trim() || undefined,
        orderNote: payload.orderNote?.trim() || undefined,
        orderType: liveOrder.orderType || 'pos',
        debtId,
        vatPercent: payload.vatPercent,
        vatAmount: totals.vatAmount,
        totalAmount: totals.totalAmount,
        totalCogs: totals.totalCogs,
        paymentMethod: payload.paymentMethod,
        cashPaid: payload.paymentMethod === 'debt' ? 0 : payload.cashPaid,
        transferPaid: payload.paymentMethod === 'debt' ? 0 : payload.transferPaid,
        changeGiven: payload.paymentMethod === 'debt' ? 0 : payload.changeGiven,
        status: 'paid',
        paidByName: payload.actor.name,
        paidAt: now,
      };
      const cleaned = Object.fromEntries(
        Object.entries(nextOrder).filter(([, v]) => v !== undefined)
      ) as unknown as Order;

      tx.set(orderRef, cleaned);
      tx.update(tableRef, {
        status: 'available',
        activeOrderId: null,
        openedAt: null,
      });
      return cleaned;
    });

    // Secondary financial/CRM/stock effects batched with atomic increments where shared
    const batch = writeBatch(db);

    if (normCustPhone) {
      const custRef = doc(db, 'stores', storeId, 'customers', normCustPhone);
      const custSnap = await getDoc(custRef).catch(() => null);
      if (custSnap?.exists()) {
        const existingCust = custSnap.data() as CustomerProfile;
        const netPointDelta = pointsEarned - Math.min(existingCust.points || 0, pointsRedeemed);
        batch.update(custRef, {
          name: payload.customerName?.trim() || existingCust.name,
          points: Math.max(0, (existingCust.points || 0) + netPointDelta),
          totalSpent: increment(totals.totalAmount),
          visitCount: increment(1),
          lastVisitAt: now,
        });
      } else {
        const nextCustomerRaw: CustomerProfile = {
          id: normCustPhone,
          phone: normCustPhone,
          name: payload.customerName?.trim() || `Khách ${normCustPhone.slice(-4)}`,
          group: 'regular',
          points: pointsEarned,
          totalSpent: totals.totalAmount,
          visitCount: 1,
          lastVisitAt: now,
          createdAt: now,
        };
        batch.set(custRef, nextCustomerRaw);
      }
    }

    if (payload.paymentMethod === 'debt' && debtId) {
      const debtDoc: CustomerDebt = {
        id: debtId,
        orderId: existingOrder.id,
        orderCode: existingOrder.orderCode,
        tableName: existingOrder.tableName,
        customerName: payload.customerName!.trim(),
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
      batch.set(doc(db, 'stores', storeId, 'debts', debtId), debtDoc);

      const logId = generateId('log');
      batch.set(doc(db, 'stores', storeId, 'audit_logs', logId), {
        id: logId,
        action: 'debt_created',
        actorName: payload.actor.name,
        actorRole: payload.actor.role,
        details: `Ghi nợ ${totals.totalAmount.toLocaleString('vi-VN')}đ cho ${debtDoc.customerName} (${normCustPhone}) — Đơn ${existingOrder.orderCode}`,
        amountImpact: -totals.totalAmount,
        createdAt: now,
      } satisfies AuditLog);
    }

    if (isOwnerSignedIn) {
      const [ingSnap, shiftSnap] = await Promise.all([
        getDocs(collection(db, 'stores', storeId, 'ingredients')),
        getDocs(query(collection(db, 'stores', storeId, 'shifts'), where('status', '==', 'open'))),
      ]);

      const storeToppings = resolveStoreToppings(storeProfile?.toppings);
      const deductions = computeStockDeductions(items, menuItems, storeToppings);
      ingSnap.docs.forEach((d) => {
        const ing = d.data() as Ingredient;
        const used = deductions[ing.id];
        if (used && used > 0) {
          const roundedUsed = Math.round(used * 100) / 100;
          const nextStock = Math.max(0, Math.round((ing.currentStock - roundedUsed) * 100) / 100);
          batch.update(d.ref, { currentStock: nextStock });
          const movId = generateId('mov');
          batch.set(doc(db, 'stores', storeId, 'stock_movements', movId), {
            id: movId,
            ingredientId: ing.id,
            ingredientName: ing.name,
            baseUnit: ing.baseUnit,
            type: 'sale',
            deltaBaseQty: -roundedUsed,
            previousStock: ing.currentStock,
            newStock: nextStock,
            unitCostAtTime: Math.round(computeIngredientUnitCost(ing) * 100) / 100,
            referenceCode: existingOrder.orderCode,
            note: `Xuất bán ${existingOrder.tableName}`,
            actorName: payload.actor.name,
            createdAt: now,
          } satisfies StockMovement);
        }
      });

      if (!shiftSnap.empty && payload.paymentMethod !== 'debt') {
        const sDoc = shiftSnap.docs[0];
        const netCash = Math.max(0, payload.cashPaid - payload.changeGiven);
        batch.update(sDoc.ref, {
          cashSales: increment(netCash),
          transferSales: increment(payload.transferPaid),
        });
      }
    }

    const discountPct = totals.subtotal > 0 ? (totals.discountAmount / totals.subtotal) * 100 : 0;
    if (discountPct >= 20 || totals.discountAmount >= 50000) {
      const logId = generateId('log');
      batch.set(doc(db, 'stores', storeId, 'audit_logs', logId), {
        id: logId,
        action: 'high_discount',
        actorName: payload.actor.name,
        actorRole: payload.actor.role,
        details: `Áp giảm giá cao (${Math.round(discountPct)}%) cho đơn ${existingOrder.orderCode}`,
        amountImpact: -totals.discountAmount,
        createdAt: now,
      } satisfies AuditLog);
    }

    await batch.commit();

    if (cleanOrder.publicOrderIds && cleanOrder.publicOrderIds.length > 0) {
      const authMeta = !isOwnerSignedIn && payload.actor.staffCredentialHash
        ? { staffCredentialHash: payload.actor.staffCredentialHash, staffId: payload.actor.uid }
        : {};
      void Promise.allSettled(
        cleanOrder.publicOrderIds.map((pubId) =>
          Promise.allSettled([
            updateDoc(doc(db, 'public_orders', pubId), {
              status: 'completed',
              completedAt: now,
              updatedAt: now,
              active: false,
              activeForStoreId: null,
              ...authMeta,
            }),
            updateDoc(doc(db, 'stores', storeId, 'remote_orders', pubId), {
              status: 'completed',
              completedAt: now,
              updatedAt: now,
              active: false,
              activeForStoreId: null,
              ...authMeta,
            }),
          ])
        )
      );
    }

    return cleanOrder;
  }

  async deleteOrder(storeId: string, orderId: string, tableId: string, actor: AuthSession, reason: string): Promise<void> {
    const { db } = this.ensureInit();
    const orderSnap = await getDoc(doc(db, 'stores', storeId, 'orders', orderId));
    const order = orderSnap.data() as Order | undefined;
    const itemsSnap = await getDocs(
      query(collection(db, 'stores', storeId, 'order_items'), where('orderId', '==', orderId))
    );
    const batch = writeBatch(db);
    batch.update(doc(db, 'stores', storeId, 'orders', orderId), { status: 'cancelled' });
    itemsSnap.docs.forEach((d) =>
      batch.update(d.ref, { status: 'cancelled', kdsStatus: 'cancelled', updatedAt: Date.now() })
    );
    batch.update(doc(db, 'stores', storeId, 'tables', tableId), {
      activeOrderId: null,
      status: 'available',
      openedAt: null,
    });
    const logId = generateId('log');
    batch.set(doc(db, 'stores', storeId, 'audit_logs', logId), {
      id: logId,
      action: 'delete_order',
      actorName: actor.name,
      actorRole: actor.role,
      details: `Hủy hóa đơn ${order?.orderCode || ''}${reason ? ` — Lý do: ${reason}` : ''}`,
      amountImpact: -(order?.totalAmount || 0),
      createdAt: Date.now(),
    } satisfies AuditLog);
    await batch.commit();
  }

  async createOnlineOrder(
    storeId: string,
    payload: CreateOnlineOrderPayload
  ): Promise<{ order: Order; items: OrderItem[] }> {
    const { db } = this.ensureInit();
    if (payload.items.length === 0) {
      throw new Error('Đơn hàng Online cần có ít nhất 1 sản phẩm.');
    }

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

    const orderRaw: Order = {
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

    const cleanDelivery = Object.fromEntries(
      Object.entries(orderRaw.delivery!).filter(([, v]) => v !== undefined)
    );
    const cleanOrder = Object.fromEntries(
      Object.entries({ ...orderRaw, delivery: cleanDelivery }).filter(([, v]) => v !== undefined)
    ) as unknown as Order;

    const batch = writeBatch(db);
    batch.set(doc(db, 'stores', storeId, 'orders', orderId), cleanOrder);

    const createdItems: OrderItem[] = [];
    for (const line of payload.items) {
      const itemId = generateId('item');
      const itemRaw: OrderItem = {
        id: itemId,
        orderId,
        tableId: 'online_channel',
        tableName: cleanOrder.tableName,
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
      };
      const cleanItem = Object.fromEntries(
        Object.entries(itemRaw).filter(([, v]) => v !== undefined)
      ) as OrderItem;
      createdItems.push(cleanItem);
      batch.set(doc(db, 'stores', storeId, 'order_items', itemId), cleanItem);
    }

    if (normPhone && normPhone.length >= 6) {
      const custRef = doc(db, 'stores', storeId, 'customers', normPhone);
      const custSnap = await getDoc(custRef).catch(() => null);
      const existingCust = custSnap?.exists() ? (custSnap.data() as CustomerProfile) : null;
      const nextCustRaw: CustomerProfile = {
        ...existingCust,
        id: normPhone,
        phone: normPhone,
        name: payload.customerName.trim() || existingCust?.name || `Khách ${normPhone.slice(-4)}`,
        address: payload.address.trim() || existingCust?.address,
        group: existingCust?.group || 'regular',
        points: existingCust?.points || 0,
        totalSpent: existingCust?.totalSpent || 0,
        visitCount: existingCust?.visitCount || 0,
        lastVisitAt: now,
        createdAt: existingCust?.createdAt || now,
      };
      const cleanCust = Object.fromEntries(
        Object.entries(nextCustRaw).filter(([, v]) => v !== undefined)
      );
      batch.set(custRef, cleanCust);
    }

    await batch.commit();
    return { order: cleanOrder, items: createdItems };
  }

  async updateOnlineOrderStatus(
    storeId: string,
    orderId: string,
    deliveryStatus: OnlineDeliveryStatus,
    actor: AuthSession,
    updates?: { trackingCode?: string; carrier?: DeliveryCarrier; shippingFee?: number }
  ): Promise<Order> {
    const { auth, db } = this.ensureInit();
    const isOwnerSignedIn = Boolean(auth.currentUser && !auth.currentUser.isAnonymous);
    const orderRef = doc(db, 'stores', storeId, 'orders', orderId);
    const [orderSnap, storeSnap, itemsSnap, menuSnap] = await Promise.all([
      getDoc(orderRef),
      getDoc(doc(db, 'stores', storeId)),
      getDocs(query(collection(db, 'stores', storeId, 'order_items'), where('orderId', '==', orderId))),
      getDocs(collection(db, 'stores', storeId, 'menu_items')),
    ]);

    if (!orderSnap.exists()) throw new Error('Không tìm thấy đơn Online.');
    const existingOrder = orderSnap.data() as Order;
    const prevDelivery = existingOrder.delivery || {
      onlineChannel: 'self_delivery' as const,
      carrier: 'Tự giao' as const,
      shippingFee: 0,
      trackingCode: '',
      address: '',
      deliveryStatus: 'pending' as const,
      codAmount: existingOrder.totalAmount,
    };

    const nextShipping =
      updates?.shippingFee !== undefined
        ? Math.max(0, Math.round(updates.shippingFee))
        : prevDelivery.shippingFee;
    const nextTotal = Math.max(0, existingOrder.subtotal - existingOrder.discountAmount + nextShipping);
    const now = Date.now();
    const wasPaid = existingOrder.status === 'paid';
    const becomingCompleted = deliveryStatus === 'completed' && !wasPaid;

    const nextDelivery = Object.fromEntries(
      Object.entries({
        ...prevDelivery,
        carrier: updates?.carrier ?? prevDelivery.carrier,
        trackingCode: updates?.trackingCode !== undefined ? updates.trackingCode.trim() : prevDelivery.trackingCode,
        shippingFee: nextShipping,
        deliveryStatus,
        codAmount: deliveryStatus === 'completed' || deliveryStatus === 'cancelled' ? 0 : nextTotal,
      }).filter(([, v]) => v !== undefined)
    );

    const nextStatus: Order['status'] =
      deliveryStatus === 'completed' ? 'paid' : deliveryStatus === 'cancelled' ? 'cancelled' : 'open';

    const updatedOrderRaw: Order = {
      ...existingOrder,
      status: nextStatus,
      totalAmount: nextTotal,
      delivery: nextDelivery as unknown as Order['delivery'],
      cashPaid: deliveryStatus === 'completed' ? nextTotal : existingOrder.cashPaid,
      paidByName: deliveryStatus === 'completed' ? actor.name : existingOrder.paidByName,
      paidAt: deliveryStatus === 'completed' ? existingOrder.paidAt || now : null,
    };
    const cleanOrder = Object.fromEntries(
      Object.entries(updatedOrderRaw).filter(([, v]) => v !== undefined)
    ) as unknown as Order;

    const batch = writeBatch(db);
    batch.set(orderRef, cleanOrder);

    if (deliveryStatus === 'cancelled') {
      itemsSnap.docs.forEach((d) =>
        batch.update(d.ref, { status: 'cancelled', kdsStatus: 'cancelled', updatedAt: now })
      );
      const logId = generateId('log');
      batch.set(doc(db, 'stores', storeId, 'audit_logs', logId), {
        id: logId,
        action: 'delete_order',
        actorName: actor.name,
        actorRole: actor.role,
        details: `Hủy/Hoàn đơn Online ${existingOrder.orderCode} (${existingOrder.customerName || 'Khách lẻ'})`,
        amountImpact: -nextTotal,
        createdAt: now,
      } satisfies AuditLog);
    }

    if (becomingCompleted) {
      const storeProfile = storeSnap.data() as StoreProfile | undefined;
      const loyaltyCfg = resolveLoyaltyConfig(storeProfile?.loyaltyConfig);
      const normPhone = normalizePhone(existingOrder.customerPhone || '');
      if (normPhone && normPhone.length >= 6) {
        const custRef = doc(db, 'stores', storeId, 'customers', normPhone);
        const custSnap = await getDoc(custRef).catch(() => null);
        const existingCust = custSnap?.exists() ? (custSnap.data() as CustomerProfile) : null;
        const ptsEarned = computeLoyaltyPointsEarned(nextTotal, loyaltyCfg);
        const nextCustRaw: CustomerProfile = {
          ...existingCust,
          id: normPhone,
          phone: normPhone,
          name: existingOrder.customerName || existingCust?.name || `Khách ${normPhone.slice(-4)}`,
          address: prevDelivery.address || existingCust?.address,
          group: existingCust?.group || 'regular',
          points: (existingCust?.points || 0) + ptsEarned,
          totalSpent: (existingCust?.totalSpent || 0) + nextTotal,
          visitCount: (existingCust?.visitCount || 0) + 1,
          lastVisitAt: now,
          createdAt: existingCust?.createdAt || now,
        };
        batch.set(
          custRef,
          Object.fromEntries(Object.entries(nextCustRaw).filter(([, v]) => v !== undefined))
        );
      }

      if (isOwnerSignedIn) {
        const items = itemsSnap.docs.map((d) => d.data() as OrderItem);
        const menuItems = menuSnap.docs.map((d) => d.data() as MenuItem);
        const [ingSnap, shiftSnap] = await Promise.all([
          getDocs(collection(db, 'stores', storeId, 'ingredients')),
          getDocs(query(collection(db, 'stores', storeId, 'shifts'), where('status', '==', 'open'))),
        ]);
        const storeToppings = resolveStoreToppings(storeProfile?.toppings);
        const deductions = computeStockDeductions(items, menuItems, storeToppings);
        ingSnap.docs.forEach((d) => {
          const ing = d.data() as Ingredient;
          const used = deductions[ing.id];
          if (used && used > 0) {
            const nextStock = Math.max(0, Math.round((ing.currentStock - used) * 100) / 100);
            batch.update(d.ref, { currentStock: nextStock });
            const movId = generateId('mov');
            batch.set(doc(db, 'stores', storeId, 'stock_movements', movId), {
              id: movId,
              ingredientId: ing.id,
              ingredientName: ing.name,
              baseUnit: ing.baseUnit,
              type: 'sale',
              deltaBaseQty: -Math.round(used * 100) / 100,
              previousStock: ing.currentStock,
              newStock: nextStock,
              unitCostAtTime: Math.round(computeIngredientUnitCost(ing) * 100) / 100,
              referenceCode: existingOrder.orderCode,
              note: `Xuất bán Đơn Online (${existingOrder.customerName || 'Khách lẻ'})`,
              actorName: actor.name,
              createdAt: now,
            } satisfies StockMovement);
          }
        });

        if (!shiftSnap.empty) {
          const sDoc = shiftSnap.docs[0];
          const shift = sDoc.data() as CashShift;
          batch.update(sDoc.ref, {
            cashSales: shift.cashSales + nextTotal,
          });
        }
      }
    }

    await batch.commit();
    return cleanOrder;
  }

  async saveMenuItem(storeId: string, item: MenuItem): Promise<void> {
    const { db } = this.ensureInit();
    const id = item.id || generateId('menu');
    const clean = Object.fromEntries(
      Object.entries({ ...item, id }).filter(([, v]) => v !== undefined)
    );
    await setDoc(doc(db, 'stores', storeId, 'menu_items', id), clean);
    void this.syncPublicMenuSnapshot(storeId).catch(() => undefined);
  }

  async toggleMenuAvailability(storeId: string, itemId: string, available: boolean): Promise<void> {
    const { db } = this.ensureInit();
    await updateDoc(doc(db, 'stores', storeId, 'menu_items', itemId), { available });
    void this.syncPublicMenuSnapshot(storeId).catch(() => undefined);
  }

  async deleteMenuItem(storeId: string, itemId: string): Promise<void> {
    const { db } = this.ensureInit();
    await deleteDoc(doc(db, 'stores', storeId, 'menu_items', itemId));
    void this.syncPublicMenuSnapshot(storeId).catch(() => undefined);
  }

  async updateMenuRecipe(storeId: string, itemId: string, recipe: RecipeIngredient[]): Promise<void> {
    const { db } = this.ensureInit();
    await updateDoc(doc(db, 'stores', storeId, 'menu_items', itemId), { recipe });
  }

  async savePromotion(storeId: string, promo: Promotion): Promise<void> {
    const { db } = this.ensureInit();
    const id = promo.id || generateId('promo');
    const normalized: Promotion = {
      ...promo,
      id,
      code: promo.code.trim().toUpperCase().replace(/\s+/g, ''),
      createdAt: promo.createdAt || Date.now(),
    };
    const clean = Object.fromEntries(
      Object.entries(normalized).filter(([, v]) => v !== undefined)
    );
    await setDoc(doc(db, 'stores', storeId, 'promotions', id), clean);
    void this.syncPublicMenuSnapshot(storeId).catch(() => undefined);
  }

  async deletePromotion(storeId: string, promoId: string): Promise<void> {
    const { db } = this.ensureInit();
    await deleteDoc(doc(db, 'stores', storeId, 'promotions', promoId));
    void this.syncPublicMenuSnapshot(storeId).catch(() => undefined);
  }

  async saveCustomer(storeId: string, customer: CustomerProfile): Promise<void> {
    const { db } = this.ensureInit();
    const phone = normalizePhone(customer.phone);
    if (!phone || phone.length < 6) throw new Error('Số điện thoại khách hàng cần tối thiểu 6 số.');
    const clean = Object.fromEntries(
      Object.entries({
        ...customer,
        id: phone,
        phone,
        name: customer.name.trim(),
        points: Math.max(0, Math.round(customer.points || 0)),
        totalSpent: Math.max(0, Math.round(customer.totalSpent || 0)),
        visitCount: Math.max(0, Math.round(customer.visitCount || 0)),
        createdAt: customer.createdAt || Date.now(),
        lastVisitAt: customer.lastVisitAt || Date.now(),
      }).filter(([, v]) => v !== undefined)
    );
    await setDoc(doc(db, 'stores', storeId, 'customers', phone), clean);
  }

  async deleteCustomer(storeId: string, customerId: string): Promise<void> {
    const { db } = this.ensureInit();
    await deleteDoc(doc(db, 'stores', storeId, 'customers', customerId));
  }

  async collectDebt(storeId: string, payload: CollectDebtPayload): Promise<CustomerDebt> {
    const { auth, db } = this.ensureInit();
    const isOwnerSignedIn = Boolean(auth.currentUser && !auth.currentUser.isAnonymous);
    const ref = doc(db, 'stores', storeId, 'debts', payload.debtId);
    const now = Date.now();

    const { updated, payAmt } = await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) throw new Error('Không tìm thấy khoản công nợ.');
      const debt = snap.data() as CustomerDebt;
      const remaining = Math.max(0, debt.amount - debt.paidAmount);
      const amountToPay = Math.min(remaining, Math.max(1, Math.round(payload.amount)));
      if (amountToPay <= 0) throw new Error('Khoản nợ này đã được thanh toán đủ.');

      const nextPaid = debt.paidAmount + amountToPay;
      const nextStatus: 'unpaid' | 'paid' = nextPaid >= debt.amount ? 'paid' : 'unpaid';
      const nextPayments = [
        {
          id: generateId('dpay'),
          amount: amountToPay,
          method: payload.method,
          note: payload.note.trim(),
          collectedByName: payload.actor.name,
          collectedAt: now,
        },
        ...(debt.payments || []),
      ];

      const nextDebt: CustomerDebt = {
        ...debt,
        paidAmount: nextPaid,
        status: nextStatus,
        payments: nextPayments,
        settledAt: nextStatus === 'paid' ? now : null,
      };
      tx.set(ref, nextDebt);
      return { updated: nextDebt, payAmt: amountToPay };
    });

    const batch = writeBatch(db);
    if (isOwnerSignedIn) {
      const shiftSnap = await getDocs(
        query(collection(db, 'stores', storeId, 'shifts'), where('status', '==', 'open'))
      );
      if (!shiftSnap.empty) {
        const sDoc = shiftSnap.docs[0];
        if (payload.method === 'cash') {
          batch.update(sDoc.ref, { cashSales: increment(payAmt) });
        } else {
          batch.update(sDoc.ref, { transferSales: increment(payAmt) });
        }
      }
    }

    const logId = generateId('log');
    batch.set(doc(db, 'stores', storeId, 'audit_logs', logId), {
      id: logId,
      action: 'debt_collected',
      actorName: payload.actor.name,
      actorRole: payload.actor.role,
      details: `Thu nợ ${payAmt.toLocaleString('vi-VN')}đ (${payload.method === 'cash' ? 'Tiền mặt' : 'Chuyển khoản'}) từ ${updated.customerName} — Đơn ${updated.orderCode}`,
      amountImpact: payAmt,
      createdAt: now,
    } satisfies AuditLog);

    await batch.commit();
    return updated;
  }

  async saveIngredient(storeId: string, ingredient: Ingredient): Promise<Ingredient> {
    const { db } = this.ensureInit();
    const id = ingredient.id || generateId('ing');
    const clean = Object.fromEntries(
      Object.entries({ ...ingredient, id }).filter(([, v]) => v !== undefined)
    ) as unknown as Ingredient;
    await setDoc(doc(db, 'stores', storeId, 'ingredients', id), clean);
    return clean;
  }

  async bulkAddIngredients(
    storeId: string,
    items: Array<Omit<Ingredient, 'id' | 'history'>>
  ): Promise<number> {
    const { db } = this.ensureInit();
    const existingSnap = await getDocs(collection(db, 'stores', storeId, 'ingredients'));
    const existingDocs = existingSnap.docs.map((d) => d.data() as Ingredient);
    const existingNames = new Set(existingDocs.map((i) => stripVietnameseAccents(i.name)));
    const existingCodes = existingDocs.map((i) => i.code);

    const batch = writeBatch(db);
    let added = 0;
    for (const item of items) {
      const normName = stripVietnameseAccents(item.name);
      if (existingNames.has(normName)) continue;
      existingNames.add(normName);
      const code = item.code || generateNextCode('NL', existingCodes, 2);
      existingCodes.push(code);
      const id = generateId('ing');
      const docData: Ingredient = {
        ...item,
        id,
        code,
        history: [],
      };
      batch.set(doc(db, 'stores', storeId, 'ingredients', id), docData);
      added++;
    }
    if (added > 0) {
      await batch.commit();
    }
    return added;
  }

  async deleteIngredient(storeId: string, ingredientId: string): Promise<void> {
    const { db } = this.ensureInit();
    await deleteDoc(doc(db, 'stores', storeId, 'ingredients', ingredientId));
  }

  async importIngredientStock(
    storeId: string,
    ingredientId: string,
    quantityPurchaseUnit: number,
    importPrice: number,
    note: string,
    actorName: string
  ): Promise<void> {
    const { db } = this.ensureInit();
    const ref = doc(db, 'stores', storeId, 'ingredients', ingredientId);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const ing = snap.data() as Ingredient;
    const addedBase = Math.round(quantityPurchaseUnit * ing.conversionRate * 100) / 100;
    const newStock = Math.round((ing.currentStock + addedBase) * 100) / 100;
    const now = Date.now();
    const nextHistory = [
      {
        id: generateId('imp'),
        quantityPurchaseUnit,
        importPrice,
        note: note.trim() || 'Nhập kho bổ sung',
        createdAt: now,
        actorName,
      },
      ...(ing.history || []).slice(0, 29),
    ];

    const batch = writeBatch(db);
    batch.update(ref, {
      currentStock: newStock,
      lastImportPrice: importPrice,
      history: nextHistory,
    });
    const movId = generateId('mov');
    batch.set(doc(db, 'stores', storeId, 'stock_movements', movId), {
      id: movId,
      ingredientId: ing.id,
      ingredientName: ing.name,
      baseUnit: ing.baseUnit,
      type: 'import',
      deltaBaseQty: addedBase,
      previousStock: ing.currentStock,
      newStock,
      unitCostAtTime: ing.conversionRate > 0 ? Math.round((importPrice / ing.conversionRate) * 100) / 100 : 0,
      referenceCode: 'NHAP-NHANH',
      note: note.trim() || 'Nhập kho nhanh',
      actorName,
      createdAt: now,
    } satisfies StockMovement);
    await batch.commit();
  }

  async adjustIngredientStock(storeId: string, payload: AdjustStockPayload): Promise<void> {
    const { db } = this.ensureInit();
    const ref = doc(db, 'stores', storeId, 'ingredients', payload.ingredientId);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const ing = snap.data() as Ingredient;
    const cleanNew = Math.max(0, Math.round(payload.newStock * 100) / 100);
    const delta = Math.round((cleanNew - ing.currentStock) * 100) / 100;
    const now = Date.now();
    const unitCost = computeIngredientUnitCost(ing);

    const batch = writeBatch(db);
    batch.update(ref, { currentStock: cleanNew });
    const movId = generateId('mov');
    batch.set(doc(db, 'stores', storeId, 'stock_movements', movId), {
      id: movId,
      ingredientId: ing.id,
      ingredientName: ing.name,
      baseUnit: ing.baseUnit,
      type: 'adjustment',
      deltaBaseQty: delta,
      previousStock: ing.currentStock,
      newStock: cleanNew,
      unitCostAtTime: Math.round(unitCost * 100) / 100,
      referenceCode: 'KIEM-KE',
      note: payload.reason.trim() || 'Kiểm kê / điều chỉnh tồn kho',
      actorName: payload.actor.name,
      createdAt: now,
    } satisfies StockMovement);

    const logId = generateId('log');
    batch.set(doc(db, 'stores', storeId, 'audit_logs', logId), {
      id: logId,
      action: 'stock_adjustment',
      actorName: payload.actor.name,
      actorRole: payload.actor.role,
      details: `Kiểm kê ${ing.name}: ${ing.currentStock} → ${cleanNew} ${ing.baseUnit} (${delta >= 0 ? '+' : ''}${delta} ${ing.baseUnit})${payload.reason ? ` — ${payload.reason}` : ''}`,
      amountImpact: Math.round(delta * unitCost),
      createdAt: now,
    } satisfies AuditLog);
    await batch.commit();
  }

  async saveSupplier(storeId: string, supplier: Supplier): Promise<void> {
    const { db } = this.ensureInit();
    const id = supplier.id || generateId('sup');
    await setDoc(doc(db, 'stores', storeId, 'suppliers', id), {
      ...supplier,
      id,
      createdAt: supplier.createdAt || Date.now(),
    });
  }

  async deleteSupplier(storeId: string, supplierId: string): Promise<void> {
    const { db } = this.ensureInit();
    await deleteDoc(doc(db, 'stores', storeId, 'suppliers', supplierId));
  }

  async createPurchaseOrder(storeId: string, payload: CreatePurchaseOrderPayload): Promise<PurchaseOrder> {
    const { db } = this.ensureInit();
    if (payload.items.length === 0) {
      throw new Error('Phiếu nhập hàng phải có ít nhất 1 nguyên vật liệu.');
    }

    const now = Date.now();
    const id = generateId('po');
    const code = generatePurchaseCode();
    const totals = computePurchaseOrderTotals(payload.items, payload.discountAmount, payload.shippingFee);

    const ingSnap = await getDocs(collection(db, 'stores', storeId, 'ingredients'));
    const ingMap = new Map(ingSnap.docs.map((d) => [d.id, d]));

    const shiftSnap = payload.deductFromOpenShift
      ? await getDocs(query(collection(db, 'stores', storeId, 'shifts'), where('status', '==', 'open')))
      : null;
    const paidFromShift = Boolean(payload.paymentMethod === 'cash' && payload.deductFromOpenShift && shiftSnap && !shiftSnap.empty);

    const po: PurchaseOrder = {
      id,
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

    const batch = writeBatch(db);
    batch.set(doc(db, 'stores', storeId, 'purchase_orders', id), po);

    for (const line of payload.items) {
      const ingDoc = ingMap.get(line.ingredientId);
      if (!ingDoc) continue;
      const ing = ingDoc.data() as Ingredient;
      const addedBase = Math.round(line.quantityPurchaseUnit * ing.conversionRate * 100) / 100;
      const newStock = Math.round((ing.currentStock + addedBase) * 100) / 100;
      const nextHistory = [
        {
          id: generateId('imp'),
          quantityPurchaseUnit: line.quantityPurchaseUnit,
          importPrice: line.unitPrice,
          note: `${code} · ${po.supplierName}`,
          createdAt: now,
          actorName: payload.actor.name,
        },
        ...(ing.history || []).slice(0, 29),
      ];
      batch.update(ingDoc.ref, {
        currentStock: newStock,
        lastImportPrice: line.unitPrice,
        history: nextHistory,
      });

      const movId = generateId('mov');
      batch.set(doc(db, 'stores', storeId, 'stock_movements', movId), {
        id: movId,
        ingredientId: ing.id,
        ingredientName: ing.name,
        baseUnit: ing.baseUnit,
        type: 'import',
        deltaBaseQty: addedBase,
        previousStock: ing.currentStock,
        newStock,
        unitCostAtTime: ing.conversionRate > 0 ? Math.round((line.unitPrice / ing.conversionRate) * 100) / 100 : 0,
        referenceCode: code,
        note: `Nhập từ ${po.supplierName}`,
        actorName: payload.actor.name,
        createdAt: now,
      } satisfies StockMovement);
    }

    if (paidFromShift && shiftSnap && !shiftSnap.empty) {
      const sDoc = shiftSnap.docs[0];
      const shift = sDoc.data() as CashShift;
      const nextVouchers: CashVoucher[] = [
        {
          id: generateId('vch'),
          type: 'out',
          amount: po.totalAmount,
          reason: `Chi nhập hàng ${code} (${po.supplierName})`,
          createdByName: payload.actor.name,
          createdAt: now,
        },
        ...(shift.vouchers || []),
      ];
      batch.update(sDoc.ref, { vouchers: nextVouchers });
    }

    const logId = generateId('log');
    batch.set(doc(db, 'stores', storeId, 'audit_logs', logId), {
      id: logId,
      action: 'purchase_order',
      actorName: payload.actor.name,
      actorRole: payload.actor.role,
      details: `Lập phiếu nhập ${code} từ ${po.supplierName} (${payload.items.length} mặt hàng)`,
      amountImpact: -po.totalAmount,
      createdAt: now,
    } satisfies AuditLog);

    await batch.commit();
    return po;
  }

  async saveStaff(storeId: string, member: StaffMember): Promise<void> {
    const { db } = this.ensureInit();
    const id = member.id || generateId('stf');
    const wageType = member.wageType === 'per_shift' ? 'per_shift' : 'hourly';
    const wageRate = Math.max(0, Number(member.wageRate) || 0);
    const normalized: StaffMember = {
      ...member,
      id,
      role: normalizeStaffRole(member.role),
      email: normalizeEmail(member.email),
      phone: normalizePhone(member.phone),
      wageType,
      wageRate,
      createdAt: member.createdAt || Date.now(),
    };
    const scopedHash = hashStaffCredential(normalized.email, normalized.phone, storeId);
    const batch = writeBatch(db);
    batch.set(doc(db, 'stores', storeId, 'staff', id), normalized);
    batch.set(doc(db, 'staff_lookup', scopedHash), {
      storeId,
      staffId: id,
      name: normalized.name,
      role: normalized.role,
      active: normalized.active,
      wageType,
      wageRate,
    });
    await batch.commit();
  }

  async toggleStaffActive(storeId: string, staffId: string, active: boolean): Promise<void> {
    const { db } = this.ensureInit();
    const ref = doc(db, 'stores', storeId, 'staff', staffId);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const member = snap.data() as StaffMember;
    const scopedHash = hashStaffCredential(member.email, member.phone, storeId);
    const legacyHash = hashStaffCredential(member.email, member.phone);
    const batch = writeBatch(db);
    batch.update(ref, { active });
    batch.set(
      doc(db, 'staff_lookup', scopedHash),
      {
        storeId,
        staffId,
        name: member.name,
        role: normalizeStaffRole(member.role),
        active,
        wageType: member.wageType === 'per_shift' ? 'per_shift' : 'hourly',
        wageRate: Math.max(0, Number(member.wageRate) || 0),
      },
      { merge: true }
    );
    // Cập nhật luôn khóa cũ nếu tồn tại để đảm bảo khóa tức thì
    const legacySnap = await getDoc(doc(db, 'staff_lookup', legacyHash)).catch(() => null);
    if (legacySnap?.exists() && legacySnap.data().storeId === storeId) {
      batch.set(doc(db, 'staff_lookup', legacyHash), { active }, { merge: true });
    }
    await batch.commit();
  }

  async deleteStaff(storeId: string, staffId: string): Promise<void> {
    const { db } = this.ensureInit();
    const ref = doc(db, 'stores', storeId, 'staff', staffId);
    const snap = await getDoc(ref);
    const batch = writeBatch(db);
    if (snap.exists()) {
      const member = snap.data() as StaffMember;
      batch.delete(doc(db, 'staff_lookup', hashStaffCredential(member.email, member.phone, storeId)));
      const legacyHash = hashStaffCredential(member.email, member.phone);
      const legacySnap = await getDoc(doc(db, 'staff_lookup', legacyHash)).catch(() => null);
      if (legacySnap?.exists() && legacySnap.data().storeId === storeId) {
        batch.delete(doc(db, 'staff_lookup', legacyHash));
      }
    }
    batch.delete(ref);
    await batch.commit();
  }

  async openShift(storeId: string, openingCash: number, actorName: string): Promise<CashShift> {
    const { db } = this.ensureInit();
    const id = generateId('shift');
    const shift: CashShift = {
      id,
      openedByName: actorName,
      openedAt: Date.now(),
      openingCash: Math.max(0, Math.round(openingCash)),
      cashSales: 0,
      transferSales: 0,
      vouchers: [],
      status: 'open',
    };
    await setDoc(doc(db, 'stores', storeId, 'shifts', id), shift);
    return shift;
  }

  async addCashVoucher(storeId: string, shiftId: string, voucher: Omit<CashVoucher, 'id' | 'createdAt'>): Promise<void> {
    const { db } = this.ensureInit();
    const ref = doc(db, 'stores', storeId, 'shifts', shiftId);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const shift = snap.data() as CashShift;
    const nextVouchers: CashVoucher[] = [
      { ...voucher, id: generateId('vch'), amount: Math.max(0, Math.round(voucher.amount)), createdAt: Date.now() },
      ...(shift.vouchers || []),
    ];
    await updateDoc(ref, { vouchers: nextVouchers });
  }

  async closeShift(
    storeId: string,
    shiftId: string,
    actualCash: number,
    note: string,
    actor: AuthSession
  ): Promise<CashShift> {
    const { db } = this.ensureInit();
    const ref = doc(db, 'stores', storeId, 'shifts', shiftId);
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error('Không tìm thấy ca làm việc.');
    const shift = snap.data() as CashShift;
    const summary = computeShiftSummary(shift, actualCash);
    const now = Date.now();
    const closed: CashShift = {
      ...shift,
      status: 'closed',
      closedByName: actor.name,
      closedAt: now,
      expectedCash: summary.expectedCash,
      actualCash: Math.round(actualCash),
      variance: summary.variance,
      closeNote: note.trim(),
    };

    const batch = writeBatch(db);
    batch.set(ref, closed);
    if (summary.variance !== 0) {
      const logId = generateId('log');
      batch.set(doc(db, 'stores', storeId, 'audit_logs', logId), {
        id: logId,
        action: 'shift_variance',
        actorName: actor.name,
        actorRole: actor.role,
        details: `Chốt ca ${summary.variance < 0 ? 'thiếu' : 'thừa'} quỹ ${Math.abs(summary.variance).toLocaleString('vi-VN')}đ`,
        amountImpact: summary.variance,
        createdAt: now,
      } satisfies AuditLog);
    }
    await batch.commit();
    return closed;
  }

  async addAuditLog(storeId: string, entry: Omit<AuditLog, 'id' | 'createdAt'>): Promise<void> {
    const { db } = this.ensureInit();
    const id = generateId('log');
    await setDoc(doc(db, 'stores', storeId, 'audit_logs', id), { ...entry, id, createdAt: Date.now() });
  }

  async redeemLicenseKey(
    storeId: string,
    keyCode: string,
    actor: AuthSession
  ): Promise<{ expiresAt: number; planName: string }> {
    const { auth, db } = this.ensureInit();
    if (!auth.currentUser || !auth.currentUser.emailVerified) {
      throw new Error('Vui lòng xác thực Email trước khi kích hoạt License Key.');
    }
    const cleanCode = keyCode.trim().toUpperCase().replace(/\s+/g, '').replace(/[–—]/g, '-');
    if (!/^[A-Z0-9_-]{8,40}$/.test(cleanCode)) {
      throw new Error('Mã License Key không đúng định dạng (VD: DOPI-3M-XXXX-XXXX).');
    }

    const keyRef = doc(db, 'license_keys', cleanCode);
    const storeRef = doc(db, 'stores', storeId);

    let result: { expiresAt: number; planName: string; storeCode?: string };
    try {
      result = await runTransaction(db, async (tx) => {
        const [keySnap, storeSnap] = await Promise.all([tx.get(keyRef), tx.get(storeRef)]);
        if (!keySnap.exists()) throw new Error('Mã License Key không tồn tại. Vui lòng kiểm tra lại.');
        if (!storeSnap.exists()) throw new Error('Không tìm thấy hồ sơ cửa hàng.');

        const key = keySnap.data() as LicenseKey;
        const store = storeSnap.data() as StoreProfile;

        if (key.status === 'revoked') throw new Error('Mã License Key đã bị thu hồi.');
        if (key.status !== 'unused') throw new Error('Mã License Key này đã được sử dụng.');

        const now = Date.now();
        const newExpiry = extendLicenseExpiry(store.licenseEndsAt, key.durationDays, now);
        const plan = MASTER_PLANS.find((p) => p.id === key.planId);
        const planName = `Master Business · ${plan?.name || key.planId}`;

        tx.update(keyRef, {
          status: 'active',
          activatedByUid: auth.currentUser!.uid,
          activatedByEmail: normalizeEmail(actor.email || auth.currentUser!.email || ''),
          activatedStoreId: storeId,
          activatedAt: now,
          expiresAt: newExpiry,
        });

        tx.update(storeRef, {
          licenseEndsAt: newExpiry,
          planLabel: planName,
        });

        return { expiresAt: newExpiry, planName, storeCode: store.storeCode };
      });
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'permission-denied') {
        throw new Error('Không đủ quyền kích hoạt Key. Vui lòng đăng xuất và đăng nhập lại bằng tài khoản đã xác thực email.');
      }
      throw err instanceof Error ? err : new Error('Không thể kích hoạt License Key. Vui lòng thử lại.');
    }

    if (result.storeCode) {
      await updateDoc(doc(db, 'store_codes', result.storeCode), {
        licenseEndsAt: result.expiresAt,
      }).catch(() => {});
    }

    return { expiresAt: result.expiresAt, planName: result.planName };
  }

  subscribeAdminData(onData: (data: AdminOverviewData) => void, onError?: (err: Error) => void): () => void {
    const { auth, db } = this.ensureInit();
    const currentUser = auth.currentUser;
    if (!currentUser || !currentUser.emailVerified) {
      onData({ keys: [], stores: [] });
      return () => {};
    }

    let keys: LicenseKey[] = [];
    let stores: StoreProfile[] = [];
    const emit = () => {
      onData({
        keys: [...keys].sort((a, b) => b.createdAt - a.createdAt),
        stores: [...stores].sort((a, b) => b.createdAt - a.createdAt),
      });
    };

    const handleAdminErr = (path: string) => (err: Error) => {
      try {
        this.handleFirestoreError(err, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : err);
      }
    };

    const u1 = onSnapshot(
      query(collection(db, 'license_keys'), limit(500)),
      (s) => {
        keys = s.docs.map((d) => {
          const raw = d.data() as Record<string, unknown>;
          const resolvedCode =
            (typeof raw.code === 'string' && raw.code.trim()) ||
            (typeof raw.key === 'string' && raw.key.trim()) ||
            (typeof raw.licenseKey === 'string' && raw.licenseKey.trim()) ||
            d.id;
          return {
            ...raw,
            id: d.id,
            code: resolvedCode,
          } as unknown as LicenseKey;
        });
        emit();
      },
      handleAdminErr('license_keys')
    );
    const u2 = onSnapshot(
      query(collection(db, 'stores'), limit(500)),
      (s) => {
        stores = s.docs.map((d) => d.data() as StoreProfile);
        emit();
      },
      handleAdminErr('stores')
    );

    return () => {
      u1();
      u2();
    };
  }

  async generateLicenseKeys(params: { planId: '1M' | '3M' | '6M' | '1Y'; quantity: number; note: string }): Promise<LicenseKey[]> {
    const { auth, db } = this.ensureInit();
    if (!auth.currentUser?.emailVerified) {
      throw new Error('Vui lòng xác thực Email quản trị (bằng Google hoặc link xác thực Email) trước khi tạo Key.');
    }
    const plan = MASTER_PLANS.find((p) => p.id === params.planId);
    if (!plan) throw new Error('Gói dịch vụ không hợp lệ.');

    const count = Math.max(1, Math.min(20, Math.round(params.quantity)));
    const batch = writeBatch(db);
    const created: LicenseKey[] = [];
    const now = Date.now();

    for (let i = 0; i < count; i++) {
      const code = generateLicenseKeyCode(plan.id);
      const key: LicenseKey = {
        code,
        planId: plan.id,
        durationDays: plan.durationDays,
        priceVnd: plan.priceVnd,
        status: 'unused',
        note: params.note.trim(),
        createdAt: now + i,
      };
      batch.set(doc(db, 'license_keys', code), key);
      created.push(key);
    }

    await batch.commit();
    return created;
  }

  async revokeLicenseKey(keyCode: string): Promise<void> {
    const { auth, db } = this.ensureInit();
    if (!auth.currentUser?.emailVerified) {
      throw new Error('Vui lòng xác thực Email quản trị trước khi thu hồi Key.');
    }
    const keyRef = doc(db, 'license_keys', keyCode);
    const snap = await getDoc(keyRef);
    if (!snap.exists()) return;
    const key = snap.data() as LicenseKey;

    const revokedAt = Date.now() - 1000;
    const batch = writeBatch(db);
    batch.update(keyRef, { status: 'revoked' });

    let storeCodeToSync: string | undefined;
    if (key.activatedStoreId) {
      const storeRef = doc(db, 'stores', key.activatedStoreId);
      const storeSnap = await getDoc(storeRef);
      if (storeSnap.exists()) {
        storeCodeToSync = (storeSnap.data() as StoreProfile).storeCode;
      }
      batch.update(storeRef, {
        licenseEndsAt: revokedAt,
        planLabel: 'Key đã bị thu hồi',
      });
    }
    await batch.commit();

    if (storeCodeToSync) {
      await updateDoc(doc(db, 'store_codes', storeCodeToSync), {
        licenseEndsAt: revokedAt,
      }).catch(() => {});
    }
  }

  async deleteLicenseKey(keyDocIdOrCode: string): Promise<void> {
    const { auth, db } = this.ensureInit();
    if (!auth.currentUser?.emailVerified) {
      throw new Error('Vui lòng xác thực Email quản trị trước khi xóa Key.');
    }
    const cleanTarget = keyDocIdOrCode.trim();
    if (!cleanTarget) return;

    let targetSnap = await getDoc(doc(db, 'license_keys', cleanTarget));
    if (!targetSnap.exists()) {
      const qSnap = await getDocs(
        query(collection(db, 'license_keys'), where('code', '==', cleanTarget), limit(1))
      );
      if (!qSnap.empty) {
        targetSnap = qSnap.docs[0];
      }
    }
    if (!targetSnap.exists()) return;
    const keyData = targetSnap.data() as Record<string, unknown>;
    if (keyData.status !== 'revoked') {
      throw new Error('Chỉ có thể xóa License Key đang ở trạng thái Đã thu hồi.');
    }
    await deleteDoc(targetSnap.ref);
  }

  async deleteRevokedLicenseKeys(keyDocIds?: string[]): Promise<number> {
    const { auth, db } = this.ensureInit();
    if (!auth.currentUser?.emailVerified) {
      throw new Error('Vui lòng xác thực Email quản trị trước khi xóa Key.');
    }

    const refsByPath = new Map<string, ReturnType<typeof doc>>();
    const revokedSnap = await getDocs(
      query(collection(db, 'license_keys'), where('status', '==', 'revoked'), limit(500))
    );
    for (const d of revokedSnap.docs) {
      refsByPath.set(d.ref.path, d.ref);
    }

    if (Array.isArray(keyDocIds)) {
      for (const rawId of keyDocIds) {
        const cleanId = rawId.trim();
        if (!cleanId) continue;
        const candidateRef = doc(db, 'license_keys', cleanId);
        if (refsByPath.has(candidateRef.path)) continue;
        const snap = await getDoc(candidateRef);
        if (snap.exists() && (snap.data() as Record<string, unknown>).status === 'revoked') {
          refsByPath.set(snap.ref.path, snap.ref);
        }
      }
    }

    const refs = Array.from(refsByPath.values());
    if (refs.length === 0) return 0;

    const BATCH_LIMIT = 400;
    for (let i = 0; i < refs.length; i += BATCH_LIMIT) {
      const batch = writeBatch(db);
      for (const ref of refs.slice(i, i + BATCH_LIMIT)) {
        batch.delete(ref);
      }
      await batch.commit();
    }
    return refs.length;
  }

  subscribeAnnouncements(
    onData: (items: SystemAnnouncement[]) => void,
    options?: { includeDrafts?: boolean },
    onError?: (err: Error) => void
  ): () => void {
    const { db } = this.ensureInit();
    const colRef = collection(db, 'system_announcements');
    const q = options?.includeDrafts
      ? query(colRef, limit(50))
      : query(colRef, where('published', '==', true), limit(30));

    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as SystemAnnouncement)
          .sort((a, b) => {
            if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
            return b.createdAt - a.createdAt;
          });
        onData(list);
      },
      (err) => {
        onError?.(err);
      }
    );
  }

  async saveAnnouncement(
    payload: Omit<SystemAnnouncement, 'id' | 'createdAt' | 'updatedAt'> & { id?: string; createdAt?: number }
  ): Promise<SystemAnnouncement> {
    const { auth, db } = this.ensureInit();
    if (!auth.currentUser?.emailVerified) {
      throw new Error('Vui lòng xác thực Email quản trị trước khi đăng thông báo hệ thống.');
    }
    const now = Date.now();
    const id = payload.id?.trim() || generateId('ann');
    const cleanVersion = payload.version.trim().slice(0, 32) || 'Thông báo';
    const cleanTitle = payload.title.trim().slice(0, 160);
    const cleanContent = payload.content.trim().slice(0, 2000);
    if (!cleanTitle || !cleanContent) {
      throw new Error('Vui lòng nhập đầy đủ Tiêu đề và Nội dung thông báo.');
    }

    const record: SystemAnnouncement = {
      id,
      version: cleanVersion,
      title: cleanTitle,
      content: cleanContent,
      pinned: Boolean(payload.pinned),
      published: Boolean(payload.published),
      createdAt: payload.createdAt || now,
      updatedAt: now,
      createdByEmail: (auth.currentUser.email || SUPER_ADMIN_EMAIL).slice(0, 160),
    };

    await setDoc(doc(db, 'system_announcements', id), record);
    return record;
  }

  async deleteAnnouncement(announcementId: string): Promise<void> {
    const { auth, db } = this.ensureInit();
    if (!auth.currentUser?.emailVerified) {
      throw new Error('Vui lòng xác thực Email quản trị trước khi xóa thông báo.');
    }
    await deleteDoc(doc(db, 'system_announcements', announcementId));
  }

  // =====================================================================
  // TABLE QR SELF-ORDER (GUEST + STAFF/OWNER APPROVAL)
  // =====================================================================

  async loadGuestStoreMenu(storeIdentifier: string, tableId: string): Promise<GuestStoreMenuData> {
    const { db } = this.ensureInit();
    const rawIdent = storeIdentifier.trim();
    const cleanTableId = tableId.trim();
    if (!rawIdent || !cleanTableId) {
      throw new Error('Liên kết QR không hợp lệ hoặc thiếu thông tin bàn.');
    }

    let resolvedStoreId = rawIdent;
    const maybeCode = normalizeStoreCode(rawIdent);
    if (maybeCode && !rawIdent.startsWith('store_')) {
      const codeSnap = await getDoc(doc(db, 'store_codes', maybeCode)).catch(() => null);
      if (codeSnap?.exists()) {
        resolvedStoreId = (codeSnap.data() as { storeId: string }).storeId;
      }
    }

    let storeSnap = await getDoc(doc(db, 'stores', resolvedStoreId)).catch(() => null);
    if ((!storeSnap || !storeSnap.exists()) && maybeCode) {
      const codeSnap = await getDoc(doc(db, 'store_codes', maybeCode)).catch(() => null);
      if (codeSnap?.exists()) {
        resolvedStoreId = (codeSnap.data() as { storeId: string }).storeId;
        storeSnap = await getDoc(doc(db, 'stores', resolvedStoreId)).catch(() => null);
      }
    }

    if (!storeSnap || !storeSnap.exists()) {
      throw new Error('Không tìm thấy thông tin quán từ mã QR này.');
    }

    const canonicalStoreId = storeSnap.id;
    const storeData = storeSnap.data() as StoreProfile;

    let tableSnap;
    let menuSnap;
    try {
      [tableSnap, menuSnap] = await Promise.all([
        getDoc(doc(db, 'stores', canonicalStoreId, 'tables', cleanTableId)),
        getDocs(collection(db, 'stores', canonicalStoreId, 'menu_items')),
      ]);
    } catch (err) {
      throw mapFirebaseWritePermissionError(err, 'guest_menu', firebaseConfig.firestoreDatabaseId);
    }

    if (!tableSnap.exists()) {
      throw new Error('Bàn này không còn tồn tại hoặc đã được thay đổi.');
    }
    const table = tableSnap.data() as DiningTable;
    const canonicalTableId = tableSnap.id;

    // Chỉ trả về thông tin menu công khai, tuyệt đối không lộ dữ liệu doanh thu/nhân sự/cài đặt nội bộ
    const sanitizedMenu: MenuItem[] = menuSnap.docs.map((d) => {
      const m = d.data() as MenuItem;
      return {
        id: m.id || d.id,
        sku: m.sku,
        name: m.name,
        category: m.category,
        unit: m.unit,
        price: m.price,
        originalPrice: m.originalPrice,
        description: m.description,
        available: m.available,
        isDrink: m.isDrink,
        accentColor: m.accentColor,
        imageUrl: m.imageUrl,
        recipe: [],
        isCombo: m.isCombo,
        isPinned: Boolean(m.isPinned),
      };
    });

    return {
      storeId: canonicalStoreId,
      storeCode: storeData.storeCode,
      storeName: storeData.name,
      storeAddress: storeData.address,
      storePhone: storeData.phone,
      tableId: canonicalTableId,
      tableName: table.name,
      menuItems: sanitizedMenu,
      toppings: resolveStoreToppings(storeData.toppings),
    };
  }

  async submitGuestQrOrder(payload: SubmitGuestQrOrderPayload): Promise<QrOrder> {
    const { db } = this.ensureInit();
    if (!payload.items || payload.items.length === 0) {
      throw new Error('Vui lòng chọn ít nhất 1 món trước khi gửi.');
    }

    let storeSnap;
    let tableSnap;
    let menuSnap;
    try {
      [storeSnap, tableSnap, menuSnap] = await Promise.all([
        getDoc(doc(db, 'stores', payload.storeId)),
        getDoc(doc(db, 'stores', payload.storeId, 'tables', payload.tableId)),
        getDocs(collection(db, 'stores', payload.storeId, 'menu_items')),
      ]);
    } catch (err) {
      throw mapFirebaseWritePermissionError(err, 'qr_order', firebaseConfig.firestoreDatabaseId);
    }

    if (!storeSnap.exists()) throw new Error('Không tìm thấy cửa hàng.');
    if (!tableSnap.exists()) throw new Error('Bàn này không còn tồn tại.');

    const canonicalStoreId = storeSnap.id;
    const canonicalTableId = tableSnap.id;
    const storeData = storeSnap.data() as StoreProfile;
    const table = tableSnap.data() as DiningTable;
    const menuMap = new Map<string, MenuItem>();
    menuSnap.docs.forEach((d) => {
      const m = d.data() as MenuItem;
      menuMap.set(d.id, m);
      if (m.id) menuMap.set(m.id, m);
    });
    const toppingsMap = new Map(resolveStoreToppings(storeData.toppings).map((t) => [t.id, t]));

    const cleanItems = payload.items.slice(0, 50).map((raw) => {
      const menuItem = menuMap.get(raw.menuItemId);
      if (!menuItem || !menuItem.available) {
        throw new Error(`Món "${raw.menuItemName}" hiện đã tạm hết hàng.`);
      }
      const cleanToppings = (raw.toppings || [])
        .map((t) => toppingsMap.get(t.id) || t)
        .filter((t) => t && t.name);
      const quantity = Math.max(1, Math.min(99, Math.round(raw.quantity || 1)));
      const unitPrice = computeItemUnitPrice(menuItem.price, raw.size, menuItem.isDrink, cleanToppings);
      return stripUndefined({
        menuItemId: menuItem.id || raw.menuItemId,
        menuItemName: menuItem.name,
        category: menuItem.category,
        unit: menuItem.unit || (menuItem.isDrink ? 'Ly' : 'Phần'),
        basePrice: menuItem.price,
        quantity,
        size: raw.size,
        sugar: raw.sugar,
        ice: raw.ice,
        toppings: cleanToppings.map((t) => ({ id: t.id, name: t.name, price: t.price })),
        note: (raw.note || '').trim().slice(0, 140),
        isDrink: menuItem.isDrink,
        unitPrice,
        lineTotal: unitPrice * quantity,
      });
    });

    const id = generateId('qro');
    const estimatedTotal = Math.max(0, cleanItems.reduce((s, it) => s + it.lineTotal, 0));
    const safeTableName = (table.name || payload.tableName || 'Bàn khách').trim().slice(0, 80) || 'Bàn khách';
    const record = stripUndefined({
      id,
      storeId: canonicalStoreId,
      tableId: canonicalTableId,
      tableName: safeTableName,
      guestNote: (payload.guestNote || '').trim().slice(0, 160) || undefined,
      items: cleanItems,
      estimatedTotal,
      status: 'pending' as const,
      createdAt: Date.now(),
    }) as QrOrder;

    try {
      await setDoc(doc(db, 'stores', canonicalStoreId, 'qr_orders', id), record);
    } catch (err) {
      throw mapFirebaseWritePermissionError(err, 'qr_order', firebaseConfig.firestoreDatabaseId);
    }
    return record;
  }

  async approveQrOrder(
    storeId: string,
    qrOrderId: string,
    actor: AuthSession
  ): Promise<{ order: Order; tableName: string; itemCount: number }> {
    const { auth, db } = this.ensureInit();
    const isOwnerSignedIn = Boolean(auth.currentUser && !auth.currentUser.isAnonymous);

    const qrRef = doc(db, 'stores', storeId, 'qr_orders', qrOrderId);
    const [qrSnap, storeSnap, menuSnap, ingSnap] = await Promise.all([
      getDoc(qrRef),
      getDoc(doc(db, 'stores', storeId)),
      getDocs(collection(db, 'stores', storeId, 'menu_items')),
      isOwnerSignedIn
        ? getDocs(collection(db, 'stores', storeId, 'ingredients')).catch(() => null)
        : Promise.resolve(null),
    ]);

    if (!qrSnap.exists()) throw new Error('Không tìm thấy yêu cầu gọi món QR.');
    const qrOrder = qrSnap.data() as QrOrder;
    if (qrOrder.status !== 'pending') {
      throw new Error('Yêu cầu gọi món QR này đã được xử lý trước đó.');
    }

    const storeData = storeSnap.data() as StoreProfile | undefined;
    const menuItems = menuSnap.docs.map((d) => d.data() as MenuItem);
    const menuMap = new Map(menuItems.map((m) => [m.id, m]));
    const ingredients = ingSnap ? ingSnap.docs.map((d) => d.data() as Ingredient) : [];
    const storeToppings = resolveStoreToppings(storeData?.toppings);

    const toppingCostMap = new Map(
      storeToppings.map((tp) => {
        const ingCost = (tp.recipe || []).reduce((acc, r) => {
          const ing = ingredients.find((i) => i.id === r.ingredientId);
          return acc + (ing ? computeIngredientUnitCost(ing) * r.quantity : 0);
        }, 0);
        return [tp.id, ingCost];
      })
    );

    const tableRef = doc(db, 'stores', storeId, 'tables', qrOrder.tableId);
    const now = Date.now();

    const resultOrder = await runTransaction(db, async (tx) => {
      const liveQrSnap = await tx.get(qrRef);
      if (!liveQrSnap.exists()) throw new Error('Yêu cầu gọi món QR không còn tồn tại.');
      const liveQr = liveQrSnap.data() as QrOrder;
      if (liveQr.status !== 'pending') {
        throw new Error('Đơn QR này đã được thiết bị khác xử lý.');
      }

      const tableSnap = await tx.get(tableRef);
      if (!tableSnap.exists()) throw new Error('Không tìm thấy bàn tương ứng.');
      const table = tableSnap.data() as DiningTable;

      let order: Order | null = null;
      let orderRef;
      if (table.activeOrderId) {
        const candidateRef = doc(db, 'stores', storeId, 'orders', table.activeOrderId);
        const orderSnap = await tx.get(candidateRef);
        if (orderSnap.exists()) {
          const existing = orderSnap.data() as Order;
          if (existing.status === 'open' || existing.status === 'waiting_payment') {
            order = existing;
            orderRef = candidateRef;
          }
        }
      }

      if (!order || !orderRef) {
        const orderId = generateId('ord');
        orderRef = doc(db, 'stores', storeId, 'orders', orderId);
        const defaultChannel: SalesChannel = table.zone === 'Mang về' ? 'takeaway' : 'dine_in';
        order = {
          id: orderId,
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
          createdByName: actor.name,
          createdAt: now,
          paidAt: null,
        };
        tx.update(tableRef, {
          activeOrderId: orderId,
          status: 'serving',
          openedAt: table.openedAt || now,
        });
      }

      let addedSubtotal = 0;
      let addedCogs = 0;
      let itemUnits = 0;

      for (const qItem of liveQr.items) {
        const menuItem = menuMap.get(qItem.menuItemId);
        const baseCogs =
          menuItem && ingredients.length > 0
            ? computeRecipeCogs(menuItem, ingredients, menuItems).cogs
            : 0;
        const toppingsCogs = (qItem.toppings || []).reduce(
          (acc, t) => acc + (toppingCostMap.get(t.id) || 0),
          0
        );
        const unitCogs = Math.round((baseCogs + toppingsCogs) * 100) / 100;
        const unitPrice = Math.max(
          0,
          menuItem
            ? resolveMenuItemPriceForChannel(menuItem, order.channel) +
                (qItem.unitPrice - qItem.basePrice)
            : qItem.unitPrice
        );

        itemUnits += qItem.quantity;
        addedSubtotal += unitPrice * qItem.quantity;
        addedCogs += unitCogs * qItem.quantity;

        const itemId = generateId('item');
        const orderItem = stripUndefined({
          id: itemId,
          orderId: order.id,
          tableId: table.id,
          tableName: table.name,
          menuItemId: qItem.menuItemId,
          menuItemName: qItem.menuItemName,
          unit: qItem.unit || (qItem.isDrink ? 'Ly' : 'Phần'),
          quantity: qItem.quantity,
          basePrice: qItem.basePrice,
          unitPrice,
          unitCogs,
          size: qItem.size,
          sugar: qItem.sugar,
          ice: qItem.ice,
          toppings: qItem.toppings || [],
          note: [qItem.note, liveQr.guestNote ? `(QR: ${liveQr.guestNote})` : '']
            .filter(Boolean)
            .join(' — '),
          status: 'active' as const,
          orderedByName: `Khách QR · Duyệt bởi ${actor.name}`,
          orderedByRole: actor.role,
          orderedAt: now,
          updatedAt: now,
        }) as unknown as OrderItem;
        tx.set(doc(db, 'stores', storeId, 'order_items', itemId), orderItem);
      }

      const nextSubtotal = (order.subtotal || 0) + addedSubtotal;
      const nextTotalCogs = Math.round(((order.totalCogs || 0) + addedCogs) * 100) / 100;
      const discountAmt =
        order.discountType === 'percent'
          ? Math.round((nextSubtotal * (order.discountValue || 0)) / 100)
          : Math.min(nextSubtotal, order.discountValue || 0);
      const afterDiscount = Math.max(0, nextSubtotal - discountAmt - (order.pointsDiscount || 0));
      const vatAmt = Math.round((afterDiscount * (order.vatPercent || 0)) / 100);
      const totalAmt = afterDiscount + vatAmt;
      const platFee = computePlatformFee(nextSubtotal, order.platformFeePercent || 0);

      const nextOrder = stripUndefined({
        ...order,
        subtotal: nextSubtotal,
        discountAmount: discountAmt,
        vatAmount: vatAmt,
        totalAmount: totalAmt,
        platformFeeAmount: platFee,
        totalCogs: nextTotalCogs,
      }) as unknown as Order;

      tx.set(orderRef, nextOrder);
      tx.update(qrRef, {
        status: 'approved',
        processedAt: now,
        processedBy: actor.name,
        orderId: nextOrder.id,
      });

      const logId = generateId('log');
      tx.set(doc(db, 'stores', storeId, 'audit_logs', logId), {
        id: logId,
        action: 'qr_order',
        actorName: actor.name,
        actorRole: actor.role,
        details: `Duyệt đơn QR tại ${table.name} (${itemUnits} món — Đơn ${nextOrder.orderCode})`,
        amountImpact: liveQr.estimatedTotal,
        createdAt: now,
      } satisfies AuditLog);

      return { order: nextOrder, tableName: table.name, itemCount: itemUnits };
    });

    return resultOrder;
  }

  async rejectQrOrder(storeId: string, qrOrderId: string, actor: AuthSession): Promise<void> {
    const { db } = this.ensureInit();
    const qrRef = doc(db, 'stores', storeId, 'qr_orders', qrOrderId);
    const snap = await getDoc(qrRef).catch(() => null);
    const qrOrder = snap?.data() as QrOrder | undefined;
    const batch = writeBatch(db);
    batch.delete(qrRef);
    if (qrOrder) {
      const logId = generateId('log');
      batch.set(doc(db, 'stores', storeId, 'audit_logs', logId), {
        id: logId,
        action: 'qr_order',
        actorName: actor.name,
        actorRole: actor.role,
        details: `Từ chối / hủy yêu cầu gọi món QR tại ${qrOrder.tableName} (~${qrOrder.estimatedTotal.toLocaleString('vi-VN')}đ)`,
        amountImpact: 0,
        createdAt: Date.now(),
      } satisfies AuditLog);
    }
    await batch.commit();
  }

  // =====================================================================
  // STAFF ATTENDANCE & PAYROLL TIME LOGS
  // =====================================================================

  async checkInStaff(storeId: string, actor: AuthSession): Promise<TimeLog> {
    const { db } = this.ensureInit();
    let existingSnap;
    try {
      existingSnap = await getDocs(
        query(collection(db, 'stores', storeId, 'time_logs'), where('staffId', '==', actor.uid), limit(25))
      );
    } catch (err) {
      throw mapFirebaseWritePermissionError(err, 'time_log', firebaseConfig.firestoreDatabaseId);
    }
    const openDoc = existingSnap.docs
      .map((d) => d.data() as TimeLog)
      .find((t) => t.checkOut === null);
    if (openDoc) return openDoc;

    const credentialHash =
      actor.staffCredentialHash ||
      (actor.email && actor.phone ? hashStaffCredential(actor.email, actor.phone, storeId) : undefined);

    // Lấy mức lương mới nhất nếu có trên staff_lookup
    let wageType = actor.wageType || 'hourly';
    let wageRate = Math.max(0, Number(actor.wageRate) || 0);
    if (credentialHash) {
      const lookup = await getDoc(doc(db, 'staff_lookup', credentialHash)).catch(() => null);
      if (lookup?.exists()) {
        const d = lookup.data();
        wageType = d.wageType === 'per_shift' ? 'per_shift' : 'hourly';
        wageRate = Math.max(0, Number(d.wageRate) || 0);
      }
    }

    const now = Date.now();
    const id = generateId('tlog');
    const log = stripUndefined({
      id,
      storeId,
      staffId: actor.uid,
      staffName: actor.name,
      staffRole: actor.role === 'cashier' ? 'cashier' : 'order',
      staffCredentialHash: credentialHash,
      checkIn: now,
      checkOut: null,
      totalMinutes: 0,
      wageType,
      wageRate,
      estimatedPay: 0,
      createdAt: now,
      updatedAt: now,
    }) as TimeLog;

    try {
      await setDoc(doc(db, 'stores', storeId, 'time_logs', id), log);
    } catch (err) {
      throw mapFirebaseWritePermissionError(err, 'time_log', firebaseConfig.firestoreDatabaseId);
    }
    return log;
  }

  async checkOutStaff(storeId: string, timeLogId: string, actor: AuthSession): Promise<TimeLog> {
    const { db } = this.ensureInit();
    const ref = doc(db, 'stores', storeId, 'time_logs', timeLogId);
    let snap;
    try {
      snap = await getDoc(ref);
    } catch (err) {
      throw mapFirebaseWritePermissionError(err, 'time_log', firebaseConfig.firestoreDatabaseId);
    }
    if (!snap.exists()) throw new Error('Không tìm thấy phiên chấm công đang mở.');
    const existing = snap.data() as TimeLog;
    if (existing.checkOut !== null) return existing;

    const credentialHash =
      existing.staffCredentialHash ||
      actor.staffCredentialHash ||
      (actor.email && actor.phone ? hashStaffCredential(actor.email, actor.phone, storeId) : undefined);

    let wageType = existing.wageType || actor.wageType || 'hourly';
    let wageRate = Math.max(0, Number(existing.wageRate ?? actor.wageRate ?? 0));
    if (credentialHash) {
      const lookup = await getDoc(doc(db, 'staff_lookup', credentialHash)).catch(() => null);
      if (lookup?.exists()) {
        const d = lookup.data();
        wageType = d.wageType === 'per_shift' ? 'per_shift' : 'hourly';
        wageRate = Math.max(0, Number(d.wageRate) || 0);
      }
    }

    const now = Date.now();
    const totalMinutes = computeShiftDurationMinutes(existing.checkIn, now);
    const estimatedPay = computeShiftEstimatedPay(totalMinutes, wageType, wageRate);

    const updated = stripUndefined({
      ...existing,
      checkOut: now,
      totalMinutes,
      wageType,
      wageRate,
      estimatedPay,
      staffCredentialHash: credentialHash,
      updatedAt: now,
    }) as TimeLog;

    try {
      await setDoc(ref, updated, { merge: true });
    } catch (err) {
      throw mapFirebaseWritePermissionError(err, 'time_log', firebaseConfig.firestoreDatabaseId);
    }
    return updated;
  }

  async saveTimeLog(storeId: string, log: TimeLog, actor: AuthSession): Promise<TimeLog> {
    const { db } = this.ensureInit();
    const now = Date.now();
    const id = log.id || generateId('tlog');
    const wageType = log.wageType === 'per_shift' ? 'per_shift' : 'hourly';
    const wageRate = Math.max(0, Number(log.wageRate) || 0);
    const totalMinutes =
      log.checkOut !== null ? computeShiftDurationMinutes(log.checkIn, log.checkOut) : 0;
    const estimatedPay =
      log.checkOut !== null ? computeShiftEstimatedPay(totalMinutes, wageType, wageRate) : 0;

    const clean = stripUndefined({
      ...log,
      id,
      storeId,
      wageType,
      wageRate,
      totalMinutes,
      estimatedPay,
      editedByOwner: actor.role === 'owner' || actor.role === 'super_admin',
      createdAt: log.createdAt || now,
      updatedAt: now,
    }) as TimeLog;

    try {
      await setDoc(doc(db, 'stores', storeId, 'time_logs', id), clean);
    } catch (err) {
      throw mapFirebaseWritePermissionError(err, 'time_log', firebaseConfig.firestoreDatabaseId);
    }
    return clean;
  }

  async deleteTimeLog(storeId: string, timeLogId: string): Promise<void> {
    const { db } = this.ensureInit();
    try {
      await deleteDoc(doc(db, 'stores', storeId, 'time_logs', timeLogId));
    } catch (err) {
      throw mapFirebaseWritePermissionError(err, 'time_log', firebaseConfig.firestoreDatabaseId);
    }
  }

  // =====================================================================
  // MONTHLY FIXED COSTS (OPEX)
  // =====================================================================

  async saveFixedCostsForMonth(
    storeId: string,
    monthKey: string,
    items: FixedCostItem[]
  ): Promise<void> {
    const { db } = this.ensureInit();
    try {
      const existingSnap = await getDocs(
        query(collection(db, 'stores', storeId, 'fixed_costs'), where('monthKey', '==', monthKey))
      );
      const batch = writeBatch(db);
      const incomingIds = new Set(items.map((i) => i.id).filter(Boolean));
      existingSnap.docs.forEach((d) => {
        if (!incomingIds.has(d.id)) {
          batch.delete(d.ref);
        }
      });
      const now = Date.now();
      items.forEach((c) => {
        const id = c.id || generateId('opex');
        const record = stripUndefined({
          ...c,
          id,
          storeId,
          monthKey,
          amount: Math.max(0, Math.round(Number(c.amount) || 0)),
          updatedAt: now,
        }) as FixedCostItem;
        batch.set(doc(db, 'stores', storeId, 'fixed_costs', id), record);
      });
      await batch.commit();
    } catch (err) {
      throw mapFirebaseWritePermissionError(err, 'fixed_cost', firebaseConfig.firestoreDatabaseId);
    }
  }

  // =====================================================================
  // SPLIT BILL, QUICK-PIN BEST SELLERS, BULK RESTOCK
  // =====================================================================

  async splitAndCheckoutOrder(
    storeId: string,
    payload: SplitAndCheckoutOrderPayload
  ): Promise<Order> {
    const { auth, db } = this.ensureInit();
    const isOwnerSignedIn = Boolean(auth.currentUser && !auth.currentUser.isAnonymous);

    const origOrderRef = doc(db, 'stores', storeId, 'orders', payload.orderId);
    const tableRef = doc(db, 'stores', storeId, 'tables', payload.tableId);
    const [storeSnap, menuSnap, itemsSnap] = await Promise.all([
      getDoc(doc(db, 'stores', storeId)),
      getDocs(collection(db, 'stores', storeId, 'menu_items')),
      getDocs(
        query(collection(db, 'stores', storeId, 'order_items'), where('orderId', '==', payload.orderId))
      ),
    ]);

    const storeProfile = storeSnap.data() as StoreProfile | undefined;
    const menuItems = menuSnap.docs.map((d) => d.data() as MenuItem);
    const itemsMap = new Map(itemsSnap.docs.map((d) => [d.id, d.data() as OrderItem]));
    const now = Date.now();
    const splitOrderId = generateId('ord');
    const splitOrderCode = generateOrderCode();
    const splitOrderRef = doc(db, 'stores', storeId, 'orders', splitOrderId);

    const { splitOrder, splitItems } = await runTransaction(db, async (tx) => {
      const liveOrigSnap = await tx.get(origOrderRef);
      if (!liveOrigSnap.exists()) throw new Error('Không tìm thấy hóa đơn gốc để tách.');
      const origOrder = liveOrigSnap.data() as Order;
      if (origOrder.status === 'paid' || origOrder.status === 'cancelled') {
        throw new Error('Hóa đơn gốc đã kết thúc trên một thiết bị khác.');
      }

      const chosenItems: OrderItem[] = [];
      let splitUnits = 0;
      const workingItems = new Map<string, OrderItem>(
        Array.from(itemsMap.entries()).map(([k, v]) => [k, { ...v }])
      );

      for (const sel of payload.selections) {
        const reqQty = Math.max(0, Math.round(sel.quantity || 0));
        if (reqQty <= 0) continue;
        const itemRef = doc(db, 'stores', storeId, 'order_items', sel.orderItemId);
        const liveItemSnap = await tx.get(itemRef);
        if (!liveItemSnap.exists()) continue;
        const origItem = liveItemSnap.data() as OrderItem;
        if (origItem.orderId !== origOrder.id || isItemCancelled(origItem)) continue;

        const effectiveQty = Math.min(origItem.quantity, reqQty);
        if (effectiveQty <= 0) continue;
        splitUnits += effectiveQty;

        if (effectiveQty >= origItem.quantity) {
          tx.update(itemRef, { orderId: splitOrderId, updatedAt: now });
          const moved: OrderItem = { ...origItem, orderId: splitOrderId, updatedAt: now };
          chosenItems.push(moved);
          workingItems.set(origItem.id, moved);
        } else {
          const remainQty = origItem.quantity - effectiveQty;
          tx.update(itemRef, { quantity: remainQty, updatedAt: now });
          workingItems.set(origItem.id, { ...origItem, quantity: remainQty, updatedAt: now });

          const clonedId = generateId('item');
          const cloned = stripUndefined({
            ...origItem,
            id: clonedId,
            orderId: splitOrderId,
            quantity: effectiveQty,
            updatedAt: now,
          }) as unknown as OrderItem;
          tx.set(doc(db, 'stores', storeId, 'order_items', clonedId), cloned);
          chosenItems.push(cloned);
        }
      }

      if (chosenItems.length === 0) {
        throw new Error('Vui lòng chọn ít nhất 1 món để tách thanh toán.');
      }

      const splitTotals = computeOrderTotals({
        items: chosenItems,
        discountType: 'amount',
        discountValue: 0,
        vatPercent: payload.vatPercent,
        pointsDiscount: 0,
        platformFeePercent: payload.platformFeePercent,
      });

      const createdSplit = stripUndefined({
        id: splitOrderId,
        orderCode: splitOrderCode,
        tableId: origOrder.tableId,
        tableName: `${origOrder.tableName} (Tách đơn)`,
        channel: payload.channel,
        platformFeePercent: payload.platformFeePercent,
        platformFeeAmount: splitTotals.platformFeeAmount,
        status: 'paid' as const,
        subtotal: splitTotals.subtotal,
        discountType: 'amount' as const,
        discountValue: 0,
        discountAmount: 0,
        orderNote: [
          `Tách từ đơn ${origOrder.orderCode}`,
          payload.orderNote?.trim() || '',
        ]
          .filter(Boolean)
          .join(' · '),
        orderType: 'pos' as const,
        vatPercent: payload.vatPercent,
        vatAmount: splitTotals.vatAmount,
        totalAmount: splitTotals.totalAmount,
        totalCogs: splitTotals.totalCogs,
        paymentMethod: payload.paymentMethod,
        cashPaid: payload.cashPaid,
        transferPaid: payload.transferPaid,
        changeGiven: payload.changeGiven,
        createdByName: payload.actor.name,
        paidByName: payload.actor.name,
        createdAt: now,
        paidAt: now,
      }) as unknown as Order;

      tx.set(splitOrderRef, createdSplit);

      const remaining = Array.from(workingItems.values()).filter(
        (it) => it.orderId === origOrder.id && !isItemCancelled(it)
      );
      if (remaining.length === 0) {
        tx.update(origOrderRef, { status: 'cancelled' });
        tx.update(tableRef, { status: 'available', activeOrderId: null, openedAt: null });
      } else {
        const origTotals = computeOrderTotals({
          items: remaining,
          discountType: origOrder.discountType,
          discountValue: origOrder.discountValue,
          vatPercent: origOrder.vatPercent,
          pointsDiscount: origOrder.pointsDiscount || 0,
          platformFeePercent: origOrder.platformFeePercent || 0,
        });
        tx.update(origOrderRef, {
          subtotal: origTotals.subtotal,
          discountAmount: origTotals.discountAmount,
          vatAmount: origTotals.vatAmount,
          totalAmount: origTotals.totalAmount,
          platformFeeAmount: origTotals.platformFeeAmount,
          totalCogs: origTotals.totalCogs,
        });
      }

      const logId = generateId('log');
      tx.set(doc(db, 'stores', storeId, 'audit_logs', logId), {
        id: logId,
        action: 'split_bill',
        actorName: payload.actor.name,
        actorRole: payload.actor.role,
        details: `Tách ${splitUnits} phần từ ${origOrder.orderCode} (${origOrder.tableName}) -> Hóa đơn ${splitOrderCode} (${splitTotals.totalAmount.toLocaleString('vi-VN')}đ)`,
        amountImpact: splitTotals.totalAmount,
        createdAt: now,
      } satisfies AuditLog);

      return { splitOrder: createdSplit, splitItems: chosenItems };
    });

    if (isOwnerSignedIn) {
      const [ingSnap, shiftSnap] = await Promise.all([
        getDocs(collection(db, 'stores', storeId, 'ingredients')),
        getDocs(query(collection(db, 'stores', storeId, 'shifts'), where('status', '==', 'open'))),
      ]);
      const batch = writeBatch(db);
      const storeToppings = resolveStoreToppings(storeProfile?.toppings);
      const deductions = computeStockDeductions(splitItems, menuItems, storeToppings);
      ingSnap.docs.forEach((d) => {
        const ing = d.data() as Ingredient;
        const used = deductions[ing.id];
        if (used && used > 0) {
          const roundedUsed = Math.round(used * 100) / 100;
          const nextStock = Math.max(0, Math.round((ing.currentStock - roundedUsed) * 100) / 100);
          batch.update(d.ref, { currentStock: nextStock });
          const movId = generateId('mov');
          batch.set(doc(db, 'stores', storeId, 'stock_movements', movId), {
            id: movId,
            ingredientId: ing.id,
            ingredientName: ing.name,
            baseUnit: ing.baseUnit,
            type: 'sale',
            deltaBaseQty: -roundedUsed,
            previousStock: ing.currentStock,
            newStock: nextStock,
            unitCostAtTime: Math.round(computeIngredientUnitCost(ing) * 100) / 100,
            referenceCode: splitOrder.orderCode,
            note: `Tách đơn xuất bán ${splitOrder.tableName}`,
            actorName: payload.actor.name,
            createdAt: now,
          } satisfies StockMovement);
        }
      });

      if (!shiftSnap.empty) {
        const netCash = Math.max(0, payload.cashPaid - payload.changeGiven);
        batch.update(shiftSnap.docs[0].ref, {
          cashSales: increment(netCash),
          transferSales: increment(payload.transferPaid),
        });
      }
      await batch.commit();
    }

    return splitOrder;
  }

  async toggleMenuPin(storeId: string, itemId: string, isPinned: boolean): Promise<void> {
    const { db } = this.ensureInit();
    if (isPinned) {
      const pinnedSnap = await getDocs(
        query(collection(db, 'stores', storeId, 'menu_items'), where('isPinned', '==', true))
      );
      const otherCount = pinnedSnap.docs.filter((d) => d.id !== itemId).length;
      if (otherCount >= 8) {
        throw new Error('Chỉ ghim tối đa 8 món bán chạy để hiển thị gọn trên POS.');
      }
    }
    await updateDoc(doc(db, 'stores', storeId, 'menu_items', itemId), { isPinned });
    void this.syncPublicMenuSnapshot(storeId).catch(() => undefined);
  }

  // =====================================================================
  // REMOTE ORDERING, MENU SNAPSHOT CACHE & REAL-TIME TRACKING
  // =====================================================================

  private async resolveStoreIdFromIdentifier(storeIdentifier: string): Promise<string> {
    const { db } = this.ensureInit();
    const rawIdent = storeIdentifier.trim();
    if (!rawIdent) {
      throw new Error('Liên kết cửa hàng không hợp lệ.');
    }

    let resolvedStoreId = rawIdent;
    const maybeCode = normalizeStoreCode(rawIdent);
    if (maybeCode && !rawIdent.startsWith('store_')) {
      const codeSnap = await getDoc(doc(db, 'store_codes', maybeCode)).catch(() => null);
      if (codeSnap?.exists()) {
        resolvedStoreId = (codeSnap.data() as { storeId: string }).storeId;
      }
    }

    return resolvedStoreId;
  }

  async syncPublicMenuSnapshot(storeId: string): Promise<PublicMenuSnapshot> {
    const { db } = this.ensureInit();
    const [storeSnap, tablesSnap, menuSnap, promosSnap] = await Promise.all([
      getDoc(doc(db, 'stores', storeId)),
      getDocs(collection(db, 'stores', storeId, 'tables')).catch(() => null),
      getDocs(collection(db, 'stores', storeId, 'menu_items')).catch(() => null),
      getDocs(collection(db, 'stores', storeId, 'promotions')).catch(() => null),
    ]);

    if (!storeSnap.exists()) {
      throw new Error('Không tìm thấy thông tin cửa hàng để đồng bộ menu công khai.');
    }

    const store = storeSnap.data() as StoreProfile;
    const tables = tablesSnap ? tablesSnap.docs.map((d) => d.data() as DiningTable) : [];
    const menuItems = menuSnap ? menuSnap.docs.map((d) => d.data() as MenuItem) : [];
    const promotions = promosSnap ? promosSnap.docs.map((d) => d.data() as Promotion) : [];

    const snapshot = stripUndefinedDeep(
      buildPublicMenuSnapshotFromStore({ store, tables, menuItems, promotions })
    );

    try {
      await setDoc(doc(db, 'public_menus', storeId), snapshot);
    } catch (err) {
      throw mapFirebaseWritePermissionError(err, 'public_menu', firebaseConfig.firestoreDatabaseId);
    }

    setCachedPublicMenuSnapshot(snapshot);
    return snapshot;
  }

  async loadPublicMenuSnapshot(
    storeIdentifier: string,
    options?: { forceRefresh?: boolean }
  ): Promise<PublicMenuSnapshot> {
    const { db } = this.ensureInit();
    const rawIdent = storeIdentifier.trim();
    if (!rawIdent) {
      throw new Error('Liên kết đặt hàng không hợp lệ.');
    }

    if (!options?.forceRefresh) {
      const cached = getCachedPublicMenuSnapshot(rawIdent);
      if (cached) return cached;
    }

    const resolvedStoreId = await this.resolveStoreIdFromIdentifier(rawIdent);
    if (!options?.forceRefresh && resolvedStoreId !== rawIdent) {
      const cachedByCanonical = getCachedPublicMenuSnapshot(resolvedStoreId);
      if (cachedByCanonical) {
        setCachedPublicMenuSnapshot(cachedByCanonical, rawIdent);
        return cachedByCanonical;
      }
    }

    // Layer 1: Single-document read on public_menus/{storeId} (no collection onSnapshot for guests)
    const pubSnap = await getDoc(doc(db, 'public_menus', resolvedStoreId)).catch(() => null);
    if (pubSnap?.exists()) {
      const data = pubSnap.data() as PublicMenuSnapshot;
      const normalized: PublicMenuSnapshot = {
        ...data,
        deliverySettings: resolveDeliverySettings(data.deliverySettings),
        toppings: data.toppings || [],
        menuItems: (data.menuItems || []).map((m) => ({ ...m, isPinned: Boolean(m.isPinned) })),
        vouchers: data.vouchers || [],
        tables: data.tables || [],
      };
      setCachedPublicMenuSnapshot(normalized, rawIdent);
      return normalized;
    }

    // Backward-compatibility fallback if owner hasn't signed in to backfill public_menus/{storeId} yet
    let storeSnap = await getDoc(doc(db, 'stores', resolvedStoreId)).catch(() => null);
    let finalStoreId = resolvedStoreId;
    const maybeCode = normalizeStoreCode(rawIdent);
    if ((!storeSnap || !storeSnap.exists()) && maybeCode) {
      const codeSnap = await getDoc(doc(db, 'store_codes', maybeCode)).catch(() => null);
      if (codeSnap?.exists()) {
        finalStoreId = (codeSnap.data() as { storeId: string }).storeId;
        storeSnap = await getDoc(doc(db, 'stores', finalStoreId)).catch(() => null);
      }
    }

    if (!storeSnap || !storeSnap.exists()) {
      throw new Error('Không tìm thấy thông tin cửa hàng từ liên kết này.');
    }

    const storeData = storeSnap.data() as StoreProfile;
    let tablesSnap;
    let menuSnap;
    let promosSnap;
    try {
      [tablesSnap, menuSnap, promosSnap] = await Promise.all([
        getDocs(collection(db, 'stores', finalStoreId, 'tables')),
        getDocs(collection(db, 'stores', finalStoreId, 'menu_items')),
        getDocs(collection(db, 'stores', finalStoreId, 'promotions')).catch(() => null),
      ]);
    } catch (err) {
      throw mapFirebaseWritePermissionError(err, 'guest_menu', firebaseConfig.firestoreDatabaseId);
    }

    const tables = tablesSnap.docs.map((d) => d.data() as DiningTable);
    const menuItems = menuSnap.docs.map((d) => d.data() as MenuItem);
    const promotions = promosSnap ? promosSnap.docs.map((d) => d.data() as Promotion) : [];

    const fallbackSnapshot = buildPublicMenuSnapshotFromStore({
      store: storeData,
      tables,
      menuItems,
      promotions,
    });
    setCachedPublicMenuSnapshot(fallbackSnapshot, rawIdent);
    return fallbackSnapshot;
  }

  async submitPublicOrder(payload: SubmitPublicOrderPayload): Promise<PublicOrder> {
    const { db } = this.ensureInit();
    if (!payload.items || payload.items.length === 0) {
      throw new Error('Vui lòng chọn ít nhất 1 món trước khi gửi.');
    }

    const orderId = (payload.orderId || '').trim() || generatePublicOrderId();
    const existingOrderSnap = await getDoc(doc(db, 'public_orders', orderId)).catch(() => null);
    if (existingOrderSnap?.exists()) {
      return existingOrderSnap.data() as PublicOrder;
    }

    const snapshot = await this.loadPublicMenuSnapshot(payload.storeId);
    const canonicalStoreId = snapshot.storeId;
    let ownerUid = snapshot.ownerUid;
    if (!ownerUid) {
      const stSnap = await getDoc(doc(db, 'stores', canonicalStoreId)).catch(() => null);
      ownerUid = (stSnap?.data() as StoreProfile | undefined)?.ownerUid;
    }

    const delSettings = resolveDeliverySettings(snapshot.deliverySettings);
    if (payload.fulfillment !== 'table' && !delSettings.onlineOpen) {
      throw new Error(delSettings.pausedMessage || 'Quán đang tạm ngưng nhận đơn trực tuyến.');
    }

    let table: { id: string; name: string } | undefined;
    if (payload.fulfillment === 'table') {
      table = (snapshot.tables || []).find((t) => t.id === payload.tableId);
      if (!table) {
        const directTableSnap = payload.tableId
          ? await getDoc(doc(db, 'stores', canonicalStoreId, 'tables', payload.tableId)).catch(() => null)
          : null;
        if (directTableSnap?.exists()) {
          const td = directTableSnap.data() as DiningTable;
          table = { id: directTableSnap.id, name: td.name };
        }
      }
      if (!table) throw new Error('Bàn này không còn tồn tại hoặc đã được thay đổi.');
    } else {
      if (!payload.customerName.trim()) {
        throw new Error('Vui lòng nhập họ tên người nhận.');
      }
      if (!isValidVietnamPhone(payload.customerPhone)) {
        throw new Error('Số điện thoại không hợp lệ (cần đúng 10 số, VD: 0901234567).');
      }
      if (payload.fulfillment === 'delivery' && !payload.customerAddress?.trim()) {
        throw new Error('Vui lòng nhập địa chỉ giao hàng chi tiết.');
      }
    }

    const menuMap = new Map(snapshot.menuItems.map((m) => [m.id, m]));
    const toppingsMap = new Map((snapshot.toppings || []).map((t) => [t.id, t]));
    const cleanItems: PublicOrderItemLine[] = payload.items.slice(0, 50).map((raw, idx) => {
      const menuItem = menuMap.get(raw.menuItemId);
      if (!menuItem || !menuItem.available) {
        throw new Error(`Món "${raw.menuItemName}" hiện đã tạm hết hàng.`);
      }
      const cleanToppings = (raw.toppings || [])
        .map((t) => toppingsMap.get(t.id) || t)
        .filter((t) => t && t.name);
      const quantity = Math.max(1, Math.min(99, Math.round(raw.quantity || 1)));
      const unitPrice = computeItemUnitPrice(menuItem.price, raw.size, menuItem.isDrink, cleanToppings);
      return {
        lineId: `ln_${idx}_${generateId('it').slice(-6)}`,
        menuItemId: menuItem.id,
        menuItemName: menuItem.name,
        category: menuItem.category,
        unit: menuItem.unit || (menuItem.isDrink ? 'Ly' : 'Phần'),
        basePrice: menuItem.price,
        quantity,
        size: raw.size,
        sugar: raw.sugar,
        ice: raw.ice,
        toppings: cleanToppings.map((t) => ({ id: t.id, name: t.name, price: Number(t.price) || 0 })),
        note: (raw.note || '').trim().slice(0, 140),
        isDrink: menuItem.isDrink,
        unitPrice,
        lineTotal: unitPrice * quantity,
        checked: false,
      };
    });

    const subtotal = cleanItems.reduce((s, it) => s + it.lineTotal, 0);
    const matchedPromo = payload.voucherCode
      ? (snapshot.vouchers || []).find(
          (v) => v.code.toUpperCase() === payload.voucherCode!.trim().toUpperCase()
        )
      : undefined;

    const pricing = computeDeliveryPricing({
      subtotal,
      fulfillment: payload.fulfillment,
      settings: delSettings,
      voucher: matchedPromo || null,
    });

    if (payload.fulfillment === 'delivery' && !pricing.meetsMinOrder) {
      throw new Error(
        `Đơn giao tận nơi tối thiểu ${delSettings.minOrderAmount.toLocaleString('vi-VN')}đ (thiếu ${pricing.minOrderShortfall.toLocaleString('vi-VN')}đ).`
      );
    }

    const now = Date.now();
    const hasBank = Boolean(snapshot.bank?.bankBin && snapshot.bank?.accountNo?.trim());
    const cleanPhone = payload.fulfillment === 'table' ? '' : normalizePhone(payload.customerPhone);
    const record = stripUndefinedDeep<PublicOrder>({
      id: orderId,
      orderCode: orderId,
      storeId: canonicalStoreId,
      storeCode: snapshot.storeCode,
      ownerUid: ownerUid || undefined,
      activeForStoreId: canonicalStoreId,
      active: true,
      storeName: snapshot.storeName,
      storePhone: snapshot.storePhone || undefined,
      fulfillment: payload.fulfillment,
      ...(table ? { tableId: table.id, tableName: table.name } : {}),
      customerName:
        payload.fulfillment === 'table'
          ? `Khách ${table?.name || 'tại bàn'}`
          : payload.customerName.trim().slice(0, 100),
      customerPhone: cleanPhone,
      ...(payload.fulfillment === 'delivery' && payload.customerAddress?.trim()
        ? { customerAddress: payload.customerAddress.trim().slice(0, 260) }
        : {}),
      ...(payload.orderNote?.trim() ? { orderNote: payload.orderNote.trim().slice(0, 200) } : {}),
      paymentMethod: payload.paymentMethod === 'vietqr' && hasBank ? 'vietqr' : 'cod',
      items: cleanItems,
      subtotal,
      shippingFee: pricing.shippingFee,
      ...(matchedPromo && !pricing.voucherReason
        ? { voucherCode: matchedPromo.code, voucherName: matchedPromo.name }
        : {}),
      discountAmount: pricing.discountAmount,
      totalAmount: pricing.totalAmount,
      status: 'pending',
      estimatedTimeText: delSettings.estimatedTimeText || '15 - 25 phút',
      ...(hasBank ? { bank: snapshot.bank } : {}),
      createdAt: now,
      updatedAt: now,
    });

    const batch = writeBatch(db);
    batch.set(doc(db, 'public_orders', orderId), record);
    batch.set(doc(db, 'stores', canonicalStoreId, 'remote_orders', orderId), record);
    try {
      await batch.commit();
    } catch (err) {
      throw mapFirebaseWritePermissionError(err, 'public_order', firebaseConfig.firestoreDatabaseId);
    }
    return record;
  }

  subscribePublicOrder(
    orderId: string,
    onData: (order: PublicOrder | null) => void,
    onError?: (err: Error) => void
  ): () => void {
    const { db } = this.ensureInit();
    let disposed = false;
    let unsub: (() => void) | null = null;

    unsub = onSnapshot(
      doc(db, 'public_orders', orderId),
      (snap) => {
        if (disposed) return;
        const ord = snap.exists() ? (snap.data() as PublicOrder) : null;
        onData(ord);
        if (ord && (ord.status === 'completed' || ord.status === 'cancelled')) {
          disposed = true;
          unsub?.();
        }
      },
      (err) => {
        if (disposed) return;
        onError?.(err instanceof Error ? err : new Error('Không thể theo dõi đơn hàng theo thời gian thực.'));
      }
    );

    return () => {
      disposed = true;
      unsub?.();
    };
  }

  async togglePublicOrderItemCheck(
    storeId: string,
    orderId: string,
    lineId: string,
    checked: boolean,
    actor: AuthSession
  ): Promise<void> {
    const { auth, db } = this.ensureInit();
    const isOwnerSignedIn = Boolean(auth.currentUser && !auth.currentUser.isAnonymous);
    const remoteRef = doc(db, 'stores', storeId, 'remote_orders', orderId);
    const pubRef = doc(db, 'public_orders', orderId);

    const remoteSnap = await getDoc(remoteRef);
    const live = (remoteSnap.exists()
      ? remoteSnap.data()
      : (await getDoc(pubRef)).data()) as PublicOrder | undefined;
    if (!live) return;

    const now = Date.now();
    const nextItems = (live.items || []).map((it) =>
      it.lineId === lineId ? { ...it, checked: Boolean(checked) } : it
    );
    const authMeta =
      !isOwnerSignedIn && actor.staffCredentialHash
        ? { staffCredentialHash: actor.staffCredentialHash, staffId: actor.uid }
        : {};

    const updated = stripUndefinedDeep<PublicOrder>({
      ...live,
      items: nextItems,
      updatedAt: now,
      ...authMeta,
    });

    const batch = writeBatch(db);
    batch.set(remoteRef, updated);
    batch.set(pubRef, updated);
    await batch.commit();
  }

  async transitionPublicOrderStatus(
    storeId: string,
    orderId: string,
    nextStatus: PublicOrderStatus,
    actor: AuthSession,
    meta?: { shipperName?: string; shipperPhone?: string; cancelReason?: string }
  ): Promise<PublicOrder> {
    const { auth, db } = this.ensureInit();
    const isOwnerSignedIn = Boolean(auth.currentUser && !auth.currentUser.isAnonymous);

    const remoteRef = doc(db, 'stores', storeId, 'remote_orders', orderId);
    const pubRef = doc(db, 'public_orders', orderId);
    const [remoteSnap, pubSnap, storeSnap] = await Promise.all([
      getDoc(remoteRef),
      getDoc(pubRef).catch(() => null),
      getDoc(doc(db, 'stores', storeId)),
    ]);

    const pub = (remoteSnap.exists()
      ? remoteSnap.data()
      : pubSnap?.exists()
        ? pubSnap.data()
        : undefined) as PublicOrder | undefined;
    if (!pub) throw new Error('Không tìm thấy đơn đặt hàng.');

    const storeData = storeSnap.data() as StoreProfile | undefined;
    const now = Date.now();
    const isTerminal = nextStatus === 'completed' || nextStatus === 'cancelled';
    const authMeta =
      !isOwnerSignedIn && actor.staffCredentialHash
        ? { staffCredentialHash: actor.staffCredentialHash, staffId: actor.uid }
        : {};

    const updated = stripUndefinedDeep<PublicOrder>({
      ...pub,
      status: nextStatus,
      activeForStoreId: isTerminal ? null : storeId,
      active: !isTerminal,
      processedBy: actor.name,
      ...authMeta,
      updatedAt: now,
      ...(nextStatus === 'preparing' ? { acceptedAt: pub.acceptedAt || now } : {}),
      ...(nextStatus === 'delivering'
        ? {
            deliveringAt: now,
            ...(meta?.shipperName?.trim() ? { shipperName: meta.shipperName.trim() } : {}),
            ...(meta?.shipperPhone?.trim() ? { shipperPhone: normalizePhone(meta.shipperPhone) } : {}),
          }
        : {}),
      ...(nextStatus === 'cancelled'
        ? {
            cancelledAt: now,
            cancelReason: meta?.cancelReason?.trim() || 'Quán tạm hủy đơn',
          }
        : {}),
      ...(nextStatus === 'completed' ? { completedAt: now } : {}),
    });

    const batch = writeBatch(db);
    const normPhone = normalizePhone(updated.customerPhone || '');

    if (nextStatus === 'preparing' && normPhone.length >= 9 && updated.fulfillment !== 'table') {
      const custRef = doc(db, 'stores', storeId, 'customers', normPhone);
      const custSnap = await getDoc(custRef).catch(() => null);
      if (custSnap?.exists()) {
        const existingCust = custSnap.data() as CustomerProfile;
        batch.update(custRef, {
          name: updated.customerName || existingCust.name,
          ...(updated.customerAddress ? { address: updated.customerAddress } : {}),
          lastVisitAt: now,
        });
      } else {
        batch.set(custRef, {
          id: normPhone,
          phone: normPhone,
          name: updated.customerName || `Khách ${normPhone.slice(-4)}`,
          ...(updated.customerAddress ? { address: updated.customerAddress } : {}),
          group: 'regular',
          points: 0,
          totalSpent: 0,
          visitCount: 0,
          lastVisitAt: now,
          createdAt: now,
        } satisfies CustomerProfile);
      }
    }

    if (nextStatus === 'completed' && !updated.posOrderId) {
      const [menuSnap, custSnap, ingSnap, shiftSnap] = await Promise.all([
        getDocs(collection(db, 'stores', storeId, 'menu_items')),
        normPhone.length >= 9 ? getDoc(doc(db, 'stores', storeId, 'customers', normPhone)).catch(() => null) : Promise.resolve(null),
        isOwnerSignedIn ? getDocs(collection(db, 'stores', storeId, 'ingredients')).catch(() => null) : Promise.resolve(null),
        isOwnerSignedIn
          ? getDocs(query(collection(db, 'stores', storeId, 'shifts'), where('status', '==', 'open'))).catch(() => null)
          : Promise.resolve(null),
      ]);

      const menuItems = menuSnap.docs.map((d) => d.data() as MenuItem);
      const menuMap = new Map(menuItems.map((m) => [m.id, m]));
      const ingredients = ingSnap ? ingSnap.docs.map((d) => d.data() as Ingredient) : [];
      const storeToppings = resolveStoreToppings(storeData?.toppings);
      const toppingCostMap = new Map(
        storeToppings.map((tp) => {
          const ingCost = (tp.recipe || []).reduce((acc, r) => {
            const ing = ingredients.find((i) => i.id === r.ingredientId);
            return acc + (ing ? computeIngredientUnitCost(ing) * r.quantity : 0);
          }, 0);
          return [tp.id, ingCost];
        })
      );

      const posOrderId = generateId('ord');
      const createdItems: OrderItem[] = [];
      let totalCogs = 0;

      for (const line of updated.items) {
        const menuItem = menuMap.get(line.menuItemId);
        const baseCogs =
          menuItem && ingredients.length > 0
            ? computeRecipeCogs(menuItem, ingredients, menuItems).cogs
            : 0;
        const toppingsCogs = (line.toppings || []).reduce(
          (acc, t) => acc + (toppingCostMap.get(t.id) || 0),
          0
        );
        const unitCogs = Math.round((baseCogs + toppingsCogs) * 100) / 100;
        totalCogs += unitCogs * line.quantity;

        const itemId = generateId('item');
        const orderItem = stripUndefinedDeep<OrderItem>({
          id: itemId,
          orderId: posOrderId,
          tableId: updated.tableId || 'online_channel',
          tableName: updated.tableName || (updated.fulfillment === 'pickup' ? 'Tự đến lấy' : 'Đặt từ xa'),
          menuItemId: line.menuItemId,
          menuItemName: line.menuItemName,
          unit: line.unit || (line.isDrink ? 'Ly' : 'Phần'),
          quantity: line.quantity,
          basePrice: line.basePrice,
          unitPrice: line.unitPrice,
          unitCogs,
          size: line.size,
          sugar: line.sugar,
          ice: line.ice,
          toppings: line.toppings || [],
          note: line.note || '',
          status: 'active',
          prepared: true,
          orderedByName: `Khách Online (${updated.customerName})`,
          orderedByRole: 'order',
          orderedAt: updated.createdAt,
          updatedAt: now,
        });
        createdItems.push(orderItem);
        batch.set(doc(db, 'stores', storeId, 'order_items', itemId), orderItem);
      }

      const loyaltyCfg = resolveLoyaltyConfig(storeData?.loyaltyConfig);
      const ptsEarned = normPhone.length >= 9 ? computeLoyaltyPointsEarned(updated.totalAmount, loyaltyCfg) : 0;
      const paymentMethod = updated.paymentMethod === 'vietqr' ? 'transfer' : 'cash';

      const posOrder = stripUndefinedDeep<Order>({
        id: posOrderId,
        orderCode: updated.orderCode,
        tableId: updated.tableId || 'online_channel',
        tableName: updated.fulfillment === 'pickup' ? 'Online · Tự đến lấy' : 'Online · Đặt từ xa',
        channel: 'takeaway',
        platformFeePercent: 0,
        platformFeeAmount: 0,
        status: 'paid',
        subtotal: updated.subtotal,
        discountType: 'amount',
        discountValue: updated.discountAmount,
        discountAmount: updated.discountAmount,
        promotionCode: updated.voucherCode,
        promotionName: updated.voucherName,
        pointsEarned: ptsEarned || undefined,
        customerId: normPhone || undefined,
        customerPhone: normPhone || undefined,
        customerName: updated.customerName,
        orderNote: updated.orderNote,
        orderType: 'online',
        delivery: {
          onlineChannel: 'self_delivery',
          carrier: 'Tự giao',
          shippingFee: updated.shippingFee,
          trackingCode: updated.orderCode,
          address: updated.customerAddress || 'Khách tự đến lấy tại quán',
          deliveryStatus: 'completed',
          codAmount: 0,
        },
        vatPercent: 0,
        vatAmount: 0,
        totalAmount: updated.totalAmount,
        totalCogs: Math.round(totalCogs * 100) / 100,
        paymentMethod,
        cashPaid: paymentMethod === 'cash' ? updated.totalAmount : 0,
        transferPaid: paymentMethod === 'transfer' ? updated.totalAmount : 0,
        changeGiven: 0,
        createdByName: updated.customerName,
        paidByName: actor.name,
        createdAt: updated.createdAt,
        paidAt: now,
      });

      batch.set(doc(db, 'stores', storeId, 'orders', posOrderId), posOrder);
      updated.posOrderId = posOrderId;

      if (normPhone.length >= 9) {
        const custRef = doc(db, 'stores', storeId, 'customers', normPhone);
        if (custSnap?.exists()) {
          const existingCust = custSnap.data() as CustomerProfile;
          batch.update(custRef, {
            name: updated.customerName || existingCust.name,
            ...(updated.customerAddress ? { address: updated.customerAddress } : {}),
            points: (existingCust.points || 0) + ptsEarned,
            totalSpent: increment(updated.totalAmount),
            visitCount: increment(1),
            lastVisitAt: now,
          });
        } else {
          batch.set(custRef, {
            id: normPhone,
            phone: normPhone,
            name: updated.customerName || `Khách ${normPhone.slice(-4)}`,
            ...(updated.customerAddress ? { address: updated.customerAddress } : {}),
            group: 'regular',
            points: ptsEarned,
            totalSpent: updated.totalAmount,
            visitCount: 1,
            lastVisitAt: now,
            createdAt: now,
          } satisfies CustomerProfile);
        }
      }

      if (isOwnerSignedIn && ingSnap) {
        const deductions = computeStockDeductions(createdItems, menuItems, storeToppings);
        ingSnap.docs.forEach((d) => {
          const ing = d.data() as Ingredient;
          const used = deductions[ing.id];
          if (used && used > 0) {
            const roundedUsed = Math.round(used * 100) / 100;
            const nextStock = Math.max(0, Math.round((ing.currentStock - roundedUsed) * 100) / 100);
            batch.update(d.ref, { currentStock: nextStock });
            const movId = generateId('mov');
            batch.set(doc(db, 'stores', storeId, 'stock_movements', movId), {
              id: movId,
              ingredientId: ing.id,
              ingredientName: ing.name,
              baseUnit: ing.baseUnit,
              type: 'sale',
              deltaBaseQty: -roundedUsed,
              previousStock: ing.currentStock,
              newStock: nextStock,
              unitCostAtTime: Math.round(computeIngredientUnitCost(ing) * 100) / 100,
              referenceCode: updated.orderCode,
              note: `Xuất bán Đặt từ xa (${updated.customerName})`,
              actorName: actor.name,
              createdAt: now,
            } satisfies StockMovement);
          }
        });
      }

      if (isOwnerSignedIn && shiftSnap && !shiftSnap.empty) {
        const sDoc = shiftSnap.docs[0];
        batch.update(sDoc.ref, {
          cashSales: increment(paymentMethod === 'cash' ? updated.totalAmount : 0),
          transferSales: increment(paymentMethod === 'transfer' ? updated.totalAmount : 0),
        });
      }
    }

    if (nextStatus === 'cancelled') {
      const logId = generateId('log');
      batch.set(doc(db, 'stores', storeId, 'audit_logs', logId), {
        id: logId,
        action: 'online_order',
        actorName: actor.name,
        actorRole: actor.role,
        details: `Hủy đơn đặt từ xa ${updated.orderCode} (${updated.customerName}) — ${updated.cancelReason}`,
        amountImpact: -updated.totalAmount,
        createdAt: now,
      } satisfies AuditLog);
    }

    batch.set(remoteRef, updated);
    batch.set(pubRef, updated);
    await batch.commit();
    return updated;
  }

  async approvePublicTableOrder(
    storeId: string,
    orderId: string,
    actor: AuthSession
  ): Promise<{ order: Order; tableName: string; itemCount: number }> {
    const { auth, db } = this.ensureInit();
    const isOwnerSignedIn = Boolean(auth.currentUser && !auth.currentUser.isAnonymous);

    const remoteRef = doc(db, 'stores', storeId, 'remote_orders', orderId);
    const pubRef = doc(db, 'public_orders', orderId);
    const [remoteSnap, storeSnap, menuSnap, ingSnap] = await Promise.all([
      getDoc(remoteRef),
      getDoc(doc(db, 'stores', storeId)),
      getDocs(collection(db, 'stores', storeId, 'menu_items')),
      isOwnerSignedIn
        ? getDocs(collection(db, 'stores', storeId, 'ingredients')).catch(() => null)
        : Promise.resolve(null),
    ]);

    if (!remoteSnap.exists()) throw new Error('Không tìm thấy yêu cầu gọi món tại bàn.');
    const initialPub = remoteSnap.data() as PublicOrder;
    if (initialPub.status !== 'pending') {
      throw new Error('Đơn QR bàn này đã được xử lý trước đó.');
    }
    if (!initialPub.tableId) {
      throw new Error('Đơn không có thông tin bàn hợp lệ.');
    }

    const storeData = storeSnap.data() as StoreProfile | undefined;
    const menuItems = menuSnap.docs.map((d) => d.data() as MenuItem);
    const menuMap = new Map(menuItems.map((m) => [m.id, m]));
    const ingredients = ingSnap ? ingSnap.docs.map((d) => d.data() as Ingredient) : [];
    const storeToppings = resolveStoreToppings(storeData?.toppings);

    const toppingCostMap = new Map(
      storeToppings.map((tp) => {
        const ingCost = (tp.recipe || []).reduce((acc, r) => {
          const ing = ingredients.find((i) => i.id === r.ingredientId);
          return acc + (ing ? computeIngredientUnitCost(ing) * r.quantity : 0);
        }, 0);
        return [tp.id, ingCost];
      })
    );

    const tableRef = doc(db, 'stores', storeId, 'tables', initialPub.tableId);
    const now = Date.now();
    const authMeta =
      !isOwnerSignedIn && actor.staffCredentialHash
        ? { staffCredentialHash: actor.staffCredentialHash, staffId: actor.uid }
        : {};

    return runTransaction(db, async (tx) => {
      const liveRemoteSnap = await tx.get(remoteRef);
      if (!liveRemoteSnap.exists()) throw new Error('Đơn QR bàn không còn tồn tại.');
      const livePub = liveRemoteSnap.data() as PublicOrder;
      if (livePub.status !== 'pending') {
        throw new Error('Đơn QR này đã được thiết bị khác xử lý.');
      }

      const tableSnap = await tx.get(tableRef);
      if (!tableSnap.exists()) throw new Error('Không tìm thấy bàn tương ứng.');
      const table = tableSnap.data() as DiningTable;

      let order: Order | null = null;
      let orderRef = doc(db, 'stores', storeId, 'orders', generateId('ord'));
      if (table.activeOrderId) {
        const candidateRef = doc(db, 'stores', storeId, 'orders', table.activeOrderId);
        const orderSnap = await tx.get(candidateRef);
        if (orderSnap.exists()) {
          const existing = orderSnap.data() as Order;
          if (existing.status === 'open' || existing.status === 'waiting_payment') {
            order = existing;
            orderRef = candidateRef;
          }
        }
      }

      let openingNewTable = false;
      if (!order) {
        openingNewTable = true;
        const defaultChannel: SalesChannel = table.zone === 'Mang về' ? 'takeaway' : 'dine_in';
        order = {
          id: orderRef.id,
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
          createdByName: actor.name,
          createdAt: now,
          paidAt: null,
        };
      }

      if (openingNewTable) {
        tx.update(tableRef, {
          activeOrderId: order.id,
          status: 'serving',
          openedAt: table.openedAt || now,
        });
      }

      let addedSubtotal = 0;
      let addedCogs = 0;
      let itemUnits = 0;

      for (const qItem of livePub.items) {
        const menuItem = menuMap.get(qItem.menuItemId);
        const baseCogs =
          menuItem && ingredients.length > 0
            ? computeRecipeCogs(menuItem, ingredients, menuItems).cogs
            : 0;
        const toppingsCogs = (qItem.toppings || []).reduce(
          (acc, t) => acc + (toppingCostMap.get(t.id) || 0),
          0
        );
        const unitCogs = Math.round((baseCogs + toppingsCogs) * 100) / 100;
        const unitPrice = Math.max(
          0,
          menuItem
            ? resolveMenuItemPriceForChannel(menuItem, order.channel) +
                (qItem.unitPrice - qItem.basePrice)
            : qItem.unitPrice
        );

        itemUnits += qItem.quantity;
        addedSubtotal += unitPrice * qItem.quantity;
        addedCogs += unitCogs * qItem.quantity;

        const itemId = generateId('item');
        const orderItem = stripUndefinedDeep<OrderItem>({
          id: itemId,
          orderId: order.id,
          tableId: table.id,
          tableName: table.name,
          menuItemId: qItem.menuItemId,
          menuItemName: qItem.menuItemName,
          unit: qItem.unit || (qItem.isDrink ? 'Ly' : 'Phần'),
          quantity: qItem.quantity,
          basePrice: qItem.basePrice,
          unitPrice,
          unitCogs,
          size: qItem.size,
          sugar: qItem.sugar,
          ice: qItem.ice,
          toppings: qItem.toppings || [],
          note: [qItem.note, livePub.orderNote ? `(QR: ${livePub.orderNote})` : '']
            .filter(Boolean)
            .join(' — '),
          status: 'active',
          prepared: false,
          orderedByName: `Khách QR · Duyệt bởi ${actor.name}`,
          orderedByRole: actor.role,
          orderedAt: now,
          updatedAt: now,
        });
        tx.set(doc(db, 'stores', storeId, 'order_items', itemId), orderItem);
      }

      const nextSubtotal = (order.subtotal || 0) + addedSubtotal;
      const nextTotalCogs = Math.round(((order.totalCogs || 0) + addedCogs) * 100) / 100;
      const discountAmt =
        order.discountType === 'percent'
          ? Math.round((nextSubtotal * (order.discountValue || 0)) / 100)
          : Math.min(nextSubtotal, order.discountValue || 0);
      const afterDiscount = Math.max(0, nextSubtotal - discountAmt - (order.pointsDiscount || 0));
      const vatAmt = Math.round((afterDiscount * (order.vatPercent || 0)) / 100);
      const totalAmt = afterDiscount + vatAmt;
      const platFee = computePlatformFee(nextSubtotal, order.platformFeePercent || 0);

      const nextOrder = stripUndefinedDeep<Order>({
        ...order,
        publicOrderIds: Array.from(new Set([...(order.publicOrderIds || []), livePub.id])),
        subtotal: nextSubtotal,
        discountAmount: discountAmt,
        vatAmount: vatAmt,
        totalAmount: totalAmt,
        platformFeeAmount: platFee,
        totalCogs: nextTotalCogs,
      });

      const updatedPub = stripUndefinedDeep<PublicOrder>({
        ...livePub,
        status: 'preparing',
        acceptedAt: now,
        processedBy: actor.name,
        posOrderId: nextOrder.id,
        activeForStoreId: null,
        active: false,
        updatedAt: now,
        ...authMeta,
      });

      tx.set(orderRef, nextOrder);
      tx.set(remoteRef, updatedPub);
      tx.set(pubRef, updatedPub);

      const logId = generateId('log');
      tx.set(doc(db, 'stores', storeId, 'audit_logs', logId), {
        id: logId,
        action: 'qr_order',
        actorName: actor.name,
        actorRole: actor.role,
        details: `Duyệt đơn QR tại ${table.name} (${itemUnits} món — Đơn ${nextOrder.orderCode})`,
        amountImpact: livePub.totalAmount,
        createdAt: now,
      } satisfies AuditLog);

      return { order: nextOrder, tableName: table.name, itemCount: itemUnits };
    });
  }

  async submitPublicOrderRating(orderId: string, rating: number, feedback: string): Promise<void> {
    const { db } = this.ensureInit();
    const pubRef = doc(db, 'public_orders', orderId);
    const snap = await getDoc(pubRef);
    if (!snap.exists()) {
      throw new Error('Không tìm thấy đơn hàng để đánh giá.');
    }
    const existing = snap.data() as PublicOrder;
    if (existing.status !== 'completed') {
      throw new Error('Chỉ đánh giá được sau khi đơn đã hoàn thành.');
    }
    if (existing.rating) {
      throw new Error('Bạn đã đánh giá đơn hàng này trước đó.');
    }

    const safeRating = Math.min(5, Math.max(1, Math.round(rating)));
    const safeFeedback = (feedback || '').trim().slice(0, 400);
    const now = Date.now();
    const ratingPatch = stripUndefined({
      rating: safeRating,
      feedback: safeFeedback || undefined,
      ratedAt: now,
      updatedAt: now,
    });

    await updateDoc(pubRef, ratingPatch);
    if (existing.storeId) {
      await updateDoc(doc(db, 'stores', existing.storeId, 'remote_orders', orderId), ratingPatch).catch(
        () => undefined
      );
    }
  }

  async loadPublicOrderHistoryPage(
    storeId: string,
    options?: { limitCount?: number }
  ): Promise<PublicOrder[]> {
    const { auth, db } = this.ensureInit();
    const lim = Math.max(10, Math.min(200, options?.limitCount ?? 30));

    const [remoteSnap, pubOwnerSnap] = await Promise.all([
      getDocs(query(collection(db, 'stores', storeId, 'remote_orders'), orderBy('createdAt', 'desc'), limit(lim + 40))).catch(
        () => null
      ),
      auth.currentUser && !auth.currentUser.isAnonymous
        ? getDocs(query(collection(db, 'public_orders'), where('ownerUid', '==', auth.currentUser.uid), limit(lim + 60))).catch(
            () => null
          )
        : Promise.resolve(null),
    ]);

    const ratingLookup = new Map<string, PublicOrder>();
    pubOwnerSnap?.docs.forEach((d) => {
      const data = d.data() as PublicOrder;
      if (data.storeId === storeId && (data.status === 'completed' || data.status === 'cancelled')) {
        ratingLookup.set(data.id, data);
      }
    });

    const combined = new Map<string, PublicOrder>();
    remoteSnap?.docs.forEach((d) => {
      const o = d.data() as PublicOrder;
      if (o.status === 'completed' || o.status === 'cancelled') {
        const pubCopy = ratingLookup.get(o.id);
        combined.set(o.id, pubCopy?.rating ? { ...o, ...pubCopy } : o);
      }
    });
    ratingLookup.forEach((pubCopy, id) => {
      if (!combined.has(id)) combined.set(id, pubCopy);
    });

    return Array.from(combined.values())
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, lim);
  }

  async bulkRestockIngredients(
    storeId: string,
    items: BulkRestockItemPayload[],
    actorName: string,
    deductFromOpenShift = false
  ): Promise<number> {
    const { db } = this.ensureInit();
    const ingSnap = await getDocs(collection(db, 'stores', storeId, 'ingredients'));
    const ingMap = new Map(ingSnap.docs.map((d) => [d.id, d]));

    const batch = writeBatch(db);
    const now = Date.now();
    let updatedCount = 0;
    let totalSpent = 0;

    for (const row of items) {
      const qtyPurchase = Number(row.quantityPurchaseUnit || 0);
      if (qtyPurchase <= 0) continue;
      const docSnap = ingMap.get(row.ingredientId);
      if (!docSnap) continue;
      const ing = docSnap.data() as Ingredient;

      const unitPrice = Math.max(0, Number(row.unitPrice ?? ing.lastImportPrice ?? 0));
      const addedBase = Math.round(qtyPurchase * ing.conversionRate * 100) / 100;
      const newStock = Math.round((ing.currentStock + addedBase) * 100) / 100;
      const nextHistory = [
        {
          id: generateId('imp'),
          quantityPurchaseUnit: qtyPurchase,
          importPrice: unitPrice,
          note: 'Nhập kho nhanh từ Phiếu đi chợ',
          createdAt: now,
          actorName,
        },
        ...(ing.history || []).slice(0, 29),
      ];

      batch.update(docSnap.ref, {
        currentStock: newStock,
        ...(unitPrice > 0 ? { lastImportPrice: unitPrice } : {}),
        history: nextHistory,
      });

      const movId = generateId('mov');
      batch.set(doc(db, 'stores', storeId, 'stock_movements', movId), {
        id: movId,
        ingredientId: ing.id,
        ingredientName: ing.name,
        baseUnit: ing.baseUnit,
        type: 'import',
        deltaBaseQty: addedBase,
        previousStock: ing.currentStock,
        newStock,
        unitCostAtTime:
          ing.conversionRate > 0 ? Math.round((unitPrice / ing.conversionRate) * 100) / 100 : 0,
        referenceCode: 'DI-CHO',
        note: 'Nhập kho nhanh từ Phiếu đi chợ',
        actorName,
        createdAt: now,
      } satisfies StockMovement);

      updatedCount += 1;
      totalSpent += Math.round(qtyPurchase * unitPrice);
    }

    if (deductFromOpenShift && totalSpent > 0) {
      const shiftSnap = await getDocs(
        query(collection(db, 'stores', storeId, 'shifts'), where('status', '==', 'open'))
      );
      if (!shiftSnap.empty) {
        const sDoc = shiftSnap.docs[0];
        const shift = sDoc.data() as CashShift;
        batch.update(sDoc.ref, {
          vouchers: [
            {
              id: generateId('vch'),
              type: 'out',
              amount: totalSpent,
              reason: `Chi tiền đi chợ nhập nhanh ${updatedCount} nguyên liệu`,
              createdByName: actorName,
              createdAt: now,
            },
            ...(shift.vouchers || []),
          ],
        });
      }
    }

    await batch.commit();
    return updatedCount;
  }
}

export const firebaseBackend = new FirebaseBackend();
