import { isFirebaseConfigured } from '../config/firebaseConfig';
import type { DopiBackend } from './backendTypes';
import { firebaseBackend } from './firebaseBackend';
import { localRealtimeBackend } from './localRealtimeBackend';

function isLocalPreviewRequested(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  if (host !== 'localhost' && host !== '127.0.0.1') return false;
  return new URLSearchParams(window.location.search).get('preview') === 'local';
}

export const dopiBackend: DopiBackend =
  isFirebaseConfigured() && !isLocalPreviewRequested()
    ? firebaseBackend
    : localRealtimeBackend;
