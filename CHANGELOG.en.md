# Changelog (English edition)

This is the English edition of [CHANGELOG.md](CHANGELOG.md). It covers the
releases the in-app “What's new” window shows, and the English interface reads
its release notes from here. The Russian CHANGELOG.md is the source of truth:
every release is written there first, then translated here with the same
version, date and sections.

## [2.19.21] — 2027-01-02

Pre-release for testing recovery, bank notifications and CSV imports.

### Fixed
- **Backups.** Check book sections before rotating local copies and reject incomplete spreadsheets. Deleted profiles stay out of exports when field order changes.
- **Bank notifications.** Separate payment status from reward processing and skip payments still in the queue.
- **CSV.** Reject conflicting signs and unknown currency labels when reading amounts.

## [2.19.20] — 2027-01-02

Pre-release for testing backups, transfers, imports and Android notifications.

### Fixed
- **Recovery.** Check the profile directory and validate local snapshots before rotating older copies.
- **Transfers.** Keep full exchange rate precision and account for rounding in older books during sync and recovery.
- **Imports.** Choose an Excel sheet before processing, keep opening balances accurate to the cent and reject ambiguous CSV amounts.
- **Android.** Distinguish pending payments from pending bonuses and keep reminders separate for each profile.

## [2.19.19] — 2027-01-02

Pre-release for testing recovery, imports and Android reminders.

### Fixed
- **Recovery.** Recover profiles when the list is missing and open local copies if the active book is unavailable. Reject inconsistent archive versions.
- **Transfers.** Sync and restore check amounts against the recorded exchange rate.
- **Imports.** Skip hidden Excel sheets, preserve supported formulas on free sheets and reject ambiguous CSV amounts.
- **Android.** Filter pending bank payments and reschedule cancelled reminders when enabled again.

## [2.19.18] — 2027-01-02

Pre-release for testing synchronization, recovery and imports.

### Fixed
- **Sync.** Conflicting changes to a split purchase no longer combine unrelated amounts.
- **Backups.** Added checks for missing holdings, books, receipt photos and inconsistent transfers.
- **Bank notifications.** Revised detection of purchases, bonuses, future payments and refunds.
- **Excel and CSV.** Choose a worksheet before loading its cells. Improved amount parsing and mobile fill-down.
- **Android.** The app waits for the notification permission decision before updating reminders.

## [2.19.17] — 2027-01-01

Pre-release for testing data recovery, transfers and Android notifications.

### Fixed
- **Sync.** Conflicting edits to transfers and split purchases stop the merge. Check the date before replacing a folder snapshot.
- **Backups.** Improved checks for incomplete books, profile recovery and receipt photos.
- **Bank notifications.** Revised refunds, payment status, transaction dates and grouped notifications.
- **Import and export.** Corrected CSV amounts and spreadsheet save feedback. Large workbooks allow selecting a sheet before loading data.
- **Privacy.** Android stores only neutral reminder text. Detailed text is available while the app remains unlocked.

## [2.19.16] — 2027-01-01

Pre-release for testing calculations, data transfers and Android notifications.

### Fixed
- **Calculations.** Updated FIFO accounting, loan payments and formula rounding. Statement import skips ambiguous amounts.
- **Sync.** Improved concurrent editing and added integrity checks before replacing a book during restore.
- **Notifications.** Updated bank transaction parsing and Android reminder scheduling.
- **Spreadsheets.** The budget respects hidden amounts. Large sheets display rows in batches.
- **Privacy.** New AI keys stay on the device. Enter your key again on each device after upgrading. If you previously synced a book containing a key, rotate it with your provider.

## [2.19.15] — 2026-12-31

Review a bank notification without losing it when you close the form.

### Fixed
- **Bank notifications.** Time zone offsets no longer change amounts. Improved detection of transfers between your own cards, contract dates, refunds and fees. Amounts show cents before saving.
- **Review.** Check the amount, account and transaction type when several accounts could match or notifications look alike. Back to list keeps the original suggestion and your personal draft.
- **Spreadsheets.** Fixed lost cents when adding products. Compare results with versions 2.19.13 and 2.19.14.
- **Custom exchange rates.** A rate alone now creates a draft. Returning to the original account pair and transaction type restores the rate.

## [2.19.14] — 2026-12-31

Compare spreadsheet results and check uncertain transactions against the original bank message.

### Fixed
- **Spreadsheets.** Codes such as 1E3-20 stay as text. Compare results with version 2.19.13 and review long numbers with spaces. Improved cent arithmetic on large amounts, recognition of 1.E3 and Excel import guidance.
- **Bank notifications.** Milliseconds no longer affect amounts. Improved transfer direction and detection of transfers between your own cards. Review the original message before saving an uncertain transaction.
- **Drafts.** Restore your rate for the original account pair. Choose a replacement for a deleted category. Changing the amount or rate resets confirmation when reviewing a restored entry.

## [2.19.13] — 2026-12-31

Review amounts when restoring drafts and import Excel sheets more accurately.

### Fixed
- **Spreadsheet.** Shared formulas preserve exponents when shifted. Long numbers on older sheets can be reviewed. Import flags cells at risk of losing precision.
- **Bank notifications.** Transaction times no longer inflate amounts. Improved detection of incoming transfers, transfers to yourself and receipt delivery messages.
- **Drafts.** If the account disappeared or its currency changed, select the account again and review the amount, including split expenses.
- **Android 17.** Sync now checks addresses from the device DNS resolver for custom domains.

## [2.19.12] — 2026-12-30

Updated for Android 16 and 17 and added checks for existing Excel sheets.

### Improved
- **Android.** Android 17 asks for local network access when connecting to a local server.
- **Spreadsheets.** Review ambiguous entries such as 1E3 in older sheets before relying on totals. New imports distinguish numbers from text.
- **Drafts.** Restore the destination account and split expense items.

### Fixed
- **Bank notifications.** Improved number separators, incoming and internal transfers, failed transactions and receipt delivery errors.
- **Spreadsheets.** Large numbers count in totals. Import identifies integers that cannot be represented safely.
- **What if and forecast.** Clarified shortfalls, remaining savings after payments and labels for accounts with identical names.
- **Storage.** Fixed retrying a failed draft removal and concurrent writes of bank suggestions.

## [2.19.11] — 2026-12-30

Check your savings against upcoming payments and distinguish accounts with identical names in the forecast.

### Fixed
- **What if.** Savings coverage follows the payment schedule. Future shortfalls are flagged even for purchases without a new loan.
- **Forecast.** Accounts with the same name can be filtered separately.
- **Spreadsheet.** Excel numbers in scientific notation now count in calculations. Parentheses around a blank reference no longer change averages or counts.
- **Notifications.** Improved recognition of failed transfers and transfers between your own accounts.
- **Quick entry.** Repeating a transaction protects your existing draft. A warning appears if saving fails.
- **Privacy.** Searching for a transaction no longer automatically reveals a hidden amount.

## [2.19.10] — 2026-12-29

More accurate calculations across devices, spreadsheets and purchase scenarios.

### Fixed
- **Sync.** Merging stops when base currencies differ. Concurrent sales retain updated quotes.
- **Spreadsheets.** Calculations preserve intermediate precision. Counts and averages distinguish empty cells from zeros.
- **Loans.** What-if payments stop when the loan is paid off. Fixed account filtering in forecasts, reopening debts and automatic payment validation.
- **Bank notifications.** Improved recognition of incoming transfers, cancellations and internal transfers. Ruble amounts keep their original currency.
- **Investments.** Search respects the selected asset class and verifies exact ticker matches.

