// Desktop controllers sometimes touch the file system (logos, backups, report files).
// On the phone those paths are replaced by phone screens; anything left fails clearly.
const unavailable = (name) => () => { throw new Error(`fs.${name} is not available on the phone`); };
module.exports = {
  existsSync: () => false,
  readFileSync: unavailable('readFileSync'),
  writeFileSync: unavailable('writeFileSync'),
  mkdirSync: () => {},
  readdirSync: () => [],
  statSync: unavailable('statSync'),
  unlinkSync: () => {},
  copyFileSync: unavailable('copyFileSync')
};
