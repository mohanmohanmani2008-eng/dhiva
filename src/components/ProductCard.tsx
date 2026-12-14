import { ShoppingBag, CheckCircle2 } from 'lucide-react';
import type { Product } from '../types.ts';
import { formatPrice } from '../lib/api.ts';
import { ProductVisual } from './ProductVisual.tsx';

interface ProductCardProps {
  product: Product;
  onSelect: (productId: number) => void;
  onAddToCart: (productId: number) => void;
  verificationSource?: string;
}

export function ProductCard({
  product,
  onSelect,
  onAddToCart,
  verificationSource,
}: ProductCardProps) {
  return (
    <article className="group flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white transition-all duration-200 ease-out hover:-translate-y-0.5 hover:shadow-md">
      <button
        type="button"
        onClick={() => onSelect(product.id)}
        className="relative aspect-[4/3] w-full overflow-hidden bg-slate-100 text-left focus-visible:outline-2 focus-visible:outline-orange-600"
      >
        <ProductVisual
          src={product.image}
          alt={product.name}
          categorySlug={product.categorySlug}
          itemType={product.itemType}
          brandName={product.brandName}
          modelNumber={product.modelNumber}
          className="h-full w-full"
        />
      </button>

      <div className="flex flex-1 flex-col justify-between p-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-xs text-slate-500">
            <span className="font-medium text-slate-700">{product.brandName}</span>
            <span aria-hidden="true">·</span>
            <span className="truncate">{product.categoryName}</span>
          </div>

          <button
            type="button"
            onClick={() => onSelect(product.id)}
            className="block text-left text-[15px] font-semibold leading-snug text-slate-900 transition-colors hover:text-orange-600 focus-visible:outline-2 focus-visible:outline-orange-600"
          >
            {product.name}
          </button>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
            <span className="font-mono">{product.modelNumber}</span>
            {product.isOriginalBrand && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 font-medium text-blue-700">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Original {product.brandName}
                </span>
              </>
            )}
          </div>

          {verificationSource && (
            <p className="text-xs text-slate-500">Verified: {verificationSource}</p>
          )}
        </div>

        <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
          <div>
            <div className="font-mono text-base font-semibold text-[#0B132B] tabular-nums">
              {formatPrice(product.price)}
            </div>
            <div className={`text-[11px] font-medium ${product.inStock ? 'text-slate-500' : 'text-red-600'}`}>
              {product.inStock ? `${product.stockQuantity} in stock` : 'Out of stock'}
            </div>
          </div>

          <button
            type="button"
            disabled={!product.inStock}
            onClick={() => onAddToCart(product.id)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B132B] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-orange-600 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 whitespace-nowrap shrink-0"
          >
            <ShoppingBag className="h-3.5 w-3.5" />
            Add
          </button>
        </div>
      </div>
    </article>
  );
}
