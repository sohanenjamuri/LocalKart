# API quick reference

Base path /api/v1. See the [route table](../README.md) for authentication, storefront, inventory and catalog routes. Send JSON and an Authorization bearer token on protected requests. Refresh uses the HttpOnly cookie under /api/v1/auth. Use credentials with browser requests. Errors include a message. Expect 400 for invalid input, 401 for expired sessions, 403 or 404 for restricted resources, 409 for conflicts and 429 for throttled authentication.

| Method and route | Contract |
| --- | --- |
| GET /health | MongoDB and Redis availability, 503 when a configured dependency is unavailable |
| GET or PATCH /users/profile | Signed-in user. Send name with optional phone, gender, dark, language (en or hi) and emailUpdates |
| GET, PUT or DELETE /users/avatar | Private WebP preview. PUT raw JPEG, PNG or WebP bytes up to 3 MB and 16 megapixels |
| POST /users/email | Send current password as current and the proposed email as email. The verification link activates the change |
| POST /users/password | Send current and password. Replace the client access token with the response and discard older sessions |
| GET /users/sessions and DELETE /users/sessions/:id | List active devices or revoke another session belonging to the account |
| GET or POST /addresses and PATCH or DELETE /addresses/:id | Customer only. Write name, phone, address, six-digit pin, latitude and longitude |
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
| PATCH /users/appearance | Persist dark (boolean) or language (en, hi, te) for the current user |
| GET /chat | Signed-in customer or approved vendor conversation list, most recent first |
| GET /chat/:peer | Up to 50 messages in chronological order. Supply before with the first message ID for older messages |
| POST /chat/:peer | Send body (1–1,500 characters, 30 sends per minute). Only customers may initiate a thread with an approved vendor |
| PATCH /chat/:peer/read | Mark chat notifications for this peer as read |
| GET /vendor/analytics?days=30 | Vendor sales by UTC payment date. Use 7, 30 or 90 calendar days including today, or omit days for all time. Stock counts reflect current availability |
| GET /vendor/reviews | Visible product feedback and optional store ratings for the approved vendor's own listings |
| GET /admin/audit-logs | Most recent 200 actions |
| GET /admin/people?role=all | Admin directory of customers and vendors with order counts. Filter by customer or vendor |
| PATCH /admin/people/:id | Update a customer or vendor name and phone. Send both fields and use an empty phone to clear it |
| GET /admin/customers/:id/orders | Customer order history with payment, fulfillment, item and refund details |
| GET /admin/vendors | Store applications with decision history for admins |
| PATCH /admin/vendors/:id/status | Send status and a vendor-visible reason of up to 500 characters. Required for rejected and suspended, optional for approved |

Use integer paise for order amounts. Socket.IO notifications:changed signals the client to refresh authorized records. Never infer payment success from a browser redirect.
