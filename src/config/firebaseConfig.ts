import firebaseAppletConfig from '../../firebase-applet-config.json';
import type { ChannelCommissionConfig, LoyaltyConfig, SalesChannel } from '../types/pos';

export const firebaseConfig = firebaseAppletConfig;

export function isFirebaseConfigured(): boolean {
  return Boolean(
    firebaseConfig?.apiKey &&
      firebaseConfig?.projectId &&
      firebaseConfig?.firestoreDatabaseId
  );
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
    priceVnd: 79000,
    pricePerMonthLabel: '79.000đ / tháng',
    audience: 'Trải nghiệm vận hành linh hoạt',
    incomeAppPerk: 'Giảm 5% Key 1 tháng App Tính lương',
    incomeAppFree: false,
  },
  {
    id: '3M',
    name: 'Gói 3 Tháng',
    durationDays: 90,
    priceVnd: 199000,
    pricePerMonthLabel: '66.300đ / tháng',
    audience: 'Quán cà phê & trà sữa tăng trưởng',
    incomeAppPerk: 'Tặng FREE Key 3 tháng App Tính lương',
    incomeAppFree: true,
    savingsBadge: 'Tiết kiệm 16%',
  },
  {
    id: '6M',
    name: 'Gói 6 Tháng',
    durationDays: 180,
    priceVnd: 349000,
    pricePerMonthLabel: '58.200đ / tháng',
    audience: 'Tối ưu chi phí nửa năm',
    incomeAppPerk: 'Tặng FREE Key 3 tháng App Tính lương',
    incomeAppFree: true,
    savingsBadge: 'Tiết kiệm 26%',
  },
  {
    id: '1Y',
    name: 'Gói 1 Năm',
    durationDays: 365,
    priceVnd: 599000,
    pricePerMonthLabel: '49.900đ / tháng',
    audience: 'Hộ kinh doanh & nhà hàng chuyên nghiệp',
    incomeAppPerk: 'Tặng FREE Key 3 tháng App Tính lương',
    incomeAppFree: true,
    savingsBadge: 'Tối ưu -37%',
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

export const DEFAULT_LOYALTY_CONFIG: LoyaltyConfig = {
  enabled: true,
  vndPerPoint: 10000,
  pointRedeemValue: 1000,
};
