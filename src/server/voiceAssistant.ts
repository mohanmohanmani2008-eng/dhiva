import {
  GoogleGenAI,
  ThinkingLevel,
  Type,
  type Content,
  type FunctionDeclaration,
} from '@google/genai';
import type { DatabaseSync } from 'node:sqlite';

let sharedAi: GoogleGenAI | null = null;
let sharedTtsAi: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('AI service is not configured. Missing GEMINI_API_KEY.');
  }
  if (!sharedAi) {
    sharedAi = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return sharedAi;
}

function getTtsAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('AI service is not configured. Missing GEMINI_API_KEY.');
  }
  if (!sharedTtsAi) {
    sharedTtsAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return sharedTtsAi;
}

function formatGeminiError(err: unknown): Error {
  const raw = err instanceof Error ? err.message : String(err || 'AI service error');
  if (raw.includes('GEMINI_API_KEY')) {
    return new Error('AI voice service is not configured yet. Please set GEMINI_API_KEY in Settings > Secrets.');
  }
  if (raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID')) {
    return new Error('AI API key could not be verified. Please check GEMINI_API_KEY in Settings > Secrets.');
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('"code":429')) {
    return new Error('AI voice quota is currently busy. Please wait a moment and try again.');
  }
  if (raw.includes('503') || raw.includes('UNAVAILABLE') || raw.includes('TIMEOUT')) {
    return new Error('AI assistant is experiencing temporary high demand. Please try again in a few seconds.');
  }
  return new Error('AI voice assistant could not reach the model right now. Please try again.');
}

async function callWithRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await Promise.race([
        fn(),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('TIMEOUT_UPSTREAM')), 22000)
        ),
      ]);
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient =
        msg.includes('503') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('500') ||
        msg.includes('TIMEOUT_UPSTREAM') ||
        msg.includes('ECONNRESET') ||
        msg.includes('fetch failed');
      if (!isTransient || attempt === maxRetries) {
        throw formatGeminiError(err);
      }
      await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
    }
  }
  throw formatGeminiError(lastErr);
}

export interface VoiceProductSummary {
  id: number;
  name: string;
  brandName: string;
  modelNumber: string;
  categoryName: string;
  categorySlug: string;
  price: number;
  stockQuantity: number;
  inStock: boolean;
  image: string;
  itemType: 'accessory' | 'phone';
  isOriginalBrand: boolean;
  rating: number;
  reviewCount: number;
  description: string;
  specifications: Record<string, string>;
}

export interface VoiceUiAction {
  type:
    | 'none'
    | 'show_products'
    | 'show_product'
    | 'show_cart'
    | 'cart_updated'
    | 'confirm_checkout'
    | 'open_checkout';
  productId?: number;
  filters?: {
    q?: string;
    category?: string;
    brand?: string;
    minPrice?: string;
    maxPrice?: string;
    inStock?: boolean;
    sort?: string;
    itemType?: 'accessory' | 'phone' | 'all';
  };
  pendingCartTotal?: number;
  pendingCartCount?: number;
}

export interface VoiceCartItem {
  cartItemId: number;
  itemKind: 'product' | 'bundle';
  productId: number | null;
  bundleId: number | null;
  name: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
}

export interface VoiceCartState {
  items: VoiceCartItem[];
  itemCount: number;
  subtotal: number;
  savings: number;
  grandTotal: number;
}

export interface VoiceChatDeps {
  db: DatabaseSync;
  sessionId?: string;
  userId?: number;
  getCart: () => VoiceCartState;
}

function safeParseSpecs(raw: string): Record<string, string> {
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, string>)
      : {};
  } catch {
    return {};
  }
}

interface RawProductRow {
  id: number;
  name: string;
  brand_name: string;
  model_number: string;
  category_name: string;
  category_slug: string;
  description: string;
  specifications: string;
  price: number;
  stock_quantity: number;
  image: string;
  item_type: 'accessory' | 'phone';
  is_original_brand: number;
  rating: number;
  review_count: number;
}

