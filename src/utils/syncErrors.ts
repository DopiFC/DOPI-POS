export type OptionalRuleCollection = 'qr_orders' | 'time_logs' | 'fixed_costs';

const OPTIONAL_COLLECTION_LABELS: Record<OptionalRuleCollection, string> = {
  qr_orders: 'Đơn QR tại bàn (qr_orders)',
  time_logs: 'Chấm công & Lương (time_logs)',
  fixed_costs: 'Chi phí cố định (fixed_costs)',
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

export function extractOptionalRuleCollection(path?: string | null): OptionalRuleCollection | null {
  if (!path) return null;
  const segments = path.split('/').filter(Boolean);
  for (const seg of segments) {
    if (seg === 'qr_orders' || seg === 'time_logs' || seg === 'fixed_costs') {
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
