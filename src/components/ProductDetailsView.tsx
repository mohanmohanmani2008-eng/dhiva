import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Minus,
  PackageCheck,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Star,
  Zap,
} from 'lucide-react';
import type { ComboBundle, CompatibilityBreakdown, CompatibleModelRef, Product } from '../types.ts';
import { apiFetch, formatPrice } from '../lib/api.ts';
import { ProductVisual } from './ProductVisual.tsx';
import { BarcodeGraphic } from './BarcodeGraphic.tsx';
import { ProductCard } from './ProductCard.tsx';

interface ProductDetailsViewProps {
  productId: number;
  onBack: () => void;
  onSelectProduct: (productId: number) => void;
  onSelectModel: (modelId: number) => void;
  onAddToCart: (productId: number, quantity: number) => void;
  onBuyNow: (productId: number, quantity: number) => void;
  onAddComboToCart: (bundleId: number) => void;
  onBuyNowCombo: (bundleId: number) => void;
  onAddBatchToCart: (productIds: number[]) => void;
  onBuyNowBatch: (productIds: number[]) => void;
}

export function ProductDetailsView({
  productId,
  onBack,
  onSelectProduct,
  onSelectModel,
  onAddToCart,
  onBuyNow,
  onAddComboToCart,
  onBuyNowCombo,
  onAddBatchToCart,
  onBuyNowBatch,
}: ProductDetailsViewProps) {
  const [product, setProduct] = useState<Product | null>(null);
  const [compatibleModels, setCompatibleModels] = useState<CompatibleModelRef[]>([]);
  const [compatibility, setCompatibility] = useState<CompatibilityBreakdown | null>(null);
  const [relatedCombos, setRelatedCombos] = useState<ComboBundle[]>([]);
  const [relatedAccessories, setRelatedAccessories] = useState<Product[]>([]);
  const [selectedRelatedIds, setSelectedRelatedIds] = useState<number[]>([]);
  const [qty, setQty] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    setError(null);
    setQty(1);
    apiFetch<{
      product: Product;
      compatibleModels: CompatibleModelRef[];
      compatibility: CompatibilityBreakdown | null;
      relatedCombos?: ComboBundle[];
      relatedAccessories?: Product[];
    }>(`/api/products/${productId}`, { authMode: 'none' })
      .then((d) => {
        setProduct(d.product);
        setCompatibleModels(d.compatibleModels || []);
        setCompatibility(d.compatibility || null);
        setRelatedCombos(d.relatedCombos || []);
        const rel = d.relatedAccessories || [];
        setRelatedAccessories(rel);
        // Pre-select first 2 or 3 related products alongside current product (3 or 4 items total)
        setSelectedRelatedIds(rel.slice(0, 3).map((r) => r.id));
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, [productId]);

  const batchProductIds = useMemo(() => {
    if (!product) return [];
    return [product.id, ...selectedRelatedIds];
  }, [product, selectedRelatedIds]);

  const batchTotal = useMemo(() => {
    if (!product) return 0;
    const relSum = relatedAccessories
      .filter((r) => selectedRelatedIds.includes(r.id))
      .reduce((acc, r) => acc + r.price, 0);
    return product.price + relSum;
  }, [product, relatedAccessories, selectedRelatedIds]);

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-16 text-center text-sm text-slate-500">
        Loading product details...
      </div>
    );
  }

  if (error || !product) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-16 text-center">
        <p className="text-sm text-red-600">{error || 'Product not found.'}</p>
        <button
          type="button"
          onClick={onBack}
          className="mt-4 rounded-lg bg-[#0B132B] px-4 py-2 text-xs font-semibold text-white"
        >
          Back to Catalog
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-12 px-4 py-8 sm:px-6 lg:px-8">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 hover:text-[#0B132B]"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Catalog
      </button>

      {/* Contiguous Purchase Module */}
      <div className="grid gap-10 lg:grid-cols-12">
        {/* Left Gallery */}
        <div className="lg:col-span-6">
          <div className="sticky top-24 overflow-hidden rounded-2xl border border-slate-200 bg-slate-100">
            <div className="aspect-[4/3] w-full">
              <ProductVisual
                src={product.image}
                alt={product.name}
                categorySlug={product.categorySlug}
                itemType={product.itemType}
                brandName={product.brandName}
                modelNumber={product.modelNumber}
                className="h-full w-full"
              />
            </div>
          </div>
        </div>

        {/* Right Purchase Info */}
        <div className="space-y-6 lg:col-span-6">
          <div className="space-y-2 border-b border-slate-200 pb-5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="font-semibold text-slate-800">{product.brandName}</span>
              <span aria-hidden="true">·</span>
              <span>{product.categoryName}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">Model {product.modelNumber}</span>
            </div>

            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              {product.name}
            </h1>

            <div className="flex flex-wrap items-center gap-4 pt-1 text-xs">
              <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                {product.rating.toFixed(1)} ({product.reviewCount} reviews)
              </span>
              {product.isOriginalBrand ? (
                <span className="inline-flex items-center gap-1 font-semibold text-blue-700">
                  <ShieldCheck className="h-4 w-4" />
                  Original Manufacturer Accessory
                </span>
              ) : (
                <span className="text-slate-500">Third-Party Brand</span>
              )}
            </div>
          </div>

          <div className="flex items-baseline justify-between">
            <div>
              <div className="font-mono text-3xl font-bold text-[#0B132B] tabular-nums">
                {formatPrice(product.price)}
              </div>
              <div
                className={`mt-1 text-xs font-semibold ${
                  product.inStock ? 'text-emerald-700' : 'text-red-600'
                }`}
              >
                {product.inStock
                  ? `In Stock · ${product.stockQuantity} units ready to ship`
                  : 'Currently Out of Stock'}
              </div>
            </div>
          </div>

          <p className="text-sm leading-relaxed text-slate-600">{product.description}</p>

          {/* Quantity & Actions */}
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <div className="inline-flex items-center rounded-lg border border-slate-300 bg-white">
              <button
                type="button"
                disabled={qty <= 1}
                onClick={() => setQty((q) => Math.max(1, q - 1))}
                className="flex h-10 w-10 items-center justify-center text-slate-700 hover:bg-slate-50 disabled:text-slate-300"
                aria-label="Decrease quantity"
              >
                <Minus className="h-4 w-4" />
              </button>
              <span className="w-10 text-center font-mono text-sm font-semibold tabular-nums">
                {qty}
              </span>
              <button
                type="button"
                disabled={!product.inStock || qty >= product.stockQuantity}
                onClick={() => setQty((q) => Math.min(product.stockQuantity, q + 1))}
                className="flex h-10 w-10 items-center justify-center text-slate-700 hover:bg-slate-50 disabled:text-slate-300"
                aria-label="Increase quantity"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>

            <button
              type="button"
              disabled={!product.inStock}
              onClick={() => onAddToCart(product.id, qty)}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-[#0B132B] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400"
            >
              <ShoppingBag className="h-4 w-4" />
              Add to Cart
            </button>

            <button
              type="button"
              disabled={!product.inStock}
              onClick={() => onBuyNow(product.id, qty)}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-orange-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-orange-700 disabled:bg-slate-200 disabled:text-slate-400"
            >
              <Zap className="h-4 w-4" />
              Buy Now
            </button>
          </div>

          {/* Specifications Table */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-700">
              Technical Specifications
            </div>
            <dl className="divide-y divide-slate-100 text-xs">
              {Object.entries(product.specifications).map(([key, val]) => (
                <div key={key} className="grid grid-cols-3 gap-3 px-4 py-2.5">
                  <dt className="font-medium text-slate-500">{key}</dt>
                  <dd className="col-span-2 font-medium text-slate-900">{val}</dd>
                </div>
              ))}
              <div className="grid grid-cols-3 gap-3 px-4 py-2.5">
                <dt className="font-medium text-slate-500">Barcode SKU</dt>
                <dd className="col-span-2 font-mono font-medium text-slate-900">
                  {product.barcode}{' '}
                  {product.isTestBarcode && (
                    <span className="font-sans text-[11px] text-slate-500">
                      (Sample Test Barcode)
                    </span>
                  )}
                </dd>
              </div>
            </dl>
          </div>

          {/* Barcode Graphic */}
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="mb-2 text-xs font-semibold text-slate-700">
              Exact Barcode Identifier
            </div>
            <BarcodeGraphic value={product.barcode} height={44} width={1.6} />
          </div>
        </div>
      </div>

      {/* RELATED 3- & 4-PRODUCT COMBOS FOR ACCESSORY PRODUCTS */}
      {product.itemType === 'accessory' && (
        <section className="space-y-8 border-t border-slate-200 pt-8">
          {/* Pre-configured Discounted 3 & 4 Product Combos */}
          {relatedCombos.length > 0 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-orange-600">
                    <PackageCheck className="h-4 w-4" />
                    3 &amp; 4 Product Discounted Combos
                  </div>
                  <h2 className="text-xl font-bold text-slate-900">
                    MobileMart Exclusive Combos With This Product
                  </h2>
                </div>
                <p className="text-xs text-slate-500">
                  Add 3 or 4 verified compatible accessories together with bundle savings
                </p>
              </div>

              <div className="grid gap-6 lg:grid-cols-2">
                {relatedCombos.map((combo) => (
                  <div
                    key={combo.id}
                    className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="text-xs font-semibold text-blue-700">
                            {combo.modelName} · {combo.items.length} Products Included
                          </div>
                          <h3 className="text-base font-bold text-slate-900">{combo.name}</h3>
                          <p className="mt-0.5 text-xs text-slate-600">{combo.description}</p>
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
                            className="flex items-center justify-between gap-3 p-2.5 text-xs"
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-white">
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
                                  className="block truncate text-left font-semibold text-slate-900 hover:text-orange-600"
                                >
                                  {item.name}
                                </button>
                                <div className="text-[11px] text-slate-500">
                                  {item.brandName} · {item.modelNumber}
                                </div>
                              </div>
                            </div>
                            <span className="shrink-0 font-mono font-semibold text-slate-700 tabular-nums">
                              {formatPrice(item.price)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3">
                      <div>
                        <div className="flex items-baseline gap-2">
                          <span className="font-mono text-lg font-bold text-[#0B132B] tabular-nums">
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
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B132B] px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400"
                        >
                          <ShoppingBag className="h-3.5 w-3.5" />
                          Add Combo
                        </button>
                        <button
                          type="button"
                          disabled={combo.availableStock <= 0}
                          onClick={() => onBuyNowCombo(combo.id)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-orange-700 disabled:bg-slate-200 disabled:text-slate-400"
                        >
                          <Zap className="h-3.5 w-3.5" />
                          Buy Now
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Custom 3 or 4 Related Products Quick-Add Builder */}
          {relatedAccessories.length > 0 && (
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-6">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">
                    Bundle 3 or 4 Related Accessories Together
                  </h2>
                  <p className="text-xs text-slate-600">
                    Check the related accessories you want to buy alongside {product.name} and add them to your cart in one click.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedRelatedIds(relatedAccessories.slice(0, 2).map((r) => r.id))}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                      selectedRelatedIds.length === 2
                        ? 'bg-[#0B132B] text-white'
                        : 'border border-slate-300 bg-white text-slate-700'
                    }`}
                  >
                    Select 3-Product Pack
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedRelatedIds(relatedAccessories.slice(0, 3).map((r) => r.id))}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                      selectedRelatedIds.length === 3
                        ? 'bg-[#0B132B] text-white'
                        : 'border border-slate-300 bg-white text-slate-700'
                    }`}
                  >
                    Select 4-Product Pack
                  </button>
                </div>
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {/* Current Primary Product (Locked included) */}
                <div className="flex items-start gap-3 rounded-xl border-2 border-[#0B132B] bg-white p-3.5">
                  <input type="checkbox" checked readOnly className="mt-1" />
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] font-semibold text-orange-600">This Item</div>
                    <div className="truncate text-xs font-bold text-slate-900">{product.name}</div>
                    <div className="mt-1 font-mono text-xs font-semibold text-[#0B132B]">
                      {formatPrice(product.price)}
                    </div>
                  </div>
                </div>

                {relatedAccessories.slice(0, 3).map((rel) => {
                  const checked = selectedRelatedIds.includes(rel.id);
                  return (
                    <label
                      key={rel.id}
                      className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition-colors ${
                        checked
                          ? 'border-blue-600 bg-white'
                          : 'border-slate-200 bg-white/70 opacity-80'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          setSelectedRelatedIds((prev) =>
                            e.target.checked
                              ? [...prev, rel.id]
                              : prev.filter((id) => id !== rel.id)
                          );
                        }}
                        className="mt-1"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-[11px] text-slate-500">{rel.categoryName}</div>
                        <button
                          type="button"
                          onClick={(ev) => {
                            ev.preventDefault();
                            onSelectProduct(rel.id);
                          }}
                          className="block w-full truncate text-left text-xs font-semibold text-slate-900 hover:text-orange-600"
                        >
                          {rel.name}
                        </button>
                        <div className="mt-1 font-mono text-xs font-semibold text-[#0B132B]">
                          {formatPrice(rel.price)}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 pt-4">
                <div>
                  <div className="text-xs text-slate-600">
                    Selected Pack: <strong className="text-slate-900">{batchProductIds.length} products</strong>
                  </div>
                  <div className="font-mono text-xl font-bold text-[#0B132B] tabular-nums">
                    {formatPrice(batchTotal)}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={!product.inStock || batchProductIds.length === 0}
                    onClick={() => onAddBatchToCart(batchProductIds)}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#0B132B] px-5 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400"
                  >
                    <ShoppingBag className="h-4 w-4" />
                    Add All {batchProductIds.length} Items to Cart
                  </button>
                  <button
                    type="button"
                    disabled={!product.inStock || batchProductIds.length === 0}
                    onClick={() => onBuyNowBatch(batchProductIds)}
                    className="inline-flex items-center gap-2 rounded-lg bg-orange-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-orange-700 disabled:bg-slate-200 disabled:text-slate-400"
                  >
                    <Zap className="h-4 w-4" />
                    Buy {batchProductIds.length} Items Now
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Verified Compatibility Models (for Accessory) */}
      {product.itemType === 'accessory' && (
        <section className="space-y-4 border-t border-slate-200 pt-8">
          <div>
            <h2 className="text-xl font-bold text-slate-900">
              Verified Compatible Mobile Models
            </h2>
            <p className="text-xs text-slate-500">
              Only admin-approved compatibility matches are shown below.
            </p>
          </div>

          {compatibleModels.length > 0 ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {compatibleModels.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onSelectModel(m.id)}
                  className="flex items-start justify-between rounded-xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-blue-500"
                >
                  <div>
                    <div className="text-sm font-semibold text-slate-900">{m.model_name}</div>
                    <div className="mt-0.5 font-mono text-xs text-slate-500">{m.model_code}</div>
                    <div className="mt-1.5 text-xs text-slate-600">{m.notes || m.verification_source}</div>
                  </div>
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-blue-600" />
                </button>
              ))}
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 text-sm text-slate-600">
              Compatibility Not Verified. No mobile models have been approved for this item yet.
            </div>
          )}
        </section>
      )}

      {/* Accessories Compatible With This Model (for Smartphone Barcode Page) */}
      {product.itemType === 'phone' && compatibility && (
        <section className="space-y-8 border-t border-slate-200 pt-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-blue-700">
                <Smartphone className="h-4 w-4" />
                Exact Model Match
              </div>
              <h2 className="text-2xl font-bold text-slate-900">
                Accessories Compatible With This Model
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onSelectModel(compatibility.mobileModel.id)}
              className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700"
            >
              Open Full Compatibility Finder
            </button>
          </div>

          {compatibility.originalAccessories.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-base font-bold text-slate-900">Original Brand Accessories</h3>
              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {compatibility.originalAccessories.map((p) => (
                  <ProductCard
                    key={p.id}
                    product={p}
                    onSelect={onSelectProduct}
                    onAddToCart={(pid) => onAddToCart(pid, 1)}
                    verificationSource={p.verificationSource}
                  />
                ))}
              </div>
            </div>
          )}

          {compatibility.thirdPartyAccessories.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-base font-bold text-slate-900">Third-Party Compatible Accessories</h3>
              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {compatibility.thirdPartyAccessories.map((p) => (
                  <ProductCard
                    key={p.id}
                    product={p}
                    onSelect={onSelectProduct}
                    onAddToCart={(pid) => onAddToCart(pid, 1)}
                    verificationSource={p.verificationSource}
                  />
                ))}
              </div>
            </div>
          )}

          {compatibility.combos.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-base font-bold text-slate-900">Recommended Combos</h3>
              <div className="grid gap-4 md:grid-cols-2">
                {compatibility.combos.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4"
                  >
                    <div>
                      <div className="text-sm font-bold text-slate-900">{c.name}</div>
                      <div className="text-xs text-slate-500">
                        {c.items.map((i) => i.name).join(' + ')}
                      </div>
                      <div className="mt-1 font-mono text-sm font-bold text-[#0B132B]">
                        {formatPrice(c.finalPrice)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onAddComboToCart(c.id)}
                      className="shrink-0 rounded-lg bg-[#0B132B] px-3.5 py-2 text-xs font-semibold text-white hover:bg-orange-600"
                    >
                      Add Combo
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
