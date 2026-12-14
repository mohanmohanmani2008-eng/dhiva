import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  PackageCheck,
  Search,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Zap,
} from 'lucide-react';
import type { CompatibilityBreakdown, MobileBrand, MobileModel } from '../types.ts';
import { apiFetch, formatPrice } from '../lib/api.ts';
import { ProductCard } from './ProductCard.tsx';
import { ProductVisual } from './ProductVisual.tsx';

interface CompatibilityFinderProps {
  selectedModelId: number | null;
  onSelectModelId: (modelId: number | null) => void;
  onSelectProduct: (productId: number) => void;
  onAddToCart: (productId: number) => void;
  onAddComboToCart: (bundleId: number) => void;
  onBuyNowCombo: (bundleId: number) => void;
}

export function CompatibilityFinder({
  selectedModelId,
  onSelectModelId,
  onSelectProduct,
  onAddToCart,
  onAddComboToCart,
  onBuyNowCombo,
}: CompatibilityFinderProps) {
  const [brands, setBrands] = useState<MobileBrand[]>([]);
  const [models, setModels] = useState<MobileModel[]>([]);
  const [selectedBrandId, setSelectedBrandId] = useState<number | null>(null);
  const [modelSearch, setModelSearch] = useState('');
  const [breakdown, setBreakdown] = useState<CompatibilityBreakdown | null>(null);
  const [loadingBreakdown, setLoadingBreakdown] = useState(false);

  useEffect(() => {
    apiFetch<{ brands: MobileBrand[] }>('/api/mobile-brands', { authMode: 'none' })
      .then((d) => setBrands(d.brands))
      .catch(() => {});
    apiFetch<{ models: MobileModel[] }>('/api/mobile-models', { authMode: 'none' })
      .then((d) => setModels(d.models))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!selectedModelId) {
      setBreakdown(null);
      return;
    }
    setLoadingBreakdown(true);
    apiFetch<CompatibilityBreakdown>(`/api/compatible-accessories/${selectedModelId}`, {
      authMode: 'none',
    })
      .then((d) => setBreakdown(d))
      .catch(() => setBreakdown(null))
      .finally(() => setLoadingBreakdown(false));
  }, [selectedModelId]);

  const filteredModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    return models.filter((m) => {
      if (selectedBrandId && m.mobile_brand_id !== selectedBrandId) return false;
      if (!q) return true;
      return (
        m.model_name.toLowerCase().includes(q) ||
        m.mobile_brand_name.toLowerCase().includes(q) ||
        m.model_code.toLowerCase().includes(q)
      );
    });
  }, [models, selectedBrandId, modelSearch]);

  // Detect if shopper typed only a brand name (e.g. "Samsung")
  const matchedBrandOnly = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    if (!q) return null;
    return brands.find((b) => b.name.toLowerCase() === q) || null;
  }, [brands, modelSearch]);

  return (
    <section className="space-y-8" id="compatibility-finder">
      {/* Search & Selector Header */}
      <div className="rounded-2xl border border-slate-200 bg-[#0B132B] p-6 text-white sm:p-8">
        <div className="grid gap-6 lg:grid-cols-12 lg:items-end">
          <div className="space-y-2 lg:col-span-6">
            <p className="text-xs font-semibold tracking-wider text-orange-400 uppercase">
              Verified Fit Engine
            </p>
            <h2 className="text-2xl font-bold tracking-tight text-balance sm:text-3xl">
              Find Accessories for Your Mobile
            </h2>
            <p className="max-w-xl text-sm leading-relaxed text-slate-300">
              Select your phone brand and exact model. MobileMart verifies dimensions, screen cutouts, USB-C wattage, and wireless charging protocols before showing any match.
            </p>
          </div>

          <div className="space-y-3 lg:col-span-6">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={modelSearch}
                onChange={(e) => {
                  setModelSearch(e.target.value);
                  setSelectedBrandId(null);
                }}
                placeholder="Search mobile brand or model (e.g. Samsung, Galaxy A15, iPhone 15 Pro Max)..."
                className="w-full rounded-xl border border-slate-700 bg-[#132043] py-3 pr-4 pl-10 text-sm text-white placeholder-slate-400 focus:border-orange-500 focus:outline-none"
              />
            </div>

            {/* Brand Quick Tabs */}
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setSelectedBrandId(null);
                  setModelSearch('');
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  selectedBrandId === null
                    ? 'bg-orange-600 text-white'
                    : 'bg-[#132043] text-slate-300 hover:text-white'
                }`}
              >
                All Brands
              </button>
              {brands.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => {
                    setSelectedBrandId(b.id);
                    setModelSearch('');
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    selectedBrandId === b.id
                      ? 'bg-orange-600 text-white'
                      : 'bg-[#132043] text-slate-300 hover:text-white'
                  }`}
                >
                  {b.name}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Prompt to choose exact model when brand-only entered or filtered */}
        {matchedBrandOnly && !selectedModelId && (
          <div className="mt-5 rounded-xl border border-orange-500/30 bg-[#132043] px-4 py-3 text-xs text-slate-200">
            Showing {matchedBrandOnly.name} models below — please select your exact {matchedBrandOnly.name} model to verify accessory fitment.
          </div>
        )}

        {/* Exact Mobile Models Picker Grid */}
        <div className="mt-6 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {filteredModels.map((m) => {
            const active = selectedModelId === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onSelectModelId(m.id)}
                className={`flex items-center justify-between rounded-xl border px-4 py-3 text-left transition-all ${
                  active
                    ? 'border-orange-500 bg-orange-600/15 text-white'
                    : 'border-slate-700/80 bg-[#132043]/70 text-slate-200 hover:border-slate-500'
                }`}
              >
                <div className="min-w-0 pr-2">
                  <div className="truncate text-sm font-semibold">{m.model_name}</div>
                  <div className="mt-0.5 flex items-center gap-2 font-mono text-[11px] text-slate-400">
                    <span>{m.model_code}</span>
                    <span aria-hidden="true">·</span>
                    <span>{m.connector_type} {m.max_charging_watts}W</span>
                  </div>
                </div>
                <Smartphone
                  className={`h-4 w-4 shrink-0 ${active ? 'text-orange-400' : 'text-slate-400'}`}
                />
              </button>
            );
          })}
          {filteredModels.length === 0 && (
            <div className="col-span-full rounded-xl border border-slate-700 bg-[#132043] p-4 text-center text-xs text-slate-300">
              No mobile models matched "{modelSearch}". Try Samsung Galaxy A15, iPhone 15 Pro Max, Redmi Note 13, Vivo V30, Oppo A78, or Realme 12 Pro.
            </div>
          )}
        </div>
      </div>

      {/* Selected Model Breakdown */}
      {loadingBreakdown && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-10 text-center text-sm text-slate-500">
          Loading verified accessories and combos...
        </div>
      )}

      {!loadingBreakdown && breakdown && (
        <div className="space-y-10">
          {/* Device Spec Telemetry Strip */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-5">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <div className="text-xs font-semibold text-blue-700">
                  Admin-Verified Compatibility Profile
                </div>
                <h3 className="text-xl font-bold text-slate-900">
                  {breakdown.mobileModel.modelName}{' '}
                  <span className="font-mono text-sm font-normal text-slate-500">
                    ({breakdown.mobileModel.modelCode})
                  </span>
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
                <span>
                  <strong className="text-slate-900">{breakdown.originalAccessories.length}</strong> Original
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  <strong className="text-slate-900">{breakdown.thirdPartyAccessories.length}</strong> Compatible Third-Party
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  <strong className="text-slate-900">{breakdown.combos.length}</strong> Combos
                </span>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-4 text-xs sm:grid-cols-5">
              <div>
                <div className="text-slate-500">Dimensions</div>
                <div className="mt-0.5 font-mono font-medium text-slate-900">
                  {breakdown.mobileModel.dimensionsMm}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Screen Size</div>
                <div className="mt-0.5 font-mono font-medium text-slate-900">
                  {breakdown.mobileModel.screenSizeIn}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Connector</div>
                <div className="mt-0.5 font-mono font-medium text-slate-900">
                  {breakdown.mobileModel.connectorType}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Max Fast Charge</div>
                <div className="mt-0.5 font-mono font-medium text-slate-900">
                  {breakdown.mobileModel.maxChargingWatts}W
                </div>
              </div>
              <div>
                <div className="text-slate-500">Wireless / Audio</div>
                <div className="mt-0.5 font-medium text-slate-900">
                  {breakdown.mobileModel.wirelessCharging} ·{' '}
                  {breakdown.mobileModel.audioJack ? '3.5mm + BT' : 'Bluetooth Only'}
                </div>
              </div>
            </div>
          </div>

          {/* 1. Original Brand Accessories */}
          <div className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-2 border-b border-slate-200 pb-3">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold text-blue-700">
                  <ShieldCheck className="h-4 w-4" />
                  Authentic OEM Hardware
                </div>
                <h3 className="text-xl font-bold text-slate-900">Original Brand Accessories</h3>
              </div>
              <p className="text-xs text-slate-500">
                Manufacturer-branded accessories verified for {breakdown.mobileModel.modelName}
              </p>
            </div>

            {breakdown.originalAccessories.length > 0 ? (
              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {breakdown.originalAccessories.map((p) => (
                  <ProductCard
                    key={p.id}
                    product={p}
                    onSelect={onSelectProduct}
                    onAddToCart={onAddToCart}
                    verificationSource={p.verificationSource}
                  />
                ))}
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-sm text-slate-600">
                No manufacturer-branded original accessories are currently verified in stock for {breakdown.mobileModel.modelName}. See verified third-party accessories below.
              </div>
            )}
          </div>

          {/* 2. Third-Party Compatible Accessories */}
          <div className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-2 border-b border-slate-200 pb-3">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  Admin-Verified Fit &amp; Spec Match
                </div>
                <h3 className="text-xl font-bold text-slate-900">Compatible Accessories</h3>
              </div>
              <p className="text-xs text-slate-500">
                Third-party cases, tempered glass, chargers, cables, and audio verified for {breakdown.mobileModel.modelName}
              </p>
            </div>

            {breakdown.thirdPartyAccessories.length > 0 ? (
              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {breakdown.thirdPartyAccessories.map((p) => (
                  <ProductCard
                    key={p.id}
                    product={p}
                    onSelect={onSelectProduct}
                    onAddToCart={onAddToCart}
                    verificationSource={p.verificationSource}
                  />
                ))}
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-sm text-slate-600">
                Compatibility Not Verified. No third-party accessories have been approved for this model yet.
              </div>
            )}
          </div>

          {/* 3. MobileMart Exclusive Combos */}
          <div className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-2 border-b border-slate-200 pb-3">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold text-orange-600">
                  <PackageCheck className="h-4 w-4" />
                  Dynamic Pricing · Admin-Approved Bundles
                </div>
                <h3 className="text-xl font-bold text-slate-900">
                  MobileMart Exclusive Combos for {breakdown.mobileModel.modelName}
                </h3>
              </div>
              <p className="text-xs text-slate-500">
                Calculated live from individual product prices and configured combo discounts
              </p>
            </div>

            {breakdown.combos.length > 0 ? (
              <div className="grid gap-6 lg:grid-cols-2">
                {breakdown.combos.map((combo) => (
                  <div
                    key={combo.id}
                    className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-xs"
                  >
                    <div className="space-y-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h4 className="text-lg font-bold text-slate-900">{combo.name}</h4>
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
                              <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-white">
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
                          {combo.discountAmount > 0
                            ? `You save ${formatPrice(combo.discountAmount)} · `
                            : ''}
                          {combo.availableStock > 0
                            ? `${combo.availableStock} combo sets available`
                            : 'Currently out of stock'}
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
            ) : (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-sm text-slate-600">
                No active combos configured for this model yet.
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
