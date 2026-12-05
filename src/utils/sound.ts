/**
 * Bộ tạo âm thanh chuông nhẹ bằng Web Audio API (không cần file mp3 rời).
 * Hỗ trợ chuông có Order mới, chuông Bếp xong món, thành công và cảnh báo.
 */
let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) {
    audioCtx = new Ctor();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(freq: number, startOffset: number, duration: number, gainPeak = 0.08, type: OscillatorType = 'sine') {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export function playChime(kind: 'order' | 'success' | 'warning' | 'error' | 'info' = 'order'): void {
  try {
    if (kind === 'order') {
      // Hai nốt chuông quầy bar trong trẻo (E5 -> B5)
      playTone(659.25, 0, 0.22, 0.09, 'triangle');
      playTone(987.77, 0.14, 0.34, 0.08, 'sine');
    } else if (kind === 'success') {
      playTone(587.33, 0, 0.16, 0.06, 'sine');
      playTone(880.0, 0.11, 0.22, 0.06, 'sine');
    } else if (kind === 'warning') {
      playTone(440, 0, 0.16, 0.06, 'triangle');
      playTone(392, 0.14, 0.18, 0.06, 'triangle');
    } else if (kind === 'error') {
      playTone(293.66, 0, 0.24, 0.07, 'sawtooth');
    } else {
      playTone(740, 0, 0.18, 0.05, 'sine');
    }
  } catch {
    // Bỏ qua nếu trình duyệt chặn autoplay trước khi người dùng tương tác
  }
}
