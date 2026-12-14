import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Mail,
  Menu,
  Mic,
  ScanBarcode,
  Search,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  Smartphone,
  Star,
  User,
  X,
} from 'lucide-react';
import type { CartState, Category, CustomerUser, OrderRecord, Product } from './types.ts';
import { apiFetch, formatPrice, setCustomerToken } from './lib/api.ts';
import { ProductCard } from './components/ProductCard.tsx';
import { BarcodeScannerModal } from './components/BarcodeScannerModal.tsx';
import { CompatibilityFinder } from './components/CompatibilityFinder.tsx';
import { ProductDetailsView } from './components/ProductDetailsView.tsx';
import { CartDrawer } from './components/CartDrawer.tsx';
import { CheckoutView } from './components/CheckoutView.tsx';
import { CustomerAuthView, OrdersAndProfileView } from './components/AuthViews.tsx';
import { AboutView, ContactView } from './components/InfoViews.tsx';
import { CombosView } from './components/CombosView.tsx';
import { AdminPortal } from './components/AdminPortal.tsx';
import type { VoiceUiAction } from './components/VoiceAssistantModal.tsx';

const VoiceAssistantModal = lazy(() =>
  import('./components/VoiceAssistantModal.tsx').then((m) => ({
    default: m.VoiceAssistantModal,
  }))
);

type ViewMode =
  | 'home'
  | 'products'
  | 'combos'
  | 'product-details'
  | 'checkout'
  | 'orders'
  | 'login'
  | 'register'
  | 'about'
  | 'contact'
  | 'admin';

const HERO_IMAGE = '/src/assets/images/hero_mobilemart_studio_1797244655970.jpg';
const BRAND_LOGO = '/assets/aistudio/17db9a17-cd66-45ae-b485-a57db7232e2d_9c3b096b.jpg';

const EMPTY_CART: CartState = {
  items: [],
  itemCount: 0,
  subtotal: 0,
  savings: 0,
  grandTotal: 0,
};

