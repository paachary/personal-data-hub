"use strict";

const crypto = require("crypto");
const { computeTax } = require("./engine");
const { buildSchedule } = require("./schedule");
const { fdInterestForFy } = require("./fdInterest");
const { fyBounds, isDateInFy, shiftFy } = require("./dates");

const DEDUCTION_COLUMNS = ["ded_80c", "ded_80d", "ded_80ccd1b", "ded_hra", "ded_24b", "ded_other"];
const AMOUNT_COLUMNS = ["salary", "house_property", "business_income", "tds_tcs", ...DEDUCTION_COLUMNS];
const FLAG_COLUMNS = ["has_business_income", "presumptive_44ad", "use_dividend_forecast", "reminders_enabled"];
const AGE_BANDS = ["below60", "senior", "superSenior"];
const REGIME_CHOICES = ["old", "new", "compare"];

const PROFILE_COLUMNS = [
  "age_band", "regime_choice", "has_business_income", "presumptive_44ad", "salary",
  "house_property", "business_income", ...DEDUCTION_COLUMNS, "use_dividend_forecast",
  "tds_tcs", "filing_months_delay", "notes", "reminders_enabled",
];

const DEFAULT_PROFILE = {
  age_band: "below60",
  regime_choice: "compare",
  has_business_income: 0,
  presumptive_44ad: 0,
  salary: 0,
  house_property: 0,
  business_income: 0,
  ded_80c: 0,
  ded_80d: 0,
  ded_80ccd1b: 0,
  ded_hra: 0,
  ded_24b: 0,
  ded_other: 0,
  use_dividend_forecast: 0,
  tds_tcs: 0,
  filing_months_delay: 1,
  reminders_enabled: 0,
};


const INCOME_SOURCE = {
  table: "tax_income_source",
  columns: ["kind", "label", "amount", "investment_id", "is_override", "meta_json"],
};
const DIVIDEND_HISTORY = {
  table: "tax_dividend_history",
  columns: ["source_label", "amount"],
};
const CAPITAL_GAIN = {
  table: "tax_capital_gain",
  columns: [
    "asset_class", "category", "description", "sale_date", "purchase_date",
    "sale_value", "cost", "gain", "source", "fingerprint", "needs_review",
  ],
};
const PAYMENT = {
  table: "tax_payment",
  columns: ["paid_on", "amount", "kind", "reference"],
};

const SOURCE_TO_ENGINE_FIELD = {
  interest_savings: "interestSavings",
  interest_deposit: "interestDeposits",
  interest_other: "interestOther",
  dividend: "dividends",
};

function toColumnValue(value) {
  if (typeof value === "boolean") return value ? 1 : 0;
  if (value !== null && typeof value === "object") return JSON.stringify(value);
  return value === undefined ? null : value;
}

function pickColumns(data, columns) {
  const out = {};
  for (const column of columns) {
    if (data[column] !== undefined) out[column] = toColumnValue(data[column]);
  }
  return out;
}

function crud(spec) {
  return {
    add(db, userId, fy, data) {
      const values = pickColumns(data, spec.columns);
      const columns = ["user_id", "fy", ...Object.keys(values)];
      const placeholders = columns.map(() => "?").join(", ");
      const info = db
        .prepare(`INSERT INTO ${spec.table} (${columns.join(", ")}) VALUES (${placeholders})`)
        .run(userId, fy, ...Object.values(values));
      return info.lastInsertRowid;
    },
    update(db, userId, id, data) {
      const values = pickColumns(data, spec.columns);
      const keys = Object.keys(values);
      if (keys.length === 0) return 0;
      const sets = [...keys.map((k) => `${k} = ?`), "updated_at = datetime('now')"].join(", ");
      return db
        .prepare(`UPDATE ${spec.table} SET ${sets} WHERE id = ? AND user_id = ?`)
        .run(...Object.values(values), id, userId).changes;
    },
    remove(db, userId, id) {
      return db.prepare(`DELETE FROM ${spec.table} WHERE id = ? AND user_id = ?`).run(id, userId).changes;
    },
    list(db, userId, fy) {
      return db
        .prepare(`SELECT * FROM ${spec.table} WHERE user_id = ? AND fy = ? ORDER BY id`)
        .all(userId, fy);
    },
  };
}

const incomeSources = crud(INCOME_SOURCE);
const dividendHistory = crud(DIVIDEND_HISTORY);
const payments = crud(PAYMENT);

