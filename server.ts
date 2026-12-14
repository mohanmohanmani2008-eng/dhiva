import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import { getDb, UPLOADS_DIR } from './src/db/database.ts';
import {
  handleVoiceChat,
  synthesizeVoiceSpeech,
  transcribeVoiceAudio,
} from './src/server/voiceAssistant.ts';

const PORT = Number(process.env.PORT) || 3000;
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const IS_PROD = process.env.NODE_ENV === 'production';

// Use memoryStorage so untrusted uploads are signature-checked before writing to disk
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB max
    files: 1,
  },
});

const voiceAudioUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 4 * 1024 * 1024, // 4MB max temporary in-memory audio clip
    files: 1,
  },
});

function verifyImageMagicBytes(buf: Buffer): { ext: '.jpg' | '.png' | '.webp'; mime: string } | null {
  if (!buf || buf.length < 12) return null;

  // Block SVG/HTML/Script polyglots hidden in file header
  const headAscii = buf.subarray(0, Math.min(buf.length, 512)).toString('utf8').toLowerCase();
  if (
    headAscii.includes('<svg') ||
    headAscii.includes('<script') ||
    headAscii.includes('<!doctype html') ||
    headAscii.includes('<html')
  ) {
    return null;
  }

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: '.jpg', mime: 'image/jpeg' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { ext: '.png', mime: 'image/png' };
  }
  // WebP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: '.webp', mime: 'image/webp' };
  }
  return null;
}

function getClientIp(req: Request): string {
  return (req.ip || req.socket.remoteAddress || 'unknown').slice(0, 64);
}

// Sliding-window in-memory rate limiter with bounded memory cleanup
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  if (rateBuckets.size > 10000) {
    for (const [k, v] of rateBuckets.entries()) {
      if (v.resetAt <= now) rateBuckets.delete(k);
    }
  }
  const existing = rateBuckets.get(key);
  if (!existing || existing.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSec: 0 };
  }
  if (existing.count >= maxRequests) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }
  existing.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

function rateLimitMiddleware(scope: string, maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = getClientIp(req);
    const result = checkRateLimit(`${scope}:${ip}`, maxRequests, windowMs);
    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSec));
      res.status(429).json({
        error: 'Too many requests. Please wait a moment and try again.',
      });
      return;
    }
    next();
  };
}

// Brute-force login failure tracker (5 failures -> 15 min lockout)
const loginFailures = new Map<string, { failures: number; lockedUntil: number; windowReset: number }>();
const LOGIN_MAX_FAILURES = 5;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_LOCKOUT_MS = 15 * 60 * 1000;

function isLoginLocked(key: string): number {
  const rec = loginFailures.get(key);
  if (!rec) return 0;
  const now = Date.now();
  if (rec.lockedUntil > now) {
    return Math.ceil((rec.lockedUntil - now) / 1000);
  }
  if (rec.windowReset <= now) {
    loginFailures.delete(key);
  }
  return 0;
}

function recordLoginFailure(key: string): boolean {
  const now = Date.now();
  const rec = loginFailures.get(key);
  if (!rec || rec.windowReset <= now) {
    loginFailures.set(key, { failures: 1, lockedUntil: 0, windowReset: now + LOGIN_WINDOW_MS });
    return false;
  }
  rec.failures += 1;
  if (rec.failures >= LOGIN_MAX_FAILURES) {
    rec.lockedUntil = now + LOGIN_LOCKOUT_MS;
    return true;
  }
  return false;
}

function clearLoginFailures(key: string): void {
  loginFailures.delete(key);
}

