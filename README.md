# LocalKart

[Release checks](docs/testing.md) · [API](docs/api.md) · [Database](docs/database.md) · [Docker and deployment](docs/deployment.md)

LocalKart supports customer, vendor and administrator accounts, store approval, inventory, location-based discovery, product comparisons, saved items, multi-store checkout and test payments.

## Start locally

Open [account settings](http://localhost:5173/account) as a customer. Vendors and admins use their workspace account link. Upload a private profile photo, update contact details, manage devices or change your password. Customer delivery addresses are shared with checkout. Settings support English and Hindi. Dark mode follows your signed-in account. Optional email updates exclude receipts and account security messages. Use Shopping activity for orders, payments and reviews.

Use Node 24 and npm 11. From the repository root run:

```sh
npm ci
npm run setup
npm run dev -- --local
```

Open [LocalKart](http://localhost:5173). The API listens on port 4000. [Health](http://localhost:5173/api/v1/health) reports the state of MongoDB and Redis. Stop with Ctrl+C.

The local option downloads a real MongoDB executable on first use (about 882 MB on this Windows machine), uses port 27018 and keeps data under `.local/db-27018`. On first start with an older .local/db, stop the old MongoDB process first. The launcher copies that directory to .local/previous-db-snapshot, imports application records using temporary port 27019 and compares counts. Keep both copies private. Windows local mode can reuse the portable Redis installation under .local/redis with Ubuntu on WSL at 127.0.0.1 port 6381. Without Redis, local mode polls MongoDB for queued tasks and skips caching. The setup script creates a root .env with random secrets only if the file is absent. Keep .env and .local private.

### With Docker and Redis

Stop the local option first. Run `docker compose up -d --wait` and then `npm run dev`. Use `docker compose down` to stop infrastructure. Docker and local MongoDB use separate storage. Both configurations use a single-node rs0 replica set for transactions. The Compose setup assumes the API runs on the host with MongoDB published at localhost:27017. Back up existing development data before switching topology.

## Accounts

Create a customer or vendor at [/register](http://localhost:5173/register). Passwords must have at least 10 characters and at most 72 UTF-8 bytes. Vendor registration creates an account only. Approval and selling permissions belong to Phase 2.

Without SMTP credentials, development writes links to the ignored `.local/mail` directory. Open the newest matching file and paste the link into the browser, then confirm. Verification links last 24 hours, reset links 30 minutes. Requesting a new link replaces the previous one. These files contain sensitive links. Configure SMTP_HOST, SMTP_PORT, SMTP_FROM and any required SMTP_USER and SMTP_PASS for real delivery.

To create an administrator, supply ADMIN_EMAIL and ADMIN_PASSWORD through temporary process environment variables, then run `npm run admin -w server -- --local` for local mode or `npm run admin -w server` for Compose from the root while MongoDB is running. Clear both variables afterward. This command creates a new account and cannot promote an existing user. No default admin credentials are shipped.

## Phase 2 walkthrough

On a fresh local database, run `npx tsx server/src/localDemo.ts` from the root after startup. It adds six starter categories and creates a local administrator with a random password in `.local/demo-admin.json`. Keep the file private. The script only accepts the default local development database and never resets existing passwords.

1. Register as a vendor and choose **Apply to sell**. Supply business details, decimal latitude and longitude, and pickup or a delivery radius. Logo and cover photos are optional.
2. In a separate browser profile sign in with the development admin, open **Vendors**, and approve the application. Rejections require a reason. Vendors can revise rejected applications. Store edits require renewed approval. Suspension hides the store and stops listing and inventory changes.
3. Reload the vendor dashboard. Choose **Add product**. Use an exact shared catalog match or create a separate product. A SKU identifies one variant within the store. Changing the shared identity means selecting another catalog entry or creating a new one. Other stores keep their original catalog entry.
4. Enter prices in INR, stock, a threshold and fulfillment options. Choose **Published** to list the product publicly. Use **Inventory** to record signed adjustments and a reason. Reserved stock cannot be removed. Use **Edit listing** to restore archived products.
5. Visit [/stores](http://localhost:5173/stores). Public store URLs use the generated slug. Drafts, archived or blocked products and inactive product categories are hidden.

Uploads accept JPEG, PNG and WebP up to 5 MB and 25 megapixels. Sharp re-encodes them as WebP. Development stores bytes in MongoDB when Cloudinary settings are absent. Production requires the three CLOUDINARY variables for uploads. Images are public by URL. Only upload public product or shop photos. Saving edits removes unreferenced photos previously attached to the record. Abandoned uploads may remain in storage.

## Phase 3 walkthrough

Start the local app, then run `npx tsx server/src/shopDemo.ts` from the root. This seeds 5 fictional shops around Hyderabad, 10 customer accounts, 31 product names with two brands each, 144 listings across 8 categories, synthetic reviews and a coupon. Each product and brand pair has a distinct WebP in `server/demo-images`. Stores selling the same branded item share its artwork. Generated credentials stay in `.local/demo-shoppers.json`. The script is limited to the default local development database.

- Open [the homepage](http://localhost:5173/) and choose **Set location**. Search 500001 and choose Abids for a demo. A store address is a reference point, not a geocoded home address. Browser location or manual coordinates are optional. Straight-line distances use MongoDB GeoJSON in longitude, latitude order. With permission already granted, shopping detects the browser position automatically. Shopping estimates use a session location sent in a request header. Saved addresses and delivery orders include the coordinates supplied at checkout.
- The storefront language selector offers English, Hindi and Telugu. The moon button changes the theme. Guest choices persist in the browser. Account preferences follow the signed-in user. Supported browsers can use the microphone button for speech recognition in the selected language. The browser may process audio through its speech service. LocalKart receives the search text.
- The recommendations shelf ranks available listings with a local TF-IDF model and cosine similarity to a profile built from views, saved items and cart contents. It excludes those items. The related products shelf uses the current product as its reference.
- Signed-in customers can open **Chat with store** from product details. Vendors can reply from **Messages**. The app uses private Socket.IO notification events to refresh authenticated chats, with an eight-second polling fallback while the chat is visible.
- Saving a listing to the wishlist enables in-app alerts when its vendor reduces the published price. Disable these under **Account → Preferences**. Alerts are specific to the saved store listing.
- Search for wireless headphones and compare the same catalog and variant across four stores. Cards link to the relevant listing. The browser keeps up to 12 recently viewed listings separately for each account and guests. Use Clear history on the homepage to remove them.
- Sign in as a customer to save products or add them to the cart. The API recalculates the basket using current listing prices, active stores, available inventory and delivery radii. It uses integer paise and rounds percentage discounts to the nearest paise. Try LOCAL10 for 10% off eligible merchandise of ₹500 or more, capped at ₹150. Changing cart lines clears the coupon.
- Eligible delivery costs ₹35 per store for the first 2 km (DELIVERY_FEE_INR), plus ₹5 per started kilometre beyond 2 km (DELIVERY_EXTRA_KM_INR). Shopping estimates use straight-line distance. The selected address determines checkout pricing. Pickup is free. The estimate excludes any additional tax or checkout fees. Buy now adds a unit and opens checkout for the full cart. Rechecking does not place an order or reserve stock.

## Phase 4 walkthrough

1. Add listings from two stores as a customer. Open [checkout](http://localhost:5173/checkout). Choose pickup or save a synthetic address with decimal coordinates, such as 17.389, 78.475 near Abids. Every item in a store group must support the same method. Only use demo personal information.
2. Review the store totals, then **Reserve & continue**. The server rechecks the quote and holds inventory for INVENTORY_RESERVATION_MINUTES (default 15). A customer can have one open checkout. Resume it from [My orders](http://localhost:5173/account/orders).
3. In mock mode choose success or failure. Failure releases stock and keeps the cart. Success deducts stock and clears the cart if it has not changed. Reserving and paying are separate transactions. The API runs a sweep on startup and every 30 seconds while running, releasing expired holds and retrying pending refunds.
4. Vendors see their paid child orders at /vendor/orders. Confirmed orders can be cancelled per store before preparation. Each cancellation returns stock, reverses the store commission and requests a refund for that store's discounted total including delivery. Use /admin/orders, /admin/payments and /admin/commissions as the administrator. No bank settlement occurs.

### Test payment configuration

Development without Razorpay credentials uses a labeled mock. PAYMENT_MODE=mock explicitly selects it. For Razorpay use PAYMENT_MODE=test and set RAZORPAY_KEY_ID (rzp_test_ prefix), RAZORPAY_KEY_SECRET and a distinct RAZORPAY_WEBHOOK_SECRET in the ignored root .env. Restart the API. Production rejects mock mode and incomplete credentials. No live keys are supported.

Configure test auto-capture and a reachable HTTPS endpoint ending in /api/v1/payments/webhook for payment.authorized, payment.captured, payment.failed and order.paid. Follow the [Razorpay checkout guide](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/) and [webhook validation guide](https://razorpay.com/docs/webhooks/validate-test/). The server checks the original signed payload and fetches payment details before fulfillment. Late or additional captures are flagged for administrator review, without a second stock deduction. Investigate flagged payments in the provider dashboard. The mock never collects payment details.

### Accounting and storage

Each Order contains immutable purchase details, vendor suborders, reservation expiry, payment references, refund state and per-store commission snapshots. Monetary amounts are integer paise. Discounts are allocated by merchandise value in stable vendor ID order, rounding cumulative shares to the nearest paise so parts sum exactly to the parent total. Delivery goes to the vendor. Commission is rounded per vendor on discounted merchandise only. DEFAULT_COMMISSION_RATE is a percentage (default 10), overridden by administrator rates in basis points. Rate changes apply to new quotes only. Taxes and actual bank settlements are outside this demo.

## Phase 5 walkthrough

Use separate browser profiles for the vendor and customer. The local demo vendor `vendor1@demo.localkart.test` runs Cedar & Co. See the ignored demo account files above for credentials.

1. Sign in as a customer. [Your account](http://localhost:5173/account) shows purchases, payments, saved addresses and reviews. Complete a pickup order at Cedar & Co using the mock payment flow.
2. In the seller profile open [vendor orders](http://localhost:5173/vendor/orders). Mark the order Preparing and then Ready for pickup. Only the customer can see the six-digit code on the order details page. Enter it at collection to complete the order. Delivery follows Preparing → Packed → Out for delivery → Completed. Timestamps reflect seller actions, not live GPS. The demo estimates 30 minutes for pickup or 60 minutes for delivery after payment.
3. A customer with verified email can rate the product and store and post one review per listing per completed parent order. Editing and deleting are available from Reviews. Public reporting sends a notification to admins. Hidden reviews are excluded from ratings. Store scores average the visible store ratings submitted with item reviews.
4. Open [vendor analytics](http://localhost:5173/vendor/analytics) or [the admin dashboard](http://localhost:5173/admin/dashboard). Sales charts group by UTC payment date, excluding reversed store orders. Paid order count includes subsequently cancelled orders. Unsettled earnings are completed vendor earnings before simulated payouts. Sales CSV amounts use paise. Excel reports use rupees. Vendors can download filtered sales, orders, product lists, stock, reviews and settlements. The sales period applies to payment dates. Inventory counts always reflect current availability. The administrator can search customers, suspend or reactivate them, moderate reviews, and manage coupons.
5. Use Coupons to create a fixed or percentage promotion. A seller can target only its own store. An administrator can also use a platform-wide code. Minimum spend, cap and discount apply only to eligible merchandise. Limits count active holds and paid orders, including later refunds. Expired or failed unpaid orders release their use. The cart lists offers and rechecks eligibility when applied. Checkout rechecks inside the reservation transaction.

Notifications use Socket.IO and a MongoDB change stream. Only the server selects the per-account room after authenticating the access token. The socket signals changes and the protected HTTP endpoint returns content. The bell shows the newest 100 notifications with an unread count and read controls. Forward /socket.io with WebSocket upgrades alongside /api when hosting.

## Checks

- `npm run lint`, `npm run typecheck`, `npm run build`
- `npm test` runs Supertest with the Node test runner on an isolated MongoDB database.
- `npx playwright test --workers=1` uses Microsoft Edge, a running local site and both local demo scripts above. Use only with development data. The tests create disposable accounts, shopping data, a store and an archived listing in that database.

## Architecture

The React client uses React Router, React Hook Form, RTK Query and Tailwind. Vite proxies /api to Express. Keep the production API on the same site as the client for cookie-based refresh. Use HTTPS in production. The API checks user and session state on protected requests, so suspension and logout revoke access. Refresh cookies rotate and MongoDB stores their keyed hashes. Access JWTs are held in memory.

Routes relative to /api/v1:

| Method | Path | Access |
| --- | --- | --- |
| POST | /auth/register, /auth/login | Public |
| POST | /auth/refresh, /auth/logout | Refresh cookie |
| POST | /auth/forgot-password, /auth/reset-password, /auth/verify-email | Public, token required for reset and verification |
| POST | /auth/resend | Signed in |
| GET | /auth/me | Signed in |
| GET, PATCH | /users/profile | Own profile, name edits only |
| PATCH | /users/:id/suspension | Admin, boolean suspended field |
| GET | /customer/dashboard, /vendor/dashboard, /admin/dashboard | Matching role only |
| GET | /stores, /vendors/:slug/store, /categories, /photos/:id | Public |
| GET | /products, /products/search, /products/:id, /products/:id/compare, /products/:id/recommendations, /vendors/nearby | Public, optional x-position header |
| GET | /cart, /wishlist | Customer |
| POST | /cart/items, /wishlist/items, /cart/quote | Customer |
| PATCH | /cart/items/:id | Customer |
| DELETE | /cart, /cart/items/:id, /wishlist/items/:id | Customer |
| GET, POST, PATCH, DELETE | /addresses, /addresses/:id | Customer, own records |
| POST | /checkout/quote, /checkout | Customer, checkout requires quoteId and UUID Idempotency-Key |
| GET, POST | /orders, /orders/:id, /orders/:id/cancel | Customer, cancellation takes a partId after payment |
| POST | /payments/mock, /payments/verify | Customer, mode checked |
| POST | /payments/webhook | Signed provider payload |
| GET, PATCH | /vendor/orders, /vendor/orders/:id/status | Vendor, own child orders |
| GET, POST | /admin/orders, /admin/payments, /admin/commissions, /admin/payments/:id/reconcile | Admin |
| GET | /account/summary, /vendor/analytics, /admin/analytics | Corresponding account role |
| GET, PATCH | /notifications, /notifications/:id/read | Current account, use all for bulk read |
| POST, PATCH, DELETE | /reviews, /reviews/:id | Customer, own purchase |
| POST | /reviews/:id/report | Signed in |
| GET, PATCH | /admin/reviews, /admin/reviews/:id | Admin |
| GET | /admin/customers, /coupons | Admin customer list, signed-in offers |
| GET, POST, PATCH | /admin/coupons, /vendor/coupons, append /:id to disable | Admin or owning vendor |
| POST | /vendors/apply, /photos | Vendor |
| GET, PATCH | /vendor/profile | Vendor |
| GET | /catalog | Approved vendor or admin |
| GET, POST | /vendor/products | Approved vendor |
| PATCH, DELETE | /vendor/products/:id | Owner, DELETE archives |
| GET, PATCH | /vendor/inventory, /vendor/inventory/:id | Owner, PATCH takes delta and reason |
| GET, POST, PATCH | /admin/categories, /admin/categories/:id | Admin |
| GET, PATCH | /admin/vendors, /admin/vendors/:id/status | Admin |
| GET, PATCH | /admin/products, /admin/products/:id/status | Admin |

## Phase 6 walkthrough

1. Open a paid order in [My orders](http://localhost:5173/account/orders) to download the original PDF receipt. This demo does not issue tax invoices. View subsequent refunds separately.
2. From [Returns](http://localhost:5173/account/returns), select an item, quantity and reason. RETURN_WINDOW_DAYS defaults to seven 24-hour periods from store completion. Resolve one case per store order at a time. Cumulative discounted merchandise shares determine each refund and commission adjustment in integer paise. The final returned unit includes the delivery fee.
3. In [vendor returns](http://localhost:5173/vendor/returns), approve or reject with notes. A customer can accept rejection or dispute before the deadline. An administrator decides disputes under [Refunds](http://localhost:5173/admin/refunds). Confirm receipt once, optionally restocking saleable items. The worker processes refunds. Check provider records before retrying any failed refund.
4. [Vendor settlements](http://localhost:5173/vendor/settlements) show one ledger entry per completed store order. Open cases hold funds. Full refunds reverse earnings. Once the window expires, the [administrator](http://localhost:5173/admin/settlements) can simulate payment of eligible balances through Processing to Settled. No bank transfer occurs.
5. Customers and vendors can open, reply to and close tickets from Support. Admins respond at [Support](http://localhost:5173/admin/support). [Audit log](http://localhost:5173/admin/audit-logs) shows the latest 200 actions.

The API hosts the BullMQ worker. MongoDB tracks unique jobs and completion, with retries up to five attempts and exponential delays. The scheduler checks expired inventory, payment reconciliation and settlement eligibility every 30 seconds. Redis caches public categories for 60 seconds and category edits invalidate the cache. Stock and private responses stay uncached. Development mail goes to .local/mail, including synchronous verification and reset links. SMTP links are queued. SMTP delivery can repeat after a crash. Before deployment, review failed jobs, log retention, privacy controls, tax and logistics requirements, and run provider integration tests.

The User collection stores unique normalized email, name, password hash, role, suspension, verification, token digests and expiry dates. Session documents store a user reference, unique refresh digest and TTL expiry. Rate limits are per API process. Add distributed rate limiting before horizontal scaling.
