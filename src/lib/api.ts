// In-memory auth tokens (never stored in localStorage/sessionStorage)
let customerToken: string | null = null;
let adminToken: string | null = null;

// Non-sensitive opaque guest cart session key
let guestCartSessionId: string | null = null;

function generateSessionId(): string {
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    const bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `mm_${hex}`;
  }
  return `mm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

export function getCartSessionId(): string {
  if (guestCartSessionId) return guestCartSessionId;
  try {
    const existing = window.sessionStorage.getItem('mm_cart_sid');
    if (existing && existing !== 'default-session' && /^[a-zA-Z0-9_-]{12,80}$/.test(existing)) {
      guestCartSessionId = existing;
      return existing;
    }
    const generated = generateSessionId();
    window.sessionStorage.setItem('mm_cart_sid', generated);
    guestCartSessionId = generated;
    return generated;
  } catch {
    guestCartSessionId = generateSessionId();
    return guestCartSessionId;
  }
}

export function setCustomerToken(token: string | null): void {
  customerToken = token;
}

export function getCustomerToken(): string | null {
  return customerToken;
}

export function setAdminToken(token: string | null): void {
  adminToken = token;
}

export function getAdminToken(): string | null {
  return adminToken;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { authMode?: 'customer' | 'admin' | 'none' } = {}
): Promise<T> {
  const { authMode = 'customer', headers: customHeaders, body, ...rest } = options;
  const headers = new Headers(customHeaders);
  headers.set('X-Cart-Session', getCartSessionId());

  if (!(body instanceof FormData) && body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (authMode === 'customer' && customerToken) {
    headers.set('Authorization', `Bearer ${customerToken}`);
  } else if (authMode === 'admin' && adminToken) {
    headers.set('Authorization', `Bearer ${adminToken}`);
  }

  const res = await fetch(path, { ...rest, headers, body });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    data = {};
  }

  if (!res.ok) {
    const msg =
      (typeof data.error === 'string' && data.error) ||
      (typeof data.message === 'string' && data.message) ||
      `Request failed (${res.status})`;
    const err = new Error(msg) as Error & { status?: number; payload?: unknown };
    err.status = res.status;
    err.payload = data;
    throw err;
  }

  return data as T;
}

export function formatPrice(value: number): string {
  const num = Number(value || 0);
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: Number.isInteger(num) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(num);
}
