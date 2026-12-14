import { useEffect, useMemo, useState } from 'react';
import { PackageCheck, ShoppingBag, Zap } from 'lucide-react';
import type { ComboBundle, MobileModel } from '../types.ts';
import { apiFetch, formatPrice } from '../lib/api.ts';
import { ProductVisual } from './ProductVisual.tsx';

interface CombosViewProps {
  onSelectProduct: (productId: number) => void;
  onAddComboToCart: (bundleId: number) => void;
  onBuyNowCombo: (bundleId: number) => void;
}

export function CombosView({
  onSelectProduct,
  onAddComboToCart,
  onBuyNowCombo,
}: CombosViewProps) {
  const [combos, setCombos] = useState<ComboBundle[]>([]);
  const [models, setModels] = useState<MobileModel[]>([]);
  const [selectedModelId, setSelectedModelId] = useState<string>('');
  const [sizeFilter, setSizeFilter] = useState<'all' | '3' | '4'>('all');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    Promise.all([
      apiFetch<{ combos: ComboBundle[] }>('/api/combos', { authMode: 'none' }),
      apiFetch<{ models: MobileModel[] }>('/api/mobile-models', { authMode: 'none' }),
    ])
      .then(([cRes, mRes]) => {
        setCombos(cRes.combos || []);
        setModels(mRes.models || []);
      })
      .finally(() => setLoading(false));
  }, []);

  const filteredCombos = useMemo(() => {
    return combos.filter((c) => {
      if (selectedModelId && c.mobileModelId !== Number(selectedModelId)) return false;
      if (sizeFilter === '3' && c.items.length !== 3) return false;
      if (sizeFilter === '4' && c.items.length !== 4) return false;
      return true;
    });
  }, [combos, selectedModelId, sizeFilter]);

  return (
    <div className="mx-auto max-w-7xl space-y-8 px-4 py-10 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <div className="flex items-center gap-1.5 text-xs font-semibold text-orange-600 uppercase">
            <PackageCheck className="h-4 w-4" />
            MobileMart Exclusive Combos
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            3 &amp; 4 Product Verified Accessory Combos
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Buy 3 or 4 matched accessories together for your smartphone and unlock instant bundle discounts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={selectedModelId}
            onChange={(e) => setSelectedModelId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
          >
            <option value="">All Phone Models</option>
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.model_name}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            {(
              [
                ['all', 'All Combos'],
                ['3', '3-Product Packs'],
                ['4', '4-Product Packs'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setSizeFilter(k)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  sizeFilter === k
                    ? 'bg-white text-[#0B132B] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {loading ? (
        <div className="py-16 text-center text-sm text-slate-500">Loading combo bundles...</div>
      ) : filteredCombos.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-12 text-center text-sm text-slate-500">
          No combos matched the selected filter.
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          {filteredCombos.map((combo) => (
            <div
              key={combo.id}
              className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-xs"
            >
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-blue-700">
                      {combo.modelName} · {combo.items.length} Products Included
                    </div>
                    <h2 className="text-lg font-bold text-slate-900">{combo.name}</h2>
                    <p className="mt-1 text-xs text-slate-600">{combo.description}</p>
                  </div>
                  {combo.discountPercent > 0 && (
                    <span className="shrink-0 font-mono text-xs font-bold text-orange-600">
                      Save {combo.discountPercent}%
                    </span>
                  )}
                </div>

                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50/70">
                  {combo.items.map((item) => (
                    <div
                      key={item.productId}
                      className="flex items-center justify-between gap-3 p-3"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="h-11 w-11 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-white">
                          <ProductVisual
                            src={item.image}
                            alt={item.name}
                            categorySlug={item.categorySlug}
                            brandName={item.brandName}
                            modelNumber={item.modelNumber}
                            className="h-full w-full"
                          />
                        </div>
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => onSelectProduct(item.productId)}
                            className="block truncate text-left text-xs font-semibold text-slate-900 hover:text-orange-600"
                          >
                            {item.name}
                          </button>
                          <div className="text-[11px] text-slate-500">
                            {item.brandName} · {item.modelNumber}
                          </div>
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-xs font-semibold text-slate-700 tabular-nums">
                        {formatPrice(item.price)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 pt-4">
                <div>
                  <div className="flex items-baseline gap-2.5">
                    <span className="font-mono text-xl font-bold text-[#0B132B] tabular-nums">
                      {formatPrice(combo.finalPrice)}
                    </span>
                    {combo.discountAmount > 0 && (
                      <span className="font-mono text-xs text-slate-400 line-through tabular-nums">
                        {formatPrice(combo.regularTotal)}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Save {formatPrice(combo.discountAmount)} · {combo.availableStock} sets ready
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={combo.availableStock <= 0}
                    onClick={() => onAddComboToCart(combo.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B132B] px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400"
                  >
                    <ShoppingBag className="h-3.5 w-3.5" />
                    Add Combo
                  </button>
                  <button
                    type="button"
                    disabled={combo.availableStock <= 0}
                    onClick={() => onBuyNowCombo(combo.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-orange-700 disabled:bg-slate-200 disabled:text-slate-400"
                  >
                    <Zap className="h-3.5 w-3.5" />
                    Buy Now
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
