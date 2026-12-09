export type OptionalRuleCollection =
  | 'qr_orders'
  | 'time_logs'
  | 'fixed_costs'
  | 'public_menus'
  | 'remote_orders'
  | 'public_orders';

export type FirebaseWriteContext =
  | 'guest_menu'
  | 'qr_order'
  | 'time_log'
  | 'fixed_cost'
  | 'public_menu'
  | 'public_order';

const OPTIONAL_COLLECTION_LABELS: Record<OptionalRuleCollection, string> = {
  qr_orders: 'Đơn QR tại bàn (qr_orders)',
  time_logs: 'Chấm công & Lương (time_logs)',
  fixed_costs: 'Chi phí cố định (fixed_costs)',
  public_menus: 'Menu công khai (public_menus)',
  remote_orders: 'Hàng đợi đơn đặt từ xa (remote_orders)',
  public_orders: 'Đơn đặt từ xa (public_orders)',
};

export interface ParsedSyncError {
  error: string;
  path: string | null;
}

export interface DescribedSyncError {
  title: string;
  message: string;
  severity: 'warning' | 'error';
  isOptionalRulesMissing: boolean;
  path: string | null;
  dedupeKey: string;
}

export function isPermissionErrorText(text: string): boolean {
  const lower = (text || '').toLowerCase();
  return (
    lower.includes('permission-denied') ||
    lower.includes('insufficient permissions') ||
    lower.includes('permission')
  );
}

export function isPermissionError(err: unknown): boolean {
  const code = typeof (err as { code?: unknown })?.code === 'string' ? (err as { code: string }).code : '';
  const msg = err instanceof Error ? err.message : String(err || '');
  return isPermissionErrorText(`${code} ${msg}`);
}

export function extractOptionalRuleCollection(path?: string | null): OptionalRuleCollection | null {
  if (!path) return null;
  const segments = path.split('/').filter(Boolean);
  for (const seg of segments) {
    if (
      seg === 'qr_orders' ||
      seg === 'time_logs' ||
      seg === 'fixed_costs' ||
      seg === 'public_menus' ||
      seg === 'remote_orders' ||
      seg === 'public_orders'
    ) {
      return seg;
    }
  }
  return null;
}

export function parseSyncErrorPayload(raw: string): ParsedSyncError {
  try {
    const parsed = JSON.parse(raw) as { error?: unknown; path?: unknown };
    return {
      error: typeof parsed?.error === 'string' ? parsed.error : '',
      path: typeof parsed?.path === 'string' && parsed.path.trim() ? parsed.path.trim() : null,
    };
  } catch {
    return {
      error: raw || '',
      path: null,
    };
  }
}

export function describeSyncError(raw: string): DescribedSyncError {
  const parsed = parseSyncErrorPayload(raw);
  const errorText = parsed.error || raw || '';
  const path = parsed.path;

  if (isPermissionErrorText(errorText)) {
    const optionalCol = extractOptionalRuleCollection(path);
    if (optionalCol) {
      const label = OPTIONAL_COLLECTION_LABELS[optionalCol];
      return {
        title: 'Chưa cập nhật Firestore Rules cho tính năng mới',
        message: `Phân hệ ${label} bị từ chối quyền trên Firebase. Các chức năng bán hàng hiện tại vẫn chạy bình thường — chủ quán hãy copy & Publish file firestore.rules mới trong Firebase Console -> Firestore Database -> Rules.`,
        severity: 'warning',
        isOptionalRulesMissing: true,
        path,
        dedupeKey: `optional_rules:${optionalCol}`,
      };
    }

    const pathHint = path ? ` (${path})` : '';
    return {
      title: 'Lỗi phân quyền đồng bộ dữ liệu',
      message: `Tài khoản hiện tại không đủ quyền đồng bộ dữ liệu${pathHint}. Vui lòng kiểm tra phiên đăng nhập lại hoặc cập nhật Firestore Security Rules.`,
      severity: 'error',
      isOptionalRulesMissing: false,
      path,
      dedupeKey: `core_permission:${path || 'unknown'}`,
    };
  }

  return {
    title: 'Lỗi đồng bộ dữ liệu',
    message: errorText || 'Không thể đồng bộ dữ liệu thời gian thực.',
    severity: 'error',
    isOptionalRulesMissing: false,
    path,
    dedupeKey: `generic:${path || errorText.slice(0, 64)}`,
  };
}

export function formatSyncErrorMessage(raw: string): string {
  return describeSyncError(raw).message;
}

export function mapFirebaseWritePermissionError(
  err: unknown,
  context: FirebaseWriteContext,
  databaseId?: string
): Error {
  if (!isPermissionError(err)) {
    return err instanceof Error ? err : new Error(String(err || 'Thao tác Firebase thất bại.'));
  }

  const dbHint = databaseId ? ` (database: ${databaseId})` : '';

  switch (context) {
    case 'guest_menu':
    case 'public_menu':
      return new Error(
        `Không thể đọc thực đơn công khai từ Firebase${dbHint}. Chủ quán vui lòng Publish file firestore.rules mới trong Firebase Console.`
      );
    case 'qr_order':
    case 'public_order':
      return new Error(
        `Chưa bật quyền gửi đơn QR / Đặt hàng từ xa trên Firebase${dbHint}: Chủ quán cần Publish file firestore.rules mới trong Firebase Console -> Firestore Database -> Rules. Trong lúc chờ, quý khách vui lòng báo nhân viên gọi món giúp!`
      );
    case 'time_log':
      return new Error(
        `Chưa cập nhật Firestore Rules cho phân hệ Chấm công (time_logs)${dbHint}. Chủ quán vui lòng Publish file firestore.rules mới trong Firebase Console.`
      );
    case 'fixed_cost':
      return new Error(
        `Chưa cập nhật Firestore Rules cho phân hệ Chi phí cố định (fixed_costs)${dbHint}. Chủ quán vui lòng Publish file firestore.rules mới trong Firebase Console.`
      );
  }
}
