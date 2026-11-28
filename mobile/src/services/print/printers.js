// =============================================================================
// Printing on the phone
//   system   AirPrint (iOS) / Android print service: any Wi-Fi printer, A4/A5/80mm
//   escpos   Android: 80 mm Bluetooth thermal printer (ESC/POS, Bluetooth Classic)
//   star     Star Micronics printers through the StarXpand SDK: MFi Bluetooth on
//            iPhone (Apple-certified), Bluetooth/LAN on Android
//   PDF      always available: A4 / A5 PDF shared to WhatsApp, Files, e-mail...
// The printer is a per-device setting (settings keys printer_type / printer_address,
// which never sync to other devices).
// =============================================================================
import { Platform, PermissionsAndroid } from 'react-native';
import * as Print from 'expo-print';
import { PAPER } from './documents';
import { pngToEscPos } from './escpos';
import { captureReceipt } from './PrintHost';
import { settingsMap, api } from '../api';
import { shareFile } from '../messaging';
import { writeBase64 } from '../files';

let BT = null;
let Star = null;
try { BT = require('react-native-bluetooth-classic').default; } catch (_) { BT = null; }
try { Star = require('react-native-star-io10'); } catch (_) { Star = null; }

export function printerConfig() {
  const s = settingsMap();
  return {
    type: s.printer_type || 'system',
    address: s.printer_address || '',
    name: s.printer_name || '',
    paper: s.receipt_paper_size || '80mm'
  };
}

export function savePrinter({ type, address, name }) {
  api.settings.set({ settings: { printer_type: type, printer_address: address || '', printer_name: name || '' } });
}

export function availablePrinterTypes() {
  const types = ['system'];
  if (Platform.OS === 'android' && BT) types.push('escpos');
  if (Star) types.push('star');
  return types;
}

// ---- System print / PDF -----------------------------------------------------
export async function printHtml(html, paper = 'A4') {
  const p = PAPER[paper] || PAPER.A4;
  await Print.printAsync({ html, width: p.width, height: p.height });
}

export async function sharePdf(html, paper, fileName) {
  const p = PAPER[paper] || PAPER.A4;
  const { uri } = await Print.printToFileAsync({ html, width: p.width, height: p.height });
  await shareFile(uri, 'application/pdf', fileName);
  return uri;
}

// ---- Bluetooth ESC/POS (Android) --------------------------------------------
async function androidBluetoothPermission() {
  if (Platform.OS !== 'android' || Platform.Version < 31) return true;
  const res = await PermissionsAndroid.requestMultiple([
    PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
    PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN
  ]);
  return Object.values(res).every((v) => v === PermissionsAndroid.RESULTS.GRANTED);
}

/** Paired Bluetooth devices (pair the printer once in Android Bluetooth settings). */
export async function listBluetoothPrinters() {
  if (!BT) throw new Error('Bluetooth printing is not available in this build');
  if (!(await androidBluetoothPermission())) throw new Error('إذن البلوتوث مرفوض');
  const devices = await BT.getBondedDevices();
  return devices.map((d) => ({ address: d.address, name: d.name || d.address }));
}

async function sendEscPos(address, base64Bytes) {
  if (!(await androidBluetoothPermission())) throw new Error('إذن البلوتوث مرفوض');
  let device = await BT.getConnectedDevice(address).catch(() => null);
  if (!device) device = await BT.connectToDevice(address, { delimiter: '', charset: 'ascii' });
  try {
    await device.write(base64Bytes, 'base64');
  } finally {
    try { await device.disconnect(); } catch (_) { /* printer may already have closed the link */ }
  }
}

// ---- Star (MFi on iOS) ------------------------------------------------------
export async function discoverStarPrinters(seconds = 8) {
  if (!Star) throw new Error('Star printing is not available in this build');
  const { StarDeviceDiscoveryManagerFactory, InterfaceType } = Star;
  const types = Platform.OS === 'ios'
    ? [InterfaceType.Bluetooth, InterfaceType.Lan]
    : [InterfaceType.Bluetooth, InterfaceType.Lan, InterfaceType.Usb];
  const manager = await StarDeviceDiscoveryManagerFactory.create(types);
  const found = [];
  manager.discoveryTime = seconds * 1000;
  return new Promise((resolve, reject) => {
    manager.onPrinterFound = (printer) => {
      found.push({ address: `${printer.connectionSettings.interfaceType}|${printer.connectionSettings.identifier}`, name: printer.information?.model || printer.connectionSettings.identifier });
    };
    manager.onDiscoveryFinished = () => resolve(found);
    manager.startDiscovery().catch(reject);
  });
}

async function sendStarImage(address, imageUri, width) {
  const { StarConnectionSettings, StarPrinter, StarXpandCommand } = Star;
  const [interfaceType, identifier] = address.split('|');
  const settings = new StarConnectionSettings();
  settings.interfaceType = interfaceType;
  settings.identifier = identifier;
  const printer = new StarPrinter(settings);
  const builder = new StarXpandCommand.StarXpandCommandBuilder();
  builder.addDocument(new StarXpandCommand.DocumentBuilder().addPrinter(
    new StarXpandCommand.PrinterBuilder()
      .actionPrintImage(new StarXpandCommand.Printer.ImageParameter(imageUri, width))
      .actionCut(StarXpandCommand.Printer.CutType.Partial)
  ));
  const commands = await builder.getCommands();
  try {
    await printer.open();
    await printer.print(commands);
  } finally {
    await printer.close().catch(() => {});
    await printer.dispose().catch(() => {});
  }
}

// ---- Receipt (80 mm) ---------------------------------------------------------
/** Print a sale receipt on this device's printer. */
export async function printReceipt(sale, receiptHtml, cashGiven = null) {
  const cfg = printerConfig();
  if (cfg.type === 'escpos' && cfg.address) {
    const png = await captureReceipt(sale, cashGiven);
    return sendEscPos(cfg.address, pngToEscPos(png));
  }
  if (cfg.type === 'star' && cfg.address) {
    const png = await captureReceipt(sale, cashGiven);
    const uri = writeBase64(`receipt_${Date.now()}.png`, png);
    return sendStarImage(cfg.address, uri, 576);
  }
  return printHtml(receiptHtml, '80mm');
}

/** Print any HTML document with this device's printer when it can (A4/A5/labels -> system print). */
export async function printDocument(html, paper) {
  return printHtml(html, paper);
}

export async function testPrinter() {
  return printReceipt({
    invoice_number: 'TEST', created_at: new Date().toISOString(), items: [{ product_name: 'Test الميسر', quantity: 1, unit_price: 100, subtotal: 100 }],
    total_amount: 100, final_amount: 100, paid_amount: 100
  }, '<html><body><h3>El Moyaser · الميسر</h3><p>Test OK</p></body></html>');
}
