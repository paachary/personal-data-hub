"use strict";

const RULES = {
  "2024-25": require("./fy2024-25.json"),
  "2025-26": require("./fy2025-26.json"),
  "2026-27": require("./fy2026-27.json"),
};

class RulesIncomplete extends Error {
  constructor(fy, paths) {
    super(`Tax rules for FY ${fy} have unset values at: ${paths.join(", ")}`);
    this.name = "RulesIncomplete";
    this.fy = fy;
    this.paths = paths;
  }
}

class UnknownFinancialYear extends Error {
  constructor(fy) {
    super(`Unknown financial year: ${fy}`);
    this.name = "UnknownFinancialYear";
    this.fy = fy;
  }
}

// Only `{ value, verify }` wrappers are checked. Structural nulls (open-ended slab `to`, "no cap") are not values.
function findUnsetValues(node, path, out) {
  if (Array.isArray(node)) {
    node.forEach((item, i) => findUnsetValues(item, `${path}[${i}]`, out));
  } else if (node && typeof node === "object") {
    if (Object.prototype.hasOwnProperty.call(node, "value") && node.value === null) {
      out.push(path);
    }
    for (const key of Object.keys(node)) {
      findUnsetValues(node[key], path ? `${path}.${key}` : key, out);
    }
  }
  return out;
}

function validateRules(fy, rules) {
  const unset = findUnsetValues(rules, "", []);
  if (unset.length > 0) {
    throw new RulesIncomplete(fy, unset);
  }
  return rules;
}

// Overrides edited by an admin. Shape: { new: { all: bands }, old: { under60, senior60to79, superSenior80plus } }.
// Bands are { from, to, rate } with rate as a decimal (0.05 = 5%) and to = null for the open-ended last band.
// Each regime may also set standardDeduction (number) and rebate87A ({ incomeLimit, maxAmount }).
// Rows saved before these were editable omit them, so the bundled values apply.
const SLAB_BANDS_BY_REGIME = {
  new: ["all"],
  old: ["under60", "senior60to79", "superSenior80plus"],
};

const slabOverrides = new Map();

class SlabOverrideInvalid extends Error {
  constructor(message) {
    super(message);
    this.name = "SlabOverrideInvalid";
  }
}

// Blank form fields are rejected here rather than read as 0.
function normalizeAmount(value, label) {
  const isBlank = value === null || value === undefined || String(value).trim() === "";
  const amount = isBlank ? NaN : Number(value);
  if (!Number.isFinite(amount) || amount < 0) {
    throw new SlabOverrideInvalid(`${label}: must be a number of 0 or more.`);
  }
  return amount;
}

function normalizeSlabOverride(regimes) {
  if (!regimes || typeof regimes !== "object") {
    throw new SlabOverrideInvalid("Slab data is missing.");
  }
  const result = {};
  for (const [regime, bandNames] of Object.entries(SLAB_BANDS_BY_REGIME)) {
    result[regime] = {};
    for (const bandName of bandNames) {
      const label = `${regime} regime, ${bandName}`;
      const bands = regimes[regime]?.[bandName];
      if (!Array.isArray(bands) || bands.length === 0) {
        throw new SlabOverrideInvalid(`${label}: at least one slab is required.`);
      }
      result[regime][bandName] = bands.map((band, i) => {
        const position = `${label}, slab ${i + 1}`;
        const from = Number(band?.from);
        const isLast = i === bands.length - 1;
        const to = band?.to === null ? null : Number(band?.to);
        const rate = Number(band?.rate);
        if (!Number.isFinite(from) || from < 0) {
          throw new SlabOverrideInvalid(`${position}: start must be a number of 0 or more.`);
        }
        if (i === 0 && from !== 0) {
          throw new SlabOverrideInvalid(`${label}: the first slab must start at 0.`);
        }
        if (i > 0 && from !== Number(bands[i - 1].to)) {
          throw new SlabOverrideInvalid(`${position}: must start where the previous slab ends.`);
        }
        if (isLast) {
          if (to !== null) {
            throw new SlabOverrideInvalid(`${label}: the last slab must have no upper limit.`);
          }
        } else if (!Number.isFinite(to) || to <= from) {
          throw new SlabOverrideInvalid(`${position}: upper limit must be above its start.`);
        }
        if (!Number.isFinite(rate) || rate < 0 || rate > 1) {
          throw new SlabOverrideInvalid(`${position}: rate must be between 0% and 100%.`);
        }
        return { from, to, rate };
      });
    }
    const amounts = regimes[regime];
    if (amounts.standardDeduction !== undefined) {
      result[regime].standardDeduction = normalizeAmount(
        amounts.standardDeduction,
        `${regime} regime, standard deduction`
      );
    }
    if (amounts.rebate87A !== undefined) {
      const rebate = amounts.rebate87A ?? {};
      result[regime].rebate87A = {
        incomeLimit: normalizeAmount(rebate.incomeLimit, `${regime} regime, 87A income limit`),
        maxAmount: normalizeAmount(rebate.maxAmount, `${regime} regime, 87A maximum rebate`),
      };
    }
  }
  return result;
}

