import { ArrowRight, Minus, Plus, ShoppingBag, Trash2, X } from 'lucide-react';
import type { CartState } from '../types.ts';
import { formatPrice } from '../lib/api.ts';
import { ProductVisual } from './ProductVisual.tsx';

interface CartDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  cart: CartState;
  onUpdateQty: (cartItemId: number, quantity: number) => void;
  onRemoveItem: (cartItemId: number) => void;
  onCheckout: () => void;
}

export function CartDrawer({
  isOpen,
  onClose,
  cart,
  onUpdateQty,
  onRemoveItem,
  onCheckout,
}: CartDrawerProps) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#070D1D]/60 backdrop-blur-xs">
      <div
        className="flex h-full w-full max-w-md flex-col bg-white shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-label="Shopping Cart"
      >
        <div className="flex items-center justify-between border-b border-slate-200 bg-[#0B132B] px-6 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <ShoppingBag className="h-5 w-5 text-orange-400" />
            <h2 className="text-base font-semibold">
              Shopping Cart ({cart.itemCount})
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white"
            aria-label="Close cart"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {cart.items.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center py-12 text-center">
              <ShoppingBag className="mb-3 h-10 w-10 text-slate-300" />
              <p className="text-sm font-semibold text-slate-800">Your cart is empty</p>
              <p className="mt-1 max-w-xs text-xs text-slate-500">
                Browse verified mobile accessories, scan a product barcode, or add an exclusive combo.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {cart.items.map((item) => (
                <div
                  key={item.cartItemId}
                  className="flex gap-3.5 rounded-xl border border-slate-200 bg-white p-3.5"
                >
                  <div className="h-20 w-20 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
                    <ProductVisual
                      src={item.image}
                      alt={item.name}
                      className="h-full w-full"
                    />
                  </div>

                  <div className="flex min-w-0 flex-1 flex-col justify-between">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-sm font-semibold leading-snug text-slate-900">
                          {item.name}
                        </h3>
                        <button
                          type="button"
                          onClick={() => onRemoveItem(item.cartItemId)}
                          className="text-slate-400 hover:text-red-600"
                          aria-label={`Remove ${item.name}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                      <p className="mt-0.5 truncate text-xs text-slate-500">{item.subtitle}</p>
                      {item.bundleItems && item.bundleItems.length > 0 && (
                        <ul className="mt-1.5 space-y-0.5 text-[11px] text-slate-600">
                          {item.bundleItems.map((bi, idx) => (
                            <li key={idx} className="truncate">
                              · {bi.name}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <div className="mt-3 flex items-center justify-between">
                      <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50">
                        <button
                          type="button"
                          onClick={() => onUpdateQty(item.cartItemId, item.quantity - 1)}
                          className="flex h-7 w-7 items-center justify-center text-slate-700 hover:bg-slate-200"
                          aria-label="Decrease quantity"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="w-7 text-center font-mono text-xs font-semibold tabular-nums">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          disabled={item.quantity >= item.maxStock}
                          onClick={() => onUpdateQty(item.cartItemId, item.quantity + 1)}
                          className="flex h-7 w-7 items-center justify-center text-slate-700 hover:bg-slate-200 disabled:text-slate-300"
                          aria-label="Increase quantity"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <div className="text-right">
                        <div className="font-mono text-sm font-bold text-[#0B132B] tabular-nums">
                          {formatPrice(item.lineTotal)}
                        </div>
                        {item.regularPrice > item.unitPrice && (
                          <div className="font-mono text-[11px] text-slate-400 line-through tabular-nums">
                            {formatPrice(item.regularPrice * item.quantity)}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {cart.items.length > 0 && (
          <div className="space-y-3 border-t border-slate-200 bg-slate-50 p-5">
            <div className="space-y-1.5 text-sm">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal</span>
                <span className="font-mono font-medium text-slate-900 tabular-nums">
                  {formatPrice(cart.subtotal)}
                </span>
              </div>
              {cart.savings > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Combo Savings</span>
                  <span className="font-mono font-semibold tabular-nums">
                    -{formatPrice(cart.savings)}
                  </span>
                </div>
              )}
              <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-bold text-[#0B132B]">
                <span>Grand Total</span>
                <span className="font-mono tabular-nums">{formatPrice(cart.grandTotal)}</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                onClose();
                onCheckout();
              }}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-orange-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-orange-700"
            >
              Proceed to Checkout
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
