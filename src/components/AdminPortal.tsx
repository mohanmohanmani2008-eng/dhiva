import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Check,
  Edit3,
  Layers,
  Lock,
  LogOut,
  Package,
  Plus,
  Printer,
  ScanBarcode,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import type { Category, MobileBrand, MobileModel, OrderRecord, Product } from '../types.ts';
import { apiFetch, formatPrice, getAdminToken, setAdminToken } from '../lib/api.ts';
import { BarcodeGraphic } from './BarcodeGraphic.tsx';
import { ProductVisual } from './ProductVisual.tsx';

type AdminTab =
  | 'dashboard'
  | 'products'
  | 'barcodes'
  | 'compatibility'
  | 'combos'
  | 'orders'
  | 'customers';

interface AdminStats {
  totalProducts: number;
  totalCustomers: number;
  totalOrders: number;
  totalSales: number;
  lowStockCount: number;
  pendingCompatibilityCount: number;
}

interface CompatRecord {
  id: number;
  mobile_model_id: number;
  product_id: number;
  compatibility_status: 'compatible' | 'incompatible' | 'unverified';
  verification_source: string;
  notes: string;
  admin_approved: number;
  model_name: string;
  model_code: string;
  mobile_brand_name: string;
  product_name: string;
  model_number: string;
  is_original_brand: number;
  product_brand_name: string;
  category_name: string;
}

interface AdminCombo {
  id: number;
  name: string;
  mobile_model_id: number;
  model_name: string;
  mobile_brand_name: string;
  description: string;
  discount_percent: number;
  is_active: number;
  regularTotal: number;
  finalPrice: number;
  items: Array<{
    product_id: number;
    quantity: number;
    name: string;
    price: number;
    stock_quantity: number;
    brand_name: string;
  }>;
}

interface CustomerRow {
  id: number;
  full_name: string;
  email: string;
  phone: string;
  default_address: string;
  created_at: string;
  order_count: number;
  total_spent: number;
}

