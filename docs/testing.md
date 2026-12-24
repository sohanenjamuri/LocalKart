# Release checks

Run npm ci and npm run setup on Node 24. Run npm run verify to lint, type-check, test with temporary MongoDB instances and build both workspaces. Run npm audit --omit=dev separately. For browser tests start local mode, seed as described in the README, then run npm run test:browser and npm run test:performance. Browser tests modify synthetic data and write local mail. They use Edge locally and Playwright Chromium in CI.

The Windows rehearsal passed 19 server tests and nine browser tests. Browser checks cover registration, account updates, vendor approval, inventory, shopping, payment retries, cancellation, pickup, invoice download, returns and tickets. Layout checks cover 360, 375, 768 and 1440 pixel widths. These checks measure overflow, not visual quality or accessibility.

| Local endpoint | Median | 95th percentile |
| --- | ---: | ---: |
| Health | 7 ms | 18 ms |
| Categories | 7 ms | 12 ms |
| Products | 102 ms | 131 ms |

Each endpoint had one warmup and 40 successful reads with four concurrent clients. These numbers describe one seeded local run. Test sustained traffic, writes, worker backlogs and database growth on staging before setting capacity targets.

The dependency audit reported zero known production vulnerabilities. Tests cover rejected foreign-origin writes, response headers, token rotation, ownership, refund replay and settlement duplication. Production still needs distributed rate limiting, protected secret rotation, log retention rules, backup restoration tests and a dedicated security review. The frontend build warns about a bundle above 500 kB. Inspect it before increasing the performance budget.
