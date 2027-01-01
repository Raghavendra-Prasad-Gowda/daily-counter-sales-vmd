# Grafana dashboard

The API can ship its logs to Grafana Loki; `daily-counter-sales-vmd.json` draws them on one page (days are IST). It has the same layout as the Dairy Distribution Manager dashboard, plus this app's business rows:

- Top: requests, 4xx, 5xx, response time, active users, CPU, memory, requests and errors by route, latest release, frontend crashes.
- Traffic, Users, Security (failed sign-ins, rate limits, account changes).
- Today's work: shifts submitted, day lock, sales, profit, credit given and recovered, by person and category.
- Locks: who opened them and who was stopped.
- Money and records changed: past-day changes, edited or deleted credit entries, resets, price changes.
- Logs: filter by role, user id, route, status or text, then expand a request to see its bodies.

Blue lines on the graphs mark server starts. Grafana has no alert rules: alerts go to Slack from the app (see `server/CLAUDE.md`), and `GRAFANA_DASHBOARD_URL` adds a link to this dashboard on each card.

1. In Grafana Cloud, open the stack's **Loki** details for the URL and user number, and create an access token with `logs:write`.
2. On the Render service set `LOKI_URL`, `LOKI_USER`, `LOKI_TOKEN` and `LOKI_ENV` (`production` or `staging`), then redeploy.
3. In Grafana: **Dashboards → New → Import**, upload `daily-counter-sales-vmd.json` and pick the Loki data source. It has a new name, so delete the earlier "daily-counter-sales-overview" dashboard.

Sales and profit stay 0 until the last shift has submitted, because the night stock is not counted before that. Today's figures are read from the database at start-up, every 10 minutes and after each change.

Request and response bodies are sent with secrets and mobile numbers masked. Customer names and amounts are included.