function toBundledBand({ from, to, rate }) {
  return { from, to, verify: false, rate: { value: rate, verify: false } };
}

function applySlabOverride(rules, fy) {
  const override = slabOverrides.get(fy);
  if (!override) return rules;
  for (const [regime, data] of Object.entries(override)) {
    const target = rules.regimes[regime];
    target.slabs = Object.fromEntries(
      SLAB_BANDS_BY_REGIME[regime].map((bandName) => [bandName, data[bandName].map(toBundledBand)])
    );
    if (data.standardDeduction !== undefined) {
      target.standardDeduction = { value: data.standardDeduction, verify: false };
    }
    if (data.rebate87A) {
      target.rebate87A.incomeLimit = { value: data.rebate87A.incomeLimit, verify: false };
      target.rebate87A.maxAmount = { value: data.rebate87A.maxAmount, verify: false };
    }
  }
  return rules;
}

function getRules(fy) {
  const key = String(fy).trim();
  if (!Object.prototype.hasOwnProperty.call(RULES, key)) {
    throw new UnknownFinancialYear(fy);
  }
  return validateRules(key, applySlabOverride(structuredClone(RULES[key]), key));
}

// Slabs and amounts as shipped in the bundled JSON, in the same shape as an override.
function getBundledSlabs(fy) {
  const key = String(fy).trim();
  if (!Object.prototype.hasOwnProperty.call(RULES, key)) {
    throw new UnknownFinancialYear(fy);
  }
  const regimes = RULES[key].regimes;
  return Object.fromEntries(
    Object.entries(SLAB_BANDS_BY_REGIME).map(([regime, bandNames]) => [
      regime,
      {
        ...Object.fromEntries(
          bandNames.map((bandName) => [
            bandName,
            regimes[regime].slabs[bandName].map(({ from, to, rate }) => ({ from, to, rate: rate.value })),
          ])
        ),
        standardDeduction: regimes[regime].standardDeduction.value,
        rebate87A: {
          incomeLimit: regimes[regime].rebate87A.incomeLimit.value,
          maxAmount: regimes[regime].rebate87A.maxAmount.value,
        },
      },
    ])
  );
}

// Returns the stored override. Amounts missing from an older row are filled from the bundled values.
function getSlabOverride(fy) {
  const key = String(fy).trim();
  const override = slabOverrides.get(key);
  if (!override) return null;
  const merged = structuredClone(override);
  const bundled = getBundledSlabs(key);
  for (const regime of Object.keys(SLAB_BANDS_BY_REGIME)) {
    merged[regime].standardDeduction ??= bundled[regime].standardDeduction;
    merged[regime].rebate87A ??= bundled[regime].rebate87A;
  }
  return merged;
}

// Replaces every override. Called with the rows stored in the finance DB.
function replaceSlabOverrides(entries) {
  slabOverrides.clear();
  for (const { fy, regimes } of entries) {
    if (!Object.prototype.hasOwnProperty.call(RULES, fy)) continue;
    slabOverrides.set(fy, normalizeSlabOverride(regimes));
  }
}

function setSlabOverride(fy, regimes) {
  if (!Object.prototype.hasOwnProperty.call(RULES, fy)) {
    throw new UnknownFinancialYear(fy);
  }
  slabOverrides.set(fy, normalizeSlabOverride(regimes));
}

function clearSlabOverride(fy) {
  slabOverrides.delete(fy);
}

function listFys() {
  return Object.keys(RULES).sort();
}

module.exports = {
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
};