function logSecurityEvent(
  db: ReturnType<typeof getDb>,
  entry: {
    eventType: string;
    actorRole?: 'customer' | 'admin' | 'anonymous';
    actorId?: number | null;
    actorLabel?: string;
    ipAddress?: string;
    target?: string;
    status?: 'info' | 'success' | 'warning' | 'blocked';
    details?: Record<string, string | number | boolean>;
  }
): void {
  try {
    db.prepare(
      `INSERT INTO security_audit_logs
       (event_type, actor_role, actor_id, actor_label, ip_address, target, status, details)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      entry.eventType,
      entry.actorRole || 'anonymous',
      entry.actorId ?? null,
      (entry.actorLabel || '').slice(0, 120),
      (entry.ipAddress || '').slice(0, 64),
      (entry.target || '').slice(0, 160),
      entry.status || 'info',
      JSON.stringify(entry.details || {})
    );
    if (entry.status === 'blocked' || entry.status === 'warning') {
      console.warn(
        `[SECURITY:${entry.status.toUpperCase()}] ${entry.eventType} actor=${entry.actorRole || 'anonymous'} target=${entry.target || '-'} ip=${entry.ipAddress || '-'}`
      );
    }
  } catch {
    // Never break request flow if audit log write fails
  }
}

// Validation helpers
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
function isValidEmail(email: string): boolean {
  return email.length >= 5 && email.length <= 254 && EMAIL_REGEX.test(email);
}

function isStrongPassword(password: string): boolean {
  return password.length >= 8 && password.length <= 128 && /[A-Za-z]/.test(password) && /\d/.test(password);
}

function isPositiveInt(val: unknown): val is number {
  return typeof val === 'number' && Number.isInteger(val) && val > 0;
}

function isSafeImageUrl(url: string): boolean {
  if (!url) return true;
  if (url.length > 500) return false;
  if (/^\/(src|uploads|assets)\/[a-zA-Z0-9._\-\/]+$/.test(url) && !url.includes('..')) {
    return true;
  }
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function sanitizeSpecs(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  const entries = Object.entries(raw as Record<string, unknown>).slice(0, 40);
  for (const [k, v] of entries) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    const cleanKey = String(k).trim().slice(0, 80);
    const cleanVal = String(v ?? '').trim().slice(0, 300);
    if (cleanKey) out[cleanKey] = cleanVal;
  }
  return out;
}

function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length <= 4) return '••••';
  return `${'•'.repeat(Math.min(6, digits.length - 4))}${digits.slice(-4)}`;
}

function maskCustomerName(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return `${parts[0].slice(0, 2)}•••`;
  return `${parts[0]} ${parts[1][0]}.`;
}

// Password Hashing (scrypt + random salt)
function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!/^[a-f0-9]+$/i.test(salt) || !/^[a-f0-9]+$/i.test(keyHex)) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derived = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derived.length) return false;
  return crypto.timingSafeEqual(keyBuf, derived);
}

interface TokenPayload {
  sub: number;
  role: 'customer' | 'admin';
  email: string;
  name: string;
  ver: number;
  jti: string;
  exp: number;
}

function signToken(
  payload: Omit<TokenPayload, 'exp' | 'jti'>,
  ttlSeconds = 60 * 60 * 24 * 7
): string {
  const fullPayload: TokenPayload = {
    ...payload,
    jti: crypto.randomUUID(),
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken(token: string): TokenPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [encoded, sig] = parts;
    const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as TokenPayload;
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    if (typeof parsed.sub !== 'number' || typeof parsed.ver !== 'number') return null;
    return parsed;
  } catch {
    return null;
  }
}

interface AuthedRequest extends Request {
  authUser?: TokenPayload;
  cartSessionId?: string;
}

function extractBearer(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice(7).trim();
}

function isTokenVersionValid(db: ReturnType<typeof getDb>, payload: TokenPayload): boolean {
  if (payload.role === 'customer') {
    const row = db
      .prepare('SELECT token_version FROM users WHERE id = ?')
      .get(payload.sub) as { token_version: number } | undefined;
    return Boolean(row && row.token_version === payload.ver);
  }
  if (payload.role === 'admin') {
    const envPasscode = process.env.ADMIN_PASSCODE?.trim();
    if (envPasscode && payload.sub === 0) {
      return payload.ver === 1;
    }
    const row = db
      .prepare('SELECT token_version FROM admins WHERE id = ?')
      .get(payload.sub) as { token_version: number } | undefined;
    return Boolean(row && row.token_version === payload.ver);
  }
  return false;
}

function optionalCustomerAuth(req: AuthedRequest, _res: Response, next: NextFunction): void {
  const token = extractBearer(req);
  if (token) {
    const payload = verifyToken(token);
    if (payload && payload.role === 'customer' && isTokenVersionValid(getDb(), payload)) {
      req.authUser = payload;
    }
  }
  const sessionHeader = req.headers['x-cart-session'];
  if (
    typeof sessionHeader === 'string' &&
    sessionHeader !== 'default-session' &&
    /^[a-zA-Z0-9_-]{12,80}$/.test(sessionHeader)
  ) {
    req.cartSessionId = sessionHeader;
  }
  next();
}

function requireCustomer(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = extractBearer(req);
  const payload = token ? verifyToken(token) : null;
  if (!payload || payload.role !== 'customer' || !isTokenVersionValid(getDb(), payload)) {
    res.status(401).json({ error: 'Please sign in to your customer account.' });
    return;
  }
  req.authUser = payload;
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = extractBearer(req);
  const payload = token ? verifyToken(token) : null;
  const db = getDb();
  if (!payload || payload.role !== 'admin' || !isTokenVersionValid(db, payload)) {
    logSecurityEvent(db, {
      eventType: 'unauthorized_admin_access',
      actorRole: payload?.role || 'anonymous',
      actorId: payload?.sub ?? null,
      ipAddress: getClientIp(req),
      target: req.originalUrl,
      status: 'blocked',
      details: { method: req.method },
    });
    res.status(403).json({ error: 'Administrator authorization required.' });
    return;
  }
  req.authUser = payload;
  next();
}

function safeParseJson(str: string): Record<string, string> {
  try {
    const obj = JSON.parse(str);
    return obj && typeof obj === 'object' ? obj : {};
  } catch {
    return {};
  }
}

function roundMoney(val: number): number {
  return Math.round(val * 100) / 100;
}

interface DbProductRow {
  id: number;
  name: string;
  brand_id: number;
  brand_name: string;
  model_number: string;
  barcode: string;
  is_test_barcode: number;
  category_id: number;
  category_name: string;
  category_slug: string;
  description: string;
  specifications: string;
  price: number;
  stock_quantity: number;
  image: string;
  item_type: 'accessory' | 'phone';
  is_original_brand: number;
  linked_mobile_model_id: number | null;
  is_featured: number;
  is_bestseller: number;
  rating: number;
  review_count: number;
  created_at: string;
}

function formatProduct(row: DbProductRow) {
  return {
    id: row.id,
    name: row.name,
    brandId: row.brand_id,
    brandName: row.brand_name,
    modelNumber: row.model_number,
    barcode: row.barcode,
    isTestBarcode: Boolean(row.is_test_barcode),
    categoryId: row.category_id,
    categoryName: row.category_name,
    categorySlug: row.category_slug,
    description: row.description,
    specifications: safeParseJson(row.specifications),
    price: Number(row.price),
    stockQuantity: Number(row.stock_quantity),
    inStock: Number(row.stock_quantity) > 0,
    image: row.image,
    itemType: row.item_type,
    isOriginalBrand: Boolean(row.is_original_brand),
    linkedMobileModelId: row.linked_mobile_model_id,
    isFeatured: Boolean(row.is_featured),
    isBestseller: Boolean(row.is_bestseller),
    rating: Number(row.rating),
    reviewCount: Number(row.review_count),
    createdAt: row.created_at,
  };
}

const PRODUCT_BASE_SELECT = `
  SELECT
    p.*,
    b.name AS brand_name,
    c.name AS category_name,
    c.slug AS category_slug
  FROM products p
  JOIN brands b ON b.id = p.brand_id
  JOIN categories c ON c.id = p.category_id
`;

function getCombosForModel(db: ReturnType<typeof getDb>, modelId?: number) {
  const bundles = (
    modelId
      ? db
          .prepare(
            `SELECT pb.*, mm.model_name
             FROM product_bundles pb
             JOIN mobile_models mm ON mm.id = pb.mobile_model_id
             WHERE pb.mobile_model_id = ? AND pb.is_active = 1 AND pb.admin_approved = 1
             ORDER BY pb.id ASC`
          )
          .all(modelId)
      : db
          .prepare(
            `SELECT pb.*, mm.model_name
             FROM product_bundles pb
             JOIN mobile_models mm ON mm.id = pb.mobile_model_id
             WHERE pb.is_active = 1 AND pb.admin_approved = 1
             ORDER BY pb.mobile_model_id ASC, pb.id ASC`
          )
          .all()
  ) as Array<{
      id: number;
      name: string;
      mobile_model_id: number;
      model_name: string;
      description: string;
      discount_percent: number;
      discount_amount: number;
    }>;

  return bundles
    .map((bundle) => {
      const items = db
        .prepare(
          `SELECT bi.quantity, p.id, p.name, p.model_number, p.barcode, p.price, p.stock_quantity, p.image, p.is_original_brand,
                  b.name AS brand_name, c.name AS category_name, c.slug AS category_slug
           FROM bundle_items bi
           JOIN products p ON p.id = bi.product_id
           JOIN brands b ON b.id = p.brand_id
           JOIN categories c ON c.id = p.category_id
           WHERE bi.bundle_id = ?`
        )
        .all(bundle.id) as Array<{
          quantity: number;
          id: number;
          name: string;
          model_number: string;
          barcode: string;
          price: number;
          stock_quantity: number;
          image: string;
          is_original_brand: number;
          brand_name: string;
          category_name: string;
          category_slug: string;
        }>;

      if (items.length === 0) return null;

      let regularTotal = 0;
      let maxComboStock = Infinity;
      const formattedItems = items.map((it) => {
        const line = Number(it.price) * Number(it.quantity);
        regularTotal += line;
        const possible = Math.floor(Number(it.stock_quantity) / Number(it.quantity));
        if (possible < maxComboStock) maxComboStock = possible;
        return {
          productId: it.id,
          name: it.name,
          brandName: it.brand_name,
          modelNumber: it.model_number,
          barcode: it.barcode,
          categoryName: it.category_name,
          categorySlug: it.category_slug,
          price: Number(it.price),
          quantity: Number(it.quantity),
          stockQuantity: Number(it.stock_quantity),
          image: it.image,
          isOriginalBrand: Boolean(it.is_original_brand),
        };
      });

      regularTotal = roundMoney(regularTotal);
      let discountValue = 0;
      if (bundle.discount_percent > 0) {
        discountValue = roundMoney((regularTotal * bundle.discount_percent) / 100);
      } else if (bundle.discount_amount > 0) {
        discountValue = roundMoney(Math.min(regularTotal, bundle.discount_amount));
      }
      const finalPrice = roundMoney(Math.max(0, regularTotal - discountValue));

      return {
        id: bundle.id,
        name: bundle.name,
        mobileModelId: bundle.mobile_model_id,
        modelName: bundle.model_name,
        description: bundle.description,
        discountPercent: Number(bundle.discount_percent),
        discountAmount: discountValue,
        regularTotal,
        finalPrice,
        availableStock: maxComboStock === Infinity ? 0 : maxComboStock,
        items: formattedItems,
      };
    })
    .filter((b): b is NonNullable<typeof b> => b !== null);
}

function getCompatibilityBreakdown(db: ReturnType<typeof getDb>, modelId: number) {
  const model = db
    .prepare(
      `SELECT mm.*, mb.name AS mobile_brand_name
       FROM mobile_models mm
       JOIN mobile_brands mb ON mb.id = mm.mobile_brand_id
       WHERE mm.id = ?`
    )
    .get(modelId) as
    | {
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
    | undefined;

  if (!model) return null;

  const rows = db
    .prepare(
      `SELECT
         p.*,
         b.name AS brand_name,
         c.name AS category_name,
         c.slug AS category_slug,
         ac.verification_source,
         ac.notes AS compatibility_notes
       FROM accessory_compatibility ac
       JOIN products p ON p.id = ac.product_id
       JOIN brands b ON b.id = p.brand_id
       JOIN categories c ON c.id = p.category_id
       WHERE ac.mobile_model_id = ?
         AND ac.compatibility_status = 'compatible'
         AND ac.admin_approved = 1
         AND p.item_type = 'accessory'
       ORDER BY p.is_original_brand DESC, c.display_order ASC, p.price ASC`
    )
    .all(modelId) as unknown as Array<
      DbProductRow & { verification_source: string; compatibility_notes: string }
    >;

  const unverifiedRow = db
    .prepare(
      `SELECT COUNT(*) as count
       FROM accessory_compatibility
       WHERE mobile_model_id = ? AND (admin_approved = 0 OR compatibility_status != 'compatible')`
    )
    .get(modelId) as { count: number };

  const mapped = rows.map((r) => ({
    ...formatProduct(r),
    verificationSource: r.verification_source,
    compatibilityNotes: r.compatibility_notes,
  }));

  return {
    mobileModel: {
      id: model.id,
      mobileBrandId: model.mobile_brand_id,
      mobileBrandName: model.mobile_brand_name,
      modelName: model.model_name,
      modelCode: model.model_code,
      releaseYear: model.release_year,
      dimensionsMm: model.dimensions_mm,
      screenSizeIn: model.screen_size_in,
      connectorType: model.connector_type,
      maxChargingWatts: model.max_charging_watts,
      wirelessCharging: model.wireless_charging,
      audioJack: Boolean(model.audio_jack),
    },
    originalAccessories: mapped.filter((m) => m.isOriginalBrand),
    thirdPartyAccessories: mapped.filter((m) => !m.isOriginalBrand),
    unverifiedCount: Number(unverifiedRow.count),
    combos: getCombosForModel(db, modelId),
  };
}

function buildCartResponse(db: ReturnType<typeof getDb>, sessionId: string | undefined, userId: number | undefined) {
  if (!sessionId && !userId) {
    return { items: [], itemCount: 0, subtotal: 0, savings: 0, grandTotal: 0 };
  }

  const rows = db
    .prepare(
      `SELECT * FROM cart_items
       WHERE (${userId ? 'user_id = ? OR session_id = ?' : 'session_id = ?'})
       ORDER BY created_at DESC`
    )
    .all(...(userId ? [userId, sessionId || ''] : [sessionId || ''])) as Array<{
      id: number;
      item_kind: 'product' | 'bundle';
      product_id: number | null;
      bundle_id: number | null;
      quantity: number;
    }>;

  const items: Array<{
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
    bundleItems?: Array<{ name: string; brandName: string; price: number; image: string; modelNumber: string }>;
  }> = [];

  let subtotal = 0;
  let savings = 0;
  let itemCount = 0;

  for (const row of rows) {
    if (row.item_kind === 'product' && row.product_id) {
      const prod = db
        .prepare(`${PRODUCT_BASE_SELECT} WHERE p.id = ?`)
        .get(row.product_id) as DbProductRow | undefined;
      if (!prod) continue;
      const unitPrice = Number(prod.price);
      const lineTotal = roundMoney(unitPrice * row.quantity);
      subtotal += lineTotal;
      itemCount += row.quantity;
      items.push({
        cartItemId: row.id,
        itemKind: 'product',
        productId: prod.id,
        bundleId: null,
        name: prod.name,
        subtitle: `${prod.brand_name} · ${prod.model_number}`,
        image: prod.image,
        unitPrice,
        regularPrice: unitPrice,
        quantity: row.quantity,
        maxStock: Number(prod.stock_quantity),
        lineTotal,
      });
    } else if (row.item_kind === 'bundle' && row.bundle_id) {
      const bundle = db
        .prepare(
          `SELECT pb.*, mm.model_name
           FROM product_bundles pb
           JOIN mobile_models mm ON mm.id = pb.mobile_model_id
           WHERE pb.id = ? AND pb.is_active = 1 AND pb.admin_approved = 1`
        )
        .get(row.bundle_id) as
        | { id: number; name: string; mobile_model_id: number; model_name: string; discount_percent: number; discount_amount: number }
        | undefined;
      if (!bundle) continue;
      const combos = getCombosForModel(db, bundle.mobile_model_id);
      const matched = combos.find((c) => c.id === bundle.id);
      if (!matched) continue;
      const lineTotal = roundMoney(matched.finalPrice * row.quantity);
      const lineSavings = roundMoney(matched.discountAmount * row.quantity);
      subtotal += lineTotal;
      savings += lineSavings;
      itemCount += row.quantity;
      items.push({
        cartItemId: row.id,
        itemKind: 'bundle',
        productId: null,
        bundleId: bundle.id,
        name: matched.name,
        subtitle: `${matched.modelName} · ${matched.items.length} Verified Accessories`,
        image: matched.items[0]?.image || '',
        unitPrice: matched.finalPrice,
        regularPrice: matched.regularTotal,
        quantity: row.quantity,
        maxStock: matched.availableStock,
        lineTotal,
        bundleItems: matched.items.map((bi) => ({
          name: bi.name,
          brandName: bi.brandName,
          price: bi.price,
          image: bi.image,
          modelNumber: bi.modelNumber,
        })),
      });
    }
  }

  return {
    items,
    itemCount,
    subtotal: roundMoney(subtotal),
    savings: roundMoney(savings),
    grandTotal: roundMoney(subtotal),
  };
}

async function startServer() {
  const db = getDb();
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Force HTTPS in production behind TLS-terminating proxy
  app.use((req, res, next) => {
    if (IS_PROD) {
      const proto = req.headers['x-forwarded-proto'];
      const host = String(req.headers.host || '');
      const isLocal = host.startsWith('localhost') || host.startsWith('127.0.0.1');
      if (proto === 'http' && !isLocal && host) {
        res.redirect(301, `https://${host}${req.originalUrl}`);
        return;
      }
    }
    next();
  });

  // Production-grade HTTP Security Headers & CSP
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(), payment=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');

    if (IS_PROD && (req.secure || req.headers['x-forwarded-proto'] === 'https')) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }

    const scriptSrc = IS_PROD
      ? "script-src 'self' 'wasm-unsafe-eval'"
      : "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval'";
    const connectSrc = IS_PROD
      ? "connect-src 'self' https:"
      : "connect-src 'self' ws: wss: http: https:";
    const csp = [
      "default-src 'self'",
      scriptSrc,
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' data: blob: https:",
      "media-src 'self' data: blob: mediastream:",
      connectSrc,
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'self' https://aistudio.google.com https://*.google.com",
    ].join('; ');
    res.setHeader('Content-Security-Policy', csp);

    if (req.path.startsWith('/api/')) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('Pragma', 'no-cache');
    }
    next();
  });

  // Strict same-origin / allowlisted Origin verification for state-changing API routes (CORS/CSRF defense)
  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method);
    const allowedOrigins = new Set<string>();
    const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    if (hostHeader) {
      allowedOrigins.add(`https://${hostHeader}`);
      allowedOrigins.add(`http://${hostHeader}`);
    }
    if (process.env.APP_URL) {
      try {
        allowedOrigins.add(new URL(process.env.APP_URL).origin);
      } catch {
        // ignore invalid APP_URL
      }
    }

    if (origin) {
      if (allowedOrigins.has(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Cart-Session');
      } else if (isMutation || req.method === 'OPTIONS') {
        logSecurityEvent(db, {
          eventType: 'blocked_cross_origin',
          ipAddress: getClientIp(req),
          target: req.originalUrl,
          status: 'blocked',
          details: { origin: origin.slice(0, 120), method: req.method },
        });
        res.status(403).json({ error: 'Cross-origin request blocked by security policy.' });
        return;
      }
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(express.json({ limit: '512kb' }));

  // Serve uploaded product images safely with nosniff & isolated sandbox CSP
  app.use(
    '/uploads',
    (_req, res, next) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      next();
    },
    express.static(UPLOADS_DIR, { dotfiles: 'deny', maxAge: '7d', index: false })
  );

  // ==================== CATALOG & SEARCH API ====================

  app.get('/api/categories', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT c.id, c.name, c.slug, c.description, c.display_order,
                COUNT(p.id) AS product_count
         FROM categories c
         LEFT JOIN products p ON p.category_id = c.id AND p.item_type = 'accessory'
         WHERE c.slug != 'smartphones'
         GROUP BY c.id
         ORDER BY c.display_order ASC`
      )
      .all();
    res.json({ categories: rows });
  });

  app.get('/api/brands', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT b.id, b.name, b.is_phone_oem, COUNT(p.id) AS product_count
         FROM brands b
         LEFT JOIN products p ON p.brand_id = b.id AND p.item_type = 'accessory'
         GROUP BY b.id
         ORDER BY b.name ASC`
      )
      .all();
    res.json({ brands: rows });
  });

  app.get('/api/products/search', (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const brand = typeof req.query.brand === 'string' ? req.query.brand.trim() : '';
    const minPrice = req.query.minPrice ? Number(req.query.minPrice) : null;
    const maxPrice = req.query.maxPrice ? Number(req.query.maxPrice) : null;
    const inStockOnly = req.query.inStock === 'true';
    const originalOnly = req.query.originalOnly === 'true';
    const featuredOnly = req.query.featured === 'true';
    const bestsellerOnly = req.query.bestseller === 'true';
    const sort = typeof req.query.sort === 'string' ? req.query.sort : 'featured';
    const itemType = typeof req.query.itemType === 'string' ? req.query.itemType.trim() : 'accessory';

    const where: string[] = [];
    if (itemType === 'phone') {
      where.push("p.item_type = 'phone'");
    } else if (itemType === 'all') {
      where.push('1=1');
    } else {
      where.push("p.item_type = 'accessory'");
    }
    const params: Array<string | number> = [];

    if (q) {
      where.push(
        '(p.name LIKE ? OR b.name LIKE ? OR p.model_number LIKE ? OR c.name LIKE ? OR p.description LIKE ? OR p.specifications LIKE ? OR p.barcode = ?)'
      );
      const like = `%${q}%`;
      params.push(like, like, like, like, like, like, q);
    }
    if (category) {
      where.push('(c.slug = ? OR c.name = ?)');
      params.push(category, category);
    }
    if (brand) {
      where.push('b.name = ?');
      params.push(brand);
    }
    if (minPrice !== null && !Number.isNaN(minPrice)) {
      where.push('p.price >= ?');
      params.push(minPrice);
    }
    if (maxPrice !== null && !Number.isNaN(maxPrice)) {
      where.push('p.price <= ?');
      params.push(maxPrice);
    }
    if (inStockOnly) {
      where.push('p.stock_quantity > 0');
    }
    if (originalOnly) {
      where.push('p.is_original_brand = 1');
    }
    if (featuredOnly) {
      where.push('p.is_featured = 1');
    }
    if (bestsellerOnly) {
      where.push('p.is_bestseller = 1');
    }

    let orderBy = 'p.is_featured DESC, p.is_bestseller DESC, p.id ASC';
    if (sort === 'price_asc') orderBy = 'p.price ASC';
    else if (sort === 'price_desc') orderBy = 'p.price DESC';
    else if (sort === 'rating') orderBy = 'p.rating DESC, p.review_count DESC';
    else if (sort === 'newest') orderBy = 'p.id DESC';

    const sql = `${PRODUCT_BASE_SELECT} WHERE ${where.join(' AND ')} ORDER BY ${orderBy}`;
    const rows = db.prepare(sql).all(...params) as unknown as DbProductRow[];
    res.json({ products: rows.map(formatProduct) });
  });

  app.get('/api/products/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid product ID.' });
      return;
    }
    const row = db.prepare(`${PRODUCT_BASE_SELECT} WHERE p.id = ?`).get(id) as DbProductRow | undefined;
    if (!row) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }

    const product = formatProduct(row);
    if (product.itemType === 'phone' && product.linkedMobileModelId) {
      const breakdown = getCompatibilityBreakdown(db, product.linkedMobileModelId);
      res.json({
        product,
        compatibility: breakdown,
        compatibleModels: [],
      });
      return;
    }

    const compatibleModels = db
      .prepare(
        `SELECT mm.id, mm.model_name, mm.model_code, mb.name AS mobile_brand_name,
                ac.verification_source, ac.notes
         FROM accessory_compatibility ac
         JOIN mobile_models mm ON mm.id = ac.mobile_model_id
         JOIN mobile_brands mb ON mb.id = mm.mobile_brand_id
         WHERE ac.product_id = ?
           AND ac.compatibility_status = 'compatible'
           AND ac.admin_approved = 1
         ORDER BY mb.name ASC, mm.model_name ASC`
      )
      .all(product.id) as Array<{
      id: number;
      model_name: string;
      model_code: string;
      mobile_brand_name: string;
      verification_source: string;
      notes: string;
    }>;

    // Related 3- and 4-product combos containing this product or targeting its compatible models
    const allCombos = getCombosForModel(db);
    const compatModelIds = new Set(compatibleModels.map((m) => m.id));
    const directCombos = allCombos.filter((c) =>
      c.items.some((it) => it.productId === product.id)
    );
    const modelCombos = allCombos.filter(
      (c) =>
        !directCombos.some((dc) => dc.id === c.id) && compatModelIds.has(c.mobileModelId)
    );
    const relatedCombos = [...directCombos, ...modelCombos].slice(0, 4);

    // Related complementary accessories (same compatible models or different categories) for 3-4 product quick add
    let relatedAccessories: ReturnType<typeof formatProduct>[] = [];
    if (compatibleModels.length > 0) {
      const modelIds = compatibleModels.map((m) => m.id);
      const placeholders = modelIds.map(() => '?').join(',');
      const relRows = db
        .prepare(
          `SELECT DISTINCT p.*, b.name AS brand_name, c.name AS category_name, c.slug AS category_slug
           FROM accessory_compatibility ac
           JOIN products p ON p.id = ac.product_id
           JOIN brands b ON b.id = p.brand_id
           JOIN categories c ON c.id = p.category_id
           WHERE ac.mobile_model_id IN (${placeholders})
             AND ac.compatibility_status = 'compatible'
             AND ac.admin_approved = 1
             AND p.item_type = 'accessory'
             AND p.id != ?
             AND p.stock_quantity > 0
           ORDER BY (p.category_id != ?) DESC, p.is_bestseller DESC, p.price ASC
           LIMIT 6`
        )
        .all(...modelIds, product.id, product.categoryId) as unknown as DbProductRow[];
      relatedAccessories = relRows.map(formatProduct);
    }
    if (relatedAccessories.length < 3) {
      const excludeIds = [product.id, ...relatedAccessories.map((r) => r.id)];
      const exclPlaceholders = excludeIds.map(() => '?').join(',');
      const fallbackRows = db
        .prepare(
          `${PRODUCT_BASE_SELECT}
           WHERE p.item_type = 'accessory'
             AND p.stock_quantity > 0
             AND p.id NOT IN (${exclPlaceholders})
             AND p.category_id != ?
           ORDER BY p.is_bestseller DESC, p.rating DESC
           LIMIT ?`
        )
        .all(...excludeIds, product.categoryId, 4 - relatedAccessories.length) as unknown as DbProductRow[];
      relatedAccessories = [...relatedAccessories, ...fallbackRows.map(formatProduct)];
    }

    res.json({
      product,
      compatibility: null,
      compatibleModels,
      relatedCombos,
      relatedAccessories,
    });
  });

  // ==================== EXACT BARCODE SCANNER API ====================

  app.get('/api/barcode/:barcode', (req, res) => {
    const raw = String(req.params.barcode || '').trim();
    if (!raw || raw.length > 64) {
      res.status(400).json({ found: false, message: 'Invalid barcode format.' });
      return;
    }

    // Strict exact barcode match only — never return fuzzy or similar products
    const row = db
      .prepare(`${PRODUCT_BASE_SELECT} WHERE p.barcode = ? LIMIT 1`)
      .get(raw) as DbProductRow | undefined;

    if (!row) {
      res.status(404).json({
        found: false,
        barcode: raw,
        message: 'Product Not Found. This barcode is not available in MobileMart.',
      });
      return;
    }

    const product = formatProduct(row);

    if (product.itemType === 'phone' && product.linkedMobileModelId) {
      const breakdown = getCompatibilityBreakdown(db, product.linkedMobileModelId);
      res.json({
        found: true,
        kind: 'phone',
        product,
        compatibility: breakdown,
        compatibleModels: [],
      });
      return;
    }

    const compatibleModels = db
      .prepare(
        `SELECT mm.id, mm.model_name, mm.model_code, mb.name AS mobile_brand_name,
                ac.verification_source, ac.notes
         FROM accessory_compatibility ac
         JOIN mobile_models mm ON mm.id = ac.mobile_model_id
         JOIN mobile_brands mb ON mb.id = mm.mobile_brand_id
         WHERE ac.product_id = ?
           AND ac.compatibility_status = 'compatible'
           AND ac.admin_approved = 1
         ORDER BY mb.name ASC, mm.model_name ASC`
      )
      .all(product.id);

    res.json({
      found: true,
      kind: 'accessory',
      product,
      compatibility: null,
      compatibleModels,
    });
  });

  // Sample test barcode directory so shoppers/testers can test exact scans immediately
  app.get('/api/barcodes/samples', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT p.id, p.name, p.barcode, p.model_number, p.item_type, b.name AS brand_name, c.name AS category_name
         FROM products p
         JOIN brands b ON b.id = p.brand_id
         JOIN categories c ON c.id = p.category_id
         WHERE p.is_test_barcode = 1
         ORDER BY p.item_type DESC, p.id ASC
         LIMIT 12`
      )
      .all();
    res.json({ samples: rows });
  });

  // ==================== MOBILE BRAND & MODEL COMPATIBILITY API ====================

  app.get('/api/mobile-brands', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT mb.id, mb.name, COUNT(mm.id) AS model_count
         FROM mobile_brands mb
         LEFT JOIN mobile_models mm ON mm.mobile_brand_id = mb.id
         GROUP BY mb.id
         ORDER BY mb.name ASC`
      )
      .all();
    res.json({ brands: rows });
  });

  app.get('/api/mobile-models', (req, res) => {
    const brandId = req.query.brandId ? Number(req.query.brandId) : null;
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';

    const where: string[] = ['1=1'];
    const params: Array<string | number> = [];

    if (brandId && !Number.isNaN(brandId)) {
      where.push('mm.mobile_brand_id = ?');
      params.push(brandId);
    }
    if (q) {
      where.push('(mm.model_name LIKE ? OR mb.name LIKE ? OR mm.model_code LIKE ?)');
      const like = `%${q}%`;
      params.push(like, like, like);
    }

    const rows = db
      .prepare(
        `SELECT mm.*, mb.name AS mobile_brand_name
         FROM mobile_models mm
         JOIN mobile_brands mb ON mb.id = mm.mobile_brand_id
         WHERE ${where.join(' AND ')}
         ORDER BY mb.name ASC, mm.release_year DESC, mm.model_name ASC`
      )
      .all(...params);

    res.json({ models: rows });
  });

  app.get('/api/compatible-accessories/:modelId', (req, res) => {
    const modelId = Number(req.params.modelId);
    if (!Number.isInteger(modelId) || modelId <= 0) {
      res.status(400).json({ error: 'Invalid mobile model ID.' });
      return;
    }
    const breakdown = getCompatibilityBreakdown(db, modelId);
    if (!breakdown) {
      res.status(404).json({ error: 'Mobile model not found.' });
      return;
    }
    res.json(breakdown);
  });

  app.get('/api/combos', (req, res) => {
    const modelId = req.query.modelId ? Number(req.query.modelId) : undefined;
    const size = req.query.size ? Number(req.query.size) : undefined;
    let combos = getCombosForModel(db, modelId && !Number.isNaN(modelId) ? modelId : undefined);
    if (size === 3 || size === 4) {
      combos = combos.filter((c) => c.items.length === size);
    }
    res.json({ combos });
  });

  app.get('/api/combos/:modelId', (req, res) => {
    const modelId = Number(req.params.modelId);
    if (!Number.isInteger(modelId) || modelId <= 0) {
      res.status(400).json({ error: 'Invalid mobile model ID.' });
      return;
    }
    res.json({ combos: getCombosForModel(db, modelId) });
  });

  // ==================== CUSTOMER AUTHENTICATION API ====================

  app.post('/api/register', rateLimitMiddleware('register', 10, 15 * 60 * 1000), (req, res) => {
    const fullName = String(req.body?.fullName || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const phone = String(req.body?.phone || '').trim();
    const password = String(req.body?.password || '');
    const defaultAddress = String(req.body?.defaultAddress || '').trim();
    const ip = getClientIp(req);

    if (
      fullName.length < 2 ||
      fullName.length > 120 ||
      !isValidEmail(email) ||
      !isStrongPassword(password) ||
      phone.length > 32 ||
      defaultAddress.length > 400
    ) {
      res.status(400).json({
        error:
          'Provide a valid full name, email address, and a password of 8+ characters including letters and numbers.',
      });
      return;
    }

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      logSecurityEvent(db, {
        eventType: 'register_duplicate_email',
        actorRole: 'anonymous',
        actorLabel: email,
        ipAddress: ip,
        target: '/api/register',
        status: 'warning',
      });
      res.status(409).json({
        error: 'Unable to register with this email address. Please sign in or use another email.',
      });
      return;
    }

    const passwordHash = hashPassword(password);
    const result = db
      .prepare(
        `INSERT INTO users (full_name, email, phone, password_hash, default_address, token_version)
         VALUES (?, ?, ?, ?, ?, 1)`
      )
      .run(fullName, email, phone, passwordHash, defaultAddress);

    const userId = Number(result.lastInsertRowid);
    const token = signToken({ sub: userId, role: 'customer', email, name: fullName, ver: 1 });

    logSecurityEvent(db, {
      eventType: 'customer_registered',
      actorRole: 'customer',
      actorId: userId,
      actorLabel: email,
      ipAddress: ip,
      target: '/api/register',
      status: 'success',
    });

    res.status(201).json({
      token,
      user: { id: userId, fullName, email, phone, defaultAddress },
    });
  });

  app.post('/api/login', rateLimitMiddleware('login', 25, 15 * 60 * 1000), (req: AuthedRequest, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const ip = getClientIp(req);
    const ipKey = `customer_ip:${ip}`;
    const acctKey = `customer_acct:${email}`;

    const lockedSec = Math.max(isLoginLocked(ipKey), isLoginLocked(acctKey));
    if (lockedSec > 0) {
      res.setHeader('Retry-After', String(lockedSec));
      logSecurityEvent(db, {
        eventType: 'customer_login_locked',
        actorRole: 'anonymous',
        actorLabel: email,
        ipAddress: ip,
        target: '/api/login',
        status: 'blocked',
      });
      res.status(429).json({
        error: 'Too many failed sign-in attempts. Please wait 15 minutes and try again.',
      });
      return;
    }

    if (!isValidEmail(email) || password.length === 0 || password.length > 128) {
      res.status(400).json({ error: 'Invalid email or password.' });
      return;
    }

    const user = db
      .prepare(
        'SELECT id, full_name, email, phone, password_hash, default_address, token_version FROM users WHERE email = ?'
      )
      .get(email) as
      | {
          id: number;
          full_name: string;
          email: string;
          phone: string;
          password_hash: string;
          default_address: string;
          token_version: number;
        }
      | undefined;

    if (!user || !verifyPassword(password, user.password_hash)) {
      const lockedNow = recordLoginFailure(ipKey) || recordLoginFailure(acctKey);
      logSecurityEvent(db, {
        eventType: lockedNow ? 'customer_login_lockout_triggered' : 'customer_login_failed',
        actorRole: 'anonymous',
        actorLabel: email,
        ipAddress: ip,
        target: '/api/login',
        status: lockedNow ? 'blocked' : 'warning',
      });
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    clearLoginFailures(ipKey);
    clearLoginFailures(acctKey);

    // Attach guest cart items only when valid non-default session header is supplied
    const sessionHeader = req.headers['x-cart-session'];
    if (
      typeof sessionHeader === 'string' &&
      sessionHeader !== 'default-session' &&
      /^[a-zA-Z0-9_-]{12,80}$/.test(sessionHeader)
    ) {
      db.prepare('UPDATE cart_items SET user_id = ? WHERE session_id = ? AND user_id IS NULL').run(
        user.id,
        sessionHeader
      );
    }

    const token = signToken({
      sub: user.id,
      role: 'customer',
      email: user.email,
      name: user.full_name,
      ver: user.token_version || 1,
    });

    logSecurityEvent(db, {
      eventType: 'customer_login_success',
      actorRole: 'customer',
      actorId: user.id,
      actorLabel: user.email,
      ipAddress: ip,
      target: '/api/login',
      status: 'success',
    });

    res.json({
      token,
      user: {
        id: user.id,
        fullName: user.full_name,
        email: user.email,
        phone: user.phone,
        defaultAddress: user.default_address,
      },
    });
  });

  app.post('/api/logout', requireCustomer, (req: AuthedRequest, res) => {
    db.prepare('UPDATE users SET token_version = token_version + 1 WHERE id = ?').run(req.authUser!.sub);
    logSecurityEvent(db, {
      eventType: 'customer_logout',
      actorRole: 'customer',
      actorId: req.authUser!.sub,
      actorLabel: req.authUser!.email,
      ipAddress: getClientIp(req),
      target: '/api/logout',
      status: 'info',
    });
    res.json({ ok: true });
  });

  app.post('/api/change-password', requireCustomer, (req: AuthedRequest, res) => {
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');

    if (!currentPassword || !isStrongPassword(newPassword)) {
      res.status(400).json({
        error: 'New password must be 8+ characters and include both letters and numbers.',
      });
      return;
    }

    const user = db
      .prepare('SELECT id, email, full_name, password_hash, token_version FROM users WHERE id = ?')
      .get(req.authUser!.sub) as
      | { id: number; email: string; full_name: string; password_hash: string; token_version: number }
      | undefined;

    if (!user || !verifyPassword(currentPassword, user.password_hash)) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }

    const nextHash = hashPassword(newPassword);
    const nextVer = (user.token_version || 1) + 1;
    db.prepare('UPDATE users SET password_hash = ?, token_version = ? WHERE id = ?').run(
      nextHash,
      nextVer,
      user.id
    );

    const token = signToken({
      sub: user.id,
      role: 'customer',
      email: user.email,
      name: user.full_name,
      ver: nextVer,
    });

    logSecurityEvent(db, {
      eventType: 'customer_password_changed',
      actorRole: 'customer',
      actorId: user.id,
      actorLabel: user.email,
      ipAddress: getClientIp(req),
      target: '/api/change-password',
      status: 'success',
    });

    res.json({ ok: true, token });
  });

  app.get('/api/me', requireCustomer, (req: AuthedRequest, res) => {
    const user = db
      .prepare('SELECT id, full_name, email, phone, default_address, created_at FROM users WHERE id = ?')
      .get(req.authUser!.sub) as
      | { id: number; full_name: string; email: string; phone: string; default_address: string; created_at: string }
      | undefined;
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    res.json({
      user: {
        id: user.id,
        fullName: user.full_name,
        email: user.email,
        phone: user.phone,
        defaultAddress: user.default_address,
        createdAt: user.created_at,
      },
    });
  });

  app.put('/api/me', requireCustomer, (req: AuthedRequest, res) => {
    const fullName = String(req.body?.fullName || '').trim();
    const phone = String(req.body?.phone || '').trim();
    const defaultAddress = String(req.body?.defaultAddress || '').trim();
    if (fullName.length < 2 || fullName.length > 120 || phone.length > 32 || defaultAddress.length > 400) {
      res.status(400).json({ error: 'Invalid profile details provided.' });
      return;
    }
    db.prepare('UPDATE users SET full_name = ?, phone = ?, default_address = ? WHERE id = ?').run(
      fullName,
      phone,
      defaultAddress,
      req.authUser!.sub
    );
    res.json({ ok: true });
  });

  // ==================== SHOPPING CART API ====================

  app.get('/api/cart', optionalCustomerAuth, (req: AuthedRequest, res) => {
    res.json(buildCartResponse(db, req.cartSessionId, req.authUser?.sub));
  });

  app.post('/api/cart/add', optionalCustomerAuth, (req: AuthedRequest, res) => {
    const sessionId = req.cartSessionId;
    const userId = req.authUser?.sub ?? null;
    if (!sessionId && !userId) {
      res.status(400).json({ error: 'Missing valid cart session identifier.' });
      return;
    }
    const effectiveSessionId = sessionId || `user_${userId}`;
    const itemKind = req.body?.itemKind === 'bundle' ? 'bundle' : 'product';
    const rawQty = req.body?.quantity === undefined ? 1 : Number(req.body.quantity);
    if (!Number.isInteger(rawQty) || rawQty < 1 || rawQty > 20) {
      res.status(400).json({ error: 'Quantity must be a whole number between 1 and 20.' });
      return;
    }
    const quantity = rawQty;

    if (itemKind === 'product') {
      const productId = Number(req.body?.productId);
      if (!isPositiveInt(productId)) {
        res.status(400).json({ error: 'Invalid product ID.' });
        return;
      }
      const product = db
        .prepare('SELECT id, stock_quantity FROM products WHERE id = ?')
        .get(productId) as { id: number; stock_quantity: number } | undefined;

      if (!product) {
        res.status(404).json({ error: 'Product not found.' });
        return;
      }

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
      if (desiredQty > product.stock_quantity) {
        res.status(400).json({
          error: `Only ${product.stock_quantity} unit(s) available in stock.`,
        });
        return;
      }

      if (existing) {
        db.prepare('UPDATE cart_items SET quantity = ?, user_id = COALESCE(user_id, ?) WHERE id = ?').run(
          desiredQty,
          userId,
          existing.id
        );
      } else {
        db.prepare(
          'INSERT INTO cart_items (session_id, user_id, item_kind, product_id, quantity) VALUES (?, ?, ?, ?, ?)'
        ).run(effectiveSessionId, userId, 'product', productId, quantity);
      }
    } else {
      const bundleId = Number(req.body?.bundleId);
      if (!isPositiveInt(bundleId)) {
        res.status(400).json({ error: 'Invalid combo bundle ID.' });
        return;
      }
      const bundle = db
        .prepare('SELECT id, mobile_model_id FROM product_bundles WHERE id = ? AND is_active = 1 AND admin_approved = 1')
        .get(bundleId) as { id: number; mobile_model_id: number } | undefined;

      if (!bundle) {
        res.status(404).json({ error: 'Combo bundle not available.' });
        return;
      }
      const combos = getCombosForModel(db, bundle.mobile_model_id);
      const matched = combos.find((c) => c.id === bundleId);
      if (!matched || matched.availableStock <= 0) {
        res.status(400).json({ error: 'One or more items in this combo are out of stock.' });
        return;
      }

      const existing = db
        .prepare(
          `SELECT id, quantity FROM cart_items
           WHERE item_kind = 'bundle' AND bundle_id = ?
             AND (${userId ? '(user_id = ? OR session_id = ?)' : 'session_id = ?'})`
        )
        .get(...(userId ? [bundleId, userId, effectiveSessionId] : [bundleId, effectiveSessionId])) as
        | { id: number; quantity: number }
        | undefined;

      const desiredQty = (existing?.quantity || 0) + quantity;
      if (desiredQty > matched.availableStock) {
        res.status(400).json({
          error: `Only ${matched.availableStock} complete combo set(s) currently in stock.`,
        });
        return;
      }

      if (existing) {
        db.prepare('UPDATE cart_items SET quantity = ?, user_id = COALESCE(user_id, ?) WHERE id = ?').run(
          desiredQty,
          userId,
          existing.id
        );
      } else {
        db.prepare(
          'INSERT INTO cart_items (session_id, user_id, item_kind, bundle_id, quantity) VALUES (?, ?, ?, ?, ?)'
        ).run(effectiveSessionId, userId, 'bundle', bundleId, quantity);
      }
    }

    res.json(buildCartResponse(db, sessionId, userId ?? undefined));
  });

  app.post('/api/cart/add-batch', optionalCustomerAuth, (req: AuthedRequest, res) => {
    const sessionId = req.cartSessionId;
    const userId = req.authUser?.sub ?? null;
    if (!sessionId && !userId) {
      res.status(400).json({ error: 'Missing valid cart session identifier.' });
      return;
    }
    const effectiveSessionId = sessionId || `user_${userId}`;
    const rawIds = Array.isArray(req.body?.productIds) ? (req.body.productIds as unknown[]) : [];
    const productIds = Array.from(
      new Set(rawIds.map((x) => Number(x)).filter((x) => Number.isInteger(x) && x > 0))
    ).slice(0, 12);

    if (productIds.length === 0) {
      res.status(400).json({ error: 'Select at least one product to add to cart.' });
      return;
    }

    db.exec('BEGIN IMMEDIATE;');
    try {
      for (const productId of productIds) {
        const product = db
          .prepare('SELECT id, name, stock_quantity FROM products WHERE id = ?')
          .get(productId) as { id: number; name: string; stock_quantity: number } | undefined;
        if (!product) {
          throw new Error(`Product #${productId} not found.`);
        }
        const existing = db
          .prepare(
            `SELECT id, quantity FROM cart_items
             WHERE item_kind = 'product' AND product_id = ?
               AND (${userId ? '(user_id = ? OR session_id = ?)' : 'session_id = ?'})`
          )
          .get(...(userId ? [productId, userId, effectiveSessionId] : [productId, effectiveSessionId])) as
          | { id: number; quantity: number }
          | undefined;

        const desiredQty = (existing?.quantity || 0) + 1;
        if (desiredQty > product.stock_quantity) {
          throw new Error(`Only ${product.stock_quantity} unit(s) available for ${product.name}.`);
        }
        if (existing) {
          db.prepare('UPDATE cart_items SET quantity = ?, user_id = COALESCE(user_id, ?) WHERE id = ?').run(
            desiredQty,
            userId,
            existing.id
          );
        } else {
          db.prepare(
            'INSERT INTO cart_items (session_id, user_id, item_kind, product_id, quantity) VALUES (?, ?, ?, ?, ?)'
          ).run(effectiveSessionId, userId, 'product', productId, 1);
        }
      }
      db.exec('COMMIT;');
      res.json(buildCartResponse(db, sessionId, userId ?? undefined));
    } catch (err) {
      db.exec('ROLLBACK;');
      res.status(400).json({ error: err instanceof Error ? err.message : 'Batch add failed.' });
    }
  });

  app.post('/api/cart/update', optionalCustomerAuth, (req: AuthedRequest, res) => {
    const cartItemId = Number(req.body?.cartItemId);
    const rawQty = Number(req.body?.quantity);
    const sessionId = req.cartSessionId;
    const userId = req.authUser?.sub;

    if (!sessionId && !userId) {
      res.status(400).json({ error: 'Missing valid cart session identifier.' });
      return;
    }
    if (!isPositiveInt(cartItemId) || !Number.isInteger(rawQty) || rawQty > 50) {
      res.status(400).json({ error: 'Invalid cart item or quantity.' });
      return;
    }
    const quantity = rawQty;
    const effectiveSessionId = sessionId || '';

    const item = db
      .prepare(
        `SELECT * FROM cart_items WHERE id = ? AND (${userId ? '(user_id = ? OR session_id = ?)' : 'session_id = ?'})`
      )
      .get(...(userId ? [cartItemId, userId, effectiveSessionId] : [cartItemId, effectiveSessionId])) as
      | { id: number; item_kind: 'product' | 'bundle'; product_id: number | null; bundle_id: number | null }
      | undefined;

    if (!item) {
      res.status(404).json({ error: 'Cart item not found.' });
      return;
    }

    if (quantity <= 0) {
      db.prepare('DELETE FROM cart_items WHERE id = ?').run(item.id);
      res.json(buildCartResponse(db, sessionId, userId));
      return;
    }

    if (item.item_kind === 'product' && item.product_id) {
      const prod = db.prepare('SELECT stock_quantity FROM products WHERE id = ?').get(item.product_id) as {
        stock_quantity: number;
      };
      if (quantity > prod.stock_quantity) {
        res.status(400).json({ error: `Maximum available stock is ${prod.stock_quantity}.` });
        return;
      }
    } else if (item.item_kind === 'bundle' && item.bundle_id) {
      const bundle = db
        .prepare('SELECT mobile_model_id FROM product_bundles WHERE id = ?')
        .get(item.bundle_id) as { mobile_model_id: number } | undefined;
      if (bundle) {
        const matched = getCombosForModel(db, bundle.mobile_model_id).find((c) => c.id === item.bundle_id);
        if (matched && quantity > matched.availableStock) {
          res.status(400).json({ error: `Maximum available combo stock is ${matched.availableStock}.` });
          return;
        }
      }
    }

    db.prepare('UPDATE cart_items SET quantity = ? WHERE id = ?').run(quantity, item.id);
    res.json(buildCartResponse(db, sessionId, userId));
  });

  app.post('/api/cart/remove', optionalCustomerAuth, (req: AuthedRequest, res) => {
    const cartItemId = Number(req.body?.cartItemId);
    const sessionId = req.cartSessionId;
    const userId = req.authUser?.sub;
    if (!sessionId && !userId) {
      res.status(400).json({ error: 'Missing valid cart session identifier.' });
      return;
    }
    if (!isPositiveInt(cartItemId)) {
      res.status(400).json({ error: 'Invalid cart item ID.' });
      return;
    }
    const effectiveSessionId = sessionId || '';

    db.prepare(
      `DELETE FROM cart_items WHERE id = ? AND (${userId ? '(user_id = ? OR session_id = ?)' : 'session_id = ?'})`
    ).run(...(userId ? [cartItemId, userId, effectiveSessionId] : [cartItemId, effectiveSessionId]));

    res.json(buildCartResponse(db, sessionId, userId));
  });

  // ==================== CHECKOUT & ORDERS API ====================

  app.post(
    '/api/checkout',
    rateLimitMiddleware('checkout', 15, 10 * 60 * 1000),
    optionalCustomerAuth,
    (req: AuthedRequest, res) => {
      const sessionId = req.cartSessionId;
      const userId = req.authUser?.sub ?? null;
      if (!sessionId && !userId) {
        res.status(400).json({ error: 'Missing valid shopping session.' });
        return;
      }
      const effectiveSessionId = sessionId || `user_${userId}`;

      const customerName = String(req.body?.customerName || '').trim();
      const phone = String(req.body?.phone || '').trim();
      const deliveryAddress = String(req.body?.deliveryAddress || '').trim();
      const paymentMethod = String(req.body?.paymentMethod || 'Demo Card').trim();
      const rawIdempotency =
        typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey.trim() : '';
      const idempotencyKey =
        rawIdempotency && /^[a-zA-Z0-9_-]{12,100}$/.test(rawIdempotency) ? rawIdempotency : null;

      const ALLOWED_PAYMENT_METHODS = new Set(['Demo Card', 'Demo UPI', 'Cash on Delivery']);
      if (!ALLOWED_PAYMENT_METHODS.has(paymentMethod)) {
        res.status(400).json({ error: 'Unsupported payment method selected.' });
        return;
      }

      if (
        customerName.length < 2 ||
        customerName.length > 120 ||
        phone.length < 7 ||
        phone.length > 32 ||
        !/^[0-9+\-\s()]{7,32}$/.test(phone) ||
        deliveryAddress.length < 8 ||
        deliveryAddress.length > 500
      ) {
        res.status(400).json({
          error: 'Please enter a valid name, phone number, and complete delivery address.',
        });
        return;
      }

      // Idempotency replay protection (prevents duplicate charges & stock decrements)
      if (idempotencyKey) {
        const existingOrder = db
          .prepare('SELECT * FROM orders WHERE idempotency_key = ?')
          .get(idempotencyKey) as { id: number; user_id: number | null; session_id: string } | undefined;
        if (existingOrder) {
          const sameOwner =
            (userId && existingOrder.user_id === userId) ||
            (sessionId && existingOrder.session_id === sessionId);
          if (!sameOwner) {
            res.status(409).json({ error: 'Duplicate checkout key detected.' });
            return;
          }
          const existingItems = db
            .prepare('SELECT * FROM order_items WHERE order_id = ?')
            .all(existingOrder.id);
          res.status(200).json({ order: existingOrder, items: existingItems });
          return;
        }
      }

      const cart = buildCartResponse(db, sessionId, userId ?? undefined);
      if (cart.items.length === 0) {
        res.status(400).json({ error: 'Your shopping cart is empty.' });
        return;
      }

      db.exec('BEGIN IMMEDIATE;');
      try {
        // Verify and decrement stock atomically using guarded UPDATEs
        for (const item of cart.items) {
          if (item.itemKind === 'product' && item.productId) {
            const prod = db
              .prepare('SELECT stock_quantity, name FROM products WHERE id = ?')
              .get(item.productId) as { stock_quantity: number; name: string } | undefined;
            if (!prod) throw new Error('A product in your cart is no longer available.');
            const upd = db
              .prepare('UPDATE products SET stock_quantity = stock_quantity - ? WHERE id = ? AND stock_quantity >= ?')
              .run(item.quantity, item.productId, item.quantity);
            if (upd.changes !== 1) {
              throw new Error(`Insufficient stock for ${prod.name}.`);
            }
          } else if (item.itemKind === 'bundle' && item.bundleId) {
            const bItems = db
              .prepare('SELECT product_id, quantity FROM bundle_items WHERE bundle_id = ?')
              .all(item.bundleId) as Array<{ product_id: number; quantity: number }>;
            for (const bi of bItems) {
              const need = bi.quantity * item.quantity;
              const prod = db
                .prepare('SELECT stock_quantity, name FROM products WHERE id = ?')
                .get(bi.product_id) as { stock_quantity: number; name: string } | undefined;
              if (!prod) throw new Error('A combo accessory is no longer available.');
              const upd = db
                .prepare('UPDATE products SET stock_quantity = stock_quantity - ? WHERE id = ? AND stock_quantity >= ?')
                .run(need, bi.product_id, need);
              if (upd.changes !== 1) {
                throw new Error(`Insufficient stock for ${prod.name} inside combo.`);
              }
            }
          }
        }

        const orderNumber = `MM-${Date.now().toString().slice(-6)}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
        const paymentStatus =
          paymentMethod === 'Cash on Delivery' ? 'Cash on Delivery' : 'Demo Payment Approved';

        const orderRes = db
          .prepare(
            `INSERT INTO orders (order_number, user_id, session_id, idempotency_key, customer_name, phone, delivery_address, payment_method, payment_status, subtotal, discount_total, total_amount, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Confirmed')`
          )
          .run(
            orderNumber,
            userId,
            effectiveSessionId,
            idempotencyKey,
            customerName,
            phone,
            deliveryAddress,
            paymentMethod,
            paymentStatus,
            cart.subtotal,
            cart.savings,
            cart.grandTotal
          );

        const orderId = Number(orderRes.lastInsertRowid);
        const insertOrderItem = db.prepare(
          `INSERT INTO order_items (order_id, item_kind, product_id, bundle_id, item_name, unit_price, quantity, line_total)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        );
        for (const item of cart.items) {
          insertOrderItem.run(
            orderId,
            item.itemKind,
            item.productId,
            item.bundleId,
            item.name,
            item.unitPrice,
            item.quantity,
            item.lineTotal
          );
        }

        db.prepare(
          `DELETE FROM cart_items WHERE ${userId ? '(user_id = ? OR session_id = ?)' : 'session_id = ?'}`
        ).run(...(userId ? [userId, effectiveSessionId] : [effectiveSessionId]));

        db.exec('COMMIT;');

        const createdOrder = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
        const createdItems = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(orderId);

        logSecurityEvent(db, {
          eventType: 'order_created',
          actorRole: userId ? 'customer' : 'anonymous',
          actorId: userId,
          ipAddress: getClientIp(req),
          target: orderNumber,
          status: 'success',
          details: { totalAmount: cart.grandTotal, paymentMethod },
        });

        res.status(201).json({ order: createdOrder, items: createdItems });
      } catch (err) {
        db.exec('ROLLBACK;');
        res.status(400).json({ error: err instanceof Error ? err.message : 'Checkout failed.' });
      }
    }
  );

  app.get('/api/orders', requireCustomer, (req: AuthedRequest, res) => {
    const orders = db
      .prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC')
      .all(req.authUser!.sub) as Array<{ id: number }>;

    const enriched = orders.map((ord) => ({
      ...ord,
      items: db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(ord.id),
    }));
    res.json({ orders: enriched });
  });

  app.get(
    '/api/orders/track/:orderNumber',
    rateLimitMiddleware('order_track', 20, 5 * 60 * 1000),
    optionalCustomerAuth,
    (req: AuthedRequest, res) => {
      const orderNumber = String(req.params.orderNumber || '').trim();
      if (!/^[a-zA-Z0-9-]{6,40}$/.test(orderNumber)) {
        res.status(400).json({ error: 'Invalid order number format.' });
        return;
      }
      const ord = db.prepare('SELECT * FROM orders WHERE order_number = ?').get(orderNumber) as
        | {
            id: number;
            order_number: string;
            user_id: number | null;
            session_id: string;
            customer_name: string;
            phone: string;
            delivery_address: string;
            payment_method: string;
            payment_status: string;
            subtotal: number;
            discount_total: number;
            total_amount: number;
            status: string;
            created_at: string;
          }
        | undefined;
      if (!ord) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }
      const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(ord.id);
      const isOwner =
        (req.authUser && ord.user_id === req.authUser.sub) ||
        (req.cartSessionId && ord.session_id && ord.session_id === req.cartSessionId);

      if (isOwner) {
        res.json({ order: { ...ord, items } });
        return;
      }

      // Public order lookup masks PII (address & full phone/last name) to prevent order-scraping
      res.json({
        order: {
          id: ord.id,
          order_number: ord.order_number,
          customer_name: maskCustomerName(ord.customer_name),
          phone: maskPhone(ord.phone),
          delivery_address: 'Verified delivery address on file (sign in to view full address)',
          payment_method: ord.payment_method,
          payment_status: ord.payment_status,
          subtotal: ord.subtotal,
          discount_total: ord.discount_total,
          total_amount: ord.total_amount,
          status: ord.status,
          created_at: ord.created_at,
          items,
        },
      });
    }
  );

  // ==================== AI VOICE SHOPPING ASSISTANT API ====================

  app.post(
    '/api/voice-assistant/chat',
    rateLimitMiddleware('voice_ai', 40, 10 * 60 * 1000),
    optionalCustomerAuth,
    async (req: AuthedRequest, res) => {
      if (!req.cartSessionId && !req.authUser?.sub) {
        res.status(400).json({ error: 'Missing active shopping session.' });
        return;
      }

      const rawMessage = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
      if (rawMessage.length < 1 || rawMessage.length > 500) {
        res.status(400).json({ error: 'Please speak or type a question between 1 and 500 characters.' });
        return;
      }

      const lang: 'en-IN' | 'ta-IN' = req.body?.lang === 'ta-IN' ? 'ta-IN' : 'en-IN';
      const currentProductId =
        req.body?.currentProductId !== undefined && req.body?.currentProductId !== null
          ? Number(req.body.currentProductId)
          : null;

      const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
      const history: Array<{ role: 'user' | 'assistant'; text: string }> = rawHistory
        .slice(-8)
        .filter(
          (t: unknown): t is { role?: string; text?: string } =>
            Boolean(t && typeof t === 'object' && typeof (t as { text?: unknown }).text === 'string')
        )
        .map((t: { role?: string; text?: string }) => ({
          role: t.role === 'assistant' ? 'assistant' : 'user',
          text: String(t.text || '').trim().slice(0, 500),
        }));

      try {
        const result = await handleVoiceChat(
          {
            db,
            sessionId: req.cartSessionId,
            userId: req.authUser?.sub,
            getCart: () => buildCartResponse(db, req.cartSessionId, req.authUser?.sub),
          },
          {
            message: rawMessage,
            lang,
            history,
            currentProductId:
              currentProductId && Number.isInteger(currentProductId) && currentProductId > 0
                ? currentProductId
                : null,
          }
        );
        res.json(result);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Voice assistant request failed.';
        res.status(502).json({ error: msg });
      }
    }
  );

  app.post(
    '/api/voice-assistant/tts',
    rateLimitMiddleware('voice_tts', 40, 10 * 60 * 1000),
    optionalCustomerAuth,
    async (req: AuthedRequest, res) => {
      if (!req.cartSessionId && !req.authUser?.sub) {
        res.status(400).json({ error: 'Missing active shopping session.' });
        return;
      }
      const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      if (!text || text.length > 800) {
        res.status(400).json({ error: 'Valid text is required for speech output.' });
        return;
      }
      const lang: 'en-IN' | 'ta-IN' = req.body?.lang === 'ta-IN' ? 'ta-IN' : 'en-IN';
      try {
        const audio = await synthesizeVoiceSpeech(text, lang);
        res.json(audio);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Speech synthesis unavailable.';
        res.status(502).json({ error: msg });
      }
    }
  );

  app.post(
    '/api/voice-assistant/transcribe',
    rateLimitMiddleware('voice_stt', 30, 10 * 60 * 1000),
    optionalCustomerAuth,
    (req: AuthedRequest, res) => {
      if (!req.cartSessionId && !req.authUser?.sub) {
        res.status(400).json({ error: 'Missing active shopping session.' });
        return;
      }
      voiceAudioUpload.single('audio')(req, res, async (err) => {
        if (err) {
          res.status(400).json({ error: err.message || 'Audio upload failed.' });
          return;
        }
        if (!req.file || !req.file.buffer || req.file.buffer.length < 100) {
          res.status(400).json({ error: 'No audio recording provided.' });
          return;
        }
        const mime = req.file.mimetype || 'audio/webm';
        if (!mime.startsWith('audio/') && mime !== 'video/webm') {
          res.status(400).json({ error: 'Unsupported audio format.' });
          return;
        }
        const lang: 'en-IN' | 'ta-IN' = req.body?.lang === 'ta-IN' ? 'ta-IN' : 'en-IN';
        try {
          const out = await transcribeVoiceAudio(req.file.buffer, mime.replace('video/', 'audio/'), lang);
          res.json(out);
        } catch (err2) {
          const msg = err2 instanceof Error ? err2.message : 'Audio transcription failed.';
          res.status(502).json({ error: msg });
        }
      });
    }
  );

  // ==================== NEWSLETTER & CONTACT API ====================

  app.post('/api/newsletter', rateLimitMiddleware('newsletter', 10, 15 * 60 * 1000), (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Enter a valid email address.' });
      return;
    }
    db.prepare('INSERT OR IGNORE INTO newsletter_subscribers (email) VALUES (?)').run(email);
    res.json({ ok: true, message: 'Subscribed to MobileMart product & compatibility updates.' });
  });

  app.post('/api/contact', rateLimitMiddleware('contact', 10, 15 * 60 * 1000), (req, res) => {
    const name = String(req.body?.name || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const subject = String(req.body?.subject || '').trim();
    const message = String(req.body?.message || '').trim();
    if (
      name.length < 2 ||
      name.length > 120 ||
      !isValidEmail(email) ||
      subject.length > 160 ||
      message.length < 2 ||
      message.length > 2000
    ) {
      res.status(400).json({ error: 'Please complete your name, valid email, and message.' });
      return;
    }
    db.prepare('INSERT INTO contact_messages (name, email, subject, message) VALUES (?, ?, ?, ?)').run(
      name,
      email,
      subject || 'Store Inquiry',
      message
    );
    res.json({ ok: true, message: 'Message received. Our support team will respond shortly.' });
  });

  // ==================== ADMIN AUTH & BOOTSTRAP API ====================

  app.get('/api/admin/status', (_req, res) => {
    const countRow = db.prepare('SELECT COUNT(*) AS count FROM admins').get() as { count: number };
    const envConfigured = Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
    res.json({
      hasAdminAccount: countRow.count > 0,
      envPasscodeConfigured: envConfigured,
    });
  });

  app.post('/api/admin/bootstrap', rateLimitMiddleware('admin_auth', 10, 15 * 60 * 1000), (req, res) => {
    const envConfigured = Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
    if (envConfigured) {
      res.status(403).json({ error: 'Admin passcode is managed via environment configuration.' });
      return;
    }
    const countRow = db.prepare('SELECT COUNT(*) AS count FROM admins').get() as { count: number };
    if (countRow.count > 0) {
      res.status(409).json({ error: 'Administrator account has already been claimed. Please sign in.' });
      return;
    }

    const username = String(req.body?.username || 'admin').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (username.length < 2 || username.length > 60 || !isValidEmail(email) || !isStrongPassword(password)) {
      res.status(400).json({
        error: 'Provide username, valid email, and a password of 8+ characters including letters and numbers.',
      });
      return;
    }

    const passwordHash = hashPassword(password);
    const result = db
      .prepare('INSERT INTO admins (username, email, password_hash, role, token_version) VALUES (?, ?, ?, ?, 1)')
      .run(username, email, passwordHash, 'admin');

    const adminId = Number(result.lastInsertRowid);
    const token = signToken(
      { sub: adminId, role: 'admin', email, name: username, ver: 1 },
      60 * 60 * 12
    );

    logSecurityEvent(db, {
      eventType: 'admin_bootstrap_claimed',
      actorRole: 'admin',
      actorId: adminId,
      actorLabel: email,
      ipAddress: getClientIp(req),
      target: '/api/admin/bootstrap',
      status: 'success',
    });

    res.status(201).json({
      token,
      admin: { id: adminId, username, email, role: 'admin' },
    });
  });

  app.post('/api/admin/login', rateLimitMiddleware('admin_auth', 15, 15 * 60 * 1000), (req, res) => {
    const identifier = String(req.body?.identifier || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const envPasscode = process.env.ADMIN_PASSCODE?.trim();
    const ip = getClientIp(req);
    const ipKey = `admin_ip:${ip}`;
    const idKey = `admin_id:${identifier || 'default'}`;

    const lockedSec = Math.max(isLoginLocked(ipKey), isLoginLocked(idKey));
    if (lockedSec > 0) {
      res.setHeader('Retry-After', String(lockedSec));
      logSecurityEvent(db, {
        eventType: 'admin_login_locked',
        actorRole: 'anonymous',
        actorLabel: identifier,
        ipAddress: ip,
        target: '/api/admin/login',
        status: 'blocked',
      });
      res.status(429).json({
        error: 'Too many failed administrator sign-in attempts. Please wait 15 minutes and try again.',
      });
      return;
    }

    if (password.length === 0 || password.length > 128) {
      res.status(400).json({ error: 'Invalid administrator credentials.' });
      return;
    }

    if (envPasscode) {
      const a = Buffer.from(password);
      const b = Buffer.from(envPasscode);
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        clearLoginFailures(ipKey);
        clearLoginFailures(idKey);
        const token = signToken(
          { sub: 0, role: 'admin', email: identifier || 'admin@mobilemart.local', name: 'Administrator', ver: 1 },
          60 * 60 * 12
        );
        logSecurityEvent(db, {
          eventType: 'admin_login_success',
          actorRole: 'admin',
          actorId: 0,
          actorLabel: identifier || 'env_passcode_admin',
          ipAddress: ip,
          target: '/api/admin/login',
          status: 'success',
        });
        res.json({
          token,
          admin: { id: 0, username: 'admin', email: identifier || 'admin@mobilemart.local', role: 'admin' },
        });
        return;
      }
      const lockedNow = recordLoginFailure(ipKey) || recordLoginFailure(idKey);
      logSecurityEvent(db, {
        eventType: lockedNow ? 'admin_login_lockout_triggered' : 'admin_login_failed',
        actorRole: 'anonymous',
        actorLabel: identifier,
        ipAddress: ip,
        target: '/api/admin/login',
        status: lockedNow ? 'blocked' : 'warning',
      });
      res.status(401).json({ error: 'Invalid administrator credentials.' });
      return;
    }

    const admin = db
      .prepare('SELECT id, username, email, password_hash, role, token_version FROM admins WHERE LOWER(email) = ? OR LOWER(username) = ?')
      .get(identifier, identifier) as
      | { id: number; username: string; email: string; password_hash: string; role: string; token_version: number }
      | undefined;

    if (!admin || !verifyPassword(password, admin.password_hash)) {
      const lockedNow = recordLoginFailure(ipKey) || recordLoginFailure(idKey);
      logSecurityEvent(db, {
        eventType: lockedNow ? 'admin_login_lockout_triggered' : 'admin_login_failed',
        actorRole: 'anonymous',
        actorLabel: identifier,
        ipAddress: ip,
        target: '/api/admin/login',
        status: lockedNow ? 'blocked' : 'warning',
      });
      res.status(401).json({ error: 'Invalid administrator credentials.' });
      return;
    }

    clearLoginFailures(ipKey);
    clearLoginFailures(idKey);

    const token = signToken(
      { sub: admin.id, role: 'admin', email: admin.email, name: admin.username, ver: admin.token_version || 1 },
      60 * 60 * 12
    );
    logSecurityEvent(db, {
      eventType: 'admin_login_success',
      actorRole: 'admin',
      actorId: admin.id,
      actorLabel: admin.email,
      ipAddress: ip,
      target: '/api/admin/login',
      status: 'success',
    });
    res.json({
      token,
      admin: { id: admin.id, username: admin.username, email: admin.email, role: admin.role },
    });
  });

  app.post('/api/admin/logout', requireAdmin, (req: AuthedRequest, res) => {
    if (req.authUser!.sub > 0) {
      db.prepare('UPDATE admins SET token_version = token_version + 1 WHERE id = ?').run(req.authUser!.sub);
    }
    logSecurityEvent(db, {
      eventType: 'admin_logout',
      actorRole: 'admin',
      actorId: req.authUser!.sub,
      actorLabel: req.authUser!.email,
      ipAddress: getClientIp(req),
      target: '/api/admin/logout',
      status: 'info',
    });
    res.json({ ok: true });
  });

  // ==================== ADMIN MANAGEMENT API ====================

  app.get('/api/admin/dashboard', requireAdmin, (_req, res) => {
    const totalProducts = (db.prepare('SELECT COUNT(*) AS count FROM products').get() as { count: number }).count;
    const totalCustomers = (db.prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number }).count;
    const totalOrders = (db.prepare('SELECT COUNT(*) AS count FROM orders').get() as { count: number }).count;
    const totalSales =
      (
        db
          .prepare("SELECT COALESCE(SUM(total_amount), 0) AS total FROM orders WHERE status != 'Cancelled'")
          .get() as { total: number }
      ).total || 0;
    const pendingCompat = (
      db.prepare('SELECT COUNT(*) AS count FROM accessory_compatibility WHERE admin_approved = 0').get() as {
        count: number;
      }
    ).count;

    const lowStockProducts = (
      db
        .prepare(`${PRODUCT_BASE_SELECT} WHERE p.stock_quantity <= 15 ORDER BY p.stock_quantity ASC LIMIT 12`)
        .all() as unknown as DbProductRow[]
    ).map(formatProduct);

    const recentOrders = db.prepare('SELECT * FROM orders ORDER BY id DESC LIMIT 8').all();

    res.json({
      stats: {
        totalProducts,
        totalCustomers,
        totalOrders,
        totalSales: roundMoney(totalSales),
        lowStockCount: lowStockProducts.length,
        pendingCompatibilityCount: pendingCompat,
      },
      lowStockProducts,
      recentOrders,
    });
  });

  app.get('/api/admin/audit-logs', requireAdmin, (_req, res) => {
    const logs = db
      .prepare('SELECT * FROM security_audit_logs ORDER BY id DESC LIMIT 100')
      .all();
    res.json({ logs });
  });

  app.post('/api/admin/upload', requireAdmin, (req: AuthedRequest, res) => {
    upload.single('image')(req, res, (err) => {
      if (err) {
        res.status(400).json({ error: err.message || 'Image upload failed.' });
        return;
      }
      if (!req.file || !req.file.buffer) {
        res.status(400).json({ error: 'No image file provided.' });
        return;
      }

      const verified = verifyImageMagicBytes(req.file.buffer);
      if (!verified) {
        logSecurityEvent(db, {
          eventType: 'blocked_invalid_upload',
          actorRole: 'admin',
          actorId: req.authUser!.sub,
          actorLabel: req.authUser!.email,
          ipAddress: getClientIp(req),
          target: '/api/admin/upload',
          status: 'blocked',
          details: { declaredMime: req.file.mimetype, size: req.file.size },
        });
        res.status(400).json({
          error: 'Invalid image signature. Only genuine JPG, PNG, and WebP files are allowed.',
        });
        return;
      }

      if (!fs.existsSync(UPLOADS_DIR)) {
        fs.mkdirSync(UPLOADS_DIR, { recursive: true });
      }
      const safeName = `mm-${Date.now()}-${crypto.randomUUID()}${verified.ext}`;
      const resolvedDest = path.resolve(UPLOADS_DIR, safeName);
      if (!resolvedDest.startsWith(path.resolve(UPLOADS_DIR) + path.sep)) {
        res.status(400).json({ error: 'Invalid upload destination.' });
        return;
      }
      fs.writeFileSync(resolvedDest, req.file.buffer, { mode: 0o644 });

      logSecurityEvent(db, {
        eventType: 'admin_image_upload',
        actorRole: 'admin',
        actorId: req.authUser!.sub,
        actorLabel: req.authUser!.email,
        ipAddress: getClientIp(req),
        target: safeName,
        status: 'success',
      });

      res.json({ url: `/uploads/${safeName}` });
    });
  });

  app.get('/api/admin/products', requireAdmin, (_req, res) => {
    const rows = db.prepare(`${PRODUCT_BASE_SELECT} ORDER BY p.id DESC`).all() as unknown as DbProductRow[];
    const categories = db.prepare('SELECT * FROM categories ORDER BY display_order ASC').all();
    const brands = db.prepare('SELECT * FROM brands ORDER BY name ASC').all();
    res.json({ products: rows.map(formatProduct), categories, brands });
  });

  app.post('/api/admin/products', requireAdmin, (req: AuthedRequest, res) => {
    const name = String(req.body?.name || '').trim().slice(0, 180);
    const brandName = String(req.body?.brandName || '').trim().slice(0, 80);
    const modelNumber = String(req.body?.modelNumber || '').trim().slice(0, 80);
    const barcode = String(req.body?.barcode || '').trim().slice(0, 64);
    const categoryId = Number(req.body?.categoryId);
    const description = String(req.body?.description || '').trim().slice(0, 2000);
    const price = Number(req.body?.price);
    const rawStock = Number(req.body?.stockQuantity ?? 0);
    const stockQuantity = Number.isInteger(rawStock) ? rawStock : Math.floor(rawStock);
    const image = String(req.body?.image || '').trim();
    const itemType = req.body?.itemType === 'phone' ? 'phone' : 'accessory';
    const isOriginalBrand = req.body?.isOriginalBrand ? 1 : 0;
    const isTestBarcode = req.body?.isTestBarcode === false ? 0 : 1;
    const isFeatured = req.body?.isFeatured ? 1 : 0;
    const isBestseller = req.body?.isBestseller ? 1 : 0;
    const linkedModelId = req.body?.linkedMobileModelId ? Number(req.body.linkedMobileModelId) : null;
    const specifications = JSON.stringify(sanitizeSpecs(req.body?.specifications));

    if (
      !name ||
      !brandName ||
      !modelNumber ||
      !barcode ||
      !isPositiveInt(categoryId) ||
      !Number.isFinite(price) ||
      price < 0 ||
      price > 10000000 ||
      !Number.isFinite(stockQuantity) ||
      stockQuantity < 0 ||
      stockQuantity > 100000 ||
      !isSafeImageUrl(image) ||
      (linkedModelId !== null && !isPositiveInt(linkedModelId))
    ) {
      res.status(400).json({ error: 'Complete all required product fields with valid safe values.' });
      return;
    }

    const dup = db.prepare('SELECT id FROM products WHERE barcode = ?').get(barcode);
    if (dup) {
      res.status(409).json({ error: `Barcode "${barcode}" is already assigned to another product.` });
      return;
    }

    let brandRow = db.prepare('SELECT id FROM brands WHERE LOWER(name) = LOWER(?)').get(brandName) as
      | { id: number }
      | undefined;
    if (!brandRow) {
      const bRes = db.prepare('INSERT INTO brands (name, is_phone_oem) VALUES (?, ?)').run(brandName, 0);
      brandRow = { id: Number(bRes.lastInsertRowid) };
    }

    const resInsert = db
      .prepare(
        `INSERT INTO products
         (name, brand_id, model_number, barcode, is_test_barcode, category_id, description, specifications, price, stock_quantity, image, item_type, is_original_brand, linked_mobile_model_id, is_featured, is_bestseller)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        name,
        brandRow.id,
        modelNumber,
        barcode,
        isTestBarcode,
        categoryId,
        description || `${brandName} ${name} (${modelNumber})`,
        specifications,
        roundMoney(price),
        stockQuantity,
        image,
        itemType,
        isOriginalBrand,
        linkedModelId,
        isFeatured,
        isBestseller
      );

    const newId = Number(resInsert.lastInsertRowid);
    const created = db
      .prepare(`${PRODUCT_BASE_SELECT} WHERE p.id = ?`)
      .get(newId) as unknown as DbProductRow;

    logSecurityEvent(db, {
      eventType: 'admin_product_created',
      actorRole: 'admin',
      actorId: req.authUser!.sub,
      actorLabel: req.authUser!.email,
      ipAddress: getClientIp(req),
      target: `product:${newId}`,
      status: 'success',
      details: { barcode, price: roundMoney(price) },
    });

    res.status(201).json({ product: formatProduct(created) });
  });

  app.put('/api/admin/products/:id', requireAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    if (!isPositiveInt(id)) {
      res.status(400).json({ error: 'Invalid product ID.' });
      return;
    }
    const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
    if (!existing) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }

    const name = String(req.body?.name || '').trim().slice(0, 180);
    const brandName = String(req.body?.brandName || '').trim().slice(0, 80);
    const modelNumber = String(req.body?.modelNumber || '').trim().slice(0, 80);
    const barcode = String(req.body?.barcode || '').trim().slice(0, 64);
    const categoryId = Number(req.body?.categoryId);
    const description = String(req.body?.description || '').trim().slice(0, 2000);
    const price = Number(req.body?.price);
    const rawStock = Number(req.body?.stockQuantity ?? 0);
    const stockQuantity = Number.isInteger(rawStock) ? rawStock : Math.floor(rawStock);
    const image = String(req.body?.image || '').trim();
    const itemType = req.body?.itemType === 'phone' ? 'phone' : 'accessory';
    const isOriginalBrand = req.body?.isOriginalBrand ? 1 : 0;
    const isTestBarcode = req.body?.isTestBarcode === false ? 0 : 1;
    const isFeatured = req.body?.isFeatured ? 1 : 0;
    const isBestseller = req.body?.isBestseller ? 1 : 0;
    const linkedModelId = req.body?.linkedMobileModelId ? Number(req.body.linkedMobileModelId) : null;
    const specifications = JSON.stringify(sanitizeSpecs(req.body?.specifications));

    if (
      !name ||
      !brandName ||
      !modelNumber ||
      !barcode ||
      !isPositiveInt(categoryId) ||
      !Number.isFinite(price) ||
      price < 0 ||
      price > 10000000 ||
      !Number.isFinite(stockQuantity) ||
      stockQuantity < 0 ||
      stockQuantity > 100000 ||
      !isSafeImageUrl(image) ||
      (linkedModelId !== null && !isPositiveInt(linkedModelId))
    ) {
      res.status(400).json({ error: 'Invalid product fields.' });
      return;
    }

    const dup = db.prepare('SELECT id FROM products WHERE barcode = ? AND id != ?').get(barcode, id);
    if (dup) {
      res.status(409).json({ error: `Barcode "${barcode}" is already assigned to another product.` });
      return;
    }

    let brandRow = db.prepare('SELECT id FROM brands WHERE LOWER(name) = LOWER(?)').get(brandName) as
      | { id: number }
      | undefined;
    if (!brandRow) {
      const bRes = db.prepare('INSERT INTO brands (name, is_phone_oem) VALUES (?, ?)').run(brandName, 0);
      brandRow = { id: Number(bRes.lastInsertRowid) };
    }

    db.prepare(
      `UPDATE products
       SET name = ?, brand_id = ?, model_number = ?, barcode = ?, is_test_barcode = ?, category_id = ?,
           description = ?, specifications = ?, price = ?, stock_quantity = ?, image = ?, item_type = ?,
           is_original_brand = ?, linked_mobile_model_id = ?, is_featured = ?, is_bestseller = ?
       WHERE id = ?`
    ).run(
      name,
      brandRow.id,
      modelNumber,
      barcode,
      isTestBarcode,
      categoryId,
      description,
      specifications,
      roundMoney(price),
      stockQuantity,
      image,
      itemType,
      isOriginalBrand,
      linkedModelId,
      isFeatured,
      isBestseller,
      id
    );

    const updated = db.prepare(`${PRODUCT_BASE_SELECT} WHERE p.id = ?`).get(id) as unknown as DbProductRow;
    logSecurityEvent(db, {
      eventType: 'admin_product_updated',
      actorRole: 'admin',
      actorId: req.authUser!.sub,
      actorLabel: req.authUser!.email,
      ipAddress: getClientIp(req),
      target: `product:${id}`,
      status: 'success',
      details: { price: roundMoney(price), stockQuantity },
    });
    res.json({ product: formatProduct(updated) });
  });

  app.delete('/api/admin/products/:id', requireAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    if (!isPositiveInt(id)) {
      res.status(400).json({ error: 'Invalid product ID.' });
      return;
    }
    db.prepare('DELETE FROM products WHERE id = ?').run(id);
    logSecurityEvent(db, {
      eventType: 'admin_product_deleted',
      actorRole: 'admin',
      actorId: req.authUser!.sub,
      actorLabel: req.authUser!.email,
      ipAddress: getClientIp(req),
      target: `product:${id}`,
      status: 'warning',
    });
    res.json({ ok: true });
  });

  app.get('/api/admin/orders', requireAdmin, (_req, res) => {
    const orders = db.prepare('SELECT * FROM orders ORDER BY id DESC').all() as Array<{ id: number }>;
    const enriched = orders.map((o) => ({
      ...o,
      items: db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(o.id),
    }));
    res.json({ orders: enriched });
  });

  app.put('/api/admin/orders/:id/status', requireAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    if (!isPositiveInt(id)) {
      res.status(400).json({ error: 'Invalid order ID.' });
      return;
    }
    const status = String(req.body?.status || '');
    const allowed = new Set(['Pending', 'Confirmed', 'Shipped', 'Delivered', 'Cancelled']);
    if (!allowed.has(status)) {
      res.status(400).json({ error: 'Invalid order status.' });
      return;
    }
    db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(status, id);
    logSecurityEvent(db, {
      eventType: 'admin_order_status_updated',
      actorRole: 'admin',
      actorId: req.authUser!.sub,
      actorLabel: req.authUser!.email,
      ipAddress: getClientIp(req),
      target: `order:${id}`,
      status: 'info',
      details: { status },
    });
    res.json({ ok: true });
  });

  app.get('/api/admin/customers', requireAdmin, (_req, res) => {
    const customers = db
      .prepare(
        `SELECT u.id, u.full_name, u.email, u.phone, u.default_address, u.created_at,
                COUNT(o.id) AS order_count,
                COALESCE(SUM(o.total_amount), 0) AS total_spent
         FROM users u
         LEFT JOIN orders o ON o.user_id = u.id AND o.status != 'Cancelled'
         GROUP BY u.id
         ORDER BY u.id DESC`
      )
      .all();
    res.json({ customers });
  });

  // Admin Mobile Brands & Models
  app.post('/api/admin/mobile-brands', requireAdmin, (req: AuthedRequest, res) => {
    const name = String(req.body?.name || '').trim().slice(0, 80);
    if (!name) {
      res.status(400).json({ error: 'Brand name required.' });
      return;
    }
    db.prepare('INSERT OR IGNORE INTO mobile_brands (name) VALUES (?)').run(name);
    const row = db.prepare('SELECT * FROM mobile_brands WHERE name = ?').get(name);
    logSecurityEvent(db, {
      eventType: 'admin_mobile_brand_created',
      actorRole: 'admin',
      actorId: req.authUser!.sub,
      actorLabel: req.authUser!.email,
      ipAddress: getClientIp(req),
      target: name,
      status: 'success',
    });
    res.status(201).json({ brand: row });
  });

  app.post('/api/admin/mobile-models', requireAdmin, (req: AuthedRequest, res) => {
    const mobileBrandId = Number(req.body?.mobileBrandId);
    const modelName = String(req.body?.modelName || '').trim().slice(0, 120);
    const modelCode = String(req.body?.modelCode || '').trim().slice(0, 60);
    const releaseYear = Math.floor(Number(req.body?.releaseYear || 2024));
    const dimensionsMm = String(req.body?.dimensionsMm || '').trim().slice(0, 60);
    const screenSizeIn = String(req.body?.screenSizeIn || '').trim().slice(0, 20);
    const connectorType = String(req.body?.connectorType || 'USB-C').trim().slice(0, 40);
    const maxChargingWatts = Math.floor(Number(req.body?.maxChargingWatts || 25));
    const wirelessCharging = String(req.body?.wirelessCharging || 'No').trim().slice(0, 40);
    const audioJack = req.body?.audioJack ? 1 : 0;

    if (!isPositiveInt(mobileBrandId) || !modelName) {
      res.status(400).json({ error: 'Mobile brand and model name are required.' });
      return;
    }

    try {
      const result = db
        .prepare(
          `INSERT INTO mobile_models
           (mobile_brand_id, model_name, model_code, release_year, dimensions_mm, screen_size_in, connector_type, max_charging_watts, wireless_charging, audio_jack)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          mobileBrandId,
          modelName,
          modelCode,
          releaseYear,
          dimensionsMm,
          screenSizeIn,
          connectorType,
          maxChargingWatts,
          wirelessCharging,
          audioJack
        );
      const id = Number(result.lastInsertRowid);
      logSecurityEvent(db, {
        eventType: 'admin_mobile_model_created',
        actorRole: 'admin',
        actorId: req.authUser!.sub,
        actorLabel: req.authUser!.email,
        ipAddress: getClientIp(req),
        target: `model:${id}`,
        status: 'success',
      });
      res.status(201).json({ id });
    } catch {
      res.status(409).json({ error: 'This mobile model already exists for the selected brand.' });
    }
  });

  app.delete('/api/admin/mobile-models/:id', requireAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    if (!isPositiveInt(id)) {
      res.status(400).json({ error: 'Invalid model ID.' });
      return;
    }
    db.prepare('DELETE FROM mobile_models WHERE id = ?').run(id);
    logSecurityEvent(db, {
      eventType: 'admin_mobile_model_deleted',
      actorRole: 'admin',
      actorId: req.authUser!.sub,
      actorLabel: req.authUser!.email,
      ipAddress: getClientIp(req),
      target: `model:${id}`,
      status: 'warning',
    });
    res.json({ ok: true });
  });

  // Admin Compatibility Management
  app.get('/api/admin/compatibility', requireAdmin, (_req, res) => {
    const records = db
      .prepare(
        `SELECT ac.*, mm.model_name, mm.model_code, mb.name AS mobile_brand_name,
                p.name AS product_name, p.model_number, p.is_original_brand,
                b.name AS product_brand_name, c.name AS category_name
         FROM accessory_compatibility ac
         JOIN mobile_models mm ON mm.id = ac.mobile_model_id
         JOIN mobile_brands mb ON mb.id = mm.mobile_brand_id
         JOIN products p ON p.id = ac.product_id
         JOIN brands b ON b.id = p.brand_id
         JOIN categories c ON c.id = p.category_id
         ORDER BY ac.admin_approved ASC, ac.id DESC`
      )
      .all();
    res.json({ records });
  });

  app.post('/api/admin/compatibility', requireAdmin, (req: AuthedRequest, res) => {
    const mobileModelId = Number(req.body?.mobileModelId);
    const productId = Number(req.body?.productId);
    const status = String(req.body?.compatibilityStatus || 'compatible');
    const source = String(req.body?.verificationSource || 'Admin Verification').trim().slice(0, 100);
    const notes = String(req.body?.notes || '').trim().slice(0, 300);
    const adminApproved = req.body?.adminApproved ? 1 : 0;

    if (!isPositiveInt(mobileModelId) || !isPositiveInt(productId) || !['compatible', 'incompatible', 'unverified'].includes(status)) {
      res.status(400).json({ error: 'Invalid compatibility payload.' });
      return;
    }

    db.prepare(
      `INSERT INTO accessory_compatibility (mobile_model_id, product_id, compatibility_status, verification_source, notes, admin_approved)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(mobile_model_id, product_id)
       DO UPDATE SET compatibility_status = excluded.compatibility_status,
                     verification_source = excluded.verification_source,
                     notes = excluded.notes,
                     admin_approved = excluded.admin_approved`
    ).run(mobileModelId, productId, status, source, notes, adminApproved);

    logSecurityEvent(db, {
      eventType: 'admin_compatibility_saved',
      actorRole: 'admin',
      actorId: req.authUser!.sub,
      actorLabel: req.authUser!.email,
      ipAddress: getClientIp(req),
      target: `model:${mobileModelId}:product:${productId}`,
      status: 'success',
    });

    res.status(201).json({ ok: true });
  });

  app.put('/api/admin/compatibility/:id', requireAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    if (!isPositiveInt(id)) {
      res.status(400).json({ error: 'Invalid record ID.' });
      return;
    }
    const status = String(req.body?.compatibilityStatus || 'compatible');
    const adminApproved = req.body?.adminApproved ? 1 : 0;
    const verificationSource = String(req.body?.verificationSource || 'Admin Approved').trim().slice(0, 100);
    const notes = String(req.body?.notes || '').trim().slice(0, 300);

    if (!['compatible', 'incompatible', 'unverified'].includes(status)) {
      res.status(400).json({ error: 'Invalid status.' });
      return;
    }

    db.prepare(
      `UPDATE accessory_compatibility
       SET compatibility_status = ?, admin_approved = ?, verification_source = ?, notes = ?
       WHERE id = ?`
    ).run(status, adminApproved, verificationSource, notes, id);

    res.json({ ok: true });
  });

  app.delete('/api/admin/compatibility/:id', requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    if (!isPositiveInt(id)) {
      res.status(400).json({ error: 'Invalid record ID.' });
      return;
    }
    db.prepare('DELETE FROM accessory_compatibility WHERE id = ?').run(id);
    res.json({ ok: true });
  });

  // Admin Combos Management
  app.get('/api/admin/combos', requireAdmin, (_req, res) => {
    const bundles = db
      .prepare(
        `SELECT pb.*, mm.model_name, mb.name AS mobile_brand_name
         FROM product_bundles pb
         JOIN mobile_models mm ON mm.id = pb.mobile_model_id
         JOIN mobile_brands mb ON mb.id = mm.mobile_brand_id
         ORDER BY pb.id DESC`
      )
      .all() as Array<{
        id: number;
        name: string;
        mobile_model_id: number;
        model_name: string;
        mobile_brand_name: string;
        description: string;
        discount_percent: number;
        discount_amount: number;
        is_active: number;
        admin_approved: number;
      }>;

    const enriched = bundles.map((b) => {
      const items = db
        .prepare(
          `SELECT bi.product_id, bi.quantity, p.name, p.price, p.stock_quantity, br.name AS brand_name
           FROM bundle_items bi
           JOIN products p ON p.id = bi.product_id
           JOIN brands br ON br.id = p.brand_id
           WHERE bi.bundle_id = ?`
        )
        .all(b.id) as Array<{
          product_id: number;
          quantity: number;
          name: string;
          price: number;
          stock_quantity: number;
          brand_name: string;
        }>;
      const regularTotal = roundMoney(items.reduce((acc, it) => acc + it.price * it.quantity, 0));
      const discountVal =
        b.discount_percent > 0
          ? roundMoney((regularTotal * b.discount_percent) / 100)
          : roundMoney(Math.min(regularTotal, b.discount_amount));
      const finalPrice = roundMoney(Math.max(0, regularTotal - discountVal));
      return {
        ...b,
        items,
        regularTotal,
        finalPrice,
      };
    });

    res.json({ combos: enriched });
  });

  app.post('/api/admin/combos', requireAdmin, (req: AuthedRequest, res) => {
    const name = String(req.body?.name || '').trim().slice(0, 140);
    const mobileModelId = Number(req.body?.mobileModelId);
    const description = String(req.body?.description || '').trim().slice(0, 400);
    const rawPct = Number(req.body?.discountPercent || 0);
    const rawAmt = Number(req.body?.discountAmount || 0);
    const discountPercent = Number.isFinite(rawPct) ? Math.max(0, Math.min(80, rawPct)) : 0;
    const discountAmount = Number.isFinite(rawAmt) ? Math.max(0, rawAmt) : 0;
    const productIds = Array.isArray(req.body?.productIds)
      ? Array.from(new Set((req.body.productIds as unknown[]).map((x) => Number(x)).filter((x) => Number.isInteger(x) && x > 0)))
      : [];

    if (!name || !isPositiveInt(mobileModelId) || productIds.length < 2) {
      res.status(400).json({ error: 'Combo name, target mobile model, and at least 2 accessories are required.' });
      return;
    }

    db.exec('BEGIN IMMEDIATE;');
    try {
      const bRes = db
        .prepare(
          `INSERT INTO product_bundles (name, mobile_model_id, description, discount_percent, discount_amount, is_active, admin_approved)
           VALUES (?, ?, ?, ?, ?, 1, 1)`
        )
        .run(name, mobileModelId, description, discountPercent, discountAmount);
      const bundleId = Number(bRes.lastInsertRowid);
      const insertBi = db.prepare('INSERT OR IGNORE INTO bundle_items (bundle_id, product_id, quantity) VALUES (?, ?, 1)');
      for (const pid of productIds) {
        insertBi.run(bundleId, pid);
      }
      db.exec('COMMIT;');
      logSecurityEvent(db, {
        eventType: 'admin_combo_created',
        actorRole: 'admin',
        actorId: req.authUser!.sub,
        actorLabel: req.authUser!.email,
        ipAddress: getClientIp(req),
        target: `combo:${bundleId}`,
        status: 'success',
      });
      res.status(201).json({ id: bundleId });
    } catch {
      db.exec('ROLLBACK;');
      res.status(400).json({ error: 'Unable to create combo bundle.' });
    }
  });

  app.put('/api/admin/combos/:id', requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    if (!isPositiveInt(id)) {
      res.status(400).json({ error: 'Invalid combo ID.' });
      return;
    }
    const rawPct = Number(req.body?.discountPercent ?? 0);
    const discountPercent = Number.isFinite(rawPct) ? Math.max(0, Math.min(80, rawPct)) : 0;
    const isActive = req.body?.isActive ? 1 : 0;
    db.prepare('UPDATE product_bundles SET discount_percent = ?, is_active = ? WHERE id = ?').run(
      discountPercent,
      isActive,
      id
    );
    res.json({ ok: true });
  });

  app.delete('/api/admin/combos/:id', requireAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    if (!isPositiveInt(id)) {
      res.status(400).json({ error: 'Invalid combo ID.' });
      return;
    }
    db.prepare('DELETE FROM product_bundles WHERE id = ?').run(id);
    logSecurityEvent(db, {
      eventType: 'admin_combo_deleted',
      actorRole: 'admin',
      actorId: req.authUser!.sub,
      actorLabel: req.authUser!.email,
      ipAddress: getClientIp(req),
      target: `combo:${id}`,
      status: 'warning',
    });
    res.json({ ok: true });
  });

  // Safe global error handler (never exposes stack traces or internal SQL details)
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    console.error(`[ERROR] ${req.method} ${req.path}:`, err instanceof Error ? err.message : 'Unknown error');
    if (res.headersSent) return;
    res.status(500).json({ error: 'An unexpected server error occurred. Please try again.' });
  });

  // ==================== VITE / STATIC FRONTEND MOUNT ====================
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MobileMart server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start MobileMart server:', err);
  process.exit(1);
});