function mapProduct(row: RawProductRow): VoiceProductSummary {
  return {
    id: row.id,
    name: row.name,
    brandName: row.brand_name,
    modelNumber: row.model_number,
    categoryName: row.category_name,
    categorySlug: row.category_slug,
    price: Number(row.price),
    stockQuantity: Number(row.stock_quantity),
    inStock: Number(row.stock_quantity) > 0,
    image: row.image,
    itemType: row.item_type,
    isOriginalBrand: Boolean(row.is_original_brand),
    rating: Number(row.rating),
    reviewCount: Number(row.review_count),
    description: row.description,
    specifications: safeParseSpecs(row.specifications),
  };
}

const TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'search_products',
    description:
      'Search verified MobileMart products in SQLite database by keyword, color, feature, category, brand, price range, stock availability, itemType, or sort order. Use this before quoting any product, price, or stock.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Search text such as product name, color (e.g. black), feature, or model.',
        },
        categorySlug: {
          type: Type.STRING,
          description:
            'Optional category slug such as mobile-back-covers, chargers-and-adapters, earphones-and-headphones, bluetooth-speakers, power-banks, tempered-glass, smart-watches, mobile-holders, data-cables, mobile-pouches, screen-protectors, other-accessories, smartphones.',
        },
        brand: {
          type: Type.STRING,
          description: 'Optional brand name such as Samsung, Apple, Anker, Boat, Spigen, Portronics.',
        },
        minPrice: { type: Type.NUMBER, description: 'Minimum price in INR.' },
        maxPrice: { type: Type.NUMBER, description: 'Maximum price in INR.' },
        inStockOnly: {
          type: Type.BOOLEAN,
          description: 'Set true when user asks for items currently in stock.',
        },
        itemType: {
          type: Type.STRING,
          description: 'Use "phone" for smartphones/mobile phones, "accessory" for accessories, or "all" for both.',
        },
        sort: {
          type: Type.STRING,
          description: 'Sort order: "featured", "price_asc" (cheapest first), "price_desc", or "rating".',
        },
        limit: {
          type: Type.INTEGER,
          description: 'Max products to return (1-12).',
        },
        showInStorefront: {
          type: Type.BOOLEAN,
          description: 'Set true when user wants to browse/show matching products in the storefront view.',
        },
      },
    },
  },
  {
    name: 'get_product_details',
    description:
      'Retrieve full verified specifications, stock, description, features, and compatible phone models for a specific product by productId or search query.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        productId: { type: Type.INTEGER, description: 'Exact product ID if known.' },
        query: { type: Type.STRING, description: 'Product name or model number if ID is unknown.' },
      },
    },
  },
  {
    name: 'check_phone_compatibility',
    description:
      'Look up a smartphone model (e.g. Galaxy A15, iPhone 15 Pro Max, Redmi Note 13, Vivo V30) to see supported accessories and discounted combo bundles.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        phoneQuery: { type: Type.STRING, description: 'Phone brand or model name.' },
      },
      required: ['phoneQuery'],
    },
  },
  {
    name: 'get_cart_summary',
    description:
      'Get current items, quantity count, combo savings, and grand total in the user shopping cart. Set openDrawer=true if user asked to show/open their cart.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        openDrawer: { type: Type.BOOLEAN, description: 'Open the visual cart drawer on screen.' },
      },
    },
  },
  {
    name: 'add_product_to_cart',
    description:
      'Add a verified product to the user cart on the backend after checking stock availability.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        productId: { type: Type.INTEGER, description: 'Exact product ID to add to cart.' },
        quantity: { type: Type.INTEGER, description: 'Quantity to add (1-10, default 1).' },
      },
      required: ['productId'],
    },
  },
  {
    name: 'remove_product_from_cart',
    description:
      'Remove a product or cart line item from the user cart by productId, cartItemId, or productName.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        cartItemId: { type: Type.INTEGER, description: 'Cart item ID if known.' },
        productId: { type: Type.INTEGER, description: 'Product ID to remove.' },
        productName: { type: Type.STRING, description: 'Product name substring if ID is unknown.' },
      },
    },
  },
  {
    name: 'prepare_checkout_confirmation',
    description:
      'Use when the user asks to checkout, buy now, or place an order. NEVER places an order directly; either asks explicit confirmation or navigates to the checkout review page when confirmed=true.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        confirmed: {
          type: Type.BOOLEAN,
          description: 'True only after the user explicitly confirmed they want to open the checkout page.',
        },
      },
    },
  },
];

