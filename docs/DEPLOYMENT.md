# Deployment

For one Ubuntu server (22.04 or 24.04; 2 CPUs, 4 GB of memory, 40 GB of disk or more) with SSH access. For Railway see [RAILWAY.md](RAILWAY.md). On Hostinger Node.js hosting, upload the package from `node infrastructure/hostinger/package.mjs`; it needs neither Docker nor Redis.

## Before you start

- **Existing sites are not touched.** Containers listen on `127.0.0.1:8088` only, MySQL and Redis are private to this project, and the Nginx file answers for one name. If port 8088 is used, change `WEB_PORT` in `.env` and in the Nginx file.
- Still, save a copy of `/etc/nginx` and of any existing database first.
- Point an `A` record for `trendwithus.kvkmsolutions.com` at the server. This name had no record when checked on 24 December 2026.

## First installation

```bash
# 1. Docker: follow https://docs.docker.com/engine/install/ubuntu/ ; also: sudo apt install nginx certbot python3-certbot-nginx
# 2. Code
sudo git clone <your repository> /opt/trend-with-us && sudo chown -R "$USER" /opt/trend-with-us
cd /opt/trend-with-us/infrastructure
# 3. Settings
cp .env.example .env && chmod 600 .env && nano .env
# 4. Build, migrate, start and check
./scripts/deploy.sh
# 5. First administrator (the space at the start keeps it out of the shell history)
 docker compose exec -e ADMIN_EMAIL=you@example.com -e ADMIN_PASSWORD='12 characters or more' api node dist/cli/create-admin.js
# 6. HTTPS
sudo cp -a /etc/nginx "/etc/nginx.backup-$(date +%F)"
sudo certbot certonly --nginx -d trendwithus.kvkmsolutions.com
sudo cp nginx/trendwithus.conf /etc/nginx/sites-available/ && sudo ln -s /etc/nginx/sites-available/trendwithus.conf /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot renew --dry-run
```

So that Nginx picks up renewed certificates: `echo 'systemctl reload nginx' | sudo tee /etc/letsencrypt/renewal-hooks/deploy/nginx.sh && sudo chmod +x /etc/letsencrypt/renewal-hooks/deploy/nginx.sh`

## Check it

1. `https://trendwithus.kvkmsolutions.com/api/v1/health/ready` shows `ok` for database, redis and storage.
2. Register on the website, add a link to a file you own, download it and find it in the gallery.
3. Sign in at `/admin`; the worker appears under Workers.
4. Make a test payment and refund it.

## Updates, backups and problems

```bash
git pull && ./infrastructure/scripts/deploy.sh          # saves the database first
./infrastructure/scripts/backup.sh                      # see the file for the daily schedule
./infrastructure/scripts/restore.sh infrastructure/backups/<file>.sql.gz
docker compose logs -f --tail 100 api worker            # in infrastructure/
```

- Try a restore on another machine before you rely on backups, and keep a copy off the server.
- To go back a version: `git checkout <old version>` and run `deploy.sh`. If that update changed the database, restore the backup it made too.
- Logs are JSON, rotated at 5 files of 10 MB each per container. Passwords, tokens and signed links are left out.
- `docker compose down` keeps the data. **`docker compose down -v` erases the database and files.**
