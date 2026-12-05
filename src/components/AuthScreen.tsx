import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, CheckCircle2, Coffee, Hash, Smartphone, Store, UserCheck } from 'lucide-react';
import { dopiBackend } from '../services/backend';
import type { AuthSession } from '../types/pos';
import { normalizeStoreCode } from '../utils/posMath';

interface AuthScreenProps {
  onAuthenticated: (session: AuthSession) => void;
}

function parseQuickOrderHash(): { isStaffLink: boolean; storeCode: string } {
  const hash = window.location.hash || '';
  const cleaned = hash.replace(/^#\/?/, '');
  const [routePart, queryPart] = cleaned.split('?');
  const isStaffLink = routePart?.toLowerCase() === 'order';
  let storeParam = '';

  if (queryPart) {
    const params = new URLSearchParams(queryPart);
    storeParam = params.get('store') || '';
  }
  if (!storeParam && window.location.search) {
    const searchParams = new URLSearchParams(window.location.search);
    storeParam = searchParams.get('store') || '';
  }

  return {
    isStaffLink,
    storeCode: storeParam ? normalizeStoreCode(storeParam) : '',
  };
}

export function AuthScreen({ onAuthenticated }: AuthScreenProps) {
  const initialHash = parseQuickOrderHash();
  const [authTab, setAuthTab] = useState<'owner' | 'staff'>(
    initialHash.isStaffLink || initialHash.storeCode ? 'staff' : 'owner'
  );
  const [ownerMode, setOwnerMode] = useState<'login' | 'register'>('register');

  // Owner fields
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [storeName, setStoreName] = useState('');
  const [ownerName, setOwnerName] = useState('');

  // Staff fields (Bắt buộc nhập đủ ID Quán + Email + SĐT)
  const [storeCode, setStoreCode] = useState(initialHash.storeCode);
  const [staffEmail, setStaffEmail] = useState('');
  const [staffPhone, setStaffPhone] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const syncHash = () => {
      const parsed = parseQuickOrderHash();
      if (parsed.isStaffLink || parsed.storeCode) {
        setAuthTab('staff');
        if (parsed.storeCode) {
          setStoreCode(parsed.storeCode);
        }
        setError(null);
      }
    };
    window.addEventListener('hashchange', syncHash);
    return () => window.removeEventListener('hashchange', syncHash);
  }, []);

  async function handleOwnerSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!email.trim() || !password) {
      setError('Vui lòng nhập đầy đủ Email và Mật khẩu.');
      return;
    }
    if (ownerMode === 'register' && !storeName.trim()) {
      setError('Vui lòng nhập tên quán / cửa hàng để khởi tạo hồ sơ.');
      return;
    }
    setLoading(true);
    try {
      const session =
        ownerMode === 'register'
          ? await dopiBackend.registerOwner({
              email: email.trim(),
              password,
              storeName: storeName.trim(),
              ownerName: ownerName.trim() || 'Chủ quán',
            })
          : await dopiBackend.loginOwner({ email: email.trim(), password });
      onAuthenticated(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Đăng nhập thất bại. Vui lòng thử lại.');
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleLogin() {
    setError(null);
    setLoading(true);
    try {
      const session = await dopiBackend.loginWithGoogle();
      onAuthenticated(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Đăng nhập Google thất bại. Vui lòng thử lại.');
    } finally {
      setLoading(false);
    }
  }

  async function handleStaffSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const normalizedCode = normalizeStoreCode(storeCode);
    if (!normalizedCode) {
      setError('Vui lòng nhập ID Quán (VD: DOPI-4829) do Chủ quán cung cấp.');
      return;
    }
    if (!staffEmail.trim() || !staffPhone.trim()) {
      setError('Vui lòng nhập đầy đủ Email và Số điện thoại đã được Chủ quán cấp.');
      return;
    }
    setLoading(true);
    try {
      const session = await dopiBackend.loginStaff({
        storeCode: normalizedCode,
        email: staffEmail.trim(),
        phone: staffPhone.trim(),
      });
      onAuthenticated(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể xác thực nhân viên.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen max-w-[100vw] overflow-x-hidden bg-dot-grid flex flex-col items-center justify-center px-4 py-8 sm:py-12">
      {/* Centered Minimal Brand Header */}
      <div className="w-full max-w-[440px] flex flex-col items-center text-center mb-6">
        <div className="w-11 h-11 rounded-xl bg-[#0F172A] text-white flex items-center justify-center shadow-[0_4px_12px_rgba(15,23,42,0.16)]">
          <Coffee className="w-5 h-5" aria-hidden="true" />
        </div>
        <h1 className="mt-3.5 text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
          DOPI POS
        </h1>
        <p className="mt-1 text-xs sm:text-[13px] text-slate-500">
          Quản trị bán hàng FnB thời gian thực · Chuẩn tài chính tối giản
        </p>
      </div>

      {/* Centered Fintech Auth Card */}
      <div className="w-full max-w-[440px] bg-white border border-slate-200 rounded-xl p-5 sm:p-7 shadow-[0_4px_24px_rgba(15,23,42,0.06)]">
        {/* Smooth Segmented Role Switcher */}
        <div
          role="tablist"
          aria-label="Chọn chế độ đăng nhập"
          className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg"
        >
          <button
            type="button"
            role="tab"
            aria-selected={authTab === 'owner'}
            onClick={() => {
              setAuthTab('owner');
              setError(null);
            }}
            className={`h-9 flex items-center justify-center gap-1.5 px-2.5 text-xs font-semibold rounded-md transition-all whitespace-nowrap ${
              authTab === 'owner'
                ? 'bg-white text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            <Store className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Chủ quán</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={authTab === 'staff'}
            onClick={() => {
              setAuthTab('staff');
              setError(null);
            }}
            className={`h-9 flex items-center justify-center gap-1.5 px-2.5 text-xs font-semibold rounded-md transition-all whitespace-nowrap ${
              authTab === 'staff'
                ? 'bg-white text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Nhân viên ORDER</span>
          </button>
        </div>

        {authTab === 'owner' ? (
          <div className="mt-5">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                {ownerMode === 'register' ? 'Khởi tạo quán mới' : 'Đăng nhập Chủ quán'}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setOwnerMode(ownerMode === 'register' ? 'login' : 'register');
                  setError(null);
                }}
                className="text-xs font-semibold text-[#2563EB] hover:text-blue-700 whitespace-nowrap"
              >
                {ownerMode === 'register' ? 'Đã có tài khoản?' : 'Tạo quán mới'}
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-500 leading-relaxed">
              {ownerMode === 'register'
                ? 'Cần xác nhận qua email thật để tránh spam tài khoản ảo · Tặng 24h dùng thử Master Business.'
                : 'Quản lý sơ đồ bàn, đa kênh App, công nợ, kho & lợi nhuận ròng.'}
            </p>

            {/* Google One-Click Sign In */}
            <div className="mt-4">
              <button
                type="button"
                disabled={loading}
                onClick={handleGoogleLogin}
                className="w-full h-10 px-4 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-60 text-slate-800 text-[13px] font-semibold flex items-center justify-center gap-2.5 transition-colors"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                  />
                </svg>
                <span>Tiếp tục với Google</span>
              </button>
            </div>

            <div className="my-4 flex items-center gap-3 text-[11px] font-medium text-slate-400">
              <span className="h-px flex-1 bg-slate-200" />
              <span>hoặc dùng Email</span>
              <span className="h-px flex-1 bg-slate-200" />
            </div>

            <form onSubmit={handleOwnerSubmit} className="space-y-3.5" noValidate>
              {ownerMode === 'register' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="store-name" className="block text-xs font-medium text-slate-700 mb-1">
                      Tên quán / Cửa hàng
                    </label>
                    <input
                      id="store-name"
                      type="text"
                      value={storeName}
                      onChange={(e) => setStoreName(e.target.value)}
                      placeholder="VD: Mộc Coffee"
                      className="w-full h-10 px-3 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB] transition-colors"
                    />
                  </div>
                  <div>
                    <label htmlFor="owner-name" className="block text-xs font-medium text-slate-700 mb-1">
                      Họ tên chủ quán
                    </label>
                    <input
                      id="owner-name"
                      type="text"
                      value={ownerName}
                      onChange={(e) => setOwnerName(e.target.value)}
                      placeholder="Nguyễn Văn An"
                      className="w-full h-10 px-3 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB] transition-colors"
                    />
                  </div>
                </div>
              )}

              <div>
                <label htmlFor="owner-email" className="block text-xs font-medium text-slate-700 mb-1">
                  Email đăng nhập
                </label>
                <input
                  id="owner-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="chuquan@gmail.com"
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB] transition-colors"
                />
              </div>

              <div>
                <label htmlFor="owner-password" className="block text-xs font-medium text-slate-700 mb-1">
                  Mật khẩu
                </label>
                <input
                  id="owner-password"
                  type="password"
                  autoComplete={ownerMode === 'register' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Tối thiểu 6 ký tự"
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB] transition-colors"
                />
              </div>

              {error && (
                <div role="alert" className="p-3 rounded-lg bg-[#FFF1F2] border border-rose-200 text-xs font-medium text-[#E11D48]">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full h-10 px-4 rounded-lg bg-[#0F172A] hover:bg-slate-800 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                <span>
                  {loading
                    ? 'Đang xử lý...'
                    : ownerMode === 'register'
                      ? 'Khởi tạo quán & Dùng thử 24h'
                      : 'Đăng nhập vào hệ thống'}
                </span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </form>
          </div>
        ) : (
          <div className="mt-5">
            <h2 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
              Đăng nhập Nhân viên ORDER
            </h2>
            <p className="mt-1 text-xs text-slate-500 leading-relaxed">
              Nhập chính xác <strong className="text-slate-700">ID Quán</strong>, <strong className="text-slate-700">Email</strong> và <strong className="text-slate-700">Số điện thoại</strong> do Chủ quán cung cấp để vào ca trực tiếp.
            </p>

            <form onSubmit={handleStaffSubmit} className="mt-4 space-y-3.5" noValidate>
              <div>
                <label htmlFor="staff-store-code" className="block text-xs font-medium text-slate-700 mb-1">
                  ID Quán (bắt buộc)
                </label>
                <div className="relative">
                  <Hash className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                  <input
                    id="staff-store-code"
                    type="text"
                    value={storeCode}
                    onChange={(e) => setStoreCode(e.target.value.toUpperCase())}
                    placeholder="VD: DOPI-4829"
                    autoCapitalize="characters"
                    autoCorrect="off"
                    spellCheck={false}
                    className="w-full h-10 pl-9 pr-3 text-sm font-mono font-bold uppercase tracking-wider bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB] transition-colors"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="staff-email" className="block text-xs font-medium text-slate-700 mb-1">
                  Email nhân viên
                </label>
                <input
                  id="staff-email"
                  type="email"
                  value={staffEmail}
                  onChange={(e) => setStaffEmail(e.target.value)}
                  placeholder="nhanvien@quancafe.vn"
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB] transition-colors"
                />
              </div>

              <div>
                <label htmlFor="staff-phone" className="block text-xs font-medium text-slate-700 mb-1">
                  Số điện thoại cá nhân
                </label>
                <input
                  id="staff-phone"
                  type="tel"
                  value={staffPhone}
                  onChange={(e) => setStaffPhone(e.target.value)}
                  placeholder="09xxxxxxxx"
                  className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB] transition-colors"
                />
              </div>

              {error && (
                <div role="alert" className="p-3 rounded-lg bg-[#FFF1F2] border border-rose-200 text-xs font-medium text-[#E11D48]">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full h-10 px-4 rounded-lg bg-[#0F172A] hover:bg-slate-800 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                <UserCheck className="w-4 h-4" aria-hidden="true" />
                <span>{loading ? 'Đang xác thực...' : 'Vào ca Order ngay'}</span>
              </button>
            </form>
          </div>
        )}
      </div>

      {/* Subtle Compact Trust Strip */}
      <div className="mt-6 w-full max-w-[440px] flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-[11px] text-slate-500">
        <span className="inline-flex items-center gap-1">
          <CheckCircle2 className="w-3.5 h-3.5 text-[#059669]" aria-hidden="true" />
          Dùng thử 24h đầy đủ tính năng
        </span>
        <span className="inline-flex items-center gap-1">
          <CheckCircle2 className="w-3.5 h-3.5 text-[#059669]" aria-hidden="true" />
          Đồng bộ Order thời gian thực
        </span>
        <span className="inline-flex items-center gap-1">
          <CheckCircle2 className="w-3.5 h-3.5 text-[#059669]" aria-hidden="true" />
          VietQR &amp; Tính Cost tự động
        </span>
      </div>
    </div>
  );
}