### Improved
- **Transactions.** The currency moves below the amount on narrow screens. Open a specific search result or repeat an ordinary transaction with today's date and review before saving.
- **Overview.** Clearer daily allowance, upcoming payments and changes in spending by category.
- **Spreadsheets.** Added workbook checks and formula guidance.

## [2.19.9] — 2026-12-29

Financial checks and layout improvements for smaller screens.

### Fixed
- **Transactions.** Editing a transfer keeps its exchange rate. Both sides must be restored together from the trash.
- **Planning.** Refined foreign deposit interest, scheduled payments, cash flow forecasts and instalment rounding. Weekly guidance accounts for today's spending and stops at month-end.
- **Investments.** Fixed cost allocation on partial sales, accrued interest on additional bond purchases and duplicate payouts. Today's tax estimate excludes future payouts.
- **Reports.** Improved cent precision across summaries and direct conversion into trip currency. Deduction estimates use the selected year's limits.
- **Layout.** The active mobile tab stays visible after switching sections. Family budgets, the forecast calendar, limits, What if, settings, analytics and reports adapt to the available space with larger fonts.

## [2.19.7] — 2026-12-28

Excel worksheets, planning and clearer totals.

### Changed
- **Sheets.** Open Excel creates an independent copy with editable cells and supported formulas. Switch between the grid and a monthly view when the first column contains months. Conversion to a category plan remains separate.
- **Limits and scheduled payments.** Select the month next to its totals. See the remaining budget or overspend, upcoming payments and net monthly flow.
- **Analytics and accounts.** Review period totals against the ledger. Account and holding sort menus now match the theme.

### Fixed
- **What if.** Funds available today are shown separately from monthly cash flow. Savings can be included on request. The final instalment accounts for rounding.
- **Amounts.** Corrected budget carryovers, recurring transaction currencies and comparisons when a month lacks data.

## [2.19.5] — 2026-12-27

Desktop filters and financial accuracy.

### Changed
- **Accounts and planning.** Balance history identifies savings in goals. Secondary account actions share a mobile menu. A quiet forecast opens with a summary, and a stable forecast no longer counts as a risk.
- **Interface.** Long mobile navigation strips swipe in groups of complete labels. Category rules fit under the shorter desktop list. A portfolio without quotes uses less space.
- **Desktop ledger.** Dates, categories, accounts, transaction type, search and the gear share one row. On narrow windows the gear holds any fields that do not fit, period presets, amounts, tags, page size and saved filters.

### Fixed
- **Updates.** Removed a dependency flagged by RustSec. The fallback on desktop can only open the project’s latest stable release page.
- **Currency payments.** Editing a payment now reflects changes to the amount in the debt currency even when the account debit stays the same. The future transaction notice values balance changes at current rates.
- **Totals and search.** Prevented rounding drift in large ledgers, balance histories, budgets and analytics. Search now respects the exact boundaries of amounts entered in fractional thousands.

## [2.19.3] — 2026-12-27

Transaction filters, notifications and larger text.

### Fixed
- **Transactions.** Selecting 20, 50 or 100 rows takes effect immediately on desktop. The category menu follows the field and wraps long names. On phones the Apply button no longer covers the controls.
- **Notifications.** A 48 × 48 close target sits inside the card below the phone status bar.
- **Larger text.** Improved deduction and budget inputs, account and category actions, comparison dates, forecast filters and backup settings on narrow screens.

## [2.19.0] — 2026-12-26

Data protection, transfer review and transaction filters.

### Changed
- **Transfers.** Review possible matches after import or under Data → Review transfers. Imported entries stay separate until confirmed.
- **Filters.** Switch months and transaction types above the list on mobile. Check the matching count before applying filters.
- **Privacy.** Drafts, saved filters and bank suggestions use the book key. Clearing data also removes drafts. The Android notification inbox uses Android Keystore.
- **Automatic backups.** Encryption is the default for new configurations. Check existing settings. Existing files are unchanged.
- **Large books.** Oversized records are compressed before encryption. The server still limits requests to 32 MiB. Save an encrypted backup and update all devices before syncing.
- **Build.** Updated dependencies and required npm and RustSec checks before releases.

## [2.18.1] — 2026-12-26

How much can you spend until payday? Enter your card balance and pick a payday. The first forecast no longer needs an income history.

### Changed
- **First launch.** An empty home screen starts with account setup. Set up budgets, goals, security and sync later. Selected accounts are saved together.
- **Quick entry.** Pick a category with one tap below the category field. Recent categories come first. Check the amount, account and category before saving.
- **Home.** Tap net worth for a breakdown. Expand the daily budget or payday forecast to check the calculation. The monthly budget and the amount available until payday may differ.

### Fixed
- **Imports and charts.** Updated CSV and chart dependencies to address two security advisories.
- **Updating from 2.9.0.** This release includes fixes for sync, transfers, loans, goals and investments from the preview builds. Merging pauses if a conflict cannot be safely resolved.
- **Before updating.** Back up each device. Update all devices before syncing. Check existing discrepancies against your bank statement.

## [2.17.2] — 2026-12-26

Changes on both devices are checked before accounts, transactions, savings goals and loans are merged.

### Fixed
- **Sync.** First sync counts both purchases when two separate payments have the same amount. Choosing an account name during conflict resolution keeps the current balance and account order.
- **Archives and reconciliation.** The app checks balance changes from edited, moved or deleted entries and securities debits or reversals on the other device. If the changes conflict, the merge pauses and keeps both versions.
- **Transactions and backups.** Deleting entries or undoing an import can no longer change archived balances. The app warns when copies disagree on a transaction amount or a securities debit reversal.
- **Goals and loans.** First sync includes independent withdrawals and loan payments. Overpayments cannot reduce principal below zero. Deleting a loan on one device while recording a payment on the other pauses the merge.
- **Before updating.** Back up each device and update both. Check any existing discrepancies against your statements. This update does not automatically repair earlier discrepancies.

## [2.17.1] — 2026-12-26

More reliable balances during sync, clearer payment forecasts and precise purchase confirmations.

### Fixed
- **Sync.** If two devices independently archive the same account, import overlapping statements, reconcile the same balance or withdraw more than a goal holds, merging pauses. Both versions are kept and the app explains why.
- **Transactions.** Choosing a different expense during conflict resolution updates the balance. A second window takes the first window’s saved changes into account.
- **Loans.** Reducing an automatic payment leaves the difference in the forecast. Payments dated next month count toward that month without a second debit.
- **Calendar and investments.** Privacy mode now masks daily spending. Purchase and reversal confirmations show the exact debit including cents.
- **Before updating.** Save a backup on each device. If existing balances disagree, check them against your statement. Updating does not automatically rewrite earlier transactions.

## [2.17.0] — 2026-12-22

A faster ledger, clearer investment history and more legible forms at large text sizes.

### Fixed
- **Transactions.** The first pages of long histories now load without sorting the entire ledger. Day and period totals still include every matching operation. Transfers between two active accounts preselect the only possible destination for review.
- **Finance.** The dashboard and analytics share one monthly calculation. Long loans include the partial final payment without walking through every month.
- **Investments.** The chart waits for prices for every holding. Saved snapshots take priority. Keyboard navigation works in the holdings table and the purchase history loads when expanded.
- **Interface.** Adjusted small-screen spacing and wrapping, chart animations and reduced motion. The privacy toggle also masks amounts on chart axes and investment tooltips.

## [2.16.8] — 2026-12-21

Simplified debt payments and sped up searches in large transaction histories.

