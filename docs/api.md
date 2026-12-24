# API quick reference

Base path /api/v1. See the [route table](../README.md) for authentication, storefront, inventory and catalog routes. Send JSON and an Authorization bearer token on protected requests. Refresh uses the HttpOnly cookie under /api/v1/auth. Use credentials with browser requests. Errors include a message. Expect 400 for invalid input, 401 for expired sessions, 403 or 404 for restricted resources, 409 for conflicts and 429 for throttled authentication.

| Method and route | Contract |
| --- | --- |
| GET /health | MongoDB and Redis availability, 503 when a configured dependency is unavailable |
| POST /checkout/quote | Customer sends pickup vendor IDs and addressId for delivery |
| POST /checkout | Send the same selection plus quoteId and a unique Idempotency-Key header. Reuse the key for retries |
| GET /orders and /orders/:id | Customer history and detail |
| POST /orders/:id/cancel | Cancel an active reservation or provide partId for eligible paid cancellation |
| GET /orders/:id/invoice | Paid order owner or admin, PDF attachment |
| GET /vendor/orders and PATCH /vendor/orders/:id/status | Owner fulfillment transitions |
| GET /returns and POST /returns | Role-scoped cases. Customer submits order, part, item, integer quantity and reason |
| PATCH /returns/:id | Send action and reason. Vendor Approve, Reject or Receive with optional restock. Customer Accept or Dispute. Admin Approve, Decline, Receive or Retry when applicable |
| GET /admin/refunds and PATCH /admin/returns/:id/status | Admin dispute and refund review |
| GET /vendor/settlements and /admin/settlements | Per-store ledger |
| POST /settlements/:id | Admin simulation for eligible balances |
| GET or POST /support/tickets | List accessible tickets or open with subject and body |
| PATCH /support/tickets/:id | Send body for a reply or close set to true |
| GET /admin/audit-logs | Most recent 200 actions |

Use integer paise for order amounts. Socket.IO notifications:changed signals the client to refresh authorized records. Never infer payment success from a browser redirect.
