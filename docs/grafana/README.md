# Grafana dashboard

The API can ship its logs to Grafana Loki; `daily-counter-sales-vmd.json` draws them on one page (days are IST):

1. Is the app OK: server errors, response time, CPU, memory.
2. Is today's work done: shifts submitted, day lock, sales, profit, credit given and recovered, by person and category.
3. Locks: who opened them and who was stopped.
4. Money and records changed: past-day changes, edited or deleted credit entries, resets, price changes.
5. Sign-ins and access.
6. App trends for the last 24 hours, with an API path filter and the request log.

1. In Grafana Cloud, open the stack's **Loki** details for the URL and user number, and create an access token with `logs:write`.
2. On the Render service set `LOKI_URL`, `LOKI_USER`, `LOKI_TOKEN` and `LOKI_ENV` (`production` or `staging`), then redeploy.
3. In Grafana: **Dashboards → New → Import**, upload `daily-counter-sales-vmd.json` and pick the Loki data source.

Sales and profit stay 0 until the last shift has submitted, because the night stock is not counted before that. Today's figures are read from the database at start-up, every 10 minutes and after each change.

Request and response bodies are sent with secrets and mobile numbers masked. Customer names and amounts are included.
