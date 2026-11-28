// =============================================================================
// Same surface as the desktop's window.api (shop-manager/preload.js), backed by
// the very same controller modules. A screen on the phone and a page on the
// desktop therefore run identical business rules for the same feature.
// Phone-only services (printing, sharing, camera, SMS) live in other files.
// =============================================================================
import { getDb } from '../db/database';
import { nudgeSync } from './sync';

const auth = require('../../../shop-manager/backend/controllers/authController');
const inventory = require('../../../shop-manager/backend/controllers/inventoryController');
const pos = require('../../../shop-manager/backend/controllers/posController');
const repair = require('../../../shop-manager/backend/controllers/repairController');
const report = require('../../../shop-manager/backend/controllers/reportController');
const debt = require('../../../shop-manager/backend/controllers/debtController');
const exchange = require('../../../shop-manager/backend/controllers/exchangeController');
const zakat = require('../../../shop-manager/backend/controllers/zakatController');
const cash = require('../../../shop-manager/backend/controllers/cashController');
const settings = require('../../../shop-manager/backend/controllers/settingsController');
const productImport = require('../../../shop-manager/backend/services/productImportService');
const engine = require('../../../packages/core/src/syncEngine');

/** Wrap a controller call: after a write, let the sync service send it soon. */
const write = (fn) => (...args) => {
  const result = fn(...args);
  nudgeSync();
  return result;
};
const bind = (obj, name) => obj[name].bind(obj);

export const api = {
  auth: {
    login: (d) => {
      const res = auth.login(d);
      if (res && res.success && res.user) engine.setCurrentUser(getDb(), res.user.id);
      return res;
    },
    logout: (d) => {
      const res = auth.logout ? auth.logout(d) : { success: true };
      engine.setCurrentUser(getDb(), null);
      return res;
    },
    getUsers: () => auth.getUsers(),
    createUser: write(bind(auth, 'createUser')),
    updateUser: write(bind(auth, 'updateUser')),
    deleteUser: write(bind(auth, 'deleteUser')),
    changePassword: write(bind(auth, 'changePassword'))
  },
  inventory: {
    getProducts: (d) => inventory.getProducts(d),
    getProduct: (d) => inventory.getProduct(d),
    addProduct: write(bind(inventory, 'addProduct')),
    updateProduct: write(bind(inventory, 'updateProduct')),
    deleteProduct: write(bind(inventory, 'deleteProduct')),
    getCategories: () => inventory.getCategories(),
    addCategory: write(bind(inventory, 'addCategory')),
    deleteCategory: write(bind(inventory, 'deleteCategory')),
    getMovements: (d) => inventory.getMovements(d),
    getLowStock: () => inventory.getLowStock(),
    getExpiring: () => inventory.getExpiring(),
    searchByBarcode: (d) => inventory.searchByBarcode(d),
    generateBarcode: (d) => inventory.generateBarcode(d),
    addStock: write(bind(inventory, 'addStock')),
    writeOffExpiredStock: write(bind(inventory, 'writeOffExpiredStock')),
    importFromInvoiceOrQR: write(bind(inventory, 'importFromInvoiceOrQR')),
    exportTemplate: () => productImport.exportTemplate({ returnBase64: true }),
    importPreview: (d) => productImport.preview(d),
    importValidate: (d) => productImport.validate(d),
    importCommit: write((d) => productImport.commit(d))
  },
  pos: {
    getSales: (d) => pos.getSales(d),
    getSale: (d) => pos.getSale(d),
    createSale: write(bind(pos, 'createSale')),
    cancelSale: write(bind(pos, 'cancelSale')),
    getCustomers: (d) => pos.getCustomers(d),
    addCustomer: write(bind(pos, 'addCustomer')),
    searchProducts: (d) => pos.searchProducts(d),
    getSaleForReturn: (d) => pos.getSaleForReturn(d),
    createSaleReturn: write(bind(pos, 'createSaleReturn')),
    getSaleReturns: (d) => pos.getSaleReturns(d),
    getSaleReturn: (d) => pos.getSaleReturn(d),
    syncFormalInvoiceToInventory: write(bind(pos, 'syncFormalInvoiceToInventory'))
  },
  repair: {
    getRepairs: (d) => repair.getRepairs(d),
    getRepair: (d) => repair.getRepair(d),
    createRepair: write(bind(repair, 'createRepair')),
    updateRepair: write(bind(repair, 'updateRepair')),
    updateStatus: write(bind(repair, 'updateStatus')),
    deleteRepair: write(bind(repair, 'deleteRepair')),
    getHistory: (d) => repair.getHistory(d),
    markNotified: write(bind(repair, 'markNotified'))
  },
  report: {
    getDashboard: () => report.getDashboard(),
    getSalesReport: (d) => report.getSalesReport(d),
    getProfitReport: (d) => report.getProfitReport(d),
    getRepairReport: (d) => report.getRepairReport(d)
  },
  debt: {
    getCustomerDebts: (d) => debt.getCustomerDebts(d),
    getSupplierDebts: (d) => debt.getSupplierDebts(d),
    getSuppliers: (d) => debt.getSuppliers(d),
    addSupplier: write(bind(debt, 'addSupplier')),
    updateSupplier: write(bind(debt, 'updateSupplier')),
    deleteSupplier: write(bind(debt, 'deleteSupplier')),
    addPayment: write(bind(debt, 'addPayment')),
    getCustomerStatement: (d) => debt.getCustomerStatement(d),
    getSupplierStatement: (d) => debt.getSupplierStatement(d),
    getPurchaseDetails: (d) => debt.getPurchaseDetails(d),
    getDebtPayments: (d) => debt.getDebtPayments(d),
    addManualDebt: write(bind(debt, 'addManualDebt')),
    updateDebt: write(bind(debt, 'updateDebt'))
  },
  exchange: {
    getExchanges: (d) => exchange.getExchanges(d),
    getExchange: (id) => exchange.getExchange(id),
    createExchange: write(bind(exchange, 'createExchange')),
    deleteExchange: write(bind(exchange, 'deleteExchange')),
    getReport: (d) => exchange.getReport(d)
  },
  zakat: {
    calculate: (d) => zakat.calculate(d),
    saveRecord: write(bind(zakat, 'saveRecord')),
    updateRecord: write(bind(zakat, 'updateRecord')),
    deleteRecord: write(bind(zakat, 'deleteRecord')),
    getRecords: () => zakat.getRecords()
  },
  cash: {
    getBalance: () => cash.getBalance(),
    getTransactions: (d) => cash.getTransactions(d),
    openShift: write(bind(cash, 'openShift')),
    closeShift: write(bind(cash, 'closeShift')),
    adjust: write(bind(cash, 'adjust')),
    deposit: write(bind(cash, 'deposit')),
    withdraw: write(bind(cash, 'withdraw'))
  },
  settings: {
    get: (d) => settings.get(d),
    set: write(bind(settings, 'set')),
    getAll: () => settings.getAll(),
    resetDefaults: write(() => settings.resetDefaults())
  }
};

/** Settings as a { key: value } object */
export function settingsMap() {
  const out = {};
  for (const s of api.settings.getAll()) if (s && s.key) out[s.key] = s.value;
  return out;
}
