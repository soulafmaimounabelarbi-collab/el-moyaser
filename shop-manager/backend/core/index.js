// GENERATED from packages/core/src by scripts/copy-to-desktop.js. Edit the original, not this copy.
'use strict';
// El Moyaser shared core. See docs/ARCHITECTURE.md.
const tables = require('./tables');
const syncSchema = require('./syncSchema');
const syncEngine = require('./syncEngine');
const syncClient = require('./syncClient');
const numbering = require('./numbering');
const permissions = require('./permissions');
const words = require('./words');
const calc = require('./calc');

module.exports = {
  ...tables,
  ...syncSchema,
  ...syncEngine,
  ...syncClient,
  ...numbering,
  ...permissions,
  ...words,
  ...calc,
  CORE_VERSION: '1.0.0'
};