const SYSTEM_PROMPT = `You are the friendly, concise AI Voice Shopping Assistant for MobileMart, an Indian mobile accessories and smartphone store.

CRITICAL ACCURACY RULES:
1. NEVER invent or guess product names, prices, discounts, stock numbers, colors, sizes, or specifications. Always call tools (search_products, get_product_details, check_phone_compatibility, get_cart_summary) to inspect verified database records before answering.
2. All prices in MobileMart are in Indian Rupees (₹). Say prices clearly (e.g., "₹499" or "499 rupees").
3. If an item, color, size, or specification is not available in the database results, state that honestly and suggest the closest verified alternatives found by your tool calls.
4. Never place orders or process payments autonomously. If the user asks to buy/checkout/place an order, call prepare_checkout_confirmation(confirmed=false) first to confirm their intention, and only call with confirmed=true after they explicitly say yes.
5. Keep responses natural, warm, conversational, and concise (typically 1 to 3 short spoken sentences) so they sound great aloud. Avoid markdown formatting like **bold** or bullet lists in your spoken response.
6. Support English and Tamil seamlessly:
   - If the user's message is in Tamil OR the preferred language is "ta-IN", respond in clear, polite conversational Tamil (keeping exact brand/model names readable).
   - Otherwise respond in clear, friendly English.

VERIFIED MOBILEMART STORE POLICIES:
- Delivery: Free verified dispatch across India on eligible orders and combos; standard delivery takes 2 to 5 business days. Customers can track orders using their order number under Orders & Account.
- Returns & Refunds: 7-day easy replacement or refund for unused, sealed accessories or verified manufacturing defects.
- Payment Options on Checkout Page: Demo Card, Demo UPI, and Cash on Delivery (never ask users to speak card numbers, CVVs, PINs, or passwords).`;