const capitalGainsCrud = crud(CAPITAL_GAIN);

function gainFromInput(data) {
  if (data.gain !== undefined && data.gain !== null) return data.gain;
  if (data.sale_value == null || data.cost == null) {
    throw new TypeError("capital gain needs either gain or both sale_value and cost");
  }
  return data.sale_value - data.cost;
}

function fingerprintOf(row) {
  const parts = [
    row.asset_class, row.category, row.description, row.sale_date, row.purchase_date,
    row.sale_value, row.cost, row.gain, row.source,
  ];
  return crypto.createHash("sha256").update(parts.map((p) => p ?? "").join("|")).digest("hex");
}

const capitalGains = {
  /** Returns { inserted, id }. A duplicate fingerprint for the same user is skipped. */
  add(db, userId, fy, data) {
    if (!isDateInFy(data.sale_date, fy)) {
      throw new RangeError(`sale_date ${data.sale_date} is outside FY ${fy}`);
    }
    const row = { source: "manual", needs_review: false, ...data, gain: gainFromInput(data) };
    row.fingerprint = data.fingerprint || fingerprintOf({ ...row, gain: row.gain });
    const values = pickColumns(row, CAPITAL_GAIN.columns);
    const columns = ["user_id", "fy", ...Object.keys(values)];
    const info = db
      .prepare(
        `INSERT INTO tax_capital_gain (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})
         ON CONFLICT(user_id, fingerprint) DO NOTHING`,
      )
      .run(userId, fy, ...Object.values(values));
    return { inserted: info.changes === 1, id: info.lastInsertRowid };
  },
  /** Returns the number of changed rows. Recomputes gain and fingerprint from the merged row. */
  update(db, userId, id, data) {
    const current = db.prepare("SELECT * FROM tax_capital_gain WHERE id = ? AND user_id = ?").get(id, userId);
    if (!current) return 0;
    const merged = { ...current, ...data };
    if (!isDateInFy(merged.sale_date, current.fy)) {
      throw new RangeError(`sale_date ${merged.sale_date} is outside FY ${current.fy}`);
    }
    const gain = merged.sale_value != null && merged.cost != null
      ? merged.sale_value - merged.cost
      : gainFromInput(merged);
    const fingerprint = fingerprintOf({ ...merged, gain });
    return capitalGainsCrud.update(db, userId, id, { ...data, gain, fingerprint });
  },
  remove: capitalGainsCrud.remove,
  list: capitalGainsCrud.list,
  /** Deletes every CAMS-imported row for this user and FY. Manual entries are kept. Returns the count. */
  removeImported(db, userId, fy) {
    return db
      .prepare("DELETE FROM tax_capital_gain WHERE user_id = ? AND fy = ? AND source = 'cams'")
      .run(userId, fy).changes;
  },
};

// Distinct financial years that have any tax row for this user, newest first.
function listFinancialYears(db, userId) {
  return db
    .prepare(
      `SELECT fy FROM (
         SELECT fy FROM tax_profile WHERE user_id = ?
         UNION SELECT fy FROM tax_income_source WHERE user_id = ?
         UNION SELECT fy FROM tax_dividend_history WHERE user_id = ?
         UNION SELECT fy FROM tax_capital_gain WHERE user_id = ?
         UNION SELECT fy FROM tax_payment WHERE user_id = ?
       ) ORDER BY fy DESC`
    )
    .all(userId, userId, userId, userId, userId)
    .map((row) => row.fy);
}

function getTaxProfile(db, userId, fy) {
  return db.prepare("SELECT * FROM tax_profile WHERE user_id = ? AND fy = ?").get(userId, fy) || null;
}

function validateProfile(data) {
  for (const column of AMOUNT_COLUMNS) {
    if (data[column] === undefined) continue;
    const value = Number(data[column]);
    if (data[column] === null || data[column] === "" || !Number.isFinite(value) || value < 0) {
      throw new TypeError(`${column} must be a non-negative number`);
    }
  }
  if (data.age_band !== undefined && !AGE_BANDS.includes(data.age_band)) {
    throw new TypeError("age_band is not a supported value");
  }
  if (data.regime_choice !== undefined && !REGIME_CHOICES.includes(data.regime_choice)) {
    throw new TypeError("regime_choice must be old, new or compare");
  }
  for (const column of FLAG_COLUMNS) {
    if (data[column] !== undefined && ![0, 1, true, false].includes(data[column])) {
      throw new TypeError(`${column} must be a boolean`);
    }
  }
  if (data.filing_months_delay !== undefined) {
    const months = Number(data.filing_months_delay);
    if (!Number.isInteger(months) || months < 0 || months > 12) {
      throw new TypeError("filing_months_delay must be a whole number from 0 to 12");
    }
  }
}

