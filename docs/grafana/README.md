# Grafana dashboard

The API can ship its logs to Grafana Loki; `daily-counter-sales-vmd.json` draws them: active users, sign-ins, traffic, changes made, errors, latency, failed sign-ins, rate limits, CPU, memory and the request log.

1. In Grafana Cloud, open the stack's **Loki** details for the URL and user number, and create an access token with `logs:write`.
2. On the Render service set `LOKI_URL`, `LOKI_USER`, `LOKI_TOKEN` and `LOKI_ENV` (`production` or `staging`), then redeploy.
3. In Grafana: **Dashboards → New → Import**, upload `daily-counter-sales-vmd.json` and pick the Loki data source.

Request and response bodies are sent with secrets and mobile numbers masked. Customer names and amounts are included.
