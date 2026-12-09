"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const rulesDir = path.join(__dirname, "..", "rules");
const {
  getRules,
  getBundledSlabs,
  getSlabOverride,
  listFys,
  normalizeSlabOverride,
  replaceSlabOverrides,
  setSlabOverride,
  clearSlabOverride,
  validateRules,
  RulesIncomplete,
  SlabOverrideInvalid,
  UnknownFinancialYear,
} = require(rulesDir);

const FILES = ["fy2024-25.json", "fy2025-26.json", "fy2026-27.json"];

function slabSets(rules) {
  const sets = [];
  for (const [regime, data] of Object.entries(rules.regimes)) {
    for (const [band, slabs] of Object.entries(data.slabs)) {
      sets.push({ name: `${regime}.${band}`, slabs });
    }
  }
  return sets;
}

test("each rules file loads through its FY", () => {
  for (const file of FILES) {
    const raw = require(path.join(rulesDir, file));
    const rules = getRules(raw.fy);
    assert.equal(rules.fy, raw.fy);
  }
});

test("listFys returns all FYs in ascending order", () => {
  assert.deepEqual(listFys(), ["2024-25", "2025-26", "2026-27"]);
});

test("slab bands are contiguous, ascending and open-ended", () => {
  for (const fy of listFys()) {
    for (const { name, slabs } of slabSets(getRules(fy))) {
      assert.equal(slabs[0].from, 0, `${fy} ${name} must start at 0`);
      for (let i = 0; i < slabs.length; i++) {
        const band = slabs[i];
        const last = i === slabs.length - 1;
        if (last) {
          assert.equal(band.to, null, `${fy} ${name} last band must be open-ended`);
        } else {
          assert.ok(band.from < band.to, `${fy} ${name} band ${i} must be ascending`);
          assert.equal(band.to, slabs[i + 1].from, `${fy} ${name} band ${i} must be contiguous`);
        }
      }
    }
  }
});

test("surcharge thresholds are ascending", () => {
  for (const fy of listFys()) {
    const bands = getRules(fy).surcharge.bands;
    for (let i = 1; i < bands.length; i++) {
      assert.ok(bands[i].above > bands[i - 1].above, `${fy} surcharge band ${i} must ascend`);
    }
  }
});

test("FY2026-27 is flagged unverified", () => {
  assert.equal(getRules("2026-27").unverified, true);
});

test("getRules returns a copy that cannot change the stored rules", () => {
  const first = getRules("2025-26");
  first.cess.value = 999;
  assert.equal(getRules("2025-26").cess.value, 0.04);
});

test("unknown FY throws UnknownFinancialYear", () => {
  assert.throws(() => getRules("2030-31"), UnknownFinancialYear);
  assert.throws(() => getRules("__proto__"), UnknownFinancialYear);
});

test("a slab override replaces the bundled bands only for its FY, and clearing restores them", () => {
  const bundled = getRules("2025-26").regimes.new.slabs.all;
  const edited = getBundledSlabs("2025-26");
  edited.new.all[1].rate = 0.06;
  setSlabOverride("2025-26", edited);
  try {
    const applied = getRules("2025-26").regimes.new.slabs.all;
    assert.equal(applied[1].rate.value, 0.06);
    assert.equal(applied[1].verify, false);
    assert.equal(
      getRules("2024-25").regimes.new.slabs.all[1].rate.value,
      getBundledSlabs("2024-25").new.all[1].rate
    );
  } finally {
    clearSlabOverride("2025-26");
  }
  assert.deepEqual(getRules("2025-26").regimes.new.slabs.all, bundled);
});

test("replaceSlabOverrides loads stored rows and ignores unknown FYs", () => {
  const regimes = getBundledSlabs("2025-26");
  replaceSlabOverrides([{ fy: "2099-00", regimes }, { fy: "2025-26", regimes }]);
  try {
    assert.equal(getRules("2025-26").regimes.old.slabs.under60[0].to, 250000);
  } finally {
    replaceSlabOverrides([]);
  }
});

