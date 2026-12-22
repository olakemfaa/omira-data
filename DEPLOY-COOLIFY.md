# OMIRA DATA on the Hostinger VPS with Coolify

The app runs in one Docker container. Records, files, keys and backups live in the `omira-data` volume (mounted at `/data`), so redeploying never touches them.

- **The Brain uses Claude.** The free Qwen model is not installed on the server.
- **Call recordings** are turned into words by the Whisper speech engine in the container. Claude cannot listen to audio. Its model (about 260 MB) downloads by itself the first time the app starts.
- **Meaning search** (the Nomic model) is not installed. The Brain finds notes by their words instead.

## 1. Point a domain at the server
At your domain provider, add an **A record**, for example `app`, pointing to `179.236.248.191`. Wait until it resolves.

**No domain yet?** Use the free temporary address `omira.179.236.248.191.sslip.io`. sslip.io points any name that contains an IP address at that IP, so it needs no setup, and Coolify still gets an https certificate for it. Wherever this guide says `app.yourdomain.com`, use that address instead. To move to a real domain later, change the domain and `PUBLIC_URL` in Coolify, then redeploy. Zoom Smart Embed should wait for the real domain.

## 2. Create the app in Coolify
1. **Projects**, open your project, then **+ New**, then **Public Repository**.
2. Repository URL `https://github.com/olakemfaa/omira-data`. Branch `main`, or `claude/coolify-deploy` until that branch is merged.
3. **Build Pack: Docker Compose**, then **Continue**.
4. On the `omira` service, set **Domains** to `https://app.yourdomain.com:4780`. The `:4780` tells Coolify which port inside the container to send visitors to. Visitors still use plain `https://app.yourdomain.com`.
5. Under **Environment Variables**:

| Name | Value |
|---|---|
| `PUBLIC_URL` | `https://app.yourdomain.com` (exactly the address people use, no `:4780`) |
| `SETUP_CODE` | A long random code. Only needed if you start with an empty app: it is asked for when the main admin account is made. |
| `REPORT_TIMEZONE` | `America/New_York`, or your own zone |
| `SPEECH_MODEL` | `on`, or `off` if call recordings will never be transcribed |

6. **Deploy.** The first build compiles the speech engine and takes about 5 to 15 minutes on this VPS. Later builds reuse it.

The app refuses any address other than `PUBLIC_URL`, so the domain and `PUBLIC_URL` must match.

## 3. Move your records from the laptop
Only one copy may be in use at a time. Pick a quiet moment and tell the team.

**On the laptop** (PowerShell):
```
$d = "$env:USERPROFILE\OMIRA DATA Files"
& "$d\runtime\scripts\stop.ps1"
$items = @('storage', 'secret.key', '.env') | Where-Object { Test-Path "$d\$_" }
tar -czf "$env:USERPROFILE\omira-move.tgz" --exclude "storage/ai-ready" -C $d @items
scp "$env:USERPROFILE\omira-move.tgz" root@179.236.248.191:/root/
```
`secret.key` is essential: without it, saved keys such as Zoom cannot be opened. Do not start OMIRA DATA on the laptop again after this, or the two copies drift apart.

**On the server** (SSH as root, or hPanel's Browser terminal):
```
V=$(docker volume ls -q | grep omira-data); C=$(docker ps -a --format '{{.Names}}' | grep '^omira'); echo "volume: $V  container: $C"
```
Each must show exactly one name. Then:
```
docker stop $C
docker run --rm -v $V:/data -v /root:/in ubuntu:24.04 sh -c "rm -f /data/storage/omira.db /data/storage/omira.db-wal /data/storage/omira.db-shm && tar -xzf /in/omira-move.tgz -C /data && chown -R 10001:10001 /data"
docker start $C
```
The empty database Coolify made on the first start is removed first, so none of its files mix with yours.
Open `https://app.yourdomain.com` and sign in with your usual account. Settings from the laptop's `.env` are read too, but the Coolify variables win.

**Starting empty instead:** skip this step. The first visit asks for the main admin account and the `SETUP_CODE`.

## 4. After the move
- **Admin, Connections, Claude:** paste the key from platform.claude.com and set the monthly limit.
- **Zoom:** approve `https://app.yourdomain.com` for Smart Embed in the Zoom app settings. The event address is `https://app.yourdomain.com/hooks/zoom`.
- **Notifications on iPhone:** they work now that the address is https. Each person opens the site in Safari and chooses Add to Home Screen.
- **Public forms:** links now use the fixed address. The temporary Cloudflare link is not needed and does not run on the server.
- **Backups:** the app still makes one a day in `/data/backups`, on the same disk. Also keep Hostinger's weekly VPS backups on, and now and then download a copy.

## Not on the server
These belong to the Windows laptop and stay off:
- App workshop (ChatGPT's Codex app)
- the desktop updater and shortcuts
- the Cloudflare link
- the OneDrive second backup

## Updating
Push the change to the branch Coolify follows, then press **Redeploy**. Because the repository is added as public, Coolify does not hear about pushes by itself. For automatic deploys, connect it through Coolify's GitHub App.

## Checks
- `/api/session` is the health check. Coolify shows the container as healthy once it answers.
- Logs: Coolify, the app, **Logs**. Model download progress is in `/data/logs/models.log`.

## Files in Cloudflare R2
With the four `R2_` variables set in Coolify, every stored file and backup is kept in the R2 bucket, and the server only keeps a cache. Only the newest backup stays on the server. Backups open only with `/data/secret.key` (or `BACKUP_PASSPHRASE`, if set), so keep a copy of it somewhere else.
- `R2_ACCOUNT_ID`: the Cloudflare account ID. `R2_BUCKET`: `omira-data`.
- `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY`: from Cloudflare, R2, Manage API tokens, an Object Read & Write token for that bucket only.
- After a redeploy, the files already on the server are copied within a few minutes. Check in the app's Terminal with `node server/r2.ts status` (`waiting: 0` means all are in R2), and `node server/r2.ts verify` asks R2 for each one.
- The server copies stay until someone runs `node server/r2.ts prune --yes`, which removes only the ones R2 holds.
