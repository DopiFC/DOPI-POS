import type {
  ChannelCommissionConfig,
  LoyaltyConfig,
  LoyaltyRewardRule,
  SalesChannel,
  ToppingOption,
} from '../types/pos';

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  firestoreDatabaseId: string;
  measurementId?: string;
}

type EnvRecord = Record<string, string | boolean | undefined>;

function cleanEnvStr(val: unknown): string {
  return typeof val === 'string' ? val.trim() : '';
}

function parseJsonSecret(raw: unknown): Partial<FirebaseWebConfig> {
  const str = cleanEnvStr(raw);
  if (!str) return {};
  try {
    const parsed = JSON.parse(str);
    return parsed && typeof parsed === 'object' ? (parsed as Partial<FirebaseWebConfig>) : {};
  } catch {
    return {};
  }
}

export function resolveFirebaseConfig(
  env: EnvRecord = {},
  localFallback: Partial<FirebaseWebConfig> = {}
): FirebaseWebConfig {
  const jsonSecret = parseJsonSecret(env.VITE_FIREBASE_CONFIG_JSON);
  return {
    apiKey: cleanEnvStr(env.VITE_FIREBASE_API_KEY) || cleanEnvStr(jsonSecret.apiKey) || cleanEnvStr(localFallback.apiKey),
    authDomain:
      cleanEnvStr(env.VITE_FIREBASE_AUTH_DOMAIN) ||
      cleanEnvStr(jsonSecret.authDomain) ||
      cleanEnvStr(localFallback.authDomain),
    projectId:
      cleanEnvStr(env.VITE_FIREBASE_PROJECT_ID) ||
      cleanEnvStr(jsonSecret.projectId) ||
      cleanEnvStr(localFallback.projectId),
    storageBucket:
      cleanEnvStr(env.VITE_FIREBASE_STORAGE_BUCKET) ||
      cleanEnvStr(jsonSecret.storageBucket) ||
      cleanEnvStr(localFallback.storageBucket),
    messagingSenderId:
      cleanEnvStr(env.VITE_FIREBASE_MESSAGING_SENDER_ID) ||
      cleanEnvStr(jsonSecret.messagingSenderId) ||
      cleanEnvStr(localFallback.messagingSenderId),
    appId: cleanEnvStr(env.VITE_FIREBASE_APP_ID) || cleanEnvStr(jsonSecret.appId) || cleanEnvStr(localFallback.appId),
    firestoreDatabaseId:
      cleanEnvStr(env.VITE_FIREBASE_DATABASE_ID) ||
      cleanEnvStr(jsonSecret.firestoreDatabaseId) ||
      cleanEnvStr(localFallback.firestoreDatabaseId),
    measurementId:
      cleanEnvStr(env.VITE_FIREBASE_MEASUREMENT_ID) ||
      cleanEnvStr(jsonSecret.measurementId) ||
      cleanEnvStr(localFallback.measurementId) ||
      undefined,
  };
}

function loadLocalAppletConfig(): Partial<FirebaseWebConfig> {
  try {
    // Vite statically expands import.meta.glob at build/dev time; returns {} safely if the gitignored file is absent
    const modules = import.meta.glob('../../firebase-applet-config.json', { eager: true }) as Record<
      string,
      { default?: Partial<FirebaseWebConfig> } | Partial<FirebaseWebConfig>
    >;
    const first = Object.values(modules)[0];
    if (!first || typeof first !== 'object') return {};
    const cfg = 'default' in first && first.default && typeof first.default === 'object' ? first.default : first;
    return cfg as Partial<FirebaseWebConfig>;
  } catch {
    return {};
  }
}

const localAppletConfig: Partial<FirebaseWebConfig> = loadLocalAppletConfig();

const runtimeEnv: EnvRecord =
  typeof import.meta !== 'undefined' && import.meta.env
    ? (import.meta.env as unknown as EnvRecord)
    : {};

export const firebaseConfig: FirebaseWebConfig = resolveFirebaseConfig(runtimeEnv, localAppletConfig);

export function isFirebaseConfigured(cfg: Partial<FirebaseWebConfig> = firebaseConfig): boolean {
  return Boolean(cfg?.apiKey && cfg?.projectId && cfg?.firestoreDatabaseId);
}

export const SUPER_ADMIN_EMAIL = 'nhgb2605@gmail.com';

export const DOPI_INCOME_APP_URL = 'https://dopifc.github.io/Income/';

export const TRIAL_DURATION_MS = 24 * 60 * 60 * 1000; // 24 giờ dùng thử Master Business

export interface MasterPlan {
  id: '1M' | '3M' | '6M' | '1Y';
  name: string;
  durationDays: number;
  priceVnd: number;
  pricePerMonthLabel: string;
  audience: string;
  incomeAppPerk: string;
  incomeAppFree: boolean;
  savingsBadge?: string;
  highlight?: boolean;
}

