# Security

## What Mode4 does with your data

- **The replay page** reads files in the browser only. Its security policy blocks every network request, so an imported file cannot leave the page. Nothing is stored, and nothing is left after a reload.
- **`mode4 serve`** delivers that one page. It has no upload, write or log-in route. It logs the method, path, status and time of each request, and nothing else.
- **`mode4 factory`** writes only inside the run folder you give it. A `--forge-command` or `--revive-command` runs with your permissions, so treat it like any program you run.
- **`mode4 init` and `mode4 preflight`** read and write files on your computer only. Preflight names the file and the kind of credential it finds, never the value.
- Mode4 sends no telemetry and contacts no service.

## Deploying the server

- It listens on 127.0.0.1 by default. Set `HOST=0.0.0.0` only behind a firewall or a reverse proxy that adds TLS.
- The image runs as the `node` user and works with `--read-only` and `--cap-drop ALL`.
- Responses carry a strict Content-Security-Policy with `frame-ancestors 'none'`, plus `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy` and cross-origin isolation headers.

## Reporting a problem

Tell the maintainer privately, not in a public issue. Say what you did, what happened, and which version you used (`mode4 --version`).