function saveTaxProfile(db, userId, fy, data) {
  validateProfile(data);
  const values = pickColumns(data, PROFILE_COLUMNS);

  const keys = Object.keys(values);
  const columns = ["user_id", "fy", ...keys];
  const updates = [...keys.map((k) => `${k} = excluded.${k}`), "updated_at = datetime('now')"].join(", ");
  db.prepare(
    `INSERT INTO tax_profile (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})
     ON CONFLICT(user_id, fy) DO UPDATE SET ${updates}`,
  ).run(userId, fy, ...Object.values(values));
  return getTaxProfile(db, userId, fy);
}

function setInvestmentInterest(db, userId, investmentId, { rate = null, compounding = null } = {}) {
  if (rate !== null && (!Number.isFinite(rate) || rate < 0)) {
    throw new TypeError("rate must be a non-negative number or null");
  }
  if (compounding !== null && compounding !== "cumulative" && compounding !== "payout") {
    throw new TypeError("compounding must be 'cumulative' or 'payout'");
  }
  return db
    .prepare(
      `UPDATE investments SET interest_rate = ?, compounding = ?, updated_at = datetime('now')
       WHERE id = ? AND user_id = ?`,
    )
    .run(rate, compounding, investmentId, userId).changes;
}

function toEngineGain(row) {
  return { category: row.category, transferDate: row.sale_date, gain: row.gain };
}

/**
 * Dividend forecast: the average of the dividend totals recorded for the two FYs before `fy`.
 * Both years count in the average, so a missing year contributes 0.
 */
function forecastDividends(db, userId, fy) {
  const basis = [shiftFy(fy, -1), shiftFy(fy, -2)].map((priorFy) => {
    const row = db
      .prepare("SELECT COALESCE(SUM(amount), 0) AS total FROM tax_dividend_history WHERE user_id = ? AND fy = ?")
      .get(userId, priorFy);
    return { fy: priorFy, amount: row.total };
  });
  const amount = Math.round(((basis[0].amount + basis[1].amount) / 2) * 100) / 100;
  return { amount, basis };
}

/**
 * Assembles the engine input for one user and FY, runs computeTax and buildSchedule,
 * and returns one overview object. Every query is filtered by userId.
 *
 * Income mapping: manual sources add to their engine field. A source with is_override=1
 * and an investment_id replaces the automatic FD interest for that investment.
 * Automatic FD interest comes from FDs (instrument code FD) with interest_rate set;
 * FDs without a rate are listed in fdMissingRate.
 * Kind "other" is not used by the engine and is reported in notes.
 */