export const MASTER_PLANS: MasterPlan[] = [
  {
    id: '1M',
    name: 'Gói 1 Tháng',
    durationDays: 30,
    priceVnd: 59000,
    pricePerMonthLabel: '59.000đ / tháng',
    audience: 'Trải nghiệm vận hành linh hoạt',
    incomeAppPerk: 'Giảm 5% Key 1 tháng App Tính lương',
    incomeAppFree: false,
  },
  {
    id: '3M',
    name: 'Gói 3 Tháng',
    durationDays: 90,
    priceVnd: 150000,
    pricePerMonthLabel: '50.000đ / tháng',
    audience: 'Quán cà phê & trà sữa tăng trưởng',
    incomeAppPerk: 'Tặng FREE Key 3 tháng App Tính lương',
    incomeAppFree: true,
    savingsBadge: 'Tiết kiệm 15%',
  },
  {
    id: '6M',
    name: 'Gói 6 Tháng',
    durationDays: 180,
    priceVnd: 300000,
    pricePerMonthLabel: '50.000đ / tháng',
    audience: 'Tối ưu chi phí nửa năm',
    incomeAppPerk: 'Tặng FREE Key 3 tháng App Tính lương',
    incomeAppFree: true,
    savingsBadge: 'Phổ biến · -15%',
  },
  {
    id: '1Y',
    name: 'Gói 1 Năm',
    durationDays: 365,
    priceVnd: 600000,
    pricePerMonthLabel: '50.000đ / tháng',
    audience: 'Hộ kinh doanh & nhà hàng chuyên nghiệp',
    incomeAppPerk: 'Tặng FREE Key 3 tháng App Tính lương',
    incomeAppFree: true,
    savingsBadge: 'Trọn gói 1 năm',
    highlight: true,
  },
];

export interface BankOption {
  bin: string;
  shortName: string;
  name: string;
}

export const VIETQR_BANKS: BankOption[] = [
  { bin: '970436', shortName: 'VCB', name: 'Vietcombank' },
  { bin: '970407', shortName: 'TCB', name: 'Techcombank' },
  { bin: '970422', shortName: 'MB', name: 'MB Bank' },
  { bin: '970418', shortName: 'BIDV', name: 'BIDV' },
  { bin: '970415', shortName: 'ICB', name: 'VietinBank' },
  { bin: '970416', shortName: 'ACB', name: 'ACB' },
  { bin: '970432', shortName: 'VPB', name: 'VPBank' },
  { bin: '970423', shortName: 'TPB', name: 'TPBank' },
  { bin: '970405', shortName: 'VBA', name: 'Agribank' },
  { bin: '970403', shortName: 'STB', name: 'Sacombank' },
];

export const DEFAULT_TOPPINGS = [
  { id: 'top_boba', name: 'Trân châu đen', price: 8000 },
  { id: 'top_cheese', name: 'Kem cheese mặn', price: 10000 },
  { id: 'top_jelly', name: 'Thạch dừa giòn', price: 6000 },
  { id: 'top_pudding', name: 'Pudding trứng', price: 9000 },
  { id: 'top_shot', name: 'Thêm shot Espresso', price: 12000 },
];

export const DEFAULT_STORE_TOPPINGS: ToppingOption[] = DEFAULT_TOPPINGS.map((t) => ({
  ...t,
  available: true,
  recipe: [],
}));

export const SIZE_SURCHARGES: Record<'S' | 'M' | 'L', number> = {
  S: 0,
  M: 5000,
  L: 10000,
};

export const SUGAR_LEVELS = ['0%', '30%', '50%', '70%', '100%'] as const;
export const ICE_LEVELS = ['Không đá', 'Ít đá', 'Bình thường', 'Đá riêng'] as const;

export const TABLE_ZONES = ['Tầng 1', 'Tầng 2', 'Sân vườn', 'Mang về'] as const;

export interface SalesChannelMeta {
  id: SalesChannel;
  label: string;
  shortLabel: string;
  isDeliveryApp: boolean;
}

export const SALES_CHANNELS: SalesChannelMeta[] = [
  { id: 'dine_in', label: 'Tại bàn', shortLabel: 'Tại bàn', isDeliveryApp: false },
  { id: 'takeaway', label: 'Mang về', shortLabel: 'Mang về', isDeliveryApp: false },
  { id: 'grabfood', label: 'GrabFood', shortLabel: 'GrabFood', isDeliveryApp: true },
  { id: 'shopeefood', label: 'ShopeeFood', shortLabel: 'ShopeeFood', isDeliveryApp: true },
  { id: 'befood', label: 'BeFood', shortLabel: 'BeFood', isDeliveryApp: true },
];

export const DEFAULT_CHANNEL_COMMISSIONS: ChannelCommissionConfig = {
  dine_in: 0,
  takeaway: 0,
  grabfood: 25,
  shopeefood: 25,
  befood: 20,
};

export const DEFAULT_LOYALTY_REWARDS: LoyaltyRewardRule[] = [
  {
    id: 'rew_upsize',
    name: 'Miễn phí Up Size (M / L)',
    pointsRequired: 10,
    rewardType: 'free_upsize',
    maxDiscountVnd: 10000,
    description: 'Đổi 10 điểm miễn phí phụ thu nâng size cho 1 ly',
    active: true,
  },
  {
    id: 'rew_topping',
    name: 'Tặng 1 Topping bất kỳ',
    pointsRequired: 15,
    rewardType: 'free_topping',
    maxDiscountVnd: 12000,
    description: 'Đổi 15 điểm tặng ngay 1 phần topping yêu thích',
    active: true,
  },
  {
    id: 'rew_voucher',
    name: 'Giảm 25.000đ hóa đơn',
    pointsRequired: 25,
    rewardType: 'discount_amount',
    discountValue: 25000,
    description: 'Đổi 25 điểm trừ thẳng 25.000đ vào tổng đơn',
    active: true,
  },
];

export const DEFAULT_LOYALTY_CONFIG: LoyaltyConfig = {
  enabled: true,
  vndPerPoint: 10000,
  pointRedeemValue: 1000,
  rewards: DEFAULT_LOYALTY_REWARDS,
};
