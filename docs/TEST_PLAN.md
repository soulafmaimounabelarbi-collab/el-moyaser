# Test plan

## 1. Automated tests (run before every release)

```
npm test            # at the repository root
```

| Suite | What it proves |
|---|---|
| `packages/core/test` (14 tests) | field-level merge, unsent edits protected, concurrent stock changes add up, manual stock corrections, append-only history, same barcode on two devices merges, delete vs edit, child before parent, clocks never tie, device-prefixed numbers, amount in words (ar/fr/en), cart totals = desktop formula, permissions |
| `sync-server/test` (7 tests) | setup key, one-time pairing, only the main desktop pairs/revokes, newest field wins, repeated batches change nothing, history rows can't be deleted or edited (and every attempt is logged), input validation, revoked device locked out |
| `tests/e2e` (6 tests) | the **real desktop controllers** on two devices — the desktop database and the **phone database path** (expo adapter + same migrations) — through the real server: create shop, pair, both work offline on the same product/customer/cash, the connection drops after an upload, reconnect → both sales once, stock 10−2−3+5 = 10 on both, debt and balance correct, both edits of the same customer kept, identical cash ledger row by row, identical stock movements, the server holds each sale once; cancelling from the phone reverses stock and cash on both; audit log has user and device; revoke |
| `npm run check` | desktop copy of the core, generated schema/texts, and all 394 phone texts in ar/fr/en are up to date |

Not covered automatically (needs real devices, below): screens, camera, printers, SMS,
WhatsApp, file pickers, right-to-left layout.

## 2. Real devices

Use a test shop on the VPS (separate `SETUP_KEY` use) and a **copy** of a real database on the desktop.
Devices: 1 Windows 10 PC, 1 Windows 11 PC, 1 Android 12+ phone, 1 Android 8–10 phone, 1 iPhone (iOS 17+), optionally an iPad.

### Offline use (each device)
- [ ] Airplane mode / network cable out. Make a cash sale, a credit sale, a held sale, a return, a repair ticket, a stock write-off, a debt payment, a cash deposit.
- [ ] Close and reopen the app: everything is still there.
- [ ] Dashboard, reports and statements show the new data.

### Sync — the required conflict test
1. All devices online, synced. Note product X stock, customer C balance, cash balance.
2. Put **all** devices offline.
3. Desktop: sell 2 × X in cash; edit C's phone number; deposit 200.
4. Android: sell 3 × X on credit to C (paid 500); edit C's address; record a 300 payment on C's debt.
5. iPhone: add 5 × X to stock; open a repair ticket for C.
6. Reconnect in a different order than you went offline. Press *Sync now* on each device twice.
7. On **every** device check:
   - [ ] 2 new sales, each once, numbers end in `-A…` / `-B…`, never the same number
   - [ ] X stock = before − 2 − 3 + 5
   - [ ] C balance = before + (sale remaining) − 300; C has the new phone **and** the new address
   - [ ] cash balance identical on all devices and = before + desktop sale + 500 + 200 + 300
   - [ ] *Inventory → movements* lists the same 3 movements everywhere; *Cash* lists the same entries
   - [ ] the repair ticket exists once, number ends with the iPhone's code
8. Pull the network in the middle of a sync (Wi-Fi off during *Sync now*), reconnect, sync: still no duplicates.
9. Desktop → Devices & sync: each device shows its last sync time; revoke the iPhone; the iPhone shows "This phone was removed".

### Permissions
- [ ] Create a technician (template) on the desktop; sign in with it on a phone: only Dashboard, Repairs, Inventory, Customers tiles; opening Cash by any way returns to Home.
- [ ] Change the technician's screens on the desktop; after sync the phone updates without signing out.

### Languages, RTL and themes
- [ ] Arabic: layout mirrored on desktop and phones (lists, buttons, back arrow), numbers readable, receipts and PDFs right-to-left.
- [ ] French and English everywhere; desktop error messages translated on the phone.
- [ ] Customer with message language FR, interface in Arabic: repair notice, receipt and debt reminder are in French.
- [ ] Light/dark: every screen readable (phone: system/light/dark).

### Printing
- [ ] Android + 80 mm Bluetooth ESC/POS printer: receipt in Arabic and French prints sharp, cuts.
- [ ] iPhone + AirPrint printer: receipt and A4 invoice.
- [ ] iPhone + Star MFi printer (e.g. TSP100IV / mC-Print3 / SM-L200): receipt.
- [ ] A4 and A5 official invoice PDF: total in words (French + Arabic), logo, NIF, shared to WhatsApp.
- [ ] Repair ticket (A5) and device label: QR and barcode scan back to the ticket.
- [ ] Windows 10 and 11: existing desktop printing unchanged.

### Messaging
- [ ] Android direct SMS on/off; iPhone Messages sheet opens pre-filled.
- [ ] WhatsApp chat opens with the right number (05… → 2135…) and text.

### Backup
- [ ] Desktop: automatic + manual + restore still work.
- [ ] Android: manual backup saved to Files/Drive; restore it; the phone keeps its device code and resyncs.
- [ ] iPhone: save to Files → iCloud Drive; restore from iCloud Drive.

### Excel import and supplier invoices
- [ ] Import the desktop's template with errors: each error shows its cell (e.g. C5); fix one, skip one, import; import the same file again → warning.
- [ ] Photograph a supplier invoice (needs the server's ANTHROPIC_API_KEY): lines appear, correct them, save → stock and purchase recorded, synced to the desktop.

### Upgrade test (desktop)
- [ ] Copy a real `el_moyaser.db` into a test Windows user, install the new version, start it: data intact, stock and balances unchanged, *Devices & sync* shows "standalone"; old invoices still searchable.