function getOverview(db, userId, fy, draftProfile = null) {
  const { start, end } = fyBounds(fy);
  const storedProfile = getTaxProfile(db, userId, fy);
  const savedProfile = draftProfile ? { ...(storedProfile || {}), ...draftProfile } : storedProfile;
  const profile = savedProfile || DEFAULT_PROFILE;
  const sources = incomeSources.list(db, userId, fy);
  const paymentRows = payments.list(db, userId, fy);
  const gainRows = capitalGains.list(db, userId, fy);
  const notes = [];

  const overrides = new Map();
  const totals = {
    interestSavings: 0,
    interestDeposits: 0,
    interestOther: 0,
    dividends: 0,
    houseProperty: Number(profile.house_property) || 0,
  };
  for (const source of sources) {
    if (source.is_override && source.investment_id != null) {
      overrides.set(source.investment_id, source);
      continue;
    }
    if (source.kind === "rental") {
      totals.houseProperty += source.amount;
    } else if (SOURCE_TO_ENGINE_FIELD[source.kind]) {
      totals[SOURCE_TO_ENGINE_FIELD[source.kind]] += source.amount;
    } else {
      notes.push(`Income kind "${source.kind}" (${source.label || "unlabelled"}) is not used in the tax computation.`);
    }
  }

  const fds = db
    .prepare(
      `SELECT i.id, i.investment_name AS name, i.amount, i.investment_date, i.maturity_date,
              i.interest_rate, i.compounding
       FROM investments i
       JOIN instrument_types t ON t.id = i.instrument_type_id
       WHERE i.user_id = ? AND t.code = 'FD'
         AND i.investment_date <= ? AND (i.maturity_date IS NULL OR i.maturity_date >= ?)
       ORDER BY i.id`,
    )
    .all(userId, end, start);

  const fdInterest = [];
  const fdMissingRate = [];
  const fdNames = new Map(fds.map((fd) => [fd.id, fd.name]));
  for (const fd of fds) {
    if (overrides.has(fd.id)) continue;
    if (fd.interest_rate == null) {
      fdMissingRate.push({ investmentId: fd.id, name: fd.name });
      continue;
    }
    const result = fdInterestForFy({
      fy,
      principal: fd.amount,
      ratePct: fd.interest_rate,
      startDate: fd.investment_date,
      maturityDate: fd.maturity_date,
      type: fd.compounding || "cumulative",
    });
    totals.interestDeposits += result.interest;
    fdInterest.push({ investmentId: fd.id, name: fd.name, interest: result.interest, source: "auto" });
  }

  // Applies every override, including those whose investment is not in this FY's FD list.
  for (const source of overrides.values()) {
    const field = SOURCE_TO_ENGINE_FIELD[source.kind];
    const name = fdNames.get(source.investment_id) || source.label;
    if (field) {
      totals[field] += source.amount;
    } else {
      notes.push(`Override for "${name || source.investment_id}" uses kind "${source.kind}", which is not used in the tax computation.`);
    }
    fdInterest.push({ investmentId: source.investment_id, name, interest: source.amount, source: "override" });
  }

  let dividendForecast = null;
  if (Boolean(profile.use_dividend_forecast) && totals.dividends === 0) {
    dividendForecast = forecastDividends(db, userId, fy);
    totals.dividends = dividendForecast.amount;
    if (dividendForecast.amount > 0) {
      notes.push(
        `Dividend income is forecast as the average of ${dividendForecast.basis.map((b) => b.fy).join(" and ")} (${dividendForecast.amount}). No dividend income is recorded for ${fy}.`,
      );
    }
  }

  const engineInput = {
    fy,
    ageBand: profile.age_band,
    regime: profile.regime_choice === "compare" ? "both" : profile.regime_choice,
    salary: profile.salary,
    houseProperty: totals.houseProperty,
    businessIncome: profile.business_income,
    hasBusinessIncome: Boolean(profile.has_business_income),
    presumptive44AD: Boolean(profile.presumptive_44ad),
    interestSavings: totals.interestSavings,
    interestDeposits: totals.interestDeposits,
    interestOther: totals.interestOther,
    dividends: totals.dividends,
    deductions: {
      c80C: Number(profile.ded_80c) || 0,
      c80D: Number(profile.ded_80d) || 0,
      c80CCD1B: Number(profile.ded_80ccd1b) || 0,
      hra: Number(profile.ded_hra) || 0,
      s24b: Number(profile.ded_24b) || 0,
      other: Number(profile.ded_other) || 0,
    },
    capitalGains: gainRows.map(toEngineGain),
  };
  const tax = computeTax(engineInput);
  const chosen = tax.regimes[tax.recommended];

  const schedule = buildSchedule({
    fy,
    netTax: chosen.totalTax,
    tdsTcs: profile.tds_tcs,
    payments: paymentRows.map((p) => ({ paidOn: p.paid_on, amount: p.amount })),
    ageBand: profile.age_band,
    hasBusinessIncome: Boolean(profile.has_business_income),
    presumptive44AD: Boolean(profile.presumptive_44ad),
    gainsAndDividendsByDate: gainRows
      .filter((g) => g.gain > 0)
      .map((g) => ({ date: g.sale_date, amount: g.gain })),
    filingMonthsDelay: profile.filing_months_delay,
  });

  if (totals.dividends > 0) {
    notes.push("Dividend income has no date, so it is not included in the advance-tax schedule.");
  }

  return {
    fy,
    profileSaved: storedProfile !== null,
    profile,
    incomeTotals: totals,
    dividendForecast,
    fdInterest,
    fdMissingRate,
    payments: paymentRows,
    capitalGains: gainRows,
    tax,
    recommendedRegime: tax.recommended,
    netTax: chosen.totalTax,
    schedule,
    notes: [...tax.notes, ...notes],
  };
}

module.exports = {
  incomeSources,
  dividendHistory,
  capitalGains,
  payments,
  listFinancialYears,
  getTaxProfile,
  saveTaxProfile,
  setInvestmentInterest,
  getOverview,
};
