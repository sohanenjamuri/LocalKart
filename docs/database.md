# Storage and recovery

MongoDB must support transactions and change streams. Models in server/src define indexes and validation. References between collections generally store the string form of MongoDB IDs.

| Area | Records and invariants |
| --- | --- |
| Accounts | User email is unique. Sessions store refresh digests and expiry. Suspension revokes access |
| Marketplace | Shop has a unique vendor and a geospatial index. Catalog groups related listings. Listing has a unique vendor and SKU pair. Stock movements record adjustments |
| Shopping | Basket, address, saved items and review data belong to users. Offers limit redemption. Reviews are unique per order and listing for verified purchases |
| Checkout | Order embeds vendor parts, line snapshots and history. Unique customer and key prevent duplicate checkout. A partial unique index permits one active reservation per customer |
| After sale | Return cases record decisions and refund allocations. Settlement has one row per part. Invoice stores the original PDF per order |
| Operations | Tickets embed replies. Notification records drive private updates. Audit records identify actor, action and target. Background tasks have unique keys and indexes for due work |

Redis holds BullMQ and short-lived public category cache entries. MongoDB stores durable task state. Keep Redis persistence enabled. Never flush a shared queue. Monitor failed tasks, document growth, audit retention and the MongoDB document size limit for embedded histories and invoices. Back up MongoDB and media separately. Restore to an isolated cluster with workers and outbound email disabled, compare counts and order totals, and reconcile provider references before allowing retries.