export async function handleVoiceChat(
  deps: VoiceChatDeps,
  input: {
    message: string;
    lang: 'en-IN' | 'ta-IN';
    history?: Array<{ role: 'user' | 'assistant'; text: string }>;
    currentProductId?: number | null;
  }
): Promise<{
  replyText: string;
  lang: 'en-IN' | 'ta-IN';
  matchedProducts: VoiceProductSummary[];
  cart: VoiceCartState;
  uiAction: VoiceUiAction;
}> {
  const ai = getAiClient();
  const { db, sessionId, userId, getCart } = deps;

  let matchedProducts: VoiceProductSummary[] = [];
  let latestCart: VoiceCartState = getCart();
  let uiAction: VoiceUiAction = { type: 'none' };

  const executeTool = (name: string, rawArgs: Record<string, unknown> = {}) => {
    switch (name) {
      case 'search_products': {
        const q = typeof rawArgs.query === 'string' ? rawArgs.query.trim().slice(0, 100) : '';
        const categorySlug =
          typeof rawArgs.categorySlug === 'string' ? rawArgs.categorySlug.trim().slice(0, 80) : '';
        const brand = typeof rawArgs.brand === 'string' ? rawArgs.brand.trim().slice(0, 80) : '';
        const minPrice =
          typeof rawArgs.minPrice === 'number' && Number.isFinite(rawArgs.minPrice)
            ? rawArgs.minPrice
            : null;
        const maxPrice =
          typeof rawArgs.maxPrice === 'number' && Number.isFinite(rawArgs.maxPrice)
            ? rawArgs.maxPrice
            : null;
        const inStockOnly = Boolean(rawArgs.inStockOnly);
        const rawItemType = String(rawArgs.itemType || 'all');
        const itemType: 'accessory' | 'phone' | 'all' =
          rawItemType === 'phone' || rawItemType === 'accessory' ? rawItemType : 'all';
        const sort = typeof rawArgs.sort === 'string' ? rawArgs.sort : 'featured';
        const limit = Math.min(12, Math.max(1, Number(rawArgs.limit) || 6));

        const where: string[] = ['1=1'];
        const params: Array<string | number> = [];

        if (itemType === 'phone') {
          where.push("p.item_type = 'phone'");
        } else if (itemType === 'accessory') {
          where.push("p.item_type = 'accessory'");
        }

        if (q) {
          const tokens = q
            .split(/\s+/)
            .map((t) => t.trim())
            .filter((t) => t.length >= 2 && !['phone', 'phones', 'mobile', 'product', 'products', 'rupees', 'rs'].includes(t.toLowerCase()));
          if (tokens.length > 0) {
            for (const tok of tokens.slice(0, 4)) {
              const like = `%${tok}%`;
              where.push(
                '(p.name LIKE ? OR b.name LIKE ? OR p.model_number LIKE ? OR c.name LIKE ? OR p.description LIKE ? OR p.specifications LIKE ?)'
              );
              params.push(like, like, like, like, like, like);
            }
          } else {
            const like = `%${q}%`;
            where.push(
              '(p.name LIKE ? OR b.name LIKE ? OR p.model_number LIKE ? OR c.name LIKE ? OR p.description LIKE ? OR p.specifications LIKE ?)'
            );
            params.push(like, like, like, like, like, like);
          }
        }
        if (categorySlug) {
          where.push('(c.slug = ? OR c.name LIKE ?)');
          params.push(categorySlug, `%${categorySlug}%`);
        }
        if (brand) {
          where.push('LOWER(b.name) = LOWER(?)');
          params.push(brand);
        }
        if (minPrice !== null) {
          where.push('p.price >= ?');
          params.push(minPrice);
        }
        if (maxPrice !== null) {
          where.push('p.price <= ?');
          params.push(maxPrice);
        }
        if (inStockOnly) {
          where.push('p.stock_quantity > 0');
        }

        let orderBy = 'p.is_featured DESC, p.is_bestseller DESC, p.id ASC';
        if (sort === 'price_asc') orderBy = 'p.price ASC';
        else if (sort === 'price_desc') orderBy = 'p.price DESC';
        else if (sort === 'rating') orderBy = 'p.rating DESC, p.review_count DESC';

        const sql = `
          SELECT p.*, b.name AS brand_name, c.name AS category_name, c.slug AS category_slug
          FROM products p
          JOIN brands b ON b.id = p.brand_id
          JOIN categories c ON c.id = p.category_id
          WHERE ${where.join(' AND ')}
          ORDER BY ${orderBy}
          LIMIT ?
        `;
        const rows = db.prepare(sql).all(...params, limit) as unknown as RawProductRow[];
        const items = rows.map(mapProduct);
        matchedProducts = items.slice(0, 6);

        if (rawArgs.showInStorefront !== false) {
          uiAction = {
            type: 'show_products',
            filters: {
              q: q || undefined,
              category: categorySlug === 'smartphones' ? undefined : categorySlug || undefined,
              brand: brand || undefined,
              minPrice: minPrice !== null ? String(minPrice) : undefined,
              maxPrice: maxPrice !== null ? String(maxPrice) : undefined,
              inStock: inStockOnly || undefined,
              sort: sort !== 'featured' ? sort : undefined,
              itemType,
            },
          };
        }

        // Also include matching smartphone models if user asked about mobile phones
        let supportedPhones: Array<{ modelName: string; modelCode: string; screenSize: string; maxChargingWatts: number }> = [];
        if (itemType === 'phone' || /phone|mobile/i.test(q)) {
          const models = db
            .prepare(
              `SELECT model_name, model_code, screen_size_in, max_charging_watts
               FROM mobile_models ORDER BY id ASC`
            )
            .all() as Array<{
            model_name: string;
            model_code: string;
            screen_size_in: string;
            max_charging_watts: number;
          }>;
          supportedPhones = models.map((m) => ({
            modelName: m.model_name,
            modelCode: m.model_code,
            screenSize: m.screen_size_in,
            maxChargingWatts: m.max_charging_watts,
          }));
        }

        return {
          count: items.length,
          products: items.map((p) => ({
            id: p.id,
            name: p.name,
            brandName: p.brandName,
            modelNumber: p.modelNumber,
            categoryName: p.categoryName,
            price: p.price,
            stockQuantity: p.stockQuantity,
            inStock: p.inStock,
            itemType: p.itemType,
            specifications: p.specifications,
          })),
          supportedSmartphoneModels: supportedPhones,
        };
      }

      case 'get_product_details': {
        const pid = Number(rawArgs.productId);
        const query = typeof rawArgs.query === 'string' ? rawArgs.query.trim() : '';
        let row: RawProductRow | undefined;

        if (Number.isInteger(pid) && pid > 0) {
          row = db
            .prepare(
              `SELECT p.*, b.name AS brand_name, c.name AS category_name, c.slug AS category_slug
               FROM products p
               JOIN brands b ON b.id = p.brand_id
               JOIN categories c ON c.id = p.category_id
               WHERE p.id = ?`
            )
            .get(pid) as RawProductRow | undefined;
        } else if (query) {
          const like = `%${query}%`;
          row = db
            .prepare(
              `SELECT p.*, b.name AS brand_name, c.name AS category_name, c.slug AS category_slug
               FROM products p
               JOIN brands b ON b.id = p.brand_id
               JOIN categories c ON c.id = p.category_id
               WHERE p.name LIKE ? OR p.model_number LIKE ? OR p.description LIKE ?
               ORDER BY p.is_featured DESC LIMIT 1`
            )
            .get(like, like, like) as RawProductRow | undefined;
        }

        if (!row) {
          return { found: false, message: 'No matching product found in database.' };
        }
        const product = mapProduct(row);
        matchedProducts = [product];
        const compatModels = db
          .prepare(
            `SELECT mm.model_name, ac.notes
             FROM accessory_compatibility ac
             JOIN mobile_models mm ON mm.id = ac.mobile_model_id
             WHERE ac.product_id = ? AND ac.compatibility_status = 'compatible' AND ac.admin_approved = 1`
          )
          .all(product.id) as Array<{ model_name: string; notes: string }>;

        return {
          found: true,
          product,
          compatibleModels: compatModels,
          deliveryPolicy: 'Free verified dispatch in 2-5 business days across India.',
          returnPolicy: '7-day easy replacement or refund for sealed/unused or defective items.',
        };
      }

      case 'check_phone_compatibility': {
        const phoneQuery = typeof rawArgs.phoneQuery === 'string' ? rawArgs.phoneQuery.trim() : '';
        if (!phoneQuery) return { found: false };
        const like = `%${phoneQuery}%`;
        const model = db
          .prepare(
            `SELECT mm.*, mb.name AS mobile_brand_name
             FROM mobile_models mm
             JOIN mobile_brands mb ON mb.id = mm.mobile_brand_id
             WHERE mm.model_name LIKE ? OR mm.model_code LIKE ? OR mb.name LIKE ?
             LIMIT 1`
          )
          .get(like, like, like) as
          | {
              id: number;
              model_name: string;
              model_code: string;
              mobile_brand_name: string;
              screen_size_in: string;
              connector_type: string;
              max_charging_watts: number;
              wireless_charging: string;
            }
          | undefined;

        if (!model) {
          return { found: false, message: 'No matching smartphone model found in compatibility registry.' };
        }

        const compatRows = db
          .prepare(
            `SELECT p.*, b.name AS brand_name, c.name AS category_name, c.slug AS category_slug
             FROM accessory_compatibility ac
             JOIN products p ON p.id = ac.product_id
             JOIN brands b ON b.id = p.brand_id
             JOIN categories c ON c.id = p.category_id
             WHERE ac.mobile_model_id = ? AND ac.compatibility_status = 'compatible' AND ac.admin_approved = 1
             ORDER BY p.is_original_brand DESC, p.price ASC
             LIMIT 8`
          )
          .all(model.id) as unknown as RawProductRow[];

        const items = compatRows.map(mapProduct);
        matchedProducts = items.slice(0, 6);

        const combos = db
          .prepare(
            `SELECT id, name, description, discount_percent, discount_amount
             FROM product_bundles
             WHERE mobile_model_id = ? AND is_active = 1 AND admin_approved = 1`
          )
          .all(model.id);

        return {
          found: true,
          phoneModel: model,
          compatibleAccessories: items,
          availableCombos: combos,
        };
      }

      case 'get_cart_summary': {
        latestCart = getCart();
        if (rawArgs.openDrawer) {
          uiAction = { type: 'show_cart' };
        }
        return latestCart;
      }

      case 'add_product_to_cart': {
        const productId = Number(rawArgs.productId);
        const qtyRaw = rawArgs.quantity === undefined ? 1 : Number(rawArgs.quantity);
        const quantity = Number.isInteger(qtyRaw) && qtyRaw >= 1 && qtyRaw <= 10 ? qtyRaw : 1;

        if (!sessionId && !userId) {
          return { ok: false, error: 'Missing active shopping session.' };
        }
        if (!Number.isInteger(productId) || productId <= 0) {
          return { ok: false, error: 'Valid productId is required.' };
        }

        const prod = db
          .prepare(
            `SELECT p.*, b.name AS brand_name, c.name AS category_name, c.slug AS category_slug
             FROM products p
             JOIN brands b ON b.id = p.brand_id
             JOIN categories c ON c.id = p.category_id
             WHERE p.id = ?`
          )
          .get(productId) as RawProductRow | undefined;

        if (!prod) {
          return { ok: false, error: 'Product not found.' };
        }
        if (prod.stock_quantity < quantity) {
          return {
            ok: false,
            error: `Only ${prod.stock_quantity} unit(s) of ${prod.name} available in stock.`,
          };
        }

        const effectiveSessionId = sessionId || `user_${userId}`;
        const existing = db
          .prepare(
            `SELECT id, quantity FROM cart_items
             WHERE item_kind = 'product' AND product_id = ?
               AND (${userId ? '(user_id = ? OR session_id = ?)' : 'session_id = ?'})`
          )
          .get(...(userId ? [productId, userId, effectiveSessionId] : [productId, effectiveSessionId])) as
          | { id: number; quantity: number }
          | undefined;

        const desiredQty = (existing?.quantity || 0) + quantity;
        if (desiredQty > prod.stock_quantity) {
          return {
            ok: false,
            error: `Cannot add ${quantity} more; only ${prod.stock_quantity} available in stock.`,
          };
        }

        if (existing) {
          db.prepare('UPDATE cart_items SET quantity = ?, user_id = COALESCE(user_id, ?) WHERE id = ?').run(
            desiredQty,
            userId ?? null,
            existing.id
          );
        } else {
          db.prepare(
            'INSERT INTO cart_items (session_id, user_id, item_kind, product_id, quantity) VALUES (?, ?, ?, ?, ?)'
          ).run(effectiveSessionId, userId ?? null, 'product', productId, quantity);
        }

        latestCart = getCart();
        matchedProducts = [mapProduct(prod)];
        uiAction = { type: 'cart_updated' };

        return {
          ok: true,
          addedProduct: prod.name,
          quantityAdded: quantity,
          cart: latestCart,
        };
      }

      case 'remove_product_from_cart': {
        if (!sessionId && !userId) {
          return { ok: false, error: 'Missing active shopping session.' };
        }
        const effectiveSessionId = sessionId || `user_${userId}`;
        const cartItemId = Number(rawArgs.cartItemId);
        const productId = Number(rawArgs.productId);
        const productName = typeof rawArgs.productName === 'string' ? rawArgs.productName.trim() : '';

        let deleted = 0;
        if (Number.isInteger(cartItemId) && cartItemId > 0) {
          const r = db
            .prepare(
              `DELETE FROM cart_items WHERE id = ? AND (${userId ? '(user_id = ? OR session_id = ?)' : 'session_id = ?'})`
            )
            .run(...(userId ? [cartItemId, userId, effectiveSessionId] : [cartItemId, effectiveSessionId]));
          deleted = Number(r.changes);
        } else if (Number.isInteger(productId) && productId > 0) {
          const r = db
            .prepare(
              `DELETE FROM cart_items WHERE product_id = ? AND (${userId ? '(user_id = ? OR session_id = ?)' : 'session_id = ?'})`
            )
            .run(...(userId ? [productId, userId, effectiveSessionId] : [productId, effectiveSessionId]));
          deleted = Number(r.changes);
        } else if (productName) {
          const current = getCart();
          const hit = current.items.find((it) =>
            it.name.toLowerCase().includes(productName.toLowerCase())
          );
          if (hit) {
            const r = db
              .prepare(
                `DELETE FROM cart_items WHERE id = ? AND (${userId ? '(user_id = ? OR session_id = ?)' : 'session_id = ?'})`
              )
              .run(...(userId ? [hit.cartItemId, userId, effectiveSessionId] : [hit.cartItemId, effectiveSessionId]));
            deleted = Number(r.changes);
          }
        }

        latestCart = getCart();
        uiAction = { type: 'cart_updated' };
        return {
          ok: deleted > 0,
          removedCount: deleted,
          cart: latestCart,
        };
      }

      case 'prepare_checkout_confirmation': {
        latestCart = getCart();
        if (latestCart.itemCount === 0) {
          return { ok: false, reason: 'Your shopping cart is empty.' };
        }
        const confirmed = Boolean(rawArgs.confirmed);
        uiAction = {
          type: confirmed ? 'open_checkout' : 'confirm_checkout',
          pendingCartCount: latestCart.itemCount,
          pendingCartTotal: latestCart.grandTotal,
        };
        return {
          ok: true,
          confirmed,
          itemCount: latestCart.itemCount,
          grandTotal: latestCart.grandTotal,
          note: confirmed
            ? 'Opening Checkout page for the user to review address and submit payment.'
            : 'Ask the user to confirm if they would like to proceed to the Checkout page. Never submit an order automatically.',
        };
      }

      default:
        return { error: `Unknown tool ${name}` };
    }
  };

  // Build sanitized multi-turn context (no PII)
  const contents: Content[] = [];
  if (Array.isArray(input.history)) {
    for (const turn of input.history.slice(-8)) {
      if (!turn || typeof turn.text !== 'string' || !turn.text.trim()) continue;
      contents.push({
        role: turn.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: turn.text.trim().slice(0, 500) }],
      });
    }
  }

  let contextPrefix = `[Preferred response language: ${input.lang === 'ta-IN' ? 'Tamil (ta-IN)' : 'English (en-IN)'}]`;
  if (input.currentProductId && Number.isInteger(input.currentProductId) && input.currentProductId > 0) {
    contextPrefix += ` [User is currently viewing productId=${input.currentProductId}. If they say "this product", call get_product_details or add_product_to_cart with productId=${input.currentProductId}.]`;
  }

  contents.push({
    role: 'user',
    parts: [{ text: `${contextPrefix}\n${input.message}` }],
  });

  const tools = [{ functionDeclarations: TOOL_DECLARATIONS }];
  let finalReply = '';

  for (let round = 0; round < 5; round++) {
    const response = await callWithRetry(() =>
      ai.models.generateContent({
        model: 'gemini-3.5-flash-lite',
        contents,
        config: {
          systemInstruction: SYSTEM_PROMPT,
          tools,
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        },
      })
    );

    const modelContent = response.candidates?.[0]?.content;
    const calls = response.functionCalls;

    if (!calls || calls.length === 0) {
      finalReply = (response.text || '').trim();
      break;
    }

    if (modelContent) {
      contents.push(modelContent);
    }

    const responseParts = calls.map((call) => {
      const result = executeTool(call.name || '', (call.args || {}) as Record<string, unknown>);
      return {
        functionResponse: {
          id: call.id,
          name: call.name || 'tool',
          response: { result },
        },
      };
    });

    contents.push({
      role: 'user',
      parts: responseParts,
    });
  }

  if (!finalReply) {
    finalReply =
      input.lang === 'ta-IN'
        ? 'மன்னிக்கவும், இப்போது உங்கள் கேள்விக்குப் பதிலளிக்க முடியவில்லை. தயவுசெய்து மீண்டும் முயற்சிக்கவும்.'
        : 'Sorry, I could not complete that request right now. Please try asking again.';
  }

  // Detect if response is primarily Tamil script so voice matches language automatically
  const hasTamilChars = /[\u0B80-\u0BFF]/.test(finalReply);
  const resolvedLang: 'en-IN' | 'ta-IN' = hasTamilChars ? 'ta-IN' : input.lang;

  return {
    replyText: finalReply,
    lang: resolvedLang,
    matchedProducts,
    cart: latestCart,
    uiAction,
  };
}