### Fixed
- **Debts.** See the next due date and the amount left after a partial payment. Check the debit and remaining debt before confirming. An existing payment for this month prevents a duplicate automatic entry.
- **Accounts.** Moving a balance and archiving the account now save together. New accounts default to the profile currency.
- **Data protection.** Stale forms ask you to reopen changed or deleted records. Reconciliation and foreign currency debt payments check the amount before saving.
- **Transactions.** Faster search and sorting. Ranges use the base currency. Exact amounts also match the purchase currency. Archived accounts retain their currency labels and transfer codes stay out of the list.
- **Calculations.** New payments are rounded to cents before posting so reversing them restores the original balance.

## [2.16.7] — 2026-12-21

Improved calculations, sync and the interface on Windows and Android.

### Fixed
- **Home.** Net worth, today’s remaining allowance and the daily average until payday come first. Tap a forecast for the calculation. Recaps now appear below the overview.
- **Transactions.** Desktop entries share a date header unless sorted by amount. The phone list now shows the filtered net amount even when totals are collapsed.
- **Sync and backups.** Fixed balances after a shared scheduled payment and an offsetting deposit. Conflicting sales of the same holding pause merging for review.
- **Investments.** Backdated purchases recalculate the cost basis of later sales. Future purchases cannot debit an account. Sale proceeds are excluded from transfer suggestions.
- **Privacy.** Hiding amounts also masks the original currency amount and immediately updates the Android widget. Improved accessibility of workbook controls and purchase fields.

## [2.16.6] — 2026-12-21

Improved scheduled payments, financial calculations and layouts on mobile and desktop.

### Fixed
- **Recurring transactions.** Two updated devices posting the same occurrence offline now count it once. New schedule dates keep their calendar day across time zones.
- **Investments.** Sales respect purchase dates. Backdating or removing a sale recalculates the cost basis of later sales. Portfolio loading no longer displays an empty portfolio prompt.
- **Backups.** Ambiguous older sales pause the merge with an explanation to prevent counting both shares and proceeds.
- **Deposits and debts.** Forecasts include partial periods at maturity and leap years. Fixed extra payoff months and the amount suggested after a partial payment.
- **Interface.** Mobile filters and sorting share a dialog. Secondary desktop account actions are under the ellipsis. Improved header wrapping, report spacing, contrast and zoom.

## [2.16.5] — 2026-12-21

Improved financial calculations and readability on mobile and desktop.

### Fixed
- **Investments.** Position cost and gains use actual purchase lots so rounding the average price does not distort large positions.
- **Family.** Monthly shared expenses add up to the cent. Settling the suggested debts clears the balance.
- **Cashback.** Suggestions account for the amount, transaction month and remaining limits. Estimated missed cashback no longer reuses the same allowance.
- **Goals.** Overfunding one goal no longer reduces the shortfall on another. Monthly contributions round correctly.
- **Layout.** Transaction labels, monthly comparisons, deduction categories and large purchases are easier to read on narrow screens.

## [2.16.4] — 2026-12-19

Fixed navigation getting stuck on the home screen in Windows.

### Fixed
- **Screen navigation.** Windows and Android now use a pinned release of Next.js from the 16.4 series. The Windows test checks the content displayed after each click.

## [2.16.3] — 2026-12-19

Fixed navigation on desktop and mobile.

### Fixed
- **Navigation.** Screen transitions use bundled route data without waiting for separate WebView responses.
- **Tabs.** The active tab stays visible when rotating the device or resizing the window.
- **Search.** Changing the search query immediately hides unrelated results. Keyboard shortcuts no longer navigate behind an open form.

## [2.16.2] — 2026-12-18

Improved debt and trade reconciliation across devices.

### Fixed
- **Debts.** Keep both expenses after an overpayment and cap principal repayments at the outstanding balance.
- **Investments.** Match purchases by trade ID and reconcile simultaneous sales by lot. If holdings are insufficient, merging pauses with an explanation.
- **Transactions.** Protect sale proceeds from bulk deletion. Reversing a sale no longer puts the isolated credit into the trash.
- **Currencies.** Existing accounts keep their currency. Transfer the balance to a new account for conversion. Long amounts get their own line on mobile.

Back up both devices before testing and update both to the same version. The fixes cannot recover previously lost entries.

## [2.16.1] — 2026-12-18

Fixed account merging when pairing devices by QR code.

### Fixed
- **Sync.** The app reads the newly received data before merging. Previously, only one set of accounts could remain in the main profile.
- **First launch.** Joining another device no longer prompts you to start from scratch again.

## [2.16.0] — 2026-12-18

Improved calculations and mobile navigation.

### Fixed
- **Sync.** Purchases of the same security on two devices are combined. Scheduled debt payments count once per month.
- **Debts and currencies.** Forecasts reserve the unpaid part of an instalment. Frequent transactions respect account currency. Corrected subscription totals, deductions and dividends.
- **Investments.** Undo a sale and its cash credit together in the investment log.

### Changed
- **Interface.** Open all tabs in Ledger and Plans, expand account totals by type, and keep quick entry actions clear of form fields.

## [2.15.0] — 2026-12-18

Year in review, monthly comparisons and more accurate balances.

### Changed
- **Reports.** Select a month in the chart or open a spending category to see its transactions. Compare cash and savings at the start and end of the period.
- **Calculations.** Year-to-date reports exclude future entries and compare matching dates. Period totals use the full ledger. Monthly limits include rollover and reserve estimates use months with data.
- **Navigation.** Open the year from Home. Account actions fit in a row and single-page lists no longer show disabled navigation.
- **Investments.** The dividend tracker and portfolio convert payments to the same currency and use the same twelve-month period.

## [2.14.0] — 2026-12-17

Faster navigation, account transfers and more accurate financial reports.

### Changed
- **Home.** Jump to categories, compare shares and open the monthly ledger.
- **Accounts.** Find and sort accounts or start a transfer. Swipe a transaction left to edit it.
- **Investments.** Sort positions on mobile. Daily change uses the previous close. Sale proceeds credit the account without inflating monthly income.
- **Currencies.** Reports respect the entered amount in the reporting currency. Future transactions are converted before adding them up.

## [2.13.1] — 2026-12-17

Simpler settings and cleaner transaction lists.

### Changed
- **Settings.** Search filters sections as you type. On mobile, General shows the currency, language and theme.
- **Ledger.** Removed stray lines around daily totals and above quick entry buttons.

## [2.13.0] — 2026-12-17

Currency entry, exchange rates and daily totals.

### Changed
- **Quick entry.** Enter an amount first. Choose a currency and review the amount to be booked. Set a rate for transfers between different currencies.
- **Ledger.** Daily totals cover all matching pages. Plan balances reflect security purchases and reversals.
- **Appearance.** The purple palette, icons and animations return. Settings are easier to scan.

## [2.12.0] — 2026-12-17

A new look across the app, simpler navigation and a portfolio focused on holdings.

### Changed
- **Interface.** Updated both themes, menus, forms, lists and tables. Scroll the tab row in Ledger and Plans to reach other sections.
- **Portfolio.** Value, gains and positions appear first. See the Analysis tab for more detail.
- **Ledger.** Switch between the list, calendar and monthly summary.

## [2.11.0] — 2026-12-17

A shorter path to transactions and optional cash debits for purchases.

### Changed
- **Portfolio.** Select a RUB account and confirm the debit for new lots. The debit is excluded from expenses and can be reversed independently.
- **Mobile.** Transactions appear higher on the screen. Holding cards show the full average cost.

## [2.10.0] — 2026-12-17

A more compact ledger and linked payments for loans and instalments.

