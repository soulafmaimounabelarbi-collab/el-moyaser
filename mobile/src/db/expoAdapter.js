// =============================================================================
// better-sqlite3-compatible handle over expo-sqlite's synchronous API.
// The desktop controllers and the shared sync core are written against
// better-sqlite3 (db.prepare(sql).run/get/all, db.transaction(fn), db.pragma,
// db.exec). This adapter gives them the same surface on the phone, so the
// exact same business logic runs on both platforms.
//
// Differences handled here:
//   - named parameters: better-sqlite3 takes { id: 1 } for @id/:id/$id;
//     expo-sqlite wants the key with its prefix ({ '@id': 1 })
//   - run() result: lastInsertRowId -> lastInsertRowid
//   - get() returns undefined (not null) when there is no row
//   - nested transactions use SAVEPOINTs, like better-sqlite3
// =============================================================================

const NAMED = /([@:$])([A-Za-z_][A-Za-z0-9_]*)/g;

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Uint8Array);
}

function clean(v) {
  if (v === undefined) return null;
  if (typeof v === 'bigint') return Number(v);
  return v;
}

/** better-sqlite3 style arguments -> expo-sqlite params */
function bindParams(sql, args) {
  if (!args.length) return [];
  if (args.length === 1 && isPlainObject(args[0])) {
    const src = args[0];
    const out = {};
    const stripped = sql.replace(/'(?:[^']|'')*'/g, "''"); // ignore text inside string literals
    let m;
    NAMED.lastIndex = 0;
    while ((m = NAMED.exec(stripped))) {
      const [token, , name] = m;
      if (name in src) out[token] = clean(src[name]);
    }
    return out;
  }
  const flat = args.length === 1 && Array.isArray(args[0]) ? args[0] : args;
  return flat.map(clean);
}

function wrapDatabase(expoDb) {
  let savepoint = 0;

  const handle = {
    raw: expoDb,
    open: true,

    prepare(sql) {
      return {
        run: (...args) => {
          const r = expoDb.runSync(sql, bindParams(sql, args));
          return { changes: r.changes, lastInsertRowid: r.lastInsertRowId };
        },
        get: (...args) => {
          const row = expoDb.getFirstSync(sql, bindParams(sql, args));
          return row === null ? undefined : row;
        },
        all: (...args) => expoDb.getAllSync(sql, bindParams(sql, args)),
        iterate: (...args) => expoDb.getAllSync(sql, bindParams(sql, args))[Symbol.iterator]()
      };
    },

    exec(sql) {
      expoDb.execSync(sql);
      return handle;
    },

    pragma(source, options = {}) {
      const rows = expoDb.getAllSync(`PRAGMA ${source}`);
      if (options.simple) {
        const first = rows[0];
        return first ? first[Object.keys(first)[0]] : undefined;
      }
      return rows;
    },

    transaction(fn) {
      return (...args) => {
        const nested = expoDb.isInTransactionSync();
        const name = `sp_${++savepoint}`;
        expoDb.execSync(nested ? `SAVEPOINT ${name}` : 'BEGIN');
        try {
          const result = fn(...args);
          expoDb.execSync(nested ? `RELEASE ${name}` : 'COMMIT');
          return result;
        } catch (err) {
          try { expoDb.execSync(nested ? `ROLLBACK TO ${name}; RELEASE ${name}` : 'ROLLBACK'); } catch (_) { /* already rolled back */ }
          throw err;
        }
      };
    },

    close() {
      expoDb.closeSync();
      handle.open = false;
    }
  };
  return handle;
}

// CommonJS so the Node end-to-end test can run the phone database path too
module.exports = { wrapDatabase, _test: { bindParams } };
