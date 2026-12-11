"use strict";

const { normalizeSlabOverride } = require("./rules");

function listSlabOverrides(db) {
  const rows = db.prepare(`SELECT fy, slabs_json FROM tax_slab_override`).all();
  const entries = [];
  for (const row of rows) {
    try {
      entries.push({ fy: row.fy, regimes: normalizeSlabOverride(JSON.parse(row.slabs_json)) });
    } catch (err) {
      console.warn(`[tax] Ignoring invalid slab override for FY ${row.fy}: ${err.message}`);
    }
  }
  return entries;
}

function saveSlabOverride(db, fy, regimes, userId) {
  db.prepare(
    `INSERT INTO tax_slab_override (fy, slabs_json, updated_by, updated_at)
     VALUES (?, ?, ?, datetime('now'))
     ON CONFLICT(fy) DO UPDATE SET
       slabs_json = excluded.slabs_json,
       updated_by = excluded.updated_by,
       updated_at = excluded.updated_at`
  ).run(fy, JSON.stringify(regimes), userId);
}

function deleteSlabOverride(db, fy) {
  db.prepare(`DELETE FROM tax_slab_override WHERE fy = ?`).run(fy);
}

module.exports = { listSlabOverrides, saveSlabOverride, deleteSlabOverride };
