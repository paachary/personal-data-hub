# Advance Tax Help

## Overview

Estimate your advance tax for a financial year (FY), compare the old and new regimes, check instalment shortfalls, and export a summary.

> 🔐 Regular users only. The sysadmin cannot access advance tax data.

## Features

-   **Other Income**: record interest and dividends for the FY. These feed the calculation. See the Other Income section below for the types of income you can enter.
-   **Tax Liability**: enter salary, house property and business income (see the Other Income section below).
-   **Tax Liability**: set your profile (age band, regime choice, salary, house property, business income, deductions, TDS, reminders and dividend forecast), then see the computed tax, the slab-wise tax for the recommended regime and the old vs new regime comparison.
-   **Advance Tax Schedule**: see the instalment due dates with required, paid and shortfall amounts, the estimated 234B and 234C interest, and record advance tax payments. The instalment table is always shown. When no advance tax is due, the reason appears above it and amounts are zero.
-   **Reference**: the slabs, rebate, surcharge, cess, capital gains rates, instalment dates and interest rules used for the selected FY.
-   **Deductions**: 80C, 80CCD(1B) and Section 24(b) home loan interest are capped at their statutory limits (24(b) at 2,00,000 for a self-occupied property). Deductions apply to the old regime only.
-   **Dividend forecast**: when you turn on the option in **Tax Liability** and no dividends are recorded for the FY, the average of the last two FYs is used as the estimate. Forecast dividends are not part of the instalment schedule.
-   **Export Excel**: save the overview, instalments, income, capital gains and payments to an `.xlsx` file.
-   **Export Word**: save a summary of the overview to a `.docx` file.
-   **Due date reminders**: turn on the option in **Tax Liability** to create a to-do for each instalment that still has a shortfall. The reminder is set 7 days before the due date.
-   **Dashboard card**: shows the next pending instalment for the current FY.

> The tax profile was redesigned in this version. Profiles saved in an earlier version are converted automatically the first time the app opens. Your deduction amounts are kept.

## Other Income

The **Other income** tab records income that is not salary, house property, business income or capital gains. Each section on the tab is for one kind of income.

| Section | What it covers | Included in tax calculation? |
|---|---|---|
| **FD interest** | Interest on your fixed deposits. It is filled in automatically from FDs in **Investments** that have an interest rate. Use an override to change the amount for one FD. | Yes |
| **Savings & other interest** | Interest on savings accounts, other deposits that are not FDs, and any other interest. | Yes |
| **Dividends** | Dividends received for the FY. | Yes |
| **Other income** | Any other income you want to note. | No, for reference only |
| **Capital gains** | Gains from shares and mutual funds. Import them from a CAMS or KFintech statement. **Delete imported** removes all imported entries for the FY and keeps the ones you added by hand. | Yes, at special rates |

Salary, house property and business income are not entered on this tab. Enter them in **Tax Liability**.

### Income types for the income template

Use **Import** and choose **Income template** to add many rows at once. Each row needs a **type**, a **label** and an **amount** (in ₹, zero or more). Use one of these types:

| Type | Enter | Stored as |
|---|---|---|
| `dividend` | Dividends received, for example from a company or a mutual fund. | Dividends for the FY. Also used for the dividend forecast in later years. |
| `interest_savings` | Interest credited to your savings bank account. | Savings account interest |
| `interest_deposit` | Interest on deposits other than FDs, for example a recurring deposit. | Other deposit interest (non-FD) |
| `interest_other` | Any other interest, for example interest on bonds or on a loan you gave. | Other interest |

Example file (`.csv`, `.xlsx` or `.xls`):

```
type,label,amount
dividend,Example Ltd dividend,1200
interest_savings,Bank savings interest,4500
```

To get a blank file with the right headers, click **Download template** in the import dialog.

**How to import**

1.  Open **Other income** and click **Import**.
2.  Keep **Income template** selected, then click **Choose file**.
3.  Review the preview. Each row shows its status. Rows with an error cannot be imported. Clear the checkbox for any row you do not want.
4.  Click **Import** to save the selected rows. Nothing is saved until you confirm.

**Notes on the template**

-   The type must match one of the four values exactly, in lower case.
-   The label is required. Use it to tell rows apart, for example the bank or company name.
-   Template rows are not checked against earlier imports. Importing the same file again adds the rows again. Delete the extra rows from the tab if this happens.
-   **AIS (Annual Information Statement)** import is not supported yet. Enter the figures with the income template instead.
-   To add a single item, use the section for its type on the tab. For example, add a dividend in the **Dividends** section.

## Important: Plaintext Data

-   **Exports are not encrypted.** Excel and Word files contain your tax figures in plain text. Store them carefully and delete them when you no longer need them. The app asks you to confirm before each export.
-   **Reminders are stored as normal to-dos.** Their titles are generic, but they are stored in the unencrypted master database. Any local user of this app can see them in **Todos**.
-   Turning reminders off removes only the pending advance tax reminders for that FY. Completed reminders are kept.

## Tips

-   Reminders are created only for instalments that still have a required amount. Instalments that are already past due are skipped.
-   Changing your profile updates the reminders. You do not need to delete them by hand.
-   Advance tax figures are estimates. Check them with a qualified tax professional before you file or pay.
