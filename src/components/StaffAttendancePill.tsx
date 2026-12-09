import { useEffect, useState } from 'react';
import { Play, Square } from 'lucide-react';
import { dopiBackend } from '../services/backend';
import type { AuthSession, TimeLog } from '../types/pos';
import { formatShiftTimerClock } from '../utils/posFeatureMath';
import { formatVnd } from '../utils/posMath';

interface StaffAttendancePillProps {
  session: AuthSession;
  timeLogs: TimeLog[];
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export function StaffAttendancePill({ session, timeLogs, onNotify }: StaffAttendancePillProps) {
  const [busy, setBusy] = useState(false);
  const [nowTs, setNowTs] = useState(() => Date.now());

  const openLog = timeLogs.find(
    (log) => log.staffId === session.uid && log.checkOut === null
  );

  useEffect(() => {
    if (!openLog) return;
    setNowTs(Date.now());
    const id = setInterval(() => setNowTs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [openLog]);

  if (session.role !== 'order' && session.role !== 'cashier') {
    return null;
  }

  async function handleCheckIn() {
    if (busy) return;
    setBusy(true);
    try {
      await dopiBackend.checkInStaff(session.storeId, session);
      onNotify('success', 'Đã bắt đầu ca làm việc (Check-in thành công).');
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Không thể check-in lúc này.'
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleCheckOut() {
    if (!openLog || busy) return;
    setBusy(true);
    try {
      const done = await dopiBackend.checkOutStaff(session.storeId, openLog.id, session);
      const payText =
        done.estimatedPay > 0
          ? ` · Tạm tính ${formatVnd(done.estimatedPay)}`
          : '';
      onNotify(
        'success',
        `Đã kết thúc ca (${done.totalMinutes} phút${payText}).`
      );
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Không thể check-out lúc này.'
      );
    } finally {
      setBusy(false);
    }
  }

  if (!openLog) {
    return (
      <button
        type="button"
        disabled={busy}
        onClick={handleCheckIn}
        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white px-2.5 sm:px-3 py-1.5 text-xs font-semibold shadow-2xs shrink-0 transition-colors"
        title="Bắt đầu ca làm việc"
      >
        <Play className="w-3.5 h-3.5 fill-current shrink-0" />
        <span className="sm:hidden">Vào ca</span>
        <span className="hidden sm:inline">Bắt đầu ca (Check-in)</span>
      </button>
    );
  }

  const elapsedMs = Math.max(0, nowTs - openLog.checkIn);

  return (
    <div className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 border border-emerald-200 pl-2 pr-1 py-1 shrink-0">
      <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
      <span className="font-mono text-xs font-bold text-emerald-800 tabular-nums">
        {formatShiftTimerClock(elapsedMs)}
      </span>
      <button
        type="button"
        disabled={busy}
        onClick={handleCheckOut}
        className="inline-flex items-center gap-1 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white px-2 py-1 text-[11px] font-semibold transition-colors"
        title="Kết thúc ca làm việc"
      >
        <Square className="w-3 h-3 fill-current shrink-0" />
        <span className="sm:hidden">Tan ca</span>
        <span className="hidden sm:inline">Kết thúc ca (Check-out)</span>
      </button>
    </div>
  );
}
