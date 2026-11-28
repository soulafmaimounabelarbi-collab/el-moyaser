// electron-builder afterPack hook: stamps the El Moyaser icon and name into the packed .exe.
//
// "signAndEditExecutable" is off in package.json because electron-builder's winCodeSign bundle fails
// to extract on this machine (it contains symlinks that need admin rights). That also skips setting
// the .exe icon, so the file and its desktop shortcut would keep Electron's default icon.
// This hook does that one step with rcedit, which every (even partial) winCodeSign extraction contains.
// If rcedit can't be found the build still succeeds; only the .exe icon stays default.
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');

function findRcedit() {
  const candidates = [];
  // 1) rcedit npm package, if it is ever added to devDependencies
  try { candidates.push(path.join(path.dirname(require.resolve('rcedit/package.json')), 'bin', 'rcedit-x64.exe')); } catch (_) {}
  // 2) electron-builder's cache (any extracted winCodeSign version)
  const cacheRoot = process.env.ELECTRON_BUILDER_CACHE
    || path.join(process.env.LOCALAPPDATA || '', 'electron-builder', 'Cache');
  const wcs = path.join(cacheRoot, 'winCodeSign');
  if (fs.existsSync(wcs)) {
    for (const d of fs.readdirSync(wcs)) candidates.push(path.join(wcs, d, 'rcedit-x64.exe'));
  }
  return candidates.find(p => { try { return fs.statSync(p).isFile(); } catch (_) { return false; } }) || null;
}

async function setExeIcon({ exePath, iconPath, productName, version, rcedit = findRcedit() }) {
  if (!rcedit) {
    console.warn('  • after-pack: rcedit not found, the .exe keeps the default icon');
    return false;
  }
  execFileSync(rcedit, [
    exePath,
    '--set-icon', iconPath,
    '--set-version-string', 'FileDescription', productName,
    '--set-version-string', 'ProductName', productName,
    '--set-version-string', 'InternalName', productName,
    '--set-file-version', version,
    '--set-product-version', version
  ], { stdio: 'inherit' });
  console.log(`  • after-pack: icon set on ${path.basename(exePath)}`);
  return true;
}

module.exports = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return;
  const info = context.packager.appInfo;
  await setExeIcon({
    exePath: path.join(context.appOutDir, `${info.productFilename}.exe`),
    iconPath: path.join(context.packager.projectDir, 'src', 'assets', 'icons', 'icon.ico'),
    productName: 'El Moyaser',
    version: info.version
  });
};

module.exports.setExeIcon = setExeIcon;
module.exports.findRcedit = findRcedit;