test("normalizeSlabOverride rejects schedules with gaps, bad ends or bad rates", () => {
  const valid = getBundledSlabs("2025-26");
  assert.doesNotThrow(() => normalizeSlabOverride(valid));

  const gap = getBundledSlabs("2025-26");
  gap.new.all[1].from = 450000;
  assert.throws(() => normalizeSlabOverride(gap), SlabOverrideInvalid);

  const closedLast = getBundledSlabs("2025-26");
  closedLast.old.under60.at(-1).to = 2000000;
  assert.throws(() => normalizeSlabOverride(closedLast), SlabOverrideInvalid);

  const badRate = getBundledSlabs("2025-26");
  badRate.new.all[2].rate = 1.5;
  assert.throws(() => normalizeSlabOverride(badRate), SlabOverrideInvalid);

  const missingBand = getBundledSlabs("2025-26");
  delete missingBand.old.senior60to79;
  assert.throws(() => normalizeSlabOverride(missingBand), SlabOverrideInvalid);
});

test("normalizeSlabOverride accepts numeric strings from the form", () => {
  const regimes = getBundledSlabs("2025-26");
  for (const regime of Object.values(regimes)) {
    for (const bands of Object.values(regime).filter(Array.isArray)) {
      for (const band of bands) {
        band.from = String(band.from);
        band.to = band.to === null ? null : String(band.to);
        band.rate = String(band.rate);
      }
    }
    regime.standardDeduction = String(regime.standardDeduction);
    regime.rebate87A.incomeLimit = String(regime.rebate87A.incomeLimit);
    regime.rebate87A.maxAmount = String(regime.rebate87A.maxAmount);
  }
  const normalized = normalizeSlabOverride(regimes);
  assert.equal(normalized.new.all[1].from, 400000);
  assert.equal(normalized.new.all.at(-1).to, null);
  assert.equal(normalized.new.standardDeduction, 75000);
  assert.equal(normalized.old.rebate87A.maxAmount, 12500);
});

test("a standard deduction and 87A override applies to its FY only, and clearing restores them", () => {
  const bundled = getRules("2025-26");
  const edited = getBundledSlabs("2025-26");
  edited.new.standardDeduction = 80000;
  edited.new.rebate87A = { incomeLimit: 1300000, maxAmount: 70000 };
  setSlabOverride("2025-26", edited);
  try {
    const applied = getRules("2025-26").regimes.new;
    assert.deepEqual(applied.standardDeduction, { value: 80000, verify: false });
    assert.equal(applied.rebate87A.incomeLimit.value, 1300000);
    assert.equal(applied.rebate87A.maxAmount.value, 70000);
    assert.equal(getRules("2024-25").regimes.new.standardDeduction.value, 75000);
  } finally {
    clearSlabOverride("2025-26");
  }
  assert.deepEqual(getRules("2025-26").regimes.new.standardDeduction, bundled.regimes.new.standardDeduction);
});

test("override rows saved before amounts were editable fall back to the bundled amounts", () => {
  const legacy = getBundledSlabs("2025-26");
  delete legacy.new.standardDeduction;
  delete legacy.new.rebate87A;
  delete legacy.old.standardDeduction;
  delete legacy.old.rebate87A;
  replaceSlabOverrides([{ fy: "2025-26", regimes: legacy }]);
  try {
    assert.equal(getRules("2025-26").regimes.new.standardDeduction.value, 75000);
    assert.equal(getSlabOverride("2025-26").old.rebate87A.incomeLimit, 500000);
  } finally {
    replaceSlabOverrides([]);
  }
});

test("normalizeSlabOverride rejects blank or negative amounts", () => {
  const blank = getBundledSlabs("2025-26");
  blank.new.standardDeduction = "";
  assert.throws(() => normalizeSlabOverride(blank), SlabOverrideInvalid);

  const negative = getBundledSlabs("2025-26");
  negative.old.rebate87A.maxAmount = -1;
  assert.throws(() => normalizeSlabOverride(negative), SlabOverrideInvalid);
});

test("a null wrapped value makes validation throw RulesIncomplete", () => {
  const broken = { cess: { value: null, verify: true }, regimes: {} };
  assert.throws(() => validateRules("test", broken), (err) => {
    assert.ok(err instanceof RulesIncomplete);
    assert.deepEqual(err.paths, ["cess"]);
    return true;
  });
});

test("structural nulls do not trigger RulesIncomplete", () => {
  const ok = { slabs: [{ from: 0, to: null, rate: { value: 0.3, verify: false } }], cap: { old: null } };
  assert.doesNotThrow(() => validateRules("test", ok));
});
