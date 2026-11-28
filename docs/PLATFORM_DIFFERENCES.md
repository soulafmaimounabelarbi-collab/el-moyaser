# What cannot work exactly the same on every platform, and why

The business rules are identical everywhere: both apps run the same controllers. What differs is
how a device talks to the outside world (printers, SMS, files, keyboard).

| Feature | Windows desktop | Android | iPhone / iPad | Why it differs |
|---|---|---|---|---|
| **SMS** | Phone Link / Android gateway / Twilio (existing settings) | Sent directly through the SIM when *Settings → Send SMS directly* is on (asks for the SMS permission); otherwise the Messages app opens pre-filled | The Messages compose sheet opens pre-filled; the user taps **Send** | iOS never lets an app send an SMS without the user. On Android, Google Play allows the SEND_SMS permission only for approved uses: publish on Play **without** direct SMS (remove `SEND_SMS` from `app.json`) or distribute the APK directly. |
| **WhatsApp** | WhatsApp Web session in the program (automatic sending) or wa.me link | Opens a pre-filled chat (wa.me) or shares the PDF to WhatsApp | Same as Android | Phones cannot drive a WhatsApp Web session; the user taps Send in WhatsApp. Automatic sending would need the paid WhatsApp Business API. |
| **Receipt printers** | Windows printers (system dialog) | 80 mm Bluetooth ESC/POS thermal printers (pair once in Android settings), Star printers, Android print service (Wi-Fi), PDF | AirPrint, Star MFi Bluetooth printers, PDF | iOS only allows Bluetooth Classic to Apple-certified (MFi) accessories, so generic Bluetooth thermal printers do not work on iPhone; Star's SDK is MFi-certified. Thermal receipts are printed as an image so Arabic prints correctly on any printer. |
| **A4 / A5 invoice** | Print dialog | PDF share or print | PDF share or AirPrint | — |
| **Device labels** | Label printer via Windows | Printed through the system print dialog / PDF | Same | Small label printers usually need a vendor app on phones. |
| **Backup** | Automatic daily/weekly to a folder (background scheduler), manual, restore | Automatic when the app is opened or brought back (daily/weekly); manual copy shared to Files, Google Drive, USB; restore from a file | Same; save to **Files** (On My iPhone or **iCloud Drive**) | Phones don't let apps run on a schedule in the background reliably. The shop's data also lives on every paired device and on the server. |
| **Supplier invoice reading** | Tesseract OCR on the computer (offline) | AI reading through your server (needs internet); offline → type the lines | Same as Android | OCR models (≈ 20 MB per language) are too heavy for the phone app; AI reads Arabic/French invoices better. |
| **Shortcuts** | F1 dashboard, F2 sales, F3 inventory, F4 repairs, F6 debts, F7 cash, F9 reports | Home screen of large buttons + search bar (products, customers, tickets, scan) | Same | No keyboard on phones. |
| **Barcode scanning** | USB scanner (keyboard input) | Camera | Camera | — |
| **Installer, desktop shortcut, Windows taskbar** | Yes (NSIS) | Store / APK | App Store / TestFlight | Desktop-only by nature. |
| **Pairing / removing devices** | The main desktop shows the QR and revokes devices | Scans the QR; can see devices (managers) | Same | One main device keeps control of who joins the shop. |
| **Excel import** | Choose a file on disk | Choose a file from Files / Drive / e-mail attachment | Same | Same importer, same cell-by-cell errors. |
| **Interface direction (Arabic)** | Switches instantly | The app restarts once to mirror the layout | Same | React Native applies right-to-left at start-up. |
