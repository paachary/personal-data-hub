const { ipcMain } = require("electron");
const { getFinanceDb } = require("../../../database/finance/financeDb");
const { getSession } = require("../auth");
const rules = require("../../../lib/tax/rules");
const { saveSlabOverride, deleteSlabOverride } = require("../../../lib/tax/slabOverrideStore");

function requireAdmin() {
    const session = getSession();
    if (!session?.isAdmin) throw new Error("Admin access required.");
    return session.userId;
}

function checkFy(fy) {
    if (typeof fy !== "string" || !rules.listFys().includes(fy)) {
        throw new Error(`Unknown financial year: ${fy}`);
    }
    return fy;
}

function registerAdminTaxSlabHandlers() {
    ipcMain.handle("admin:taxSlabs:getAll", () => {
        requireAdmin();
        return rules.listFys().map((fy) => ({
            fy,
            bundled: rules.getBundledSlabs(fy),
            override: rules.getSlabOverride(fy),
        }));
    });

    ipcMain.handle("admin:taxSlabs:save", (event, { fy, regimes } = {}) => {
        const userId = requireAdmin();
        try {
            checkFy(fy);
            const normalized = rules.normalizeSlabOverride(regimes);
            saveSlabOverride(getFinanceDb(), fy, normalized, userId);
            rules.setSlabOverride(fy, normalized);
            return { success: true };
        } catch (err) {
            return { success: false, error: err.message };
        }
    });

    ipcMain.handle("admin:taxSlabs:reset", (event, fy) => {
        requireAdmin();
        try {
            checkFy(fy);
            deleteSlabOverride(getFinanceDb(), fy);
            rules.clearSlabOverride(fy);
            return { success: true };
        } catch (err) {
            return { success: false, error: err.message };
        }
    });
}

module.exports = { registerAdminTaxSlabHandlers };
