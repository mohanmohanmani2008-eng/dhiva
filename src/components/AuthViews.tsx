import { useEffect, useState } from 'react';
import { LogOut, Package, Search, UserCheck } from 'lucide-react';
import type { CustomerUser, OrderRecord } from '../types.ts';
import { apiFetch, formatPrice, setCustomerToken } from '../lib/api.ts';

interface AuthViewProps {
  mode: 'login' | 'register';
  onSwitchMode: (mode: 'login' | 'register') => void;
  onAuthSuccess: (user: CustomerUser, token: string) => void;
}

export function CustomerAuthView({ mode, onSwitchMode, onAuthSuccess }: AuthViewProps) {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [defaultAddress, setDefaultAddress] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (mode === 'register') {
        const res = await apiFetch<{ token: string; user: CustomerUser }>('/api/register', {
          method: 'POST',
          authMode: 'none',
          body: JSON.stringify({ fullName, email, phone, password, defaultAddress }),
        });
        setCustomerToken(res.token);
        onAuthSuccess(res.user, res.token);
      } else {
        const res = await apiFetch<{ token: string; user: CustomerUser }>('/api/login', {
          method: 'POST',
          authMode: 'none',
          body: JSON.stringify({ email, password }),
        });
        setCustomerToken(res.token);
        onAuthSuccess(res.user, res.token);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-md px-4 py-14">
      <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-xs">
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-slate-900">
            {mode === 'login' ? 'Sign In to MobileMart' : 'Create Customer Account'}
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            {mode === 'login'
              ? 'Access your saved delivery details, cart, and order tracking.'
              : 'Passwords are encrypted with scrypt hashing. Never stored in plain text.'}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'register' && (
            <>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Full Name</label>
                <input
                  required
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Phone</label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
            </>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Email Address</label>
            <input
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Password</label>
            <input
              required
              minLength={mode === 'register' ? 8 : 6}
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-blue-600 focus:outline-none"
            />
            {mode === 'register' && (
              <p className="mt-1 text-[11px] text-slate-500">
                Use at least 8 characters including letters and numbers.
              </p>
            )}
          </div>

          {mode === 'register' && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Default Delivery Address
              </label>
              <textarea
                rows={2}
                value={defaultAddress}
                onChange={(e) => setDefaultAddress(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-[#0B132B] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-orange-600 disabled:opacity-60"
          >
            {loading ? 'Please wait...' : mode === 'login' ? 'Sign In' : 'Create Account'}
          </button>
        </form>

        <div className="mt-5 border-t border-slate-200 pt-4 text-center text-xs text-slate-600">
          {mode === 'login' ? (
            <>
              New to MobileMart?{' '}
              <button
                type="button"
                onClick={() => onSwitchMode('register')}
                className="font-semibold text-orange-600 hover:underline"
              >
                Register an account
              </button>
            </>
          ) : (
            <>
              Already registered?{' '}
              <button
                type="button"
                onClick={() => onSwitchMode('login')}
                className="font-semibold text-orange-600 hover:underline"
              >
                Sign in here
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

interface OrdersAndProfileViewProps {
  user: CustomerUser | null;
  recentGuestOrder: OrderRecord | null;
  onUserUpdated: (user: CustomerUser) => void;
  onLogout: () => void;
  onGoLogin: () => void;
}

export function OrdersAndProfileView({
  user,
  recentGuestOrder,
  onUserUpdated,
  onLogout,
  onGoLogin,
}: OrdersAndProfileViewProps) {
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [trackCode, setTrackCode] = useState('');
  const [trackedOrder, setTrackedOrder] = useState<OrderRecord | null>(recentGuestOrder);
  const [trackError, setTrackError] = useState<string | null>(null);

  const [fullName, setFullName] = useState(user?.fullName || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [defaultAddress, setDefaultAddress] = useState(user?.defaultAddress || '');
  const [profileSaved, setProfileSaved] = useState(false);

  useEffect(() => {
    if (!user) return;
    setFullName(user.fullName);
    setPhone(user.phone);
    setDefaultAddress(user.defaultAddress);
    apiFetch<{ orders: OrderRecord[] }>('/api/orders')
      .then((d) => setOrders(d.orders || []))
      .catch(() => {});
  }, [user]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    await apiFetch('/api/me', {
      method: 'PUT',
      body: JSON.stringify({ fullName, phone, defaultAddress }),
    });
    onUserUpdated({ ...user, fullName, phone, defaultAddress });
    setProfileSaved(true);
    setTimeout(() => setProfileSaved(false), 3000);
  };

  const handleTrackOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setTrackError(null);
    try {
      const d = await apiFetch<{ order: OrderRecord }>(
        `/api/orders/track/${encodeURIComponent(trackCode.trim())}`,
        { authMode: 'none' }
      );
      setTrackedOrder(d.order);
    } catch (err) {
      setTrackedOrder(null);
      setTrackError(err instanceof Error ? err.message : 'Order not found.');
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-10 px-4 py-10 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Orders &amp; Account</h1>
          <p className="text-xs text-slate-500">
            Track order status or manage your customer profile.
          </p>
        </div>
        {user ? (
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        ) : (
          <button
            type="button"
            onClick={onGoLogin}
            className="rounded-lg bg-[#0B132B] px-4 py-2 text-xs font-semibold text-white hover:bg-orange-600"
          >
            Sign In / Register
          </button>
        )}
      </div>

      {/* Track Order by Order Number */}
      <div className="rounded-2xl border border-slate-200 bg-slate-50 p-6">
        <h2 className="text-sm font-bold text-slate-900">Track an Order Number</h2>
        <form onSubmit={handleTrackOrder} className="mt-3 flex flex-wrap gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={trackCode}
              onChange={(e) => setTrackCode(e.target.value)}
              placeholder="e.g. MM-123456-AB12"
              className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pr-3 pl-9 font-mono text-xs focus:border-blue-600 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="rounded-lg bg-[#0B132B] px-4 py-2.5 text-xs font-semibold text-white hover:bg-orange-600"
          >
            Lookup Status
          </button>
        </form>
        {trackError && <p className="mt-2 text-xs text-red-600">{trackError}</p>}
        {trackedOrder && (
          <div className="mt-4 rounded-xl border border-slate-200 bg-white p-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono font-bold text-slate-900">
                {trackedOrder.order_number}
              </span>
              <span className="font-semibold text-blue-700">Status: {trackedOrder.status}</span>
            </div>
            <div className="mt-2 text-slate-600">
              {trackedOrder.customer_name} · {trackedOrder.delivery_address} ·{' '}
              <strong className="font-mono text-slate-900">
                {formatPrice(trackedOrder.total_amount)}
              </strong>
            </div>
          </div>
        )}
      </div>

      {user && (
        <div className="grid gap-8 lg:grid-cols-12">
          {/* Customer Profile */}
          <form
            onSubmit={handleSaveProfile}
            className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 lg:col-span-4"
          >
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <UserCheck className="h-4 w-4 text-blue-700" />
              Customer Profile
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Email</label>
              <input
                disabled
                value={user.email}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Full Name</label>
              <input
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Phone</label>
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Default Address
              </label>
              <textarea
                rows={3}
                value={defaultAddress}
                onChange={(e) => setDefaultAddress(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <button
              type="submit"
              className="w-full rounded-lg bg-[#0B132B] px-4 py-2.5 text-xs font-semibold text-white hover:bg-orange-600"
            >
              Save Profile
            </button>
            {profileSaved && (
              <p className="text-xs font-medium text-emerald-700">Profile updated.</p>
            )}
          </form>

          {/* Order History */}
          <div className="space-y-4 lg:col-span-8">
            <h2 className="text-base font-bold text-slate-900">Order History ({orders.length})</h2>
            {orders.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-8 text-center text-xs text-slate-500">
                <Package className="mx-auto mb-2 h-8 w-8 text-slate-400" />
                No orders placed under this account yet.
              </div>
            ) : (
              orders.map((ord) => (
                <div
                  key={ord.id}
                  className="rounded-2xl border border-slate-200 bg-white p-5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <div>
                      <span className="font-mono text-sm font-bold text-slate-900">
                        {ord.order_number}
                      </span>
                      <span className="ml-3 text-slate-500">
                        {new Date(ord.created_at).toLocaleDateString()}
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-semibold text-blue-700">Status: {ord.status}</span>
                      <span className="font-mono text-sm font-bold text-[#0B132B] tabular-nums">
                        {formatPrice(ord.total_amount)}
                      </span>
                    </div>
                  </div>
                  <div className="mt-3 space-y-1">
                    {(ord.items || []).map((it) => (
                      <div key={it.id} className="flex justify-between text-slate-600">
                        <span>
                          {it.item_name} × {it.quantity}
                        </span>
                        <span className="font-mono tabular-nums">{formatPrice(it.line_total)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