### Changed
- **Debts.** Choose a payment category even with automatic posting off. A matching expense suggests the debt. You can opt out or choose among several debts.
- **Ledger.** Data opens inside the ledger. Monthly details and additional filters collapse. Category charts lead to the matching transactions.
- **Overview.** The default home layout brings the daily budget closer to the top. Portfolio setup explains how to record your first purchase.

## [2.9.0] — 2026-12-16

This stable update includes the fixes from 2.8.5–2.8.7 and improves backups, forecasts and monthly reports.

### Fixed
- **Storage.** Unchanged edits skip encryption. Sync skips redundant reads of known books and receipt photos.
- **Recovery.** A failed profile check stops restoration before any book is replaced. Copies created in the same millisecond keep distinct IDs.
- **Forecast.** The chart counts each payment once and includes the last day. Rounding no longer triggers false overdraft alerts. Filters and long names fit narrow screens.
- **Reports.** Comparisons use equal periods regardless of which side holds the current month. Comparing a month to itself shows zero change.

## [2.8.7] — 2026-12-16

Bulk actions now save the book once. Account history keeps the original amounts of new foreign-currency goal deposits.

### Fixed
- **Ledger.** Category changes, rules and AI suggestions preserve other edits. The delete dialog counts both sides of transfers and all parts of a split purchase. Restoring one part brings the purchase back together.
- **Large books.** Startup checks skip redundant writes. Matching transfers in an imported statement updates the ledger in one pass.
- **Currencies.** A new goal deposit keeps the amount in the account currency across rate updates, merging and sync. Debt payments no longer fall back to another account when the selected account is unavailable.
- **Investments.** Net worth, portfolio totals and sale costs use the display currency. Market prices are shown in roubles. A fee cannot silently consume an entire payout to an account.

## [2.8.6] — 2026-12-16

The forecast includes manual debt payments. Merging profiles with different base currencies now asks for confirmation.

### Fixed
- **Debt payments.** A scheduled manual payment appears in the forecast without an automatic debit. Restoring a payment keeps the original amount applied to the debt and prevents another payment that month.
- **Currencies.** Check the Central Bank rate before merging. Imports and transfers flag currency conflicts. Savings interest and unusual expenses are shown in the base currency.
- **Goals and investments.** Goal history keeps more than 2,000 movements. The tax estimate uses the rouble threshold in other currencies too. A sale requires a positive price and quantity.
- **Transaction entry.** AI drafts show the account currency and ask for confirmation when it differs from the original amount.

## [2.8.5] — 2026-12-16

Two separate purchases for the same amount now both count after syncing.

### Fixed
- **Balances after offline changes.** When both devices reach the same balance, the app checks which transactions they have in common. Syncing again does not count the same purchase twice.

## [2.8.4] — 2026-10-31

🔐 Backups can be locked with a password, the app now has exactly the permissions it needs, and plan vs actual no longer counts transfers.

### Fixed
- **Plan vs actual no longer counts transfers between your own accounts.** A
  transfer from a card to a deposit that arrived as two bank statements was
  counted as income and spending: “Transfers” columns appeared and “To
  savings” showed zero. Import now links such pairs itself when the bank
  called both halves a transfer; other similar pairs can be linked right on
  plan vs actual (“Looks like transfers…” → “Link all”).

### Security
- **Password-protected backups.** “Download a copy” offers to lock the file
  with a password; scheduled backups can too (“Encrypt with a password”).
  Restoring recognises a locked file and asks for the password; a locked
  backup opens on any device with just the password. Unlocked backups work as
  before.
- **File access only where you choose.** The app can no longer read, write or
  delete files across your whole home folder: the page sees only what you
  picked in an open or save dialog. Scheduled backups and the cloud-folder
  sync file are written by dedicated commands that touch only the app's own
  files.
- On Android, the app's own data is out of the page's reach.
- A stricter page security policy: only the app's own inline scripts are
  allowed, by fingerprint.

### Under the hood
- The largest parts of the code — the local data “server”, the quick-add
  dialog and the investments screen — are split into modules. Behaviour is
  unchanged; they are easier to check and develop from here.

## [2.8.3] — 2026-10-30

🛡️ Money no longer disappears or appears from nowhere, receipt photos come back with their operations, statements import more accurately, and the Sheet no longer shows “not a number”.

### Fixed — money
- A transfer involving an archived account can no longer be deleted or
  changed: before, the money dropped out of your net worth and couldn't be
  brought back.
- Half of a transfer can't become income or an expense — net worth no longer
  grows from nothing.
- Autopay no longer charges a different account when the chosen one is
  archived. Deleting a manual payment made by mistake lets autopay run this
  month again.
- Selling a security you don't hold credits the chosen account; undoing a
  partial sale no longer loses shares on the next purchase.
- A recurring transaction switched from weekly to monthly counts its day from
  the new date; one on an archived account can be paused.
- Account balances, debt amounts and rates stay within sensible limits.

### Fixed — backups and “Merge”
- **Receipt photos come back with their operations** — after restoring a
  local copy, undoing a clear, or restoring a file on the same device.
- “Merge” updates the balances of matching accounts, goals and debts.
- A backup from a newer version of the app now says to update the app.

### Fixed — statements
- The duplicate check no longer drops real rows, and re-importing your own
  export no longer duplicates operations.
- Dates like “05-10-2026”, “2026/10/05” and Excel serial numbers, and amounts
  like “1234.5678” and “1.2E+3” are read correctly; one bad amount no longer
  rejects the whole file.
- The account currency from your own export is kept; an archived account's
  operations are not duplicated.

### Fixed — Sheet
- “0.1+0.2−0.3” no longer turns a month's total — and every month after it —
  into “not a number”; card numbers in a free sheet stay text.
- “=1200 x3” is 3,600 again; the formula bar saves once and doesn't interfere
  with the next edit; clicking another cell while editing selects it.
- Delete after an edit on the budget sheet clears only the selected cell.
- CSV files in cp1251 and the app's own column names (English too) import
  correctly; “(500)” is minus 500.
- Huge sheets and ranges no longer crash; MIN and MAX of an empty range are 0.

## [2.8.2] — 2026-10-30

📊 Totals on the operations screen match Analytics with no extra checkboxes, the Sheet is closer to Excel, and the window opens the way you closed it.

### Fixed — operations
- **The total above the list covers the whole filter, not just the page.**
  A month and category showed one total here and another in Analytics, and
  they only matched with “On one page” ticked. That checkbox is no longer
  needed and is gone. Transfers between your own accounts are left out of the
  total, as in Analytics (unless you filter by account or by transfers).
- Bulk category changes, rules and AI no longer wipe an operation's tags.
- A page past the end of the list (after deleting or narrowing a filter) no
  longer shows an empty list with no buttons.
- Deleting one part of a split purchase now says that all its parts will be
  deleted; bulk delete behaves the same way.
- The from/to amount filter and amount search work in the base currency.
- A saved filter no longer remembers the page number.

### Fixed — figures across screens
- The breakdown dialog (dashboard, plan vs actual) no longer adds dollars to
  roubles.
- The “Cards / Cash / Savings” tiles on Accounts are in the base currency.
- “Income” and “Spending this month” on the dashboard open the month's
  operations, not all-time ones.
- Month comparison no longer adds payments recorded in advance to the running
  month.
- Category trends in Analytics leave transfers out; cashback is computed from
  amounts in the base currency; the totals at the top of Budgets follow the
  selected month.

### Sheet
- **Delete a sheet with the cross on its tab**, rename it with a double
  click. The main sheet is linked to your plan — its menu explains why it
  can't be deleted.
