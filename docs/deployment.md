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

## Cloud deployment

Keep the local demo database and credentials separate. No command in the normal build creates billable resources, migrates data, purchases domains or runs a deployment. Use a separate provider project per environment. Only the two Vite settings below are public.

### Atlas and scheduled backups

For a **new** dedicated deployment, `infra/atlas` defines a paid three-member AWS M10 replica set with termination protection. It requests a daily snapshot at 02:00 UTC with seven-day retention and a weekly policy with four-week retention. Review costs and data location before provisioning. See the [Atlas backup overview](https://www.mongodb.com/docs/atlas/backup/cloud-backup/overview/) and [provider schedule reference](https://registry.terraform.io/providers/mongodb/mongodbatlas/latest/docs/resources/cloud_backup_schedule).

1. Supply Atlas Terraform provider authentication through the deployment environment. Configure protected, encrypted remote state for a shared deployment. Keep the provider lockfile in Git. Never upload state, variables or plan files.
2. In an ignored `infra/atlas/terraform.tfvars`, set `project_id`, `region` (Atlas AWS region code), `cluster_name` and `api_egress` (the API's outbound IPv4 CIDRs). Avoid unrestricted ingress. For an existing database, review and import infrastructure before managing it with Terraform. Do not apply a new-cluster plan over an existing installation.
3. Run `terraform -chdir=infra/atlas init`, `terraform -chdir=infra/atlas validate`, then `terraform -chdir=infra/atlas plan -out=release.tfplan`. Only after reviewing the charges and resources, run `terraform -chdir=infra/atlas apply release.tfplan`.
4. Create a dedicated app database user with read/write access only to the application database. Store the Atlas SRV URI including the explicit database name in Render's secret settings. Keep Atlas management credentials out of the app. Never run demo seed scripts against the cloud database.
5. Verify the first scheduled snapshot in Atlas, enable backup failure alerts there and test a restore to an isolated cluster before relying on recovery. Check document counts, indexes, sign-in and a sample order with outbound email, payment webhooks and job dispatch isolated. Restore the original service only after reviewing the results. Atlas snapshots store image references. Configure separate Cloudinary asset backups and test recovery of the corresponding media.

### Deployment and domains

Use `render.yaml` from the repository root for the API. Fill in every prompted secret. Set `REDIS_URL` to a managed TLS Redis URL with no eviction and configure SMTP, Razorpay test credentials and the three Cloudinary values. New store and listing images go to Cloudinary. New profile photos use authenticated delivery with five-minute links. Existing embedded images are still readable and are not automatically transferred. Use a separate random monitoring token of at least 32 characters. For an empty deployment, provision an administrator once with temporary `ADMIN_EMAIL` and `ADMIN_PASSWORD` secrets and `node server/dist/admin.js`, then remove them.

| Location | Setting | Example |
| --- | --- | --- |
| Render | CLIENT_URL | https://shop.example.org |
| Vercel | VITE_API_URL | https://api.example.org/api/v1 |
| Vercel | VITE_SOCKET_URL | https://api.example.org |
| Domain tool and monitoring | WEB_ORIGIN | https://shop.example.org |
| Domain tool and monitoring | API_ORIGIN | https://api.example.org |

For new domain bindings set the two origins, `RENDER_SERVICE_ID`, `VERCEL_PROJECT_ID` and, for a team, `VERCEL_TEAM_ID` in a trusted terminal. Run `npm run domains` for a preview. Provide `RENDER_API_KEY` and `VERCEL_TOKEN` only in that terminal and run `npm run domains -- --apply` to request both bindings. The command does not edit DNS. If only one request succeeds, check both dashboards before retrying. Use the exact DNS and ownership verification records from [Render](https://render.com/docs/custom-domains) and [Vercel](https://vercel.com/docs/domains/set-up-custom-domain). Verify certificate issuance, HTTP redirection, sign-in, cookie refresh, chat and media before switching traffic.

### Monitoring and incidents

Set the GitHub `monitoring` environment's `WEB_ORIGIN` and `API_ORIGIN` variables and `MONITOR_TOKEN` secret matching Render. Restrict access to trusted main-branch deployments. Run **LocalKart production monitor** manually once. Enable repository Actions and Issues, then set the repository variable `LOCALKART_MONITOR_ENABLED=true` for scheduled checks every 15 minutes. The same probe runs with `npm run monitor` using those three environment values. Monitor the workflow's own last successful run separately.

The public health endpoint pings MongoDB and reports Redis readiness. The protected monitor checks Cloudinary, recent failed jobs, jobs overdue by five minutes and approximate per-process 15-minute request totals. It flags at least three server errors at a 5% rate or at least five requests taking two seconds or longer at a 20% rate. Counters reset on restart. The remote probe checks HTTPS, certificate expiry within seven days, the storefront HTML, API health and CORS. A failed workflow opens a single GitHub incident until closed. Inspect Render logs, Redis, Atlas and Cloudinary, verify recovery with a manual run, then close the issue. Never attach production credentials or customer records to incidents.

## Hosted staging

1. Create an isolated Atlas replica set, least-privilege application user and backups. Use the hosted checks and secret settings above for staging as well. Restrict ingress to the API service. Use a persistent managed Redis instance with TLS and no eviction. Keep staging data separate from production.
2. On Render connect the main branch as a Docker web service using server/Dockerfile with repository root context. Configure /api/v1/health and one always-on instance. The worker runs in the API process. Use a custom API hostname under the same site as the frontend for SameSite cookies. Enable WebSocket forwarding.
3. Set NODE_ENV=production, MONGODB_URI, REDIS_URL, CLIENT_URL (exact HTTPS frontend origin without trailing slash), two different random JWT secrets of at least 32 bytes, JWT_ACCESS_EXPIRY=15m and JWT_REFRESH_EXPIRY=7d. Leave COOKIE_DOMAIN empty for host-only cookies. Set TRUST_PROXY_HOPS only after checking the fixed trusted proxy path and blocking direct access. Default 0 ignores forwarded IPs.
4. Configure SMTP_HOST, SMTP_PORT, SMTP_FROM and credentials, the three Cloudinary values and PAYMENT_MODE=test with all three Razorpay test values from .env.example. Register the webhook described in the README. Never use live payment keys. No real vendor transfers occur.
5. On Vercel import the same repository at its root using vercel.json. Set VITE_API_URL to the HTTPS API origin plus /api/v1 and VITE_SOCKET_URL to the API origin. Use sibling custom domains such as shop.example.com and api.example.com. Default unrelated provider domains can break refresh cookies. Rebuild after changing public variables. Never expose server secrets to Vite.
6. Disable independent auto-deploys if using the workflow. Set protected GitHub staging environment secrets RENDER_DEPLOY_HOOK and VERCEL_DEPLOY_HOOK for main. Require review. Pushes and pull requests run validation only. Manually dispatch LocalKart release on main to request deployments after checks. Hooks deploy branch heads, so freeze merges until both providers show the tested commit. Hook acceptance does not confirm successful rollout.
7. Verify both provider build logs, health with mongo and redis true, direct page refresh, login and cookie refresh, images, notifications, test checkout, webhook and invoice. Monitor 5xx rates, latency, failed jobs and database capacity. If checks fail, pause releases, restore the last compatible frontend and API builds, verify health and reconcile in-flight payments before resuming. Test database restores in isolation first.

This is a staging plan. Production requires privacy and retention review, tax invoices, commercial payment and settlement onboarding, logistics integration, distributed abuse controls and capacity testing.
