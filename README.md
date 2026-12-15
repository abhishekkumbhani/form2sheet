# Form2Sheet - Forms to Google Sheets Sync

Sync **Gravity Forms**, **Fluent Forms**, and **Contact Form 7** to **Google Sheets** in real time with Google OAuth 2.0, smart field mapping, conditional logic, duplicate prevention, and sync logs.

- **Author:** [Abhishek Kumbhani](https://fullstackdude.com/)
- **Requires WordPress:** 6.2+ (Tested up to 7.2)
- **Requires PHP:** 7.4+
- **License:** [GPLv2 or later](https://www.gnu.org/licenses/gpl-2.0.html)

---

## Overview

**Form2Sheet** is a modular WordPress forms-to-Google-Sheets integration. It connects directly to Google Sheets in real time or via background WP-Cron queues without loading any CSS or JavaScript on your public site.

- **Modular Architecture:** Enable only the form plugins you use in **Form2Sheet → Modules**. Disabled modules never load their hooks or admin code.
- **Zero Frontend Assets:** No CSS or JavaScript is enqueued on visitor-facing pages.
- **Multi-Account OAuth 2.0:** Store multiple Google Cloud OAuth 2.0 credentials and connect multiple Google accounts with automatic token refresh.
- **5-Step Setup Wizard:** Connect any form to a spreadsheet and worksheet tab in 5 guided steps.
- **Live Sheet Verification:** Before saving Step 4, Form2Sheet checks live Row 1 headers, tabs, and form fields against Google Sheets so outdated mappings are caught early.

---

## Supported Form Plugins

- **Gravity Forms:** Real-time submission sync, Forms list `Sheet Integration` status badge, Entries table `Sheet Sync` check/cross column, toolbar `Open Google Sheet` direct-tab button, Entry Detail `Send to Google Sheets` meta box, compound fields, file uploads, and conditional logic.
- **Fluent Forms:** Real-time submission sync (`fluentform/submission_inserted`), Forms list `Sheet Integration` column, compound Name/Address sub-fields, file uploads, checkboxes, date fields, conditional logic, and batch backfill sync.
- **Contact Form 7:** Real-time submission sync (`wpcf7_before_send_mail`), Forms list `Sheet Integration` status badge column, shortcode tag discovery (`text`, `email`, `select`, `checkbox`, `radio`, `acceptance`, `hidden`, `file`, and custom/3rd-party tags), piped-value mapping (`label|value`), special mail tags (`_remote_ip`, `_url`, `_post_title`, `_user_agent`), and conditional logic.
- **Roadmap:** WPForms, Ninja Forms, Formidable Forms, Forminator, Elementor Forms, WS Form, Everest Forms, JetFormBuilder, and MetForm.

---

## Key Features

- **Column Mapping & Custom Headers:** Auto-map form fields to Row 1 headers, reorder columns and sync the order to Google Sheets, add/edit/delete custom headers (including spaces), and combine static text with merge tags (`{entry_id}`, `{form_title}`, `{date}`, `{source_url}`).
- **Header Row Formatting:** Freeze Row 1, bold headers (without bolding Row 2+ data rows), apply header background fill, auto-resize columns, or insert headers above existing data.
- **Duplicate Prevention & Upsert:** Allow all rows, skip duplicates by matching a unique column (such as Email or Entry ID), or update existing rows in place.
- **Manual Backfill Sync:** Sync historical entries in batches using 4 modes:
  1. Skip Already Synced Entries
  2. Skip Duplicates by Column
  3. Update Existing Rows (Upsert)
  4. Sync All Entries
- **Conditional Logic:** Sync only submissions matching `ALL` or `ANY` rules (`is`, `is not`, `contains`, `starts with`, `greater than`, `less than`, `is empty`, `is not empty`).
- **Dashboard & Sync Logs:** Track 14-day Synced vs. Failed activity, available forms and entry counts, execution latency, and one-click retry for failed submissions.

---

## Security & Data Handling

- Client secrets, access tokens, and refresh tokens are encrypted at rest with **AES-256-CBC + HMAC-SHA256** (`random_bytes()` IVs, WordPress salt-derived keys) and stored with `autoload = false`.
- Dangerous spreadsheet formula prefixes (`=`, `@`, tabs, carriage returns, and non-numeric `+`/`-`) are neutralized automatically while preserving valid phone numbers.
- Every AJAX endpoint enforces nonce verification and `manage_options` capability checks, with zero `nopriv` endpoints and `$wpdb->prepare()` on all custom table queries.

---

## Installation

1. Upload the `form2sheet` folder to `/wp-content/plugins/`, or install the ZIP via **Plugins → Add New → Upload Plugin**.
2. Activate **Form2Sheet** in WordPress.
3. Open **Form2Sheet → Modules** to enable **Gravity Forms**, **Fluent Forms**, and/or **Contact Form 7**.
4. Go to **Form2Sheet → Settings**, add your Google Cloud OAuth 2.0 Client ID and Client Secret, and connect your Google account(s).
5. Launch the **Setup Wizard** to connect your forms to Google Sheets.

---

## External Services

This plugin connects to Google APIs (Google OAuth 2.0, Google Sheets API v4, and Google Drive API v3) only when an administrator configures Google OAuth credentials, connects a Google account, or syncs form entries to Google Spreadsheets.

- **Service Provider:** Google LLC
- **Terms of Service:** https://policies.google.com/terms
- **Privacy Policy:** https://policies.google.com/privacy

---

## Frequently Asked Questions

<details>
<summary>How does Form2Sheet connect WordPress forms to Google Sheets?</summary>

Form2Sheet uses Google OAuth 2.0 and the Google Sheets API v4 to authenticate directly with your Google account and append or update rows whenever a Gravity Forms, Fluent Forms, or Contact Form 7 entry is submitted.
</details>

<details>
<summary>Does Form2Sheet load unused code or slow down my frontend?</summary>

No. Form2Sheet loads zero CSS and zero JavaScript on public frontend pages, and disabled form modules never load their hooks or integration classes.
</details>

<details>
<summary>Can I use Gravity Forms, Fluent Forms, and Contact Form 7 together on the same site?</summary>

Yes. Enable the modules you need in **Form2Sheet → Modules** and connect any form from any enabled plugin to any connected Google account, spreadsheet, or worksheet tab.
</details>

<details>
<summary>Can I connect multiple Google accounts and multiple OAuth credentials?</summary>

Yes. You can store multiple Google Cloud OAuth 2.0 credentials in **Form2Sheet → Settings** and connect multiple Google accounts. Each account refreshes tokens using its own paired credential.
</details>

<details>
<summary>How do I fix Google Error 400: redirect_uri_mismatch?</summary>

Copy the exact **Authorized Redirect URI** from **Form2Sheet → Settings** (`?page=form2sheet&f2s_oauth_callback=1`) and paste it into **Authorized redirect URIs** in your Google Cloud Console OAuth 2.0 Web Client.
</details>

<details>
<summary>How do I avoid duplicate rows during Manual Backfill Sync?</summary>

Click **Sync Entries** on any integration and choose **Skip Already Synced Entries** (fast Sync Logs check), **Skip Duplicates Matching a Specific Column**, or **Update Existing Rows (Upsert)**.
</details>

<details>
<summary>Does Form2Sheet migrate existing Gravity Sheet Pro settings?</summary>

Yes. On activation, Form2Sheet automatically migrates existing `gsp_*` OAuth credentials, connected Google accounts, and Gravity Forms feeds into `f2s_*` tables if empty.
</details>

---

## Changelog

### 1.0.0
- Initial release with modular Gravity Forms, Fluent Forms, and Contact Form 7 adapters, multi-credential OAuth 2.0, 5-step Setup Wizard, live Sheet verification, custom headers, duplicate-safe Manual Backfill Sync, analytics dashboard, and searchable Docs/FAQ.