export function AdminPortal({ onExitToStore }: { onExitToStore: () => void }) {
  const [authed, setAuthed] = useState(Boolean(getAdminToken()));
  const [hasAdminAccount, setHasAdminAccount] = useState<boolean | null>(null);
  const [envConfigured, setEnvConfigured] = useState(false);

  // Auth form states
  const [username, setUsername] = useState('admin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  // Admin workspace states
  const [activeTab, setActiveTab] = useState<AdminTab>('dashboard');
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [lowStock, setLowStock] = useState<Product[]>([]);
  const [recentOrders, setRecentOrders] = useState<OrderRecord[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [mobileBrands, setMobileBrands] = useState<MobileBrand[]>([]);
  const [mobileModels, setMobileModels] = useState<MobileModel[]>([]);
  const [compatRecords, setCompatRecords] = useState<CompatRecord[]>([]);
  const [combos, setCombos] = useState<AdminCombo[]>([]);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [barcodeSearch, setBarcodeSearch] = useState('');

  // Product Form Modal
  const [editingProduct, setEditingProduct] = useState<Partial<Product> | null>(null);
  const [prodSpecText, setProdSpecText] = useState('');
  const [prodError, setProdError] = useState<string | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);

  // Mobile Model Form
  const [newBrandName, setNewBrandName] = useState('');
  const [newModelForm, setNewModelForm] = useState({
    mobileBrandId: '',
    modelName: '',
    modelCode: '',
    dimensionsMm: '',
    screenSizeIn: '',
    connectorType: 'USB-C',
    maxChargingWatts: '25',
    wirelessCharging: 'No',
    audioJack: false,
  });

  // Compatibility Form
  const [newCompat, setNewCompat] = useState({
    mobileModelId: '',
    productId: '',
    compatibilityStatus: 'compatible' as 'compatible' | 'incompatible' | 'unverified',
    verificationSource: 'Admin Fit-Check',
    notes: '',
    adminApproved: true,
  });

  // Combo Form
  const [newCombo, setNewCombo] = useState({
    name: '',
    mobileModelId: '',
    description: '',
    discountPercent: '10',
    productIds: [] as number[],
  });

  const [actionBanner, setActionBanner] = useState<string | null>(null);

  const flashBanner = (msg: string) => {
    setActionBanner(msg);
    setTimeout(() => setActionBanner(null), 3500);
  };

  useEffect(() => {
    apiFetch<{ hasAdminAccount: boolean; envPasscodeConfigured: boolean }>('/api/admin/status', {
      authMode: 'none',
    })
      .then((d) => {
        setHasAdminAccount(d.hasAdminAccount);
        setEnvConfigured(d.envPasscodeConfigured);
      })
      .catch(() => setHasAdminAccount(true));
  }, []);

  const loadAllAdminData = useCallback(async () => {
    if (!getAdminToken()) return;
    try {
      const [dash, prodRes, mbRes, mmRes, compRes, comboRes, ordRes, custRes] = await Promise.all([
        apiFetch<{
          stats: AdminStats;
          lowStockProducts: Product[];
          recentOrders: OrderRecord[];
        }>('/api/admin/dashboard', { authMode: 'admin' }),
        apiFetch<{ products: Product[]; categories: Category[] }>('/api/admin/products', {
          authMode: 'admin',
        }),
        apiFetch<{ brands: MobileBrand[] }>('/api/mobile-brands', { authMode: 'none' }),
        apiFetch<{ models: MobileModel[] }>('/api/mobile-models', { authMode: 'none' }),
        apiFetch<{ records: CompatRecord[] }>('/api/admin/compatibility', { authMode: 'admin' }),
        apiFetch<{ combos: AdminCombo[] }>('/api/admin/combos', { authMode: 'admin' }),
        apiFetch<{ orders: OrderRecord[] }>('/api/admin/orders', { authMode: 'admin' }),
        apiFetch<{ customers: CustomerRow[] }>('/api/admin/customers', { authMode: 'admin' }),
      ]);

      setStats(dash.stats);
      setLowStock(dash.lowStockProducts);
      setRecentOrders(dash.recentOrders);
      setProducts(prodRes.products);
      setCategories(prodRes.categories);
      setMobileBrands(mbRes.brands);
      setMobileModels(mmRes.models);
      setCompatRecords(compRes.records);
      setCombos(comboRes.combos);
      setOrders(ordRes.orders);
      setCustomers(custRes.customers);
    } catch {
      setAdminToken(null);
      setAuthed(false);
    }
  }, []);

  useEffect(() => {
    if (authed) {
      void loadAllAdminData();
    }
  }, [authed, loadAllAdminData]);

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthLoading(true);
    try {
      const res = await apiFetch<{ token: string }>('/api/admin/bootstrap', {
        method: 'POST',
        authMode: 'none',
        body: JSON.stringify({ username, email, password }),
      });
      setAdminToken(res.token);
      setHasAdminAccount(true);
      setAuthed(true);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Admin setup failed.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthLoading(true);
    try {
      const res = await apiFetch<{ token: string }>('/api/admin/login', {
        method: 'POST',
        authMode: 'none',
        body: JSON.stringify({ identifier: email, password }),
      });
      setAdminToken(res.token);
      setAuthed(true);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Invalid credentials.');
    } finally {
      setAuthLoading(false);
    }
  };

  const openNewProductModal = () => {
    setProdError(null);
    setEditingProduct({
      name: '',
      brandName: 'Samsung',
      modelNumber: '',
      barcode: '',
      categoryId: categories[0]?.id || 1,
      description: '',
      price: 19.99,
      stockQuantity: 25,
      image: '',
      itemType: 'accessory',
      isOriginalBrand: false,
      isTestBarcode: true,
      isFeatured: false,
      isBestseller: false,
    });
    setProdSpecText('Output: 25W USB-C\nWarranty: 1 Year');
  };

  const openEditProductModal = (p: Product) => {
    setProdError(null);
    setEditingProduct({ ...p });
    setProdSpecText(
      Object.entries(p.specifications || {})
        .map(([k, v]) => `${k}: ${v}`)
        .join('\n')
    );
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !editingProduct) return;
    setUploadingImage(true);
    setProdError(null);
    try {
      const form = new FormData();
      form.append('image', file);
      const res = await apiFetch<{ url: string }>('/api/admin/upload', {
        method: 'POST',
        authMode: 'admin',
        body: form,
      });
      setEditingProduct((prev) => (prev ? { ...prev, image: res.url } : null));
    } catch (err) {
      setProdError(err instanceof Error ? err.message : 'Image upload failed.');
    } finally {
      setUploadingImage(false);
      e.target.value = '';
    }
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;
    setProdError(null);

    const specs: Record<string, string> = {};
    for (const line of prodSpecText.split('\n')) {
      const idx = line.indexOf(':');
      if (idx > 0) {
        const k = line.slice(0, idx).trim();
        const v = line.slice(idx + 1).trim();
        if (k && v) specs[k] = v;
      }
    }

    const payload = {
      ...editingProduct,
      specifications: specs,
    };

    try {
      if (editingProduct.id) {
        await apiFetch(`/api/admin/products/${editingProduct.id}`, {
          method: 'PUT',
          authMode: 'admin',
          body: JSON.stringify(payload),
        });
        flashBanner('Product updated.');
      } else {
        await apiFetch('/api/admin/products', {
          method: 'POST',
          authMode: 'admin',
          body: JSON.stringify(payload),
        });
        flashBanner('Product created.');
      }
      setEditingProduct(null);
      await loadAllAdminData();
    } catch (err) {
      setProdError(err instanceof Error ? err.message : 'Failed to save product.');
    }
  };

  const handleDeleteProduct = async (id: number) => {
    await apiFetch(`/api/admin/products/${id}`, { method: 'DELETE', authMode: 'admin' });
    flashBanner('Product deleted.');
    await loadAllAdminData();
  };

  const handleCompatUpdate = async (
    rec: CompatRecord,
    status: 'compatible' | 'incompatible',
    approved: boolean
  ) => {
    await apiFetch(`/api/admin/compatibility/${rec.id}`, {
      method: 'PUT',
      authMode: 'admin',
      body: JSON.stringify({
        compatibilityStatus: status,
        adminApproved: approved,
        verificationSource: rec.verification_source || 'Admin Review',
        notes: rec.notes,
      }),
    });
    flashBanner(approved ? 'Compatibility approved.' : 'Compatibility rejected.');
    await loadAllAdminData();
  };

  const handleAddCompat = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/admin/compatibility', {
      method: 'POST',
      authMode: 'admin',
      body: JSON.stringify({
        mobileModelId: Number(newCompat.mobileModelId),
        productId: Number(newCompat.productId),
        compatibilityStatus: newCompat.compatibilityStatus,
        verificationSource: newCompat.verificationSource,
        notes: newCompat.notes,
        adminApproved: newCompat.adminApproved,
      }),
    });
    setNewCompat((p) => ({ ...p, notes: '' }));
    flashBanner('Compatibility entry saved.');
    await loadAllAdminData();
  };

  const handleAddMobileModel = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/admin/mobile-models', {
      method: 'POST',
      authMode: 'admin',
      body: JSON.stringify({
        mobileBrandId: Number(newModelForm.mobileBrandId),
        modelName: newModelForm.modelName,
        modelCode: newModelForm.modelCode,
        dimensionsMm: newModelForm.dimensionsMm,
        screenSizeIn: newModelForm.screenSizeIn,
        connectorType: newModelForm.connectorType,
        maxChargingWatts: Number(newModelForm.maxChargingWatts),
        wirelessCharging: newModelForm.wirelessCharging,
        audioJack: newModelForm.audioJack,
      }),
    });
    setNewModelForm((p) => ({ ...p, modelName: '', modelCode: '' }));
    flashBanner('Mobile model added.');
    await loadAllAdminData();
  };

  const handleCreateCombo = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/admin/combos', {
      method: 'POST',
      authMode: 'admin',
      body: JSON.stringify({
        name: newCombo.name,
        mobileModelId: Number(newCombo.mobileModelId),
        description: newCombo.description,
        discountPercent: Number(newCombo.discountPercent),
        productIds: newCombo.productIds,
      }),
    });
    setNewCombo({
      name: '',
      mobileModelId: '',
      description: '',
      discountPercent: '10',
      productIds: [],
    });
    flashBanner('Combo bundle created.');
    await loadAllAdminData();
  };

  const handleOrderStatus = async (orderId: number, status: string) => {
    await apiFetch(`/api/admin/orders/${orderId}/status`, {
      method: 'PUT',
      authMode: 'admin',
      body: JSON.stringify({ status }),
    });
    flashBanner(`Order updated to ${status}.`);
    await loadAllAdminData();
  };

  // ==================== ADMIN LOGIN / FIRST-RUN SETUP ====================
  if (!authed) {
    const showFirstRunSetup = hasAdminAccount === false && !envConfigured;
    return (
      <div className="mx-auto max-w-md px-4 py-14">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-xs">
          <div className="mb-6 flex items-center gap-3">
            <img
              src="/assets/aistudio/17db9a17-cd66-45ae-b485-a57db7232e2d_9c3b096b.jpg"
              alt="MobileMart Logo"
              className="h-11 w-11 shrink-0 rounded-xl border border-slate-200 bg-white object-contain p-0.5"
            />
            <div>
              <h1 className="text-xl font-bold text-slate-900">
                {showFirstRunSetup ? 'Claim Admin Account' : 'Admin Dashboard Login'}
              </h1>
              <p className="text-xs text-slate-500">
                {showFirstRunSetup
                  ? 'First-run setup: create the initial MobileMart administrator credential.'
                  : 'Authorized administrators only.'}
              </p>
            </div>
          </div>

          <form
            onSubmit={showFirstRunSetup ? handleBootstrap : handleAdminLogin}
            className="space-y-4"
          >
            {showFirstRunSetup && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Admin Username
                </label>
                <input
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm"
                />
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {showFirstRunSetup ? 'Admin Email' : 'Admin Email or Username'}
              </label>
              <input
                required={!envConfigured}
                type={showFirstRunSetup ? 'email' : 'text'}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@mobilemart.store"
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {showFirstRunSetup ? 'Choose Strong Password (min 8 chars)' : 'Admin Password'}
              </label>
              <input
                required
                minLength={showFirstRunSetup ? 8 : 1}
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm"
              />
            </div>

            {authError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {authError}
              </div>
            )}

            <button
              type="submit"
              disabled={authLoading}
              className="w-full rounded-xl bg-[#0B132B] px-5 py-3 text-sm font-semibold text-white hover:bg-orange-600"
            >
              {authLoading
                ? 'Verifying...'
                : showFirstRunSetup
                  ? 'Initialize Admin Access'
                  : 'Sign In to Admin'}
            </button>
          </form>

          <button
            type="button"
            onClick={onExitToStore}
            className="mt-4 w-full text-center text-xs font-medium text-slate-500 hover:text-slate-900"
          >
            Return to Storefront
          </button>
        </div>
      </div>
    );
  }

  const barcodeFilteredProducts = products.filter((p) => {
    const q = barcodeSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      p.barcode.toLowerCase().includes(q) ||
      p.name.toLowerCase().includes(q) ||
      p.modelNumber.toLowerCase().includes(q)
    );
  });

  // ==================== AUTHENTICATED ADMIN DASHBOARD ====================
  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Top Admin Header */}
      <div className="no-print mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div className="flex items-center gap-3">
          <img
            src="/assets/aistudio/17db9a17-cd66-45ae-b485-a57db7232e2d_9c3b096b.jpg"
            alt="MobileMart Logo"
            className="h-11 w-11 shrink-0 rounded-xl border border-slate-200 bg-white object-contain p-0.5"
          />
          <div>
            <div className="text-xs font-semibold text-orange-600 uppercase">
              MobileMart Operations
            </div>
            <h1 className="text-2xl font-bold text-slate-900">Admin Management Portal</h1>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onExitToStore}
            className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            View Storefront
          </button>
          <button
            type="button"
            onClick={() => {
              void apiFetch('/api/admin/logout', { method: 'POST', authMode: 'admin' }).catch(() => {});
              setAdminToken(null);
              setAuthed(false);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B132B] px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="no-print mb-6 flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-slate-100 p-1.5">
        {(
          [
            ['dashboard', 'Overview', BarChart3],
            ['products', 'Products & Stock', Package],
            ['barcodes', 'Barcode Labels', ScanBarcode],
            ['compatibility', 'Compatibility & Models', Smartphone],
            ['combos', 'Combos & Discounts', Layers],
            ['orders', 'Orders', ShoppingBag],
            ['customers', 'Customers', Users],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => setActiveTab(key)}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              activeTab === key
                ? 'bg-white text-[#0B132B] shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        ))}
      </div>

      {actionBanner && (
        <div className="no-print mb-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">
          {actionBanner}
        </div>
      )}

      {/* TAB 1: OVERVIEW */}
      {activeTab === 'dashboard' && stats && (
        <div className="space-y-8">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {[
              ['Total Products', String(stats.totalProducts)],
              ['Total Customers', String(stats.totalCustomers)],
              ['Total Orders', String(stats.totalOrders)],
              ['Total Sales', formatPrice(stats.totalSales)],
              ['Low Stock Alerts', String(stats.lowStockCount)],
            ].map(([label, val]) => (
              <div
                key={label}
                className="rounded-xl border border-slate-200 bg-white p-5"
              >
                <div className="text-xs font-medium text-slate-500">{label}</div>
                <div className="mt-2 font-mono text-2xl font-bold text-[#0B132B] tabular-nums">
                  {val}
                </div>
              </div>
            ))}
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <h2 className="mb-4 text-sm font-bold text-slate-900">
                Low Stock Products (&le; 15 units)
              </h2>
              <div className="divide-y divide-slate-100 text-xs">
                {lowStock.map((p) => (
                  <div key={p.id} className="flex items-center justify-between py-2.5">
                    <div>
                      <div className="font-semibold text-slate-900">{p.name}</div>
                      <div className="font-mono text-slate-500">{p.barcode}</div>
                    </div>
                    <span className="font-mono font-bold text-orange-600 tabular-nums">
                      {p.stockQuantity} left
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <h2 className="mb-4 text-sm font-bold text-slate-900">Recent Orders</h2>
              {recentOrders.length === 0 ? (
                <p className="text-xs text-slate-500">No orders placed yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 text-xs">
                  {recentOrders.map((o) => (
                    <div key={o.id} className="flex items-center justify-between py-2.5">
                      <div>
                        <div className="font-mono font-semibold text-slate-900">
                          {o.order_number}
                        </div>
                        <div className="text-slate-500">{o.customer_name}</div>
                      </div>
                      <div className="text-right">
                        <div className="font-mono font-bold text-[#0B132B] tabular-nums">
                          {formatPrice(o.total_amount)}
                        </div>
                        <div className="text-[11px] text-blue-700">{o.status}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: PRODUCTS */}
      {activeTab === 'products' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-bold text-slate-900">
              Catalog &amp; Inventory ({products.length} items)
            </h2>
            <button
              type="button"
              onClick={openNewProductModal}
              className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700"
            >
              <Plus className="h-4 w-4" />
              Add Product
            </button>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">Product</th>
                  <th className="px-4 py-3 font-semibold">Category</th>
                  <th className="px-4 py-3 font-semibold">Barcode</th>
                  <th className="px-4 py-3 font-semibold">Price</th>
                  <th className="px-4 py-3 font-semibold">Stock</th>
                  <th className="px-4 py-3 font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {products.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/60">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg border border-slate-200">
                          <ProductVisual
                            src={p.image}
                            alt={p.name}
                            categorySlug={p.categorySlug}
                            itemType={p.itemType}
                            className="h-full w-full"
                          />
                        </div>
                        <div>
                          <div className="font-semibold text-slate-900">{p.name}</div>
                          <div className="text-[11px] text-slate-500">
                            {p.brandName} · {p.modelNumber}{' '}
                            {p.isOriginalBrand ? '· OEM Original' : ''}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{p.categoryName}</td>
                    <td className="px-4 py-3 font-mono text-slate-800">{p.barcode}</td>
                    <td className="px-4 py-3 font-mono font-semibold tabular-nums">
                      {formatPrice(p.price)}
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums">{p.stockQuantity}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openEditProductModal(p)}
                          className="rounded p-1.5 text-slate-600 hover:bg-slate-100 hover:text-blue-700"
                          aria-label={`Edit ${p.name}`}
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteProduct(p.id)}
                          className="rounded p-1.5 text-slate-600 hover:bg-red-50 hover:text-red-600"
                          aria-label={`Delete ${p.name}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: BARCODE MANAGEMENT & PRINTABLE LABELS */}
      {activeTab === 'barcodes' && (
        <div className="space-y-5">
          <div className="no-print flex flex-wrap items-center justify-between gap-3">
            <input
              type="text"
              value={barcodeSearch}
              onChange={(e) => setBarcodeSearch(e.target.value)}
              placeholder="Search barcode, SKU, or product name..."
              className="w-full max-w-sm rounded-lg border border-slate-300 px-3.5 py-2 text-xs"
            />
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 rounded-lg bg-[#0B132B] px-4 py-2 text-xs font-semibold text-white hover:bg-orange-600"
            >
              <Printer className="h-4 w-4" />
              Print Barcode Labels
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {barcodeFilteredProducts.map((p) => (
              <div
                key={p.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4"
              >
                <div className="mb-2">
                  <div className="text-xs font-bold text-slate-900">{p.name}</div>
                  <div className="text-[11px] text-slate-500">
                    {p.brandName} · {p.modelNumber} · {formatPrice(p.price)}
                  </div>
                </div>
                <BarcodeGraphic value={p.barcode} height={40} width={1.5} />
                <div className="no-print mt-2 flex items-center justify-between border-t border-slate-100 pt-2 text-[11px] text-slate-500">
                  <span>{p.isTestBarcode ? 'Sample Test Barcode' : 'Verified SKU'}</span>
                  <button
                    type="button"
                    onClick={() => openEditProductModal(p)}
                    className="font-semibold text-blue-700 hover:underline"
                  >
                    Edit Barcode
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: COMPATIBILITY & MOBILE MODELS */}
      {activeTab === 'compatibility' && (
        <div className="space-y-8">
          {/* Add Brand & Mobile Model */}
          <div className="grid gap-6 lg:grid-cols-12">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiFetch('/api/admin/mobile-brands', {
                  method: 'POST',
                  authMode: 'admin',
                  body: JSON.stringify({ name: newBrandName }),
                });
                setNewBrandName('');
                flashBanner('Mobile brand added.');
                await loadAllAdminData();
              }}
              className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-4"
            >
              <h3 className="text-sm font-bold text-slate-900">Add Mobile Brand</h3>
              <input
                required
                value={newBrandName}
                onChange={(e) => setNewBrandName(e.target.value)}
                placeholder="e.g. OnePlus"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <button
                type="submit"
                className="w-full rounded-lg bg-[#0B132B] px-4 py-2 text-xs font-semibold text-white"
              >
                Add Brand
              </button>
            </form>

            <form
              onSubmit={handleAddMobileModel}
              className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-8"
            >
              <h3 className="text-sm font-bold text-slate-900">Add Exact Mobile Model</h3>
              <div className="grid gap-3 sm:grid-cols-3">
                <select
                  required
                  value={newModelForm.mobileBrandId}
                  onChange={(e) =>
                    setNewModelForm((p) => ({ ...p, mobileBrandId: e.target.value }))
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                >
                  <option value="">Select Brand</option>
                  {mobileBrands.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
                <input
                  required
                  value={newModelForm.modelName}
                  onChange={(e) =>
                    setNewModelForm((p) => ({ ...p, modelName: e.target.value }))
                  }
                  placeholder="Model Name (e.g. Samsung Galaxy A55)"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <input
                  value={newModelForm.modelCode}
                  onChange={(e) =>
                    setNewModelForm((p) => ({ ...p, modelCode: e.target.value }))
                  }
                  placeholder="Model Code (SM-A556E)"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <input
                  value={newModelForm.dimensionsMm}
                  onChange={(e) =>
                    setNewModelForm((p) => ({ ...p, dimensionsMm: e.target.value }))
                  }
                  placeholder="Dimensions (161.1 x 77.4 x 8.2 mm)"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <input
                  value={newModelForm.screenSizeIn}
                  onChange={(e) =>
                    setNewModelForm((p) => ({ ...p, screenSizeIn: e.target.value }))
                  }
                  placeholder='Screen (6.6")'
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <input
                  type="number"
                  value={newModelForm.maxChargingWatts}
                  onChange={(e) =>
                    setNewModelForm((p) => ({ ...p, maxChargingWatts: e.target.value }))
                  }
                  placeholder="Max Watts (25)"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <button
                type="submit"
                className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700"
              >
                Save Mobile Model
              </button>
            </form>
          </div>

          {/* Add Compatibility Rule */}
          <form
            onSubmit={handleAddCompat}
            className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5"
          >
            <h3 className="text-sm font-bold text-slate-900">Add Product Compatibility Match</h3>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <select
                required
                value={newCompat.mobileModelId}
                onChange={(e) =>
                  setNewCompat((p) => ({ ...p, mobileModelId: e.target.value }))
                }
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              >
                <option value="">Select Mobile Model</option>
                {mobileModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.model_name}
                  </option>
                ))}
              </select>

              <select
                required
                value={newCompat.productId}
                onChange={(e) => setNewCompat((p) => ({ ...p, productId: e.target.value }))}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              >
                <option value="">Select Accessory Product</option>
                {products
                  .filter((p) => p.itemType === 'accessory')
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </select>

              <select
                value={newCompat.compatibilityStatus}
                onChange={(e) =>
                  setNewCompat((p) => ({
                    ...p,
                    compatibilityStatus: e.target.value as 'compatible' | 'incompatible' | 'unverified',
                  }))
                }
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              >
                <option value="compatible">Compatible</option>
                <option value="incompatible">Incompatible</option>
                <option value="unverified">Unverified</option>
              </select>

              <input
                value={newCompat.verificationSource}
                onChange={(e) =>
                  setNewCompat((p) => ({ ...p, verificationSource: e.target.value }))
                }
                placeholder="Verification Source"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />

              <input
                value={newCompat.notes}
                onChange={(e) => setNewCompat((p) => ({ ...p, notes: e.target.value }))}
                placeholder="Fitment notes"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>

            <div className="flex items-center justify-between pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={newCompat.adminApproved}
                  onChange={(e) =>
                    setNewCompat((p) => ({ ...p, adminApproved: e.target.checked }))
                  }
                />
                Approve immediately for customer storefront
              </label>
              <button
                type="submit"
                className="rounded-lg bg-[#0B132B] px-4 py-2 text-xs font-semibold text-white hover:bg-orange-600"
              >
                Save Compatibility Rule
              </button>
            </div>
          </form>

          {/* Compatibility Approval Queue */}
          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">Mobile Model</th>
                  <th className="px-4 py-3 font-semibold">Accessory</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Approval</th>
                  <th className="px-4 py-3 font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {compatRecords.map((rec) => (
                  <tr key={rec.id}>
                    <td className="px-4 py-3 font-semibold text-slate-900">{rec.model_name}</td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{rec.product_name}</div>
                      <div className="text-[11px] text-slate-500">
                        {rec.verification_source} · {rec.notes}
                      </div>
                    </td>
                    <td className="px-4 py-3 capitalize">{rec.compatibility_status}</td>
                    <td className="px-4 py-3">
                      {rec.admin_approved ? (
                        <span className="font-semibold text-emerald-700">Approved</span>
                      ) : (
                        <span className="font-semibold text-amber-700">Pending Review</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleCompatUpdate(rec, 'compatible', true)}
                          className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                        >
                          <Check className="h-3 w-3" />
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCompatUpdate(rec, 'incompatible', false)}
                          className="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          Reject
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: COMBOS */}
      {activeTab === 'combos' && (
        <div className="space-y-6">
          <form
            onSubmit={handleCreateCombo}
            className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6"
          >
            <h2 className="text-sm font-bold text-slate-900">Create Accessory Combo Offer</h2>
            <div className="grid gap-3 sm:grid-cols-3">
              <input
                required
                value={newCombo.name}
                onChange={(e) => setNewCombo((p) => ({ ...p, name: e.target.value }))}
                placeholder="Combo Name"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <select
                required
                value={newCombo.mobileModelId}
                onChange={(e) => setNewCombo((p) => ({ ...p, mobileModelId: e.target.value }))}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              >
                <option value="">Target Mobile Model</option>
                {mobileModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.model_name}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={0}
                max={80}
                value={newCombo.discountPercent}
                onChange={(e) => setNewCombo((p) => ({ ...p, discountPercent: e.target.value }))}
                placeholder="Discount %"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>

            <input
              value={newCombo.description}
              onChange={(e) => setNewCombo((p) => ({ ...p, description: e.target.value }))}
              placeholder="Combo description"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />

            <div>
              <div className="mb-2 text-xs font-semibold text-slate-700">
                Select Accessories to Bundle (minimum 2):
              </div>
              <div className="grid max-h-48 gap-2 overflow-y-auto rounded-xl border border-slate-200 p-3 sm:grid-cols-2 lg:grid-cols-3">
                {products
                  .filter((p) => p.itemType === 'accessory')
                  .map((p) => {
                    const checked = newCombo.productIds.includes(p.id);
                    return (
                      <label
                        key={p.id}
                        className="flex cursor-pointer items-center gap-2 text-xs text-slate-700"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setNewCombo((prev) => ({
                              ...prev,
                              productIds: e.target.checked
                                ? [...prev.productIds, p.id]
                                : prev.productIds.filter((x) => x !== p.id),
                            }))
                          }
                        />
                        <span className="truncate">
                          {p.name} ({formatPrice(p.price)})
                        </span>
                      </label>
                    );
                  })}
              </div>
            </div>

            <button
              type="submit"
              className="rounded-lg bg-orange-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-orange-700"
            >
              Create Combo Offer
            </button>
          </form>

          <div className="grid gap-4 md:grid-cols-2">
            {combos.map((c) => (
              <div
                key={c.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 text-xs"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-bold text-slate-900">{c.name}</div>
                      <div className="text-slate-500">{c.model_name}</div>
                    </div>
                    <span className="font-mono font-bold text-orange-600">
                      -{c.discount_percent}%
                    </span>
                  </div>
                  <ul className="mt-3 space-y-1 text-slate-600">
                    {c.items.map((it) => (
                      <li key={it.product_id}>
                        · {it.name} ({formatPrice(it.price)})
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                  <div>
                    <span className="font-mono text-sm font-bold text-[#0B132B]">
                      {formatPrice(c.finalPrice)}
                    </span>{' '}
                    <span className="font-mono text-slate-400 line-through">
                      {formatPrice(c.regularTotal)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiFetch(`/api/admin/combos/${c.id}`, {
                        method: 'DELETE',
                        authMode: 'admin',
                      });
                      flashBanner('Combo deleted.');
                      await loadAllAdminData();
                    }}
                    className="text-red-600 hover:underline"
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 6: ORDERS */}
      {activeTab === 'orders' && (
        <div className="space-y-4">
          <h2 className="text-base font-bold text-slate-900">All Orders ({orders.length})</h2>
          {orders.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-8 text-center text-xs text-slate-500">
              No customer orders yet.
            </div>
          ) : (
            <div className="space-y-3">
              {orders.map((o) => (
                <div
                  key={o.id}
                  className="rounded-xl border border-slate-200 bg-white p-5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <span className="font-mono text-sm font-bold text-slate-900">
                        {o.order_number}
                      </span>
                      <span className="ml-3 text-slate-600">
                        {o.customer_name} · {o.phone}
                      </span>
                      <div className="mt-1 text-slate-500">{o.delivery_address}</div>
                    </div>

                    <div className="flex items-center gap-3">
                      <span className="font-mono text-sm font-bold text-[#0B132B]">
                        {formatPrice(o.total_amount)}
                      </span>
                      <select
                        value={o.status}
                        onChange={(e) => handleOrderStatus(o.id, e.target.value)}
                        className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold"
                      >
                        {['Pending', 'Confirmed', 'Shipped', 'Delivered', 'Cancelled'].map(
                          (st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          )
                        )}
                      </select>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 7: CUSTOMERS */}
      {activeTab === 'customers' && (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-3 font-semibold">Customer</th>
                <th className="px-4 py-3 font-semibold">Email</th>
                <th className="px-4 py-3 font-semibold">Phone</th>
                <th className="px-4 py-3 font-semibold">Orders</th>
                <th className="px-4 py-3 font-semibold">Total Spent</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {customers.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-3 font-semibold text-slate-900">{c.full_name}</td>
                  <td className="px-4 py-3 text-slate-600">{c.email}</td>
                  <td className="px-4 py-3 text-slate-600">{c.phone || '—'}</td>
                  <td className="px-4 py-3 font-mono tabular-nums">{c.order_count}</td>
                  <td className="px-4 py-3 font-mono font-semibold tabular-nums">
                    {formatPrice(c.total_spent)}
                  </td>
                </tr>
              ))}
              {customers.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                    No registered customers yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* ADD / EDIT PRODUCT MODAL */}
      {editingProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#070D1D]/70 p-4">
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="mb-5 flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-lg font-bold text-slate-900">
                {editingProduct.id ? 'Edit Product' : 'Add New Product'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                className="rounded-lg p-1 text-slate-400 hover:text-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="space-y-4 text-xs">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Product Name</label>
                  <input
                    required
                    value={editingProduct.name || ''}
                    onChange={(e) =>
                      setEditingProduct((p) => (p ? { ...p, name: e.target.value } : null))
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Brand</label>
                  <input
                    required
                    value={editingProduct.brandName || ''}
                    onChange={(e) =>
                      setEditingProduct((p) => (p ? { ...p, brandName: e.target.value } : null))
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Model Number</label>
                  <input
                    required
                    value={editingProduct.modelNumber || ''}
                    onChange={(e) =>
                      setEditingProduct((p) => (p ? { ...p, modelNumber: e.target.value } : null))
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Unique Barcode (EAN-13 / Code 128)
                  </label>
                  <input
                    required
                    value={editingProduct.barcode || ''}
                    onChange={(e) =>
                      setEditingProduct((p) => (p ? { ...p, barcode: e.target.value } : null))
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Category</label>
                  <select
                    value={editingProduct.categoryId || 1}
                    onChange={(e) =>
                      setEditingProduct((p) =>
                        p ? { ...p, categoryId: Number(e.target.value) } : null
                      )
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700">Price (₹)</label>
                    <input
                      required
                      type="number"
                      step="0.01"
                      min={0}
                      value={editingProduct.price ?? 0}
                      onChange={(e) =>
                        setEditingProduct((p) =>
                          p ? { ...p, price: Number(e.target.value) } : null
                        )
                      }
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700">Stock Qty</label>
                    <input
                      required
                      type="number"
                      min={0}
                      value={editingProduct.stockQuantity ?? 0}
                      onChange={(e) =>
                        setEditingProduct((p) =>
                          p ? { ...p, stockQuantity: Number(e.target.value) } : null
                        )
                      }
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">Description</label>
                <textarea
                  rows={2}
                  value={editingProduct.description || ''}
                  onChange={(e) =>
                    setEditingProduct((p) => (p ? { ...p, description: e.target.value } : null))
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Specifications (Key: Value per line)
                </label>
                <textarea
                  rows={3}
                  value={prodSpecText}
                  onChange={(e) => setProdSpecText(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
                />
              </div>

              {/* Image Upload */}
              <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-white px-3 py-2 font-semibold text-slate-700 border border-slate-300 hover:bg-slate-100">
                  <Upload className="h-4 w-4" />
                  {uploadingImage ? 'Uploading...' : 'Upload Product Image'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleImageUpload}
                    className="hidden"
                  />
                </label>
                <input
                  value={editingProduct.image || ''}
                  onChange={(e) =>
                    setEditingProduct((p) => (p ? { ...p, image: e.target.value } : null))
                  }
                  placeholder="Or paste /uploads/... or /src/assets/images/... path"
                  className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2"
                />
              </div>

              <div className="flex flex-wrap gap-4 pt-1">
                <label className="inline-flex items-center gap-2 font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={Boolean(editingProduct.isOriginalBrand)}
                    onChange={(e) =>
                      setEditingProduct((p) =>
                        p ? { ...p, isOriginalBrand: e.target.checked } : null
                      )
                    }
                  />
                  <ShieldCheck className="h-4 w-4 text-blue-600" />
                  Verified Original Manufacturer Accessory
                </label>
                <label className="inline-flex items-center gap-2 font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={Boolean(editingProduct.isFeatured)}
                    onChange={(e) =>
                      setEditingProduct((p) =>
                        p ? { ...p, isFeatured: e.target.checked } : null
                      )
                    }
                  />
                  Featured
                </label>
                <label className="inline-flex items-center gap-2 font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={Boolean(editingProduct.isBestseller)}
                    onChange={(e) =>
                      setEditingProduct((p) =>
                        p ? { ...p, isBestseller: e.target.checked } : null
                      )
                    }
                  />
                  Best Seller
                </label>
              </div>

              {prodError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-700">
                  {prodError}
                </div>
              )}

              <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setEditingProduct(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-orange-600 px-5 py-2 font-semibold text-white hover:bg-orange-700"
                >
                  Save Product
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
