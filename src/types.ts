export interface Category {
  id: number;
  name: string;
  slug: string;
  description: string;
  display_order: number;
  product_count?: number;
}

export interface Brand {
  id: number;
  name: string;
  is_phone_oem: number;
  product_count?: number;
}

export interface Product {
  id: number;
  name: string;
  brandId: number;
  brandName: string;
  modelNumber: string;
  barcode: string;
  isTestBarcode: boolean;
  categoryId: number;
  categoryName: string;
  categorySlug: string;
  description: string;
  specifications: Record<string, string>;
  price: number;
  stockQuantity: number;
  inStock: boolean;
  image: string;
  itemType: 'accessory' | 'phone';
  isOriginalBrand: boolean;
  linkedMobileModelId: number | null;
  isFeatured: boolean;
  isBestseller: boolean;
  rating: number;
  reviewCount: number;
  createdAt: string;
  verificationSource?: string;
  compatibilityNotes?: string;
}

export interface MobileBrand {
  id: number;
  name: string;
  model_count?: number;
}

export interface MobileModel {
  id: number;
  mobile_brand_id: number;
  mobile_brand_name: string;
  model_name: string;
  model_code: string;
  release_year: number;
  dimensions_mm: string;
  screen_size_in: string;
  connector_type: string;
  max_charging_watts: number;
  wireless_charging: string;
  audio_jack: number;
}

export interface ComboItem {
  productId: number;
  name: string;
  brandName: string;
  modelNumber: string;
  barcode: string;
  categoryName: string;
  categorySlug: string;
  price: number;
  quantity: number;
  stockQuantity: number;
  image: string;
  isOriginalBrand: boolean;
}

export interface ComboBundle {
  id: number;
  name: string;
  mobileModelId: number;
  modelName: string;
  description: string;
  discountPercent: number;
  discountAmount: number;
  regularTotal: number;
  finalPrice: number;
  availableStock: number;
  items: ComboItem[];
}

export interface CompatibilityBreakdown {
  mobileModel: {
    id: number;
    mobileBrandId: number;
    mobileBrandName: string;
    modelName: string;
    modelCode: string;
    releaseYear: number;
    dimensionsMm: string;
    screenSizeIn: string;
    connectorType: string;
    maxChargingWatts: number;
    wirelessCharging: string;
    audioJack: boolean;
  };
  originalAccessories: Product[];
  thirdPartyAccessories: Product[];
  unverifiedCount: number;
  combos: ComboBundle[];
}

export interface CompatibleModelRef {
  id: number;
  model_name: string;
  model_code: string;
  mobile_brand_name: string;
  verification_source: string;
  notes: string;
}

export interface CartItem {
  cartItemId: number;
  itemKind: 'product' | 'bundle';
  productId: number | null;
  bundleId: number | null;
  name: string;
  subtitle: string;
  image: string;
  unitPrice: number;
  regularPrice: number;
  quantity: number;
  maxStock: number;
  lineTotal: number;
  bundleItems?: Array<{
    name: string;
    brandName: string;
    price: number;
    image: string;
    modelNumber: string;
  }>;
}

export interface CartState {
  items: CartItem[];
  itemCount: number;
  subtotal: number;
  savings: number;
  grandTotal: number;
}

export interface CustomerUser {
  id: number;
  fullName: string;
  email: string;
  phone: string;
  defaultAddress: string;
}

export interface OrderItem {
  id: number;
  order_id: number;
  item_kind: 'product' | 'bundle';
  product_id: number | null;
  bundle_id: number | null;
  item_name: string;
  unit_price: number;
  quantity: number;
  line_total: number;
}

export interface OrderRecord {
  id: number;
  order_number: string;
  user_id: number | null;
  customer_name: string;
  phone: string;
  delivery_address: string;
  payment_method: string;
  payment_status: string;
  subtotal: number;
  discount_total: number;
  total_amount: number;
  status: 'Pending' | 'Confirmed' | 'Shipped' | 'Delivered' | 'Cancelled';
  created_at: string;
  items?: OrderItem[];
}