- **The free sheet works like Excel:**
  - cell references in formulas: `=A1*2`, `=SUM(B1:B10)`, AVERAGE, COUNT;
    references follow their cells when rows are inserted or removed;
  - range selection — Shift + arrows, Shift + click, dragging, a column
    letter or row number — with the sum, average and count shown below;
  - Ctrl+C / Ctrl+X / Ctrl+V as a block, Delete clears the selection,
    Ctrl+Z and an “Undo” button;
  - a formula bar with the cell address; “Row above” and “Column left”.
- **The budget sheet** selects ranges too and shows the sum of the
  selection; Delete, Ctrl+C and Ctrl+V work on the whole block.

### Window
- A window closed maximized opens maximized again.

## [2.8.1] — 2026-10-30

🔒 A security review of the sync service, sync that survives a restart, correct dates in any time zone, and fast statement import.

### Fixed — sync and “Merge”
- **An edit made offline is sent after a restart.** Before, it waited for
  the next edit on that device while the badge said “everything is on the
  server”.
- **“Merge” no longer mixes profiles.** A “Business” or “Example” profile
  that was open when joining was poured into the shared main profile and
  spread to every device. Now each profile finds its match or arrives whole.
- “Merge” waits for the shared data to arrive: on a slow connection,
  categories and accounts are no longer duplicated.
- One damaged record with a local edit no longer blocks sending the rest; an
  error that doesn't go away retries less and less often instead of pulling
  the data from the server every minute.
- Russian and English devices no longer overwrite each other's security
  names.
- A change stream that closes right away no longer reconnects every second.

### Fixed — money and dates
- **“Safe to spend today” and the calendar count payments due today** and overdue
  unconfirmed ones — the rent no longer disappears from the budget.
- The forecast, net worth trend, limit suggestion, cashback, account
  reconciliation and portfolio chart no longer shift dates by a day west of
  Greenwich or around midnight.
- Selling a fractional quantity of a security no longer wipes out the rest.
- Family goal shares and alert thresholds accept a decimal comma; account
  balances accept “1 000,50”; an empty alert value is an error, not zero.
- Percentages no longer show as “-0 %”.

### Fixed — sync service
- Every sign-in shows up in the device list and can be revoked; a revoked
  device and signing out close the change stream at once.
- An answer to QR pairing is handed out only once.
- Someone else's wrong passwords no longer lock the owner out; IPv6 limits
  count by network, not by address.
- Version history counts toward the storage quota; concurrent writes are
  limited; a deeply nested request is refused instead of failing the service.

### Improved
- Importing a statement without a category column is dozens of times faster
  (1000 rows: 0.2 s instead of 15 s).
- Android: pressing “Update” again doesn't start a second download; the
  downloaded APK is removed after the update.
- Desktop: a failed update download is shown with a “Retry” button.
- Blocked browser storage no longer crashes the app.

## [2.8.0] — 2026-10-27

🌍 A complete English version: every screen, message, category and example is in English. Plus a big review: what you record no longer disappears on restart, backups come back in full, and sync no longer stalls on one damaged record.

### Added
- **The whole app in English.** Before, the shell was in English and the
  rest only where we had got to it. Now English covers:
  - error messages from data, sync and the service (the service returns
    codes, and the app translates them into the screen language);
  - default categories of a new install, the example data, profile names,
    the Sheet tab and its templates, investment sectors;
  - the window title, screen reader labels and hints;
  - security names, in Latin script as the exchange writes them.
- Russian and English devices on the same data understand each other:
  “Переводы” and “Transfers”, “Импорт расходов” and “Imported expenses” are
  one category, with no duplicates.
- An e2e guard: not a single Russian string on 23 screens of the English
  version.

### Fixed — data
- **What you record survives a restart.** Some values were accepted and then
  silently dropped together with their record on the next launch: a
  transaction with a tag longer than 40 characters, a goal of 0, a template
  of 0, a statement category longer than 100 characters, a long account or
  debt name. Now such values are trimmed or rejected with a clear error, and
  the whole record is validated before it is saved.
- **“Undo clear”, restoring the local copy and restoring from a file** lost
  the entire profile because of one damaged row. Now only that row is
  dropped.
- A template switched back on after a pause no longer backfills payments for
  the whole paused period.
- Deleting a goal no longer rewrites the net worth history of past months.
- A subscription created from the detected ones goes to the account it was
  paid from, not the first one in the list.
- The Sheet wizard no longer replaces amounts you already typed with averages
  when the screen reloads its data while the window is open.

### Fixed — sync
- One record on the server that could not be opened no longer stops all your
  other changes from being sent.
- Polling again while connecting a device (when the answer got lost on the
  way) gets the same answer, not “code not found”.
- “Server storage is full” is shown as such, not as “no connection”.
- Syncing no longer switches the open profile to the one open on your other
  device — after “Merge” your records no longer seemed to vanish into
  another profile.

### Changed
- CSV exports of transactions and reports in Russian use “;” and a decimal
  comma, so Excel opens them in columns.
- Amounts with kopecks/cents now work in debt payments and purchase splits.
- Home and other screens show placeholders while loading, not “0 ₽” with
  Russian headings.
- The year-over-year comparison without data shows “—”, not “+100 %”.
- Percentages use a decimal comma in Russian; on a phone it is clear that
  the tab row scrolls.
- The trial amount in the price watch is in your main currency; today's
  payment east of Greenwich is no longer “tomorrow”.

## [2.7.7] — 2026-10-23

🛡️ A big review: sync no longer loses changes made on another device, “Merge” brings over all profiles, money adds up correctly across currency changes, transfers and debts, and without the exchange your portfolio is no longer valued at made-up prices.

### Fixed — sync and data
- **A change from another device could be lost.** If a write on this device
  landed right while it was merging with the server, the other device's
  change was overwritten — on the server and on every other device. Both
  races are closed.
- **“Merge” lost every profile except the open one,** and the merge threw
  away the plan, notes, portfolio, family members, Sheet, cashback, trips and
  more. Now all profiles and all sections come across, and category rules
  point to categories that exist. If your own records could not be added,
  the screen shows an error and offers to retry or save them to a file,
  instead of silently reloading.
- “Save a copy and replace” saves each profile to its own file.
- A hung request to the service no longer leaves device connection spinning
  forever: after 30 s it says “no connection”.
- “Load” from the sync folder always answered “the file doesn't look like a
  backup” — fixed.
- Service: request size is limited before sign-in, and the secret's length
  is checked.

### Fixed — money
- **Changing your main currency** recalculates goals, limits, the plan and
  the net worth history. Before, 90,000 ₽ in a goal was read as $90,000.
- **Editing one half of a transfer** changes the other half too — the
  difference no longer vanishes from your net worth.
- **A loan payment made in advance** is no longer subtracted a second time in
  “Safe to spend”, “Until payday” and the forecast.
- **An overdue unconfirmed scheduled payment** stays in the forecast instead
  of disappearing until its next due date.
- Limit rollover no longer takes the limit from a month where it did not
  exist.
- A foreign-currency account's history correctly accounts for goal top-ups.
- A foreign-currency account's negative balance before archiving is settled
  with an amount in its own currency.

### Fixed — investments
- **Without a connection to the exchange, the portfolio was valued at
  made-up prices** (VTB at 0.02 ₽) and those were saved. Now the last real
  prices stay.
- Portfolio work no longer holds up recording transactions while the
  exchange is silent, and a sale recorded during a price update is no longer
  undone.
- Profit in the portfolio header no longer includes bond accrued interest —
  same as in the rows.

### Fixed — import and reports
- “1 234,56 руб.” in a statement was read as 123,456.
- Category rules also work for statements with a category column; loading
  the same statement again no longer doubles it.
