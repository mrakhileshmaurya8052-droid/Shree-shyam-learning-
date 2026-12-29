// Generates a stable per-browser device binding identifier.
// Note: Used only as a secondary binding factor alongside server-verified mobile OTP
// and HMAC-signed Bearer session tokens (never as standalone authentication).

const DEVICE_STORAGE_KEY = 'ksl_device_binding_id_v1';

function createRandomDeviceKey(): string {
  const bytes = new Uint8Array(24);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function getDeviceKey(): string {
  try {
    const existing = window.localStorage.getItem(DEVICE_STORAGE_KEY);
    if (existing && existing.length >= 16) return existing;
    const fresh = createRandomDeviceKey();
    window.localStorage.setItem(DEVICE_STORAGE_KEY, fresh);
    return fresh;
  } catch {
    return createRandomDeviceKey();
  }
}

export function getDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Web Browser';
  const ua = navigator.userAgent || '';
  if (/Android/i.test(ua)) return 'Android Mobile';
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Windows/i.test(ua)) return 'Windows Desktop';
  if (/Macintosh/i.test(ua)) return 'Mac Desktop';
  if (/Linux/i.test(ua)) return 'Linux Browser';
  return 'Web Browser';
}

export function getVisitorId(): string {
  const key = 'ksl_visitor_sse_id';
  try {
    const existing = window.sessionStorage.getItem(key);
    if (existing) return existing;
    const fresh = createRandomDeviceKey().slice(0, 20);
    window.sessionStorage.setItem(key, fresh);
    return fresh;
  } catch {
    return createRandomDeviceKey().slice(0, 20);
  }
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });
}
