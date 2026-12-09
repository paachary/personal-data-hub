"use client";

import { useState, useEffect, useCallback } from "react";
import styles from "@/components/finance/finance.module.css";
import tabStyles from "./taxSlabsSection.module.css";

const REGIMES = [
    {
        key: "new",
        label: "New regime",
        bands: [{ key: "all", label: "All taxpayers" }],
    },
    {
        key: "old",
        label: "Old regime",
        bands: [
            { key: "under60", label: "Below 60 years" },
            { key: "senior60to79", label: "60 to 79 years" },
            { key: "superSenior80plus", label: "80 years and above" },
        ],
    },
];

const SECTIONS = [
    { key: "slabs", label: "Income tax slabs" },
    { key: "deduction", label: "Standard deduction and 87A rebate" },
];

const toPercent = (rate) => String(Math.round(rate * 1e4) / 100);

function bundledToDraft(regimes) {
    return Object.fromEntries(
        REGIMES.map(({ key, bands }) => [
            key,
            {
                ...Object.fromEntries(
                    bands.map(({ key: bandKey }) => [
                        bandKey,
                        regimes[key][bandKey].map((band) => ({
                            to: band.to === null ? "" : String(band.to),
                            ratePct: toPercent(band.rate),
                        })),
                    ])
                ),
                amounts: {
                    standardDeduction: String(regimes[key].standardDeduction),
                    incomeLimit: String(regimes[key].rebate87A.incomeLimit),
                    maxAmount: String(regimes[key].rebate87A.maxAmount),
                },
            },
        ])
    );
}

// Each slab starts where the previous one ends. Blank "to" means no upper limit (last slab only).
// Amounts are sent as typed; the main process rejects blank or invalid values.
function draftToPayload(draft) {
    return Object.fromEntries(
        REGIMES.map(({ key, bands }) => {
            const { amounts } = draft[key];
            return [
                key,
                {
                    ...Object.fromEntries(
                        bands.map(({ key: bandKey }) => {
                            let from = 0;
                            return [
                                bandKey,
                                draft[key][bandKey].map((band, i, list) => {
                                    const current = {
                                        from,
                                        to: band.to.trim() === "" ? null : Number(band.to),
                                        rate: Number(band.ratePct) / 100,
                                    };
                                    if (i < list.length - 1 && current.to !== null) from = current.to;
                                    return current;
                                }),
                            ];
                        })
                    ),
                    standardDeduction: amounts.standardDeduction,
                    rebate87A: { incomeLimit: amounts.incomeLimit, maxAmount: amounts.maxAmount },
                },
            ];
        })
    );
}

const AMOUNT_FIELDS = [
    { key: "standardDeduction", label: "Standard deduction (₹)" },
    { key: "incomeLimit", label: "Section 87A income limit (₹)" },
    { key: "maxAmount", label: "Section 87A maximum rebate (₹)" },
];