- Reports for periods older than two years no longer show zeros.

### Changed
- Months on the income and expense chart are spelled out, percentages in
  Russian use a decimal comma, and long tile labels on a phone are no longer
  cut off.
- Next.js 16.4.3 and zod 4.6.7 — fresh vulnerabilities closed.

## [2.7.6] — 2026-10-21

🔗 “Merge” when connecting a device no longer hangs for half a minute when the exchange doesn't respond.

### Fixed
- **“Merge with the other device's data”** starts with a backup, and the
  backup used to revalue the investment portfolio against the exchange. If
  MOEX didn't respond, the button silently hung for up to half a minute. Now
  the portfolio goes into the backup with the last known prices, and the
  connection proceeds right away. “Save a copy and replace”, manual backup
  export and scheduled backups got faster too; quotes refresh the next time
  you open Investments.

### Internal
- Test: a backup exports and restores while the exchange is silent; in the
  e2e “Merge” test the exchange is unreachable for the second device.
- CI keeps traces and page snapshots of failed e2e tests.

## [2.7.5] — 2026-10-15

🧭 The Transactions filters are back where they belong, and on a phone card headings and chart labels are no longer covered by anything.

### Changed
- **The Transactions filters are back where they belong** — in the
  Transactions card, under “List / Calendar”. In 2.7.4 they were moved into a
  separate card at the top of the screen, although only the filter button
  was meant to move. The new first row — Transactions, the filter button,
  “All categories” — and the even field edges stayed. As before 2.7.4, the
  calendar shows the month without the list filters.

### Fixed
- **“Balance history” on Accounts:** on a phone the “All money” and
  “12 mo.” pickers sat on top of the heading, and the first digits of the
  axis labels were cut off by the edge (“) k ₽”). Now the heading has its own
  row, the pickers the next one, and the axis is wider.
- **“Compare months” in Analytics:** on a narrow phone the month picker
  covered the heading — fixed the same way.
- **The Filters panel near the bottom of a phone screen** opened downwards —
  under the bottom navigation bar. Now, if there is no room below, it opens
  upwards.

### Internal
- Guard `e2e/no-overlap.spec.ts`: on all main screens at 360 and 412 px,
  every card heading is unobstructed and chart axis labels are not cut off
  by the edge.

## [2.7.4] — 2026-10-15

📱 Transactions on a phone is more compact and no longer slides sideways, “Safe to spend” remembers last month, “Until payday” supports several paydays, the Sheet gets a chart and templates — and seven fixes, including password changes on the service and cp1251 statements.

### Added
- **“Until payday” — several paydays.** You can pick several days of the
  month (advance and salary, “last day of the month”), a day of the week or
  “every day”. The forecast runs to the nearest payday. From your history the
  app guesses both the advance and the salary if they arrive regularly. The
  old setting — a single day — keeps working.
- **Sheet:** a “Total by month” chart above the table (tapping a bar takes
  you to that month); highlighting of spending above usual (“34% above
  usual” — against the median of past months); templates for a new sheet —
  “Family budget”, “Renovation”, “Holiday”, “From scratch”.

### Changed
- **“Safe to spend today” takes last month's result into account.** What was
  left over is added to this month's budget, and an overspend is
  subtracted; in “How it adds up” it is a separate line.
- **Transactions on a phone:** filters and search are the first card on the
  screen, in an even grid with one right edge; the button for rarely used
  settings is in the heading row. Transaction cards are almost half as tall:
  the paperclip and bin sit in one row with the amount, and the date is not
  repeated under the day heading. The day heading is brighter and sticks to
  the top while you scroll through that day.
- **Sheet:** help opens by itself only the first time; months are
  abbreviated consistently (Jan … Nov Dec); the month result is called
  “Total” everywhere; a negative Total is red digits with a red line; the
  floating “+” on desktop no longer covers the Total column.

### Fixed
- **The screen slid sideways on a phone** as your finger moved: the window
  stretched to the widest content. Now the shell clips it.
- **Password changes and resets did not reach the sync service** — the old
  password still let a new device in. Now the new password goes to the
  service right away or, without a connection, at the first opportunity.
- **Restoring the service from a backup** is now noticed by the device even
  if other devices have written further: fresh records are not lost.
- **A debt payment restored from the trash together with its account** did
  not reduce the debt; a debt and a payment restored one after the other
  were deducted twice. Now the result is the same in any order.
- **cp1251 statements in the Windows and Android apps** came out as
  gibberish — now they read the same as in the browser.
- **Words with numbers:** “1 days” and wrong Russian plural forms — now “1
  day” and the right form for every number across the app.
- **English mode:** dates, amounts and percentages were formatted the Russian
  way, and currency and sector names were in Russian.

### Internal
- Sync service: `PUT /auth/vault` replaces the vault and sign-in secret after
  a password change; history of the last 64 versions of each cell
  (`book_versions`) and an `ancestor: known | unknown` answer to
  `GET /vault/<cell>?knownVersion=&knownAt=`. Old apps and the old service
  work as before.
- Guards: `e2e/no-sideways.spec.ts` (the screen doesn't slide sideways on a
  real phone touch), `e2e/ledger-phone.spec.ts` (Transactions cards and
  filters), `e2e/sheet-2-8.spec.ts`.

## [2.7.3] — 2026-10-12

📊 A friendlier Sheet — “Total” always in view, pasting from Excel without losses — and seventeen fixes: sync, foreign-currency debts, dates and statement import.

### Changed
- **“Total” in the Sheet is always in view.** In a 1280 px window the items
  filled the whole width, and Total — the reason you keep the sheet at all —
  slid off the right edge. Now it is pinned to the edge, and the items scroll
  under it.
- The Sheet is shorter at the top: the “Large / Compact” switch moved under
  “More” and no longer takes a row of its own.
- Column labels don't repeat the name: “To savings” under “To savings” and
  “Income” under “Income” are gone. Balance and the opening cushion have no
  “Total” and “Average” — adding up balances across months makes no sense.

### Fixed
- **Pasting from Excel into the Sheet overwrote neighbouring cells.** A
  single cell “1500,50” was split at the comma: 1500 into the cell, 50 into
  the next column over whatever was there. A block from Excel wiped the cell
  below it (Excel adds a line break at the end), and an empty cell in the
  middle of a column shifted every number below it a month earlier. The same
  in a free sheet.
- **Bringing a table over from Excel:** amounts like “1 234,00р.” and
  “500 руб.” ended up in the notes; a table with the latest month on top gave
  false mismatches with the file's Total; a comma-separated file fell apart
  if a comment contained “;”; the date “15.13.2026” created month 13, and
  “01.08.26” wasn't understood.
- **Formulas:** “=SUM(1, 2)” gave 1.2 instead of 3; half a kopeck was rounded
  differently from Excel (1.005 → 1.00, −0.125 → −0.12).
- **A free sheet calculated phone numbers and dates:** “+7 912 345-67-89”
  showed up as the number 7 912 189, “2026-08-01” as 2017. Now they are text.
- **Sheet export to Excel:** an item with “;” in its name shifted all columns
  to the right, and a note starting with “=” ran in Excel as a formula.
- Sheet wizard: two items with the same name wrote both amounts into one
  column. In the help, the “current month” was always “Sep 2026”.
- **Restoring the sync service from an old backup erased fresh records on
  all devices.** Now the device notices the rollback and sends its data back.
  Restoring from a backup file is no longer rolled back by the very first
  sync, and a deleted profile doesn't come back from the server.
- **Connecting to an account on a device where the book was started before
  the lock erased it.** Now you are asked what to do with your records
  instead.
