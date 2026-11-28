# El Moyaser (الميسر) — desktop + mobile, one shop's data

| Folder | What |
|---|---|
| `shop-manager/` | Windows desktop program (Electron, v1.0.4) — now with sync (Devices & sync screen) |
| `mobile/` | Android + iOS app (React Native / Expo SDK 58) running the desktop's own controllers |
| `packages/core/` | Shared core: sync engine, table rules, document numbers, amounts in words, permissions |
| `sync-server/` | Sync server for your VPS (Node + SQLite behind Caddy/HTTPS), optional AI invoice reading |
| `tests/e2e/` | End-to-end sync test (desktop + phone database paths through the real server) |
| `docs/` | [Architecture](docs/ARCHITECTURE.md) · [Data model](docs/DATA_MODEL.md) · [Migrations](docs/MIGRATIONS.md) · [Platform differences](docs/PLATFORM_DIFFERENCES.md) · [Test plan](docs/TEST_PLAN.md) · [Deploy](docs/DEPLOY.md) |
| `_backup_shop-manager_before_sync_2026-11-27/` | Copy of the desktop source before these changes |

## Tests
```
npm --prefix packages/core install && npm --prefix sync-server install   # once
npm test
```

## After changing shared code
```
npm run sync-core     # copies packages/core into the desktop, regenerates the phone's schema/texts
```
