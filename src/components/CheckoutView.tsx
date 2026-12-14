import { useEffect, useState } from 'react';
import { CheckCircle2, CreditCard, Lock, ShieldCheck, Truck } from 'lucide-react';
import type { CartState, CustomerUser, OrderRecord } from '../types.ts';
import { apiFetch, formatPrice } from '../lib/api.ts';

function createIdempotencyKey(): string {
  if (typeof window !== 'undefined' && window.crypto?.randomUUID) {
    return window.crypto.randomUUID();
  }
  return `ord-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

interface CheckoutViewProps {
  cart: CartState;
  user: CustomerUser | null;
  onOrderComplete: (order: OrderRecord) => void;
  onBackToShop: () => void;
}

export function CheckoutView({
  cart,
  user,
  onOrderComplete,
  onBackToShop,
}: CheckoutViewProps) {
  const [customerName, setCustomerName] = useState(user?.fullName || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [deliveryAddress, setDeliveryAddress] = useState(user?.defaultAddress || '');
  const [paymentMethod, setPaymentMethod] = useState<'Demo Card' | 'Demo UPI' | 'Cash on Delivery'>(
    'Demo Card'
  );
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => createIdempotencyKey());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmedOrder, setConfirmedOrder] = useState<OrderRecord | null>(null);

  const cartFingerprint = `${cart.itemCount}:${cart.grandTotal}`;
  useEffect(() => {
    setIdempotencyKey(createIdempotencyKey());
  }, [cartFingerprint]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ order: OrderRecord; items: OrderRecord['items'] }>(
        '/api/checkout',
        {
          method: 'POST',
          body: JSON.stringify({
            customerName,
            phone,
            deliveryAddress,
            paymentMethod,
            idempotencyKey,
          }),
        }
      );
      const fullOrder = { ...res.order, items: res.items };
      setConfirmedOrder(fullOrder);
      setIdempotencyKey(createIdempotencyKey());
      onOrderComplete(fullOrder);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Checkout failed.');
    } finally {
      setSubmitting(false);
    }
  };

  if (confirmedOrder) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-xs">
          <div className="flex items-center gap-3 text-emerald-700">
            <CheckCircle2 className="h-7 w-7" />
            <div>
              <p className="text-xs font-semibold uppercase">Order Confirmed</p>
              <h1 className="text-2xl font-bold text-slate-900">
                Order {confirmedOrder.order_number} Confirmed — Preparing Shipment
              </h1>
            </div>
          </div>

          <div className="mt-6 grid gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs sm:grid-cols-3">
            <div>
              <div className="text-slate-500">Customer</div>
              <div className="mt-0.5 font-semibold text-slate-900">
                {confirmedOrder.customer_name}
              </div>
              <div className="text-slate-600">{confirmedOrder.phone}</div>
            </div>
            <div>
              <div className="text-slate-500">Delivery Address</div>
              <div className="mt-0.5 font-medium text-slate-900">
                {confirmedOrder.delivery_address}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Payment &amp; Status</div>
              <div className="mt-0.5 font-semibold text-slate-900">
                {confirmedOrder.payment_method} ({confirmedOrder.payment_status})
              </div>
              <div className="font-medium text-blue-700">Status: {confirmedOrder.status}</div>
            </div>
          </div>

          <div className="mt-6 divide-y divide-slate-100 rounded-xl border border-slate-200">
            {(confirmedOrder.items || []).map((item) => (
              <div key={item.id} className="flex items-center justify-between px-4 py-3 text-sm">
                <div>
                  <div className="font-semibold text-slate-900">{item.item_name}</div>
                  <div className="text-xs text-slate-500">
                    Qty {item.quantity} × {formatPrice(item.unit_price)}
                  </div>
                </div>
                <span className="font-mono font-semibold text-[#0B132B] tabular-nums">
                  {formatPrice(item.line_total)}
                </span>
              </div>
            ))}
            <div className="flex items-center justify-between bg-slate-50 px-4 py-3.5 text-base font-bold text-[#0B132B]">
              <span>Total Paid</span>
              <span className="font-mono tabular-nums">
                {formatPrice(confirmedOrder.total_amount)}
              </span>
            </div>
          </div>

          <div className="mt-6 flex justify-end">
            <button
              type="button"
              onClick={onBackToShop}
              className="rounded-xl bg-[#0B132B] px-5 py-2.5 text-sm font-semibold text-white hover:bg-orange-600"
            >
              Continue Shopping
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">Checkout</h1>
        <p className="mt-1 text-sm text-slate-500">
          Complete your delivery details and select a demo payment option.
        </p>
      </div>

      {cart.items.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-10 text-center">
          <p className="text-sm text-slate-600">Your cart is empty.</p>
          <button
            type="button"
            onClick={onBackToShop}
            className="mt-4 rounded-lg bg-[#0B132B] px-4 py-2 text-xs font-semibold text-white"
          >
            Browse Products
          </button>
        </div>
      ) : (
        <div className="grid gap-8 lg:grid-cols-12">
          <form onSubmit={handleSubmit} className="space-y-6 lg:col-span-7">
            <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6">
              <h2 className="text-base font-bold text-slate-900">1. Delivery Details</h2>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Customer Full Name
                  </label>
                  <input
                    required
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Alex Morgan"
                    className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Phone Number
                  </label>
                  <input
                    required
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                    className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Full Delivery Address
                </label>
                <textarea
                  required
                  rows={3}
                  value={deliveryAddress}
                  onChange={(e) => setDeliveryAddress(e.target.value)}
                  placeholder="House/Flat no., street, city, state, PIN code"
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900">2. Payment Method (Demo)</h2>
                <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                  <Lock className="h-3.5 w-3.5" />
                  Simulated Checkout
                </span>
              </div>

              <div className="rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs text-blue-900">
                Demo Payment Interface: No real card charge or external payment gateway credentials are used.
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                {(['Demo Card', 'Demo UPI', 'Cash on Delivery'] as const).map((method) => (
                  <button
                    key={method}
                    type="button"
                    onClick={() => setPaymentMethod(method)}
                    className={`flex flex-col items-start gap-1 rounded-xl border p-3.5 text-left transition-colors ${
                      paymentMethod === method
                        ? 'border-orange-600 bg-orange-50/50 text-slate-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                    }`}
                  >
                    {method === 'Cash on Delivery' ? (
                      <Truck className="h-4 w-4 text-orange-600" />
                    ) : (
                      <CreditCard className="h-4 w-4 text-blue-600" />
                    )}
                    <span className="text-xs font-semibold">{method}</span>
                  </button>
                ))}
              </div>
            </div>

            {error && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-orange-600 px-6 py-3.5 text-sm font-semibold text-white transition-colors hover:bg-orange-700 disabled:opacity-60"
            >
              <ShieldCheck className="h-4 w-4" />
              {submitting
                ? 'Confirming Order...'
                : `Place Order · ${formatPrice(cart.grandTotal)}`}
            </button>
          </form>

          {/* Order Summary */}
          <div className="lg:col-span-5">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-6">
              <h2 className="text-base font-bold text-slate-900">
                Order Summary ({cart.itemCount} items)
              </h2>

              <div className="mt-4 divide-y divide-slate-200">
                {cart.items.map((item) => (
                  <div key={item.cartItemId} className="flex items-start justify-between gap-3 py-3 text-sm">
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900">{item.name}</div>
                      <div className="text-xs text-slate-500">
                        Qty {item.quantity} · {formatPrice(item.unitPrice)} each
                      </div>
                    </div>
                    <span className="shrink-0 font-mono font-semibold text-[#0B132B] tabular-nums">
                      {formatPrice(item.lineTotal)}
                    </span>
                  </div>
                ))}
              </div>

              <div className="mt-4 space-y-2 border-t border-slate-200 pt-4 text-sm">
                <div className="flex justify-between text-slate-600">
                  <span>Subtotal</span>
                  <span className="font-mono tabular-nums">{formatPrice(cart.subtotal)}</span>
                </div>
                {cart.savings > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Combo Discount</span>
                    <span className="font-mono font-semibold tabular-nums">
                      -{formatPrice(cart.savings)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between text-slate-600">
                  <span>Shipping</span>
                  <span className="font-medium text-emerald-700">Free Verified Dispatch</span>
                </div>
                <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-bold text-[#0B132B]">
                  <span>Grand Total</span>
                  <span className="font-mono tabular-nums">{formatPrice(cart.grandTotal)}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