- **Debts and templates in another currency** were counted as roubles in the
  forecast, “Until payday”, “Safe to spend today” and the weekly amount: a
  $500 payment counted as 500 ₽. Now the exchange rate is applied.
- **Deleting a debt overpayment** gave the debt back the whole payment, not
  the part that was taken off, and the debt grew. A transfer is restored from
  the trash entirely or not at all — half a transfer no longer loses money.
- **“Safe to spend today”** counted this month's income recorded ahead of
  time, but not expenses: rent recorded for the 25th didn't make it into the
  budget.
- **Dates west of Moscow:** a template's next run and a goal's deadline
  shifted a day earlier (a salary could be posted twice), and a transaction's
  day was shown and re-saved as the previous date.
- **Statement import:** dates with a time (“01.08.2026 14:35”) mixed up day
  and month or were lost, “01.08.26” gave the year 1926, amounts in
  parentheses “(1 200,00)” were read as income, and cp1251 files came out as
  gibberish. The duplicate filter dropped genuinely identical purchases and
  ignored kopecks.
- **Quick add:** in “5.09 1200 coffee” the wrong amount was picked.
- **The tax refund file:** a category with “;” shifted the columns, text
  with “=” ran as a formula, and the header was in Russian even in English
  mode.
- Zero is no longer shown as “-0 ₽”.
- Sync service: a non-object request body gave 500 instead of 400, and the
  book limit could be bypassed by adding “receiptPhoto_” to the name.

## [2.7.2] — 2026-10-08

🖥️ A window that fits your screen — from a laptop to 4K, saving on a large book 4–6 times faster, and eleven fixes.

### Changed
- **Saving on a large book is 4–6 times faster.** The book is encrypted as a
  whole on every save, and the ciphertext was converted to text one
  character per byte — with twenty thousand transactions that was ~0.7 s on
  every save, longer than the encryption itself. Now one save on such a book
  takes ~0.1 s, and with fifty thousand ~0.45 s instead of 2.6 s.

### Fixed
- **The app window didn't fit a laptop screen.** The window opened at
  1280×820 on any monitor, and a 1920×1080 laptop at 125–150 % scaling or a
  1366×768 screen has less room — the bottom of the window with its buttons
  went under the taskbar. Now the window checks the screen at launch: on a
  small one it opens maximized, on a medium one it shrinks and centres, on a
  large one it stays as before. The remembered size is checked too: a window
  stretched on a 4K monitor no longer spills over the edges on a laptop, and
  a window left on a disconnected monitor comes back onto the screen. On a
  screen smaller than the minimum window size, the minimum shrinks to the
  screen. The window no longer flashes at its old size — it appears already
  in place.
- **On Full HD and wider monitors the Overview tiles took two thirds of the
  row.** From a 1536 px window the tile grid became six columns, while every
  screen has four tiles — two columns on the right stood empty. Now it is
  four in a row on any monitor.
- **Table columns were jammed together.** In an amount breakdown (Plan vs
  actual and other screens) a long account name merged with the description
  next to it: “Larisa Groceries”. Columns now have spacing — in all tables in
  the desktop layout.
- **Transactions on a foreign-currency account showed a ₽ sign** —
  “100 ₽ (9 000 ₽)” instead of “$100 (9 000 ₽)”. The currency was taken from
  the page's empty placeholder rather than the loaded data.
- **A month note in Plan vs actual could overwrite a newer one.** If the note
  was changed on another device, the field showed the old one, and a tap
  without editing wrote it over the new one. On a phone, deleting the open
  month took you to the first month instead of the current one.
- **A few more places didn't refresh after changes:** “Compare with
  Transactions” and the actual amount in a cell's row in the Sheet, the
  account list for “Default account” in Settings, goal and dividend
  milestones in the forecast calendar, and detected recurring charges in
  Subscriptions.
- **The Sheet in the English interface:** the cell dialog on a phone wrote
  numbers the Russian way, and a new goal got a Russian name.
- **“Create” in the new account dialog (and any other save) could hang for
  seconds right after launch.** The net worth snapshot the app takes on
  every load waited for the Moscow Exchange inside the write queue — and all
  writes stood behind it until the exchange answered. Now quotes for the
  snapshot are fetched before the queue, and inside it the snapshot is only
  calculated and saved.
- **Some cards didn't refresh after sync or your own edits** — until you
  switched screens: dividends, the sales and tax log, security signals
  (Investments), the rates update date (Accounts), the AI assistant switch,
  and the theme and density chosen on another device. Now they reread the
  data whenever it changes. For example, “Received” in upcoming payouts shows
  up in the dividends card right away.
- **Debts: the “Auto-pay category” list had items without names.** The
  dialog asked the category directory for a field it doesn't return.

### Internal
- Fitting the window to the monitor lives in `src-tauri/src/window_fit.rs`:
  pure arithmetic without Tauri, with tests for typical screens (1366×768,
  1920×1080 at 100/125/150 %, 4K at 150/200 %, a second monitor on the left,
  a window from 4K on a laptop): `rustc --edition 2021 --test
  src-tauri/src/window_fit.rs`. The window-state plugin no longer restores
  the window itself or touches its visibility — `open_main_window` in
  `lib.rs` does that.
- Fetching quotes for the net worth snapshot outside the write queue (see
  “Fixed”) also removed a flaky `e2e/sync-qr.spec.ts` failure in CI, where
  requests to the exchange go out for real. The empty names in “Auto-pay
  category” surfaced once the response type was inferred from the path
  instead of being written by hand in the dialog.
- e2e: layout checks now include a 1093×540 laptop (1366×768 at 125 %), the
  narrowest window 960×640, 4K at 150 % and a maximized Full HD window.
- `LocalApiClient` is split into sections: 6181 lines became 1973. The client
  keeps document storage (cache, write queue, trash, backups, profiles) and
  request routing; section calculations are pure functions of the document
  in `lib/api/local/` (`state`, `money`, `ledger`, `budgets`, `goals`,
  `debts`, `recurring`, `investments`, `plan`, `overview`, `categories`,
  `settings`, `family`, `sample`). Dependencies between them go one way, with
  no cycles.
- The move was mechanical: the bodies of all 81 moved methods match the old
  ones up to whitespace and line breaks, except for `this.` before calls.
  Methods with noun names got a suffix so they don't clash with variables
  inside functions: `accounts` → `accountsPage`, `rates` → `ratesOf`,
  `backup` → `backupDocument` and so on.
- Routes are “path → handler” tables instead of `if (pathname === …)`
  chains: reads in `lib/api/local/reads.ts`, writes and deletes in
  `lib/api/local/writes.ts`, storage work in the client itself. A write
  handler only edits the document and answers; the client saves, once, and
  only if the handler didn't throw.
- The read response type is inferred from the path (`lib/api/routes.ts`):
  `apiClient.get("/accounts")` and `useApiPageData` return exactly what the
  handler returns, and an unknown path doesn't compile. About 500 explicit
  `<T>` in screens and tests are gone, and casts in the client went from 68
  to 4: one each in read and write routing and one in the document copy.
  Writes have their path checked, but the response type is still named by
  the caller: one path does different things depending on the `action`
  field.
- The guard `tests/every-screen-refreshes.test.ts` searched for the
  substring `apiClient.get` and missed calls split across two lines — twelve
  places read the book past it that way. Now the search doesn't depend on
  line breaks, and that is checked by a separate case. Six places subscribe
  to changes (see “Fixed”), six are listed as “read on demand” with a
  reason: dialogs that read when opened, the quotes chart and the target
  allocation form.
