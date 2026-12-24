# LocalKart release guide

## Local container rehearsal

Use Node 24 and Docker Compose v2. Stop other services on ports 5173, 27017 and 6379 first. Run from the root.

```sh
npm run setup
docker compose -f compose.yaml -f compose.app.yaml up --build --wait
curl -f http://localhost:5173/api/v1/health
docker compose -f compose.yaml -f compose.app.yaml down
```

Open http://localhost:5173 before stopping. The web container serves the SPA and proxies API and Socket.IO traffic. Only the proxy can reach the API from the host. MongoDB initializes rs0. The API connects directly to its one member. Named volumes retain database, Redis and local mail across restarts. The container rehearsal uses mock payments. The portable demo scripts target the separate local database at 27018.

## Hosted staging

1. Create an isolated Atlas replica set, least-privilege application user and backups. Restrict ingress to the API service. Use a persistent managed Redis instance with TLS and no eviction. Keep staging data separate from production.
2. On Render connect the main branch as a Docker web service using server/Dockerfile with repository root context. Configure /api/v1/health and one always-on instance. The worker runs in the API process. Use a custom API hostname under the same site as the frontend for SameSite cookies. Enable WebSocket forwarding.
3. Set NODE_ENV=production, MONGODB_URI, REDIS_URL, CLIENT_URL (exact HTTPS frontend origin without trailing slash), two different random JWT secrets of at least 32 bytes, JWT_ACCESS_EXPIRY=15m and JWT_REFRESH_EXPIRY=7d. Leave COOKIE_DOMAIN empty for host-only cookies. Set TRUST_PROXY_HOPS only after checking the fixed trusted proxy path and blocking direct access. Default 0 ignores forwarded IPs.
4. Configure SMTP_HOST, SMTP_PORT, SMTP_FROM and credentials, the three Cloudinary values and PAYMENT_MODE=test with all three Razorpay test values from .env.example. Register the webhook described in the README. Never use live payment keys. No real vendor transfers occur.
5. On Vercel import the same repository at its root using vercel.json. Set VITE_API_URL to the HTTPS API origin plus /api/v1 and VITE_SOCKET_URL to the API origin. Use sibling custom domains such as shop.example.com and api.example.com. Default unrelated provider domains can break refresh cookies. Rebuild after changing public variables. Never expose server secrets to Vite.
6. Disable independent auto-deploys if using the workflow. Set protected GitHub staging environment secrets RENDER_DEPLOY_HOOK and VERCEL_DEPLOY_HOOK for main. Require review. Pushes and pull requests run validation only. Manually dispatch LocalKart release on main to request deployments after checks. Hooks deploy branch heads, so freeze merges until both providers show the tested commit. Hook acceptance does not confirm successful rollout.
7. Verify both provider build logs, health with mongo and redis true, direct page refresh, login and cookie refresh, images, notifications, test checkout, webhook and invoice. Monitor 5xx rates, latency, failed jobs and database capacity. If checks fail, pause releases, restore the last compatible frontend and API builds, verify health and reconcile in-flight payments before resuming. Test database restores in isolation first.

This is a staging plan. Production requires privacy and retention review, tax invoices, commercial payment and settlement onboarding, logistics integration, distributed abuse controls and capacity testing.
