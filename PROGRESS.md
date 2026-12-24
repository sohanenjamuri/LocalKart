# LocalKart progress

## Phase 1

- [x] Initialize Git, npm workspaces, TypeScript, React, Express, Tailwind and local environment setup.
- [x] Configure MongoDB, Redis client, Docker Compose, health endpoint and local MongoDB startup.
- [x] Implement customer and vendor registration, CLI admin creation, login, role checks, profile editing and suspension API.
- [x] Implement bcrypt hashing, access JWTs, rotating refresh cookies, logout, email verification and password recovery.
- [x] Build responsive forms and protected account pages. Add API and Edge browser tests.
- [ ] Verify Docker Compose and the Redis connection on a Docker-enabled host.
- [ ] Verify SMTP delivery with provider credentials. Local mode writes links to disk.

## Verification

Lint, both TypeScript checks and both builds passed. Node reported 7 passes (one parent test and six subtests). Edge passed both Playwright tests, including the health endpoint and a 375 px login layout check. Vite flagged a JavaScript bundle over 500 kB. Revisit route splitting as the storefront grows.

## Phase 2

- [x] Store applications, approval, revision, suspension, store settings and public storefronts.
- [x] Admin categories and listing moderation. Shared catalog products and vendor-specific SKUs, variants, prices, images and visibility.
- [x] Atomic stock adjustments, reservation floor, history and low-stock indicators.
- [x] Local admin bootstrap, starter categories and validated WebP uploads.
- [x] Type checks, lint, both builds and eight Node test results passed. Three Edge flows passed. Extended marketplace flow passed again with image removal, price editing, archiving and suspension.
- [ ] Verify live Cloudinary delivery and deletion with credentials. Clean up abandoned uploads. Add pagination and split the frontend bundle (662 kB minified).

## Phase 3

Verification passed for both TypeScript checks, ESLint, both builds, 9 Node test results and 4 Edge workflows. Verified the home, product list and cart at 375 px. Vite reports a 664 kB main chunk with the shopping route loaded separately.

- [x] Customer homepage, search suggestions, grid/list browsing, filters, sorting, client pagination, product galleries, variants, reviews, comparisons and related listings.
- [x] Optional browser coordinates, manual coordinates and participating shop address/PIN lookup. MongoDB calculates straight-line distances. Product pages link to OpenStreetMap.
- [x] Customer-only persistent wishlist and cart with stock checks, pickup selection, per-vendor delivery estimates and percentage coupon estimates calculated in paise.
- [x] Development seed for five Hyderabad stores, ten customers, eight categories, fifty listings, synthetic reviews, product illustrations and LOCAL10.
- [ ] Integrate a general geocoder for arbitrary addresses. Current text search matches store locations. Move filtering and pagination to the API before scaling beyond the demo catalog.
- [x] Best sellers rank completed units. Trending uses listings saved in at least three distinct carts. Recently viewed products and wishlist categories inform recommendations.

## Phase 4

Verification passed for 14 Node test results, 5 Edge workflows, ESLint, TypeScript and both builds. The mobile checkout test used a 375 px viewport. Vite still warns about the 665 kB main bundle.

- [x] Saved addresses, store-specific delivery or pickup, serviceability, quote validation and integer-paise totals.
- [x] Single-node replica set for local development, transaction-backed reservations, idempotent checkout, timed release and one pending checkout per customer.
- [x] Parent order, embedded store orders, item snapshots, configurable commission snapshots, vendor order notices, status transitions, cancellation and prorated refunds.
- [x] Local mock payments and Razorpay test integration, signed callbacks and raw webhooks, capture verification, reconciliation and late-capture review.
- [x] Replica set tests for competing checkouts, stale quotes, delivery, payment races, failure, expiry, cancellation and isolated seller access. Provider API responses simulated for signed event tests.
- [ ] Run hosted Razorpay test checkout, webhook delivery and refunds with actual test credentials. Verify Docker Compose on a Docker-enabled host. Manual review is required for late or duplicate captures with distinct payment IDs.

## Phase 5

The full verification run passed 17 Node test results and 6 Edge workflows, along with ESLint, both TypeScript checks and both application builds. The pickup test used separate customer and vendor browser sessions. Vite still warns about the 737 kB main bundle.

- [x] Customer purchase, payment, address and review dashboard. Order tracking includes per-store history, estimates and pickup codes.
- [x] Vendor sales, inventory, earnings, product rankings and CSV exports. Admin analytics, customer management, coupon controls and review moderation.
- [x] Authenticated Socket.IO updates backed by committed MongoDB notifications, unread counts and read controls.
- [x] Vendor-only fulfillment transitions, delivery dispatch and six-digit pickup confirmation. Delivery estimates use 60 minutes and pickup estimates use 30 minutes from confirmation.
- [x] Verified purchasers can rate a store and product once per completed order listing. Customers can edit, delete or report reviews.
- [x] Store-specific and platform coupons with fixed or percentage discounts, expiry, caps and transaction-backed usage limits.

## Phase 6

- [x] Completed-order returns, disputes, receipt confirmation, optional restocking and full or partial refund processing.
- [x] Adjusted commission and dashboard totals, simulated settlement ledger and administrative audit history.
- [x] Support conversations, private PDF invoices, email notifications, durable jobs and public category caching.

## Limitations

Local mode uses portable Redis when available and can fall back to MongoDB job polling. Email verification is available but not enforced for vendor applications. Local image storage uses MongoDB. The API runs the reservation sweep while online. Live payments, tax calculations and bank settlements are outside this demo. No deployment or production data is involved.

## Phase 7

- [x] Local server, browser, responsive and performance checks. See [results](docs/testing.md).
- [x] API, storage and deployment guides, separate Docker images, Compose rehearsal and GitHub Actions workflow.
- [ ] Confirm hosted CI and container startup, configure hosting secrets and verify a staging release.

## Remaining phases

8. Optional AI features after the end-to-end MVP.
