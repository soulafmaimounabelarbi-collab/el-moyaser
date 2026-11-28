# Deploying El Moyaser

## 1. Sync server on your VPS

**VPS:** Ubuntu 22.04/24.04, 1 vCPU, 1 GB RAM, 20 GB disk is plenty for one shop
(e.g. Hetzner CX22, OVH VPS Starter, Contabo — about 4–6 USD/month).
**Domain:** a name pointing to the VPS (e.g. `sync.myshop.dz`), needed for the HTTPS certificate.
A free DuckDNS subdomain also works.

```bash
# On the VPS (as root or with sudo)
apt update && apt install -y docker.io docker-compose-v2 git
ufw allow 22 && ufw allow 80 && ufw allow 443 && ufw enable

# Copy the project (git clone your repository, or scp the folder)
mkdir -p /opt/elmoyaser && cd /opt/elmoyaser
#   ... put packages/ and sync-server/ here ...

cd sync-server/deploy
cp .env.example .env
nano .env        # DOMAIN=sync.myshop.dz   SETUP_KEY=$(openssl rand -base64 24)   (ANTHROPIC_API_KEY optional)
chown 1000:1000 backups
docker compose up -d --build
curl https://sync.myshop.dz/health      # {"ok":true,"ai":false}
```

DNS must point to the VPS before the first start, so Caddy can obtain the certificate.

**Daily server backup** (keeps 14):
```bash
crontab -e
0 3 * * * cd /opt/elmoyaser/sync-server/deploy && docker compose exec -T -u root sync node sync-server/scripts/backup.js
```
Copy `deploy/backups/` off the VPS from time to time (the shop's data is also on every device).

**Update the server:** replace `packages/` and `sync-server/`, then `docker compose up -d --build`.

## 2. Desktop program

```bash
cd packages/core && npm install && npm run copy-to-desktop
cd ../../shop-manager && npm install && npm run build     # installer in shop-manager/dist
```
Install on the shop PC (Windows 10/11, 64-bit). Data is kept across updates.
Then, signed in as the manager: **Devices & sync** → server address `https://sync.myshop.dz`,
the `SETUP_KEY`, shop name → *Connect*. The existing data is uploaded once.
Code signing (optional, removes the SmartScreen warning): add a certificate in `electron-builder`
settings.

## 3. Mobile app

```bash
cd mobile
npm install
npx expo install --check          # versions match Expo SDK 58
npm run gen                       # shared schema + desktop texts
npx eas-cli@latest login
npx eas-cli@latest build -p android --profile preview      # APK to install directly
npx eas-cli@latest build -p android --profile production   # Play Store (AAB)
npx eas-cli@latest build -p ios --profile production       # App Store / TestFlight (Apple account)
npx eas-cli@latest submit -p ios                           # / -p android
```
* Accounts: Google Play (25 USD once), Apple Developer (99 USD/year). Expo's free plan includes
  a limited number of cloud builds per month.
* **Google Play and SMS:** Play restricts the `SEND_SMS` permission. For the Play Store build,
  remove `android.permission.SEND_SMS` from `app.json` (the app then opens the Messages app);
  keep it for an APK installed directly.
* Expo Go cannot run this app (Bluetooth printers, direct SMS): use the development build
  (`--profile development`) for testing.
* Phones join the shop by scanning the QR code on the desktop (**Devices & sync → Add a phone**).

## Running costs with your own VPS

| Item | Cost |
|---|---|
| VPS | ~4–6 USD / month |
| Domain | ~10–15 USD / year (or free DuckDNS) |
| Google Play | 25 USD once |
| Apple Developer | 99 USD / year (only for iPhones) |
| AI invoice reading (optional) | ~0.03 USD per invoice (Claude Opus 5.5) |
| WhatsApp links, phone SMS | 0 (SMS cost = the shop's phone plan) |
