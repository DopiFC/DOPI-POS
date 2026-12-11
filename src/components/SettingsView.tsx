import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Award,
  Bike,
  Gift,
  ImagePlus,
  Pencil,
  Plus,
  QrCode,
  Save,
  Store,
  Trash2,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { TABLE_ZONES, VIETQR_BANKS } from '../config/firebaseConfig';
import { dopiBackend } from '../services/backend';
import type { DiningTable, LoyaltyRewardRule, LoyaltyRewardType, StoreSnapshot } from '../types/pos';
import {
  computeVietQrUrl,
  formatVnd,
  generateId,
  resolveChannelCommissions,
  resolveLoyaltyConfig,
} from '../utils/posMath';
import { TableQrModal } from './TableQrModal';
import { TelegramSettingsCard } from './TelegramSettingsCard';

interface SettingsViewProps {
  snapshot: StoreSnapshot;
  onNotify: (kind: 'success' | 'info' | 'warning' | 'error' | 'order', title: string, description?: string) => void;
  focusSection?: 'telegram' | null;
  onFocusSectionHandled?: () => void;
  onTelegramStatusChange?: (connected: boolean) => void;
}

function resizeLogoToBase64(file: File, maxSize = 160): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Không đọc được tệp ảnh logo.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Định dạng ảnh không hợp lệ.'));
      img.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Trình duyệt không hỗ trợ xử lý ảnh.'));
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export function SettingsView({
  snapshot,
  onNotify,
  focusSection,
  onFocusSectionHandled,
  onTelegramStatusChange,
}: SettingsViewProps) {
  const initialCommissions = resolveChannelCommissions(snapshot.store.channelCommissions);
  const initialLoyalty = resolveLoyaltyConfig(snapshot.store.loyaltyConfig);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [telegramHighlighted, setTelegramHighlighted] = useState(false);

  useEffect(() => {
    if (focusSection !== 'telegram') return;
    setTelegramHighlighted(true);
    const scrollTimer = window.setTimeout(() => {
      const el = document.getElementById('telegram-notify-card');
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
    const clearHighlightTimer = window.setTimeout(() => setTelegramHighlighted(false), 2400);
    onFocusSectionHandled?.();
    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(clearHighlightTimer);
    };
  }, [focusSection, onFocusSectionHandled]);

  const [name, setName] = useState(snapshot.store.name);
  const [address, setAddress] = useState(snapshot.store.address);
  const [phone, setPhone] = useState(snapshot.store.phone);
  const [receiptFooter, setReceiptFooter] = useState(snapshot.store.receiptFooter);
  const [wifiName, setWifiName] = useState(snapshot.store.wifiName || '');
  const [wifiPassword, setWifiPassword] = useState(snapshot.store.wifiPassword || '');
  const [logoBase64, setLogoBase64] = useState(snapshot.store.logoBase64 || '');

  const [bankBin, setBankBin] = useState(snapshot.store.bank.bankBin || '970422');
  const [accountNo, setAccountNo] = useState(snapshot.store.bank.accountNo || '');
  const [accountName, setAccountName] = useState(snapshot.store.bank.accountName || '');
  const [qrFailed, setQrFailed] = useState(false);

  // Delivery app commissions (%)
  const [grabFee, setGrabFee] = useState(String(initialCommissions.grabfood));
  const [shopeeFee, setShopeeFee] = useState(String(initialCommissions.shopeefood));
  const [beFee, setBeFee] = useState(String(initialCommissions.befood));

  // Loyalty CRM config + Configurable Milestone Rewards
  const [loyaltyEnabled, setLoyaltyEnabled] = useState(initialLoyalty.enabled);
  const [vndPerPoint, setVndPerPoint] = useState(String(initialLoyalty.vndPerPoint));
  const [pointRedeemValue, setPointRedeemValue] = useState(String(initialLoyalty.pointRedeemValue));
  const [loyaltyRewards, setLoyaltyRewards] = useState<LoyaltyRewardRule[]>(initialLoyalty.rewards || []);

  // Loyalty Reward Rule modal
  const [rewardModalOpen, setRewardModalOpen] = useState(false);
  const [editingReward, setEditingReward] = useState<LoyaltyRewardRule | null>(null);
  const [rewName, setRewName] = useState('');
  const [rewPoints, setRewPoints] = useState('10');
  const [rewType, setRewType] = useState<LoyaltyRewardType>('free_upsize');
  const [rewDiscountVal, setRewDiscountVal] = useState('20000');
  const [rewMaxDiscount, setRewMaxDiscount] = useState('10000');
  const [rewDesc, setRewDesc] = useState('');
  const [rewActive, setRewActive] = useState(true);

  const [busy, setBusy] = useState(false);

  // Table management modal
  const [tableModalOpen, setTableModalOpen] = useState(false);
  const [editTable, setEditTable] = useState<DiningTable | null>(null);
  const [tName, setTName] = useState('');
  const [tZone, setTZone] = useState<string>(TABLE_ZONES[0]);
  const [tSeats, setTSeats] = useState('4');
  const [qrTable, setQrTable] = useState<DiningTable | null>(null);

  const selectedBank = VIETQR_BANKS.find((b) => b.bin === bankBin) || VIETQR_BANKS[0];
  const previewQrUrl = computeVietQrUrl(
    {
      bankBin: selectedBank.bin,
      bankShortName: selectedBank.shortName,
      accountNo,
      accountName,
    },
    50000,
    'TEST01'
  );

  async function handleLogoUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onNotify('warning', 'Vui lòng chọn tệp hình ảnh (PNG / JPG / WebP).');
      return;
    }
    try {
      const compressed = await resizeLogoToBase64(file, 160);
      setLogoBase64(compressed);
      onNotify('success', 'Đã tải ảnh logo cửa hàng', 'Bấm "Lưu tất cả cài đặt" để in logo lên mọi hóa đơn.');
    } catch (err) {
      onNotify('error', 'Không thể xử lý ảnh logo', err instanceof Error ? err.message : undefined);
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function handleSaveSettings(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      onNotify('warning', 'Tên quán không được để trống.');
      return;
    }
    const clampPct = (v: string, fallback: number) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.max(0, Math.min(60, n)) : fallback;
    };
    setBusy(true);
    try {
      await dopiBackend.updateStoreProfile(snapshot.store.id, {
        name: name.trim(),
        address: address.trim(),
        phone: phone.trim(),
        receiptFooter: receiptFooter.trim(),
        wifiName: wifiName.trim(),
        wifiPassword: wifiPassword.trim(),
        logoBase64: logoBase64 || '',
        bank: {
          bankBin: selectedBank.bin,
          bankShortName: selectedBank.shortName,
          accountNo: accountNo.trim(),
          accountName: accountName.trim().toUpperCase(),
        },
        channelCommissions: {
          dine_in: 0,
          takeaway: 0,
          grabfood: clampPct(grabFee, 25),
          shopeefood: clampPct(shopeeFee, 25),
          befood: clampPct(beFee, 20),
        },
        loyaltyConfig: {
          enabled: loyaltyEnabled,
          vndPerPoint: Math.max(1000, Math.round(Number(vndPerPoint) || 10000)),
          pointRedeemValue: Math.max(100, Math.round(Number(pointRedeemValue) || 1000)),
          rewards: loyaltyRewards,
        },
      });
      onNotify('success', 'Đã lưu toàn bộ cài đặt quán, logo, phí sàn & tích điểm');
    } catch (err) {
      onNotify('error', 'Không thể lưu cài đặt', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  function buildLoyaltyPayload(nextRewards: LoyaltyRewardRule[]) {
    return {
      enabled: loyaltyEnabled,
      vndPerPoint: Math.max(1000, Math.round(Number(vndPerPoint) || 10000)),
      pointRedeemValue: Math.max(100, Math.round(Number(pointRedeemValue) || 1000)),
      rewards: nextRewards,
    };
  }

  function openNewReward(presetType: LoyaltyRewardType = 'free_upsize') {
    setEditingReward(null);
    setRewType(presetType);
    if (presetType === 'free_upsize') {
      setRewName('Miễn phí Up Size (M / L)');
      setRewPoints('10');
      setRewDiscountVal('0');
      setRewMaxDiscount('10000');
      setRewDesc('Đổi điểm miễn phí phụ thu nâng size cho 1 ly');
    } else if (presetType === 'free_topping') {
      setRewName('Tặng 1 Topping bất kỳ');
      setRewPoints('15');
      setRewDiscountVal('0');
      setRewMaxDiscount('12000');
      setRewDesc('Đổi điểm tặng 1 phần topping yêu thích');
    } else if (presetType === 'free_item') {
      setRewName('Tặng 1 ly nước miễn phí');
      setRewPoints('40');
      setRewDiscountVal('0');
      setRewMaxDiscount('35000');
      setRewDesc('Đổi điểm tặng ngay 1 món tối đa 35.000đ');
    } else if (presetType === 'discount_percent') {
      setRewName('Giảm 20% tổng hóa đơn');
      setRewPoints('20');
      setRewDiscountVal('20');
      setRewMaxDiscount('30000');
      setRewDesc('Đổi điểm giảm % tổng hóa đơn');
    } else {
      setRewName('Giảm 25.000đ hóa đơn');
      setRewPoints('25');
      setRewDiscountVal('25000');
      setRewMaxDiscount('0');
      setRewDesc('Đổi điểm trừ tiền trực tiếp vào hóa đơn');
    }
    setRewActive(true);
    setRewardModalOpen(true);
  }

  function openEditReward(rule: LoyaltyRewardRule) {
    setEditingReward(rule);
    setRewName(rule.name);
    setRewPoints(String(rule.pointsRequired));
    setRewType(rule.rewardType);
    setRewDiscountVal(String(rule.discountValue ?? 0));
    setRewMaxDiscount(String(rule.maxDiscountVnd ?? 0));
    setRewDesc(rule.description || '');
    setRewActive(rule.active);
    setRewardModalOpen(true);
  }

  async function handleSaveReward(e: FormEvent) {
    e.preventDefault();
    if (!rewName.trim()) {
      onNotify('warning', 'Vui lòng nhập tên ưu đãi.');
      return;
    }
    const pts = Math.max(1, Math.round(Number(rewPoints) || 0));
    const discVal = Math.max(0, Math.round(Number(rewDiscountVal) || 0));
    const maxDisc = Math.max(0, Math.round(Number(rewMaxDiscount) || 0));

    const nextRule: LoyaltyRewardRule = {
      id: editingReward?.id || generateId('rew'),
      name: rewName.trim(),
      pointsRequired: pts,
      rewardType: rewType,
      ...(rewType === 'discount_amount' || rewType === 'discount_percent' ? { discountValue: discVal } : {}),
      ...(rewType !== 'discount_amount' && maxDisc > 0 ? { maxDiscountVnd: maxDisc } : {}),
      ...(rewDesc.trim() ? { description: rewDesc.trim() } : {}),
      active: rewActive,
    };

    const nextRewards = (
      editingReward
        ? loyaltyRewards.map((r) => (r.id === editingReward.id ? nextRule : r))
        : [...loyaltyRewards, nextRule]
    ).sort((a, b) => a.pointsRequired - b.pointsRequired);

    setLoyaltyRewards(nextRewards);
    setBusy(true);
    try {
      await dopiBackend.updateStoreProfile(snapshot.store.id, {
        loyaltyConfig: buildLoyaltyPayload(nextRewards),
      });
      setRewardModalOpen(false);
      onNotify(
        'success',
        editingReward ? `Đã cập nhật mốc "${nextRule.name}"` : `Đã thêm mốc đổi điểm "${nextRule.name}"`,
        `Khách tích đủ ${nextRule.pointsRequired} điểm có thể đổi ngay khi thanh toán POS.`
      );
    } catch (err) {
      onNotify('error', 'Không thể lưu mốc ưu đãi', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleRewardActive(rule: LoyaltyRewardRule) {
    const nextRewards = loyaltyRewards.map((r) =>
      r.id === rule.id ? { ...r, active: !r.active } : r
    );
    setLoyaltyRewards(nextRewards);
    try {
      await dopiBackend.updateStoreProfile(snapshot.store.id, {
        loyaltyConfig: buildLoyaltyPayload(nextRewards),
      });
      onNotify('info', !rule.active ? `Đã bật ưu đãi "${rule.name}"` : `Đã tạm tắt ưu đãi "${rule.name}"`);
    } catch (err) {
      onNotify('error', 'Không thể cập nhật trạng thái ưu đãi', err instanceof Error ? err.message : undefined);
    }
  }

  async function handleDeleteReward(rule: LoyaltyRewardRule) {
    const nextRewards = loyaltyRewards.filter((r) => r.id !== rule.id);
    setLoyaltyRewards(nextRewards);
    try {
      await dopiBackend.updateStoreProfile(snapshot.store.id, {
        loyaltyConfig: buildLoyaltyPayload(nextRewards),
      });
      onNotify('info', `Đã xóa mốc ưu đãi "${rule.name}"`);
    } catch (err) {
      onNotify('error', 'Không thể xóa mốc ưu đãi', err instanceof Error ? err.message : undefined);
    }
  }

  function formatRewardSummary(rule: LoyaltyRewardRule): string {
    if (rule.rewardType === 'free_upsize') {
      return `Miễn phí Up Size${rule.maxDiscountVnd ? ` (tối đa ${formatVnd(rule.maxDiscountVnd)})` : ''}`;
    }
    if (rule.rewardType === 'free_topping') {
      return `Tặng 1 Topping${rule.maxDiscountVnd ? ` (tối đa ${formatVnd(rule.maxDiscountVnd)})` : ''}`;
    }
    if (rule.rewardType === 'free_item') {
      return `Tặng 1 món${rule.maxDiscountVnd ? ` (tối đa ${formatVnd(rule.maxDiscountVnd)})` : ''}`;
    }
    if (rule.rewardType === 'discount_percent') {
      return `Giảm ${rule.discountValue || 0}%${rule.maxDiscountVnd ? ` (tối đa ${formatVnd(rule.maxDiscountVnd)})` : ''}`;
    }
    return `Giảm thẳng ${formatVnd(rule.discountValue || 0)}`;
  }

  function openNewTable() {
    setEditTable(null);
    setTName('');
    setTZone(TABLE_ZONES[0]);
    setTSeats('4');
    setTableModalOpen(true);
  }

  function openEditTable(table: DiningTable) {
    setEditTable(table);
    setTName(table.name);
    setTZone(table.zone);
    setTSeats(String(table.seats));
    setTableModalOpen(true);
  }

  async function handleSaveTable(e: FormEvent) {
    e.preventDefault();
    if (!tName.trim()) {
      onNotify('warning', 'Vui lòng nhập tên bàn.');
      return;
    }
    setBusy(true);
    try {
      await dopiBackend.saveTable(snapshot.store.id, {
        id: editTable?.id || '',
        name: tName.trim(),
        zone: tZone,
        seats: Math.max(1, Number(tSeats) || 4),
      });
      setTableModalOpen(false);
      onNotify('success', editTable ? `Đã cập nhật ${tName.trim()}` : `Đã thêm ${tName.trim()}`);
    } catch (err) {
      onNotify('error', 'Không thể lưu thông tin bàn', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteTable(table: DiningTable) {
    if (table.activeOrderId || table.status !== 'available') {
      onNotify('warning', 'Không thể xóa bàn đang phục vụ', 'Vui lòng thanh toán hoặc chuyển bàn trước.');
      return;
    }
    setBusy(true);
    try {
      await dopiBackend.deleteTable(snapshot.store.id, table.id);
      onNotify('info', `Đã xóa ${table.name}`);
    } catch (err) {
      onNotify('error', 'Không thể xóa bàn', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  const storeInitials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('') || 'DP';

  return (
    <div className="space-y-5 max-w-5xl">
      <TelegramSettingsCard
        storeId={snapshot.store.id}
        storeName={snapshot.store.name}
        onNotify={onNotify}
        onStatusChange={onTelegramStatusChange}
        highlighted={telegramHighlighted}
      />

      <form onSubmit={handleSaveSettings} className="space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Store Profile + Circular Invoice Logo */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="flex items-center gap-2">
              <Store className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
              <h2 className="text-sm font-bold text-[#0F172A]">Thông tin quán &amp; Logo hóa đơn</h2>
            </div>

            {/* Store Logo Uploader */}
            <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-slate-200 flex items-center gap-3.5">
              <div className="w-14 h-14 rounded-full border border-slate-300 bg-white overflow-hidden flex items-center justify-center shrink-0">
                {logoBase64 ? (
                  <img
                    src={logoBase64}
                    alt="Logo cửa hàng"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="text-sm font-extrabold text-[#0F172A]">{storeInitials}</span>
                )}
              </div>
              <div className="min-w-0 flex-1 space-y-1.5">
                <p className="text-xs font-bold text-[#0F172A]">Logo tròn hiển thị góc trái Hóa đơn</p>
                <p className="text-[11px] text-[#64748B]">
                  Tự nén nhẹ (160×160px) để tải ảnh PNG và in nhiệt nhanh chóng, không lỗi CORS.
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleLogoUpload}
                    className="hidden"
                    id="store-logo-upload"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="h-8 px-3 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{logoBase64 ? 'Đổi logo' : 'Tải logo lên'}</span>
                  </button>
                  {logoBase64 && (
                    <button
                      type="button"
                      onClick={() => setLogoBase64('')}
                      className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-[#FFF1F2] hover:text-[#E11D48] text-xs font-semibold text-slate-600"
                    >
                      Xóa logo
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div>
              <label htmlFor="cfg-name" className="block text-xs font-semibold text-slate-700 mb-1">
                Tên cửa hàng
              </label>
              <input
                id="cfg-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="cfg-phone" className="block text-xs font-semibold text-slate-700 mb-1">
                  Số điện thoại quán
                </label>
                <input
                  id="cfg-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                />
              </div>
              <div>
                <label htmlFor="cfg-addr" className="block text-xs font-semibold text-slate-700 mb-1">
                  Địa chỉ in trên hóa đơn
                </label>
                <input
                  id="cfg-addr"
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="cfg-wifi-name" className="block text-xs font-semibold text-slate-700 mb-1">
                  Tên Wi-Fi quán (in chân hóa đơn)
                </label>
                <input
                  id="cfg-wifi-name"
                  type="text"
                  value={wifiName}
                  onChange={(e) => setWifiName(e.target.value)}
                  placeholder="VD: DOPI Coffee (để trống sẽ ẩn)"
                  className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                />
              </div>
              <div>
                <label htmlFor="cfg-wifi-pass" className="block text-xs font-semibold text-slate-700 mb-1">
                  Mật khẩu Wi-Fi
                </label>
                <input
                  id="cfg-wifi-pass"
                  type="text"
                  value={wifiPassword}
                  onChange={(e) => setWifiPassword(e.target.value)}
                  placeholder="VD: 88888888"
                  className="w-full h-10 px-3 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                />
              </div>
            </div>

            <div>
              <label htmlFor="cfg-footer" className="block text-xs font-semibold text-slate-700 mb-1">
                Lời cảm ơn chân hóa đơn
              </label>
              <input
                id="cfg-footer"
                type="text"
                value={receiptFooter}
                onChange={(e) => setReceiptFooter(e.target.value)}
                className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
              />
            </div>
          </div>

          {/* VietQR Bank Config */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="flex items-center gap-2">
              <QrCode className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
              <h2 className="text-sm font-bold text-[#0F172A]">Tài khoản VietQR Động</h2>
            </div>

            <div>
              <label htmlFor="cfg-bank" className="block text-xs font-semibold text-slate-700 mb-1">
                Ngân hàng
              </label>
              <select
                id="cfg-bank"
                value={bankBin}
                onChange={(e) => {
                  setBankBin(e.target.value);
                  setQrFailed(false);
                }}
                className="w-full h-10 px-3 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-[#2563EB]"
              >
                {VIETQR_BANKS.map((b) => (
                  <option key={b.bin} value={b.bin}>
                    {b.name} ({b.shortName})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="cfg-accno" className="block text-xs font-semibold text-slate-700 mb-1">
                Số tài khoản nhận tiền
              </label>
              <input
                id="cfg-accno"
                type="text"
                value={accountNo}
                onChange={(e) => {
                  setAccountNo(e.target.value);
                  setQrFailed(false);
                }}
                placeholder="VD: 0909888666"
                className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
              />
            </div>

            <div>
              <label htmlFor="cfg-accname" className="block text-xs font-semibold text-slate-700 mb-1">
                Tên chủ tài khoản (không dấu)
              </label>
              <input
                id="cfg-accname"
                type="text"
                value={accountName}
                onChange={(e) => setAccountName(e.target.value.toUpperCase())}
                placeholder="VD: NGUYEN VAN AN"
                className="w-full h-10 px-3 text-sm uppercase border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
              />
            </div>

            {previewQrUrl && !qrFailed ? (
              <div className="p-3 rounded-xl bg-[#F8FAFC] border border-slate-200 flex items-center gap-3">
                <img
                  src={previewQrUrl}
                  alt="Xem trước mã VietQR động 50.000đ"
                  referrerPolicy="no-referrer"
                  onError={() => setQrFailed(true)}
                  className="w-20 h-20 rounded-lg bg-white border border-slate-200 object-contain shrink-0"
                />
                <div className="text-xs text-[#64748B] space-y-0.5">
                  <p className="font-bold text-[#059669]">VietQR sẵn sàng</p>
                  <p>Tự điền chính xác số tiền &amp; mã đơn khi thanh toán.</p>
                </div>
              </div>
            ) : (
              <p className="text-xs text-[#64748B]">
                Nhập số tài khoản ngân hàng để tự động tạo mã VietQR động theo từng hóa đơn.
              </p>
            )}
          </div>
        </div>

        {/* Delivery App Commissions */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center gap-2">
            <Bike className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-bold text-[#0F172A]">Chiết khấu Kênh App Giao hàng (%)</h2>
              <p className="text-[11px] text-[#64748B]">
                Tự động trừ phí sàn vào Báo cáo lợi nhuận ròng khi bán qua App. Đơn Tại bàn &amp; Mang về mặc định 0%.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="cfg-grab" className="block text-xs font-semibold text-slate-700 mb-1">
                GrabFood (%)
              </label>
              <input
                id="cfg-grab"
                type="number"
                min={0}
                max={60}
                step={0.5}
                value={grabFee}
                onChange={(e) => setGrabFee(e.target.value)}
                className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="cfg-shopee" className="block text-xs font-semibold text-slate-700 mb-1">
                ShopeeFood (%)
              </label>
              <input
                id="cfg-shopee"
                type="number"
                min={0}
                max={60}
                step={0.5}
                value={shopeeFee}
                onChange={(e) => setShopeeFee(e.target.value)}
                className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="cfg-be" className="block text-xs font-semibold text-slate-700 mb-1">
                BeFood (%)
              </label>
              <input
                id="cfg-be"
                type="number"
                min={0}
                max={60}
                step={0.5}
                value={beFee}
                onChange={(e) => setBeFee(e.target.value)}
                className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg"
              />
            </div>
          </div>
        </div>

        {/* Upgraded Loyalty CRM & Custom Reward Milestones */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-2">
              <Award className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
              <div>
                <h2 className="text-sm font-bold text-[#0F172A]">
                  Chương trình Tích điểm &amp; Đổi ưu đãi Khách hàng (CRM)
                </h2>
                <p className="text-[11px] text-[#64748B]">
                  Tự thiết lập tỷ lệ tích điểm và các mốc đổi ưu đãi riêng cho quán (Free Up Size, tặng Topping, giảm giá, tặng ly...).
                </p>
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={loyaltyEnabled}
                onChange={(e) => setLoyaltyEnabled(e.target.checked)}
                className="w-4 h-4 accent-[#0F172A]"
              />
              <span>{loyaltyEnabled ? 'Đang bật tích điểm' : 'Đang tắt'}</span>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="cfg-vnd-pt" className="block text-xs font-semibold text-slate-700 mb-1">
                Số tiền tích 1 điểm (VNĐ)
              </label>
              <input
                id="cfg-vnd-pt"
                type="number"
                min={1000}
                step={1000}
                value={vndPerPoint}
                onChange={(e) => setVndPerPoint(e.target.value)}
                className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="cfg-redeem-val" className="block text-xs font-semibold text-slate-700 mb-1">
                Giá trị quy đổi tiền mặt / 1 điểm (VNĐ)
              </label>
              <input
                id="cfg-redeem-val"
                type="number"
                min={100}
                step={100}
                value={pointRedeemValue}
                onChange={(e) => setPointRedeemValue(e.target.value)}
                className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          {/* Milestone Reward Rules Builder */}
          <div className="pt-3 border-t border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Gift className="w-4 h-4 text-[#059669]" aria-hidden="true" />
                <h3 className="text-xs font-bold text-[#0F172A]">
                  Mốc điểm đổi ưu đãi ({loyaltyRewards.length})
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => openNewReward('free_upsize')}
                  className="h-8 px-2.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-[#2563EB] text-[11px] font-semibold transition-colors"
                >
                  + Free Up Size
                </button>
                <button
                  type="button"
                  onClick={() => openNewReward('free_topping')}
                  className="h-8 px-2.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-[#059669] text-[11px] font-semibold transition-colors"
                >
                  + Tặng Topping
                </button>
                <button
                  type="button"
                  onClick={() => openNewReward('free_item')}
                  className="h-8 px-2.5 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-[#D97706] text-[11px] font-semibold transition-colors"
                >
                  + Tặng 1 ly
                </button>
                <button
                  type="button"
                  onClick={() => openNewReward('discount_amount')}
                  className="h-8 px-3 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-[11px] font-semibold flex items-center gap-1 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Thêm mốc mới</span>
                </button>
              </div>
            </div>

            {loyaltyRewards.length === 0 ? (
              <div className="p-4 rounded-xl border border-dashed border-slate-200 bg-[#F8FAFC] text-center text-xs text-[#64748B]">
                Chưa có mốc ưu đãi nào. Bấm các nút ở trên để tạo ưu đãi Free Up Size, Tặng Topping hoặc Giảm giá theo điểm.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {loyaltyRewards.map((rule) => (
                  <div
                    key={rule.id}
                    className={`p-3.5 rounded-xl border flex items-start justify-between gap-2.5 transition-colors ${
                      rule.active ? 'bg-[#F8FAFC] border-slate-200' : 'bg-slate-50/50 border-slate-200/70 opacity-65'
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="px-2 py-0.5 rounded-md bg-[#2563EB] text-white font-mono text-[11px] font-bold tabular-nums">
                          {rule.pointsRequired} điểm
                        </span>
                        <p className="text-xs font-bold text-[#0F172A] truncate">{rule.name}</p>
                      </div>
                      <p className="text-[11px] font-semibold text-[#059669]">
                        {formatRewardSummary(rule)}
                      </p>
                      {rule.description && (
                        <p className="text-[11px] text-[#64748B] line-clamp-1">{rule.description}</p>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={rule.active}
                        aria-label={rule.active ? `Tắt ${rule.name}` : `Bật ${rule.name}`}
                        onClick={() => handleToggleRewardActive(rule)}
                        className={`w-8 h-5 rounded-full p-0.5 transition-colors flex items-center mr-1 ${
                          rule.active ? 'bg-[#059669] justify-end' : 'bg-slate-300 justify-start'
                        }`}
                      >
                        <span className="w-4 h-4 rounded-full bg-white shadow-xs" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditReward(rule)}
                        aria-label={`Sửa ưu đãi ${rule.name}`}
                        className="w-7 h-7 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 flex items-center justify-center"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteReward(rule)}
                        aria-label={`Xóa ưu đãi ${rule.name}`}
                        className="w-7 h-7 rounded-lg border border-slate-200 bg-white hover:bg-[#FFF1F2] hover:text-[#E11D48] text-slate-500 flex items-center justify-center"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Save Actions Strip */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:px-5 flex flex-wrap items-center justify-end gap-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <button
            type="submit"
            disabled={busy}
            className="h-10 px-6 rounded-lg bg-[#0F172A] hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
          >
            <Save className="w-4 h-4" aria-hidden="true" />
            <span>{busy ? 'Đang lưu...' : 'Lưu tất cả cài đặt'}</span>
          </button>
        </div>
      </form>

      {/* Tables & Zones Management */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <UtensilsCrossed className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-bold text-[#0F172A]">
                Quản lý Sơ đồ Bàn &amp; Khu vực ({snapshot.tables.length})
              </h2>
              <p className="text-[11px] text-[#64748B]">
                Thêm, đổi tên hoặc điều chỉnh số ghế cho từng bàn trong quán.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={openNewTable}
            className="h-9 px-3.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Thêm bàn mới</span>
          </button>
        </div>

        {snapshot.tables.length === 0 ? (
          <p className="p-8 text-center text-xs text-[#64748B]">
            Chưa có bàn nào. Bấm &ldquo;Thêm bàn mới&rdquo; ở trên để thiết lập sơ đồ bàn cho quán.
          </p>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] uppercase tracking-wider text-[#64748B] font-semibold">
                    <th className="py-3 px-4">Tên bàn</th>
                    <th className="py-3 px-4">Khu vực</th>
                    <th className="py-3 px-4 text-right">Số ghế</th>
                    <th className="py-3 px-4">Trạng thái</th>
                    <th className="py-3 px-4 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {snapshot.tables.map((t) => (
                    <tr key={t.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-bold text-[#0F172A]">{t.name}</td>
                      <td className="py-3 px-4 text-[#64748B]">{t.zone}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">{t.seats}</td>
                      <td className="py-3 px-4">
                        {t.status === 'available' ? (
                          <span className="inline-flex px-2 py-0.5 rounded bg-[#ECFDF5] text-[#059669] font-semibold">
                            Bàn trống
                          </span>
                        ) : t.status === 'waiting_payment' ? (
                          <span className="inline-flex px-2 py-0.5 rounded bg-[#FFF1F2] text-[#E11D48] font-semibold">
                            Chờ thanh toán
                          </span>
                        ) : (
                          <span className="inline-flex px-2 py-0.5 rounded bg-blue-50 text-[#2563EB] font-semibold">
                            Đang phục vụ
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setQrTable(t)}
                            aria-label={`Mã QR ${t.name}`}
                            className="h-8 px-2.5 rounded-lg border border-blue-200 bg-blue-50/70 hover:bg-blue-100 text-[#2563EB] text-xs font-semibold inline-flex items-center gap-1"
                          >
                            <QrCode className="w-3.5 h-3.5" />
                            <span>Mã QR</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditTable(t)}
                            aria-label={`Sửa ${t.name}`}
                            className="w-8 h-8 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600 flex items-center justify-center"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={busy || t.status !== 'available'}
                            onClick={() => handleDeleteTable(t)}
                            aria-label={`Xóa ${t.name}`}
                            className="w-8 h-8 rounded-lg border border-slate-200 hover:bg-[#FFF1F2] text-slate-500 hover:text-[#E11D48] disabled:opacity-40 flex items-center justify-center"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Smart Cards */}
            <div className="md:hidden divide-y divide-slate-100">
              {snapshot.tables.map((t) => (
                <div key={t.id} className="p-3.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-bold text-[#0F172A] truncate">{t.name}</p>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                          t.status === 'available'
                            ? 'bg-[#ECFDF5] text-[#059669]'
                            : t.status === 'waiting_payment'
                              ? 'bg-[#FFF1F2] text-[#E11D48]'
                              : 'bg-blue-50 text-[#2563EB]'
                        }`}
                      >
                        {t.status === 'available' ? 'Trống' : t.status === 'waiting_payment' ? 'Chờ thu' : 'Phục vụ'}
                      </span>
                    </div>
                    <p className="text-xs text-[#64748B] mt-0.5 font-mono tabular-nums">
                      {t.zone} · {t.seats} ghế
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => setQrTable(t)}
                      aria-label={`Mã QR ${t.name}`}
                      className="h-8 px-2 rounded-lg border border-blue-200 bg-blue-50 text-[#2563EB] text-[11px] font-semibold flex items-center gap-1"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      <span>QR</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditTable(t)}
                      aria-label={`Sửa ${t.name}`}
                      className="w-8 h-8 rounded-lg border border-slate-200 text-slate-600 flex items-center justify-center"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={busy || t.status !== 'available'}
                      onClick={() => handleDeleteTable(t)}
                      aria-label={`Xóa ${t.name}`}
                      className="w-8 h-8 rounded-lg border border-slate-200 hover:bg-[#FFF1F2] text-slate-500 hover:text-[#E11D48] disabled:opacity-40 flex items-center justify-center"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Add/Edit Table Modal */}
      {tableModalOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-xs">
          <form onSubmit={handleSaveTable} className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4 shadow-[0_16px_48px_rgba(15,23,42,0.18)]">
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-bold text-[#0F172A]">
                {editTable ? `Sửa thông tin · ${editTable.name}` : 'Thêm bàn mới'}
              </h3>
              <button type="button" onClick={() => setTableModalOpen(false)} aria-label="Đóng" className="p-1 rounded-lg text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div>
              <label htmlFor="cfg-t-name" className="block text-xs font-semibold text-slate-700 mb-1">
                Tên bàn
              </label>
              <input
                id="cfg-t-name"
                type="text"
                value={tName}
                onChange={(e) => setTName(e.target.value)}
                placeholder="VD: Bàn 9, VIP 1..."
                className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="cfg-t-zone" className="block text-xs font-semibold text-slate-700 mb-1">
                  Khu vực
                </label>
                <select
                  id="cfg-t-zone"
                  value={tZone}
                  onChange={(e) => setTZone(e.target.value)}
                  className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  {TABLE_ZONES.map((z) => (
                    <option key={z} value={z}>
                      {z}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="cfg-t-seats" className="block text-xs font-semibold text-slate-700 mb-1">
                  Số ghế
                </label>
                <input
                  id="cfg-t-seats"
                  type="number"
                  min={1}
                  max={30}
                  value={tSeats}
                  onChange={(e) => setTSeats(e.target.value)}
                  className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setTableModalOpen(false)} className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700">
                Hủy
              </button>
              <button type="submit" disabled={busy} className="h-10 px-5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold">
                Lưu bàn
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add/Edit Loyalty Reward Rule Modal */}
      {rewardModalOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-xs">
          <form
            onSubmit={handleSaveReward}
            className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4 shadow-[0_16px_48px_rgba(15,23,42,0.18)]"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-bold text-[#0F172A]">
                {editingReward ? 'Chỉnh sửa Mốc ưu đãi tích điểm' : 'Tạo Mốc đổi điểm nhận ưu đãi'}
              </h3>
              <button
                type="button"
                onClick={() => setRewardModalOpen(false)}
                aria-label="Đóng"
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label htmlFor="rew-name" className="block text-xs font-semibold text-slate-700 mb-1">
                Tên ưu đãi hiển thị trên POS
              </label>
              <input
                id="rew-name"
                type="text"
                required
                value={rewName}
                onChange={(e) => setRewName(e.target.value)}
                placeholder="VD: Miễn phí Up Size (M / L), Tặng 1 Topping..."
                className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="rew-pts" className="block text-xs font-semibold text-slate-700 mb-1">
                  Số điểm cần tích đủ
                </label>
                <input
                  id="rew-pts"
                  type="number"
                  min={1}
                  required
                  value={rewPoints}
                  onChange={(e) => setRewPoints(e.target.value)}
                  className="w-full h-10 px-3 text-sm font-mono font-bold tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                />
              </div>
              <div>
                <label htmlFor="rew-type" className="block text-xs font-semibold text-slate-700 mb-1">
                  Loại ưu đãi
                </label>
                <select
                  id="rew-type"
                  value={rewType}
                  onChange={(e) => setRewType(e.target.value as LoyaltyRewardType)}
                  className="w-full h-10 px-2.5 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-[#2563EB]"
                >
                  <option value="free_upsize">Miễn phí Up Size (M / L)</option>
                  <option value="free_topping">Tặng 1 Topping miễn phí</option>
                  <option value="discount_amount">Giảm tiền mặt (VNĐ)</option>
                  <option value="discount_percent">Giảm theo % hóa đơn</option>
                  <option value="free_item">Tặng 1 món miễn phí</option>
                </select>
              </div>
            </div>

            {(rewType === 'discount_amount' || rewType === 'discount_percent') && (
              <div>
                <label htmlFor="rew-val" className="block text-xs font-semibold text-slate-700 mb-1">
                  {rewType === 'discount_percent' ? 'Phần trăm giảm (%)' : 'Số tiền giảm trực tiếp (VNĐ)'}
                </label>
                <input
                  id="rew-val"
                  type="number"
                  min={1}
                  max={rewType === 'discount_percent' ? 100 : undefined}
                  step={1}
                  value={rewDiscountVal}
                  onChange={(e) => setRewDiscountVal(e.target.value)}
                  className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                />
              </div>
            )}

            {rewType !== 'discount_amount' && (
              <div>
                <label htmlFor="rew-max" className="block text-xs font-semibold text-slate-700 mb-1">
                  {rewType === 'free_upsize'
                    ? 'Miễn phí phụ thu size tối đa (VNĐ)'
                    : rewType === 'free_topping'
                      ? 'Giá topping tặng tối đa (VNĐ)'
                      : rewType === 'free_item'
                        ? 'Giá trị món tặng tối đa (VNĐ)'
                        : 'Mức giảm tối đa (VNĐ — để 0 nếu không giới hạn)'}
                </label>
                <input
                  id="rew-max"
                  type="number"
                  min={0}
                  step={1}
                  value={rewMaxDiscount}
                  onChange={(e) => setRewMaxDiscount(e.target.value)}
                  className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                />
              </div>
            )}

            <div>
              <label htmlFor="rew-desc" className="block text-xs font-semibold text-slate-700 mb-1">
                Mô tả ngắn (tùy chọn)
              </label>
              <input
                id="rew-desc"
                type="text"
                value={rewDesc}
                onChange={(e) => setRewDesc(e.target.value)}
                placeholder="VD: Áp dụng cho mọi ly size M hoặc L tại quầy"
                className="w-full h-10 px-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
              />
            </div>

            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={rewActive}
                onChange={(e) => setRewActive(e.target.checked)}
                className="w-4 h-4 accent-[#0F172A] rounded"
              />
              <span>Hiển thị cho thu ngân đổi ngay khi thanh toán POS</span>
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRewardModalOpen(false)}
                className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={busy}
                className="h-10 px-5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold disabled:opacity-60"
              >
                {busy ? 'Đang lưu...' : 'Lưu mốc ưu đãi'}
              </button>
            </div>
          </form>
        </div>
      )}

      {qrTable && (
        <TableQrModal
          store={snapshot.store}
          table={qrTable}
          onClose={() => setQrTable(null)}
          onNotify={(type, msg) => onNotify(type, msg)}
        />
      )}
    </div>
  );
}
