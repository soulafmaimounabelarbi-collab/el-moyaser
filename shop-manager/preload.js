const { contextBridge, ipcRenderer } = require('electron');

// Expose safe API to renderer
contextBridge.exposeInMainWorld('api', {
  // Auth
  auth: {
    login:          (d) => ipcRenderer.invoke('auth:login', d),
    logout:         (d) => ipcRenderer.invoke('auth:logout', d),
    getUsers:       () => ipcRenderer.invoke('auth:getUsers'),
    createUser:     (d) => ipcRenderer.invoke('auth:createUser', d),
    updateUser:     (d) => ipcRenderer.invoke('auth:updateUser', d),
    deleteUser:     (d) => ipcRenderer.invoke('auth:deleteUser', d),
    changePassword: (d) => ipcRenderer.invoke('auth:changePassword', d),
  },
  // Inventory
  inventory: {
    getProducts:     (d) => ipcRenderer.invoke('inventory:getProducts', d),
    getProduct:      (d) => ipcRenderer.invoke('inventory:getProduct', d),
    addProduct:      (d) => ipcRenderer.invoke('inventory:addProduct', d),
    updateProduct:   (d) => ipcRenderer.invoke('inventory:updateProduct', d),
    deleteProduct:   (d) => ipcRenderer.invoke('inventory:deleteProduct', d),
    getCategories:   () => ipcRenderer.invoke('inventory:getCategories'),
    addCategory:     (d) => ipcRenderer.invoke('inventory:addCategory', d),
    updateCategory:  (d) => ipcRenderer.invoke('inventory:updateCategory', d),
    deleteCategory:  (d) => ipcRenderer.invoke('inventory:deleteCategory', d),
    getMovements:    (d) => ipcRenderer.invoke('inventory:getMovements', d),
    getLowStock:     () => ipcRenderer.invoke('inventory:getLowStock'),
    getExpiring:     () => ipcRenderer.invoke('inventory:getExpiring'),
    importPreview:   (d) => ipcRenderer.invoke('inventory:importPreview', d),
    importValidate:  (d) => ipcRenderer.invoke('inventory:importValidate', d),
    importCommit:    (d) => ipcRenderer.invoke('inventory:importCommit', d),
    exportTemplate:  (d) => ipcRenderer.invoke('inventory:exportTemplate', d),
    searchByBarcode: (d) => ipcRenderer.invoke('inventory:searchByBarcode', d),
    generateBarcode: (d) => ipcRenderer.invoke('inventory:generateBarcode', d),
    addStock:              (d) => ipcRenderer.invoke('inventory:addStock', d),
    writeOffExpiredStock:  (d) => ipcRenderer.invoke('inventory:writeOffExpiredStock', d),
    checkExisting:         (d) => ipcRenderer.invoke('inventory:checkExisting', d),
    scanInvoiceImage:      (d) => ipcRenderer.invoke('inventory:scanInvoiceImage', d),
    importFromInvoiceOrQR: (d) => ipcRenderer.invoke('inventory:importFromInvoiceOrQR', d),
    // Takes one object { data, width, height } and decodes it in the main process
    decodeQR:              (d) => ipcRenderer.invoke('inventory:decodeQR', d),
  },
  // POS
  pos: {
    getSales:          (d) => ipcRenderer.invoke('pos:getSales', d),
    getSale:           (d) => ipcRenderer.invoke('pos:getSale', d),
    createSale:        (d) => ipcRenderer.invoke('pos:createSale', d),
    cancelSale:        (d) => ipcRenderer.invoke('pos:cancelSale', d),
    printReceipt:      (d) => ipcRenderer.invoke('pos:printReceipt', d),
    getCustomers:      (d) => ipcRenderer.invoke('pos:getCustomers', d),
    addCustomer:       (d) => ipcRenderer.invoke('pos:addCustomer', d),
    searchProducts:    (d) => ipcRenderer.invoke('pos:searchProducts', d),
    getSaleForReturn:  (d) => ipcRenderer.invoke('pos:getSaleForReturn', d),
    createSaleReturn:  (d) => ipcRenderer.invoke('pos:createSaleReturn', d),
    getSaleReturns:    (d) => ipcRenderer.invoke('pos:getSaleReturns', d),
    getSaleReturn:     (d) => ipcRenderer.invoke('pos:getSaleReturn', d),
    syncFormalInvoiceToInventory: (d) => ipcRenderer.invoke('pos:syncFormalInvoiceToInventory', d),
  },
  // Repairs
  repair: {
    getRepairs:    (d) => ipcRenderer.invoke('repair:getRepairs', d),
    getRepair:     (d) => ipcRenderer.invoke('repair:getRepair', d),
    createRepair:  (d) => ipcRenderer.invoke('repair:createRepair', d),
    updateRepair:  (d) => ipcRenderer.invoke('repair:updateRepair', d),
    updateStatus:  (d) => ipcRenderer.invoke('repair:updateStatus', d),
    deleteRepair:  (d) => ipcRenderer.invoke('repair:deleteRepair', d),
    printTicket:   (d) => ipcRenderer.invoke('repair:printTicket', d),
    sendSMS:       (d) => ipcRenderer.invoke('repair:sendSMS', d),
    getHistory:    (d) => ipcRenderer.invoke('repair:getHistory', d),
    markNotified:  (d) => ipcRenderer.invoke('repair:markNotified', d),
  },
  // SMS
  sms: {
    send:           (d) => ipcRenderer.invoke('sms:send', d),
    testConnection: (d) => ipcRenderer.invoke('sms:testConnection', d),
  },
  // WhatsApp Direct
  whatsapp: {
    getStatus:     () => ipcRenderer.invoke('whatsapp:getStatus'),
    initialize:    () => ipcRenderer.invoke('whatsapp:initialize'),
    sendMessage:   (d) => ipcRenderer.invoke('whatsapp:sendMessage', d),
    logout:        () => ipcRenderer.invoke('whatsapp:logout'),
  },
  // System
  system: {
    openExternal:   (url) => ipcRenderer.invoke('system:openExternal', url),
    generateQRCode: (text) => ipcRenderer.invoke('system:generateQRCode', text),
  },
  // Reports
  report: {
    getDashboard:    () => ipcRenderer.invoke('report:getDashboard'),
    getSalesReport:  (d) => ipcRenderer.invoke('report:getSalesReport', d),
    getProfitReport: (d) => ipcRenderer.invoke('report:getProfitReport', d),
    getRepairReport: (d) => ipcRenderer.invoke('report:getRepairReport', d),
    exportPDF:       (d) => ipcRenderer.invoke('report:exportPDF', d),
    exportExcel:     (d) => ipcRenderer.invoke('report:exportExcel', d),
  },
  // Debts & Suppliers
  debt: {
    getCustomerDebts:     (d) => ipcRenderer.invoke('debt:getCustomerDebts', d),
    getSupplierDebts:     (d) => ipcRenderer.invoke('debt:getSupplierDebts', d),
    getSuppliers:         (d) => ipcRenderer.invoke('debt:getSuppliers', d),
    addSupplier:          (d) => ipcRenderer.invoke('debt:addSupplier', d),
    updateSupplier:       (d) => ipcRenderer.invoke('debt:updateSupplier', d),
    deleteSupplier:       (id) => ipcRenderer.invoke('debt:deleteSupplier', id),
    addPayment:           (d) => ipcRenderer.invoke('debt:addPayment', d),
    getCustomerStatement: (d) => ipcRenderer.invoke('debt:getCustomerStatement', d),
    getSupplierStatement: (d) => ipcRenderer.invoke('debt:getSupplierStatement', d),
    getPurchaseDetails:   (d) => ipcRenderer.invoke('debt:getPurchaseDetails', d),
    getDebtPayments:      (d) => ipcRenderer.invoke('debt:getDebtPayments', d),
    addManualDebt:        (d) => ipcRenderer.invoke('debt:addManualDebt', d),
    updateDebt:           (d) => ipcRenderer.invoke('debt:updateDebt', d),
  },
  // Exchange
  exchange: {
    getExchanges:   (d) => ipcRenderer.invoke('exchange:getExchanges', d),
    getExchange:    (id) => ipcRenderer.invoke('exchange:getExchange', id),
    createExchange: (d) => ipcRenderer.invoke('exchange:createExchange', d),
    deleteExchange: (id) => ipcRenderer.invoke('exchange:deleteExchange', id),
    getReport:      (d) => ipcRenderer.invoke('exchange:getReport', d),
  },
  // Zakat
  zakat: {
    calculate:    (d) => ipcRenderer.invoke('zakat:calculate', d),
    saveRecord:   (d) => ipcRenderer.invoke('zakat:saveRecord', d),
    updateRecord: (d) => ipcRenderer.invoke('zakat:updateRecord', d),
    deleteRecord: (d) => ipcRenderer.invoke('zakat:deleteRecord', d),
    getRecords:   () => ipcRenderer.invoke('zakat:getRecords'),
  },
  // Cash
  cash: {
    getBalance:      () => ipcRenderer.invoke('cash:getBalance'),
    getTransactions: (d) => ipcRenderer.invoke('cash:getTransactions', d),
    openShift:       (d) => ipcRenderer.invoke('cash:openShift', d),
    closeShift:      (d) => ipcRenderer.invoke('cash:closeShift', d),
    adjust:          (d) => ipcRenderer.invoke('cash:adjust', d),
    deposit:         (d) => ipcRenderer.invoke('cash:deposit', d),
    withdraw:        (d) => ipcRenderer.invoke('cash:withdraw', d),
  },
  // Settings
  settings: {
    get:           (d) => ipcRenderer.invoke('settings:get', d),
    set:           (d) => ipcRenderer.invoke('settings:set', d),
    getAll:        () => ipcRenderer.invoke('settings:getAll'),
    resetDefaults: () => ipcRenderer.invoke('settings:resetDefaults'),
  },
  // Backup
  backup: {
    create:     (d) => ipcRenderer.invoke('backup:create', d),
    restore:    (d) => ipcRenderer.invoke('backup:restore', d),
    getLogs:    () => ipcRenderer.invoke('backup:getLogs'),
    openFolder: (d) => ipcRenderer.invoke('backup:openFolder', d),
  },
  // Sync with phones
  sync: {
    status:       () => ipcRenderer.invoke('sync:status'),
    createShop:   (d) => ipcRenderer.invoke('sync:createShop', d),
    startPairing: () => ipcRenderer.invoke('sync:startPairing'),
    listDevices:  () => ipcRenderer.invoke('sync:listDevices'),
    revokeDevice: (id) => ipcRenderer.invoke('sync:revokeDevice', id),
    renameDevice: (d) => ipcRenderer.invoke('sync:renameDevice', d),
    syncNow:      () => ipcRenderer.invoke('sync:syncNow'),
    conflicts:    () => ipcRenderer.invoke('sync:conflicts'),
    auditLog:     (d) => ipcRenderer.invoke('sync:auditLog', d),
    onStatus:     (cb) => {
      const listener = (e, s) => cb(s);
      ipcRenderer.on('sync:status', listener);
      return () => ipcRenderer.removeListener('sync:status', listener);
    },
  },
  // Window
  window: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    maximize: () => ipcRenderer.invoke('window:maximize'),
    close:    () => ipcRenderer.invoke('window:close'),
  },
  // Dialogs
  dialog: {
    openFile: (o) => ipcRenderer.invoke('dialog:openFile', o),
    saveFile: (o) => ipcRenderer.invoke('dialog:saveFile', o),
  },
  // Print
  print: {
    page: () => ipcRenderer.invoke('print:page'),
  },
});
