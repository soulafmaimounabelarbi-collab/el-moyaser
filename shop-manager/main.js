const { app, BrowserWindow, ipcMain, Menu, Tray, dialog, shell } = require('electron');

// Ensure app name is always 'el-moyaser' across dev and production
if (app) {
  app.setName('el-moyaser');
  // Same ID as build.appId: Windows groups the taskbar button under the installed shortcut
  // and shows the El Moyaser icon instead of Electron's
  if (process.platform === 'win32') app.setAppUserModelId('com.shopmanager.app');
}

const path = require('path');
const fs = require('fs');
const { initDatabase, closeDb } = require('./database/db');

let mainWindow;
let tray;

function createWindow() {
  // Windows uses the multi-size .ico (crisp in the taskbar and title bar); other systems the PNG
  const iconPath = path.join(__dirname, process.platform === 'win32' ? 'src/assets/icons/icon.ico' : 'src/assets/icons/icon.png');
  const winOpts = {
    width: 1400,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
    titleBarStyle: 'hidden',
    frame: false,
    show: false,
    backgroundColor: '#0f172a',
  };
  if (fs.existsSync(iconPath)) {
    winOpts.icon = iconPath;
  }

  mainWindow = new BrowserWindow(winOpts);

  mainWindow.loadFile(path.join(__dirname, 'src/renderer/index.html'));

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https:') || url.startsWith('http:') || url.startsWith('mailto:') || url.startsWith('tel:')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    if (process.env.NODE_ENV === 'development') {
      mainWindow.webContents.openDevTools();
    }
  });

  mainWindow.on('closed', () => { mainWindow = null; });
}

app.whenReady().then(() => {
  try {
    initDatabase();
    createWindow();
    setupIpcHandlers();
  } catch (err) {
    console.error('[Startup] IPC setup failed:', err);
    dialog.showErrorBox('Startup error', err.stack || err.message);
    return;
  }

  // Background sync with phones (does nothing until the manager connects the shop to a server)
  try {
    require('./backend/sync/syncService').start({
      onStatus: (s) => { try { mainWindow?.webContents.send('sync:status', s); } catch (_) {} }
    });
  } catch (syncErr) {
    console.warn('[Startup] Sync service failed to start:', syncErr.message);
  }

  // Start backup scheduler
  try {
    const { scheduleBackup } = require('./backend/services/backupService');
    scheduleBackup();
  } catch (backupErr) {
    console.warn('[Startup] Backup scheduler failed to start:', backupErr.message);
  }

  // Auto-initialize WhatsApp if paired session already exists
  try {
    const waSessionPath = path.join(app.getPath('userData'), 'wwebjs_auth', 'session');
    const legacyPath = path.join(__dirname, '.wwebjs_auth', 'session');
    if (fs.existsSync(waSessionPath) || fs.existsSync(legacyPath)) {
      setTimeout(() => {
        try {
          const whatsappService = require('./backend/services/whatsappService');
          whatsappService.initialize().catch(err => {
            console.warn('[WhatsApp] Auto-init notice:', err.message);
          });
        } catch (waErr) {
          console.warn('[WhatsApp] Lazy require failed:', waErr.message);
        }
      }, 2500);
    }
  } catch (_) {}
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    try { require('./backend/sync/syncService').stop(); } catch (_) {}
    closeDb();
    app.quit();
  }
});

app.on('activate', () => {
  if (mainWindow === null) createWindow();
});

