// No Electron on the phone: desktop code checks `if (app)` before using it.
module.exports = { app: null, shell: { openExternal: () => {}, openPath: () => {} }, dialog: null };
