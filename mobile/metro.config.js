// Metro bundler config.
// The phone runs the desktop's own business logic: the controllers in
// ../shop-manager/backend/controllers and the shared core in ../packages/core
// are bundled as-is. A few desktop-only modules are swapped for phone versions:
//   database/db.js      -> src/db/desktopDbShim.js (expo-sqlite instead of better-sqlite3)
//   services/smsService -> src/shims/smsService.js (native SMS / Messages app)
//   fs, path, electron, crypto, tesseract.js, jsqr -> small shims (src/shims)
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const root = __dirname;
const desktop = path.resolve(root, '../shop-manager');
const core = path.resolve(root, '../packages/core');
const shim = (name) => path.join(root, 'src', 'shims', name);

const config = getDefaultConfig(root);

config.watchFolders = [...(config.watchFolders || []), path.join(desktop, 'backend'), path.join(desktop, 'database'), core];
config.resolver.nodeModulesPaths = [path.join(root, 'node_modules')];

const MODULE_SHIMS = {
  fs: shim('fs.js'),
  path: shim('path.js'),
  electron: shim('electron.js'),
  crypto: shim('crypto.js'),
  'tesseract.js': shim('unavailable.js'),
  jsqr: shim('unavailable.js'),
  archiver: shim('unavailable.js'),
  'whatsapp-web.js': shim('unavailable.js'),
  twilio: shim('unavailable.js')
};

const upstream = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (MODULE_SHIMS[moduleName]) return { type: 'sourceFile', filePath: MODULE_SHIMS[moduleName] };
  const from = context.originModulePath || '';
  if (from.startsWith(desktop)) {
    if (/(^|\/)database\/db(\.js)?$/.test(moduleName)) {
      return { type: 'sourceFile', filePath: path.join(root, 'src', 'db', 'desktopDbShim.js') };
    }
    if (/services\/smsService(\.js)?$/.test(moduleName)) return { type: 'sourceFile', filePath: shim('smsService.js') };
    if (/services\/whatsappService(\.js)?$/.test(moduleName)) return { type: 'sourceFile', filePath: shim('unavailable.js') };
  }
  return upstream ? upstream(context, moduleName, platform) : context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
