/**
 * Form2Sheet — Modular Admin SPA Controller
 */
(function () {
	'use strict';

	const cfg = window.f2sAdmin || {};
	const translate = (message) => wp.i18n.__(message, 'form2sheet');
	const validTabs = ['dashboard', 'integrations', 'wizard', 'modules', 'logs', 'settings', 'docs'];
	const urlTab = new URLSearchParams(window.location.search).get('tab');
	const savedTab = (() => { try { return sessionStorage.getItem('f2s_active_tab'); } catch (_) { return null; } })();
	const resolvedInitialTab = validTabs.includes(urlTab)
		? urlTab
		: (validTabs.includes(cfg.initialTab) && cfg.initialTab !== 'dashboard' ? cfg.initialTab : (validTabs.includes(savedTab) ? savedTab : 'dashboard'));

	const state = {
		activeTab: resolvedInitialTab,
		dashboard: null,
		formsBySource: {},
		integrationsFilterFormId: (resolvedInitialTab === 'integrations' && Number(cfg.initialFormId) > 0) ? Number(cfg.initialFormId) : 0,
		integrationsFilterSource: (resolvedInitialTab === 'integrations' && cfg.initialSource) ? String(cfg.initialSource) : '',
		logs: { items: [], total: 0, page: 1, totalPages: 1, status: 'all', feedId: 0 },
		wizard: createEmptyWizard(cfg.initialFormId || 0, cfg.initialSource || ''),
		onboardingShown: false,
	};

	function createEmptyWizard(formId = 0, sourcePlugin = '') {
		return {
			step: 1,
			id: 0,
			name: '',
			account_id: 0,
			source_plugin: sourcePlugin || '',
			form_id: Number(formId) || 0,
			form_title: '',
			spreadsheet_id: '',
			spreadsheet_name: '',
			sheet_name: '',
			sheetSearch: '',
			spreadsheets: [],
			worksheets: [],
			loadingForms: false,
			loadingSpreadsheets: false,
			loadingWorksheets: false,
			headers: [],
			form_fields: [],
			field_mapping: [],
			orderChanged: false,
			headerOptions: {
				freeze_header: true,
				bold_header: true,
				header_bg: false,
				auto_resize: false,
				insert_above: false,
			},
			conditional_logic: { enabled: false, logic_type: 'all', rules: [] },
			settings: {
				sync_mode: 'inherit',
				duplicate_mode: 'allow',
				duplicate_column_index: 0,
				value_input_option: 'USER_ENTERED',
				date_format: '',
			},
			is_active: 1,
		};
	}

	/* ======================================================================
	   Utilities
	   ====================================================================== */
	function esc(str) {
		return String(str ?? '')
			.replace(/&/g, '&amp;')
			.replace(/</g, '&lt;')
			.replace(/>/g, '&gt;')
			.replace(/"/g, '&quot;')
			.replace(/'/g, '&#39;');
	}

	async function api(action, data = {}) {
		const body = new URLSearchParams();
		body.append('action', action);
		body.append('nonce', cfg.nonce || '');
		Object.entries(data).forEach(([k, v]) => {
			body.append(k, typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v ?? ''));
		});

		const res = await fetch(cfg.ajaxUrl, {
			method: 'POST',
			credentials: 'same-origin',
			headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
			body: body.toString(),
		});

		const json = await res.json();
		if (!json || !json.success) {
			throw new Error((json && json.data && json.data.message) ? json.data.message : 'Request failed.');
		}
		return json.data || {};
	}

	function toast(message, type = 'info') {
		const container = document.getElementById('f2s-toasts');
		if (!container) return;
		const el = document.createElement('div');
		el.className = `f2s-toast f2s-toast-${type}`;
		el.textContent = translate(message);
		container.appendChild(el);
		setTimeout(() => {
			el.style.opacity = '0';
			el.style.transition = 'opacity 0.2s ease';
			setTimeout(() => el.remove(), 220);
		}, 3800);
	}

	let lastModalTrigger = null;

	function openModal(title, bodyHtml) {
		lastModalTrigger = document.activeElement;
		document.getElementById('f2s-modal-title').textContent = translate(title);
		document.getElementById('f2s-modal-body').innerHTML = bodyHtml;
		document.getElementById('f2s-modal-backdrop').classList.remove('f2s-hidden');
		const closeBtn = document.getElementById('f2s-modal-close');
		if (closeBtn) closeBtn.focus();
	}

	function closeModal() {
		document.getElementById('f2s-modal-backdrop').classList.add('f2s-hidden');
		if (lastModalTrigger && typeof lastModalTrigger.focus === 'function' && document.body.contains(lastModalTrigger)) {
			lastModalTrigger.focus();
		}
		lastModalTrigger = null;
	}

	function openCredentialModal(cred = null) {
		const isEdit = Boolean(cred && cred.id);
		openModal(
			isEdit ? wp.i18n.__('Edit OAuth 2.0 Credential', 'form2sheet') : wp.i18n.__('Add OAuth 2.0 Credential', 'form2sheet'),
			`
			<form id="f2s-oauth-form">
				<input type="hidden" id="f2s-cred-id" value="${esc(isEdit ? cred.id : '')}">
				<div class="f2s-field">
					<label class="f2s-label" for="f2s-cred-label">${esc(wp.i18n.__("Credential Name", "form2sheet"))}</label>
					<input type="text" id="f2s-cred-label" class="f2s-input" value="${esc(isEdit ? cred.label : '')}" placeholder="${esc(wp.i18n.__("e.g. Client Workspace App", "form2sheet"))}" required>
				</div>
				<div class="f2s-field">
					<label class="f2s-label" for="f2s-client-id">${esc(wp.i18n.__("Google Client ID", "form2sheet"))}</label>
					<input type="text" id="f2s-client-id" class="f2s-input" value="${esc(isEdit ? cred.client_id : '')}" autocomplete="off" placeholder="123456789-xxxx.apps.googleusercontent.com" required>
				</div>
				<div class="f2s-field">
					<label class="f2s-label" for="f2s-client-secret">${esc(wp.i18n.__("Google Client Secret", "form2sheet"))}</label>
					<input type="password" id="f2s-client-secret" class="f2s-input" value="${esc(isEdit ? cred.client_secret : '')}" autocomplete="new-password" placeholder="GOCSPX-xxxxxxxxxxxx" ${isEdit ? '' : 'required'}>
				</div>
				<div style="display:flex;justify-content:flex-end;gap:8px;">
					<button type="submit" class="f2s-btn f2s-btn-primary">${esc(isEdit ? wp.i18n.__('Update Credential', 'form2sheet') : wp.i18n.__('Save Credential', 'form2sheet'))}</button>
				</div>
			</form>
			`
		);
	}

	function renderHeaderOptionsCheckboxes(opts) {
		const o = opts || {};
		return `
			<div style="display:flex;gap:16px;flex-wrap:wrap;">
				<label class="f2s-checkbox-row" style="margin-bottom:0;">
					<input type="checkbox" class="f2s-hdr-opt" data-opt="freeze_header" ${o.freeze_header ? 'checked' : ''}>
					<span>${esc(wp.i18n.__("Freeze Header Row", "form2sheet"))}</span>
				</label>
				<label class="f2s-checkbox-row" style="margin-bottom:0;">
					<input type="checkbox" class="f2s-hdr-opt" data-opt="bold_header" ${o.bold_header ? 'checked' : ''}>
					<span>${esc(wp.i18n.__("Bold Header", "form2sheet"))}</span>
				</label>
				<label class="f2s-checkbox-row" style="margin-bottom:0;">
					<input type="checkbox" class="f2s-hdr-opt" data-opt="header_bg" ${o.header_bg ? 'checked' : ''}>
					<span>${esc(wp.i18n.__("Header Background Fill", "form2sheet"))}</span>
				</label>
				<label class="f2s-checkbox-row" style="margin-bottom:0;">
					<input type="checkbox" class="f2s-hdr-opt" data-opt="auto_resize" ${o.auto_resize ? 'checked' : ''}>
					<span>${esc(wp.i18n.__("Auto-Resize Columns", "form2sheet"))}</span>
				</label>
				<label class="f2s-checkbox-row" style="margin-bottom:0;">
					<input type="checkbox" class="f2s-hdr-opt" data-opt="insert_above" ${o.insert_above ? 'checked' : ''}>
					<span>${esc(wp.i18n.__("Insert Above Existing Data", "form2sheet"))}</span>
				</label>
			</div>
		`;
	}

	function loadingCardHtml(text) {
		return `<div class="f2s-card"><div style="display:flex;align-items:center;gap:10px;color:#475569;font-size:13.5px;"><span class="f2s-spinner" aria-hidden="true"></span><span>${esc(text)}</span></div></div>`;
	}

	const DATE_FORMAT_OPTIONS = [
		{ value: 'd/m/Y h:i:s A', label: 'd/m/Y h:i:s A (14/12/2026 03:45:10 PM)' },
		{ value: 'd-m-Y h:i:s A', label: 'd-m-Y h:i:s A (14-12-2026 03:45:10 PM)' },
		{ value: 'd/m/Y H:i:s', label: 'd/m/Y H:i:s (14/12/2026 15:45:10)' },
		{ value: 'd-m-Y H:i:s', label: 'd-m-Y H:i:s (14-12-2026 15:45:10)' },
		{ value: 'm/d/Y h:i:s A', label: 'm/d/Y h:i:s A (12/14/2026 03:45:10 PM)' },
		{ value: 'm/d/Y H:i:s', label: 'm/d/Y H:i:s (12/14/2026 15:45:10)' },
		{ value: 'Y-m-d H:i:s', label: 'Y-m-d H:i:s (2026-12-14 15:45:10)' },
		{ value: 'Y-m-d h:i:s A', label: 'Y-m-d h:i:s A (2026-12-14 03:45:10 PM)' },
		{ value: 'M j, Y g:i A', label: 'M j, Y g:i A (Dec 14, 2026 3:45 PM)' },
		{ value: 'F j, Y g:i A', label: 'F j, Y g:i A (December 14, 2026 3:45 PM)' },
		{ value: 'd/m/Y', label: 'd/m/Y (14/12/2026 — Date Only)' },
		{ value: 'd-m-Y', label: 'd-m-Y (14-12-2026 — Date Only)' },
		{ value: 'm/d/Y', label: 'm/d/Y (12/14/2026 — Date Only)' },
		{ value: 'Y-m-d', label: 'Y-m-d (2026-12-14 — Date Only)' },
	];

	function renderDateFormatSelect(id, currentValue, includeInherit = false) {
		const val = String(currentValue || '');
		const hasMatch = DATE_FORMAT_OPTIONS.some((o) => o.value === val);
		const isCustom = val !== '' && !hasMatch;
		return `
			<select id="${esc(id)}" class="f2s-select f2s-date-fmt-select" data-custom-target="${esc(id)}-custom">
				${includeInherit ? `<option value="" ${val === '' ? 'selected' : ''}>${esc(wp.i18n.__("Use Global Setting", "form2sheet"))}</option>` : ''}
				${DATE_FORMAT_OPTIONS.map((o) => `<option value="${esc(o.value)}" ${val === o.value ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}
				<option value="__custom__" ${isCustom ? 'selected' : ''}>${esc(wp.i18n.__("Custom Format…", "form2sheet"))}</option>
			</select>
			<input type="text" id="${esc(id)}-custom" class="f2s-input f2s-date-fmt-custom ${isCustom ? '' : 'f2s-hidden'}" style="margin-top:6px;" value="${esc(isCustom ? val : '')}" placeholder="${esc(wp.i18n.__("e.g. d/m/Y H:i or j M Y", "form2sheet"))}" aria-label="${esc(wp.i18n.__("Custom PHP date format", "form2sheet"))}">
		`;
	}

	function openCustomHeaderModal(editIdx = null) {
		const isEdit = editIdx !== null && state.wizard.field_mapping[editIdx];
		const existingName = isEdit ? (state.wizard.field_mapping[editIdx].sheet_header || '') : '';
		openModal(
			isEdit ? wp.i18n.__('Edit Sheet Header', 'form2sheet') : wp.i18n.__('Add Custom Sheet Header', 'form2sheet'),
			`
			<input type="hidden" id="f2s-custom-header-idx" value="${isEdit ? esc(editIdx) : ''}">
			<div class="f2s-field">
				<label class="f2s-label" for="f2s-custom-header-name">${esc(wp.i18n.__("Header Name", "form2sheet"))}</label>
				<input type="text" id="f2s-custom-header-name" class="f2s-input" value="${esc(existingName)}" placeholder="${esc(wp.i18n.__("e.g. Lead Source or utm_campaign", "form2sheet"))}">
				<p class="f2s-help">${esc(wp.i18n.__('Letters (A-Z), numbers (0-9), spaces, dashes (-), and underscores (_) are allowed.', 'form2sheet'))}</p>
			</div>
			<button type="button" class="f2s-btn f2s-btn-primary" id="f2s-confirm-custom-header">${esc(isEdit ? wp.i18n.__('Update Header in Google Sheet', 'form2sheet') : wp.i18n.__('Add Header to Google Sheet', 'form2sheet'))}</button>
			`
		);
	}

	function isLogsTabEnabled() {
		const gen = (state.dashboard && state.dashboard.general) || {};
		return gen.show_sync_logs_tab === undefined || Number(gen.show_sync_logs_tab) === 1;
	}

	function syncLogsTabVisibility() {
		const logsBtn = document.querySelector('.f2s-nav-tab[data-tab="logs"]');
		if (!logsBtn) return;
		const enabled = isLogsTabEnabled();
		logsBtn.classList.toggle('f2s-hidden', !enabled);
		if (!enabled && state.activeTab === 'logs') {
			switchTab('dashboard');
		}
	}

	function getEnabledModules() {
		return ((state.dashboard && state.dashboard.modules) || []).filter((m) => m.enabled);
	}

	function clearIntegrationFilter() {
		state.integrationsFilterFormId = 0;
		state.integrationsFilterSource = '';
		try {
			const url = new URL(window.location.href);
			if (url.searchParams.has('source') || url.searchParams.has('form_id')) {
				url.searchParams.delete('source');
				url.searchParams.delete('form_id');
				window.history.replaceState({}, '', url.toString());
			}
		} catch (_) { }
	}

	function switchTab(tab) {
		if (tab === 'logs' && state.dashboard && !isLogsTabEnabled()) {
			tab = 'dashboard';
		}
		if (!validTabs.includes(tab)) tab = 'dashboard';
		state.activeTab = tab;
		try { sessionStorage.setItem('f2s_active_tab', tab); } catch (_) { }

		document.querySelectorAll('.f2s-nav-tab').forEach((btn) => {
			const active = btn.dataset.tab === tab;
			btn.classList.toggle('is-active', active);
			btn.setAttribute('aria-selected', active ? 'true' : 'false');
		});

		document.querySelectorAll('.f2s-panel').forEach((panel) => {
			panel.classList.toggle('is-active', panel.id === `f2s-panel-${tab}`);
		});

		if (tab === 'dashboard') renderDashboard();
		if (tab === 'integrations') renderIntegrations();
		if (tab === 'wizard') renderWizard();
		if (tab === 'modules') renderModules();
		if (tab === 'logs') loadLogs(1);
		if (tab === 'settings') renderSettings();
		if (tab === 'docs') renderDocs();
	}

	async function refreshDashboard(silent = false) {
		try {
			const data = await api('f2s_get_dashboard_data');
			state.dashboard = data;
			syncLogsTabVisibility();

			const failBadge = document.getElementById('f2s-nav-fail-badge');
			if (failBadge) {
				const failed = data.stats ? Number(data.stats.total_failed) : 0;
				failBadge.textContent = failed;
				failBadge.classList.toggle('f2s-hidden', failed <= 0);
			}

			if (data.needs_onboarding && !state.onboardingShown) {
				state.onboardingShown = true;
				openOnboardingModal();
			}

			if (state.activeTab === 'dashboard') renderDashboard();
			if (state.activeTab === 'integrations') renderIntegrations();
			if (state.activeTab === 'wizard') renderWizard();
			if (state.activeTab === 'modules') renderModules();
			if (state.activeTab === 'settings') renderSettings();
			if (state.activeTab === 'docs') renderDocs();
		} catch (err) {
			if (!silent) toast(err.message, 'error');
		}
	}

	async function ensureFormsLoaded(sourcePlugin, force = false) {
		if (!sourcePlugin) return [];
		if (!force && state.formsBySource[sourcePlugin]) return state.formsBySource[sourcePlugin];
		const data = await api('f2s_get_forms', { source_plugin: sourcePlugin });
		state.formsBySource[sourcePlugin] = data.forms || [];
		return state.formsBySource[sourcePlugin];
	}

	function openOnboardingModal() {
		const modules = ((state.dashboard && state.dashboard.modules) || []).filter((m) => m.available && m.installed);
		if (!modules.length) return;

		openModal(wp.i18n.__("Welcome to Form2Sheet — Choose Active Form Plugins", "form2sheet"), `
			<p style="margin-top:0;color:#475569;font-size:13.5px;">
				We detected multiple supported form plugins on your site. Select which ones you want to enable for Google Sheets sync (unused modules stay completely unloaded for maximum speed).
			</p>
			<div style="display:flex;flex-direction:column;gap:10px;margin:16px 0;">
				${modules.map((m) => `
					<label class="f2s-account-row" style="cursor:pointer;margin-bottom:0;">
						<div>
							<div style="font-weight:700;font-size:14px;">${esc(m.label)}</div>
							<div style="font-size:12px;color:#64748b;">${esc(m.form_count)} form(s) detected</div>
						</div>
						<input type="checkbox" class="f2s-onboard-module" value="${esc(m.slug)}" ${m.enabled ? 'checked' : ''}>
					</label>
				`).join('')}
			</div>
			<div style="display:flex;justify-content:flex-end;gap:8px;">
				<button type="button" class="f2s-btn f2s-btn-primary" id="f2s-save-onboarding">${esc(wp.i18n.__("Save & Continue", "form2sheet"))}</button>
			</div>
		`);
	}

	/* ======================================================================
	   TAB 1: Dashboard
	   ====================================================================== */
	function renderDashboard() {
		const el = document.getElementById('f2s-panel-dashboard');
		const d = state.dashboard;
		if (!d) {
			el.innerHTML = loadingCardHtml(wp.i18n.__("Loading dashboard…", "form2sheet"));
			return;
		}

		const s = d.stats;
		const enabledModules = getEnabledModules();
		const noModulesWarning = enabledModules.length === 0
			? `<div class="f2s-alert f2s-alert-warning">
				<div>
					<strong>${esc(wp.i18n.__("No form plugin modules enabled:", "form2sheet"))}</strong> Enable Gravity Forms, Fluent Forms, or Contact Form 7 in Modules to start syncing.
					<div style="margin-top:8px;"><button type="button" class="f2s-btn f2s-btn-primary f2s-btn-sm" data-goto="modules">${esc(wp.i18n.__("Configure Modules", "form2sheet"))}</button></div>
				</div>
			</div>`
			: '';

		const oauthWarning = !d.oauth_config.is_configured || d.accounts.length === 0
			? `<div class="f2s-alert f2s-alert-info">
				<div>
					<strong>${esc(wp.i18n.__("Get started in 2 minutes:", "form2sheet"))}</strong> Connect your Google account in Settings, then launch the Setup Wizard to map any form to Google Sheets.
					<div style="margin-top:8px;">
						<button type="button" class="f2s-btn f2s-btn-primary f2s-btn-sm" data-goto="settings">${esc(wp.i18n.__("Configure Google OAuth", "form2sheet"))}</button>
					</div>
				</div>
			</div>`
			: '';

		el.innerHTML = `
			${noModulesWarning}
			${oauthWarning}
			<div class="f2s-kpi-grid">
				<div class="f2s-kpi-card">
					<div>
						<div class="f2s-kpi-label">${esc(wp.i18n.__("Total Synced Rows", "form2sheet"))}</div>
						<div class="f2s-kpi-value">${esc(s.total_synced.toLocaleString())}</div>
						<div class="f2s-kpi-meta">${esc(s.total_pending)} pending in queue</div>
					</div>
					<span class="f2s-badge f2s-badge-success">${esc(wp.i18n.__("Live", "form2sheet"))}</span>
				</div>
				<div class="f2s-kpi-card">
					<div>
						<div class="f2s-kpi-label">${esc(wp.i18n.__("Active Integrations", "form2sheet"))}</div>
						<div class="f2s-kpi-value">${esc(s.active_feeds)}</div>
						<div class="f2s-kpi-meta">${esc(s.total_feeds)} total configured</div>
					</div>
					<span class="f2s-badge f2s-badge-info">${esc(wp.i18n.sprintf(wp.i18n._n('%s Module', '%s Modules', enabledModules.length, 'form2sheet'), enabledModules.length))}</span>
				</div>
				<div class="f2s-kpi-card">
					<div>
						<div class="f2s-kpi-label">${esc(wp.i18n.__("Sync Success Rate", "form2sheet"))}</div>
						<div class="f2s-kpi-value">${esc(s.success_rate)}%</div>
						<div class="f2s-kpi-meta">${esc(wp.i18n.sprintf(wp.i18n._n('%s failed delivery', '%s failed deliveries', s.total_failed, 'form2sheet'), s.total_failed))}</div>
					</div>
					<span class="f2s-badge ${s.total_failed > 0 ? 'f2s-badge-warning' : 'f2s-badge-success'}">${esc(s.total_failed > 0 ? wp.i18n.__('Attention', 'form2sheet') : wp.i18n.__('Healthy', 'form2sheet'))}</span>
				</div>
				<div class="f2s-kpi-card">
					<div>
						<div class="f2s-kpi-label">${esc(wp.i18n.__("Google Accounts", "form2sheet"))}</div>
						<div class="f2s-kpi-value">${esc(d.accounts.length)}</div>
						<div class="f2s-kpi-meta">${d.accounts.length ? esc(d.accounts[0].email) : 'Not connected'}</div>
					</div>
					<span class="f2s-badge ${d.accounts.length ? 'f2s-badge-success' : 'f2s-badge-neutral'}">${d.accounts.length ? 'Connected' : 'Setup'}</span>
				</div>
			</div>

			<div class="f2s-grid-golden">
				<div class="f2s-card">
					<div class="f2s-card-header">
						<div>
							<h2 class="f2s-card-title">${esc(wp.i18n.__("14-Day Sync Activity", "form2sheet"))}</h2>
							<p class="f2s-card-sub">${esc(wp.i18n.__("Daily synced vs. failed entries across all enabled form plugins", "form2sheet"))}</p>
						</div>
					</div>
					<div class="f2s-chart-box">
						${buildActivityChartSvg(d.activity_series)}
					</div>
				</div>

				<div class="f2s-card">
					<div class="f2s-card-header">
						<div>
							<h2 class="f2s-card-title">${esc(wp.i18n.__("Available Forms", "form2sheet"))}</h2>
							<p class="f2s-card-sub">${esc((d.forms_summary || []).length)} forms across active modules</p>
						</div>
						<button type="button" class="f2s-btn f2s-btn-sm" data-goto="modules">${esc(wp.i18n.__("Modules", "form2sheet"))}</button>
					</div>
					${renderFormsSummaryList(d.forms_summary || [])}
				</div>
			</div>

			<div class="f2s-card">
				<div class="f2s-card-header">
					<div>
						<h2 class="f2s-card-title">${esc(wp.i18n.__("Recent Sync Activity", "form2sheet"))}</h2>
						<p class="f2s-card-sub">${esc(wp.i18n.__("Latest real-time & background queue events", "form2sheet"))}</p>
					</div>
					${isLogsTabEnabled() ? `<button type="button" class="f2s-btn f2s-btn-sm" data-goto="logs">${esc(wp.i18n.__("View All Logs", "form2sheet"))}</button>` : ''}
				</div>
				${renderRecentLogsTable(d.recent_logs)}
			</div>
		`;
	}

	function buildActivityChartSvg(series) {
		if (!series || !series.length) return '';
		const rawMax = Math.max(1, ...series.map((d) => Math.max(d.synced, d.failed)));
		const maxVal = rawMax <= 4 ? 4 : Math.ceil(rawMax * 1.15);
		const width = 620;
		const height = 210;
		const padLeft = 36;
		const padRight = 26;
		const padTop = 14;
		const padBottom = 28;
		const chartW = width - padLeft - padRight;
		const chartH = height - padTop - padBottom;
		const stepX = series.length > 1 ? chartW / (series.length - 1) : chartW;

		const gridTicks = [0, 0.25, 0.5, 0.75, 1];
		const gridHtml = gridTicks.map((t) => {
			const y = padTop + chartH - (t * chartH);
			const val = Math.round(t * maxVal);
			return `
				<line x1="${padLeft}" y1="${y.toFixed(1)}" x2="${width - padRight}" y2="${y.toFixed(1)}" stroke="#e2e8f0" stroke-width="1" ${t > 0 ? 'stroke-dasharray="3 3"' : ''}/>
				<text x="${padLeft - 8}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" font-size="10.5" fill="#94a3b8">${val}</text>
			`;
		}).join('');

		const syncedPts = series.map((item, idx) => ({
			x: padLeft + (idx * stepX),
			y: padTop + chartH - ((item.synced / maxVal) * chartH),
			item,
		}));
		const failedPts = series.map((item, idx) => ({
			x: padLeft + (idx * stepX),
			y: padTop + chartH - ((item.failed / maxVal) * chartH),
			item,
		}));

		const syncedLine = syncedPts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
		const syncedArea = `${padLeft},${padTop + chartH} ${syncedLine} ${(padLeft + (series.length - 1) * stepX).toFixed(1)},${padTop + chartH}`;
		const failedLine = failedPts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

		const labelsAndDots = syncedPts.map((p, idx) => {
			const showLabel = idx % 2 === 0 || idx === series.length - 1;
			const fp = failedPts[idx];
			return `
				<g>
					<title>${esc(wp.i18n.sprintf(wp.i18n.__('%1$s: %2$s synced, %3$s failed', 'form2sheet'), p.item.label, p.item.synced, p.item.failed))}</title>
					${showLabel ? `<text x="${p.x.toFixed(1)}" y="${height - 7}" text-anchor="middle" font-size="10.5" fill="#64748b">${esc(p.item.label)}</text>` : ''}
					<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${p.item.synced > 0 ? 4 : 2.5}" fill="${p.item.synced > 0 ? '#059669' : '#cbd5e1'}" stroke="#ffffff" stroke-width="1.5"/>
					${p.item.failed > 0 ? `<circle cx="${fp.x.toFixed(1)}" cy="${fp.y.toFixed(1)}" r="3.5" fill="#ef4444" stroke="#ffffff" stroke-width="1.5"/>` : ''}
				</g>
			`;
		}).join('');

		return `
			<svg viewBox="0 0 ${width} ${height}" style="width:100%;height:auto;display:block;" role="img" aria-label="${esc(wp.i18n.__("14-day sync activity chart", "form2sheet"))}">
				<defs>
					<linearGradient id="f2sSyncedGrad" x1="0" y1="0" x2="0" y2="1">
						<stop offset="0%" stop-color="#10b981" stop-opacity="0.28"/>
						<stop offset="100%" stop-color="#10b981" stop-opacity="0.02"/>
					</linearGradient>
				</defs>
				${gridHtml}
				<polygon points="${syncedArea}" fill="url(#f2sSyncedGrad)"/>
				<polyline fill="none" stroke="#059669" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" points="${syncedLine}"/>
				<polyline fill="none" stroke="#ef4444" stroke-width="1.75" stroke-dasharray="4 3" stroke-linecap="round" stroke-linejoin="round" points="${failedLine}"/>
				${labelsAndDots}
			</svg>
		`;
	}

	function renderFormsSummaryList(forms) {
		if (!forms.length) {
			return `<p class="f2s-help">${esc(wp.i18n.__("No active forms found in enabled modules.", "form2sheet"))}</p>`;
		}
		return `
			<div class="f2s-forms-scroll">
				${forms.map((f) => `
					<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border:1px solid #e2e8f0;border-radius:8px;">
						<div style="min-width:0;">
							<div style="font-weight:600;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(f.title)}</div>
							<div style="font-size:11.5px;color:#64748b;display:flex;align-items:center;gap:6px;margin-top:2px;">
								<span class="f2s-badge f2s-badge-neutral">${esc(f.source_label)}</span>
								<span>#${esc(f.id)} · ${esc(f.entries)} entries</span>
							</div>
						</div>
						${f.active_feeds > 0
							? `<span class="f2s-badge f2s-badge-success">Synced (${esc(f.active_feeds)})</span>`
							: `<button type="button" class="f2s-btn f2s-btn-xs f2s-connect-form-btn" data-source="${esc(f.source)}" data-form-id="${esc(f.id)}">${esc(wp.i18n.__("Connect", "form2sheet"))}</button>`}
					</div>
				`).join('')}
			</div>
		`;
	}

	function renderRecentLogsTable(logs) {
		if (!logs || !logs.length) {
			return `<div class="f2s-empty" style="padding:20px;"><p style="margin:0;">${esc(wp.i18n.__("No sync events recorded yet.", "form2sheet"))}</p></div>`;
		}
		return `
			<div class="f2s-table-wrap">
				<table class="f2s-table">
					<thead>
						<tr>
							<th>${esc(wp.i18n.__("Status", "form2sheet"))}</th>
							<th>${esc(wp.i18n.__("Integration", "form2sheet"))}</th>
							<th>${esc(wp.i18n.__("Entry", "form2sheet"))}</th>
							<th>${esc(wp.i18n.__("Sheet Row", "form2sheet"))}</th>
							<th>${esc(wp.i18n.__("Message", "form2sheet"))}</th>
							<th>${esc(wp.i18n.__("Time", "form2sheet"))}</th>
						</tr>
					</thead>
					<tbody>
						${logs.map((l) => `
							<tr>
								<td><span class="f2s-badge f2s-badge-${l.status === 'synced' ? 'success' : (l.status === 'failed' ? 'danger' : 'warning')}">${esc(l.status)}</span></td>
								<td><strong>${esc(l.feed_name || 'Feed #' + l.feed_id)}</strong></td>
								<td>#${esc(l.entry_id)}</td>
				<td>${l.row_number > 0 ? esc(wp.i18n.sprintf(wp.i18n.__('Row %s', 'form2sheet'), l.row_number)) : '—'}</td>
								<td style="max-width:340px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" title="${esc(l.response_message)}">${esc(l.response_message)}</td>
								<td style="color:#64748b;">${esc(l.duration_ms)} ms</td>
							</tr>
						`).join('')}
					</tbody>
				</table>
			</div>
		`;
	}

	/* ======================================================================
	   TAB 2: Integrations
	   ====================================================================== */
	function renderIntegrations() {
		const el = document.getElementById('f2s-panel-integrations');
		if (!state.dashboard) {
			el.innerHTML = loadingCardHtml(wp.i18n.__("Loading integrations…", "form2sheet"));
			return;
		}

		const allFeeds = state.dashboard.feeds || [];
		const filterFormId = Number(state.integrationsFilterFormId) || 0;
		const filterSource = state.integrationsFilterSource || '';
		const feeds = filterFormId
			? allFeeds.filter((f) => Number(f.form_id) === filterFormId && (!filterSource || f.source_plugin === filterSource))
			: allFeeds;

		if (!allFeeds.length) {
			el.innerHTML = `
				<div class="f2s-card">
					<div class="f2s-empty">
						<h3>${esc(wp.i18n.__("No Form Integrations Yet", "form2sheet"))}</h3>
						<p>${esc(wp.i18n.__("Connect any Gravity Form or Fluent Form to Google Sheets in under 60 seconds using our guided wizard.", "form2sheet"))}</p>
						<button type="button" class="f2s-btn f2s-btn-primary" id="f2s-start-first-wizard">${esc(wp.i18n.__("Launch Setup Wizard", "form2sheet"))}</button>
					</div>
				</div>
			`;
			return;
		}

		if (filterFormId && !feeds.length) {
			el.innerHTML = `
				<div class="f2s-card">
					<div class="f2s-empty">
						<h3>${esc(wp.i18n.sprintf(wp.i18n.__('No Integrations for Form #%s', 'form2sheet'), filterFormId))}</h3>
						<p>${esc(wp.i18n.__("This form does not have a Google Sheets integration yet.", "form2sheet"))}</p>
						<div style="display:inline-flex;gap:8px;flex-wrap:wrap;justify-content:center;">
							<button type="button" class="f2s-btn" id="f2s-clear-feed-filter">${esc(wp.i18n.sprintf(wp.i18n.__('Show All Integrations (%s)', 'form2sheet'), allFeeds.length))}</button>
							<button type="button" class="f2s-btn f2s-btn-primary" id="f2s-new-feed-btn">${esc(wp.i18n.__('+ New Integration', 'form2sheet'))}</button>
						</div>
					</div>
				</div>
			`;
			return;
		}

		el.innerHTML = `
			<div class="f2s-card">
				<div class="f2s-card-header">
					<div>
						<h2 class="f2s-card-title">${esc(wp.i18n.sprintf(wp.i18n.__('Form Integrations (%s)', 'form2sheet'), feeds.length))}</h2>
						<p class="f2s-card-sub">${filterFormId ? `${esc(wp.i18n.sprintf(wp.i18n.__('Filtered to Form #%s ·', 'form2sheet'), filterFormId))} ` : ''}${esc(wp.i18n.__('Manage active form-to-Google-Sheets mappings', 'form2sheet'))}</p>
					</div>
					${filterFormId ? `<button type="button" class="f2s-btn f2s-btn-sm" id="f2s-clear-feed-filter">${esc(wp.i18n.sprintf(wp.i18n.__('Show All (%s)', 'form2sheet'), allFeeds.length))}</button>` : ''}
				</div>
				<div class="f2s-table-wrap is-actions-wrap">
					<table class="f2s-table">
						<thead>
							<tr>
								<th>${esc(wp.i18n.__("Active", "form2sheet"))}</th>
								<th>${esc(wp.i18n.__("Integration Name", "form2sheet"))}</th>
								<th>${esc(wp.i18n.__("Source Form", "form2sheet"))}</th>
								<th>${esc(wp.i18n.__("Configuration", "form2sheet"))}</th>
								<th>${esc(wp.i18n.__("Last Sync", "form2sheet"))}</th>
								<th style="text-align:right;">${esc(wp.i18n.__("Actions", "form2sheet"))}</th>
							</tr>
						</thead>
						<tbody>
							${feeds.map((f) => {
			const fSettings = f.settings || {};
			const hasGid = fSettings.sheet_gid !== undefined && fSettings.sheet_gid !== '' && fSettings.sheet_gid !== null;
			const sheetUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(f.spreadsheet_id)}/edit${hasGid ? `#gid=${encodeURIComponent(fSettings.sheet_gid)}` : ''}`;
			const fLogic = f.conditional_logic || {};
			const syncLabel = fSettings.sync_mode === 'background' ? 'Background' : (fSettings.sync_mode === 'realtime' ? 'Real-Time' : 'Global Sync');
			const dupLabel = fSettings.duplicate_mode === 'skip' ? 'Skip Dup' : (fSettings.duplicate_mode === 'update' ? 'Update Dup' : 'Allow Dup');
			const logicRules = Array.isArray(fLogic.rules) ? fLogic.rules.length : 0;
			const logicActive = Boolean(fLogic.enabled && logicRules > 0);
			const entryCount = Number(f.entry_count ?? 0);
			const entryLabel = wp.i18n.sprintf(wp.i18n._n('%s entry', '%s entries', entryCount, 'form2sheet'), entryCount);
			const fullSheetTitle = f.spreadsheet_name || 'Google Sheet';
			const shortSheetTitle = fullSheetTitle.length > 20 ? `${fullSheetTitle.slice(0, 20)}…` : fullSheetTitle;
			return `
								<tr>
									<td>
						<label class="f2s-switch" aria-label="${esc(wp.i18n.sprintf(wp.i18n.__('Toggle %s', 'form2sheet'), f.name))}">
											<input type="checkbox" class="f2s-toggle-feed" data-id="${esc(f.id)}" ${f.is_active ? 'checked' : ''}>
											<span class="f2s-slider"></span>
										</label>
									</td>
									<td>
										<strong>${esc(f.name)}</strong>
						<div style="font-size:12px;color:#64748b;">${esc(wp.i18n.sprintf(wp.i18n._n('%s column mapped', '%s columns mapped', (f.field_mapping || []).filter((m) => m.source_key).length, 'form2sheet'), (f.field_mapping || []).filter((m) => m.source_key).length))}</div>
									</td>
									<td>
										<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:5px;line-height:1.35;">
											<span style="display:inline-flex;align-items:center;color:#64748b;font-size:12px;font-weight:600;line-height:1.35;">#${esc(f.form_id)}</span>
											${f.form_edit_url
							? `<a href="${esc(f.form_edit_url)}" target="_blank" rel="noopener noreferrer" class="f2s-sheet-link" title="${esc(wp.i18n.sprintf(wp.i18n.__('Open form in %s', 'form2sheet'), f.source_label || f.source_plugin))}"><span>${esc(f.form_title)}</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg></a>`
												: `<strong>${esc(f.form_title)}</strong>`}
										</div>
										<div class="f2s-config-meta">
											<span style="color:#64748b;font-weight:500;">${esc(f.source_label || f.source_plugin)}</span>
											<span class="f2s-meta-sep">•</span>
											${f.form_entries_url
								? `<a href="${esc(f.form_entries_url)}" target="_blank" rel="noopener noreferrer" class="f2s-sheet-link" style="font-size:12px;" title="${esc(wp.i18n.sprintf(wp.i18n.__('View entries for %s', 'form2sheet'), f.form_title))}">${esc(entryLabel)}</a>`
												: `<span>${esc(entryLabel)}</span>`}
										</div>
									</td>
									<td>
										<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:5px;">
											<a href="${esc(sheetUrl)}" target="_blank" rel="noopener noreferrer" class="f2s-sheet-link" title="${esc(fullSheetTitle)}">
												<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 9h18"/><path d="M9 21V9"/></svg>
												<span>${esc(shortSheetTitle)}</span>
											</a>
											<span class="f2s-meta-sep">/</span>
											<span style="font-size:12.5px;font-weight:600;color:#334155;">${esc(f.sheet_name)}</span>
										</div>
										<div class="f2s-config-meta">
							<span>${f.account_email ? esc(f.account_email) : `<span style="color:#dc2626;font-weight:600;">${esc(wp.i18n.__('Disconnected', 'form2sheet'))}</span>`}</span>
											<span class="f2s-meta-sep">•</span>
											<span class="f2s-config-popover-wrap">
						<button type="button" class="f2s-config-toggle" aria-expanded="false">${esc(wp.i18n.__('Config ▾', 'form2sheet'))}</button>
												<div class="f2s-config-drawer f2s-hidden" role="dialog" aria-label="${esc(wp.i18n.__("Integration configuration", "form2sheet"))}">
													<div class="f2s-config-drawer-row">
														<span class="f2s-config-drawer-label">${esc(wp.i18n.__("Sync Mode", "form2sheet"))}</span>
														<span class="f2s-config-drawer-val">${esc(syncLabel)}</span>
													</div>
													<div class="f2s-config-drawer-row">
														<span class="f2s-config-drawer-label">${esc(wp.i18n.__("Duplicates", "form2sheet"))}</span>
														<span class="f2s-config-drawer-val" style="${fSettings.duplicate_mode && fSettings.duplicate_mode !== 'allow' ? 'color:#b45309;' : ''}">${esc(dupLabel)}</span>
													</div>
													<div class="f2s-config-drawer-row">
														<span class="f2s-config-drawer-label">${esc(wp.i18n.__("Conditional Logic", "form2sheet"))}</span>
										<span class="f2s-config-drawer-val" style="${logicActive ? 'color:#047857;' : ''}">${logicActive ? esc(wp.i18n.sprintf(wp.i18n.__('Active (%s)', 'form2sheet'), logicRules)) : esc(wp.i18n.__('Off', 'form2sheet'))}</span>
													</div>
												</div>
											</span>
										</div>
									</td>
									<td>
										${f.last_synced_at
					? `<span class="f2s-badge f2s-badge-success">${esc(f.last_synced_display || f.last_synced_at)}</span>`
					: `<span class="f2s-badge f2s-badge-neutral">${esc(wp.i18n.__("Never", "form2sheet"))}</span>`}
									</td>
									<td style="text-align:right;">
										<div style="display:inline-flex;gap:6px;align-items:center;">
											<button type="button" class="f2s-btn f2s-btn-sm f2s-edit-feed" data-id="${esc(f.id)}">${esc(wp.i18n.__("Edit", "form2sheet"))}</button>
											<button type="button" class="f2s-btn f2s-btn-sm f2s-manual-sync" data-id="${esc(f.id)}">${esc(wp.i18n.__("Sync Entries", "form2sheet"))}</button>
											<div class="f2s-dropdown">
												<button type="button" class="f2s-btn f2s-btn-sm f2s-dropdown-toggle" aria-expanded="false" aria-label="${esc(wp.i18n.__("More actions", "form2sheet"))}">⋯</button>
												<div class="f2s-dropdown-menu">
													<button type="button" class="f2s-dropdown-item f2s-freeze-header" data-id="${esc(f.id)}">${esc(wp.i18n.__("Add & Freeze Header Row", "form2sheet"))}</button>
													<button type="button" class="f2s-dropdown-item f2s-test-feed" data-id="${esc(f.id)}">${esc(wp.i18n.__("Send Test Row", "form2sheet"))}</button>
													<button type="button" class="f2s-dropdown-item is-danger f2s-delete-feed" data-id="${esc(f.id)}">${esc(wp.i18n.__("Delete Integration", "form2sheet"))}</button>
												</div>
											</div>
										</div>
									</td>
								</tr>`;
		}).join('')}
						</tbody>
					</table>
				</div>
			</div>
		`;
	}

	/* ======================================================================
	   TAB 3: 5-Step Setup Wizard
	   ====================================================================== */
	async function renderWizard() {
		const el = document.getElementById('f2s-panel-wizard');
		if (!state.dashboard) {
			el.innerHTML = loadingCardHtml(wp.i18n.__("Loading workspace…", "form2sheet"));
			return;
		}

		const w = state.wizard;
		const accounts = state.dashboard.accounts || [];
		const enabledModules = getEnabledModules();

		if (w.step === 2) {
			if (!w.source_plugin || !enabledModules.some((m) => m.slug === w.source_plugin)) {
				w.source_plugin = enabledModules.length ? enabledModules[0].slug : '';
			}
			if (w.source_plugin && !state.formsBySource[w.source_plugin]) {
				el.innerHTML = loadingCardHtml(wp.i18n.__("Loading forms…", "form2sheet"));
				await ensureFormsLoaded(w.source_plugin).catch(() => { });
			}
		}

		const steps = [
			{ n: 1, label: 'Account' },
			{ n: 2, label: 'Source & Form' },
			{ n: 3, label: 'Sheet & Tab' },
			{ n: 4, label: 'Column Mapping' },
			{ n: 5, label: 'Activate' },
		];

		const stepperHtml = `
			<div class="f2s-stepper">
				${steps.map((s, idx) => `
					<div class="f2s-step ${w.step === s.n ? 'is-active' : (w.step > s.n ? 'is-done' : '')}">
						<span class="f2s-step-num">${w.step > s.n ? '✓' : s.n}</span>
						<span>${esc(s.label)}</span>
					</div>
					${idx < steps.length - 1 ? `<div class="f2s-step-line"></div>` : ''}
				`).join('')}
			</div>
		`;

		let bodyHtml = '';

		if (w.step === 1) {
			if (w.account_id && !accounts.some((a) => Number(a.id) === Number(w.account_id))) {
				w.account_id = 0;
			}
			if (!w.account_id && accounts.length === 1) {
				w.account_id = Number(accounts[0].id);
			}
			const oauthReady = state.dashboard && state.dashboard.oauth_config && state.dashboard.oauth_config.is_configured;
			bodyHtml = `
				<div class="f2s-card-header" style="margin-bottom:14px;">
					<div>
						<h2 class="f2s-card-title" style="margin:0;">${esc(wp.i18n.__("Choose a Google Account", "form2sheet"))}</h2>
						<p class="f2s-card-sub">${esc(wp.i18n.__("Select which Google account owns or has edit access to your target spreadsheet.", "form2sheet"))}</p>
					</div>
					${accounts.length > 0 && oauthReady
						? `<button type="button" class="f2s-btn f2s-btn-sm" id="f2s-wiz-add-account">${esc(wp.i18n.__('+ Add Google Account', 'form2sheet'))}</button>`
						: `<button type="button" class="f2s-btn f2s-btn-sm" data-goto="settings">${esc(wp.i18n.__('+ Add Google Account', 'form2sheet'))}</button>`}
				</div>
				${accounts.length === 0
					? `<div class="f2s-alert f2s-alert-warning">
						<div>
							<strong>${esc(wp.i18n.__("No Google account connected yet.", "form2sheet"))}</strong> ${esc(wp.i18n.__('Configure your OAuth credentials and sign in with Google first.', 'form2sheet'))}
							<div style="margin-top:8px;">
								<button type="button" class="f2s-btn f2s-btn-primary f2s-btn-sm" data-goto="settings">${esc(wp.i18n.__("Connect Google Account", "form2sheet"))}</button>
							</div>
						</div>
					</div>`
					: `<div class="f2s-choice-grid" role="radiogroup" aria-label="${esc(wp.i18n.__("Google Accounts", "form2sheet"))}">
						${accounts.map((a) => {
						const selected = Number(w.account_id) === Number(a.id);
						return `
								<div class="f2s-choice-card ${selected ? 'is-selected' : ''}" data-account-id="${esc(a.id)}" tabindex="0" role="radio" aria-checked="${selected}">
									${a.avatar_url
									? `<img src="${esc(a.avatar_url)}" alt="" class="f2s-avatar">`
									: `<div class="f2s-avatar">${esc((a.display_name || a.email || 'G').charAt(0).toUpperCase())}</div>`}
									<div style="min-width:0;">
										<div style="font-weight:700;font-size:13.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(a.display_name || a.email)}</div>
										<div style="font-size:12px;color:#64748b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(a.email)}</div>
									</div>
								</div>`;
					}).join('')}
					</div>`
				}
			`;
		}

		if (w.step === 2) {
			const formsList = state.formsBySource[w.source_plugin] || [];
			bodyHtml = `
				<div class="f2s-card-header" style="margin-bottom:14px;">
					<div>
						<h2 class="f2s-card-title" style="margin:0;">${esc(wp.i18n.__("Select Form Plugin & Form", "form2sheet"))}</h2>
						<p class="f2s-card-sub">${esc(wp.i18n.__("Choose which form plugin and form will sync automatically to Google Sheets.", "form2sheet"))}</p>
					</div>
					<button type="button" class="f2s-btn f2s-btn-sm" id="f2s-wiz-refresh-forms" ${w.loadingForms ? 'disabled' : ''}>
						${w.loadingForms ? `<span class="f2s-spinner" aria-hidden="true"></span><span>${esc(wp.i18n.__("Refreshing…", "form2sheet"))}</span>` : `<span>${esc(wp.i18n.__("Refresh Forms", "form2sheet"))}</span>`}
					</button>
				</div>
				${enabledModules.length === 0
					? `<div class="f2s-alert f2s-alert-warning"><div><strong>${esc(wp.i18n.__("No active form modules enabled.", "form2sheet"))}</strong> ${esc(wp.i18n.__("Enable Gravity Forms, Fluent Forms, or Contact Form 7 in the Modules tab first.", "form2sheet"))} <button type="button" class="f2s-btn f2s-btn-sm" data-goto="modules" style="margin-left:8px;">${esc(wp.i18n.__("Open Modules", "form2sheet"))}</button></div></div>`
					: `
					<div class="f2s-grid-equal" style="margin-bottom:14px;">
						<div class="f2s-field">
							<label class="f2s-label" for="f2s-wiz-source">${esc(wp.i18n.__("Form Plugin", "form2sheet"))}</label>
							<select id="f2s-wiz-source" class="f2s-select">
								${enabledModules.map((m) => `<option value="${esc(m.slug)}" ${w.source_plugin === m.slug ? 'selected' : ''}>${esc(m.label)} (${esc(m.form_count)} ${Number(m.form_count) === 1 ? 'form' : 'forms'})</option>`).join('')}
							</select>
						</div>
						<div class="f2s-field">
							<label class="f2s-label" for="f2s-wiz-name">${esc(wp.i18n.__("Integration Name", "form2sheet"))} <span style="font-weight:400;color:#64748b;">(Optional)</span></label>
							<input type="text" id="f2s-wiz-name" class="f2s-input" value="${esc(w.name)}" placeholder="${esc(wp.i18n.__("e.g. Contact Form → Leads CRM", "form2sheet"))}">
						</div>
					</div>
					<div class="f2s-field">
						<label class="f2s-label" for="f2s-wiz-form" style="display:flex;align-items:center;gap:8px;">
							<span>${esc(wp.i18n.__("Select Form", "form2sheet"))}</span>
							${w.loadingForms ? `<span style="display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:500;color:#059669;"><span class="f2s-spinner" aria-hidden="true"></span>${esc(wp.i18n.__("Refreshing forms…", "form2sheet"))}</span>` : ''}
						</label>
						<select id="f2s-wiz-form" class="f2s-select" ${w.loadingForms ? 'disabled' : ''}>
							${w.loadingForms
								? `<option value="">${esc(wp.i18n.__("Loading forms…", "form2sheet"))}</option>`
								: `<option value="">${esc(wp.i18n.__('— Select a Form —', 'form2sheet'))}</option>${formsList.map((f) => `<option value="${esc(f.id)}" ${Number(w.form_id) === Number(f.id) ? 'selected' : ''}>${esc(f.title)} (${esc(f.field_count)} ${esc(wp.i18n._n('field', 'fields', Number(f.field_count), 'form2sheet'))} · ${esc(f.entry_count)} ${esc(wp.i18n._n('entry', 'entries', Number(f.entry_count), 'form2sheet'))})</option>`).join('')}`}
						</select>
					</div>
				`}
			`;
		}

		if (w.step === 3) {
			const activeStep3Ws = (w.worksheets || []).find((ws) => ws.title === w.sheet_name && ws.sheet_id !== undefined);
			const step3SheetUrl = w.spreadsheet_id
				? `https://docs.google.com/spreadsheets/d/${encodeURIComponent(w.spreadsheet_id)}/edit${activeStep3Ws ? `#gid=${encodeURIComponent(activeStep3Ws.sheet_id)}` : ''}`
				: '';
			bodyHtml = `
				<div class="f2s-card-header" style="margin-bottom:14px;">
					<div>
						<h2 class="f2s-card-title" style="margin:0;">${esc(wp.i18n.__("Select Spreadsheet & Worksheet", "form2sheet"))}</h2>
						<p class="f2s-card-sub">${esc(wp.i18n.__("Pick an existing Google Sheet or create a new one.", "form2sheet"))}</p>
					</div>
					<div style="display:flex;gap:8px;align-items:center;">
						<button type="button" class="f2s-btn f2s-btn-sm" id="f2s-wiz-refresh-sheets" ${w.loadingSpreadsheets ? 'disabled' : ''}>
							${w.loadingSpreadsheets ? `<span class="f2s-spinner" aria-hidden="true"></span><span>${esc(wp.i18n.__("Refreshing…", "form2sheet"))}</span>` : `<span>${esc(wp.i18n.__("Refresh", "form2sheet"))}</span>`}
						</button>
						<button type="button" class="f2s-btn f2s-btn-primary f2s-btn-sm" id="f2s-wiz-create-sheet-btn">${esc(wp.i18n.__('+ New Spreadsheet', 'form2sheet'))}</button>
					</div>
				</div>
				<div style="display:flex;gap:8px;margin-bottom:16px;">
					<input type="text" id="f2s-wiz-sheet-search" class="f2s-input" value="${esc(w.sheetSearch || '')}" aria-label="${esc(wp.i18n.__("Search Google Drive spreadsheets", "form2sheet"))}" placeholder="${esc(wp.i18n.__("Search Google Drive spreadsheets by name…", "form2sheet"))}">
					<button type="button" class="f2s-btn" id="f2s-wiz-load-sheets" style="white-space:nowrap;">${esc(wp.i18n.__("Search", "form2sheet"))}</button>
				</div>
				<div class="f2s-grid-equal">
					<div class="f2s-field">
						<label class="f2s-label" for="f2s-wiz-spreadsheet" style="display:flex;align-items:center;gap:8px;">
							<span>${esc(wp.i18n.__("Spreadsheet", "form2sheet"))}</span>
							${w.loadingSpreadsheets ? `<span style="display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:500;color:#059669;"><span class="f2s-spinner" aria-hidden="true"></span>${esc(wp.i18n.__("Loading sheets…", "form2sheet"))}</span>` : ''}
						</label>
						<div style="display:flex;gap:8px;align-items:center;">
							<select id="f2s-wiz-spreadsheet" class="f2s-select" style="flex:1;min-width:0;" ${w.loadingSpreadsheets ? 'disabled' : ''}>
								${w.loadingSpreadsheets
									? `<option value="">${esc(wp.i18n.__("Loading spreadsheets…", "form2sheet"))}</option>`
								: `<option value="">${esc(wp.i18n.__('— Select Spreadsheet —', 'form2sheet'))}</option>${w.spreadsheets.map((sp) => `<option value="${esc(sp.id)}" data-name="${esc(sp.name)}" ${w.spreadsheet_id === sp.id ? 'selected' : ''}>${esc(sp.name)}</option>`).join('')}`}
							</select>
							${step3SheetUrl ? `<a href="${esc(step3SheetUrl)}" target="_blank" rel="noopener noreferrer" class="f2s-btn f2s-btn-sm" id="f2s-wiz-open-sheet" title="${esc(wp.i18n.__("Open selected Google Sheet in a new tab", "form2sheet"))}" style="white-space:nowrap;flex-shrink:0;">Open Sheet ↗</a>` : ''}
						</div>
					</div>
					<div class="f2s-field">
						<label class="f2s-label" for="f2s-wiz-worksheet" style="display:flex;align-items:center;gap:8px;">
							<span>${esc(wp.i18n.__("Worksheet (Tab)", "form2sheet"))}</span>
							${w.loadingWorksheets ? `<span style="display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:500;color:#059669;"><span class="f2s-spinner" aria-hidden="true"></span>${esc(wp.i18n.__("Loading tabs…", "form2sheet"))}</span>` : ''}
						</label>
						<select id="f2s-wiz-worksheet" class="f2s-select" ${w.loadingWorksheets || !w.spreadsheet_id ? 'disabled' : ''}>
							${w.loadingWorksheets
								? `<option value="">${esc(wp.i18n.__("Loading worksheet tabs…", "form2sheet"))}</option>`
								: `<option value="">${esc(wp.i18n.__('— Select Worksheet —', 'form2sheet'))}</option>${w.worksheets.map((ws) => `<option value="${esc(ws.title)}" ${w.sheet_name === ws.title ? 'selected' : ''}>${esc(ws.title)}</option>`).join('')}`}
						</select>
					</div>
				</div>
				${w.spreadsheet_id && w.sheet_name
					? `<div style="margin-top:14px;padding:14px 16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;">
						<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:10px;">
							<div>
								<strong style="font-size:13.5px;color:#0f172a;">${esc(wp.i18n.__("Header Row Options (Optional)", "form2sheet"))}</strong>
								<div style="font-size:12px;color:#64748b;">${esc(wp.i18n.__("Write form field labels to Row 1 with your chosen formatting.", "form2sheet"))}</div>
							</div>
							<button type="button" class="f2s-btn f2s-btn-sm" id="f2s-wiz-step3-freeze-header">${esc(wp.i18n.__("Add & Format Header Row", "form2sheet"))}</button>
						</div>
						${renderHeaderOptionsCheckboxes(w.headerOptions)}
					</div>`
					: ''}
			`;
		}

		if (w.step === 4) {
			const mappedCount = (w.field_mapping || []).filter((m) => m.source_key).length;
			const activeWs = (w.worksheets || []).find((ws) => ws.title === w.sheet_name && ws.sheet_id !== undefined);
			const sheetTabUrl = w.spreadsheet_id
				? `https://docs.google.com/spreadsheets/d/${encodeURIComponent(w.spreadsheet_id)}/edit${activeWs ? `#gid=${encodeURIComponent(activeWs.sheet_id)}` : ''}`
				: '';

			bodyHtml = `
				<div class="f2s-card-header" style="margin-bottom:14px;">
					<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
						<h2 class="f2s-card-title" style="margin:0;">${esc(wp.i18n.__("Column Mapping", "form2sheet"))}</h2>
						<span class="f2s-badge f2s-badge-success">${esc(mappedCount)} / ${esc(w.field_mapping.length)} mapped</span>
					</div>
					<div style="display:flex;gap:8px;flex-wrap:wrap;">
						${sheetTabUrl ? `<a href="${esc(sheetTabUrl)}" target="_blank" rel="noopener noreferrer" class="f2s-btn f2s-btn-sm">${esc(wp.i18n.__("Open Google Sheet", "form2sheet"))}</a>` : ''}
						<button type="button" class="f2s-btn f2s-btn-sm" id="f2s-wiz-add-custom-header">${esc(wp.i18n.__('+ Add Custom Header', 'form2sheet'))}</button>
						<button type="button" class="f2s-btn f2s-btn-sm" id="f2s-wiz-auto-headers">${esc(wp.i18n.__("Add & Freeze Header Row", "form2sheet"))}</button>
						<button type="button" class="f2s-btn f2s-btn-sm" id="f2s-wiz-detect-fields">${esc(wp.i18n.__("Detect Form Fields", "form2sheet"))}</button>
						<button type="button" class="f2s-btn f2s-btn-sm" id="f2s-wiz-redetect">${esc(wp.i18n.__("Re-Detect Columns", "form2sheet"))}</button>
					</div>
				</div>
				<div style="margin-bottom:14px;padding:10px 14px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
					<span style="font-size:12px;font-weight:600;color:#475569;">${esc(wp.i18n.__("Header Row Format:", "form2sheet"))}</span>
					${renderHeaderOptionsCheckboxes(w.headerOptions)}
				</div>
				${w.verificationError ? `
					<div class="f2s-alert f2s-alert-error" role="alert" style="margin-bottom:14px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
						<div>
							<strong>${esc(wp.i18n.__("Google Sheet Configuration Changed", "form2sheet"))}</strong>
							<p style="margin:4px 0 0;">${esc(w.verificationError.message)}</p>
						</div>
						<div style="display:flex;gap:8px;flex-shrink:0;">
							${w.verificationError.step === 2 ? `<button type="button" class="f2s-btn f2s-btn-sm f2s-wiz-goto-step" data-step="2">${esc(wp.i18n.__("Go to Step 2 (Source Form)", "form2sheet"))}</button>` : ''}
							${w.verificationError.step === 3 ? `<button type="button" class="f2s-btn f2s-btn-sm f2s-wiz-goto-step" data-step="3">${esc(wp.i18n.__("Go to Step 3 (Sheet & Tab)", "form2sheet"))}</button>` : ''}
							${w.verificationError.step === 4 ? `<button type="button" class="f2s-btn f2s-btn-sm" id="f2s-wiz-redetect-inline">${esc(wp.i18n.__("Re-Detect Columns", "form2sheet"))}</button>` : ''}
						</div>
					</div>
				` : ''}
				${w.field_mapping.length === 0
					? `<div class="f2s-alert f2s-alert-info">
						<div>
							<strong>Row 1 is empty in "${esc(w.sheet_name)}".</strong> ${esc(wp.i18n.__("Click", "form2sheet"))} <strong>${esc(wp.i18n.__("Add & Freeze Header Row", "form2sheet"))}</strong> above to populate column headers from your form automatically.
						</div>
					</div>`
					: `<div class="f2s-table-wrap">
						<table class="f2s-table">
							<thead>
								<tr>
									<th style="width:120px;">${esc(wp.i18n.__("Order / Col", "form2sheet"))}</th>
									<th style="width:260px;">${esc(wp.i18n.__("Sheet Header", "form2sheet"))}</th>
									<th>${esc(wp.i18n.__("Form Field / Value", "form2sheet"))}</th>
								</tr>
							</thead>
							<tbody>
								${w.field_mapping.map((m, idx) => `
									<tr>
										<td>
											<div style="display:flex;align-items:center;gap:4px;">
								<button type="button" class="f2s-btn f2s-btn-xs f2s-col-up" data-idx="${idx}" ${idx === 0 ? 'disabled' : ''} title="${esc(wp.i18n.__('Move left', 'form2sheet'))}" aria-label="${esc(wp.i18n.sprintf(wp.i18n.__('Move column %1$s up', 'form2sheet'), m.column))}">↑</button>
								<button type="button" class="f2s-btn f2s-btn-xs f2s-col-down" data-idx="${idx}" ${idx === w.field_mapping.length - 1 ? 'disabled' : ''} title="${esc(wp.i18n.__('Move right', 'form2sheet'))}" aria-label="${esc(wp.i18n.sprintf(wp.i18n.__('Move column %1$s down', 'form2sheet'), m.column))}">↓</button>
												<span class="f2s-badge f2s-badge-neutral">${esc(m.column)}</span>
											</div>
										</td>
										<td>
											<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
												<strong>${esc(m.sheet_header || '(Empty Header)')}</strong>
												<div style="display:inline-flex;gap:4px;flex-shrink:0;">
								<button type="button" class="f2s-btn f2s-btn-xs f2s-edit-header" data-idx="${idx}" title="${esc(wp.i18n.__('Rename header in Google Sheet', 'form2sheet'))}" aria-label="${esc(wp.i18n.sprintf(wp.i18n.__('Edit header %s', 'form2sheet'), m.column))}">${esc(wp.i18n.__('Edit', 'form2sheet'))}</button>
								<button type="button" class="f2s-btn f2s-btn-danger f2s-btn-xs f2s-del-header" data-idx="${idx}" title="${esc(wp.i18n.__('Delete column from Google Sheet', 'form2sheet'))}" aria-label="${esc(wp.i18n.sprintf(wp.i18n.__('Delete column %s', 'form2sheet'), m.column))}">×</button>
												</div>
											</div>
										</td>
										<td>
							<select id="f2s-map-source-${idx}" name="f2s_map_source[${idx}]" class="f2s-select f2s-map-source" data-idx="${idx}" aria-label="${esc(wp.i18n.sprintf(wp.i18n.__('Map column %s', 'form2sheet'), m.column))}">
												<option value="">${esc(wp.i18n.__('— Do Not Map —', 'form2sheet'))}</option>
												${w.form_fields.map((ff) => `<option value="${esc(ff.key)}" ${m.source_key === ff.key ? 'selected' : ''}>${esc(ff.label)}</option>`).join('')}
											</select>
							<input type="text" id="f2s-map-custom-${idx}" name="f2s_map_custom[${idx}]" class="f2s-input f2s-map-custom ${m.source_key === 'custom_value' ? '' : 'f2s-hidden'}" style="margin-top:6px;" data-idx="${idx}" value="${esc(m.custom_value || '')}" aria-label="${esc(wp.i18n.sprintf(wp.i18n.__('Custom value for column %s', 'form2sheet'), m.column))}" placeholder="${esc(wp.i18n.__('e.g. Lead #{entry_id} from {form_title}', 'form2sheet'))}">
										</td>
									</tr>
								`).join('')}
							</tbody>
						</table>
					</div>`
				}
			`;
		}

		if (w.step === 5) {
			const mappedCount = (w.field_mapping || []).filter((m) => m.source_key).length;
			const sourceMod = ((state.dashboard && state.dashboard.modules) || []).find((m) => m.slug === w.source_plugin);
			const sourceLabel = sourceMod ? sourceMod.label : w.source_plugin;
			bodyHtml = `
				<h2 class="f2s-card-title" style="margin-bottom:4px;">${esc(wp.i18n.__("Review Rules & Activate", "form2sheet"))}</h2>
				<p class="f2s-card-sub" style="margin-bottom:16px;">${esc(wp.i18n.__("Configure duplicate prevention, date formatting, conditional logic, and activate real-time sync.", "form2sheet"))}</p>

				<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;margin-bottom:18px;padding:14px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;">
					<div><div style="font-size:11.5px;color:#64748b;">${esc(wp.i18n.__("Source Plugin", "form2sheet"))}</div><strong>${esc(sourceLabel)}</strong></div>
					<div><div style="font-size:11.5px;color:#64748b;">${esc(wp.i18n.__("Form", "form2sheet"))}</div><strong>${esc(w.form_title || ('Form #' + w.form_id))}</strong></div>
					<div><div style="font-size:11.5px;color:#64748b;">${esc(wp.i18n.__("Spreadsheet & Tab", "form2sheet"))}</div><strong>${esc(w.spreadsheet_name)} (${esc(w.sheet_name)})</strong></div>
					<div><div style="font-size:11.5px;color:#64748b;">${esc(wp.i18n.__("Mapped Columns", "form2sheet"))}</div><strong>${esc(mappedCount)}</strong></div>
				</div>

				<div class="f2s-grid-equal">
					<div class="f2s-field">
						<label class="f2s-label" for="f2s-wiz-dup-mode">${esc(wp.i18n.__("Duplicate Prevention", "form2sheet"))}</label>
						<select id="f2s-wiz-dup-mode" class="f2s-select">
							<option value="allow" ${w.settings.duplicate_mode === 'allow' ? 'selected' : ''}>${esc(wp.i18n.__("Allow All Submissions (Append Row)", "form2sheet"))}</option>
							<option value="skip" ${w.settings.duplicate_mode === 'skip' ? 'selected' : ''}>${esc(wp.i18n.__("Skip Duplicate Rows", "form2sheet"))}</option>
							<option value="update" ${w.settings.duplicate_mode === 'update' ? 'selected' : ''}>${esc(wp.i18n.__("Update Existing Row", "form2sheet"))}</option>
						</select>
					</div>
					<div class="f2s-field ${w.settings.duplicate_mode === 'allow' ? 'f2s-hidden' : ''}" id="f2s-wiz-dup-col-wrap">
						<label class="f2s-label" for="f2s-wiz-dup-col">${esc(wp.i18n.__("Unique Key Column", "form2sheet"))}</label>
						<select id="f2s-wiz-dup-col" class="f2s-select">
							${w.field_mapping.map((m, i) => `<option value="${i}" ${Number(w.settings.duplicate_column_index) === i ? 'selected' : ''}>${esc(m.column)} — ${esc(m.sheet_header || m.source_key || 'Column')}</option>`).join('')}
						</select>
					</div>
					<div class="f2s-field">
						<label class="f2s-label" for="f2s-wiz-sync-mode">${esc(wp.i18n.__("Sync Mode", "form2sheet"))}</label>
						<select id="f2s-wiz-sync-mode" class="f2s-select">
							<option value="inherit" ${w.settings.sync_mode === 'inherit' ? 'selected' : ''}>${esc(wp.i18n.__("Use Global Setting", "form2sheet"))}</option>
							<option value="realtime" ${w.settings.sync_mode === 'realtime' ? 'selected' : ''}>${esc(wp.i18n.__("Real-Time (Instant)", "form2sheet"))}</option>
							<option value="background" ${w.settings.sync_mode === 'background' ? 'selected' : ''}>${esc(wp.i18n.__("Background Queue (WP-Cron)", "form2sheet"))}</option>
						</select>
					</div>
					<div class="f2s-field">
						<label class="f2s-label" for="f2s-wiz-date-fmt">${esc(wp.i18n.__("Date Format Override (Optional)", "form2sheet"))}</label>
						${renderDateFormatSelect('f2s-wiz-date-fmt', w.settings.date_format || '', true)}
					</div>
				</div>

				<details class="f2s-accordion" open>
					<summary>
						<span>${esc(wp.i18n.__("Conditional Logic Rules", "form2sheet"))}</span>
						<span class="f2s-badge ${w.conditional_logic.enabled ? 'f2s-badge-info' : 'f2s-badge-neutral'}">${w.conditional_logic.enabled ? 'Enabled' : 'Disabled'}</span>
					</summary>
					<div class="f2s-accordion-body">
						<label class="f2s-checkbox-row">
							<input type="checkbox" id="f2s-wiz-cond-enabled" ${w.conditional_logic.enabled ? 'checked' : ''}>
							<span>${esc(wp.i18n.__("Enable conditional logic (only sync when rules match)", "form2sheet"))}</span>
						</label>
						${w.conditional_logic.enabled ? `
							<div style="margin-bottom:10px;">
								<label class="f2s-label" for="f2s-wiz-cond-type">${esc(wp.i18n.__("Match Type", "form2sheet"))}</label>
								<select id="f2s-wiz-cond-type" class="f2s-select" style="max-width:220px;">
									<option value="all" ${w.conditional_logic.logic_type !== 'any' ? 'selected' : ''}>${esc(wp.i18n.__("Match ALL rules", "form2sheet"))}</option>
									<option value="any" ${w.conditional_logic.logic_type === 'any' ? 'selected' : ''}>${esc(wp.i18n.__("Match ANY rule", "form2sheet"))}</option>
								</select>
							</div>
							${(w.conditional_logic.rules || []).map((rule, rIdx) => `
								<div style="display:flex;gap:8px;margin-bottom:8px;flex-wrap:wrap;">
									<select class="f2s-select f2s-cond-field" data-ridx="${rIdx}" style="flex:1;min-width:160px;" aria-label="${esc(wp.i18n.__("Rule field", "form2sheet"))}">
										<option value="">${esc(wp.i18n.__('— Field —', 'form2sheet'))}</option>
										${w.form_fields.filter((ff) => ff.group === 'form' || ff.group === 'form_sub').map((ff) => `<option value="${esc(ff.key)}" ${rule.field_id === ff.key ? 'selected' : ''}>${esc(ff.label)}</option>`).join('')}
									</select>
									<select class="f2s-select f2s-cond-op" data-ridx="${rIdx}" style="width:150px;" aria-label="${esc(wp.i18n.__("Rule operator", "form2sheet"))}">
										<option value="is" ${rule.operator === 'is' ? 'selected' : ''}>${esc(wp.i18n.__("is", "form2sheet"))}</option>
										<option value="isnot" ${rule.operator === 'isnot' ? 'selected' : ''}>${esc(wp.i18n.__("is not", "form2sheet"))}</option>
										<option value="contains" ${rule.operator === 'contains' ? 'selected' : ''}>${esc(wp.i18n.__("contains", "form2sheet"))}</option>
										<option value="starts_with" ${rule.operator === 'starts_with' ? 'selected' : ''}>${esc(wp.i18n.__("starts with", "form2sheet"))}</option>
										<option value="ends_with" ${rule.operator === 'ends_with' ? 'selected' : ''}>${esc(wp.i18n.__("ends with", "form2sheet"))}</option>
									</select>
									<input type="text" class="f2s-input f2s-cond-val" data-ridx="${rIdx}" value="${esc(rule.value || '')}" placeholder="${esc(wp.i18n.__("Value", "form2sheet"))}" style="flex:1;min-width:140px;" aria-label="${esc(wp.i18n.__("Rule value", "form2sheet"))}">
									<button type="button" class="f2s-btn f2s-btn-danger f2s-btn-sm f2s-cond-del" data-ridx="${rIdx}">${esc(wp.i18n.__("Remove", "form2sheet"))}</button>
								</div>
							`).join('')}
							<button type="button" class="f2s-btn f2s-btn-sm" id="f2s-wiz-add-rule">${esc(wp.i18n.__('+ Add Rule', 'form2sheet'))}</button>
						` : ''}
					</div>
				</details>
			`;
		}

		el.innerHTML = `
			${stepperHtml}
			<div class="f2s-card">
				${bodyHtml}
				<div class="f2s-wiz-footer">
					<div style="display:flex;gap:8px;">
						${w.step > 1 ? `<button type="button" class="f2s-btn" id="f2s-wiz-prev">${esc(wp.i18n.__('← Back', 'form2sheet'))}</button>` : ''}
						${w.id > 0 ? `<button type="button" class="f2s-btn" id="f2s-wiz-cancel-edit">${esc(wp.i18n.__("Cancel Edit", "form2sheet"))}</button>` : ''}
					</div>
					<div style="display:flex;gap:8px;align-items:center;">
						${w.step === 4 && w.orderChanged ? `<button type="button" class="f2s-btn f2s-btn-primary" id="f2s-wiz-apply-order" ${w.stepBusy ? 'disabled' : ''}>${esc(wp.i18n.__("Sync Column Order to Sheet", "form2sheet"))}</button>` : ''}
						${w.step < 5
							? `<button type="button" class="f2s-btn f2s-btn-primary" id="f2s-wiz-next" ${(w.stepBusy || (w.step === 4 && w.orderChanged)) ? 'disabled' : ''} ${w.step === 4 && w.orderChanged ? `title="${esc(wp.i18n.__('Sync column order to Google Sheet first', 'form2sheet'))}"` : ''}>${w.stepBusy ? `<span class="f2s-spinner" style="border-color:rgba(255,255,255,0.35);border-top-color:#fff;" aria-hidden="true"></span><span>${esc(w.stepBusyLabel || 'Processing…')}</span>` : esc(wp.i18n.__('Continue →', 'form2sheet'))}</button>`
							: `<button type="button" class="f2s-btn f2s-btn-primary" id="f2s-wiz-save">${esc(wp.i18n.__("Save & Activate Integration", "form2sheet"))}</button>`}
					</div>
				</div>
			</div>
		`;
	}

	function setWizardNextBusy(isBusy, label) {
		state.wizard.stepBusy = !!isBusy;
		state.wizard.stepBusyLabel = isBusy ? (label || 'Processing…') : '';
		const nextBtn = document.getElementById('f2s-wiz-next');
		if (!nextBtn) return;
		nextBtn.disabled = state.wizard.stepBusy || (state.wizard.step === 4 && !!state.wizard.orderChanged);
		if (state.wizard.stepBusy) {
			nextBtn.innerHTML = `<span class="f2s-spinner" style="border-color:rgba(255,255,255,0.35);border-top-color:#fff;" aria-hidden="true"></span><span>${esc(state.wizard.stepBusyLabel)}</span>`;
		} else {
			nextBtn.textContent = wp.i18n.__("Continue →", "form2sheet");
		}
	}

	/* ======================================================================
	   TAB 4: Modules
	   ====================================================================== */
	function renderModules() {
		const el = document.getElementById('f2s-panel-modules');
		if (!state.dashboard) {
			el.innerHTML = loadingCardHtml(wp.i18n.__("Loading modules…", "form2sheet"));
			return;
		}
		const modules = state.dashboard.modules || [];

		el.innerHTML = `
			<div class="f2s-card">
				<div class="f2s-card-header">
					<div>
						<h2 class="f2s-card-title">${esc(wp.i18n.__("Form Plugin Modules", "form2sheet"))}</h2>
						<p class="f2s-card-sub">${esc(wp.i18n.__("Only enabled modules load their hooks and admin assets, keeping your site fast and conflict-free.", "form2sheet"))}</p>
					</div>
				</div>

				<div class="f2s-modules-grid">
					${modules.map((m) => `
						<div class="f2s-module-card ${m.enabled ? 'is-enabled' : ''} ${!m.available ? 'is-soon' : ''}">
							<div>
								<div class="f2s-module-top">
									<h3 class="f2s-module-title">${esc(m.label)}</h3>
									${!m.available
										? `<span class="f2s-badge ${m.is_releasing ? 'f2s-badge-info' : 'f2s-badge-neutral'}">${esc(m.status_badge || 'Coming Soon')}</span>`
										: (m.installed
							? `<label class="f2s-switch" aria-label="${esc(wp.i18n.sprintf(wp.i18n.__('Enable %s', 'form2sheet'), m.label))}">
												<input type="checkbox" class="f2s-module-toggle" value="${esc(m.slug)}" ${m.enabled ? 'checked' : ''}>
												<span class="f2s-slider"></span>
											</label>`
											: `<span class="f2s-badge f2s-badge-warning">${esc(wp.i18n.__("Not Installed", "form2sheet"))}</span>`)}
								</div>
								<p class="f2s-module-desc">${esc(m.description)}</p>
							</div>
							<div class="f2s-module-foot">
								<span>${m.installed ? 'Plugin Active' : (m.available ? 'Plugin Not Active' : (m.is_releasing ? 'Next Release' : 'Roadmap'))}</span>
								<span>${m.installed && m.available ? `${esc(m.form_count)} form(s)` : '—'}</span>
							</div>
						</div>
					`).join('')}
				</div>
			</div>
		`;
	}

	/* ======================================================================
	   TAB 5: Sync Logs
	   ====================================================================== */
	async function loadLogs(page = 1) {
		const el = document.getElementById('f2s-panel-logs');
		el.innerHTML = loadingCardHtml(wp.i18n.__("Loading sync logs…", "form2sheet"));
		try {
			const res = await api('f2s_get_logs', {
				status: state.logs.status,
				feed_id: state.logs.feedId,
				page,
			});
			state.logs.items = res.logs || [];
			state.logs.total = Number(res.total || 0);
			state.logs.page = Number(res.page || 1);
			state.logs.totalPages = Number(res.totalPages || 1);
			renderLogs();
		} catch (err) {
			el.innerHTML = `<div class="f2s-card"><p>${esc(err.message)}</p></div>`;
		}
	}

	function renderLogs() {
		const el = document.getElementById('f2s-panel-logs');
		const feeds = (state.dashboard && state.dashboard.feeds) || [];
		const l = state.logs;

		el.innerHTML = `
			<div class="f2s-card">
				<div class="f2s-card-header">
					<div>
						<h2 class="f2s-card-title">Sync Logs (${esc(l.total)})</h2>
						<p class="f2s-card-sub">${esc(wp.i18n.__("Inspect delivery status, row numbers, and retry failed submissions", "form2sheet"))}</p>
					</div>
					<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
						<select id="f2s-log-status-filter" class="f2s-select" style="width:auto;" aria-label="${esc(wp.i18n.__("Filter by status", "form2sheet"))}">
							<option value="all" ${l.status === 'all' ? 'selected' : ''}>${esc(wp.i18n.__("All Statuses", "form2sheet"))}</option>
							<option value="synced" ${l.status === 'synced' ? 'selected' : ''}>${esc(wp.i18n.__("Synced", "form2sheet"))}</option>
							<option value="failed" ${l.status === 'failed' ? 'selected' : ''}>${esc(wp.i18n.__("Failed", "form2sheet"))}</option>
							<option value="pending" ${l.status === 'pending' ? 'selected' : ''}>${esc(wp.i18n.__("Pending", "form2sheet"))}</option>
							<option value="skipped" ${l.status === 'skipped' ? 'selected' : ''}>${esc(wp.i18n.__("Skipped", "form2sheet"))}</option>
						</select>
						<select id="f2s-log-feed-filter" class="f2s-select" style="width:auto;" aria-label="${esc(wp.i18n.__("Filter by integration", "form2sheet"))}">
							<option value="0">${esc(wp.i18n.__("All Integrations", "form2sheet"))}</option>
							${feeds.map((f) => `<option value="${esc(f.id)}" ${Number(l.feedId) === Number(f.id) ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}
						</select>
						<button type="button" class="f2s-btn f2s-btn-sm" id="f2s-bulk-retry-btn">${esc(wp.i18n.__("Retry Failed", "form2sheet"))}</button>
						<button type="button" class="f2s-btn f2s-btn-danger f2s-btn-sm" id="f2s-clear-logs-btn">${esc(wp.i18n.__("Clear Logs", "form2sheet"))}</button>
					</div>
				</div>
				${!l.items.length
					? `<div class="f2s-empty"><p style="margin:0;">${esc(wp.i18n.__("No sync logs match your current filters.", "form2sheet"))}</p></div>`
					: `<div class="f2s-table-wrap">
						<table class="f2s-table">
							<thead>
								<tr>
									<th>${esc(wp.i18n.__("Status", "form2sheet"))}</th>
									<th>${esc(wp.i18n.__("Source", "form2sheet"))}</th>
									<th>${esc(wp.i18n.__("Integration", "form2sheet"))}</th>
									<th>${esc(wp.i18n.__("Entry", "form2sheet"))}</th>
									<th>${esc(wp.i18n.__("Row", "form2sheet"))}</th>
									<th>${esc(wp.i18n.__("Message", "form2sheet"))}</th>
									<th>${esc(wp.i18n.__("Time", "form2sheet"))}</th>
									<th style="text-align:right;">${esc(wp.i18n.__("Action", "form2sheet"))}</th>
								</tr>
							</thead>
							<tbody>
								${l.items.map((item) => `
									<tr>
										<td><span class="f2s-badge f2s-badge-${item.status === 'synced' ? 'success' : (item.status === 'failed' ? 'danger' : 'warning')}">${esc(item.status)}</span></td>
										<td><span class="f2s-badge f2s-badge-neutral">${esc(item.source_plugin || 'gravityforms')}</span></td>
										<td><strong>${esc(item.feed_name || ('Feed #' + item.feed_id))}</strong></td>
										<td>#${esc(item.entry_id)}</td>
						<td>${item.row_number > 0 ? esc(wp.i18n.sprintf(wp.i18n.__('Row %s', 'form2sheet'), item.row_number)) : '—'}</td>
										<td style="max-width:300px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" title="${esc(item.response_message)}">${esc(item.response_message)}</td>
										<td>${esc(item.duration_ms)} ms</td>
										<td style="text-align:right;">
											${item.status !== 'synced'
												? `<button type="button" class="f2s-btn f2s-btn-xs f2s-retry-log" data-id="${esc(item.id)}">${esc(wp.i18n.__("Retry", "form2sheet"))}</button>`
												: `<span style="color:#94a3b8;">—</span>`}
										</td>
									</tr>
								`).join('')}
							</tbody>
						</table>
					</div>
					<div style="display:flex;justify-content:space-between;align-items:center;margin-top:14px;">
						<span style="font-size:12.5px;color:#64748b;">Page ${esc(l.page)} of ${esc(l.totalPages)}</span>
						<div style="display:flex;gap:6px;">
							<button type="button" class="f2s-btn f2s-btn-sm f2s-log-page" data-page="${l.page - 1}" ${l.page <= 1 ? 'disabled' : ''}>${esc(wp.i18n.__("Previous", "form2sheet"))}</button>
							<button type="button" class="f2s-btn f2s-btn-sm f2s-log-page" data-page="${l.page + 1}" ${l.page >= l.totalPages ? 'disabled' : ''}>${esc(wp.i18n.__("Next", "form2sheet"))}</button>
						</div>
					</div>`
				}
			</div>
		`;
	}

	/* ======================================================================
	   TAB 6: Settings & Google OAuth
	   ====================================================================== */
	function renderSettings() {
		const el = document.getElementById('f2s-panel-settings');
		const d = state.dashboard;
		if (!d) {
			el.innerHTML = loadingCardHtml(wp.i18n.__("Loading settings…", "form2sheet"));
			return;
		}

		const oauth = d.oauth_config;
		const creds = d.oauth_credentials || [];
		const gen = d.general || {};

		el.innerHTML = `
			<div class="f2s-grid-equal">
				<div class="f2s-card">
					<div class="f2s-card-header" style="margin-bottom:12px;">
						<div>
							<h2 class="f2s-card-title" style="margin:0;">Google OAuth 2.0 Credentials (${esc(creds.length)})</h2>
							<p class="f2s-card-sub">${esc(wp.i18n.__("Add one or multiple Google Cloud OAuth 2.0 Web App credentials and connect accounts under each.", "form2sheet"))}</p>
						</div>
						<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
							<a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noopener noreferrer" class="f2s-btn f2s-btn-sm">
								<span>${esc(wp.i18n.__("Google Cloud Console", "form2sheet"))}</span>
								<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
							</a>
							<button type="button" class="f2s-btn f2s-btn-sm" data-goto="docs">${esc(wp.i18n.__("Setup Docs", "form2sheet"))}</button>
							${creds.length > 0 ? `<button type="button" class="f2s-btn f2s-btn-primary f2s-btn-sm" id="f2s-add-cred-btn">${esc(wp.i18n.__('+ Add Credential', 'form2sheet'))}</button>` : ''}
						</div>
					</div>

					<div class="f2s-field">
						<label class="f2s-label" for="f2s-js-origin">${esc(wp.i18n.__("Authorized JavaScript Origin", "form2sheet"))}</label>
						<div style="display:flex;gap:8px;">
							<input type="text" id="f2s-js-origin" class="f2s-input" value="${esc(oauth.js_origin || '')}" readonly>
							<button type="button" class="f2s-btn" id="f2s-copy-origin">${esc(wp.i18n.__("Copy", "form2sheet"))}</button>
						</div>
					</div>

					<div class="f2s-field">
						<label class="f2s-label" for="f2s-redirect-uri">${esc(wp.i18n.__("Authorized Redirect URI", "form2sheet"))}</label>
						<div style="display:flex;gap:8px;">
							<input type="text" id="f2s-redirect-uri" class="f2s-input" value="${esc(oauth.redirect_uri)}" readonly>
							<button type="button" class="f2s-btn" id="f2s-copy-redirect">${esc(wp.i18n.__("Copy", "form2sheet"))}</button>
						</div>
					</div>

					${creds.length === 0
						? `<form id="f2s-oauth-form">
							<input type="hidden" id="f2s-cred-id" value="">
							<div class="f2s-field">
								<label class="f2s-label" for="f2s-cred-label">${esc(wp.i18n.__("Credential Name", "form2sheet"))}</label>
								<input type="text" id="f2s-cred-label" class="f2s-input" placeholder="${esc(wp.i18n.__("e.g. Main Workspace App", "form2sheet"))}" value="Default Google Cloud App">
							</div>
							<div class="f2s-field">
								<label class="f2s-label" for="f2s-client-id">${esc(wp.i18n.__("Google Client ID", "form2sheet"))}</label>
				<input type="text" id="f2s-client-id" class="f2s-input" autocomplete="off" placeholder="123456789-xxxx.apps.googleusercontent.com" required>
							</div>
							<div class="f2s-field">
								<label class="f2s-label" for="f2s-client-secret">${esc(wp.i18n.__("Google Client Secret", "form2sheet"))}</label>
				<input type="password" id="f2s-client-secret" class="f2s-input" autocomplete="new-password" placeholder="GOCSPX-xxxxxxxxxxxx" required>
							</div>
							<button type="submit" class="f2s-btn f2s-btn-primary">${esc(wp.i18n.__("Save Credential", "form2sheet"))}</button>
						</form>`
						: `<div style="display:flex;flex-direction:column;gap:10px;">
							${creds.map((c, cIdx) => {
								const linkedAccounts = (d.accounts || []).filter((acc) => acc.credential_id === c.id || (!acc.credential_id && cIdx === 0));
								return `
								<div class="f2s-account-row" style="margin-bottom:0;flex-wrap:wrap;">
									<div style="min-width:0;flex:1;">
										<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
											<strong style="font-size:13.5px;">${esc(c.label)}</strong>
											<span class="f2s-badge ${c.is_configured ? 'f2s-badge-success' : 'f2s-badge-warning'}">${c.is_configured ? 'Configured' : 'Incomplete'}</span>
										</div>
										<div style="font-size:11.5px;color:#64748b;margin-top:2px;word-break:break-all;">${esc(c.client_id)}</div>
										<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:6px;">
											${linkedAccounts.length
												? linkedAccounts.map((acc) => `<span class="f2s-badge f2s-badge-info" title="${esc(acc.display_name || acc.email)}">${esc(wp.i18n.sprintf(wp.i18n.__('Connected: %s', 'form2sheet'), acc.email))}</span>`).join('')
												: `<span class="f2s-badge f2s-badge-neutral">${esc(wp.i18n.__("No account connected", "form2sheet"))}</span>`}
										</div>
									</div>
									<div style="display:flex;gap:6px;flex-wrap:wrap;">
										<button type="button" class="f2s-btn f2s-btn-primary f2s-btn-sm f2s-connect-cred-btn" data-cred-id="${esc(c.id)}" ${c.is_configured ? '' : 'disabled'}>${esc(wp.i18n.__('+ Connect Account', 'form2sheet'))}</button>
										<button type="button" class="f2s-btn f2s-btn-sm f2s-edit-cred-btn" data-cred-id="${esc(c.id)}">${esc(wp.i18n.__("Edit", "form2sheet"))}</button>
										<button type="button" class="f2s-btn f2s-btn-danger f2s-btn-sm f2s-delete-cred-btn" data-cred-id="${esc(c.id)}">${esc(wp.i18n.__("Delete", "form2sheet"))}</button>
									</div>
								</div>`;
							}).join('')}
						</div>`}

					<hr style="margin:22px 0;border:none;border-top:1px solid #e2e8f0;">
					<h3 class="f2s-card-title" style="margin:0 0 12px;">Connected Google Accounts (${esc(d.accounts.length)})</h3>
					${d.accounts.length === 0
						? `<p class="f2s-help">${esc(wp.i18n.__("No accounts connected yet. Click", "form2sheet"))} <strong>+ Connect Account</strong> ${esc(wp.i18n.__("on any credential above to authorize a Google account.", "form2sheet"))}</p>`
						: d.accounts.map((acc) => `
							<div class="f2s-account-row">
								<div class="f2s-account-info">
									${acc.avatar_url
										? `<img src="${esc(acc.avatar_url)}" alt="" class="f2s-avatar">`
										: `<div class="f2s-avatar">${esc((acc.display_name || acc.email || 'G').charAt(0).toUpperCase())}</div>`}
									<div>
										<div style="font-weight:700;font-size:13.5px;">${esc(acc.display_name || acc.email)}</div>
										<div style="font-size:12px;color:#64748b;">${esc(acc.email)}</div>
										${acc.credential_label ? `<div style="margin-top:3px;"><span class="f2s-badge f2s-badge-neutral">Credential: ${esc(acc.credential_label)}</span></div>` : ''}
									</div>
								</div>
								<button type="button" class="f2s-btn f2s-btn-danger f2s-btn-sm f2s-disconnect-account" data-id="${esc(acc.id)}">${esc(wp.i18n.__("Disconnect", "form2sheet"))}</button>
							</div>
						`).join('')}
				</div>

				<div class="f2s-card">
					<h2 class="f2s-card-title" style="margin-bottom:6px;">${esc(wp.i18n.__("General Sync Preferences", "form2sheet"))}</h2>
					<p class="f2s-card-sub" style="margin-bottom:16px;">${esc(wp.i18n.__("Global defaults for sync timing, date formatting, UI visibility, and cleanup.", "form2sheet"))}</p>

					<form id="f2s-general-form">
						<div class="f2s-field">
							<label class="f2s-label" for="f2s-gen-sync-mode">${esc(wp.i18n.__("Default Sync Mode", "form2sheet"))}</label>
							<select id="f2s-gen-sync-mode" class="f2s-select">
								<option value="realtime" ${gen.sync_mode !== 'background' ? 'selected' : ''}>${esc(wp.i18n.__("Real-Time (Sync immediately on submission)", "form2sheet"))}</option>
								<option value="background" ${gen.sync_mode === 'background' ? 'selected' : ''}>${esc(wp.i18n.__("Background Queue (Async via WP-Cron)", "form2sheet"))}</option>
							</select>
						</div>
						<div class="f2s-grid-equal">
							<div class="f2s-field">
								<label class="f2s-label" for="f2s-gen-date-fmt">${esc(wp.i18n.__("Submission Date Format", "form2sheet"))}</label>
								${renderDateFormatSelect('f2s-gen-date-fmt', gen.date_format || 'd/m/Y h:i:s A', false)}
							</div>
							<div class="f2s-field">
								<label class="f2s-label" for="f2s-gen-retries">${esc(wp.i18n.__("Max Retry Attempts", "form2sheet"))}</label>
								<input type="number" id="f2s-gen-retries" class="f2s-input" min="0" max="10" value="${esc(gen.max_retries ?? 3)}">
							</div>
						</div>
						<div class="f2s-field">
							<label class="f2s-label" for="f2s-gen-retention">${esc(wp.i18n.__("Log Retention (Days)", "form2sheet"))}</label>
							<input type="number" id="f2s-gen-retention" class="f2s-input" min="1" max="365" value="${esc(gen.log_retention_days ?? 30)}">
						</div>
						<label class="f2s-checkbox-row">
							<input type="checkbox" id="f2s-gen-show-forms-col" ${(gen.show_forms_column !== undefined ? Number(gen.show_forms_column) === 1 : (gen.show_gf_column === undefined || Number(gen.show_gf_column) === 1)) ? 'checked' : ''}>
								<span>${esc(wp.i18n.__('Show "Google Sheets" status badge column on Form Plugin lists (Gravity Forms, Fluent Forms, Contact Form 7, etc.)', 'form2sheet'))}</span>
						</label>
						<label class="f2s-checkbox-row">
							<input type="checkbox" id="f2s-gen-show-logs-tab" ${gen.show_sync_logs_tab === undefined || Number(gen.show_sync_logs_tab) === 1 ? 'checked' : ''}>
							<span>${esc(wp.i18n.__("Show Sync Logs tab in navigation", "form2sheet"))}</span>
						</label>
						<label class="f2s-checkbox-row">
							<input type="checkbox" id="f2s-gen-debug" ${Number(gen.debug_mode) === 1 ? 'checked' : ''}>
							<span>${esc(wp.i18n.__("Enable debug logging", "form2sheet"))}</span>
						</label>
						<label class="f2s-checkbox-row">
							<input type="checkbox" id="f2s-gen-uninstall" ${Number(gen.delete_on_uninstall) === 1 ? 'checked' : ''}>
							<span>${esc(wp.i18n.__("Remove all plugin tables & settings on uninstall", "form2sheet"))}</span>
						</label>
						<button type="submit" class="f2s-btn f2s-btn-primary" style="margin-top:8px;">${esc(wp.i18n.__("Save Settings", "form2sheet"))}</button>
					</form>
				</div>
			</div>
		`;
	}

	/* ======================================================================
	   TAB 7: Documentation
	   ====================================================================== */
	let docsScrollBound = false;

	function renderDocs() {
		const el = document.getElementById('f2s-panel-docs');
		const faqs = [
			{
				cat: 'oauth',
				q: 'Why did I get "Error 400: redirect_uri_mismatch" during Google login?',
				a: 'Google requires the Authorized Redirect URI in Google Cloud Console to match character-for-character with your WordPress admin callback URL. Open <strong>${esc(wp.i18n.__("Form2Sheet → Settings", "form2sheet"))}</strong>, click <strong>${esc(wp.i18n.__("Copy", "form2sheet"))}</strong> ${esc(wp.i18n.__("on the", "form2sheet"))} <strong>${esc(wp.i18n.__("Authorized Redirect URI", "form2sheet"))}</strong> ${esc(wp.i18n.__("field (", "form2sheet"))}<code>?page=form2sheet&amp;f2s_oauth_callback=1</code>), and paste it into your Google Cloud OAuth 2.0 Web Client under <em>${esc(wp.i18n.__("Authorized redirect URIs", "form2sheet"))}</em>. Also ensure your site domain is added under <em>${esc(wp.i18n.__("Authorized JavaScript origins", "form2sheet"))}</em>.',
			},
			{
				cat: 'oauth',
				q: 'Can I add multiple Google OAuth 2.0 Credentials and multiple Google Accounts?',
				a: 'Yes. In <strong>${esc(wp.i18n.__("Settings → Google Cloud OAuth 2.0 Credentials", "form2sheet"))}</strong>, click <strong>+ Add Credential</strong> to store multiple Google Cloud apps (for example, different client workspaces). Each connected Google account remembers which credential created it and refreshes its token using that same credential.',
			},
			{
				cat: 'oauth',
				q: 'What if my Google Cloud app is in "Testing" mode and tokens expire after 7 days?',
				a: 'Google Cloud OAuth apps in <em>${esc(wp.i18n.__("Testing", "form2sheet"))}</em> ${esc(wp.i18n.__("status expire refresh tokens every 7 days. In Google Cloud Console →", "form2sheet"))} <strong>${esc(wp.i18n.__("OAuth consent screen", "form2sheet"))}</strong>, either click <strong>${esc(wp.i18n.__("Publish App", "form2sheet"))}</strong> (recommended for your own workspace/users) or keep your Google accounts listed as Test Users and reconnect if prompted with <code>${esc(wp.i18n.__("invalid_grant", "form2sheet"))}</code>.',
			},
			{
				cat: 'oauth',
				q: 'Why do I see "Google Sheets API has not been used in project" or 403 Permission Denied?',
				a: 'Both the <strong>${esc(wp.i18n.__("Google Sheets API", "form2sheet"))}</strong> ${esc(wp.i18n.__("and", "form2sheet"))} <strong>${esc(wp.i18n.__("Google Drive API", "form2sheet"))}</strong> must be enabled in your Google Cloud Console project. Drive API is required to list your spreadsheets, and Sheets API is required to read/write rows and format headers.',
			},
			{
				cat: 'mapping',
				q: 'What is the difference between "Detect Form Fields" and "Re-Detect Columns" in Step 4?',
				a: '<strong>${esc(wp.i18n.__("Detect Form Fields", "form2sheet"))}</strong> ${esc(wp.i18n.__("refreshes the field list from your Gravity Form or Fluent Form (great if you just added or renamed a field in another tab) and remaps columns accordingly.", "form2sheet"))} <strong>${esc(wp.i18n.__("Re-Detect Columns", "form2sheet"))}</strong> fetches the live Row 1 headers from Google Sheets and re-runs auto-mapping.',
			},
			{
				cat: 'mapping',
				q: 'How do Custom Headers and Custom Value Templates work?',
				a: 'Click <strong>+ Add Custom Header</strong> ${esc(wp.i18n.__("in Step 4 to create a new column in Row 1 (letters, numbers, spaces, dashes", "form2sheet"))} <code>-</code>, and underscores <code>_</code> ${esc(wp.i18n.__("are allowed). You can map it to any form field or choose", "form2sheet"))} <strong>${esc(wp.i18n.__("Custom Value / Merge Template", "form2sheet"))}</strong> ${esc(wp.i18n.__("to combine static text and merge tags like", "form2sheet"))} <code>Lead #{entry_id} - {form_title}</code>.',
			},
			{
				cat: 'mapping',
				q: 'Why did Step 4 show "Google Sheet Configuration Changed" when I clicked Continue?',
				a: 'Before advancing to Step 5, Form2Sheet verifies live that your form, spreadsheet, worksheet tab, and Row 1 headers still match what was loaded. If someone renamed a tab or edited/added/deleted a column in Google Sheets, Form2Sheet blocks stale saves and points you to the exact step to refresh.',
			},
			{
				cat: 'mapping',
				q: 'Why does Header Bold or Background Fill only apply to Row 1?',
				a: 'Form2Sheet explicitly formats Row 1 as the header row and resets Row 2+ to normal weight and white background so newly appended form submissions never inherit bold header styling.',
			},
			{
				cat: 'mapping',
				q: 'How does Date Format Override work (including Custom Format)?',
				a: 'In both <strong>${esc(wp.i18n.__("Settings → Submission Date Format", "form2sheet"))}</strong> ${esc(wp.i18n.__("and", "form2sheet"))} <strong>${esc(wp.i18n.__("Step 5 → Date Format Override", "form2sheet"))}</strong>, choose a preset (e.g. <code>${esc(wp.i18n.__("d/m/Y h:i:s A", "form2sheet"))}</code>, <code>${esc(wp.i18n.__("Y-m-d H:i:s", "form2sheet"))}</code>) or select <strong>${esc(wp.i18n.__("Custom Format…", "form2sheet"))}</strong> to enter any PHP date format string. Form2Sheet translates it to Google Sheets number formatting automatically.',
			},
			{
				cat: 'sync',
				q: 'Can I use Gravity Forms, Fluent Forms, and Contact Form 7 together, or connect one form to multiple sheets?',
				a: 'Yes! Enable any installed form plugin in the <strong>${esc(wp.i18n.__("Modules", "form2sheet"))}</strong> tab (auto-saves on toggle). You can create multiple integrations for the same form, routing submissions to different spreadsheets, tabs, or Google accounts, each with its own conditional logic.',
			},
			{
				cat: 'sync',
				q: 'What is the difference between Real-Time Sync and Background (WP-Cron) Sync?',
				a: '<strong>${esc(wp.i18n.__("Real-Time Sync", "form2sheet"))}</strong> ${esc(wp.i18n.__("sends the row immediately during form submission (ideal for instant notifications and immediate Sync Log feedback).", "form2sheet"))} <strong>${esc(wp.i18n.__("Background (WP-Cron)", "form2sheet"))}</strong> ${esc(wp.i18n.__("queues the entry in", "form2sheet"))} <code>${esc(wp.i18n.__("wp_f2s_logs", "form2sheet"))}</code> and processes it asynchronously so heavy forms return faster to visitors.',
			},
			{
				cat: 'sync',
				q: 'How do I open the exact Google Sheet tab or form entries from Integrations?',
				a: 'In <strong>${esc(wp.i18n.__("Integrations", "form2sheet"))}</strong>, clicking the truncated Google Sheet name in the <strong>${esc(wp.i18n.__("Configuration", "form2sheet"))}</strong> ${esc(wp.i18n.__("column opens that exact worksheet tab directly (", "form2sheet"))}<code>#gid=...</code>). Clicking the form name opens the form editor, and clicking the entry count opens the entries list for that form.',
			},
			{
				cat: 'sync',
				q: 'Where do I see if a specific form is connected inside Gravity Forms, Fluent Forms, or Contact Form 7?',
				a: 'Form2Sheet adds a compact <strong>${esc(wp.i18n.__("Sheet Integration", "form2sheet"))}</strong> ${esc(wp.i18n.__("column (140px max width) showing", "form2sheet"))} <strong>${esc(wp.i18n.__("Connected", "form2sheet"))}</strong> ${esc(wp.i18n.__("or", "form2sheet"))} <strong>${esc(wp.i18n.__("Not Connected", "form2sheet"))}</strong> ${esc(wp.i18n.__("on Gravity Forms, Fluent Forms, and Contact Form 7 form lists. Clicking", "form2sheet"))} <strong>${esc(wp.i18n.__("Connected", "form2sheet"))}</strong> jumps straight to that form’s integration; clicking <strong>${esc(wp.i18n.__("Not Connected", "form2sheet"))}</strong> ${esc(wp.i18n.__("opens the Integrations tab. You can toggle this column on or off in", "form2sheet"))} <strong>${esc(wp.i18n.__("Settings", "form2sheet"))}</strong>.',
			},
			{
				cat: 'duplicates',
				q: 'How does Duplicate Prevention work on live submissions?',
				a: 'In Step 5, choose <strong>${esc(wp.i18n.__("Skip Duplicate", "form2sheet"))}</strong> ${esc(wp.i18n.__("or", "form2sheet"))} <strong>${esc(wp.i18n.__("Update Existing Row (Upsert)", "form2sheet"))}</strong> ${esc(wp.i18n.__("and pick a", "form2sheet"))} <strong>${esc(wp.i18n.__("Match Column", "form2sheet"))}</strong> (such as Email or Entry ID). Before appending, Form2Sheet scans that column in Google Sheets and either skips or updates the matching row.',
			},
			{
				cat: 'duplicates',
				q: 'How does Manual Backfill Sync avoid creating duplicate rows?',
				a: 'Click <strong>${esc(wp.i18n.__("Sync Entries", "form2sheet"))}</strong> ${esc(wp.i18n.__("on any integration in the Integrations table and pick from 4 modes:", "form2sheet"))} <strong>${esc(wp.i18n.__("Skip Already Synced Entries", "form2sheet"))}</strong> (fast Sync Logs check, recommended), <strong>${esc(wp.i18n.__("Skip Duplicates Matching a Specific Column", "form2sheet"))}</strong>, <strong>${esc(wp.i18n.__("Update Existing Rows (Upsert)", "form2sheet"))}</strong>, or <strong>${esc(wp.i18n.__("Sync All Entries", "form2sheet"))}</strong>.',
			},
			{
				cat: 'duplicates',
				q: 'Why is the Retry button only shown on failed or skipped logs?',
				a: 'Already-synced rows are excluded from single-row <strong>${esc(wp.i18n.__("Retry", "form2sheet"))}</strong> ${esc(wp.i18n.__("so you do not accidentally duplicate rows in Google Sheets. Use", "form2sheet"))} <strong>${esc(wp.i18n.__("Retry", "form2sheet"))}</strong> ${esc(wp.i18n.__("or", "form2sheet"))} <strong>${esc(wp.i18n.__("Retry Failed", "form2sheet"))}</strong> to re-run failed entries cleanly.',
			},
			{
				cat: 'security',
				q: 'How are my Google Client Secrets and OAuth Tokens stored?',
				a: 'All Client Secrets, Access Tokens, and Refresh Tokens are encrypted at rest using <strong>${esc(wp.i18n.__("AES-256-CBC + HMAC-SHA256", "form2sheet"))}</strong> ${esc(wp.i18n.__("with CSPRNG", "form2sheet"))} <code>${esc(wp.i18n.__("random_bytes()", "form2sheet"))}</code> ${esc(wp.i18n.__("IVs and WordPress salt-derived keys. OAuth credentials are stored with", "form2sheet"))} <code>autoload = false</code>, masked in AJAX responses, and never exposed to frontend visitors or unauthenticated endpoints.',
			},
			{
				cat: 'security',
				q: 'Does Form2Sheet protect against Google Sheets formula injection?',
				a: 'Yes. Values starting with <code>=</code>, <code>@</code>, tabs, carriage returns, or non-numeric <code>+</code> / <code>-</code> ${esc(wp.i18n.__("formulas are automatically neutralized with a leading apostrophe (while preserving valid international phone numbers like", "form2sheet"))} <code>+1 555-1234</code>).',
			},
			{
				cat: 'security',
				q: 'Does Form2Sheet slow down my public website or conflict with themes?',
				a: 'No. Form2Sheet loads <strong>${esc(wp.i18n.__("zero CSS and zero JavaScript", "form2sheet"))}</strong> ${esc(wp.i18n.__("on the public frontend, only boots modules you have enabled and installed, and scopes all admin styles strictly inside", "form2sheet"))} <code>.f2s-app</code>.',
			},
			{
				cat: 'security',
				q: 'What happens when I uninstall Form2Sheet?',
				a: 'By default, <strong>${esc(wp.i18n.__("Remove all plugin tables & settings on uninstall", "form2sheet"))}</strong> ${esc(wp.i18n.__("is", "form2sheet"))} <em>${esc(wp.i18n.__("unchecked", "form2sheet"))}</em> in Settings so accidental deletion preserves your integrations and logs. Check that option before deleting the plugin if you want a complete wipe.',
			},
		];

		el.innerHTML = `
			<div class="f2s-docs-layout">
				<aside class="f2s-docs-toc" aria-label="${esc(wp.i18n.__("Documentation sections", "form2sheet"))}">
					<div class="f2s-docs-toc-title">${esc(wp.i18n.__("On This Page", "form2sheet"))}</div>
					<a href="#f2s-doc-overview" class="f2s-docs-toc-link is-active">${esc(wp.i18n.__("1. How Form2Sheet Works", "form2sheet"))}</a>
					<a href="#f2s-doc-oauth" class="f2s-docs-toc-link">${esc(wp.i18n.__("2. Google OAuth 2.0 Setup", "form2sheet"))}</a>
					<a href="#f2s-doc-modules" class="f2s-docs-toc-link">${esc(wp.i18n.__("3. Modules & Form Plugins", "form2sheet"))}</a>
					<a href="#f2s-doc-wizard" class="f2s-docs-toc-link">${esc(wp.i18n.__("4. Setup Wizard (5 Steps)", "form2sheet"))}</a>
					<a href="#f2s-doc-dashboard" class="f2s-docs-toc-link">${esc(wp.i18n.__("5. Dashboard & Analytics", "form2sheet"))}</a>
					<a href="#f2s-doc-integrations" class="f2s-docs-toc-link">${esc(wp.i18n.__("6. Integrations & Backfill", "form2sheet"))}</a>
					<a href="#f2s-doc-logs" class="f2s-docs-toc-link">${esc(wp.i18n.__("7. Sync Logs & Retries", "form2sheet"))}</a>
					<a href="#f2s-doc-settings" class="f2s-docs-toc-link">${esc(wp.i18n.__("8. Settings & Security", "form2sheet"))}</a>
					<a href="#f2s-doc-faq" class="f2s-docs-toc-link">9. Searchable FAQs (${faqs.length})</a>
				</aside>

				<article>
					<section id="f2s-doc-overview" class="f2s-doc-card">
						<h2><span class="f2s-doc-num">1</span> ${esc(wp.i18n.__("How Form2Sheet Works", "form2sheet"))}</h2>
						<p><strong>${esc(wp.i18n.__("Form2Sheet", "form2sheet"))}</strong> ${esc(wp.i18n.__("is a modular WordPress plugin that syncs form submissions from", "form2sheet"))} <strong>${esc(wp.i18n.__("Gravity Forms", "form2sheet"))}</strong>, <strong>${esc(wp.i18n.__("Fluent Forms", "form2sheet"))}</strong>, <strong>${esc(wp.i18n.__("Contact Form 7", "form2sheet"))}</strong>, and upcoming form builders directly into <strong>${esc(wp.i18n.__("Google Sheets", "form2sheet"))}</strong> ${esc(wp.i18n.__("in real time or asynchronously via WP-Cron.", "form2sheet"))}</p>
						<div class="f2s-doc-diagram">
							<svg viewBox="0 0 760 110" style="width:100%;height:auto;display:block;" role="img" aria-label="${esc(wp.i18n.__("4-step workflow: Modules, Google OAuth, Setup Wizard, Live Sync", "form2sheet"))}">
								<rect x="6" y="16" width="166" height="78" rx="10" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.5"/>
								<text x="89" y="45" text-anchor="middle" font-size="12" font-weight="700" fill="#059669">${esc(wp.i18n.__("STEP 1", "form2sheet"))}</text>
								<text x="89" y="65" text-anchor="middle" font-size="13" font-weight="700" fill="#0f172a">${esc(wp.i18n.__("Enable Modules", "form2sheet"))}</text>
								<text x="89" y="82" text-anchor="middle" font-size="11" fill="#64748b">${esc(wp.i18n.__("GF / Fluent / CF7", "form2sheet"))}</text>

								<rect x="200" y="16" width="166" height="78" rx="10" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.5"/>
								<text x="283" y="45" text-anchor="middle" font-size="12" font-weight="700" fill="#059669">${esc(wp.i18n.__("STEP 2", "form2sheet"))}</text>
								<text x="283" y="65" text-anchor="middle" font-size="13" font-weight="700" fill="#0f172a">${esc(wp.i18n.__("Google OAuth", "form2sheet"))}</text>
								<text x="283" y="82" text-anchor="middle" font-size="11" fill="#64748b">${esc(wp.i18n.__("Connect 1+ Accounts", "form2sheet"))}</text>

								<rect x="394" y="16" width="166" height="78" rx="10" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.5"/>
								<text x="477" y="45" text-anchor="middle" font-size="12" font-weight="700" fill="#059669">${esc(wp.i18n.__("STEP 3", "form2sheet"))}</text>
								<text x="477" y="65" text-anchor="middle" font-size="13" font-weight="700" fill="#0f172a">${esc(wp.i18n.__("Setup Wizard", "form2sheet"))}</text>
								<text x="477" y="82" text-anchor="middle" font-size="11" fill="#64748b">${esc(wp.i18n.__("Map & Format Headers", "form2sheet"))}</text>

								<rect x="588" y="16" width="166" height="78" rx="10" fill="#ecfdf5" stroke="#059669" stroke-width="1.5"/>
								<text x="671" y="45" text-anchor="middle" font-size="12" font-weight="700" fill="#047857">${esc(wp.i18n.__("STEP 4", "form2sheet"))}</text>
								<text x="671" y="65" text-anchor="middle" font-size="13" font-weight="700" fill="#065f46">${esc(wp.i18n.__("Live Auto-Sync", "form2sheet"))}</text>
								<text x="671" y="82" text-anchor="middle" font-size="11" fill="#047857">${esc(wp.i18n.__("Instant Rows + Logs", "form2sheet"))}</text>
							</svg>
						</div>
						<div class="f2s-doc-grid">
							<div class="f2s-doc-step">
								<div class="f2s-doc-step-title"><span class="f2s-doc-step-tag">${esc(wp.i18n.__("Fast", "form2sheet"))}</span> ${esc(wp.i18n.__("Zero Frontend Bloat", "form2sheet"))}</div>
								<p>${esc(wp.i18n.__("No CSS or JS is loaded on public pages. Only active, installed form modules register hooks.", "form2sheet"))}</p>
							</div>
							<div class="f2s-doc-step">
								<div class="f2s-doc-step-title"><span class="f2s-doc-step-tag">${esc(wp.i18n.__("Secure", "form2sheet"))}</span> ${esc(wp.i18n.__("Encrypted Credentials", "form2sheet"))}</div>
								<p>${esc(wp.i18n.__("AES-256-CBC + HMAC-SHA256 token encryption, strict capability checks, and spreadsheet formula-injection protection.", "form2sheet"))}</p>
							</div>
						</div>
					</section>

					<section id="f2s-doc-oauth" class="f2s-doc-card">
						<h2><span class="f2s-doc-num">2</span> ${esc(wp.i18n.__("Google OAuth 2.0 Setup", "form2sheet"))}</h2>
						<p>${esc(wp.i18n.__("Connect one or more Google Cloud OAuth 2.0 Web Clients in", "form2sheet"))} <strong>${esc(wp.i18n.__("Settings", "form2sheet"))}</strong> ${esc(wp.i18n.__("before authorizing your Google accounts:", "form2sheet"))}</p>
						<ol class="f2s-doc-list">
							<li>${esc(wp.i18n.__("Open the", "form2sheet"))} <strong>${esc(wp.i18n.__("Google Cloud Console", "form2sheet"))}</strong> (quick link available in <strong>${esc(wp.i18n.__("Settings", "form2sheet"))}</strong>) and create or select a project.</li>
							<li>${esc(wp.i18n.__("Go to", "form2sheet"))} <strong>${esc(wp.i18n.__("APIs & Services → Library", "form2sheet"))}</strong> ${esc(wp.i18n.__("and enable both", "form2sheet"))} <strong>${esc(wp.i18n.__("Google Sheets API", "form2sheet"))}</strong> ${esc(wp.i18n.__("and", "form2sheet"))} <strong>${esc(wp.i18n.__("Google Drive API", "form2sheet"))}</strong>.</li>
							<li>${esc(wp.i18n.__("Configure your", "form2sheet"))} <strong>${esc(wp.i18n.__("OAuth consent screen", "form2sheet"))}</strong> (External or Internal) and publish the app or add your Google accounts as Test Users.</li>
							<li>${esc(wp.i18n.__("Go to", "form2sheet"))} <strong>${esc(wp.i18n.__("Credentials → Create Credentials → OAuth client ID → Web application", "form2sheet"))}</strong>.</li>
							<li>${esc(wp.i18n.__("Copy the", "form2sheet"))} <strong>${esc(wp.i18n.__("Authorized JavaScript Origin", "form2sheet"))}</strong> (your site domain) and <strong>${esc(wp.i18n.__("Authorized Redirect URI", "form2sheet"))}</strong> (<code>?page=form2sheet&amp;f2s_oauth_callback=1</code>) from <strong>${esc(wp.i18n.__("Form2Sheet → Settings", "form2sheet"))}</strong> ${esc(wp.i18n.__("and paste them into Google Cloud.", "form2sheet"))}</li>
							<li>${esc(wp.i18n.__("Click", "form2sheet"))} <strong>+ Add Credential</strong> ${esc(wp.i18n.__("in Form2Sheet Settings, enter a label, Client ID, and Client Secret, then click", "form2sheet"))} <strong>${esc(wp.i18n.__("Connect Account", "form2sheet"))}</strong>.</li>
						</ol>
						<div class="f2s-doc-callout">
							<strong>${esc(wp.i18n.__("Multi-Credential Support:", "form2sheet"))}</strong> You can store multiple OAuth 2.0 Credentials and connect multiple Google accounts. Each account tracks the credential it used so token refreshes never conflict.
						</div>
					</section>

					<section id="f2s-doc-modules" class="f2s-doc-card">
						<h2><span class="f2s-doc-num">3</span> ${esc(wp.i18n.__("Modules & Supported Form Plugins", "form2sheet"))}</h2>
						<p>${esc(wp.i18n.__("Visit the", "form2sheet"))} <strong>${esc(wp.i18n.__("Modules", "form2sheet"))}</strong> ${esc(wp.i18n.__("tab to manage which form integrations are active on your site:", "form2sheet"))}</p>
						<ul class="f2s-doc-list">
							<li><strong>${esc(wp.i18n.__("Instant Auto-Save:", "form2sheet"))}</strong> ${esc(wp.i18n.__("Toggling any installed module saves immediately with a confirmation toast (no extra Save button needed).", "form2sheet"))}</li>
							<li><strong>${esc(wp.i18n.__("Active Now:", "form2sheet"))}</strong> <strong>${esc(wp.i18n.__("Gravity Forms", "form2sheet"))}</strong>, <strong>${esc(wp.i18n.__("Fluent Forms", "form2sheet"))}</strong>, and <strong>${esc(wp.i18n.__("Contact Form 7", "form2sheet"))}</strong> (full shortcode tag &amp; piped-value mapping, special mail tags, conditional logic, and form list status badges).</li>
							<li><strong>${esc(wp.i18n.__("Roadmap:", "form2sheet"))}</strong> ${esc(wp.i18n.__("WPForms, Ninja Forms, Formidable Forms, Forminator, Elementor Forms, WS Form, Everest Forms, JetFormBuilder, and MetForm.", "form2sheet"))}</li>
							<li><strong>${esc(wp.i18n.__("Forms List Status Column:", "form2sheet"))}</strong> ${esc(wp.i18n.__("Enabled modules automatically show a compact", "form2sheet"))} <strong>${esc(wp.i18n.__("Sheet Integration", "form2sheet"))}</strong> ${esc(wp.i18n.__("column (", "form2sheet"))}<code>${esc(wp.i18n.__("Connected", "form2sheet"))}</code> / <code>${esc(wp.i18n.__("Not Connected", "form2sheet"))}</code>) on their WordPress Forms list screen.</li>
						</ul>
					</section>

					<section id="f2s-doc-wizard" class="f2s-doc-card">
						<h2><span class="f2s-doc-num">4</span> ${esc(wp.i18n.__("Setup Wizard (5-Step Guide)", "form2sheet"))}</h2>
						<p>${esc(wp.i18n.__("Click", "form2sheet"))} <strong>${esc(wp.i18n.__("Setup Wizard", "form2sheet"))}</strong> ${esc(wp.i18n.__("or", "form2sheet"))} <strong>+ New Integration</strong> ${esc(wp.i18n.__("to connect a form to Google Sheets in 5 guided steps:", "form2sheet"))}</p>
						<div class="f2s-doc-grid">
							<div class="f2s-doc-step">
								<div class="f2s-doc-step-title"><span class="f2s-doc-step-tag">${esc(wp.i18n.__("Step 1", "form2sheet"))}</span> ${esc(wp.i18n.__("Google Account", "form2sheet"))}</div>
								<p>${esc(wp.i18n.__("Choose an already connected Google account or click", "form2sheet"))} <strong>+ Add Google Account</strong> ${esc(wp.i18n.__("to authorize a new one (redirects to Settings if no OAuth credential is saved yet).", "form2sheet"))}</p>
							</div>
							<div class="f2s-doc-step">
								<div class="f2s-doc-step-title"><span class="f2s-doc-step-tag">${esc(wp.i18n.__("Step 2", "form2sheet"))}</span> ${esc(wp.i18n.__("Source & Form", "form2sheet"))}</div>
								<p>${esc(wp.i18n.__("Pick your enabled Form Plugin and Form, give the integration an optional custom name, and use", "form2sheet"))} <strong>${esc(wp.i18n.__("Refresh", "form2sheet"))}</strong> ${esc(wp.i18n.__("if you just created a new form.", "form2sheet"))}</p>
							</div>
							<div class="f2s-doc-step">
								<div class="f2s-doc-step-title"><span class="f2s-doc-step-tag">${esc(wp.i18n.__("Step 3", "form2sheet"))}</span> ${esc(wp.i18n.__("Sheet & Tab", "form2sheet"))}</div>
								<p>${esc(wp.i18n.__("Select an existing Google Spreadsheet or click", "form2sheet"))} <strong>+ Create Spreadsheet</strong>, choose a worksheet tab, and set <strong>${esc(wp.i18n.__("Header Row Options", "form2sheet"))}</strong> (Freeze Header Row, Bold Header, Header Background Fill, Auto-Resize Columns, Insert Above Existing Data).</p>
							</div>
							<div class="f2s-doc-step">
								<div class="f2s-doc-step-title"><span class="f2s-doc-step-tag">${esc(wp.i18n.__("Step 4", "form2sheet"))}</span> ${esc(wp.i18n.__("Column Mapping", "form2sheet"))}</div>
								<p>${esc(wp.i18n.__("Auto-map columns, reorder with", "form2sheet"))} <code>↑</code>/<code>↓</code> + <strong>${esc(wp.i18n.__("Sync Order to Sheet", "form2sheet"))}</strong>, use <strong>+ Add Custom Header</strong> (supports spaces, letters, numbers, <code>-</code>, <code>_</code>), edit/delete headers, run <strong>${esc(wp.i18n.__("Detect Form Fields", "form2sheet"))}</strong> ${esc(wp.i18n.__("or", "form2sheet"))} <strong>${esc(wp.i18n.__("Re-Detect Columns", "form2sheet"))}</strong>, and open the exact tab via <strong>${esc(wp.i18n.__("Open Google Sheet", "form2sheet"))}</strong>.</p>
							</div>
						</div>
						<div class="f2s-doc-step" style="margin-top:4px;">
							<div class="f2s-doc-step-title"><span class="f2s-doc-step-tag">${esc(wp.i18n.__("Step 5", "form2sheet"))}</span> ${esc(wp.i18n.__("Review Rules & Activate", "form2sheet"))}</div>
							<p>${esc(wp.i18n.__("Configure", "form2sheet"))} <strong>${esc(wp.i18n.__("Sync Mode", "form2sheet"))}</strong> (Global / Real-Time / Background), <strong>${esc(wp.i18n.__("Duplicate Prevention", "form2sheet"))}</strong> (Allow / Skip / Update by Match Column), <strong>${esc(wp.i18n.__("Value Input Option", "form2sheet"))}</strong> (<code>USER_ENTERED</code> ${esc(wp.i18n.__("vs", "form2sheet"))} <code>${esc(wp.i18n.__("RAW", "form2sheet"))}</code>), <strong>${esc(wp.i18n.__("Date Format Override", "form2sheet"))}</strong> (presets or Custom Format), and optional <strong>${esc(wp.i18n.__("Conditional Logic Rules", "form2sheet"))}</strong> (<code>${esc(wp.i18n.__("Match ALL", "form2sheet"))}</code> ${esc(wp.i18n.__("or", "form2sheet"))} <code>${esc(wp.i18n.__("Match ANY", "form2sheet"))}</code>).</p>
						</div>
						<div class="f2s-doc-callout">
							<strong>${esc(wp.i18n.__("Live Safety Check:", "form2sheet"))}</strong> ${esc(wp.i18n.__("Clicking", "form2sheet"))} <strong>${esc(wp.i18n.__("Continue →", "form2sheet"))}</strong> on Step 4 verifies live against Google Sheets that your form, spreadsheet, tab, and Row 1 headers have not changed externally before you reach Step 5.
						</div>
					</section>

					<section id="f2s-doc-dashboard" class="f2s-doc-card">
						<h2><span class="f2s-doc-num">5</span> ${esc(wp.i18n.__("Dashboard & Analytics", "form2sheet"))}</h2>
						<p>${esc(wp.i18n.__("The", "form2sheet"))} <strong>${esc(wp.i18n.__("Dashboard", "form2sheet"))}</strong> ${esc(wp.i18n.__("gives you an instant operational overview:", "form2sheet"))}</p>
						<ul class="f2s-doc-list">
							<li><strong>${esc(wp.i18n.__("KPI Cards:", "form2sheet"))}</strong> ${esc(wp.i18n.__("Total Synced Entries, Failed Syncs, Active Integrations, and Overall Success Rate.", "form2sheet"))}</li>
							<li><strong>${esc(wp.i18n.__("14-Day Sync Activity Chart:", "form2sheet"))}</strong> ${esc(wp.i18n.__("Interactive SVG bar chart comparing daily synced vs. failed deliveries over the last 14 days.", "form2sheet"))}</li>
							<li><strong>${esc(wp.i18n.__("Available Forms & Entries Card:", "form2sheet"))}</strong> ${esc(wp.i18n.__("Lists every active form across enabled plugins with its total entry count and quick connect/manage status.", "form2sheet"))}</li>
							<li><strong>${esc(wp.i18n.__("Recent Sync Activity:", "form2sheet"))}</strong> ${esc(wp.i18n.__("Live feed of the latest 8 sync events with status pills and row numbers.", "form2sheet"))}</li>
						</ul>
					</section>

					<section id="f2s-doc-integrations" class="f2s-doc-card">
						<h2><span class="f2s-doc-num">6</span> ${esc(wp.i18n.__("Integrations & Manual Backfill", "form2sheet"))}</h2>
						<p>${esc(wp.i18n.__("Manage all form-to-sheet mappings from the", "form2sheet"))} <strong>${esc(wp.i18n.__("Integrations", "form2sheet"))}</strong> ${esc(wp.i18n.__("tab:", "form2sheet"))}</p>
						<ul class="f2s-doc-list">
							<li><strong>${esc(wp.i18n.__("Source Form Column:", "form2sheet"))}</strong> ${esc(wp.i18n.__("Displays", "form2sheet"))} <code>#ID</code> + clickable form title (opens the form editor), plugin source label, and clickable entry count (opens the form’s entries page).</li>
							<li><strong>${esc(wp.i18n.__("Configuration Column:", "form2sheet"))}</strong> ${esc(wp.i18n.__("Shows a truncated Google Sheet link (20-char display, full name on hover) that opens the exact tab (", "form2sheet"))}<code>#gid=...</code>), connected account email, and a <strong>Config ▾</strong> ${esc(wp.i18n.__("popover for Sync Mode, Duplicates, and Logic rules.", "form2sheet"))}</li>
							<li><strong>${esc(wp.i18n.__("Actions Column:", "form2sheet"))}</strong> ${esc(wp.i18n.__("Pause/activate switch,", "form2sheet"))} <strong>${esc(wp.i18n.__("Edit", "form2sheet"))}</strong>, <strong>${esc(wp.i18n.__("Sync Entries", "form2sheet"))}</strong> (Manual Backfill modal with <em>${esc(wp.i18n.__("Skip Already Synced", "form2sheet"))}</em>, <em>${esc(wp.i18n.__("Skip Duplicates by Column", "form2sheet"))}</em>, <em>${esc(wp.i18n.__("Update Existing Rows", "form2sheet"))}</em>, or <em>${esc(wp.i18n.__("Sync All", "form2sheet"))}</em>), and a <code>⋯</code> ${esc(wp.i18n.__("menu for", "form2sheet"))} <strong>${esc(wp.i18n.__("Add & Freeze Header Row", "form2sheet"))}</strong>, <strong>${esc(wp.i18n.__("Send Test Row", "form2sheet"))}</strong>, and <strong>${esc(wp.i18n.__("Delete Integration", "form2sheet"))}</strong>.</li>
						</ul>
					</section>

					<section id="f2s-doc-logs" class="f2s-doc-card">
						<h2><span class="f2s-doc-num">7</span> ${esc(wp.i18n.__("Sync Logs & Retries", "form2sheet"))}</h2>
						<p>${esc(wp.i18n.__("Track every real-time, background, and manual sync attempt in the", "form2sheet"))} <strong>${esc(wp.i18n.__("Sync Logs", "form2sheet"))}</strong> ${esc(wp.i18n.__("tab:", "form2sheet"))}</p>
						<ul class="f2s-doc-list">
							<li><strong>${esc(wp.i18n.__("Filter & Paginate:", "form2sheet"))}</strong> ${esc(wp.i18n.__("Filter by status (", "form2sheet"))}<code>${esc(wp.i18n.__("Synced", "form2sheet"))}</code>, <code>${esc(wp.i18n.__("Failed", "form2sheet"))}</code>, <code>${esc(wp.i18n.__("Pending", "form2sheet"))}</code>, <code>${esc(wp.i18n.__("Skipped", "form2sheet"))}</code>) or by specific integration, with 25 rows per page and execution latency in milliseconds.</li>
							<li><strong>${esc(wp.i18n.__("Smart Retries:", "form2sheet"))}</strong> ${esc(wp.i18n.__("Failed and skipped entries display a", "form2sheet"))} <strong>${esc(wp.i18n.__("Retry", "form2sheet"))}</strong> ${esc(wp.i18n.__("button (hidden for already-synced rows to prevent duplicates), plus a bulk", "form2sheet"))} <strong>${esc(wp.i18n.__("Retry Failed", "form2sheet"))}</strong> ${esc(wp.i18n.__("button and", "form2sheet"))} <strong>${esc(wp.i18n.__("Clear Logs", "form2sheet"))}</strong> ${esc(wp.i18n.__("action.", "form2sheet"))}</li>
							<li><strong>${esc(wp.i18n.__("Optional Visibility:", "form2sheet"))}</strong> ${esc(wp.i18n.__("You can hide the Sync Logs tab from", "form2sheet"))} <strong>${esc(wp.i18n.__("Settings", "form2sheet"))}</strong> ${esc(wp.i18n.__("while still recording logs cleanly in the background.", "form2sheet"))}</li>
						</ul>
					</section>

					<section id="f2s-doc-settings" class="f2s-doc-card">
						<h2><span class="f2s-doc-num">8</span> ${esc(wp.i18n.__("Settings & Security", "form2sheet"))}</h2>
						<p>${esc(wp.i18n.__("Configure global defaults and review built-in security protections in", "form2sheet"))} <strong>${esc(wp.i18n.__("Settings", "form2sheet"))}</strong>:</p>
						<ul class="f2s-doc-list">
							<li><strong>${esc(wp.i18n.__("Global Defaults:", "form2sheet"))}</strong> ${esc(wp.i18n.__("Default Sync Mode, Submission Date Format (presets + Custom Format), Max Auto-Retries (WP-Cron), and Log Retention Days.", "form2sheet"))}</li>
							<li><strong>${esc(wp.i18n.__("Admin UI Toggles:", "form2sheet"))}</strong> ${esc(wp.i18n.__("Show/hide the", "form2sheet"))} <code>${esc(wp.i18n.__("Sheet Integration", "form2sheet"))}</code> ${esc(wp.i18n.__("column on form lists, show/hide the", "form2sheet"))} <code>${esc(wp.i18n.__("Sync Logs", "form2sheet"))}</code> ${esc(wp.i18n.__("tab, enable Debug Mode, and opt-in to", "form2sheet"))} <em>${esc(wp.i18n.__("Remove all plugin tables & settings on uninstall", "form2sheet"))}</em> (unchecked by default).</li>
							<li><strong>${esc(wp.i18n.__("Security Architecture:", "form2sheet"))}</strong> ${esc(wp.i18n.__("AES-256-CBC + HMAC-SHA256 encryption at rest, non-autoloaded OAuth credentials,", "form2sheet"))} <code>manage_options</code> + nonce checks on every AJAX endpoint, prepared SQL queries, and automatic formula-injection neutralization.</li>
						</ul>
					</section>

					<section id="f2s-doc-faq" class="f2s-doc-card">
						<h2><span class="f2s-doc-num">9</span> ${esc(wp.i18n.__("Frequently Asked Questions", "form2sheet"))}</h2>
						<p>${esc(wp.i18n.__("Search by keyword or filter by topic to find quick answers and troubleshooting steps.", "form2sheet"))}</p>

						<div class="f2s-faq-toolbar">
							<div class="f2s-faq-search-wrap">
								<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
								<input type="search" id="f2s-faq-search" class="f2s-faq-search-input" placeholder="${esc(wp.i18n.__("Search FAQs (e.g. redirect_uri, duplicate, backfill, cron, custom header, security)…", "form2sheet"))}" aria-label="${esc(wp.i18n.__("Search Frequently Asked Questions", "form2sheet"))}">
							</div>
							<div class="f2s-faq-cats">
								<div class="f2s-faq-cat-list" role="group" aria-label="${esc(wp.i18n.__("Filter FAQs by category", "form2sheet"))}">
									<button type="button" class="f2s-faq-cat is-active" data-cat="all">${esc(wp.i18n.__("All", "form2sheet"))}</button>
									<button type="button" class="f2s-faq-cat" data-cat="oauth">${esc(wp.i18n.__("OAuth & Setup", "form2sheet"))}</button>
									<button type="button" class="f2s-faq-cat" data-cat="mapping">${esc(wp.i18n.__("Mapping & Headers", "form2sheet"))}</button>
									<button type="button" class="f2s-faq-cat" data-cat="sync">${esc(wp.i18n.__("Sync & Modules", "form2sheet"))}</button>
									<button type="button" class="f2s-faq-cat" data-cat="duplicates">${esc(wp.i18n.__("Duplicates & Backfill", "form2sheet"))}</button>
									<button type="button" class="f2s-faq-cat" data-cat="security">${esc(wp.i18n.__("Security & Uninstall", "form2sheet"))}</button>
								</div>
								<span id="f2s-faq-count" class="f2s-faq-count">Showing ${faqs.length} of ${faqs.length} questions</span>
							</div>
						</div>

						<div id="f2s-faq-list">
							${faqs.map((item, idx) => `
								<details class="f2s-faq-item" data-cat="${esc(item.cat)}" ${idx === 0 ? 'open' : ''}>
									<summary>
										<span>${esc(item.q)}</span>
										<span style="color:#64748b;font-size:12px;">▾</span>
									</summary>
									<div class="f2s-faq-body">${item.a}</div>
								</details>
							`).join('')}
						</div>
						<div id="f2s-faq-empty" class="f2s-empty f2s-hidden" style="padding:24px 12px;">
							<h3>${esc(wp.i18n.__("No matching FAQs found", "form2sheet"))}</h3>
							<p>${esc(wp.i18n.__("Try a different keyword or clear the search filter.", "form2sheet"))}</p>
							<button type="button" class="f2s-btn f2s-btn-sm" id="f2s-faq-reset">${esc(wp.i18n.__("Reset Search", "form2sheet"))}</button>
						</div>
					</section>
				</article>
			</div>
		`;

		// Interactive Quick FAQ Search & Category Filter
		const searchInput = document.getElementById('f2s-faq-search');
		const countEl = document.getElementById('f2s-faq-count');
		const emptyEl = document.getElementById('f2s-faq-empty');
		const resetBtn = document.getElementById('f2s-faq-reset');
		let activeCat = 'all';

		function filterFaqs() {
			const q = (searchInput ? searchInput.value : '').trim().toLowerCase();
			const items = Array.from(el.querySelectorAll('.f2s-faq-item'));
			let visible = 0;
			items.forEach((node) => {
				const catOk = activeCat === 'all' || node.dataset.cat === activeCat;
				const textOk = !q || node.textContent.toLowerCase().includes(q);
				const show = catOk && textOk;
				node.classList.toggle('f2s-hidden', !show);
				if (show) {
					visible++;
					if (q) node.setAttribute('open', '');
				}
			});
			if (countEl) {
				const countMessage = wp.i18n._n( 'Showing %1$d of %2$d question', 'Showing %1$d of %2$d questions', visible, 'form2sheet' );
				countEl.textContent = wp.i18n.sprintf( countMessage, visible, items.length );
			}
			if (emptyEl) emptyEl.classList.toggle('f2s-hidden', visible > 0);
		}

		if (searchInput) {
			searchInput.addEventListener('input', filterFaqs);
		}
		el.querySelectorAll('.f2s-faq-cat').forEach((btn) => {
			btn.addEventListener('click', () => {
				activeCat = btn.dataset.cat || 'all';
				el.querySelectorAll('.f2s-faq-cat').forEach((b) => b.classList.toggle('is-active', b === btn));
				filterFaqs();
			});
		});
		if (resetBtn) {
			resetBtn.addEventListener('click', () => {
				activeCat = 'all';
				if (searchInput) searchInput.value = '';
				el.querySelectorAll('.f2s-faq-cat').forEach((b) => b.classList.toggle('is-active', b.dataset.cat === 'all'));
				filterFaqs();
			});
		}

		// Smooth TOC click + Scroll-Spy active section highlight
		const tocLinks = Array.from(el.querySelectorAll('.f2s-docs-toc-link'));
		tocLinks.forEach((link) => {
			link.addEventListener('click', (e) => {
				e.preventDefault();
				const target = el.querySelector(link.getAttribute('href'));
				if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
				tocLinks.forEach((l) => l.classList.toggle('is-active', l === link));
			});
		});

		if (!docsScrollBound) {
			docsScrollBound = true;
			window.addEventListener('scroll', () => {
				if (state.activeTab !== 'docs') return;
				const panel = document.getElementById('f2s-panel-docs');
				if (!panel) return;
				const links = Array.from(panel.querySelectorAll('.f2s-docs-toc-link'));
				const sections = Array.from(panel.querySelectorAll('.f2s-doc-card[id]'));
				let currentId = sections[0] ? sections[0].id : '';
				sections.forEach((sec) => {
					if (sec.getBoundingClientRect().top <= 120) {
						currentId = sec.id;
					}
				});
				links.forEach((l) => l.classList.toggle('is-active', l.getAttribute('href') === `#${currentId}`));
			}, { passive: true });
		}
	}

	/* ======================================================================
	   Events
	   ====================================================================== */
	function bindEvents() {
		document.getElementById('f2s-modal-close').addEventListener('click', closeModal);
		document.getElementById('f2s-modal-backdrop').addEventListener('click', (e) => {
			if (e.target.id === 'f2s-modal-backdrop') closeModal();
		});
		document.addEventListener('keydown', (e) => {
			if (e.key === 'Escape') {
				const backdrop = document.getElementById('f2s-modal-backdrop');
				if (backdrop && !backdrop.classList.contains('f2s-hidden')) {
					closeModal();
				}
			}
		});

		document.querySelectorAll('.f2s-nav-tab').forEach((btn) => {
			btn.addEventListener('click', () => {
				if (btn.dataset.tab === 'wizard' && state.activeTab !== 'wizard' && Number(state.wizard && state.wizard.id) > 0) {
					state.wizard = createEmptyWizard();
				}
				if (btn.dataset.tab === 'integrations' && state.integrationsFilterFormId) {
					clearIntegrationFilter();
				}
				switchTab(btn.dataset.tab);
			});
		});

		document.getElementById('f2s-quick-new-feed').addEventListener('click', () => {
			state.wizard = createEmptyWizard();
			switchTab('wizard');
		});

		const app = document.getElementById('f2s-app');

		app.addEventListener('click', async (e) => {
			const ddToggle = e.target.closest('.f2s-dropdown-toggle');
			if (ddToggle) {
				const dd = ddToggle.closest('.f2s-dropdown');
				const wasOpen = dd.classList.contains('is-open');
				document.querySelectorAll('.f2s-dropdown.is-open').forEach((d) => d.classList.remove('is-open'));
				if (!wasOpen) dd.classList.add('is-open');
				return;
			}
			if (!e.target.closest('.f2s-dropdown')) {
				document.querySelectorAll('.f2s-dropdown.is-open').forEach((d) => d.classList.remove('is-open'));
			}

			const configToggle = e.target.closest('.f2s-config-toggle');
			if (configToggle) {
				const wrap = configToggle.closest('.f2s-config-popover-wrap');
				const drawer = wrap ? wrap.querySelector('.f2s-config-drawer') : null;
				const wasOpen = drawer && !drawer.classList.contains('f2s-hidden');
				document.querySelectorAll('.f2s-config-drawer').forEach((d) => d.classList.add('f2s-hidden'));
				document.querySelectorAll('.f2s-config-toggle').forEach((b) => {
					b.setAttribute('aria-expanded', 'false');
					b.textContent = wp.i18n.__("Config ▾", "form2sheet");
				});
				if (drawer && !wasOpen) {
					drawer.classList.remove('f2s-hidden');
					configToggle.setAttribute('aria-expanded', 'true');
					configToggle.textContent = wp.i18n.__("Config ▴", "form2sheet");
				}
				return;
			}
			if (!e.target.closest('.f2s-config-popover-wrap')) {
				document.querySelectorAll('.f2s-config-drawer').forEach((d) => d.classList.add('f2s-hidden'));
				document.querySelectorAll('.f2s-config-toggle').forEach((b) => {
					b.setAttribute('aria-expanded', 'false');
					b.textContent = wp.i18n.__("Config ▾", "form2sheet");
				});
			}

			const gotoBtn = e.target.closest('[data-goto]');
			if (gotoBtn) {
				switchTab(gotoBtn.dataset.goto);
				return;
			}

			if (e.target.closest('#f2s-start-first-wizard, #f2s-new-feed-btn')) {
				state.wizard = createEmptyWizard();
				switchTab('wizard');
				return;
			}

			const connectFormBtn = e.target.closest('.f2s-connect-form-btn');
			if (connectFormBtn) {
				state.wizard = createEmptyWizard(connectFormBtn.dataset.formId, connectFormBtn.dataset.source);
				switchTab('wizard');
				return;
			}

			if (e.target.closest('#f2s-clear-feed-filter')) {
				clearIntegrationFilter();
				renderIntegrations();
				return;
			}

			if (e.target.closest('#f2s-save-onboarding')) {
				const selected = Array.from(document.querySelectorAll('.f2s-onboard-module:checked')).map((el) => el.value);
				try {
					const res = await api('f2s_save_enabled_modules', { modules: selected });
					toast(res.message, 'success');
					closeModal();
					state.formsBySource = {};
					await refreshDashboard(true);
				} catch (err) {
					toast(err.message, 'error');
				}
				return;
			}

			if (e.target.closest('#f2s-copy-origin')) {
				const input = document.getElementById('f2s-js-origin');
				copyToClipboard(input ? input.value : '');
				return;
			}

			if (e.target.closest('#f2s-copy-redirect')) {
				const input = document.getElementById('f2s-redirect-uri');
				copyToClipboard(input ? input.value : '');
				return;
			}

			if (e.target.closest('#f2s-add-cred-btn')) {
				openCredentialModal();
				return;
			}

			const editCredBtn = e.target.closest('.f2s-edit-cred-btn');
			if (editCredBtn) {
				const cred = ((state.dashboard && state.dashboard.oauth_credentials) || []).find((c) => c.id === editCredBtn.dataset.credId);
				if (cred) openCredentialModal(cred);
				return;
			}

			const delCredBtn = e.target.closest('.f2s-delete-cred-btn');
			if (delCredBtn) {
				if (!confirm(wp.i18n.__("Delete this OAuth credential? Existing accounts connected with it may fail to refresh tokens.", "form2sheet"))) return;
				try {
					const res = await api('f2s_delete_oauth_credential', { credential_id: delCredBtn.dataset.credId });
					toast(res.message, 'success');
					refreshDashboard();
				} catch (err) {
					toast(err.message, 'error');
				}
				return;
			}

			const connectCredBtn = e.target.closest('.f2s-connect-cred-btn');
			if (connectCredBtn) {
				try {
					const res = await api('f2s_get_oauth_url', { credential_id: connectCredBtn.dataset.credId || '' });
					window.location.href = res.auth_url;
				} catch (err) {
					toast(err.message, 'error');
				}
				return;
			}

			if (e.target.closest('#f2s-wiz-add-account')) {
				const creds = ((state.dashboard && state.dashboard.oauth_credentials) || []).filter((c) => c.is_configured);
				if (creds.length > 1) {
					openModal(wp.i18n.__("Choose OAuth Credential", "form2sheet"), `
						<p style="margin-top:0;color:#475569;font-size:13.5px;">${esc(wp.i18n.__("Select which Google Cloud OAuth 2.0 Credential to use for this account:", "form2sheet"))}</p>
						<div style="display:flex;flex-direction:column;gap:8px;">
							${creds.map((c) => `
								<button type="button" class="f2s-btn f2s-connect-cred-btn" data-cred-id="${esc(c.id)}" style="justify-content:space-between;">
									<span><strong>${esc(c.label)}</strong></span>
									<span style="font-size:11.5px;color:#64748b;">${esc(wp.i18n.__("Connect →", "form2sheet"))}</span>
								</button>
							`).join('')}
						</div>
					`);
					return;
				}
				try {
					const res = await api('f2s_get_oauth_url', { credential_id: creds[0] ? creds[0].id : '' });
					window.location.href = res.auth_url;
				} catch (err) {
					toast(err.message, 'error');
				}
				return;
			}

			const discBtn = e.target.closest('.f2s-disconnect-account');
			if (discBtn) {
				if (!confirm(cfg.i18n.confirmDisconnect)) return;
				try {
					const res = await api('f2s_disconnect_account', { account_id: discBtn.dataset.id });
					toast(res.message, 'success');
					refreshDashboard();
				} catch (err) {
					toast(err.message, 'error');
				}
				return;
			}

			const editFeedBtn = e.target.closest('.f2s-edit-feed');
			if (editFeedBtn) {
				const feedId = Number(editFeedBtn.dataset.id);
				const feed = (state.dashboard.feeds || []).find((f) => Number(f.id) === feedId);
				if (feed) {
					await ensureFormsLoaded(feed.source_plugin).catch(() => { });
					const ffRes = await api('f2s_get_form_fields', { source_plugin: feed.source_plugin, form_id: feed.form_id }).catch(() => ({ fields: [] }));
					const base = createEmptyWizard(feed.form_id, feed.source_plugin);
					state.wizard = {
						...base,
						...feed,
						headerOptions: {
							...base.headerOptions,
							...((feed.settings && feed.settings.header_options) || {}),
						},
						step: 2,
						form_fields: ffRes.fields || [],
					};
					switchTab('wizard');
				}
				return;
			}

			const runDropdownAction = async (btn, loadingText, actionName) => {
				const origHtml = btn.innerHTML;
				const dd = btn.closest('.f2s-dropdown');
				const toggleBtn = dd ? dd.querySelector('.f2s-dropdown-toggle') : null;
				const origToggleHtml = toggleBtn ? toggleBtn.innerHTML : '';
				btn.disabled = true;
				btn.innerHTML = `<span style="display:inline-flex;align-items:center;gap:6px;"><span class="f2s-spinner" aria-hidden="true"></span><span>${esc(loadingText)}</span></span>`;
				if (toggleBtn) {
					toggleBtn.disabled = true;
					toggleBtn.innerHTML = `<span class="f2s-spinner" aria-hidden="true"></span>`;
				}
				try {
					const res = await api(actionName, { feed_id: btn.dataset.id });
					toast(res.message, 'success');
				} catch (err) {
					toast(err.message, 'error');
				} finally {
					btn.disabled = false;
					btn.innerHTML = origHtml;
					if (toggleBtn) {
						toggleBtn.disabled = false;
						toggleBtn.innerHTML = origToggleHtml;
					}
					if (dd) dd.classList.remove('is-open');
				}
			};

			const freezeBtn = e.target.closest('.f2s-freeze-header');
			if (freezeBtn) {
				await runDropdownAction(freezeBtn, 'Applying…', 'f2s_set_freeze_header');
				return;
			}

			const testFeedBtn = e.target.closest('.f2s-test-feed');
			if (testFeedBtn) {
				await runDropdownAction(testFeedBtn, 'Sending…', 'f2s_test_feed_sync');
				return;
			}

			const manualSyncBtn = e.target.closest('.f2s-manual-sync');
			if (manualSyncBtn) {
				const fid = Number(manualSyncBtn.dataset.id);
				const feed = ((state.dashboard && state.dashboard.feeds) || []).find((f) => Number(f.id) === fid);
				const mappedCols = (feed && Array.isArray(feed.field_mapping))
					? feed.field_mapping.filter((m) => m.source_key)
					: [];
				const colOptions = mappedCols.length
					? mappedCols.map((m) => `<option value="${esc(m.column_index)}">${esc(wp.i18n.sprintf(wp.i18n.__('Column %1$s — %2$s', 'form2sheet'), m.column, m.sheet_header || m.source_key))}</option>`).join('')
					: `<option value="0">${esc(wp.i18n.__('Column A (First Column)', 'form2sheet'))}</option>`;

				openModal(wp.i18n.__("Manual Backfill Sync", "form2sheet"), `
					<p style="margin-top:0;color:#475569;font-size:13.5px;">${esc(wp.i18n.__("Choose how existing entries should be synced to Google Sheets to prevent duplicates.", "form2sheet"))}</p>
					<div class="f2s-field">
						<label class="f2s-label" for="f2s-backfill-mode">${esc(wp.i18n.__("Sync Mode", "form2sheet"))}</label>
						<select id="f2s-backfill-mode" class="f2s-select">
							<option value="skip_synced" selected>${esc(wp.i18n.__("Skip Already Synced Entries (Recommended — Fast)", "form2sheet"))}</option>
							<option value="dedupe_skip">${esc(wp.i18n.__("Skip Duplicates Matching a Specific Column (ID / Name / Email)", "form2sheet"))}</option>
							<option value="dedupe_update">${esc(wp.i18n.__("Update Existing Rows Matching a Specific Column (Upsert)", "form2sheet"))}</option>
							<option value="all">${esc(wp.i18n.__("Sync All Entries (Allow Duplicates)", "form2sheet"))}</option>
						</select>
					</div>
					<div class="f2s-field f2s-hidden" id="f2s-backfill-col-wrap">
						<label class="f2s-label" for="f2s-backfill-col">${esc(wp.i18n.__("Match Column in Google Sheet", "form2sheet"))}</label>
						<select id="f2s-backfill-col" class="f2s-select">${colOptions}</select>
						<span class="f2s-help">${esc(wp.i18n.__("Rows with matching values in this column will be skipped or updated.", "form2sheet"))}</span>
					</div>
					<div class="f2s-field">
						<label class="f2s-label" for="f2s-backfill-limit">${esc(wp.i18n.__("Batch Size (1–50)", "form2sheet"))}</label>
						<input type="number" id="f2s-backfill-limit" class="f2s-input" value="20" min="1" max="50">
					</div>
					<div id="f2s-backfill-progress" class="f2s-help" style="margin-bottom:10px;"></div>
					<button type="button" class="f2s-btn f2s-btn-primary" id="f2s-run-backfill" data-id="${esc(fid)}">${esc(wp.i18n.__("Start Manual Sync", "form2sheet"))}</button>
				`);

				const modeEl = document.getElementById('f2s-backfill-mode');
				const colWrap = document.getElementById('f2s-backfill-col-wrap');
				if (modeEl && colWrap) {
					modeEl.addEventListener('change', () => {
						const needsCol = modeEl.value === 'dedupe_skip' || modeEl.value === 'dedupe_update';
						colWrap.classList.toggle('f2s-hidden', !needsCol);
					});
				}
				return;
			}

			const runBackfillBtn = e.target.closest('#f2s-run-backfill');
			if (runBackfillBtn) {
				runBackfillBtn.disabled = true;
				const limitEl = document.getElementById('f2s-backfill-limit');
				const modeEl = document.getElementById('f2s-backfill-mode');
				const colEl = document.getElementById('f2s-backfill-col');
				const progressEl = document.getElementById('f2s-backfill-progress');
				const limit = Math.min(50, Math.max(1, Number(limitEl ? limitEl.value : 20) || 20));
				const backfillMode = modeEl ? modeEl.value : 'skip_synced';
				const dedupeColIndex = colEl ? Number(colEl.value || 0) : 0;
				let offset = 0;
				let totalSynced = 0;
				let totalSkipped = 0;
				let totalFailed = 0;
				let totalProcessed = 0;
				try {
					while (true) {
						runBackfillBtn.textContent = wp.i18n.sprintf( wp.i18n.__( 'Syncing… (%d)', 'form2sheet' ), totalProcessed );
						const res = await api('f2s_manual_sync_entries', {
							feed_id: runBackfillBtn.dataset.id,
							limit,
							offset,
							backfill_mode: backfillMode,
							dedupe_column_index: dedupeColIndex,
						});
						const processed = Number(res.processed || 0);
						const total = Number(res.total || 0);
						totalSynced += Number(res.synced || 0);
						totalSkipped += Number(res.skipped || 0);
						totalFailed += Number(res.failed || 0);
						totalProcessed += processed;
						offset += processed;
						if (progressEl) {
							const currentOffset = Math.min( offset, total );
							const progressMessage = total
								? wp.i18n._n( 'Processed %1$d of %2$d entry (%3$d synced, %4$d skipped, %5$d failed)…', 'Processed %1$d of %2$d entries (%3$d synced, %4$d skipped, %5$d failed)…', currentOffset, 'form2sheet' )
								: wp.i18n._n( 'Processed %1$d entry (%2$d synced, %3$d skipped, %4$d failed)…', 'Processed %1$d entries (%2$d synced, %3$d skipped, %4$d failed)…', totalProcessed, 'form2sheet' );
							progressEl.textContent = total
								? wp.i18n.sprintf( progressMessage, currentOffset, total, totalSynced, totalSkipped, totalFailed )
								: wp.i18n.sprintf( progressMessage, totalProcessed, totalSynced, totalSkipped, totalFailed );
						}
						if (processed < limit || processed === 0 || (total > 0 && offset >= total)) {
							break;
						}
					}
					toast(
						wp.i18n.sprintf( wp.i18n.__( 'Manual sync complete: %1$d synced, %2$d skipped, %3$d failed.', 'form2sheet' ), totalSynced, totalSkipped, totalFailed ),
						totalFailed > 0 && totalSynced === 0 ? 'error' : 'success'
					);
					closeModal();
					refreshDashboard();
				} catch (err) {
					toast(err.message, 'error');
					runBackfillBtn.disabled = false;
					runBackfillBtn.textContent = wp.i18n.__("Start Manual Sync", "form2sheet");
				}
				return;
			}

			const delFeedBtn = e.target.closest('.f2s-delete-feed');
			if (delFeedBtn) {
				if (!confirm(cfg.i18n.confirmDeleteFeed)) return;
				try {
					const res = await api('f2s_delete_feed', { feed_id: delFeedBtn.dataset.id });
					toast(res.message, 'success');
					refreshDashboard();
				} catch (err) {
					toast(err.message, 'error');
				}
				return;
			}

			if (e.target.closest('#f2s-wiz-prev')) {
				state.wizard.verificationError = null;
				state.wizard.step = Math.max(1, state.wizard.step - 1);
				renderWizard();
				return;
			}
			if (e.target.closest('#f2s-wiz-next')) {
				if (state.wizard.stepBusy || (state.wizard.step === 4 && state.wizard.orderChanged)) return;
				await handleWizardNext();
				return;
			}
			if (e.target.closest('#f2s-wiz-save')) {
				await handleWizardSave();
				return;
			}
			if (e.target.closest('#f2s-wiz-cancel-edit')) {
				state.wizard = createEmptyWizard();
				switchTab('integrations');
				return;
			}

			if (e.target.closest('#f2s-wiz-refresh-forms')) {
				state.wizard.loadingForms = true;
				renderWizard();
				try {
					await ensureFormsLoaded(state.wizard.source_plugin, true);
					toast(wp.i18n.__("Forms refreshed.", "form2sheet"), 'success');
				} catch (err) {
					toast(err.message, 'error');
				} finally {
					state.wizard.loadingForms = false;
					renderWizard();
				}
				return;
			}

			if (e.target.closest('#f2s-wiz-load-sheets')) {
				await loadWizardSpreadsheets();
				return;
			}

			if (e.target.closest('#f2s-wiz-refresh-sheets')) {
				await loadWizardSpreadsheets(true);
				toast(wp.i18n.__("Spreadsheets and worksheets refreshed.", "form2sheet"), 'success');
				return;
			}

			if (e.target.closest('#f2s-wiz-create-sheet-btn')) {
				openModal(wp.i18n.__("Create New Google Spreadsheet", "form2sheet"), `
					<div class="f2s-field">
						<label class="f2s-label" for="f2s-new-sheet-title">${esc(wp.i18n.__("Spreadsheet Title", "form2sheet"))}</label>
						<input type="text" id="f2s-new-sheet-title" class="f2s-input" placeholder="${esc(wp.i18n.__("e.g. Website Leads 2026", "form2sheet"))}">
					</div>
					<div class="f2s-field">
						<label class="f2s-label" for="f2s-new-tab-title">${esc(wp.i18n.__("Initial Worksheet Name", "form2sheet"))}</label>
						<input type="text" id="f2s-new-tab-title" class="f2s-input" value="Submissions">
					</div>
					<button type="button" class="f2s-btn f2s-btn-primary" id="f2s-confirm-create-sheet">${esc(wp.i18n.__("Create Spreadsheet", "form2sheet"))}</button>
				`);
				return;
			}

			if (e.target.closest('#f2s-confirm-create-sheet')) {
				const btn = document.getElementById('f2s-confirm-create-sheet');
				const title = document.getElementById('f2s-new-sheet-title').value.trim();
				const tab = document.getElementById('f2s-new-tab-title').value.trim() || 'Submissions';
				if (!title) {
					toast(wp.i18n.__("Please enter a Spreadsheet Title.", "form2sheet"), 'error');
					return;
				}
				if (btn) {
					btn.disabled = true;
					btn.innerHTML = `<span class="f2s-spinner" style="border-color:rgba(255,255,255,0.35);border-top-color:#fff;" aria-hidden="true"></span><span>${esc(wp.i18n.__("Creating Spreadsheet…", "form2sheet"))}</span>`;
				}
				try {
					const res = await api('f2s_create_spreadsheet', { account_id: state.wizard.account_id, title, sheet_name: tab });
					state.wizard.spreadsheets.unshift(res.spreadsheet);
					state.wizard.spreadsheet_id = res.spreadsheet.id;
					state.wizard.spreadsheet_name = res.spreadsheet.name;
					state.wizard.worksheets = [{ title: tab }];
					state.wizard.sheet_name = tab;
					closeModal();
					toast(wp.i18n.__("Spreadsheet created!", "form2sheet"), 'success');
					renderWizard();
				} catch (err) {
					toast(err.message, 'error');
					if (btn) {
						btn.disabled = false;
						btn.textContent = wp.i18n.__("Create Spreadsheet", "form2sheet");
					}
				}
				return;
			}

			const headerActionBtn = e.target.closest('#f2s-wiz-auto-headers, #f2s-wiz-step3-freeze-header');
			if (headerActionBtn) {
				const origHtml = headerActionBtn.innerHTML;
				headerActionBtn.disabled = true;
				headerActionBtn.innerHTML = `<span class="f2s-spinner" aria-hidden="true"></span><span>${esc(wp.i18n.__("Setting Headers…", "form2sheet"))}</span>`;
				setWizardNextBusy(true, 'Setting headers…');
				try {
					const opts = state.wizard.headerOptions || {};
					const res = await api('f2s_create_sheet_headers', {
						account_id: state.wizard.account_id,
						spreadsheet_id: state.wizard.spreadsheet_id,
						sheet_name: state.wizard.sheet_name,
						source_plugin: state.wizard.source_plugin,
						form_id: state.wizard.form_id,
						freeze_header: opts.freeze_header ? 1 : 0,
						bold_header: opts.bold_header ? 1 : 0,
						header_bg: opts.header_bg ? 1 : 0,
						auto_resize: opts.auto_resize ? 1 : 0,
						insert_above: opts.insert_above ? 1 : 0,
					});
					state.wizard.headers = res.headers || [];
					state.wizard.field_mapping = res.auto_mapping || [];
					state.wizard.verificationError = null;
					setWizardNextBusy(false);
					toast(res.message, 'success');
					renderWizard();
				} catch (err) {
					setWizardNextBusy(false);
					toast(err.message, 'error');
					headerActionBtn.disabled = false;
					headerActionBtn.innerHTML = origHtml;
				}
				return;
			}

			if (e.target.closest('#f2s-wiz-add-custom-header')) {
				openCustomHeaderModal(null);
				return;
			}

			const editHdrBtn = e.target.closest('.f2s-edit-header');
			if (editHdrBtn) {
				openCustomHeaderModal(Number(editHdrBtn.dataset.idx));
				return;
			}

			const delHdrBtn = e.target.closest('.f2s-del-header');
			if (delHdrBtn) {
				const idx = Number(delHdrBtn.dataset.idx);
				const item = state.wizard.field_mapping[idx];
				if (!item) return;
				if (!confirm(wp.i18n.sprintf(wp.i18n.__('Delete column %1$s ("%2$s") from Google Sheet? This will permanently remove that column from the sheet.', 'form2sheet'), item.column, item.sheet_header || wp.i18n.__('Empty', 'form2sheet')))) return;
				const origDelHtml = delHdrBtn.innerHTML;
				delHdrBtn.disabled = true;
				delHdrBtn.innerHTML = `<span class="f2s-spinner" aria-hidden="true"></span>`;
				setWizardNextBusy(true, 'Deleting column…');
				try {
					const res = await api('f2s_delete_custom_header', {
						account_id: state.wizard.account_id,
						spreadsheet_id: state.wizard.spreadsheet_id,
						sheet_name: state.wizard.sheet_name,
						col_index: idx,
					});
					state.wizard.field_mapping.splice(idx, 1);
					const dupIdx = Number(state.wizard.settings.duplicate_column_index);
					if (dupIdx === idx) state.wizard.settings.duplicate_column_index = 0;
					else if (dupIdx > idx) state.wizard.settings.duplicate_column_index = dupIdx - 1;
					state.wizard.field_mapping.forEach((col, i) => {
						col.column_index = i;
						let n = i;
						let letter = '';
						while (n >= 0) {
							letter = String.fromCharCode((n % 26) + 65) + letter;
							n = Math.floor(n / 26) - 1;
						}
						col.column = letter;
					});
					setWizardNextBusy(false);
					toast(res.message, 'success');
					renderWizard();
				} catch (err) {
					setWizardNextBusy(false);
					toast(err.message, 'error');
					delHdrBtn.disabled = false;
					delHdrBtn.innerHTML = origDelHtml;
				}
				return;
			}

			if (e.target.closest('#f2s-confirm-custom-header')) {
				const idxEl = document.getElementById('f2s-custom-header-idx');
				const input = document.getElementById('f2s-custom-header-name');
				const btn = document.getElementById('f2s-confirm-custom-header');
				const headerName = input ? input.value.trim() : '';
				const isEdit = idxEl && idxEl.value !== '';
				const editIdx = isEdit ? Number(idxEl.value) : -1;

				if (!/^[A-Za-z0-9 _-]+$/.test(headerName)) {
					return toast(wp.i18n.__("Custom Header Name may contain only letters, numbers, spaces, dashes (-), and underscores (_).", "form2sheet"), 'error');
				}
				if (btn) {
					btn.disabled = true;
					btn.innerHTML = `<span class="f2s-spinner" style="border-color:rgba(255,255,255,0.35);border-top-color:#fff;" aria-hidden="true"></span><span>${isEdit ? 'Updating…' : 'Adding…'}</span>`;
				}
				setWizardNextBusy(true, isEdit ? 'Updating header…' : 'Adding header…');
				try {
					if (isEdit) {
						const res = await api('f2s_update_custom_header', {
							account_id: state.wizard.account_id,
							spreadsheet_id: state.wizard.spreadsheet_id,
							sheet_name: state.wizard.sheet_name,
							header_name: headerName,
							col_index: editIdx,
						});
						state.wizard.field_mapping[editIdx].sheet_header = res.sheet_header;
						setWizardNextBusy(false);
						closeModal();
						toast(res.message, 'success');
						renderWizard();
					} else {
						const nextIndex = state.wizard.field_mapping.length;
						const res = await api('f2s_create_custom_header', {
							account_id: state.wizard.account_id,
							spreadsheet_id: state.wizard.spreadsheet_id,
							sheet_name: state.wizard.sheet_name,
							header_name: headerName,
							col_index: nextIndex,
						});
						state.wizard.field_mapping.push({
							column_index: Number(res.column_index),
							column: res.column,
							sheet_header: res.sheet_header,
							source_key: '',
							custom_value: '',
						});
						setWizardNextBusy(false);
						closeModal();
						toast(res.message, 'success');
						renderWizard();
					}
				} catch (err) {
					setWizardNextBusy(false);
					toast(err.message, 'error');
					if (btn) {
						btn.disabled = false;
						btn.textContent = isEdit ? wp.i18n.__('Update Header in Google Sheet', 'form2sheet') : wp.i18n.__('Add Header to Google Sheet', 'form2sheet');
					}
				}
				return;
			}

			const gotoStepBtn = e.target.closest('.f2s-wiz-goto-step');
			if (gotoStepBtn) {
				state.wizard.verificationError = null;
				state.wizard.step = Number(gotoStepBtn.dataset.step) || 3;
				renderWizard();
				return;
			}

			if (e.target.closest('#f2s-wiz-detect-fields')) {
				const btn = document.getElementById('f2s-wiz-detect-fields');
				const origHtml = btn ? btn.innerHTML : '';
				if (btn) {
					btn.disabled = true;
					btn.innerHTML = `<span class="f2s-spinner" aria-hidden="true"></span><span>${esc(wp.i18n.__("Detecting Fields…", "form2sheet"))}</span>`;
				}
				setWizardNextBusy(true, 'Detecting fields…');
				try {
					state.wizard.verificationError = null;
					const currentCols = (state.wizard.field_mapping || []).map((m) => ({
						column_index: m.column_index,
						column: m.column,
						sheet_header: m.sheet_header || '',
					}));
					const res = await api('f2s_get_form_fields', {
						source_plugin: state.wizard.source_plugin,
						form_id: state.wizard.form_id,
						headers: currentCols,
					});
					state.wizard.form_fields = res.fields || [];
					if (Array.isArray(res.auto_mapping) && res.auto_mapping.length) {
						const prevByIdx = {};
						(state.wizard.field_mapping || []).forEach((m) => { prevByIdx[m.column_index] = m; });
						state.wizard.field_mapping = res.auto_mapping.map((mapped) => {
							const prev = prevByIdx[mapped.column_index];
							if (!mapped.source_key && prev && prev.source_key === 'custom_value') {
								return { ...mapped, source_key: 'custom_value', custom_value: prev.custom_value || '' };
							}
							return mapped;
						});
					}
					setWizardNextBusy(false);
					renderWizard();
					toast(wp.i18n.__("Form fields detected and mapping updated.", "form2sheet"), 'success');
				} catch (err) {
					setWizardNextBusy(false);
					toast(err.message, 'error');
					if (btn) {
						btn.disabled = false;
						btn.innerHTML = origHtml;
					}
				}
				return;
			}

			if (e.target.closest('#f2s-wiz-redetect') || e.target.closest('#f2s-wiz-redetect-inline')) {
				const btn = e.target.closest('#f2s-wiz-redetect-inline') || document.getElementById('f2s-wiz-redetect');
				const origHtml = btn ? btn.innerHTML : '';
				if (btn) {
					btn.disabled = true;
					btn.innerHTML = `<span class="f2s-spinner" aria-hidden="true"></span><span>${esc(wp.i18n.__("Detecting…", "form2sheet"))}</span>`;
				}
				setWizardNextBusy(true, 'Detecting columns…');
				try {
					state.wizard.verificationError = null;
					await loadWizardColumns();
					setWizardNextBusy(false);
					renderWizard();
					toast(wp.i18n.__("Columns re-detected.", "form2sheet"), 'success');
				} catch (err) {
					setWizardNextBusy(false);
					toast(err.message, 'error');
					if (btn) {
						btn.disabled = false;
						btn.innerHTML = origHtml;
					}
				}
				return;
			}

			const choiceCard = e.target.closest('.f2s-choice-card[data-account-id]');
			if (choiceCard) {
				const newAccId = Number(choiceCard.dataset.accountId);
				if (newAccId !== Number(state.wizard.account_id)) {
					state.wizard.account_id = newAccId;
					state.wizard.spreadsheets = [];
					state.wizard.worksheets = [];
					state.wizard.spreadsheet_id = '';
					state.wizard.spreadsheet_name = '';
					state.wizard.sheet_name = '';
					state.wizard.field_mapping = [];
					state.wizard.orderChanged = false;
				}
				renderWizard();
				return;
			}

			const moveUpBtn = e.target.closest('.f2s-col-up');
			const moveDownBtn = e.target.closest('.f2s-col-down');
			if (moveUpBtn || moveDownBtn) {
				const idx = Number((moveUpBtn || moveDownBtn).dataset.idx);
				const targetIdx = moveUpBtn ? idx - 1 : idx + 1;
				const arr = state.wizard.field_mapping;
				if (targetIdx >= 0 && targetIdx < arr.length) {
					const tmp = arr[idx];
					arr[idx] = arr[targetIdx];
					arr[targetIdx] = tmp;
					const dupIdx = Number(state.wizard.settings.duplicate_column_index);
					if (dupIdx === idx) state.wizard.settings.duplicate_column_index = targetIdx;
					else if (dupIdx === targetIdx) state.wizard.settings.duplicate_column_index = idx;
					arr.forEach((item, i) => {
						item.column_index = i;
						let n = i;
						let col = '';
						while (n >= 0) {
							col = String.fromCharCode((n % 26) + 65) + col;
							n = Math.floor(n / 26) - 1;
						}
						item.column = col;
					});
					state.wizard.orderChanged = true;
					renderWizard();
				}
				return;
			}

			if (e.target.closest('#f2s-wiz-apply-order')) {
				if (state.wizard.stepBusy) return;
				const btn = document.getElementById('f2s-wiz-apply-order');
				if (btn) {
					btn.disabled = true;
					btn.innerHTML = `<span class="f2s-spinner" style="border-color:rgba(255,255,255,0.35);border-top-color:#fff;" aria-hidden="true"></span><span>${esc(wp.i18n.__("Syncing Order…", "form2sheet"))}</span>`;
				}
				setWizardNextBusy(true, 'Reordering columns…');
				try {
					const orderedHeaders = state.wizard.field_mapping.map((m) => m.sheet_header || '');
					const res = await api('f2s_reorder_sheet_columns', {
						account_id: state.wizard.account_id,
						spreadsheet_id: state.wizard.spreadsheet_id,
						sheet_name: state.wizard.sheet_name,
						headers: orderedHeaders,
					});
					state.wizard.orderChanged = false;
					state.wizard.headers = state.wizard.field_mapping.map((m) => ({
						index: m.column_index,
						column: m.column,
						name: m.sheet_header || '',
					}));
					setWizardNextBusy(false);
					toast(res.message, 'success');
					renderWizard();
				} catch (err) {
					setWizardNextBusy(false);
					toast(err.message, 'error');
					if (btn) {
						btn.disabled = false;
						btn.textContent = wp.i18n.__("Sync Column Order to Sheet", "form2sheet");
					}
				} finally {
					if (state.wizard.stepBusy) {
						setWizardNextBusy(false);
					}
				}
				return;
			}

			if (e.target.closest('#f2s-wiz-add-rule')) {
				state.wizard.conditional_logic.rules.push({ field_id: '', operator: 'is', value: '' });
				renderWizard();
				return;
			}
			const delRuleBtn = e.target.closest('.f2s-cond-del');
			if (delRuleBtn) {
				state.wizard.conditional_logic.rules.splice(Number(delRuleBtn.dataset.ridx), 1);
				renderWizard();
				return;
			}

			const retryBtn = e.target.closest('.f2s-retry-log');
			if (retryBtn) {
				retryBtn.disabled = true;
				try {
					const res = await api('f2s_retry_log', { log_id: retryBtn.dataset.id });
					toast(res.message, 'success');
					loadLogs(state.logs.page);
					refreshDashboard(true);
				} catch (err) {
					toast(err.message, 'error');
					retryBtn.disabled = false;
				}
				return;
			}

			if (e.target.closest('#f2s-bulk-retry-btn')) {
				try {
					const res = await api('f2s_bulk_retry_logs');
					toast(res.message, 'success');
					loadLogs(1);
					refreshDashboard(true);
				} catch (err) {
					toast(err.message, 'error');
				}
				return;
			}

			if (e.target.closest('#f2s-clear-logs-btn')) {
				if (!confirm(cfg.i18n.confirmClearLogs)) return;
				try {
					const res = await api('f2s_clear_logs');
					toast(res.message, 'success');
					loadLogs(1);
					refreshDashboard(true);
				} catch (err) {
					toast(err.message, 'error');
				}
				return;
			}

			const pageBtn = e.target.closest('.f2s-log-page');
			if (pageBtn) {
				loadLogs(Number(pageBtn.dataset.page));
			}
		});

		app.addEventListener('change', async (e) => {
			const toggleModule = e.target.closest('.f2s-module-toggle');
			if (toggleModule) {
				const card = toggleModule.closest('.f2s-module-card');
				const titleEl = card ? card.querySelector('.f2s-module-title') : null;
				const moduleName = titleEl ? titleEl.textContent.trim() : toggleModule.value;
				const toggles = Array.from(document.querySelectorAll('.f2s-module-toggle'));
				const selected = toggles.filter((el) => el.checked).map((el) => el.value);
				if (card) card.classList.toggle('is-enabled', toggleModule.checked);
				toggles.forEach((el) => { el.disabled = true; });
				try {
					await api('f2s_save_enabled_modules', { modules: selected });
					toast(wp.i18n.sprintf(wp.i18n.__('%1$s %2$s successfully.', 'form2sheet'), moduleName, toggleModule.checked ? wp.i18n.__('enabled', 'form2sheet') : wp.i18n.__('disabled', 'form2sheet')), 'success');
					state.formsBySource = {};
					await refreshDashboard(true);
				} catch (err) {
					toggleModule.checked = !toggleModule.checked;
					if (card) card.classList.toggle('is-enabled', toggleModule.checked);
					toast(err.message, 'error');
				} finally {
					toggles.forEach((el) => { el.disabled = false; });
				}
				return;
			}

			const toggleFeed = e.target.closest('.f2s-toggle-feed');
			if (toggleFeed) {
				try {
					await api('f2s_toggle_feed', { feed_id: toggleFeed.dataset.id, is_active: toggleFeed.checked ? 1 : 0 });
					toast(toggleFeed.checked ? wp.i18n.__('Integration enabled.', 'form2sheet') : wp.i18n.__('Integration paused.', 'form2sheet'), 'info');
					refreshDashboard(true);
				} catch (err) {
					toggleFeed.checked = !toggleFeed.checked;
					toast(err.message, 'error');
				}
				return;
			}

			if (e.target.id === 'f2s-wiz-source') {
				state.wizard.source_plugin = e.target.value;
				state.wizard.form_id = 0;
				state.wizard.form_title = '';
				state.wizard.field_mapping = [];
				state.wizard.form_fields = [];
				state.wizard.conditional_logic.rules = [];
				renderWizard();
				return;
			}

			if (e.target.id === 'f2s-wiz-form') {
				const newFormId = Number(e.target.value) || 0;
				if (newFormId !== Number(state.wizard.form_id)) {
					state.wizard.form_id = newFormId;
					const formsList = state.formsBySource[state.wizard.source_plugin] || [];
					const matched = formsList.find((f) => Number(f.id) === newFormId);
					state.wizard.form_title = matched ? matched.title : '';
					state.wizard.field_mapping = [];
					state.wizard.form_fields = [];
					state.wizard.conditional_logic.rules = [];
					state.wizard.orderChanged = false;
				}
				return;
			}

			if (e.target.id === 'f2s-wiz-spreadsheet') {
				const opt = e.target.options[e.target.selectedIndex];
				state.wizard.spreadsheet_id = e.target.value;
				state.wizard.spreadsheet_name = opt ? (opt.dataset.name || opt.textContent) : '';
				state.wizard.sheet_name = '';
				state.wizard.worksheets = [];
				state.wizard.field_mapping = [];
				if (state.wizard.spreadsheet_id) {
					state.wizard.loadingWorksheets = true;
					renderWizard();
					try {
						const res = await api('f2s_get_worksheets', { account_id: state.wizard.account_id, spreadsheet_id: state.wizard.spreadsheet_id });
						state.wizard.worksheets = res.sheets || [];
						if (state.wizard.worksheets.length === 1) state.wizard.sheet_name = state.wizard.worksheets[0].title;
					} catch (err) {
						toast(err.message, 'error');
					} finally {
						state.wizard.loadingWorksheets = false;
						renderWizard();
					}
				} else {
					renderWizard();
				}
				return;
			}

			if (e.target.classList.contains('f2s-hdr-opt')) {
				state.wizard.headerOptions[e.target.dataset.opt] = e.target.checked;
				return;
			}

			if (e.target.id === 'f2s-wiz-worksheet') {
				state.wizard.sheet_name = e.target.value;
				state.wizard.field_mapping = [];
				renderWizard();
				return;
			}

			if (e.target.classList.contains('f2s-map-source')) {
				const idx = Number(e.target.dataset.idx);
				state.wizard.field_mapping[idx].source_key = e.target.value;
				const customInput = document.querySelector(`.f2s-map-custom[data-idx="${idx}"]`);
				if (customInput) customInput.classList.toggle('f2s-hidden', e.target.value !== 'custom_value');
			}

			if (e.target.id === 'f2s-wiz-dup-mode') {
				state.wizard.settings.duplicate_mode = e.target.value;
				const wrap = document.getElementById('f2s-wiz-dup-col-wrap');
				if (wrap) wrap.classList.toggle('f2s-hidden', e.target.value === 'allow');
			}
			if (e.target.id === 'f2s-wiz-dup-col') state.wizard.settings.duplicate_column_index = Number(e.target.value);
			if (e.target.id === 'f2s-wiz-sync-mode') state.wizard.settings.sync_mode = e.target.value;
			if (e.target.classList.contains('f2s-date-fmt-select')) {
				const customInput = document.getElementById(e.target.dataset.customTarget);
				const isCustom = e.target.value === '__custom__';
				if (customInput) {
					customInput.classList.toggle('f2s-hidden', !isCustom);
					if (isCustom) customInput.focus();
				}
				if (e.target.id === 'f2s-wiz-date-fmt') {
					state.wizard.settings.date_format = isCustom ? (customInput ? customInput.value.trim() : '') : e.target.value;
				}
			}
			if (e.target.id === 'f2s-wiz-cond-enabled') { state.wizard.conditional_logic.enabled = e.target.checked; renderWizard(); }
			if (e.target.id === 'f2s-wiz-cond-type') state.wizard.conditional_logic.logic_type = e.target.value;
			if (e.target.classList.contains('f2s-cond-field')) state.wizard.conditional_logic.rules[Number(e.target.dataset.ridx)].field_id = e.target.value;
			if (e.target.classList.contains('f2s-cond-op')) state.wizard.conditional_logic.rules[Number(e.target.dataset.ridx)].operator = e.target.value;

			if (e.target.id === 'f2s-log-status-filter') { state.logs.status = e.target.value; loadLogs(1); }
			if (e.target.id === 'f2s-log-feed-filter') { state.logs.feedId = Number(e.target.value); loadLogs(1); }
		});

		app.addEventListener('input', (e) => {
			if (e.target.classList.contains('f2s-map-custom')) state.wizard.field_mapping[Number(e.target.dataset.idx)].custom_value = e.target.value;
			if (e.target.classList.contains('f2s-cond-val')) state.wizard.conditional_logic.rules[Number(e.target.dataset.ridx)].value = e.target.value;
			if (e.target.id === 'f2s-wiz-name') state.wizard.name = e.target.value;
			if (e.target.id === 'f2s-wiz-date-fmt-custom') state.wizard.settings.date_format = e.target.value.trim();
			if (e.target.id === 'f2s-wiz-sheet-search') state.wizard.sheetSearch = e.target.value;
		});

		app.addEventListener('keydown', (e) => {
			if (e.target.id === 'f2s-wiz-sheet-search' && e.key === 'Enter') {
				e.preventDefault();
				state.wizard.sheetSearch = e.target.value;
				loadWizardSpreadsheets();
			}
		});

		app.addEventListener('submit', async (e) => {
			if (e.target.id === 'f2s-oauth-form') {
				e.preventDefault();
				try {
					const credIdEl = document.getElementById('f2s-cred-id');
					const credLabelEl = document.getElementById('f2s-cred-label');
					const res = await api('f2s_save_oauth_settings', {
						credential_id: credIdEl ? credIdEl.value : '',
						label: credLabelEl ? credLabelEl.value : '',
						client_id: document.getElementById('f2s-client-id').value,
						client_secret: document.getElementById('f2s-client-secret').value,
					});
					toast(res.message, 'success');
					closeModal();
					refreshDashboard();
				} catch (err) {
					toast(err.message, 'error');
				}
			}

			if (e.target.id === 'f2s-general-form') {
				e.preventDefault();
				try {
					const genFmtEl = document.getElementById('f2s-gen-date-fmt');
					const genCustomEl = document.getElementById('f2s-gen-date-fmt-custom');
					const genDateFmt = (genFmtEl && genFmtEl.value === '__custom__')
						? ((genCustomEl && genCustomEl.value.trim()) || 'd/m/Y h:i:s A')
						: (genFmtEl ? genFmtEl.value : 'd/m/Y h:i:s A');

					const res = await api('f2s_save_general_settings', {
						sync_mode: document.getElementById('f2s-gen-sync-mode').value,
						date_format: genDateFmt,
						max_retries: document.getElementById('f2s-gen-retries').value,
						log_retention_days: document.getElementById('f2s-gen-retention').value,
						delete_on_uninstall: document.getElementById('f2s-gen-uninstall').checked ? 1 : 0,
						show_forms_column: document.getElementById('f2s-gen-show-forms-col').checked ? 1 : 0,
						show_sync_logs_tab: document.getElementById('f2s-gen-show-logs-tab').checked ? 1 : 0,
						debug_mode: document.getElementById('f2s-gen-debug').checked ? 1 : 0,
					});
					toast(res.message, 'success');
					refreshDashboard();
				} catch (err) {
					toast(err.message, 'error');
				}
			}
		});
	}

	async function loadWizardSpreadsheets(alsoRefreshTabs = false) {
		const searchEl = document.getElementById('f2s-wiz-sheet-search');
		if (searchEl) state.wizard.sheetSearch = searchEl.value.trim();
		const search = state.wizard.sheetSearch || '';
		state.wizard.loadingSpreadsheets = true;
		if (alsoRefreshTabs && state.wizard.spreadsheet_id) state.wizard.loadingWorksheets = true;
		renderWizard();
		try {
			const res = await api('f2s_get_spreadsheets', { account_id: state.wizard.account_id, search });
			state.wizard.spreadsheets = res.spreadsheets || [];
			if (alsoRefreshTabs && state.wizard.spreadsheet_id) {
				const meta = await api('f2s_get_worksheets', { account_id: state.wizard.account_id, spreadsheet_id: state.wizard.spreadsheet_id });
				state.wizard.worksheets = meta.sheets || [];
			}
		} catch (err) {
			toast(err.message, 'error');
		} finally {
			state.wizard.loadingSpreadsheets = false;
			state.wizard.loadingWorksheets = false;
			renderWizard();
		}
	}

	async function loadWizardColumns() {
		const prevDupIdx = Number(state.wizard.settings.duplicate_column_index);
		const prevDupCol = (state.wizard.field_mapping || [])[prevDupIdx];
		const prevDupHeader = prevDupCol ? prevDupCol.sheet_header : '';
		const prevDupSource = prevDupCol ? prevDupCol.source_key : '';

		const [colsRes, fieldsRes] = await Promise.all([
			api('f2s_get_sheet_columns', {
				account_id: state.wizard.account_id,
				spreadsheet_id: state.wizard.spreadsheet_id,
				sheet_name: state.wizard.sheet_name,
				source_plugin: state.wizard.source_plugin,
				form_id: state.wizard.form_id,
			}),
			api('f2s_get_form_fields', { source_plugin: state.wizard.source_plugin, form_id: state.wizard.form_id }),
		]);
		state.wizard.headers = colsRes.headers || [];
		state.wizard.form_fields = fieldsRes.fields || [];
		const nextMapping = colsRes.auto_mapping || [];
		state.wizard.field_mapping = nextMapping;

		if (nextMapping.length) {
			let remappedIdx = -1;
			if (prevDupHeader) remappedIdx = nextMapping.findIndex((m) => m.sheet_header === prevDupHeader);
			if (remappedIdx < 0 && prevDupSource) remappedIdx = nextMapping.findIndex((m) => m.source_key === prevDupSource);
			state.wizard.settings.duplicate_column_index = remappedIdx >= 0
				? remappedIdx
				: Math.min(Math.max(0, prevDupIdx), nextMapping.length - 1);
		} else {
			state.wizard.settings.duplicate_column_index = 0;
		}
	}

	async function handleWizardNext() {
		const w = state.wizard;
		if (w.step === 1) {
			const accounts = (state.dashboard && state.dashboard.accounts) || [];
			if (w.account_id && !accounts.some((a) => Number(a.id) === Number(w.account_id))) w.account_id = 0;
			if (!w.account_id) return toast(wp.i18n.__("Please select a Google account.", "form2sheet"), 'error');
			w.step = 2;
			return renderWizard();
		}
		if (w.step === 2) {
			const sourceEl = document.getElementById('f2s-wiz-source');
			const formEl = document.getElementById('f2s-wiz-form');
			const nameEl = document.getElementById('f2s-wiz-name');
			const newSource = sourceEl ? sourceEl.value : w.source_plugin;
			const newFormId = formEl ? Number(formEl.value) : 0;
			w.name = nameEl ? nameEl.value.trim() : '';
			if (!newSource || !newFormId) return toast(wp.i18n.__("Please select a form plugin and form.", "form2sheet"), 'error');
			if (newSource !== w.source_plugin || newFormId !== Number(w.form_id)) {
				w.source_plugin = newSource;
				w.form_id = newFormId;
				const formsList = state.formsBySource[newSource] || [];
				const matched = formsList.find((f) => Number(f.id) === newFormId);
				w.form_title = matched ? matched.title : '';
				w.field_mapping = [];
				w.form_fields = [];
				w.conditional_logic.rules = [];
				w.orderChanged = false;
			}
			w.step = 3;
			await renderWizard();
			if (!w.spreadsheets.length) {
				await loadWizardSpreadsheets(!!w.spreadsheet_id);
			} else if (w.spreadsheet_id && !w.worksheets.length) {
				state.wizard.loadingWorksheets = true;
				renderWizard();
				try {
					const meta = await api('f2s_get_worksheets', { account_id: w.account_id, spreadsheet_id: w.spreadsheet_id });
					state.wizard.worksheets = meta.sheets || [];
				} catch (err) {
					toast(err.message, 'error');
				} finally {
					state.wizard.loadingWorksheets = false;
					renderWizard();
				}
			}
			return;
		}
		if (w.step === 3) {
			if (!w.spreadsheet_id || !w.sheet_name) return toast(wp.i18n.__("Please select a Spreadsheet and Worksheet.", "form2sheet"), 'error');
			const nextBtn = document.getElementById('f2s-wiz-next');
			if (nextBtn) {
				nextBtn.disabled = true;
				nextBtn.innerHTML = `<span class="f2s-spinner" style="border-color:rgba(255,255,255,0.35);border-top-color:#fff;" aria-hidden="true"></span><span>${esc(wp.i18n.__("Loading columns…", "form2sheet"))}</span>`;
			}
			try {
				const activeWs = (w.worksheets || []).find((ws) => ws.title === w.sheet_name && ws.sheet_id !== undefined);
				if (!activeWs) {
					const meta = await api('f2s_get_worksheets', { account_id: w.account_id, spreadsheet_id: w.spreadsheet_id });
					w.worksheets = meta.sheets || [];
				}
				if (!w.field_mapping || !w.field_mapping.length) {
					await loadWizardColumns();
				} else {
					const fieldsRes = await api('f2s_get_form_fields', { source_plugin: w.source_plugin, form_id: w.form_id });
					w.form_fields = fieldsRes.fields || [];
				}
				w.step = 4;
				renderWizard();
			} catch (err) {
				toast(err.message, 'error');
				if (nextBtn) {
					nextBtn.disabled = false;
					nextBtn.textContent = wp.i18n.__("Continue →", "form2sheet");
				}
			}
			return;
		}
		if (w.step === 4) {
			const nextBtn = document.getElementById('f2s-wiz-next');
			if (nextBtn) {
				nextBtn.disabled = true;
				nextBtn.innerHTML = `<span class="f2s-spinner" style="border-color:rgba(255,255,255,0.35);border-top-color:#fff;" aria-hidden="true"></span><span>${esc(wp.i18n.__("Verifying Sheet…", "form2sheet"))}</span>`;
			}
			try {
				const verifyRes = await api('f2s_verify_sheet_configuration', {
					account_id: w.account_id,
					spreadsheet_id: w.spreadsheet_id,
					sheet_name: w.sheet_name,
					source_plugin: w.source_plugin,
					form_id: w.form_id,
					order_changed: w.orderChanged ? 1 : 0,
					expected_headers: (w.field_mapping || []).map((m) => m.sheet_header || ''),
				});
				if (!verifyRes.valid) {
					w.verificationError = {
						step: Number(verifyRes.issue_step) || 3,
						code: verifyRes.issue_code || 'changed',
						message: verifyRes.message || 'Google Sheet configuration has changed. Please refresh your configuration.',
					};
					toast(w.verificationError.message, 'error');
					renderWizard();
					return;
				}
				w.verificationError = null;
				w.step = 5;
				renderWizard();
			} catch (err) {
				toast(err.message, 'error');
				if (nextBtn) {
					nextBtn.disabled = false;
					nextBtn.textContent = wp.i18n.__("Continue →", "form2sheet");
				}
			}
		}
	}

	async function handleWizardSave() {
		const btn = document.getElementById('f2s-wiz-save');
		if (btn) {
			btn.disabled = true;
			btn.innerHTML = `<span class="f2s-spinner" style="border-color:rgba(255,255,255,0.35);border-top-color:#fff;" aria-hidden="true"></span><span>${esc(wp.i18n.__("Saving…", "form2sheet"))}</span>`;
		}
		try {
			if (state.wizard.orderChanged && state.wizard.field_mapping.length) {
				const orderedHeaders = state.wizard.field_mapping.map((m) => m.sheet_header || '');
				await api('f2s_reorder_sheet_columns', {
					account_id: state.wizard.account_id,
					spreadsheet_id: state.wizard.spreadsheet_id,
					sheet_name: state.wizard.sheet_name,
					headers: orderedHeaders,
				});
				state.wizard.orderChanged = false;
			}
			const activeWs = (state.wizard.worksheets || []).find((ws) => ws.title === state.wizard.sheet_name && ws.sheet_id !== undefined);
			const sheetGid = activeWs
				? Number(activeWs.sheet_id)
				: (state.wizard.settings && state.wizard.settings.sheet_gid !== undefined ? state.wizard.settings.sheet_gid : '');
			const payload = {
				id: state.wizard.id,
				name: state.wizard.name,
				source_plugin: state.wizard.source_plugin,
				form_id: state.wizard.form_id,
				account_id: state.wizard.account_id,
				spreadsheet_id: state.wizard.spreadsheet_id,
				spreadsheet_name: state.wizard.spreadsheet_name,
				sheet_name: state.wizard.sheet_name,
				field_mapping: state.wizard.field_mapping,
				conditional_logic: state.wizard.conditional_logic,
				settings: {
					...state.wizard.settings,
					sheet_gid: sheetGid,
					header_options: state.wizard.headerOptions,
				},
				is_active: state.wizard.is_active,
			};
			const res = await api('f2s_save_feed', { feed: payload });
			toast(res.message, 'success');
			state.wizard = createEmptyWizard();
			clearIntegrationFilter();
			await refreshDashboard(true);
			switchTab('integrations');
		} catch (err) {
			toast(err.message, 'error');
			if (btn) {
				btn.disabled = false;
				btn.textContent = wp.i18n.__("Save & Activate Integration", "form2sheet");
			}
		}
	}

	async function copyToClipboard(text) {
		if (!text) return;
		try {
			if (navigator.clipboard && navigator.clipboard.writeText) {
				await navigator.clipboard.writeText(text);
				toast(cfg.i18n.copied, 'success');
				return;
			}
		} catch (e) {
			// Fallback below for non-HTTPS or restricted clipboard contexts.
		}
		const ta = document.createElement('textarea');
		ta.value = text;
		ta.setAttribute('readonly', '');
		ta.style.position = 'fixed';
		ta.style.opacity = '0';
		document.body.appendChild(ta);
		ta.select();
		try {
			document.execCommand('copy');
			toast(cfg.i18n.copied, 'success');
		} catch (err) {
			toast(wp.i18n.__("Unable to copy automatically. Please copy manually.", "form2sheet"), 'error');
		} finally {
			document.body.removeChild(ta);
		}
	}

	document.addEventListener('keydown', (e) => {
		if (e.key === 'Escape') {
			const backdrop = document.getElementById('f2s-modal-backdrop');
			if (backdrop && !backdrop.classList.contains('f2s-hidden')) {
				closeModal();
				return;
			}
			document.querySelectorAll('.f2s-dropdown.is-open').forEach((dd) => dd.classList.remove('is-open'));
			return;
		}
		if (e.key === 'Enter' || e.key === ' ') {
			const card = e.target.closest('.f2s-choice-card[role="radio"]');
			if (card) {
				e.preventDefault();
				card.click();
			}
		}
	});

	document.addEventListener('DOMContentLoaded', () => {
		bindEvents();
		if (Number(cfg.oauthSuccess) === 1) toast(wp.i18n.__("Google account connected successfully!", "form2sheet"), 'success');
		if (cfg.oauthError) toast(wp.i18n.sprintf(wp.i18n.__('OAuth Error: %s', 'form2sheet'), cfg.oauthError), 'error');
		switchTab(state.activeTab);
		refreshDashboard();
	});
})();
