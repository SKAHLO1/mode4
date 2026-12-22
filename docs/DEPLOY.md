# Deploying Mode4

The replay is one HTML file with everything inside it. Choose the simplest way that fits.

## Open the file

`dist/index.html` works when opened from disk. Send it to someone, put it on a shared drive, or attach it to a release.

## Install the command

Mode4 is not on the npm registry. Make a package from this folder:

```powershell
npm ci
```

```powershell
npm run build
```

```powershell
npm pack
```

This writes `mode4-1.1.2.tgz`. Another developer installs it with Node.js 22.12 or newer:

```powershell
npm install --global .\mode4-1.1.2.tgz
```

```powershell
mode4 --help
```

The package has no runtime dependencies. `mode4 factory` also needs Git.

## Run the server

```powershell
mode4 serve --host 0.0.0.0 --port 8080
```

| Setting | Flag | Variable | Default |
|---|---|---|---|
| Address | `--host` | `HOST` | `127.0.0.1` |
| Port | `--port` | `PORT` | `4174` |
| Quiet | `--quiet` | | off |

`GET /healthz` returns `{"status":"ok","version":"1.1.2"}`. The server stops cleanly on SIGTERM or Ctrl+C. Put it behind a reverse proxy that adds TLS before exposing it.

## Run the image

```powershell
docker build -t mode4 .
```

```powershell
docker run -d --name mode4 --read-only --cap-drop ALL -p 4174:4174 mode4
```

The image holds only Node, the built page and the command. It runs as the `node` user, listens on `0.0.0.0:4174` inside the container, and has a health check. Change the port with `-e PORT=8080 -p 8080:8080`.

The image serves the replay only. Run the factory with the installed command, where Git and your files are.