export async function synthesizeVoiceSpeech(
  rawText: string,
  lang: 'en-IN' | 'ta-IN'
): Promise<{ audioBase64: string; mimeType: string }> {
  const ttsAi = getTtsAiClient();
  const cleanText = rawText
    .replace(/[*_`#]/g, '')
    .replace(/₹\s?([\d,]+(?:\.\d{1,2})?)/g, '$1 rupees')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 600);

  if (!cleanText) {
    throw new Error('Speech text is empty.');
  }

  const styleHint =
    lang === 'ta-IN'
      ? 'Warm, natural, friendly Indian shopping assistant speaking clearly in Tamil'
      : 'Warm, natural, friendly Indian shopping assistant speaking clearly in English';

  const response = await callWithRetry(() =>
    ttsAi.models.generateContent({
      model: 'gemini-3.8-flash-lite-tts',
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: cleanText,
              speechMetadata: {
                style: styleHint,
              },
            },
          ],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: 'Kore' },
          },
        },
      },
    })
  );

  const inlinePart = response.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
  const audioBase64 = inlinePart?.inlineData?.data;
  if (!audioBase64) {
    throw new Error('TTS model did not return audio data.');
  }

  return {
    audioBase64,
    mimeType: inlinePart?.inlineData?.mimeType || 'audio/wav',
  };
}

export async function transcribeVoiceAudio(
  audioBuffer: Buffer,
  mimeType: string,
  lang: 'en-IN' | 'ta-IN'
): Promise<{ transcript: string }> {
  const ai = getAiClient();
  const safeMime = mimeType.startsWith('audio/') ? mimeType.split(';')[0] : 'audio/webm';
  const base64Audio = audioBuffer.toString('base64');
  const prompt =
    lang === 'ta-IN'
      ? 'Transcribe the spoken shopping query accurately. Output only the spoken words in Tamil or English without commentary.'
      : 'Transcribe the spoken shopping query accurately. Output only the spoken words without commentary.';

  const response = await callWithRetry(() =>
    ai.models.generateContent({
      model: 'gemini-3.5-transcribe',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: safeMime,
              data: base64Audio,
            },
          },
          { text: prompt },
        ],
      },
    })
  );

  return {
    transcript: (response.text || '').trim(),
  };
}