function AmountFields({ draft, setDraft, regime }) {
    const updateAmount = (field, value) => {
        setDraft((prev) => ({
            ...prev,
            [regime.key]: {
                ...prev[regime.key],
                amounts: { ...prev[regime.key].amounts, [field]: value },
            },
        }));
    };

    return (
        <div className={styles.section}>
            <h3 className={styles.label}>Standard deduction and 87A rebate</h3>
            <div className={styles.tableWrapper}>
                <table className={styles.table}>
                    <tbody>
                        {AMOUNT_FIELDS.map(({ key, label }) => (
                            <tr key={key}>
                                <td>{label}</td>
                                <td>
                                    <input
                                        className={styles.input}
                                        inputMode="numeric"
                                        value={draft[regime.key].amounts[key]}
                                        onChange={(e) => updateAmount(key, e.target.value)}
                                    />
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

function SlabEditor({ draft, setDraft, regime, visibleBands }) {
    const updateBand = (bandKey, index, field, value) => {
        setDraft((prev) => {
            const bands = prev[regime.key][bandKey].map((b, i) =>
                i === index ? { ...b, [field]: value } : b
            );
            return { ...prev, [regime.key]: { ...prev[regime.key], [bandKey]: bands } };
        });
    };

    const addBand = (bandKey) => {
        setDraft((prev) => {
            const bands = [...prev[regime.key][bandKey], { to: "", ratePct: "" }];
            return { ...prev, [regime.key]: { ...prev[regime.key], [bandKey]: bands } };
        });
    };

    const removeLastBand = (bandKey) => {
        setDraft((prev) => {
            const bands = prev[regime.key][bandKey];
            if (bands.length <= 1) return prev;
            return {
                ...prev,
                [regime.key]: { ...prev[regime.key], [bandKey]: bands.slice(0, -1) },
            };
        });
    };

    return (
        <div className={styles.section}>
            <h3 className={styles.label}>Income tax slabs</h3>
            {visibleBands.map(({ key: bandKey, label }) => {
                const bands = draft[regime.key][bandKey];
                let from = 0;
                return (
                    <div key={bandKey} style={{ marginBottom: 16 }}>
                        <strong>{label}</strong>
                        <div className={styles.tableWrapper}>
                            <table className={styles.table}>
                                <thead>
                                    <tr>
                                        <th>From (₹)</th>
                                        <th>To (₹, blank = no limit)</th>
                                        <th>Rate (%)</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {bands.map((band, i) => {
                                        const start = from;
                                        from = Number(band.to) || from;
                                        return (
                                            <tr key={i}>
                                                <td>{start.toLocaleString("en-IN")}</td>
                                                <td>
                                                    <input
                                                        className={styles.input}
                                                        inputMode="numeric"
                                                        value={band.to}
                                                        onChange={(e) =>
                                                            updateBand(bandKey, i, "to", e.target.value)
                                                        }
                                                    />
                                                </td>
                                                <td>
                                                    <input
                                                        className={styles.input}
                                                        inputMode="decimal"
                                                        value={band.ratePct}
                                                        onChange={(e) =>
                                                            updateBand(bandKey, i, "ratePct", e.target.value)
                                                        }
                                                    />
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                        <div className={styles.cardActions}>
                            <button
                                type="button"
                                className={`${styles.btn} ${styles.btnSecondary} ${styles.btnSm}`}
                                onClick={() => addBand(bandKey)}
                            >
                                + Add slab
                            </button>
                            <button
                                type="button"
                                className={`${styles.btn} ${styles.btnSecondary} ${styles.btnSm}`}
                                onClick={() => removeLastBand(bandKey)}
                                disabled={bands.length <= 1}
                            >
                                Remove last slab
                            </button>
                        </div>
                    </div>
                );
            })}
        </div>
    );
}

export default function TaxSlabsSection() {
    const [entries, setEntries] = useState([]);
    const [fy, setFy] = useState("");
    const [draft, setDraft] = useState(null);
    const [error, setError] = useState("");
    const [success, setSuccess] = useState("");
    const [loading, setLoading] = useState(true);
    const [selected, setSelected] = useState({ regime: "new", band: "all", section: "slabs" });

    const current = entries.find((e) => e.fy === fy);
    const activeRegime = REGIMES.find((r) => r.key === selected.regime);
    const visibleBands = activeRegime.bands.filter((b) => b.key === selected.band);
    const selectRegime = (key) => {
        const regime = REGIMES.find((r) => r.key === key);
        setSelected((prev) => ({ ...prev, regime: key, band: regime.bands[0].key }));
    };

    // Fetches the stored state and resets the editor to the chosen FY's saved values.
    const refresh = useCallback(async (nextFy) => {
        const data = (await window.electronAPI.admin.taxSlabs.getAll()) ?? [];
        const entry = data.find((e) => e.fy === nextFy) ?? data[data.length - 1];
        setEntries(data);
        if (entry) {
            setFy(entry.fy);
            setDraft(bundledToDraft(entry.override ?? entry.bundled));
        }
        return data;
    }, []);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            const data = (await window.electronAPI.admin.taxSlabs.getAll()) ?? [];
            if (cancelled) return;
            const entry = data[data.length - 1];
            setEntries(data);
            if (entry) {
                setFy(entry.fy);
                setDraft(bundledToDraft(entry.override ?? entry.bundled));
            }
            setLoading(false);
        })();
        return () => {
            cancelled = true;
        };
    }, []);

    const flash = (msg) => {
        setSuccess(msg);
        setTimeout(() => setSuccess(""), 5000);
    };

    const handleSave = async () => {
        setError("");
        const payload = draftToPayload(draft);
        const res = await window.electronAPI.admin.taxSlabs.save({ fy, regimes: payload });
        if (!res?.success) return setError(res?.error ?? "Could not save rules.");
        flash(`Rules saved for FY ${fy}.`);
        await refresh(fy);
    };

    const handleReset = async () => {
        if (!window.confirm(`Reset FY ${fy} rules to the bundled values?`)) return;
        setError("");
        const res = await window.electronAPI.admin.taxSlabs.reset(fy);
        if (!res?.success) return setError(res?.error ?? "Could not reset rules.");
        flash(`FY ${fy} reset to bundled values.`);
        await refresh(fy);
    };

    const handleFyChange = async (nextFy) => {
        setError("");
        await refresh(nextFy);
    };

    return (
        <section className={styles.section}>
            <div className={styles.header}>
                <div>
                    <h2 className={styles.title}>Advance Tax Rules</h2>
                    <p className={styles.subtitle}>
                        Edit the income tax slabs, standard deduction and section 87A rebate used for each financial year.
                        Changes apply to all users. Bundled values are used until an override is saved.
                    </p>
                </div>
            </div>

            {loading || !current || !draft ? (
                <p className={styles.empty}>Loading...</p>
            ) : (
                <>
                    <div className={styles.field}>
                        <label className={styles.label}>Financial year</label>
                        <select
                            className={styles.select}
                            value={fy}
                            onChange={(e) => handleFyChange(e.target.value)}
                        >
                            {entries.map((e) => (
                                <option key={e.fy} value={e.fy}>
                                    FY {e.fy}
                                    {e.override ? " (edited)" : ""}
                                </option>
                            ))}
                        </select>
                    </div>
                    <p className={styles.subtitle}>
                        {current.override
                            ? "This year uses admin-edited rules."
                            : "This year uses the bundled rules."}
                    </p>

                    <div role="tablist" aria-label="Tax regime" className={tabStyles.tablist}>
                        {REGIMES.map((regime) => {
                            const active = regime.key === selected.regime;
                            return (
                                <button
                                    key={regime.key}
                                    type="button"
                                    role="tab"
                                    aria-selected={active}
                                    className={`${tabStyles.tab} ${active ? tabStyles.tabActive : ""}`}
                                    onClick={() => selectRegime(regime.key)}
                                >
                                    {regime.label}
                                </button>
                            );
                        })}
                    </div>

                    {activeRegime.bands.length > 1 && (
                        <div role="tablist" aria-label="Age group" className={tabStyles.subTablist}>
                            {activeRegime.bands.map((band) => {
                                const active = band.key === selected.band;
                                return (
                                    <button
                                        key={band.key}
                                        type="button"
                                        role="tab"
                                        aria-selected={active}
                                        className={`${tabStyles.subTab} ${active ? tabStyles.subTabActive : ""}`}
                                        onClick={() => setSelected((prev) => ({ ...prev, band: band.key }))}
                                    >
                                        {band.label}
                                    </button>
                                );
                            })}
                        </div>
                    )}

                    <div role="tablist" aria-label="Rule type" className={tabStyles.subTablist}>
                        {SECTIONS.map((section) => {
                            const active = section.key === selected.section;
                            return (
                                <button
                                    key={section.key}
                                    type="button"
                                    role="tab"
                                    aria-selected={active}
                                    className={`${tabStyles.subTab} ${active ? tabStyles.subTabActive : ""}`}
                                    onClick={() => setSelected((prev) => ({ ...prev, section: section.key }))}
                                >
                                    {section.label}
                                </button>
                            );
                        })}
                    </div>

                    {selected.section === "slabs" ? (
                        <SlabEditor
                            draft={draft}
                            setDraft={setDraft}
                            regime={activeRegime}
                            visibleBands={visibleBands}
                        />
                    ) : (
                        <AmountFields draft={draft} setDraft={setDraft} regime={activeRegime} />
                    )}

                    <div className={tabStyles.actionBar}>
                        <div className={tabStyles.actionButtons}>
                            <button
                                type="button"
                                className={`${styles.btn} ${styles.btnPrimary}`}
                                onClick={handleSave}
                            >
                                Save rules
                            </button>
                            <button
                                type="button"
                                className={`${styles.btn} ${styles.btnDanger}`}
                                onClick={handleReset}
                                disabled={!current.override}
                            >
                                Reset to bundled
                            </button>
                        </div>
                        {success && <p className={styles.subtitle}>{success}</p>}
                        {error && <p className={styles.error}>{error}</p>}
                    </div>
                </>
            )}
        </section>
    );
}
