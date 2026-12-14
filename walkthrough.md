# Security Summary

**Reviewed Files**: 19
**Issues Resolved**: 10

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Shared Default Cart Session | `server.ts` | 340 | Requests without an `X-Cart-Session` header could fall back to a shared default cart identifier, letting callers read or modify another guest's cart. | High | Fixed | Removed the `'default-session'` fallback in `optionalCustomerAuth` and cart/checkout routes, and switched client session generation to `crypto.getRandomValues` (`src/lib/api.ts:8`). |
| File Upload Signature & Polyglot Risk | `server.ts` | 23 | Uploaded product images were written to disk before validating magic bytes, risking disguised SVG/HTML payloads under `/uploads`. | High | Fixed | Switched Multer to `memoryStorage()`, added strict JPEG/PNG/WebP magic-byte verification blocking `<svg`/`<script`/`<html` headers (`verifyImageMagicBytes`), confined writes inside `UPLOADS_DIR`, and served `/uploads` with `nosniff` + sandbox CSP. |
| Missing Checkout Idempotency & Atomic Stock Guard | `server.ts` | 1828 | Double-submitting checkout could create duplicate orders or oversell stock if concurrent requests passed initial read checks. | High | Fixed | Added `idempotency_key` deduplication (`orders.idempotency_key` unique index), `BEGIN IMMEDIATE` transactions, atomic `UPDATE products SET stock_quantity = stock_quantity - ? WHERE id = ? AND stock_quantity >= ?` guards, and frontend `idempotencyKey` tracking (`src/components/CheckoutView.tsx:26`). |
| Unmasked Public Order Tracking PII | `server.ts` | 1970 | Anyone querying `/api/orders/track/:orderNumber` received full customer name, phone number, and delivery address. | High | Fixed | Added ownership verification (`user_id` or `session_id`) on `/api/orders/track/:orderNumber` and masked customer name, phone number, and delivery address for unauthenticated third-party lookups. |
| Missing Login Brute-Force Lockout & Rate Limiting | `server.ts` | 97 | Authentication, registration, checkout, tracking, and public contact endpoints lacked request throttling and failed-login lockouts. | High | Fixed | Added sliding-window `rateLimitMiddleware` on auth, checkout, order tracking, newsletter, and contact endpoints, plus a 5-failure / 15-minute IP & account lockout (`429` + `Retry-After`) on customer and admin logins. |
| Irrevocable Session Tokens | `server.ts` | 259 | Signed session tokens could remain valid until expiration even after a user or admin signed out. | Medium | Fixed | Added `token_version` (`ver`) and `jti` claims verified against the database (`isTokenVersionValid`), plus server-side `/api/logout`, `/api/admin/logout`, and `/api/change-password` endpoints that increment `token_version`. |
| Missing Cross-Origin API Guard & Security Headers | `server.ts` | 794 | API mutation routes lacked explicit `Origin` enforcement and responses lacked CSP, HSTS, `nosniff`, and cache-control headers. | Medium | Fixed | Added `Origin` allowlist checks blocking cross-origin API mutations (`403`), `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, production HSTS/HTTPS redirect, tailored CSP, and `Cache-Control: no-store` on `/api/*`. |
| Weak Password & Input Validation | `server.ts` | 189 | Customer registration accepted short passwords and product/order/cart handlers lacked strict integer bounds, payment method allowlists, and image URL scheme checks. | Medium | Fixed | Enforced 8+ character alphanumeric passwords (`isStrongPassword`), integer quantity/ID bounds, payment method allowlists, `isSafeImageUrl` validation, and `sanitizeSpecs` prototype-key filtering. |
| Unaudited Security & Admin Events | `schema.sql` | 145 | Failed logins, blocked uploads, unauthorized admin probes, and catalog changes were not recorded in an audit trail. | Medium | Fixed | Added the `security_audit_logs` table, `logSecurityEvent` server helper, and admin-only `GET /api/admin/audit-logs` inspection endpoint. |
| Permissive Image Prefix Check | `src/components/ProductVisual.tsx` | 108 | Image URLs starting with `http` without `://` or containing path-traversal sequences were not explicitly rejected before rendering `<img>`. | Low | Fixed | Tightened `safeSrc` validation to require `https?://` or safe `/src/`, `/uploads/`, `/assets/` paths without `..`. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Password Storage | `server.ts` | Customer and admin passwords are hashed using `crypto.scryptSync` with per-user 16-byte random salts and compared using `crypto.timingSafeEqual`. |
| Database Queries | `server.ts` | All SQLite reads and writes use parameterized prepared statements (`db.prepare(...).get/all/run`) with no interpolated user strings. |
| Admin Authorization | `server.ts` | Every `/api/admin/*` management route enforces `requireAdmin` on the server, verifying signed token signature, expiration, `admin` role, and live `token_version`. |
| Client Secret & XSS Hygiene | `src/` | React renders all user/catalog text via safe JSX bindings with zero `dangerouslySetInnerHTML`, zero `eval`, and auth tokens kept in JS memory rather than `localStorage`. |
| Dependency Supply Chain | `package.json` | Audited installed dependencies (`bun audit`) with 0 known vulnerabilities across 271 packages. |

---

## PoC Verification

### 1. Shared Default Cart Session Isolation

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Session Isolation / Broken Access Control |
| Impact | High |
| Affected File | `server.ts:340` |
| Test Scenario | `POST /api/cart/add` sent without `X-Cart-Session` (or with `X-Cart-Session: default-session`) and no Bearer token |

#### How It Was Fixed
`optionalCustomerAuth` rejects `'default-session'` and requires a 12–80 character alphanumeric session token, and `/api/cart/add` returns HTTP `400` when neither a valid cart session nor an authenticated user exists.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Unauthenticated `POST /api/cart/add` arrives with no `X-Cart-Session` or `'default-session'` | Enters `optionalCustomerAuth` (`server.ts:340`) |
| 2 | `sessionHeader !== 'default-session'` fails; `req.cartSessionId` remains `undefined` | No fallback session assigned |
| 3 | `/api/cart/add` checks `if (!sessionId && !userId)` (`server.ts:1527`) | Returns HTTP `400` (`Missing valid cart session identifier`) |

#### Conclusion
**Fix Verified** - Guest carts can no longer collide under a shared default session identifier.

---

### 2. Disguised SVG / Script Image Upload Prevention

#### Summary
| Field | Value |
|---|---|
| Issue Type | Unrestricted File Upload |
| Impact | High |
| Affected File | `server.ts:23` |
| Test Scenario | Authenticated `POST /api/admin/upload` containing an `<svg><script>...</script></svg>` payload labeled as `image/jpeg` |

#### How It Was Fixed
Uploads are buffered in memory via Multer (`5 MB`, 1 file max) and checked with `verifyImageMagicBytes` before any file is written to disk.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Upload reaches `/api/admin/upload` (`server.ts:2304`) after `requireAdmin` | Buffered in RAM (`req.file.buffer`), nothing written to disk yet |
| 2 | `verifyImageMagicBytes(req.file.buffer)` scans the first 512 bytes for `<svg`/`<script`/`<html` and checks JPEG/PNG/WebP headers (`server.ts:27`) | Returns `null` on SVG payload |
| 3 | Handler logs `blocked_invalid_upload` and aborts (`server.ts:2316`) | Returns HTTP `400`; zero bytes written to `uploads/` |

#### Conclusion
**Fix Verified** - Only files with genuine JPEG, PNG, or WebP magic headers are stored, and `/uploads` additionally serves responses with `nosniff` and a sandboxed CSP.

---

### 3. Duplicate Checkout & Stock Race Prevention

#### Summary
| Field | Value |
|---|---|
| Issue Type | Checkout Replay / Inventory Race Condition |
| Impact | High |
| Affected File | `server.ts:1828` |
| Test Scenario | Replaying identical `POST /api/checkout` requests with the same `idempotencyKey` or requesting quantity greater than stock |

#### How It Was Fixed
`/api/checkout` checks `orders.idempotency_key` before modifying stock, wraps order creation inside `BEGIN IMMEDIATE`, and atomically decrements stock with `WHERE id = ? AND stock_quantity >= ?`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | First `POST /api/checkout` with `idempotencyKey` enters transaction (`server.ts:1854`) | Atomically decrements stock, inserts order (`201`) |
| 2 | Replayed `POST /api/checkout` with same `idempotencyKey` hits lookup (`server.ts:1829`) | Verifies owner and returns existing order (`200`) |
| 3 | Transaction & stock update are bypassed on replay | **No duplicate order or double stock deduction** |

#### Conclusion
**Fix Verified** - Replayed checkout requests return the original order cleanly without duplicating charges or decrementing stock twice.

---

### 4. Public Order Tracking PII Protection

#### Summary
| Field | Value |
|---|---|
| Issue Type | Sensitive Data Exposure |
| Impact | High |
| Affected File | `server.ts:1970` |
| Test Scenario | Third-party caller queries `GET /api/orders/track/<orderNumber>` without the owning session or customer token |

#### How It Was Fixed
The endpoint checks whether `req.authUser?.sub` or `req.cartSessionId` matches the order owner and masks customer name, phone digits, and delivery address for non-owners.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request passes regex & rate limit at `/api/orders/track/:orderNumber` (`server.ts:1971`) | Order record retrieved |
| 2 | Ownership check evaluates `isOwner` (`server.ts:2003`) | Evaluates to `false` for non-owner |
| 3 | Response builder invokes `maskCustomerName` & `maskPhone` (`server.ts:2014`) | Full PII withheld; status still shown |

#### Conclusion
**Fix Verified** - Order status lookup remains functional while customer addresses and phone numbers are protected from unauthenticated enumeration.

---

### 5. Cross-Origin Mutation & Unauthenticated Admin Probe Blocking

#### Summary
| Field | Value |
|---|---|
| Issue Type | Cross-Origin Request Forgery / Missing Access Control |
| Impact | High |
| Affected File | `server.ts:362`, `server.ts:833` |
| Test Scenario | `POST /api/cart/add` sent with `Origin: https://evil.example`, or unauthenticated `GET /api/admin/dashboard` |

#### How It Was Fixed
State-changing `/api` requests with a mismatched `Origin` header are rejected at the API origin guard (`403`), and every admin route verifies a signed `admin` token whose `token_version` matches the database (`requireAdmin`).

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `POST /api/cart/add` with `Origin: https://evil.example` reaches `/api` middleware (`server.ts:833`) | `allowedOrigins.has(origin)` is `false`; logs `blocked_cross_origin` and returns HTTP `403` |
| 2 | Unauthenticated `GET /api/admin/dashboard` reaches `requireAdmin` (`server.ts:362`) | Logs `unauthorized_admin_access` and returns HTTP `403` |
| 3 | Protected state and admin data remain unreachable | **Blocked cleanly** |

#### Conclusion
**Fix Verified** - Cross-origin API mutations and unauthenticated admin probes are rejected and recorded in `security_audit_logs`.