- Two more tests that checked nothing came to light along the way: comparing
  item edit stamps (`undefined` with `undefined`) and the screen walk in
  `tests/read-paths.test.ts`, which listed 16 paths out of 46 — now it walks
  the tables in full.
- The wording guard (`tests/plain-words.test.ts`) also looks into the new
  modules: user-facing error text moved there together with the code.
- README: numbers checked against the code — schema version 19; 1464 unit
  tests, 85 for the service, 290 E2E.
- The write response type is inferred from the path too — and from the
  `action` field in the body. Paths that do different things depending on
  `action` are described by action tables (`byAction`) instead of branches
  inside the handler; the sheets, family, cashback, trips and portfolio
  modules expose their actions as tables. 140 explicit `post<T>`/`put<T>`
  are gone.
- Large screens are split into modules with the same behaviour:
  `budget-sheet` (1873 lines → 376), `settings-form` (1394 → 164),
  `plan-fact-view` (1356 → 165), `transaction-manager` (1279 → 173). State
  and effects moved into hooks, large chunks of markup into their own
  components.
- Seven suppressions of the hook dependency check (`exhaustive-deps`) were
  replaced with `useEffectEvent`.
- The screen refresh guard counts a subscription only for
  `onDataChanged`/`useDataVersion`: `useApiPageData` is responsible for its
  own request, not a neighbouring one — that is how the places from “Fixed”
  slipped through.
- The package is called `financeapps`; CONTRIBUTING records the rule about
  the language of comments.

## [2.7.1] — 2026-10-04

🐞 Switches in Settings switch again.

### Fixed
- **The “Loli voice assistant”, “Expenses from bank notifications” and
  “Evening reminder to log spending” switches didn't change on screen:** the
  tap was saved, but the switch stayed where it was — it looked as if it
  didn't work. Now the settings section redraws on any change, and no switch
  will “stick” again.
- **Loli:** if she isn't installed or is signed with someone else's key, the
  switch is greyed out with the reason next to it (and whose signature was
  found). Once the link is on, the summary for Loli and the expenses she
  sends refresh right away, not after the next edit in Transactions.
- A month without income: Loli no longer says “budget used up” — the
  assistant simply has nothing to calculate “safe to spend today” from.

## [2.7.0] — 2026-10-03

🎙️ Loli integration: expenses spoken to Loli land here, and Loli answers money questions using the numbers here.

### Added
- **Expenses from Loli.** “Loli, I spent 850 on groceries” — the expense
  appears in Suggestions on Home and is recorded with one tap. Turn on
  “Record straight away” and it goes straight into Transactions. Edit or
  cancel the expense in Loli and the same transaction changes, and anything
  sent twice is not doubled. The category is matched by name (“Cafes and
  restaurants” → “Restaurants”), income by description (“salary came in” →
  “Salary”).
- **Loli answers money questions:** “how much can I spend today?”, “will I
  make it to payday?”, “how much is left for groceries?”, “how much money do
  I have?”. Loli gets only totals — not a single transaction, description or
  shop. You can choose not to share the summary.
- Works on Android only, offline, and only with the genuine Loli (her
  signature is checked). Turn it on in Settings → “Loli voice assistant”;
  the link is off by default.

## [2.6.1] — 2026-10-03

🐞 Rent is no longer recorded twice on two devices, debts and their payments add up, and the app is faster on a large book and has animations.

### Fixed
- **Deleted a debt payment — the debt is back.** Before, the money returned
  to the account but the debt stayed reduced. Restore a payment from the
  trash or change its amount, and the debt changes with it.
- **Auto-pay on a debt in another currency** (for example, a dollar loan paid
  from a rouble card) is charged at the exchange rate, not as the same
  number.
- **Rent is not recorded twice on two devices.** Scheduled payments and
  auto-payments are written after the first check with the server (no longer
  than 10 seconds): a phone opened after the computer no longer records the
  same rent again.
- **A scheduled payment remembers its template:** rent charged while you are
  on holiday doesn't go into the trip budget, and “will I make it to payday”
  doesn't count it twice.
- **Two identical coffees in one morning:** statement import and bank
  notification suggestions no longer take the second identical purchase for
  a repeat of the first.
- The monthly report shows large expenses from foreign-currency accounts at
  the exchange rate.

### Changed
- **Faster on a large book:** recording a transaction is about 5 times
  faster, Transactions, Limits, Home and “Safe to spend” 2–5 times, “It's a
  transfer?” dozens of times. The app loads less code at launch: the English
  dictionary, “What's new” and charts load only when needed.
- **Animations:** amounts on Home, in Accounts, “Safe to spend” and goals
  glide to the new value and briefly change colour (up — green, down — red);
  a just-recorded transaction is highlighted in Transactions; the details of
  “Safe to spend” and “until payday” expand smoothly; a reached goal gets a
  green bar and a “Goal reached” mark; the “+” button responds to taps. The
  system “reduce motion” setting turns all of it off.

## [2.6.0] — 2026-10-03

✨ “It's a transfer?”, bank reconciliation, year in review, balance history, month comparison, “will I make it to payday”, shared family goals, more detailed subscriptions and a monthly PDF report.

> ⚠️ The data format has been updated (19): older versions of the app will ask
> to be updated. Update all devices that sync with each other.

### New
- **“It's a transfer?”** (Transactions): pairs of “left one of your accounts
  — arrived on another” for the same amount on the same or the next day are
  linked into a transfer with one button — and stop counting as income and
  expense. This fixes the doubling after importing a bank statement.
- **Bank reconciliation** (Accounts → the scales next to an account): the
  balance from the bank, the difference and the latest transactions; if
  nothing turns up, the difference is recorded as one transaction.
- **Year in review** (Reports): earned, spent, saved, top categories, best and
  worst month, biggest expense, growth of money and cushion, compared with
  last year.
- **Balance history** (Accounts): a chart at the end of each month — all
  money, the cushion or one account.
- **Compare months** (Analytics): two months side by side by category.
- **Will I make it to payday** (Home): days to payday, money on cards,
  payments before it and how much you can spend per day; payday comes from
  your history or is set by you.
- **Shared family goals** (Goals): who topped up, members' shares (equal or
  custom), who is behind their share.
- **More detailed subscriptions:** how much you paid over the year, “price
  went up”, “Turn off” with a hint of how much it will save.
- **Monthly report (PDF)** (Reports): one page — totals, plan vs actual by
  category, large expenses.

### Fixed
- **A sync conflict with nothing to choose no longer appears.** If only
  service stamps differ, or it is a service record without a single field
  you entered (for example, a Sheet month), the merge decides by itself and
  loses nothing. Such empty conflicts (“Record”, “Mismatch: 0”) accumulated
  earlier disappear on their own.
- **Clear names in the conflict dialog:** each section has its own name
  (“Sheet month”, “Trip”, “Family member”…), an account, category and member
  are shown by name rather than by number; service fields (column, order,
  sheet) are hidden. The dialog title is no longer repeated twice.

## [2.5.2] — 2026-10-03

🐞 More fixes: a trip doesn't count debt payments, old transfers are deleted in full, and cashback isn't earned on paying off a loan.

### Fixed
- **Trip:** a debt payment and a transfer between your own accounts no longer
  get the trip tag or count towards its spending.
- **Transfers recorded before 1.10** (only a tag in the description) are also
  deleted and restored from the trash in full.
- **“What if”:** only debts with a minimum payment are subtracted
  separately; paying off a credit card without one stays a regular expense
  instead of disappearing.
- **Bank notifications:** a rouble expense is not recorded to a
  foreign-currency account.
- **Cashback:** paying off a loan with a card doesn't count as a purchase.
