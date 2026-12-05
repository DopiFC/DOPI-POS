import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Award,
  Bike,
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
import type { DiningTable, StoreSnapshot } from '../types/pos';
import { computeVietQrUrl, resolveChannelCommissions, resolveLoyaltyConfig } from '../utils/posMath';

interface SettingsViewProps {
  snapshot: StoreSnapshot;
  onNotify: (kind: 'success' | 'info' | 'warning' | 'error' | 'order', title: string, description?: string) => void;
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

export function SettingsView({ snapshot, onNotify }: SettingsViewProps) {
  const initialCommissions = resolveChannelCommissions(snapshot.store.channelCommissions);
  const initialLoyalty = resolveLoyaltyConfig(snapshot.store.loyaltyConfig);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [name, setName] = useState(snapshot.store.name);
  const [address, setAddress] = useState(snapshot.store.address);
  const [phone, setPhone] = useState(snapshot.store.phone);
  const [receiptFooter, setReceiptFooter] = useState(snapshot.store.receiptFooter);
  const [logoBase64, setLogoBase64] = useState(snapshot.store.logoBase64 || '');

  const [bankBin, setBankBin] = useState(snapshot.store.bank.bankBin || '970422');
  const [accountNo, setAccountNo] = useState(snapshot.store.bank.accountNo || '');
  const [accountName, setAccountName] = useState(snapshot.store.bank.accountName || '');
  const [qrFailed, setQrFailed] = useState(false);

  // Delivery app commissions (%)
  const [grabFee, setGrabFee] = useState(String(initialCommissions.grabfood));
  const [shopeeFee, setShopeeFee] = useState(String(initialCommissions.shopeefood));
  const [beFee, setBeFee] = useState(String(initialCommissions.befood));

  // Loyalty CRM config
  const [loyaltyEnabled, setLoyaltyEnabled] = useState(initialLoyalty.enabled);
  const [vndPerPoint, setVndPerPoint] = useState(String(initialLoyalty.vndPerPoint));
  const [pointRedeemValue, setPointRedeemValue] = useState(String(initialLoyalty.pointRedeemValue));

  const [busy, setBusy] = useState(false);

  // Table management modal
  const [tableModalOpen, setTableModalOpen] = useState(false);
  const [editTable, setEditTable] = useState<DiningTable | null>(null);
  const [tName, setTName] = useState('');
  const [tZone, setTZone] = useState<string>(TABLE_ZONES[0]);
  const [tSeats, setTSeats] = useState('4');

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
        },
      });
      onNotify('success', 'Đã lưu toàn bộ cài đặt quán, logo, phí sàn & tích điểm');
    } catch (err) {
      onNotify('error', 'Không thể lưu cài đặt', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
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

        {/* Delivery App Commissions & Loyalty CRM Settings */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="flex items-center gap-2">
              <Bike className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
              <div>
                <h2 className="text-sm font-bold text-[#0F172A]">Chiết khấu Kênh App Giao hàng (%)</h2>
                <p className="text-[11px] text-[#64748B]">
                  Tự động trừ phí sàn vào Báo cáo lợi nhuận ròng khi bán qua App.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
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
            <p className="text-[11px] text-[#64748B]">
              Đơn <strong>Tại bàn</strong> và <strong>Mang về</strong> mặc định phí sàn 0%.
            </p>
          </div>

          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2">
                <Award className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
                <div>
                  <h2 className="text-sm font-bold text-[#0F172A]">Tích điểm Khách hàng (CRM)</h2>
                  <p className="text-[11px] text-[#64748B]">
                    Tích điểm theo SĐT khi thanh toán và quy đổi giảm giá lần sau.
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
                <span>{loyaltyEnabled ? 'Đang bật' : 'Đang tắt'}</span>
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
                  Giá trị đổi 1 điểm (VNĐ)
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
    </div>
  );
}
