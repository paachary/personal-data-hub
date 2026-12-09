const { registerAuthHandlers } = require("./auth");
const { registerBankHandlers } = require("./finance/banks");
const { registerInvestmentHandlers } = require("./finance/investments");
const { registerImportHandlers } = require("./finance/import");
const { registerVaultHandlers } = require("./vault/vault");
const { registerSettingsHandlers } = require("./settings/settings");
const { registerAdminUserHandlers } = require("./admin/users");
const { registerAdminTaxSlabHandlers } = require("./admin/taxSlabs");
const { registerTodoHandlers } = require("./todos/todos");
const { registerTaxHandlers } = require("./tax/tax");
const { ipcMain } = require("electron");

function registerAllHandlers() {
    registerAuthHandlers();
    registerVaultHandlers(); // add future handlers here
    registerBankHandlers();
    registerInvestmentHandlers();
    registerImportHandlers();
    registerSettingsHandlers();
    registerAdminUserHandlers();
    registerAdminTaxSlabHandlers();
    registerTodoHandlers();
    registerTaxHandlers();

    ipcMain.on("help:setSection", (event, section) => {
        const { setCurrentSection } = require("../main");
        setCurrentSection(section);
    });
}

module.exports = { registerAllHandlers };