export default function App() {
  const [view, setView] = useState<ViewMode>(() => {
    const p = window.location.pathname;
    if (p.startsWith('/admin')) return 'admin';
    if (p === '/products') return 'products';
    if (p === '/combos') return 'combos';
    if (p === '/checkout') return 'checkout';
    if (p === '/orders') return 'orders';
    if (p === '/about') return 'about';
    if (p === '/contact') return 'contact';
    if (p === '/login') return 'login';
    if (p === '/register') return 'register';
    return 'home';
  });

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);

  // Storefront data
  const [categories, setCategories] = useState<Category[]>([]);
  const [allAccessories, setAllAccessories] = useState<Product[]>([]);
  const [homeTab, setHomeTab] = useState<'featured' | 'bestsellers' | 'original'>('featured');
  const [selectedProductId, setSelectedProductId] = useState<number | null>(null);
  const [selectedModelId, setSelectedModelId] = useState<number | null>(1); // Default Galaxy A15 showcase

  // Search & Catalog filters
  const [searchInput, setSearchInput] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [filterCategory, setFilterCategory] = useState('');
  const [filterBrand, setFilterBrand] = useState('');
  const [filterMinPrice, setFilterMinPrice] = useState('');
  const [filterMaxPrice, setFilterMaxPrice] = useState('');
  const [filterOriginalOnly, setFilterOriginalOnly] = useState(false);
  const [filterInStock, setFilterInStock] = useState(false);
  const [filterItemType, setFilterItemType] = useState<'accessory' | 'phone' | 'all'>('accessory');
  const [sortOrder, setSortOrder] = useState('featured');
  const [catalogProducts, setCatalogProducts] = useState<Product[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(false);

  // Cart & Auth
  const [cart, setCart] = useState<CartState>(EMPTY_CART);
  const [user, setUser] = useState<CustomerUser | null>(null);
  const [recentGuestOrder, setRecentGuestOrder] = useState<OrderRecord | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Newsletter
  const [newsletterEmail, setNewsletterEmail] = useState('');
  const [newsletterMsg, setNewsletterMsg] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3200);
  }, []);

  const navigate = useCallback((nextView: ViewMode, path?: string) => {
    setView(nextView);
    setMobileMenuOpen(false);
    setShowSuggestions(false);
    const targetPath =
      path ||
      (nextView === 'home'
        ? '/'
        : nextView === 'product-details'
          ? '/product'
          : `/${nextView}`);
    try {
      window.history.pushState({}, '', targetPath);
    } catch {
      // ignore
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    const onPopState = () => {
      const p = window.location.pathname;
      if (p.startsWith('/admin')) setView('admin');
      else if (p === '/products') setView('products');
      else if (p === '/combos') setView('combos');
      else if (p === '/checkout') setView('checkout');
      else if (p === '/orders') setView('orders');
      else if (p === '/about') setView('about');
      else if (p === '/contact') setView('contact');
      else if (p === '/login') setView('login');
      else if (p === '/register') setView('register');
      else setView('home');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const refreshCart = useCallback(async () => {
    try {
      const data = await apiFetch<CartState>('/api/cart');
      setCart(data);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    apiFetch<{ categories: Category[] }>('/api/categories', { authMode: 'none' })
      .then((d) => setCategories(d.categories || []))
      .catch(() => {});
    apiFetch<{ products: Product[] }>('/api/products/search', { authMode: 'none' })
      .then((d) => {
        setAllAccessories(d.products || []);
        setCatalogProducts(d.products || []);
      })
      .catch(() => {});
    void refreshCart();
  }, [refreshCart]);

  // Catalog search query
  useEffect(() => {
    if (view !== 'products') return;
    setLoadingCatalog(true);
    const params = new URLSearchParams();
    if (searchInput.trim()) params.set('q', searchInput.trim());
    if (filterCategory) params.set('category', filterCategory);
    if (filterBrand) params.set('brand', filterBrand);
    if (filterMinPrice) params.set('minPrice', filterMinPrice);
    if (filterMaxPrice) params.set('maxPrice', filterMaxPrice);
    if (filterOriginalOnly) params.set('originalOnly', 'true');
    if (filterInStock) params.set('inStock', 'true');
    if (filterItemType !== 'accessory') params.set('itemType', filterItemType);
    if (sortOrder) params.set('sort', sortOrder);

    apiFetch<{ products: Product[] }>(`/api/products/search?${params.toString()}`, {
      authMode: 'none',
    })
      .then((d) => setCatalogProducts(d.products || []))
      .catch(() => setCatalogProducts([]))
      .finally(() => setLoadingCatalog(false));
  }, [
    view,
    searchInput,
    filterCategory,
    filterBrand,
    filterMinPrice,
    filterMaxPrice,
    filterOriginalOnly,
    filterInStock,
    filterItemType,
    sortOrder,
  ]);

  const searchSuggestions = useMemo(() => {
    const q = searchInput.trim().toLowerCase();
    if (!q) return [];
    return allAccessories
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.brandName.toLowerCase().includes(q) ||
          p.modelNumber.toLowerCase().includes(q) ||
          p.categoryName.toLowerCase().includes(q)
      )
      .slice(0, 6);
  }, [allAccessories, searchInput]);

  const availableBrands = useMemo(() => {
    const set = new Set(allAccessories.map((p) => p.brandName));
    return Array.from(set).sort();
  }, [allAccessories]);

  const homeDisplayedProducts = useMemo(() => {
    const featuredList = allAccessories.filter((p) => p.isFeatured).slice(0, 6);
    if (homeTab === 'featured') {
      return featuredList;
    }
    const featuredIds = new Set(featuredList.map((p) => p.id));
    const bestsellersList = allAccessories
      .filter((p) => p.isBestseller && !featuredIds.has(p.id))
      .slice(0, 6);
    if (homeTab === 'bestsellers') {
      return bestsellersList;
    }
    const usedIds = new Set([...featuredIds, ...bestsellersList.map((p) => p.id)]);
    return allAccessories
      .filter((p) => p.isOriginalBrand && !usedIds.has(p.id))
      .slice(0, 6);
  }, [allAccessories, homeTab]);

  const handleAddProductToCart = async (productId: number, quantity = 1) => {
    try {
      const updated = await apiFetch<CartState>('/api/cart/add', {
        method: 'POST',
        body: JSON.stringify({ itemKind: 'product', productId, quantity }),
      });
      setCart(updated);
      showToast('Added to shopping cart.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to add item.');
    }
  };

  const handleBuyNowProduct = async (productId: number, quantity = 1) => {
    try {
      const updated = await apiFetch<CartState>('/api/cart/add', {
        method: 'POST',
        body: JSON.stringify({ itemKind: 'product', productId, quantity }),
      });
      setCart(updated);
      navigate('checkout');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to proceed to checkout.');
    }
  };

  const handleAddComboToCart = async (bundleId: number) => {
    try {
      const updated = await apiFetch<CartState>('/api/cart/add', {
        method: 'POST',
        body: JSON.stringify({ itemKind: 'bundle', bundleId, quantity: 1 }),
      });
      setCart(updated);
      showToast('Combo bundle added to cart.');
      if (!scannerOpen) {
        setCartOpen(true);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to add combo.');
    }
  };

  const handleBuyNowCombo = async (bundleId: number) => {
    try {
      const updated = await apiFetch<CartState>('/api/cart/add', {
        method: 'POST',
        body: JSON.stringify({ itemKind: 'bundle', bundleId, quantity: 1 }),
      });
      setCart(updated);
      navigate('checkout');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to proceed with combo.');
    }
  };

  const handleAddBatchToCart = async (productIds: number[]) => {
    try {
      const updated = await apiFetch<CartState>('/api/cart/add-batch', {
        method: 'POST',
        body: JSON.stringify({ productIds }),
      });
      setCart(updated);
      showToast(`Added ${productIds.length} related products to cart.`);
      setCartOpen(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to add selected pack.');
    }
  };

  const handleBuyNowBatch = async (productIds: number[]) => {
    try {
      const updated = await apiFetch<CartState>('/api/cart/add-batch', {
        method: 'POST',
        body: JSON.stringify({ productIds }),
      });
      setCart(updated);
      navigate('checkout');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to proceed with selected pack.');
    }
  };

  const handleUpdateCartQty = async (cartItemId: number, quantity: number) => {
    try {
      const updated = await apiFetch<CartState>('/api/cart/update', {
        method: 'POST',
        body: JSON.stringify({ cartItemId, quantity }),
      });
      setCart(updated);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Quantity update failed.');
    }
  };

  const handleRemoveCartItem = async (cartItemId: number) => {
    try {
      const updated = await apiFetch<CartState>('/api/cart/remove', {
        method: 'POST',
        body: JSON.stringify({ cartItemId }),
      });
      setCart(updated);
    } catch {
      // ignore
    }
  };

  const openProductDetails = (productId: number) => {
    setSelectedProductId(productId);
    navigate('product-details', `/product/${productId}`);
  };

  const openModelCompatibility = (modelId: number) => {
    setSelectedModelId(modelId);
    if (view !== 'home') {
      navigate('home', '/');
      setTimeout(() => {
        document.getElementById('compatibility-finder')?.scrollIntoView({ behavior: 'smooth' });
      }, 150);
    } else {
      document.getElementById('compatibility-finder')?.scrollIntoView({ behavior: 'smooth' });
    }
  };

  if (view === 'admin') {
    return <AdminPortal onExitToStore={() => navigate('home', '/')} />;
  }

  return (
    <div className="flex min-h-screen flex-col bg-white text-slate-900">
      {/* Slim Top Promotional Strip (<= 36px) */}
      <div className="bg-[#070D1D] px-4 py-2 text-center text-xs text-slate-200">
        Free dispatch on verified accessory combos · Scan any box barcode for exact compatibility
      </div>

      {/* Primary Top Bar (Clean 3-Zone Contract) */}
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-4 py-3.5 sm:px-6 lg:px-8">
          {/* Zone 1: Brand Wordmark & Logo */}
          <button
            type="button"
            onClick={() => navigate('home', '/')}
            className="flex items-center gap-2.5 text-lg font-extrabold tracking-tight text-[#0B132B] whitespace-nowrap shrink-0"
          >
            <img
              src={BRAND_LOGO}
              alt="MobileMart Logo"
              className="h-10 w-10 rounded-lg border border-slate-200 bg-white object-contain p-0.5"
            />
            <span>MobileMart</span>
          </button>

          {/* Zone 2: Concise Single-Line Nav Links */}
          <nav className="hidden items-center gap-6 text-sm font-medium text-slate-600 md:flex">
            <button
              type="button"
              onClick={() => navigate('home', '/')}
              className={`transition-colors hover:text-[#0B132B] whitespace-nowrap shrink-0 ${
                view === 'home' ? 'font-semibold text-[#0B132B]' : ''
              }`}
            >
              Home
            </button>
            <button
              type="button"
              onClick={() => navigate('products', '/products')}
              className={`transition-colors hover:text-[#0B132B] whitespace-nowrap shrink-0 ${
                view === 'products' ? 'font-semibold text-[#0B132B]' : ''
              }`}
            >
              Products
            </button>
            <button
              type="button"
              onClick={() => navigate('combos', '/combos')}
              className={`transition-colors hover:text-[#0B132B] whitespace-nowrap shrink-0 ${
                view === 'combos' ? 'font-semibold text-[#0B132B]' : ''
              }`}
            >
              Combos
            </button>
            <button
              type="button"
              onClick={() => navigate('about', '/about')}
              className={`transition-colors hover:text-[#0B132B] whitespace-nowrap shrink-0 ${
                view === 'about' ? 'font-semibold text-[#0B132B]' : ''
              }`}
            >
              About Us
            </button>
            <button
              type="button"
              onClick={() => navigate('contact', '/contact')}
              className={`transition-colors hover:text-[#0B132B] whitespace-nowrap shrink-0 ${
                view === 'contact' ? 'font-semibold text-[#0B132B]' : ''
              }`}
            >
              Contact
            </button>
          </nav>

          {/* Zone 3: Account + Primary Cart Action */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => navigate(user ? 'orders' : 'login', user ? '/orders' : '/login')}
              className="hidden items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 sm:inline-flex whitespace-nowrap shrink-0"
            >
              <User className="h-4 w-4" />
              {user ? user.fullName.split(' ')[0] : 'Login'}
            </button>

            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg bg-[#0B132B] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-orange-600 whitespace-nowrap shrink-0"
            >
              <ShoppingBag className="h-4 w-4 text-orange-400" />
              <span>Cart ({cart.itemCount})</span>
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-700 md:hidden"
              aria-label="Toggle menu"
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Nav Drawer */}
        {mobileMenuOpen && (
          <div className="border-t border-slate-200 bg-white px-4 py-3 md:hidden">
            <div className="flex flex-col gap-2 text-sm font-medium text-slate-700">
              <button type="button" onClick={() => navigate('home', '/')} className="py-1.5 text-left">
                Home
              </button>
              <button
                type="button"
                onClick={() => navigate('products', '/products')}
                className="py-1.5 text-left"
              >
                Products
              </button>
              <button
                type="button"
                onClick={() => navigate('combos', '/combos')}
                className="py-1.5 text-left"
              >
                Combos
              </button>
              <button type="button" onClick={() => navigate('about', '/about')} className="py-1.5 text-left">
                About Us
              </button>
              <button
                type="button"
                onClick={() => navigate('contact', '/contact')}
                className="py-1.5 text-left"
              >
                Contact
              </button>
              <button
                type="button"
                onClick={() => navigate(user ? 'orders' : 'login', user ? '/orders' : '/login')}
                className="py-1.5 text-left font-semibold text-orange-600"
              >
                {user ? `Account (${user.fullName})` : 'Login / Register'}
              </button>
            </div>
          </div>
        )}

        {/* Smart Search Bar with Integrated Barcode Scanner Icon */}
        <div className="border-t border-slate-100 bg-slate-50/90">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-2.5 sm:px-6 lg:px-8">
            <div className="relative flex-1 min-w-[240px]">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setShowSuggestions(false);
                  navigate('products', '/products');
                }}
                className="relative flex items-center"
              >
                <Search className="pointer-events-none absolute left-3.5 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={searchInput}
                  onFocus={() => setShowSuggestions(true)}
                  onChange={(e) => {
                    setSearchInput(e.target.value);
                    setShowSuggestions(true);
                  }}
                  placeholder="Search accessories by product name, brand, model number, or category..."
                  className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pr-32 pl-10 text-sm text-slate-900 placeholder-slate-400 focus:border-[#0B132B] focus:outline-none sm:pr-44"
                />
                {/* AI Voice Assistant & Barcode Scanner Icons inside right side of Search Bar */}
                <div className="absolute right-1.5 flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setShowSuggestions(false);
                      setVoiceOpen(true);
                    }}
                    title="Talk to AI Assistant"
                    aria-label="Talk to AI Assistant"
                    className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-all duration-200 hover:scale-[1.03] active:scale-95 ${
                      voiceOpen
                        ? 'border-orange-600 bg-orange-600 text-white shadow-xs'
                        : 'border-slate-200 bg-slate-100 text-[#0B132B] hover:border-orange-500 hover:bg-orange-50 hover:text-orange-700'
                    }`}
                  >
                    <Mic className={`h-4 w-4 ${voiceOpen ? 'animate-pulse text-white' : 'text-orange-600'}`} />
                    <span className="hidden sm:inline">Voice AI</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setScannerOpen(true)}
                    title="Scan Product Barcode"
                    aria-label="Open barcode scanner"
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-100 px-2.5 text-xs font-semibold text-[#0B132B] transition-colors hover:border-orange-500 hover:bg-orange-50 hover:text-orange-700"
                  >
                    <ScanBarcode className="h-4 w-4 text-orange-600" />
                    <span className="hidden sm:inline">Scan</span>
                  </button>
                </div>
              </form>

              {/* Live Search Suggestions */}
              {showSuggestions && searchSuggestions.length > 0 && (
                <div className="absolute right-0 left-0 z-50 mt-1.5 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
                  {searchSuggestions.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => openProductDetails(item.id)}
                      className="flex w-full items-center justify-between border-b border-slate-100 px-4 py-2.5 text-left text-xs last:border-none hover:bg-slate-50"
                    >
                      <div>
                        <div className="font-semibold text-slate-900">{item.name}</div>
                        <div className="text-[11px] text-slate-500">
                          {item.brandName} · {item.modelNumber} · {item.categoryName}
                        </div>
                      </div>
                      <span className="font-mono font-bold text-[#0B132B]">
                        {formatPrice(item.price)}
                      </span>
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      setShowSuggestions(false);
                      navigate('products', '/products');
                    }}
                    className="block w-full bg-slate-50 px-4 py-2 text-center text-xs font-semibold text-orange-600 hover:bg-slate-100"
                  >
                    View all search results
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                if (view !== 'home') {
                  navigate('home', '/');
                  setTimeout(
                    () =>
                      document
                        .getElementById('compatibility-finder')
                        ?.scrollIntoView({ behavior: 'smooth' }),
                    150
                  );
                } else {
                  document
                    .getElementById('compatibility-finder')
                    ?.scrollIntoView({ behavior: 'smooth' });
                }
              }}
              className="inline-flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs font-semibold text-blue-900 transition-colors hover:bg-blue-100 whitespace-nowrap shrink-0"
            >
              <Smartphone className="h-4 w-4 text-blue-700" />
              Find for Your Mobile
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1" onClick={() => showSuggestions && setShowSuggestions(false)}>
        {view === 'home' && (
          <div className="space-y-16 pb-16">
            {/* 1. Promotional Hero Banner */}
            <section className="relative overflow-hidden bg-[#722F37] text-white">
              <div className="mx-auto grid max-w-7xl items-stretch lg:grid-cols-12">
                <div className="relative z-10 flex flex-col justify-center space-y-6 bg-[#722F37] px-4 py-14 sm:px-6 lg:col-span-6 lg:py-20 lg:pr-8 lg:pl-8">
                  <div className="space-y-3">
                    <p className="text-xs font-semibold tracking-wider text-orange-300 uppercase">
                      MobileMart Hardware Storefront
                    </p>
                    <h1 className="text-3xl font-extrabold tracking-tight text-balance sm:text-5xl">
                      Precision Accessories Verified for Your Exact Phone
                    </h1>
                    <p className="max-w-xl text-base leading-relaxed text-rose-100/90">
                      Scan any retail barcode or match your smartphone model to shop verified original brand hardware, compatible third-party gear, and dynamic accessory combos.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => navigate('products', '/products')}
                      className="inline-flex items-center gap-2 rounded-xl bg-orange-600 px-6 py-3.5 text-sm font-semibold text-white transition-colors hover:bg-orange-700"
                    >
                      Shop Now
                      <ArrowRight className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setScannerOpen(true)}
                      className="inline-flex items-center gap-2 rounded-xl border border-white/25 bg-[#5A232A] px-5 py-3.5 text-sm font-semibold text-white transition-colors hover:border-orange-300"
                    >
                      <ScanBarcode className="h-4 w-4 text-orange-300" />
                      Scan Barcode
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-4 border-t border-white/20 pt-6 text-xs">
                    <div>
                      <div className="font-mono text-lg font-bold text-white">12</div>
                      <div className="text-rose-100/80">Accessory Categories</div>
                    </div>
                    <div>
                      <div className="font-mono text-lg font-bold text-white">100%</div>
                      <div className="text-rose-100/80">Exact Barcode Match</div>
                    </div>
                    <div>
                      <div className="font-mono text-lg font-bold text-white">Up to 18%</div>
                      <div className="text-rose-100/80">Combo Bundle Savings</div>
                    </div>
                  </div>
                </div>

                <div className="relative min-h-[300px] lg:col-span-6">
                  <img
                    src={HERO_IMAGE}
                    alt="MobileMart curated smartphone accessories including fast charger, earbuds, protective case, power bank, and braided cable"
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#722F37] via-[#722F37]/25 to-transparent lg:block hidden" />
                </div>
              </div>
            </section>

            {/* 2. Featured / Best Selling / Original Brand Collection */}
            <section className="mx-auto max-w-7xl space-y-6 px-4 sm:px-6 lg:px-8">
              <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4">
                <div>
                  <p className="text-xs font-semibold text-orange-600 uppercase">
                    Curated Hardware
                  </p>
                  <h2 className="text-2xl font-bold tracking-tight text-slate-900">
                    Featured &amp; Best Selling Accessories
                  </h2>
                </div>

                <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1">
                  {(
                    [
                      ['featured', 'Featured'],
                      ['bestsellers', 'Best Sellers'],
                      ['original', 'Original Brand'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setHomeTab(key)}
                      className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        homeTab === key
                          ? 'bg-white text-[#0B132B] shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {homeDisplayedProducts.map((p) => (
                  <ProductCard
                    key={p.id}
                    product={p}
                    onSelect={openProductDetails}
                    onAddToCart={(pid) => handleAddProductToCart(pid, 1)}
                  />
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4">
                <button
                  type="button"
                  onClick={() => navigate('combos', '/combos')}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-orange-600 hover:text-orange-700"
                >
                  Browse All 3 &amp; 4 Product Combos
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => navigate('products', '/products')}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0B132B] hover:text-orange-600"
                >
                  Browse Full Catalog ({allAccessories.length} products)
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </section>

            {/* 3. Smart Mobile Model Compatibility & Exclusive Combos */}
            <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
              <CompatibilityFinder
                selectedModelId={selectedModelId}
                onSelectModelId={setSelectedModelId}
                onSelectProduct={openProductDetails}
                onAddToCart={(pid) => handleAddProductToCart(pid, 1)}
                onAddComboToCart={handleAddComboToCart}
                onBuyNowCombo={handleBuyNowCombo}
              />
            </div>

            {/* 4. Popular Categories (All 12 Required Categories) */}
            <section
              id="popular-categories"
              className="mx-auto max-w-7xl space-y-6 px-4 sm:px-6 lg:px-8"
            >
              <div className="border-b border-slate-200 pb-3">
                <p className="text-xs font-semibold text-blue-700 uppercase">
                  12 Specialized Departments
                </p>
                <h2 className="text-2xl font-bold tracking-tight text-slate-900">
                  Popular Categories
                </h2>
              </div>

              <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
                {categories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      setFilterCategory(cat.slug);
                      navigate('products', '/products');
                    }}
                    className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 text-left transition-all hover:border-[#0B132B] hover:shadow-xs"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-bold text-slate-900 group-hover:text-orange-600">
                          {cat.name}
                        </h3>
                        <span className="font-mono text-xs text-slate-400">
                          {cat.product_count ?? 0}
                        </span>
                      </div>
                      <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-slate-500">
                        {cat.description}
                      </p>
                    </div>
                    <span className="mt-3 inline-flex items-center gap-1 text-[11px] font-semibold text-[#0B132B]">
                      Explore <ArrowRight className="h-3 w-3" />
                    </span>
                  </button>
                ))}
              </div>
            </section>

            {/* 5. Verified Customer Reviews & Newsletter */}
            <section className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
              <div className="grid gap-8 lg:grid-cols-12">
                <div className="space-y-4 lg:col-span-7">
                  <h2 className="text-xl font-bold text-slate-900">Customer Reviews</h2>
                  <div className="grid gap-4 sm:grid-cols-2">
                    {[
                      {
                        name: 'Daniel Brooks',
                        device: 'Samsung Galaxy A15 Owner',
                        quote:
                          'Scanned my Galaxy A15 box barcode and got the exact Spigen Rugged Armor case and GlasTR glass combo. Camera cutouts lined up to the millimeter.',
                      },
                      {
                        name: 'Priya Nair',
                        device: 'iPhone 15 Pro Max Owner',
                        quote:
                          'Love that MobileMart separates genuine Apple MagSafe cases from third-party ESR and Anker options instead of mixing everything together.',
                      },
                    ].map((rev) => (
                      <div
                        key={rev.name}
                        className="rounded-xl border border-slate-200 bg-slate-50 p-5 text-xs"
                      >
                        <div className="mb-2 flex items-center gap-1 text-amber-500">
                          {[1, 2, 3, 4, 5].map((s) => (
                            <Star key={s} className="h-3.5 w-3.5 fill-amber-400" />
                          ))}
                        </div>
                        <p className="leading-relaxed text-slate-700">"{rev.quote}"</p>
                        <div className="mt-3 font-semibold text-slate-900">{rev.name}</div>
                        <div className="text-slate-500">{rev.device}</div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col justify-center rounded-2xl border border-slate-200 bg-[#0B132B] p-6 text-white lg:col-span-5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-orange-400">
                    <Mail className="h-4 w-4" />
                    Compatibility Alerts
                  </div>
                  <h3 className="mt-2 text-lg font-bold">
                    Get New Device Drops &amp; Combo Discounts
                  </h3>
                  <p className="mt-1 text-xs text-slate-300">
                    Be notified when verified cases, tempered glass, and fast chargers launch for new smartphones.
                  </p>
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      try {
                        const res = await apiFetch<{ message: string }>('/api/newsletter', {
                          method: 'POST',
                          authMode: 'none',
                          body: JSON.stringify({ email: newsletterEmail }),
                        });
                        setNewsletterMsg(res.message);
                        setNewsletterEmail('');
                      } catch (err) {
                        setNewsletterMsg(
                          err instanceof Error ? err.message : 'Subscription failed.'
                        );
                      }
                    }}
                    className="mt-4 flex gap-2"
                  >
                    <input
                      required
                      type="email"
                      value={newsletterEmail}
                      onChange={(e) => setNewsletterEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="flex-1 rounded-lg border border-slate-700 bg-[#132043] px-3 py-2.5 text-xs text-white placeholder-slate-400 focus:border-orange-500 focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="rounded-lg bg-orange-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-orange-700"
                    >
                      Subscribe
                    </button>
                  </form>
                  {newsletterMsg && (
                    <p className="mt-2 text-xs text-emerald-400">{newsletterMsg}</p>
                  )}
                </div>
              </div>
            </section>
          </div>
        )}

        {/* PRODUCTS CATALOG VIEW */}
        {view === 'products' && (
          <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
            <div className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <h1 className="text-2xl font-bold text-slate-900">Mobile Accessories Catalog</h1>
                <p className="text-xs text-slate-500">
                  Filter by category, brand, authenticity, price range, or sort order.
                </p>
              </div>
              <div className="flex items-center gap-3">
                <select
                  value={sortOrder}
                  onChange={(e) => setSortOrder(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
                >
                  <option value="featured">Sort: Featured</option>
                  <option value="price_asc">Price: Low to High</option>
                  <option value="price_desc">Price: High to Low</option>
                  <option value="rating">Top Rated</option>
                  <option value="newest">Newest</option>
                </select>
              </div>
            </div>

            <div className="grid gap-8 lg:grid-cols-12">
              {/* Filter Sidebar */}
              <aside className="space-y-5 rounded-2xl border border-slate-200 bg-slate-50 p-5 lg:col-span-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-900 uppercase">
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    Filters
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchInput('');
                      setFilterCategory('');
                      setFilterBrand('');
                      setFilterMinPrice('');
                      setFilterMaxPrice('');
                      setFilterOriginalOnly(false);
                      setFilterInStock(false);
                      setFilterItemType('accessory');
                      setSortOrder('featured');
                    }}
                    className="text-xs font-semibold text-orange-600 hover:underline"
                  >
                    Reset
                  </button>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Category
                  </label>
                  <select
                    value={filterCategory}
                    onChange={(e) => setFilterCategory(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  >
                    <option value="">All 12 Categories</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.slug}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Brand
                  </label>
                  <select
                    value={filterBrand}
                    onChange={(e) => setFilterBrand(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  >
                    <option value="">All Brands</option>
                    {availableBrands.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Price Range (₹)
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      min={0}
                      placeholder="Min"
                      value={filterMinPrice}
                      onChange={(e) => setFilterMinPrice(e.target.value)}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                    />
                    <input
                      type="number"
                      min={0}
                      placeholder="Max"
                      value={filterMaxPrice}
                      onChange={(e) => setFilterMaxPrice(e.target.value)}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                    />
                  </div>
                </div>

                <div className="space-y-2 border-t border-slate-200 pt-4 text-xs">
                  <label className="flex items-center gap-2 font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={filterOriginalOnly}
                      onChange={(e) => setFilterOriginalOnly(e.target.checked)}
                    />
                    <ShieldCheck className="h-3.5 w-3.5 text-blue-700" />
                    Original Brand Only
                  </label>
                  <label className="flex items-center gap-2 font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={filterInStock}
                      onChange={(e) => setFilterInStock(e.target.checked)}
                    />
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
                    In Stock Only
                  </label>
                </div>
              </aside>

              {/* Results Grid */}
              <div className="lg:col-span-9">
                {loadingCatalog ? (
                  <div className="py-16 text-center text-sm text-slate-500">
                    Filtering products...
                  </div>
                ) : catalogProducts.length === 0 ? (
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 p-12 text-center">
                    <h2 className="text-base font-bold text-slate-900">No Results Found</h2>
                    <p className="mt-1 text-xs text-slate-500">
                      Try clearing your search query or adjusting category and price filters.
                    </p>
                  </div>
                ) : (
                  <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                    {catalogProducts.map((p) => (
                      <ProductCard
                        key={p.id}
                        product={p}
                        onSelect={openProductDetails}
                        onAddToCart={(pid) => handleAddProductToCart(pid, 1)}
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {view === 'combos' && (
          <CombosView
            onSelectProduct={openProductDetails}
            onAddComboToCart={handleAddComboToCart}
            onBuyNowCombo={handleBuyNowCombo}
          />
        )}

        {view === 'product-details' && selectedProductId && (
          <ProductDetailsView
            productId={selectedProductId}
            onBack={() => navigate('products', '/products')}
            onSelectProduct={openProductDetails}
            onSelectModel={openModelCompatibility}
            onAddToCart={handleAddProductToCart}
            onBuyNow={handleBuyNowProduct}
            onAddComboToCart={handleAddComboToCart}
            onBuyNowCombo={handleBuyNowCombo}
            onAddBatchToCart={handleAddBatchToCart}
            onBuyNowBatch={handleBuyNowBatch}
          />
        )}

        {view === 'checkout' && (
          <CheckoutView
            cart={cart}
            user={user}
            onOrderComplete={(order) => {
              setRecentGuestOrder(order);
              void refreshCart();
            }}
            onBackToShop={() => navigate('products', '/products')}
          />
        )}

        {(view === 'login' || view === 'register') && (
          <CustomerAuthView
            mode={view}
            onSwitchMode={(m) => navigate(m, `/${m}`)}
            onAuthSuccess={(u) => {
              setUser(u);
              void refreshCart();
              navigate('orders', '/orders');
            }}
          />
        )}

        {view === 'orders' && (
          <OrdersAndProfileView
            user={user}
            recentGuestOrder={recentGuestOrder}
            onUserUpdated={setUser}
            onLogout={() => {
              void apiFetch('/api/logout', { method: 'POST' }).catch(() => {});
              setCustomerToken(null);
              setUser(null);
              navigate('home', '/');
            }}
            onGoLogin={() => navigate('login', '/login')}
          />
        )}

        {view === 'about' && <AboutView onOpenScanner={() => setScannerOpen(true)} />}
        {view === 'contact' && <ContactView />}
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-800 bg-[#070D1D] text-slate-300">
        <div className="mx-auto grid max-w-7xl gap-8 px-4 py-12 sm:grid-cols-2 sm:px-6 lg:grid-cols-4 lg:px-8">
          <div className="space-y-3">
            <div className="flex items-center gap-2.5">
              <img
                src={BRAND_LOGO}
                alt="MobileMart Logo"
                className="h-11 w-11 rounded-lg bg-white object-contain p-0.5"
              />
              <div className="text-lg font-extrabold text-white">MobileMart</div>
            </div>
            <p className="text-xs leading-relaxed text-slate-400">
              Smart mobile accessories e-commerce platform with exact barcode scanning, verified device compatibility, and dynamic accessory combos.
            </p>
          </div>

          <div className="space-y-2 text-xs">
            <div className="font-semibold text-white">Storefront</div>
            <ul className="space-y-1.5">
              <li>
                <button type="button" onClick={() => navigate('products', '/products')} className="hover:text-white">
                  All Accessories
                </button>
              </li>
              <li>
                <button type="button" onClick={() => navigate('combos', '/combos')} className="hover:text-white">
                  3 &amp; 4 Product Combos
                </button>
              </li>
              <li>
                <button type="button" onClick={() => setScannerOpen(true)} className="hover:text-white">
                  Barcode Scanner
                </button>
              </li>
              <li>
                <button type="button" onClick={() => openModelCompatibility(1)} className="hover:text-white">
                  Compatibility Finder
                </button>
              </li>
              <li>
                <button type="button" onClick={() => navigate('orders', '/orders')} className="hover:text-white">
                  Track Order
                </button>
              </li>
            </ul>
          </div>

          <div className="space-y-2 text-xs">
            <div className="font-semibold text-white">Popular Models</div>
            <ul className="space-y-1.5">
              <li>
                <button type="button" onClick={() => openModelCompatibility(1)} className="hover:text-white">
                  Samsung Galaxy A15
                </button>
              </li>
              <li>
                <button type="button" onClick={() => openModelCompatibility(2)} className="hover:text-white">
                  Samsung Galaxy S24 Ultra
                </button>
              </li>
              <li>
                <button type="button" onClick={() => openModelCompatibility(4)} className="hover:text-white">
                  Apple iPhone 15 Pro Max
                </button>
              </li>
              <li>
                <button type="button" onClick={() => openModelCompatibility(6)} className="hover:text-white">
                  Redmi Note 13
                </button>
              </li>
            </ul>
          </div>

          <div className="space-y-2 text-xs">
            <div className="font-semibold text-white">Company &amp; Operations</div>
            <ul className="space-y-1.5">
              <li>
                <button type="button" onClick={() => navigate('about', '/about')} className="hover:text-white">
                  About Us
                </button>
              </li>
              <li>
                <button type="button" onClick={() => navigate('contact', '/contact')} className="hover:text-white">
                  Contact Support
                </button>
              </li>
              <li>
                <button type="button" onClick={() => navigate('admin', '/admin')} className="text-orange-400 hover:text-orange-300">
                  Admin Dashboard
                </button>
              </li>
            </ul>
          </div>
        </div>

        <div className="border-t border-slate-800/80 px-4 py-4 text-center text-[11px] text-slate-500">
          © {new Date().getFullYear()} MobileMart. Sample barcodes are marked for testing and verification.
        </div>
      </footer>

      {/* Modals & Drawers */}
      <BarcodeScannerModal
        isOpen={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onAddProduct={(pid) => handleAddProductToCart(pid, 1)}
        onBuyNowProduct={(pid) => handleBuyNowProduct(pid, 1)}
        onAddCombo={handleAddComboToCart}
        onSelectProduct={openProductDetails}
        onSelectModel={openModelCompatibility}
      />

      <CartDrawer
        isOpen={cartOpen}
        onClose={() => setCartOpen(false)}
        cart={cart}
        onUpdateQty={handleUpdateCartQty}
        onRemoveItem={handleRemoveCartItem}
        onCheckout={() => navigate('checkout', '/checkout')}
      />

      {voiceOpen && (
        <Suspense fallback={null}>
          <VoiceAssistantModal
            onClose={() => setVoiceOpen(false)}
            currentProductId={view === 'product-details' ? selectedProductId : null}
            onCartUpdated={(updatedCart) => {
              setCart(updatedCart);
            }}
            onApplyProductSearch={(filters: NonNullable<VoiceUiAction['filters']>) => {
              setSearchInput(filters.q || '');
              setFilterCategory(filters.category || '');
              setFilterBrand(filters.brand || '');
              setFilterMinPrice(filters.minPrice || '');
              setFilterMaxPrice(filters.maxPrice || '');
              setFilterInStock(Boolean(filters.inStock));
              setFilterOriginalOnly(false);
              setFilterItemType(filters.itemType || 'accessory');
              setSortOrder(filters.sort || 'featured');
              navigate('products', '/products');
            }}
            onOpenProduct={(pid) => openProductDetails(pid)}
            onOpenCart={() => setCartOpen(true)}
            onOpenCheckout={() => navigate('checkout', '/checkout')}
          />
        </Suspense>
      )}

      {toast && (
        <div className="fixed right-5 bottom-5 z-50 rounded-xl bg-[#0B132B] px-4 py-3 text-xs font-semibold text-white shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}