// =============================================
// IPC Handlers - Bridge between Renderer and Main
// =============================================
function setupIpcHandlers() {
  const authController      = require('./backend/controllers/authController');
  const inventoryController = require('./backend/controllers/inventoryController');
  const posController       = require('./backend/controllers/posController');
  const repairController    = require('./backend/controllers/repairController');
  const reportController    = require('./backend/controllers/reportController');
  const debtController      = require('./backend/controllers/debtController');
  const exchangeController  = require('./backend/controllers/exchangeController');
  const zakatController     = require('./backend/controllers/zakatController');
  const cashController      = require('./backend/controllers/cashController');
  const settingsController  = require('./backend/controllers/settingsController');
  const backupController    = require('./backend/controllers/backupController');

  // SMS (lazy-loaded so missing dependencies never block login or startup)
  ipcMain.handle('sms:send',           (e, d) => require('./backend/services/smsService').send(d));
  ipcMain.handle('sms:testConnection', (e, d) => require('./backend/services/smsService').testConnection(d));

  // WhatsApp (lazy-loaded so puppeteer / whatsapp-web.js issues never block startup)
  ipcMain.handle('whatsapp:getStatus',   () => require('./backend/services/whatsappService').getStatus());
  ipcMain.handle('whatsapp:initialize',  () => require('./backend/services/whatsappService').initialize());
  ipcMain.handle('whatsapp:sendMessage', (e, d) => require('./backend/services/whatsappService').sendMessage(d));
  ipcMain.handle('whatsapp:logout',      () => require('./backend/services/whatsappService').logout());

  // System
  ipcMain.handle('system:openExternal',  (e, url) => shell.openExternal(url));
  ipcMain.handle('system:generateQRCode', async (e, text) => {
    try {
      const QRCode = require('qrcode');
      return await QRCode.toDataURL(text, { margin: 1, width: 140 });
    } catch(err) {
      console.warn('QRCode generation failed:', err);
      return null;
    }
  });

  // Auth
  // The logged-in account is recorded with every change (audit log, sync)
  const syncService = require('./backend/sync/syncService');
  ipcMain.handle('auth:login', async (e, d) => {
    const res = await authController.login(d);
    if (res && res.success && res.user) syncService.setCurrentUser(res.user.id);
    return res;
  });
  ipcMain.handle('auth:logout', async (e, d) => {
    const res = await authController.logout(d);
    syncService.setCurrentUser(null);
    return res;
  });

  // Sync with phones (manager-only actions are checked in syncService)
  ipcMain.handle('sync:status',       () => syncService.status());
  ipcMain.handle('sync:createShop',   (e, d) => syncService.createShop(d));
  ipcMain.handle('sync:startPairing', () => syncService.startPairing());
  ipcMain.handle('sync:listDevices',  () => syncService.listDevices());
  ipcMain.handle('sync:revokeDevice', (e, id) => syncService.revokeDevice(id));
  ipcMain.handle('sync:renameDevice', (e, d) => syncService.renameDevice(d));
  ipcMain.handle('sync:syncNow',      () => syncService.syncNow());
  ipcMain.handle('sync:conflicts',    () => syncService.conflicts());
  ipcMain.handle('sync:auditLog',     (e, d) => syncService.auditLog(d));
  ipcMain.handle('auth:getUsers',      () => authController.getUsers());
  ipcMain.handle('auth:createUser',    (e, d) => authController.createUser(d));
  ipcMain.handle('auth:updateUser',    (e, d) => authController.updateUser(d));
  ipcMain.handle('auth:deleteUser',    (e, d) => authController.deleteUser(d));
  ipcMain.handle('auth:changePassword',(e, d) => authController.changePassword(d));

  // Inventory / Products
  ipcMain.handle('inventory:getProducts',      (e, d) => inventoryController.getProducts(d));
  ipcMain.handle('inventory:getProduct',       (e, d) => inventoryController.getProduct(d));
  ipcMain.handle('inventory:addProduct',       (e, d) => inventoryController.addProduct(d));
  ipcMain.handle('inventory:updateProduct',    (e, d) => inventoryController.updateProduct(d));
  ipcMain.handle('inventory:deleteProduct',    (e, d) => inventoryController.deleteProduct(d));
  ipcMain.handle('inventory:getCategories',    () => inventoryController.getCategories());
  ipcMain.handle('inventory:addCategory',      (e, d) => inventoryController.addCategory(d));
  ipcMain.handle('inventory:updateCategory',   (e, d) => inventoryController.updateCategory(d));
  ipcMain.handle('inventory:deleteCategory',   (e, d) => inventoryController.deleteCategory(d));
  ipcMain.handle('inventory:getMovements',     (e, d) => inventoryController.getMovements(d));
  ipcMain.handle('inventory:getLowStock',      () => inventoryController.getLowStock());
  ipcMain.handle('inventory:getExpiring',      () => inventoryController.getExpiring());
  ipcMain.handle('inventory:importPreview',    (e, d) => require('./backend/services/productImportService').preview(d));
  ipcMain.handle('inventory:importValidate',   (e, d) => require('./backend/services/productImportService').validate(d));
  ipcMain.handle('inventory:importCommit',     (e, d) => require('./backend/services/productImportService').commit(d));
  ipcMain.handle('inventory:exportTemplate',   (e, d) => require('./backend/services/productImportService').exportTemplate(d));
  ipcMain.handle('inventory:searchByBarcode',  (e, d) => inventoryController.searchByBarcode(d));
  ipcMain.handle('inventory:generateBarcode',  (e, d) => inventoryController.generateBarcode(d));
  ipcMain.handle('inventory:addStock',              (e, d) => inventoryController.addStock(d));
  ipcMain.handle('inventory:writeOffExpiredStock',  (e, d) => inventoryController.writeOffExpiredStock(d));
  ipcMain.handle('inventory:checkExisting',         (e, d) => inventoryController.checkExisting(d));
  ipcMain.handle('inventory:scanInvoiceImage',      (e, d) => inventoryController.scanInvoiceImage(d));
  ipcMain.handle('inventory:importFromInvoiceOrQR', (e, d) => inventoryController.importFromInvoiceOrQR(d));
  ipcMain.handle('inventory:decodeQR',              (e, d) => inventoryController.decodeQR(d));

  // POS / Sales
  ipcMain.handle('pos:getSales',          (e, d) => posController.getSales(d));
  ipcMain.handle('pos:getSale',           (e, d) => posController.getSale(d));
  ipcMain.handle('pos:createSale',        (e, d) => posController.createSale(d));
  ipcMain.handle('pos:cancelSale',        (e, d) => posController.cancelSale(d));
  ipcMain.handle('pos:printReceipt',      (e, d) => posController.printReceipt(d));
  ipcMain.handle('pos:getCustomers',      (e, d) => posController.getCustomers(d));
  ipcMain.handle('pos:addCustomer',       (e, d) => posController.addCustomer(d));
  ipcMain.handle('pos:searchProducts',    (e, d) => posController.searchProducts(d));
  ipcMain.handle('pos:getSaleForReturn',  (e, d) => posController.getSaleForReturn(d));
  ipcMain.handle('pos:createSaleReturn',  (e, d) => posController.createSaleReturn(d));
  ipcMain.handle('pos:getSaleReturns',    (e, d) => posController.getSaleReturns(d));
  ipcMain.handle('pos:getSaleReturn',     (e, d) => posController.getSaleReturn(d));
  ipcMain.handle('pos:syncFormalInvoiceToInventory', (e, d) => posController.syncFormalInvoiceToInventory(d));

  // Repairs
  ipcMain.handle('repair:getRepairs',      (e, d) => repairController.getRepairs(d));
  ipcMain.handle('repair:getRepair',       (e, d) => repairController.getRepair(d));
  ipcMain.handle('repair:createRepair',    (e, d) => repairController.createRepair(d));
  ipcMain.handle('repair:updateRepair',    (e, d) => repairController.updateRepair(d));
  ipcMain.handle('repair:updateStatus',    (e, d) => repairController.updateStatus(d));
  ipcMain.handle('repair:deleteRepair',    (e, d) => repairController.deleteRepair(d));
  ipcMain.handle('repair:printTicket',     (e, d) => repairController.printTicket(d));
  ipcMain.handle('repair:sendSMS',         (e, d) => repairController.sendSMS(d));
  ipcMain.handle('repair:getHistory',      (e, d) => repairController.getHistory(d));
  ipcMain.handle('repair:markNotified',    (e, d) => repairController.markNotified(d));

  // Reports
  ipcMain.handle('report:getDashboard',    () => reportController.getDashboard());
  ipcMain.handle('report:getSalesReport',  (e, d) => reportController.getSalesReport(d));
  ipcMain.handle('report:getProfitReport', (e, d) => reportController.getProfitReport(d));
  ipcMain.handle('report:getRepairReport', (e, d) => reportController.getRepairReport(d));
  ipcMain.handle('report:exportPDF',       (e, d) => reportController.exportPDF(d));
  ipcMain.handle('report:exportExcel',     (e, d) => reportController.exportExcel(d));

  // Debts & Suppliers
  ipcMain.handle('debt:getCustomerDebts',     (e, d) => debtController.getCustomerDebts(d));
  ipcMain.handle('debt:getSupplierDebts',     (e, d) => debtController.getSupplierDebts(d));
  ipcMain.handle('debt:getSuppliers',         (e, d) => debtController.getSuppliers(d));
  ipcMain.handle('debt:addSupplier',          (e, d) => debtController.addSupplier(d));
  ipcMain.handle('debt:updateSupplier',       (e, d) => debtController.updateSupplier(d));
  ipcMain.handle('debt:deleteSupplier',       (e, id) => debtController.deleteSupplier(id));
  ipcMain.handle('debt:addPayment',           (e, d) => debtController.addPayment(d));
  ipcMain.handle('debt:getCustomerStatement', (e, d) => debtController.getCustomerStatement(d));
  ipcMain.handle('debt:getSupplierStatement', (e, d) => debtController.getSupplierStatement(d));
  ipcMain.handle('debt:getPurchaseDetails',   (e, d) => debtController.getPurchaseDetails(d));
  ipcMain.handle('debt:getDebtPayments',      (e, d) => debtController.getDebtPayments(d));
  ipcMain.handle('debt:addManualDebt',        (e, d) => debtController.addManualDebt(d));
  ipcMain.handle('debt:updateDebt',           (e, d) => debtController.updateDebt(d));

  // Exchange
  ipcMain.handle('exchange:getExchanges',  (e, d) => exchangeController.getExchanges(d));
  ipcMain.handle('exchange:getExchange',   (e, id) => exchangeController.getExchange(id));
  ipcMain.handle('exchange:createExchange',(e, d) => exchangeController.createExchange(d));
  ipcMain.handle('exchange:deleteExchange',(e, id) => exchangeController.deleteExchange(id));
  ipcMain.handle('exchange:getReport',     (e, d) => exchangeController.getReport(d));

  // Zakat
  ipcMain.handle('zakat:calculate',        (e, d) => zakatController.calculate(d));
  ipcMain.handle('zakat:saveRecord',       (e, d) => zakatController.saveRecord(d));
  ipcMain.handle('zakat:updateRecord',     (e, d) => zakatController.updateRecord(d));
  ipcMain.handle('zakat:deleteRecord',     (e, d) => zakatController.deleteRecord(d));
  ipcMain.handle('zakat:getRecords',       () => zakatController.getRecords());

  // Cash Register
  ipcMain.handle('cash:getBalance',        () => cashController.getBalance());
  ipcMain.handle('cash:getTransactions',   (e, d) => cashController.getTransactions(d));
  ipcMain.handle('cash:openShift',         (e, d) => cashController.openShift(d));
  ipcMain.handle('cash:closeShift',        (e, d) => cashController.closeShift(d));
  ipcMain.handle('cash:adjust',            (e, d) => cashController.adjust(d));
  ipcMain.handle('cash:deposit',           (e, d) => cashController.deposit(d));
  ipcMain.handle('cash:withdraw',          (e, d) => cashController.withdraw(d));

  // Settings
  ipcMain.handle('settings:get',           (e, d) => settingsController.get(d));
  ipcMain.handle('settings:set',           (e, d) => {
    const res = settingsController.set(d);
    try {
      const { scheduleBackup } = require('./backend/services/backupService');
      scheduleBackup();
    } catch (_) {}
    return res;
  });
  ipcMain.handle('settings:getAll',        () => settingsController.getAll());
  ipcMain.handle('settings:resetDefaults', () => settingsController.resetDefaults());

  // Backup
  ipcMain.handle('backup:create',          (e, d) => backupController.create(d));
  ipcMain.handle('backup:restore',         (e, d) => backupController.restore(d));
  ipcMain.handle('backup:getLogs',         () => backupController.getLogs());
  ipcMain.handle('backup:openFolder',      (e, d) => backupController.openFolder(d));

  // Window controls
  ipcMain.handle('window:minimize', () => mainWindow?.minimize());
  ipcMain.handle('window:maximize', () => {
    if (mainWindow?.isMaximized()) mainWindow.unmaximize();
    else mainWindow?.maximize();
  });
  ipcMain.handle('window:close', () => mainWindow?.close());

  // File dialogs
  ipcMain.handle('dialog:openFile', async (e, options) => {
    const result = await dialog.showOpenDialog(mainWindow, options);
    return result;
  });
  ipcMain.handle('dialog:saveFile', async (e, options) => {
    const result = await dialog.showSaveDialog(mainWindow, options);
    return result;
  });

  // Print
  ipcMain.handle('print:page', () => {
    mainWindow?.webContents.print({ silent: false, printBackground: true });
  });
}
